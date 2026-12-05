// Der Zugang zur Datenbank — ab hier in eigener Hand.
//
// **Warum nicht mehr ueber `tauri-plugin-sql`.** Eine verschluesselte Datenbank verlangt
// `PRAGMA key`, und das gilt PRO VERBINDUNG. Das Plugin haelt einen Pool und holt fuer
// jedes Statement eine beliebige Verbindung daraus; ein einmal gesetztes `PRAGMA key`
// erwischt genau eine davon, die naechste Abfrage laeuft ins Leere. Gemessen in
// `krypto.rs` — dieselbe Falle, an der schon `PRAGMA foreign_keys` haengt.
//
// Die Loesung sind die VERBINDUNGSOPTIONEN: der Schluessel steht als `pragma("key", …)`
// darin und geht damit an jede Verbindung, die der Pool je aufmacht — und zwar beim
// Aufbau selbst, vor allem anderen. Der naheliegendere `after_connect`-Haken taugt dafuer
// NICHT; warum, steht bei `pool_von`.
//
// **Zwei Nebengewinne, die den Umbau ohnehin rechtfertigen.** Die Capability
// `sql:allow-execute` faellt weg — der Webview darf kein beliebiges SQL mehr an eine
// fremde Datenbank schicken, sondern nur noch an unsere. Und der Pool laesst sich
// SCHLIESSEN, was Voraussetzung fuer die Zeitsperre ist: ohne offene Verbindung und ohne
// Schluessel im Speicher ist der Bestand wieder zu.

use std::sync::Arc;

use serde::Serialize;
use serde_json::Value as JsonValue;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions, SqliteRow, SqliteTypeInfo};
use sqlx::{AssertSqlSafe, Column, Row, SqlitePool, TypeInfo, ValueRef};
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager, State};
use tokio::sync::RwLock;

/// Die EINE festgehaltene Verbindung, auf der eine Schemaaenderung laeuft — oder `None`.
/// Was es damit auf sich hat, steht in `transaktion.rs` bei der Schemasitzung.
pub type Schemasitzung =
    Arc<tokio::sync::Mutex<Option<sqlx::pool::PoolConnection<sqlx::Sqlite>>>>;

/// Der Pool, solange die Datenbank offen ist. `None` heisst: gesperrt. Daneben die
/// Schemasitzung — sie haengt am Pool und muss vor ihm gehen.
#[derive(Default)]
pub struct Datenbank(pub Arc<RwLock<Option<SqlitePool>>>, pub Schemasitzung);

impl Datenbank {
    /// Schliesst die Datenbank — **die Schemasitzung zuerst.**
    ///
    /// `pool.close()` wartet, bis jede Verbindung zurueck ist. Eine Sitzung, die ihre
    /// noch haelt (der Webview wurde mitten in einer Migration neu geladen), liesse das
    /// Schliessen fuer immer warten — und mit ihm das Sperren. Jede Stelle, die den Pool
    /// schliesst, geht deshalb hier durch.
    pub async fn schliessen(&self) {
        crate::transaktion::sitzung_raeumen(&self.1).await;
        if let Some(pool) = self.0.write().await.take() {
            pool.close().await;
        }
    }

    /// Der Pool — oder ein Fehler, wenn gesperrt.
    ///
    /// Jede Stelle, die an die Datenbank will, geht hier durch. Damit gibt es genau EINEN
    /// Ort, an dem „gesperrt" beantwortet wird, statt in jedem Kommando neu.
    pub async fn pool(&self) -> Result<SqlitePool, String> {
        self.0
            .read()
            .await
            .clone()
            .ok_or_else(|| "Die Datenbank ist gesperrt.".to_string())
    }
}

#[derive(Serialize)]
pub struct Wirkung {
    #[serde(rename = "rowsAffected")]
    pub rows_affected: u64,
    #[serde(rename = "lastInsertId")]
    pub last_insert_id: i64,
}

/// Kommt NICHT aus dem Webview (kein `Deserialize`): gebaut wird sie in `zugang.rs`, mit
/// einem Schluessel, den nur Rust kennt.
pub struct Oeffnung {
    /// Der DATEINAME, nicht der Pfad — aufgeloest wird gegen das App-Datenverzeichnis.
    ///
    /// Ein Kommando, das einen beliebigen Pfad aus dem Webview entgegennimmt und oeffnet,
    /// waere ein Lesezugriff auf alles, was der Nutzer erreichen kann: `sqlite:` liest
    /// auch, was keine Datenbank ist, und meldet den Inhalt als Fehlertext zurueck.
    pub datei: String,
    /// Der fertige Wert fuer `PRAGMA key` — oder `None` fuer eine unverschluesselte
    /// Datenbank. Letzteres gibt es nur noch waehrend der Ueberfuehrung.
    pub pragma: Option<String>,
    /// Ob die Datei angelegt werden darf, wenn es sie nicht gibt.
    pub anlegen: bool,
}

/// Ein einfacher Dateiname — oder ein Fehler. **Die EINE Pruefung fuer jeden Namen, der
/// aus dem Webview kommt.**
///
/// Bis 2026-11-10 stand sie zweimal da (hier und in `export.rs`) und fehlte an fuenf
/// Stellen: `zugang_*` und `sicherung_anlegen` haengten den Namen ungeprueft an das
/// Datenverzeichnis. `Path::join` ERSETZT bei einem absoluten Pfad die Basis — ein
/// `zugang_einrichten` mit fremdem Pfad haette eine beliebige Klartext-SQLite des Nutzers
/// mit einem gewuerfelten Schluessel verschluesselt und das Original geloescht. Eine
/// Abwehr, die an jeder Stelle neu geschrieben wird, fehlt an der naechsten.
///
/// Abgewiesen statt zurechtgebogen: ein zurechtgebogener Pfad ist die Sorte Abwehr, die
/// beim naechsten Sonderzeichen nicht mehr traegt. Der Doppelpunkt steht dabei fuer
/// Windows (`C:datei`, Datenstroeme), das NUL-Zeichen fuer alles, was den Namen in C
/// vorzeitig beendet.
pub fn einfacher_dateiname(name: &str) -> Result<&str, String> {
    if name.is_empty()
        || name.len() > 128
        || name.contains('/')
        || name.contains('\\')
        || name.contains(':')
        || name.contains('\0')
        || name.contains("..")
        || name.starts_with('.')
    {
        return Err(format!("'{name}' ist kein einfacher Dateiname."));
    }
    Ok(name)
}

/// Der Dateiname unter dem App-Datenverzeichnis — und nichts anderes.
///
/// Alles, was wie ein Pfad aussieht, wird abgewiesen statt zurechtgebogen: ein
/// zurechtgebogener Pfad ist genau die Sorte Abwehr, die beim naechsten Sonderzeichen
/// nicht mehr traegt.
pub fn datei_im_datenverzeichnis(app: &AppHandle, datei: &str) -> Result<PathBuf, String> {
    let datei = einfacher_dateiname(datei)?;
    let basis = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Kein App-Datenverzeichnis: {e}"))?;
    std::fs::create_dir_all(&basis).map_err(|e| format!("Datenverzeichnis fehlt: {e}"))?;
    Ok(basis.join(datei))
}

async fn pool_von(pfad: &Path, o: &Oeffnung) -> Result<SqlitePool, sqlx::Error> {
    let mut opts = SqliteConnectOptions::new()
        .filename(pfad)
        .create_if_missing(o.anlegen);

    // **Der Schluessel gehoert in die Verbindungsoptionen, NICHT in `after_connect`.**
    //
    // Das war der zweite Anlauf und der Fehler ist lehrreich: `after_connect` laeuft
    // spaet — sqlx schickt vorher seine eigenen Pragmas, darunter `journal_mode`. Und
    // `journal_mode` muss den Kopf der Datei LESEN. Bei einer verschluesselten Datenbank
    // scheitert das mit „file is not a database", also mit einer Meldung, die nach einem
    // kaputten Bestand aussieht statt nach einem fehlenden Schluessel — die
    // beunruhigendste denkbare Fehlmeldung fuer eine Finanz-App.
    //
    // Als `pragma()` auf den Optionen geht der Schluessel dagegen mit dem
    // Verbindungsaufbau selbst raus, vor allem anderen. Und er geht an JEDE Verbindung
    // des Pools — das war der ganze Grund fuer dieses Modul.
    if let Some(p) = &o.pragma {
        opts = opts.pragma("key", p.clone());
    }
    opts = opts.foreign_keys(true);

    SqlitePoolOptions::new().max_connections(4).connect_with(opts).await
}

/// Oeffnet die Datenbank. Ein zweiter Aufruf ersetzt den vorhandenen Pool.
///
/// Gibt `false` zurueck, wenn der Schluessel nicht passt — geprueft mit einem Zugriff,
/// der ohne gueltigen Schluessel scheitern MUSS. Ein Pool laesst sich naemlich auch mit
/// falschem Schluessel anlegen: die Verbindung entsteht, und erst die erste echte
/// Abfrage faellt um. Ohne diese Probe waere die App „entsperrt" und jeder Screen leer.
/// Ein Pool auf eine UNVERSCHLUESSELTE Datei, an einem beliebigen Pfad.
///
/// Nur fuer die Ueberfuehrung des Altbestands (`zugang.rs`) — nicht als Kommando
/// erreichbar. Der Pfad kommt dort aus dem Datenverzeichnis, nicht aus dem Webview.
///
/// **`anlegen: true`, obwohl die Datei existiert.** Nicht wegen der Hauptdatei, sondern
/// wegen `ATTACH`: die angehaengte Datenbank erbt die Oeffnungsflags der Verbindung, und
/// ohne das CREATE-Flag kann `ATTACH` die Zieldatei der Ueberfuehrung nicht anlegen. Der
/// Fehler lautet dann „unable to open database" und zeigt auf die NEUE Datei — man sucht
/// ihn zuverlaessig an der falschen Stelle. Gemessen, nicht vermutet.
pub async fn pool_klartext(pfad: &Path) -> Result<SqlitePool, sqlx::Error> {
    pool_von(pfad, &Oeffnung { datei: String::new(), pragma: None, anlegen: true }).await
}

/// Wie `pool_klartext`, aber legt die Datei an. Nur fuer Tests.
#[cfg(test)]
pub async fn pool_anlegen_klartext(pfad: &Path) -> Result<SqlitePool, sqlx::Error> {
    pool_von(pfad, &Oeffnung { datei: String::new(), pragma: None, anlegen: true }).await
}

/// Legt eine NEUE verschluesselte Datei an. Nur fuer Tests (die Vorlagen in `vorlagen.rs`).
#[cfg(test)]
pub async fn pool_anlegen_mit_schluessel(pfad: &Path, pragma: &str) -> Result<SqlitePool, sqlx::Error> {
    pool_von(
        pfad,
        &Oeffnung { datei: String::new(), pragma: Some(pragma.to_string()), anlegen: true },
    )
    .await
}

/// Dasselbe mit Schluessel — fuer die Pruefung der frisch ueberfuehrten Datei.
pub async fn pool_mit_schluessel(pfad: &Path, pragma: &str) -> Result<SqlitePool, sqlx::Error> {
    pool_von(
        pfad,
        &Oeffnung { datei: String::new(), pragma: Some(pragma.to_string()), anlegen: false },
    )
    .await
}

/// Die Quelle fuer einen Schluesselwechsel: verschluesselt geoeffnet, aber MIT dem
/// CREATE-Flag — aus demselben Grund wie bei `pool_klartext`: `ATTACH` erbt die
/// Oeffnungsflags, und ohne das Flag kann es die Zieldatei nicht anlegen.
pub async fn pool_exportquelle(pfad: &Path, pragma: &str) -> Result<SqlitePool, sqlx::Error> {
    pool_von(
        pfad,
        &Oeffnung { datei: String::new(), pragma: Some(pragma.to_string()), anlegen: true },
    )
    .await
}

/// Ein NUR LESENDER Pool auf eine verschluesselte Datei — fuer das Werkzeug
/// `bestandslesen`, mit dem sich der verschluesselte Bestand von der Kommandozeile lesen
/// laesst (Rezept in CLAUDE.local.md).
///
/// `query_only` steht hier und nicht in den Argumenten des Werkzeugs: dass es nur liest,
/// gehoert nicht in die Hand dessen, der es aufruft.
pub async fn pool_lesend(pfad: &Path, pragma: &str) -> Result<SqlitePool, sqlx::Error> {
    let opts = SqliteConnectOptions::new()
        .filename(pfad)
        .create_if_missing(false)
        .pragma("key", pragma.to_string())
        .pragma("query_only", "ON");
    SqlitePoolOptions::new().max_connections(1).connect_with(opts).await
}

/// Oeffnet die Datenbank und haengt den Pool ein. Nur von innen aufrufbar (`zugang.rs`) —
/// ein Kommando dazu gibt es nicht mehr, siehe `lib.rs`.
pub async fn oeffnen_intern(
    app: &AppHandle,
    o: Oeffnung,
    db: &State<'_, Datenbank>,
) -> Result<bool, String> {
    let pfad = datei_im_datenverzeichnis(app, &o.datei)?;
    let pool = pool_von(&pfad, &o).await.map_err(|e| e.to_string())?;

    let taugt = sqlx::query("SELECT count(*) FROM sqlite_master")
        .fetch_one(&pool)
        .await
        .is_ok();

    if !taugt {
        pool.close().await;
        return Ok(false);
    }

    db.schliessen().await;
    *db.0.write().await = Some(pool);
    Ok(true)
}

/// Schliesst die Datenbank. Danach ist der Bestand wieder zu.
///
/// Der Schluessel steckte in den Verbindungen; mit dem Pool geht er. Was die Zeitsperre
/// darueber hinaus braucht — den Schluessel auch aus dem Frontend werfen —, entscheidet
/// die Anwendung, nicht diese Stelle.
#[tauri::command]
pub async fn datenbank_schliessen(db: State<'_, Datenbank>) -> Result<(), String> {
    db.schliessen().await;
    Ok(())
}

/// Ob gerade offen. Gebraucht nach einem Neuladen des Webviews: die Oberflaeche weiss
/// dann nicht mehr, ob sie schon entsperrt hat, der Rust-Teil aber schon.
#[tauri::command]
pub async fn datenbank_ist_offen(db: State<'_, Datenbank>) -> Result<bool, String> {
    Ok(db.0.read().await.is_some())
}

/// Bindet JSON-Werte an eine Query. Die EINE Fassung — `transaktion.rs` benutzt dieselbe,
/// damit „Ganzzahlen gehen als i64 hinein" nicht an zwei Stellen stimmen muss.
pub(crate) fn binden<'q>(
    mut q: sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments>,
    werte: &'q [JsonValue],
) -> sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments> {
    for wert in werte {
        q = match wert {
            JsonValue::Null => q.bind(None::<String>),
            JsonValue::Bool(b) => q.bind(*b),
            JsonValue::String(s) => q.bind(s.as_str()),
            JsonValue::Number(n) => {
                if let Some(i) = n.as_i64() {
                    q.bind(i)
                } else {
                    q.bind(n.as_f64().unwrap_or_default())
                }
            }
            andere => q.bind(andere.to_string()),
        };
    }
    q
}

/// Eine Zeile in JSON — so, wie das Frontend sie bisher vom Plugin bekam.
///
/// **Integer bleiben Integer.** In einer Finanz-App ist das keine Feinheit: Geld sind
/// Cent, und ein Betrag, der als Fliesskomma durch die Naht geht, ist irgendwann 1234.99999.
pub(crate) fn zeile_zu_json(zeile: &SqliteRow) -> JsonValue {
    let mut obj = serde_json::Map::new();
    for (i, spalte) in zeile.columns().iter().enumerate() {
        let roh = zeile.try_get_raw(i).ok();
        let wert = match roh {
            None => JsonValue::Null,
            Some(r) if r.is_null() => JsonValue::Null,
            Some(_) => nach_typ(zeile, i, spalte.type_info()),
        };
        obj.insert(spalte.name().to_string(), wert);
    }
    JsonValue::Object(obj)
}

fn nach_typ(zeile: &SqliteRow, i: usize, typ: &SqliteTypeInfo) -> JsonValue {
    match typ.name() {
        "INTEGER" | "BIGINT" | "INT" | "INT8" => zeile
            .try_get::<i64, _>(i)
            .map(JsonValue::from)
            .unwrap_or(JsonValue::Null),
        "REAL" | "DOUBLE" | "FLOAT" => zeile
            .try_get::<f64, _>(i)
            .map(JsonValue::from)
            .unwrap_or(JsonValue::Null),
        "BLOB" => zeile
            .try_get::<Vec<u8>, _>(i)
            .map(|b| JsonValue::Array(b.into_iter().map(JsonValue::from).collect()))
            .unwrap_or(JsonValue::Null),
        // TEXT, NULL und alles ohne feste Angabe. SQLite ist dynamisch typisiert; was
        // hier ankommt, ist im Zweifel Text — und Text verliert nichts.
        //
        // **Drei Versuche, und der dritte fehlte bis 2026-11-10.** Ein berechneter
        // Ausdruck (`COUNT(*)`, `AVG(x)`, `a / 2.0`) traegt KEINEN deklarierten Typ und
        // landet hier. Ohne den Rueckfall auf f64 kam ein Fliesskomma-Ergebnis als NULL
        // heraus — still, und NULL sieht in einer Auswertung aus wie „kein Wert".
        _ => zeile
            .try_get::<String, _>(i)
            .map(JsonValue::from)
            .or_else(|_| zeile.try_get::<i64, _>(i).map(JsonValue::from))
            .or_else(|_| zeile.try_get::<f64, _>(i).map(JsonValue::from))
            .unwrap_or(JsonValue::Null),
    }
}

/// `AssertSqlSafe` sagt hier nicht „dieses SQL ist harmlos", sondern „die Pruefung liegt
/// nicht an dieser Stelle" — und der Unterschied ist wichtig genug fuer einen Absatz.
///
/// Seit sqlx 0.9 nimmt `query()` nur noch `&'static str`; alles Zusammengesetzte muss
/// ausdruecklich zugesichert werden. Das ist ein guter Zwang, denn er zwingt zu der Frage,
/// wer den String eigentlich baut. Die Antwort hier: die Repositories in
/// `adapters/persistence`, also unser eigener Code. **Werte aus dem Bestand oder aus einer
/// Eingabe kommen nie im String an, sondern ausschliesslich ueber `werte` und `bind`** —
/// dafuer gibt es `binden` gleich darunter.
///
/// Was diese Naht NICHT leistet, steht schon in `src-tauri/CLAUDE.md` unter „Was die CSP nicht
/// leistet": fremder Code im Webview kann hier beliebiges SQL absetzen. Eine Pruefung an
/// dieser Stelle wuerde daran nichts aendern — wer den Webview hat, hat den Bestand. Die
/// Zusicherung ist deshalb ehrlich und nicht bequem.
#[tauri::command]
pub async fn db_select(
    sql: String,
    werte: Vec<JsonValue>,
    db: State<'_, Datenbank>,
) -> Result<Vec<JsonValue>, String> {
    let pool = db.pool().await?;
    let zeilen = binden(sqlx::query(AssertSqlSafe(sql)), &werte)
        .fetch_all(&pool)
        .await
        .map_err(|e| e.to_string())?;
    Ok(zeilen.iter().map(zeile_zu_json).collect())
}

#[tauri::command]
pub async fn db_execute(
    sql: String,
    werte: Vec<JsonValue>,
    db: State<'_, Datenbank>,
) -> Result<Wirkung, String> {
    let pool = db.pool().await?;
    let ergebnis = binden(sqlx::query(AssertSqlSafe(sql)), &werte)
        .execute(&pool)
        .await
        .map_err(|e| e.to_string())?;
    Ok(Wirkung {
        rows_affected: ergebnis.rows_affected(),
        last_insert_id: ergebnis.last_insert_rowid(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::Executor;

    fn pfad(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("moneymanager-datenbank-{name}.db"));
        let _ = std::fs::remove_file(&p);
        p
    }

    async fn offen(pfad: &Path, pragma: Option<String>) -> SqlitePool {
        pool_von(pfad, &Oeffnung { datei: "egal.db".into(), pragma, anlegen: true })
            .await
            .expect("pool")
    }

    /// Bis 2026-11-10 stand hier ein Test, der seine eigene Bedingung pruefte statt der
    /// Funktion — er waere auch gruen geblieben, wenn die Abwehr ganz gefehlt haette.
    #[test]
    fn nur_einfache_dateinamen_kommen_durch() {
        for gut in ["moneymanager.db", "moneymanager-dev.db", "export-2026-08-30.json", "a"] {
            assert!(einfacher_dateiname(gut).is_ok(), "'{gut}' sollte durchgehen.");
        }
        let zu_lang = "a".repeat(129);
        for boese in [
            "",
            "../andere.db",
            "/etc/passwd",
            "unter/pfad.db",
            "unter\\pfad.db",
            ".versteckt",
            "a..b",
            "C:fremd.db",
            "name\0.db",
            zu_lang.as_str(),
        ] {
            assert!(
                einfacher_dateiname(boese).is_err(),
                "'{boese}' haette abgewiesen werden muessen."
            );
        }
    }

    /// Ein berechneter Ausdruck hat keinen deklarierten Typ. Ganzzahl und Fliesskomma
    /// muessen trotzdem als das ankommen, was sie sind — und nicht als NULL.
    #[tokio::test]
    async fn berechnete_spalten_kommen_mit_ihrem_wert_an() {
        let datei = pfad("berechnet");
        let pool = offen(&datei, None).await;
        pool.execute("CREATE TABLE t (cent INTEGER)").await.expect("tabelle");
        pool.execute("INSERT INTO t VALUES (100), (201)").await.expect("insert");

        let zeilen = sqlx::query(
            "SELECT COUNT(*) AS anzahl, SUM(cent) AS summe, AVG(cent) AS mittel, \
             MAX(cent) / 2.0 AS halb, 'x' || 'y' AS wort FROM t",
        )
        .fetch_all(&pool)
        .await
        .expect("select");
        let json = zeile_zu_json(&zeilen[0]);

        assert_eq!(json["anzahl"], JsonValue::from(2i64));
        assert_eq!(json["summe"], JsonValue::from(301i64));
        assert!(json["summe"].is_i64(), "Eine Cent-Summe ist als Fliesskomma angekommen.");
        assert_eq!(json["mittel"], JsonValue::from(150.5));
        assert_eq!(json["halb"], JsonValue::from(100.5));
        assert_eq!(json["wort"], JsonValue::from("xy"));
        pool.close().await;
    }

    /// **Der Test, um dessentwillen dieses Modul existiert.**
    ///
    /// Ueber den Pool des Plugins bediente ein `PRAGMA key` nur eine Verbindung; hier
    /// bekommt jede ihren, weil er in den Verbindungsoptionen steht. Zwanzig Abfragen
    /// zwingen den Pool, mehrere zu oeffnen.
    #[tokio::test]
    async fn jede_verbindung_im_pool_bekommt_den_schluessel() {
        use crate::schluessel::Datenschluessel;

        let datei = pfad("pool-key");
        let dk = Datenschluessel::wuerfeln();
        let pragma = dk.als_pragma();

        let pool = offen(&datei, Some(pragma.clone())).await;
        pool.execute("CREATE TABLE probe (a INTEGER)").await.expect("tabelle");
        pool.execute("INSERT INTO probe VALUES (7)").await.expect("insert");
        pool.close().await;

        let pool = offen(&datei, Some(pragma)).await;
        for _ in 0..20 {
            let wert: i64 = sqlx::query_scalar("SELECT a FROM probe")
                .fetch_one(&pool)
                .await
                .expect("Eine Verbindung im Pool hatte den Schluessel nicht.");
            assert_eq!(wert, 7);
        }
        pool.close().await;
    }

    #[tokio::test]
    async fn integer_bleiben_integer() {
        let datei = pfad("typen");
        let pool = offen(&datei, None).await;
        pool.execute("CREATE TABLE t (cent INTEGER, text TEXT, quote REAL, leer TEXT)")
            .await
            .expect("tabelle");
        pool.execute("INSERT INTO t VALUES (-123456789, 'abc', 0.5, NULL)")
            .await
            .expect("insert");

        let zeilen = sqlx::query("SELECT * FROM t").fetch_all(&pool).await.expect("select");
        let json = zeile_zu_json(&zeilen[0]);

        // Der Punkt: ein Betrag in Cent darf die Naht nicht als Fliesskomma passieren.
        assert_eq!(json["cent"], JsonValue::from(-123_456_789i64));
        assert!(json["cent"].is_i64());
        assert_eq!(json["text"], JsonValue::from("abc"));
        assert_eq!(json["quote"], JsonValue::from(0.5));
        assert_eq!(json["leer"], JsonValue::Null);
        pool.close().await;
    }

    /// Der Hinweg — `integer_bleiben_integer` prueft nur den Rueckweg.
    ///
    /// `binden` ist die Stelle, an der JEDER Wert der Anwendung in die Datenbank geht:
    /// `db_execute` und `db_select` reichen beide durch sie hindurch. Sie stand lange
    /// nur unter dem Schutz des Uebersetzers, und das reichte, solange sich an ihr
    /// nichts aenderte. Mit sqlx 0.9 hat sie sich geaendert (`SqliteArguments` ohne
    /// Lifetime, dazu `AssertSqlSafe` um das zusammengesetzte SQL) — und eine Bindung,
    /// die den falschen Typ waehlt, uebersetzt weiterhin klaglos.
    ///
    /// **Zwei der Spalten sind so gewaehlt, dass der Fehler ueberhaupt sichtbar wird —
    /// gemessen, nicht ueberlegt.** Der erste Anlauf band einen Cent-Betrag in eine
    /// INTEGER-Spalte und blieb gruen, obwohl `binden` versuchsweise auf `f64`
    /// umgestellt war: SQLite ist dynamisch typisiert, und die AFFINITAET der Spalte
    /// macht aus einem ganzzahligen REAL wieder ein INTEGER. Der Test prueft dann die
    /// Reparatur der Datenbank statt der eigenen Naht.
    ///
    /// Deshalb steht hier beides: `roh` OHNE Typangabe (BLOB-Affinitaet, SQLite
    /// konvertiert nichts) und `gross` mit einem Wert jenseits von 2^53, den ein `f64`
    /// nicht mehr genau traegt. An dem einen faellt die falsche SORTE auf, an dem
    /// anderen der VERLUST.
    #[tokio::test]
    async fn binden_bringt_jede_json_sorte_unveraendert_hinein() {
        let datei = pfad("binden");
        let pool = offen(&datei, None).await;
        pool.execute(
            "CREATE TABLE t (cent INTEGER, wort TEXT, quote REAL, ja INTEGER, leer TEXT, \
             liste TEXT, roh, gross INTEGER)",
        )
        .await
        .expect("tabelle");

        // 2^53 + 1 — die kleinste ganze Zahl, die ein f64 nicht mehr von ihrem Nachbarn
        // unterscheiden kann. Als Betrag unrealistisch, als Zeuge genau richtig.
        const JENSEITS_VON_F64: i64 = 9_007_199_254_740_993;

        let werte = vec![
            JsonValue::from(-123_456_789i64),
            JsonValue::from("Rueckerstattung"),
            JsonValue::from(0.5f64),
            JsonValue::from(true),
            JsonValue::Null,
            serde_json::json!(["a", "b"]),
            JsonValue::from(-42i64),
            JsonValue::from(JENSEITS_VON_F64),
        ];
        let sql = String::from("INSERT INTO t VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        binden(sqlx::query(AssertSqlSafe(sql)), &werte)
            .execute(&pool)
            .await
            .expect("insert ueber binden");

        let zeilen = sqlx::query("SELECT * FROM t").fetch_all(&pool).await.expect("select");
        let json = zeile_zu_json(&zeilen[0]);

        assert_eq!(json["cent"], JsonValue::from(-123_456_789i64));
        assert_eq!(json["wort"], JsonValue::from("Rueckerstattung"));
        assert_eq!(json["quote"], JsonValue::from(0.5));
        // Ohne Affinitaet gibt es nichts, was eine falsche Bindung wieder geradezieht:
        // ein als REAL gebundener Wert kaeme hier als REAL zurueck.
        assert_eq!(
            json["roh"],
            JsonValue::from(-42i64),
            "Eine Ganzzahl ist als Fliesskomma durch die Naht gegangen."
        );
        assert!(json["roh"].is_i64());
        // Und hier waere es nicht nur die falsche Sorte, sondern ein anderer Wert.
        assert_eq!(
            json["gross"],
            JsonValue::from(JENSEITS_VON_F64),
            "Der Wert hat auf dem Weg durch die Naht an Genauigkeit verloren."
        );
        // SQLite kennt kein BOOLEAN; `true` wird zur 1 und kommt als Ganzzahl zurueck.
        assert_eq!(json["ja"], JsonValue::from(1i64));
        assert_eq!(json["leer"], JsonValue::Null);
        // Arrays und Objekte gehen als JSON-Text hinein — dieselbe Wahl wie im Plugin.
        assert_eq!(json["liste"], JsonValue::from(r#"["a","b"]"#));
        pool.close().await;
    }

    #[tokio::test]
    async fn ein_falscher_schluessel_faellt_beim_pruefzugriff_auf() {
        use crate::schluessel::Datenschluessel;

        let datei = pfad("falscher-key");
        let echt = Datenschluessel::wuerfeln();
        let pool = offen(&datei, Some(echt.als_pragma())).await;
        pool.execute("CREATE TABLE probe (a INTEGER)").await.expect("tabelle");
        pool.close().await;

        // Ein Pool laesst sich auch mit falschem Schluessel ANLEGEN — erst der Zugriff
        // faellt um. Genau deshalb prueft `datenbank_oeffnen` mit einer echten Abfrage.
        let falsch = Datenschluessel::wuerfeln();
        let pool = offen(&datei, Some(falsch.als_pragma())).await;
        assert!(
            sqlx::query("SELECT count(*) FROM sqlite_master").fetch_one(&pool).await.is_err(),
            "Der falsche Schluessel kam durch die Pruefabfrage."
        );
        pool.close().await;
    }
}
