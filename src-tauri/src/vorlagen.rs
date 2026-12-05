// Die beiden Chiffre-Bibliotheken muessen dieselbe Datei lesen.
//
// Die App verschluesselt mit SQLCipher (ueber sqlx, `libsqlite3-sys`), der Server mit
// SQLite3 Multiple Ciphers (`better-sqlite3-multiple-ciphers`, Chiffre `sqlcipher`,
// `legacy=4`). Beide sollen das SQLCipher-4-Format schreiben und lesen — aber „sollen"
// ist eine Zusage der Bibliotheken, und sie koennte bei einem Update brechen (andere
// Voreinstellung fuer Seitengroesse, KDF oder HMAC), ohne dass eine der beiden Seiten
// allein es merkt: jede liest ihre eigenen Dateien weiter.
//
// Deshalb zwei feste Vorlagen im Repo (`server/vorlagen/`), je von einer Seite
// geschrieben, mit erfundenem Inhalt und einem offensichtlichen Testschluessel. Dieser
// Test liest BEIDE; sein Gegenstueck im Server (`server/vorlagen.test.ts`) ebenso. Faellt
// eine Richtung, steht hier oder dort rot, welche.
//
// Die Endung ist `.sqlcipher` und nicht `.db`: `.db` weisen `.gitignore` und der
// Muster-Guard ab, und das mit Grund — eine Datenbankdatei im Repo ist sonst der Weg, auf
// dem ein echter Bestand hineingerutscht waere. Eine Ausnahme fuer `.db` wuerde den Schutz
// fuer alle uebrigen aufweichen.
//
// **Die Vorlagen sind feste Dateien, keine Testausgabe.** Wuerde jeder Lauf sie frisch
// schreiben, pruefte jede Seite nur sich selbst. Neu erzeugt wird nur auf Anweisung:
//
//     cargo test --manifest-path src-tauri/Cargo.toml --lib vorlagen::erzeugen -- --ignored
//     npx vite-node server/vorlagenErzeugen.ts
//
// Beide Befehle laufen im Wurzelverzeichnis des Projekts. Die Dateien aendern sich bei
// jedem Erzeugen (SQLCipher schreibt ein neues Salz), der Inhalt nicht.

use std::path::{Path, PathBuf};

use serde_json::{json, Value as JsonValue};
use sqlx::{Executor, SqlitePool};

use crate::datenbank::{pool_anlegen_mit_schluessel, pool_mit_schluessel, zeile_zu_json};
use crate::schluessel::Datenschluessel;

/// Die Bytes 0x00 bis 0x1f, als Wiederherstellungscode — ein Schluessel, dem man ansieht,
/// dass er nirgends ein echter ist. Derselbe Wert steht in `server/vorlagen.ts`.
const TESTCODE: &str = "AAAQ-EAYE-AUDA-OCAJ-BIFQ-YDIO-B4IB-CEQT-CQKR-MFYY-DENB-WHA5-DYPQ";

/// Das, was `PRAGMA key` bekommt. Steht hier ausgeschrieben, damit ein Test es gegen die
/// Ableitung aus dem Code prueft — und der Server prueft dieselbe Zeichenkette.
const TESTPRAGMA: &str = "\"x'000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f'\"";

fn vorlagenordner() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("server").join("vorlagen")
}

/// Was in beiden Vorlagen steht. Erfunden; die Werte sind so gewaehlt, dass jede
/// Verwechslung der Bibliotheken auffaellt: ein Betrag jenseits von 32 Bit, Umlaute und
/// ein Zeichen ausserhalb von Latin-1, ein Fliesskomma, NULL und ein BLOB mit 0x00 und 0xff.
const INHALT: [&str; 3] = [
    "CREATE TABLE vorlage (id INTEGER PRIMARY KEY, text TEXT, cent INTEGER, quote REAL, daten BLOB)",
    "INSERT INTO vorlage VALUES (1, 'Grüße aus Äußerland — ✓', 123456789012, 0.5, x'0001feff')",
    "INSERT INTO vorlage VALUES (2, NULL, -5, NULL, NULL)",
];

fn erwartet() -> JsonValue {
    json!([
        { "id": 1, "text": "Grüße aus Äußerland — ✓", "cent": 123456789012i64, "quote": 0.5, "daten": [0, 1, 254, 255] },
        { "id": 2, "text": null, "cent": -5, "quote": null, "daten": null }
    ])
}

async fn zeilen(pool: &SqlitePool) -> JsonValue {
    let rows = sqlx::query("SELECT id, text, cent, quote, daten FROM vorlage ORDER BY id")
        .fetch_all(pool)
        .await
        .expect("Die Vorlage liess sich nicht lesen.");
    JsonValue::Array(rows.iter().map(zeile_zu_json).collect())
}

/// Eine Kopie im Temp-Verzeichnis: SQLite legt beim Oeffnen `-wal`/`-shm` an und darf die
/// feste Vorlage im Repo nicht veraendern.
fn kopie(name: &str) -> PathBuf {
    let quelle = vorlagenordner().join(name);
    let ziel = std::env::temp_dir().join(format!("moneymanager-vorlage-{}-{name}", std::process::id()));
    let _ = std::fs::remove_file(&ziel);
    std::fs::copy(&quelle, &ziel).unwrap_or_else(|e| {
        panic!("Vorlage {} fehlt ({e}). Erzeugen: siehe Kopf von vorlagen.rs.", quelle.display())
    });
    ziel
}

#[test]
fn der_testcode_ergibt_das_erwartete_pragma() {
    let dk = Datenschluessel::aus_wiederherstellungscode(TESTCODE).expect("Testcode");
    assert_eq!(dk.als_pragma(), TESTPRAGMA);
}

#[tokio::test]
async fn die_vorlage_von_rust_liest_sich_in_rust() {
    let pfad = kopie("von-rust.sqlcipher");
    let pool = pool_mit_schluessel(&pfad, TESTPRAGMA).await.expect("oeffnen");
    assert_eq!(zeilen(&pool).await, erwartet());
    pool.close().await;
}

/// Die Richtung, die ohne diese Datei niemand pruefte: was der SERVER schreibt, muss die
/// App lesen koennen — sonst waere ein Bestand, der auf dem Pi liegt, in der App wertlos.
#[tokio::test]
async fn die_vorlage_von_node_liest_sich_in_rust() {
    let pfad = kopie("von-node.sqlcipher");
    let pool = pool_mit_schluessel(&pfad, TESTPRAGMA).await.expect("oeffnen");
    assert_eq!(zeilen(&pool).await, erwartet());
    pool.close().await;
}

#[tokio::test]
async fn beide_vorlagen_bleiben_mit_falschem_schluessel_zu() {
    let falsch = format!("\"x'{}'\"", "ff".repeat(32));
    for name in ["von-rust.sqlcipher", "von-node.sqlcipher"] {
        let pfad = kopie(name);
        let pool = pool_mit_schluessel(&pfad, &falsch).await;
        // Ein Pool entsteht auch mit falschem Schluessel; erst die erste Abfrage faellt um.
        let offen = match pool {
            Ok(p) => sqlx::query("SELECT count(*) FROM sqlite_master").fetch_one(&p).await.is_ok(),
            Err(_) => false,
        };
        assert!(!offen, "{name} liess sich mit einem falschen Schluessel lesen.");
    }
}

/// Schreibt die Vorlage der Rust-Seite neu. `#[ignore]`: nur auf Anweisung, siehe Kopf.
#[tokio::test]
#[ignore = "erzeugt die feste Vorlage neu; nur auf Anweisung"]
async fn erzeugen() {
    let ziel = vorlagenordner().join("von-rust.sqlcipher");
    std::fs::create_dir_all(vorlagenordner()).expect("Ordner");
    let _ = std::fs::remove_file(&ziel);
    let pool = pool_anlegen_mit_schluessel(&ziel, TESTPRAGMA).await.expect("anlegen");
    for sql in INHALT {
        pool.execute(sql).await.expect("Inhalt");
    }
    // Eine einzelne Datei, kein WAL: die Vorlage soll als eine Datei im Repo liegen und
    // sich ohne `-wal` lesen lassen.
    pool.execute("PRAGMA journal_mode = DELETE").await.expect("journal_mode");
    pool.close().await;
    println!("{} geschrieben.", ziel.display());
}
