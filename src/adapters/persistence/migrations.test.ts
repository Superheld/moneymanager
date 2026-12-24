// Migrations-Tests gegen ein echtes In-Memory-SQLite (sql.js, WASM — kein nativer Build,
// CI-tauglich). Validiert die Kette v1–v13 ohne Tauri-Runtime: Schema entsteht sauber,
// alle ALTERs greifen, der Dedup-Index erzwingt die 1:1-Garantie, und die Migration läuft
// auch inkrementell (von einer älteren DB vorwärts). Das ist die Schicht, die reine
// Core-Tests prinzipiell nicht erreichen.

import { beforeAll, describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type SqlJsStatic, type Database } from "sql.js";
import { MIGRATIONS } from "./migrations";
import { migrate, type MigrationsDb } from "./db";

const require = createRequire(import.meta.url);
let SQL: SqlJsStatic;

beforeAll(async () => {
  SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
});

/**
 * Wendet die Migrationen im Versionsbereich (from, to] an — wie db.ts, aber gegen sql.js.
 *
 * Die Bedingungen aus `migrate()` gehören hierher gespiegelt, sonst prüft der Test etwas
 * anderes als die App tut. `-- @wennTabelle x` überspringt ein Statement, wenn `x` fehlt;
 * gebraucht beim Umbau einer Tabelle, deren Quelle im zweiten Durchgang schon weg ist.
 *
 * Ebenso gespiegelt: `ALTER TABLE … ADD/DROP COLUMN` wird übersprungen, wenn die Spalte
 * schon da ist bzw. schon fehlt. Ohne das scheitert jeder zweite Durchgang an „duplicate
 * column name" oder „no such column" — und der Test meldete einen Fehler, den die App
 * gar nicht hat, weil `migrate()` beides abfängt.
 *
 * Die Regel dahinter gilt über diese Datei hinaus: was `migrate()` prüft, prüft `apply()`
 * mit. Jede Abweichung heisst, dass der Test etwas anderes misst als die App tut.
 */
function apply(db: Database, from = 0, to = Infinity): void {
  const bedingung = (sql: string) => sql.match(/^\s*--\s*@wennTabelle\s+(\w+)/i)?.[1];
  const spaltenbedingung = (sql: string) => sql.match(/^\s*--\s*@wennSpalte\s+(\w+)\.(\w+)/i);
  const leerbedingung = (sql: string) => sql.match(/^\s*--\s*@wennLeer\s+(\w+)/i)?.[1];
  const istLeer = (name: string) => Number(db.exec(`SELECT COUNT(*) FROM ${name}`)[0].values[0][0]) === 0;
  const hatTabelle = (name: string) =>
    db.exec(`SELECT name FROM sqlite_master WHERE type='table' AND name='${name}'`).length > 0;
  const zugang = (sql: string) => sql.match(/^\s*ALTER\s+TABLE\s+(\w+)\s+ADD\s+COLUMN\s+(\w+)/i);
  const abgang = (sql: string) => sql.match(/^\s*ALTER\s+TABLE\s+(\w+)\s+DROP\s+COLUMN\s+(\w+)/i);
  const hatSpalte = (tabelle: string, spalte: string) => {
    const r = db.exec(`PRAGMA table_info(${tabelle})`);
    return r.length > 0 && r[0].values.some((z) => String(z[1]) === spalte);
  };

  for (const m of MIGRATIONS) {
    if (m.version > from && m.version <= to) {
      for (const sql of m.sql) {
        const noetig = bedingung(sql);
        if (noetig && !hatTabelle(noetig)) continue;
        const leer = leerbedingung(sql);
        if (leer && !(hatTabelle(leer) && istLeer(leer))) continue;
        const noetigeSpalte = spaltenbedingung(sql);
        if (noetigeSpalte && !hatSpalte(noetigeSpalte[1], noetigeSpalte[2])) continue;
        const dazu = zugang(sql);
        if (dazu && hatSpalte(dazu[1], dazu[2])) continue;
        const weg = abgang(sql);
        if (weg && !hatSpalte(weg[1], weg[2])) continue;
        db.run(sql);
      }
    }
  }
}

function tabellen(db: Database): string[] {
  const r = db.exec("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name");
  return r.length ? r[0].values.map((row) => String(row[0])) : [];
}

function spalten(db: Database, tabelle: string): string[] {
  const r = db.exec(`PRAGMA table_info(${tabelle})`);
  if (!r.length) return [];
  const i = r[0].columns.indexOf("name");
  return r[0].values.map((row) => String(row[i]));
}

function indexExistiert(db: Database, name: string): boolean {
  const r = db.exec(`SELECT name FROM sqlite_master WHERE type='index' AND name='${name}'`);
  return r.length > 0 && r[0].values.length > 0;
}

const ERWARTETE_TABELLEN = [
  "bankkonto_zuordnung", "bankzugang", // v26 — Bankzugang für den FinTS-Direktabruf
  "buchung_journal", // v53 — was mit einer Buchung geschah, nicht nur ihr letzter Stand
  "budget",
  "budget_artwechsel",
  "budget_betrag",
  "depot", "depotposition", "depotwert", // v38 — Depots: Beobachtungen statt Buchungen
  "dubletten_freigabe", // v34 — „kein Duplikat", von Hand festgehalten
  "einstellung",
  "geraet", // v92 — Zugänge am Server (v93: mit Art und Rechten); die App legt die Tabelle an und benutzt sie nicht
  "geraet_passkey", // v95 — Passkeys je Gerät am Server; die App legt die Tabelle an und benutzt sie nicht
  "import_lauf", "ist_buchung",
  "ist_buchung_aufteilung", "kategorie", "klassifikator_modell",
  "kontostand_anker", // v35 — was an einem Stichtag wirklich auf dem Konto lag
  "merkmal_ausschluss",
  "person",
  // v65 — aus dem Inventar wurden Rücklagen: Ziel und Frist optional, freie Rate
  "ruecklage", "ruecklage_ausbuchung",
  // v79 — eine Rücklage: die Reihe der freien Raten und die ausdrückliche Zuordnung
  "ruecklage_rate",
  "ruecklage_zielaenderung", // v102 — Ziel und Endmonat ab einem Monat geändert
  "ruecklage_zuordnung",
  "server_geheimnis", // v94 — was nur der Server haelt (Passwort-Hash, spaeter DK-Nummer und PINs); die App legt die Tabelle an und benutzt sie nicht
  "server_zeitplan", "server_zeitplan_zugang", // v96 — Zeitplan des täglichen Abrufs und sein Zustand je Zugang; die App legt die Tabellen an und benutzt sie nicht
  "trainingslauf", // v75 — jedes Training mit Konfiguration, Kennzahlen, Vorhersagen
  // v44 — der Beleg und was wir daraus gemacht haben, getrennt nach Lebenszyklus
  "umsatz_roh", "umsatz_verarbeitung",
  // v47 — die Zuordnung steht jetzt an der Buchung, `vertrag_zuordnung` ist weg
  // v77 — Schulden als Beobachtungen: Stammsatz und die Reihe der Restschulden
  "verbindlichkeit", "verbindlichkeit_stand",
  // v77 — Vermögenswerte, nach demselben Muster wie das Depot
  "vermoegensgegenstand", "vermoegenswert",
  "vertrag", "vertrag_erkennung",
  // v70 — was die Bank kennt und noch nicht gebucht hat: eine Beobachtung mit
  // Verfallsdatum, deshalb neben `kontostand_anker` und nicht in `umsatz_roh`
  "vormerkung",
  // v78 — das Vorsorgeziel und die Reihe seiner Annahmen (gültig ab einem Monat)
  "vorsorgeziel", "vorsorgeziel_annahme",
  "zahlungskonto", // `zahlungsregel` ist seit v84 im Vertrag aufgegangen
];

describe("Migration 40 — Kontoklasse vorbelegen", () => {
  it("belegt jedes Konto vor und trifft beim Depot etwas anderes", () => {
    const db = new SQL.Database();
    apply(db);
    db.run(
      `INSERT INTO zahlungskonto (id, bezeichnung, typ, klasse, inhaber_ids, kontostand)
       VALUES ('a', 'Giro', 'Giro', NULL, '[]', 0), ('b', 'Depot', 'Depot', NULL, '[]', 0)`,
    );
    // Die Vorbelegung noch einmal fahren — die Statements sind wiederholbar formuliert.
    db.run("UPDATE zahlungskonto SET klasse = 'vorsorge' WHERE klasse IS NULL AND typ = 'Depot'");
    db.run("UPDATE zahlungskonto SET klasse = 'liquide'  WHERE klasse IS NULL");

    const zeilen = db.exec("SELECT id, klasse FROM zahlungskonto ORDER BY id")[0].values;
    expect(zeilen).toEqual([
      ["a", "liquide"],
      ["b", "vorsorge"],
    ]);
    db.close();
  });

  it("überschreibt eine gesetzte Klasse nicht", () => {
    // `WHERE klasse IS NULL` ist der Grund: ein zweiter Lauf darf die Wahl des Nutzers
    // nicht zurücksetzen.
    const db = new SQL.Database();
    apply(db);
    db.run(
      `INSERT INTO zahlungskonto (id, bezeichnung, typ, klasse, inhaber_ids, kontostand)
       VALUES ('a', 'Depot', 'Depot', 'liquide', '[]', 0)`,
    );
    db.run("UPDATE zahlungskonto SET klasse = 'vorsorge' WHERE klasse IS NULL AND typ = 'Depot'");

    expect(db.exec("SELECT klasse FROM zahlungskonto")[0].values).toEqual([["liquide"]]);
    db.close();
  });
});

describe("Migrationen — frische Anwendung der ganzen Kette", () => {
  it("legt alle erwarteten Tabellen an", () => {
    const db = new SQL.Database();
    apply(db);
    expect(tabellen(db)).toEqual(ERWARTETE_TABELLEN);
    db.close();
  });

  it("hat die nachträglich per ALTER ergänzten Spalten", () => {
    const db = new SQL.Database();
    apply(db);
    // v8
    expect(spalten(db, "zahlungskonto")).toContain("kontostand");
    // v84 — die Zahlung am Vertrag (vorher v2/v3/v66 an `zahlungsregel`)
    expect(spalten(db, "vertrag")).toEqual(
      expect.arrayContaining(["betrag", "rhythmus", "erste_zahlung", "charakter", "konto_id", "gegenkonto_id", "kategorie_id"]),
    );
    // v17, seit v65 an `ruecklage`
    expect(spalten(db, "ruecklage")).toEqual(
      expect.arrayContaining(["konto_id", "ziel", "frist_monate", "rate", "beginn"]),
    );
    // v82 — Kauf und Nutzungsdauer, nur für die Anzeige des Wertverlusts
    expect(spalten(db, "ruecklage")).toEqual(
      expect.arrayContaining(["kauf_datum", "kauf_preis", "nutzungsdauer_monate"]),
    );
    // v87 — die Art der Rücklage (Wertverlust oder Sparrate)
    expect(spalten(db, "ruecklage")).toContain("gruppe");
    // v88 — der Anfangsbestand und seine Spalte am Abschluss
    expect(spalten(db, "ruecklage")).toContain("anfangsbestand");
    expect(spalten(db, "ruecklage_ausbuchung")).toContain("zyklus_anfang");
    // v89 — die Buchung des Kaufs und ihre Spalte am Abschluss
    expect(spalten(db, "ruecklage")).toContain("kauf_buchung_id");
    expect(spalten(db, "ruecklage_ausbuchung")).toContain("zyklus_kauf_buchung_id");
    // v90 — Name und Tragebeginn am Budget mit Übertrag
    expect(spalten(db, "budget")).toEqual(expect.arrayContaining(["bezeichnung", "traegt_ab"]));
    // v91 — Gläubiger-ID und Gegen-IBAN an der Vormerkung
    expect(spalten(db, "vormerkung")).toEqual(expect.arrayContaining(["glaeubiger_id", "gegenpartei_iban"]));
    // v93 — Art und Rechte eines Zugangs am Server
    expect(spalten(db, "geraet")).toEqual(expect.arrayContaining(["art", "rechte"]));
    // v23 — der Vertrag trägt die Kategorie, an der die Kategorisierungs-Kette hängt
    expect(spalten(db, "vertrag")).toContain("kategorie_id");
    // v9/v10/v11/v13
    expect(spalten(db, "umsatz_roh")).toContain("glaeubiger_id"); // v16, seit v44 in umsatz_roh
    expect(spalten(db, "ist_buchung")).toEqual(
      expect.arrayContaining(["notiz", "transfer_id", "gegenkonto_id", "roh_hash", "kategorie_herkunft"]), // kategorie_herkunft: v20
    );
    // v37 — das Bankfaehigkeitsprofil am Zugang, das getragene Format an der Zuordnung
    expect(spalten(db, "bankzugang")).toContain("profil");
    expect(spalten(db, "bankkonto_zuordnung")).toContain("letztes_format");
    // v39 — die Reparatur von v38. `kennung` identifiziert eine Position innerhalb eines
    // Stichtags; ohne sie schlaegt der erste Depotabruf fehl.
    expect(spalten(db, "depotposition")).toContain("kennung");
    // v40 — wofuer ein Konto da ist, und damit ob sein Saldo als verfuegbar zaehlt
    expect(spalten(db, "zahlungskonto")).toContain("klasse");
    db.close();
  });

  /**
   * v20 fügt die Spalte MIT Default hinzu — und der Default ist die eigentliche Aussage
   * der Migration: der Bestand kam über den Import und das FG-Remapping herein, also
   * automatisch. Ohne ihn stünde dort NULL, und der erste rückwirkende Lauf müsste raten,
   * ob er den ganzen Bestand anfassen darf.
   */
  it("gibt bestehenden Ist-Buchungen die Kategorie-Herkunft „automatisch“ (v20)", () => {
    const db = new SQL.Database();
    apply(db, 0, 19); // Stand VOR der neuen Spalte
    db.run(
      `INSERT INTO ist_buchung (id, datum, betrag, konto_id, kategorie_id, charakter, quelle)
       VALUES ('alt', '2026-01-15', -1234, 'k1', 'kat-lebensmittel', 'Aufwand', 'import')`,
    );

    apply(db, 19, 20);

    const r = db.exec("SELECT kategorie_herkunft FROM ist_buchung WHERE id = 'alt'");
    expect(String(r[0].values[0][0])).toBe("automatisch");
    db.close();
  });

  it("legt die Einstellungs-Tabelle an (v12, Key/Value)", () => {
    const db = new SQL.Database();
    apply(db);
    expect(spalten(db, "einstellung")).toEqual(["schluessel", "wert"]);
    db.close();
  });

  it("legt Import-Lauf und Umsatz mit Dedup-Indizes an (v14, seit v44 zweigeteilt)", () => {
    const db = new SQL.Database();
    apply(db);
    expect(spalten(db, "import_lauf")).toEqual(
      expect.arrayContaining(["quelle", "zeitpunkt", "dateiname", "eingelesen", "neu", "duplikate"]),
    );
    // Der Beleg trägt, was die Quelle lieferte …
    expect(spalten(db, "umsatz_roh")).toEqual(
      expect.arrayContaining([
        "lauf_id", "buchungstag", "betrag", "roh_hash", "native_id",
      ]),
    );
    // … der Stand, was wir daraus gemacht haben. Die Trennung ist der Punkt: keine dieser
    // Spalten darf zurück in den Beleg wandern.
    expect(spalten(db, "umsatz_verarbeitung")).toEqual(
      expect.arrayContaining([
        "zahlungskonto_id", "status", "vorschlag_kategorie_id", "vorschlag_charakter",
        "vorschlag_quelle", "istbuchung_id", "geaendert_am",
      ]),
    );
    expect(spalten(db, "umsatz_roh")).not.toContain("status");
    // Die Kontozuordnung ist korrigierbar (der Verbuchen-Dialog lässt sie ändern) und
    // deshalb kein Beleg — sonst wäre der Beleg an dieser Stelle doch beschreibbar.
    expect(spalten(db, "umsatz_roh")).not.toContain("zahlungskonto_id");
    // Das Format steht am LAUF und nur dort — eine Zeile gehört zu genau einem Lauf.
    expect(spalten(db, "umsatz_roh")).not.toContain("format");
    expect(spalten(db, "import_lauf")).toContain("format");
    expect(indexExistiert(db, "ix_umsatz_roh_hash")).toBe(true);
    expect(indexExistiert(db, "ix_umsatz_roh_native")).toBe(true);
    db.close();
  });
});

describe("Inkrementelle Migration von einer älteren DB", () => {
  it("wendet v9–v11 auf eine v8-DB an, ohne Fehler", () => {
    const db = new SQL.Database();
    apply(db, 0, 8); // alte DB: bis v8
    expect(tabellen(db)).not.toContain("ist_buchung");
    apply(db, 8); // nachziehen
    expect(tabellen(db)).toContain("ist_buchung");
    expect(spalten(db, "ist_buchung")).toEqual(
      expect.arrayContaining(["notiz", "transfer_id", "gegenkonto_id"]),
    );
    db.close();
  });
});

describe("Alpha-Aufräumen (v18)", () => {
  it("räumt Szenario-Tabellen und Ersatz-Topf-Spalten ab, wenn es sie gab", () => {
    const db = new SQL.Database();
    apply(db, 0, 17); // Stand vor dem Aufräumen
    expect(tabellen(db)).toEqual(expect.arrayContaining(["szenario", "szenario_posten"]));
    expect(spalten(db, "topf")).toEqual(
      expect.arrayContaining(["wiederbeschaffung", "nutzungsdauer_monate", "inventar_id"]),
    );

    apply(db, 17, 18); // NUR v18 — v31 räumt die Tabelle später ganz ab.

    expect(tabellen(db)).not.toContain("szenario");
    expect(tabellen(db)).not.toContain("szenario_posten");
    expect(spalten(db, "topf")).toEqual(["id", "typ", "bezeichnung", "start", "kategorie_id", "schaetzbetrag", "frist_monate", "zufuehrung_pro_monat", "sparziel"]);
    db.close();
  });
});

describe("Budget-Umbau (v30/v31)", () => {
  it("überführt ein Bestandsbudget in die neue Form und wählt ein Konto", () => {
    const db = new SQL.Database();
    apply(db, 0, 29);
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('giro','Girokonto','Giro','[]')");
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('bar','Bargeld','Bargeld','[]')");
    db.run("INSERT INTO budget (id, kategorie_id, rahmen, periode) VALUES ('b1','k1',43000,'monatlich')");
    db.run("INSERT INTO budget (id, kategorie_id, rahmen, periode) VALUES ('b2','k2',480000,'jaehrlich')");

    apply(db, 29, 30);

    const zeilen = db.exec("SELECT id, betrag_pro_monat, art, konto_id, start FROM budget ORDER BY id")[0].values;
    // Das jährliche Budget wird auf seinen Monatsanteil umgerechnet, nicht abgeschnitten.
    expect(zeilen).toEqual([
      ["b1", 43000, "monatlich", "giro", "2026-08-01"],
      ["b2", 40000, "monatlich", "giro", "2026-08-01"],
    ]);
    db.close();
  });

  it("räumt erst danach ab — und übersteht einen Abbruch dazwischen", () => {
    // Der Grund für die Trennung in zwei Versionen: v30 LIEST periode und rahmen. Liefe
    // das Abräumen in derselben Version und bräche der Lauf dazwischen ab, fände v30
    // beim nächsten Start die Spalten nicht mehr — SQLite prüft Spaltennamen beim
    // Parsen, und die App käme nicht mehr hoch.
    const db = new SQL.Database();
    apply(db, 0, 30);
    expect(spalten(db, "budget")).toContain("rahmen");
    expect(tabellen(db)).toContain("topf");

    apply(db, 30, 31);

    expect(spalten(db, "budget")).not.toContain("rahmen");
    expect(spalten(db, "budget")).not.toContain("periode");
    expect(tabellen(db)).not.toContain("topf");
    expect(spalten(db, "ist_buchung")).not.toContain("verwendung_topf_id");
    db.close();
  });
});

describe("Kontostands-Anker (v35/v36)", () => {
  it("macht aus dem zuletzt gemeldeten Saldo den ersten Anker", () => {
    // Sonst begänne die Historie bei null und die erste brauchbare Aussage („seit wann
    // stimmt es nicht mehr?") käme erst nach dem übernächsten Abruf.
    const db = new SQL.Database();
    apply(db, 0, 34);
    db.run(
      `INSERT INTO bankkonto_zuordnung (zugang_id, schluessel, zahlungskonto_id, bank_saldo, bank_saldo_datum)
       VALUES ('z1', 's1', 'giro', 145678, '2026-08-20')`,
    );
    // Ein Konto ohne gemeldeten Stand darf keinen Anker erzeugen.
    db.run(
      `INSERT INTO bankkonto_zuordnung (zugang_id, schluessel, zahlungskonto_id)
       VALUES ('z1', 's2', 'depot')`,
    );

    apply(db, 34, 35);

    expect(db.exec("SELECT konto_id, datum, herkunft, betrag FROM kontostand_anker")[0].values).toEqual([
      ["giro", "2026-08-20", "bank", 145678],
    ]);
    db.close();
  });

  it("läuft zweimal, ohne zu doppeln", () => {
    const db = new SQL.Database();
    apply(db, 0, 34);
    db.run(
      `INSERT INTO bankkonto_zuordnung (zugang_id, schluessel, zahlungskonto_id, bank_saldo, bank_saldo_datum)
       VALUES ('z1', 's1', 'giro', 145678, '2026-08-20')`,
    );
    apply(db, 34, 35);
    apply(db, 34, 35);
    expect(db.exec("SELECT count(*) FROM kontostand_anker")[0].values).toEqual([[1]]);
    db.close();
  });

  it("räumt die alten Spalten erst in der NÄCHSTEN Version ab", () => {
    // Getrennte Versionen, weil v35 sie liest: bräche der Lauf dazwischen ab, liefe v35
    // beim nächsten Start gegen fehlende Spalten und die App käme nicht mehr hoch.
    const db = new SQL.Database();
    apply(db, 0, 35);
    expect(spalten(db, "bankkonto_zuordnung")).toContain("bank_saldo");
    apply(db, 35, 36);
    expect(spalten(db, "bankkonto_zuordnung")).not.toContain("bank_saldo");
    expect(spalten(db, "bankkonto_zuordnung")).not.toContain("bank_saldo_datum");
    db.close();
  });
});

describe("Verwaiste Umsätze (v33)", () => {
  function umsatz(db: InstanceType<typeof SQL.Database>, id: string, istId: string | null) {
    db.run(
      `INSERT INTO umsatz (id, lauf_id, zahlungskonto_id, buchungstag, betrag, waehrung,
         gegenpartei, verwendungszweck, roh_hash, status, istbuchung_id)
       VALUES (?, 'l1', 'giro', '2026-08-11', -5700, 'EUR', 'Laden', 'Zweck', ?, 'verbucht', ?)`,
      [id, `h-${id}`, istId],
    );
  }

  it("legt weg, was auf eine gelöschte Buchung zeigt — und lässt den Rest in Ruhe", () => {
    const db = new SQL.Database();
    apply(db, 0, 32);
    db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle) VALUES ('b-da','2026-08-11',-5700,'giro','Aufwand','import')");
    umsatz(db, "u-heil", "b-da");
    umsatz(db, "u-verwaist", "b-weg");
    umsatz(db, "u-ohne", null);

    apply(db, 32, 33);

    const zeilen = db.exec("SELECT id, status, istbuchung_id FROM umsatz ORDER BY id")[0].values;
    expect(zeilen).toEqual([
      ["u-heil", "verbucht", "b-da"],
      ["u-ohne", "verworfen", null],
      ["u-verwaist", "verworfen", null],
    ]);
    db.close();
  });

  it("ein zweiter Durchgang ändert nichts", () => {
    const db = new SQL.Database();
    apply(db, 0, 32);
    umsatz(db, "u-verwaist", "b-weg");
    apply(db, 32, 33);
    const vorher = db.exec("SELECT id, status FROM umsatz")[0].values;
    apply(db, 32, 33);
    expect(db.exec("SELECT id, status FROM umsatz")[0].values).toEqual(vorher);
    db.close();
  });
});


describe("Migration 44 — Beleg und Verarbeitung trennen", () => {
  /** Eine Umsatzzeile im ALTEN Schema (vor v44), wie sie im Bestand steht. */
  function altzeile(
    db: InstanceType<typeof SQL.Database>,
    id: string,
    over: { status?: string; istId?: string | null; valuta?: string } = {},
  ) {
    db.run(
      `INSERT INTO umsatz (id, lauf_id, zahlungskonto_id, buchungstag, valuta, betrag,
         waehrung, gegenpartei, verwendungszweck, roh_hash, status, istbuchung_id,
         vorschlag_charakter, vorschlag_quelle)
       VALUES (?, 'l1', 'giro', '2026-08-11', ?, -5700, 'EUR', 'Kesselmann', 'Rechnung', ?,
               ?, ?, 'Aufwand', 'regel')`,
      [id, over.valuta ?? null, `h-${id}`, over.status ?? "neu", over.istId ?? null],
    );
  }

  function vorbereitet() {
    const db = new SQL.Database();
    apply(db, 0, 43);
    db.run("INSERT INTO import_lauf (id, quelle, zeitpunkt) VALUES ('l1','fints','2026-08-11T09:00:00.000Z')");
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('giro','Girokonto','Giro','[]')");
    return db;
  }

  it("verteilt jede Zeile auf Beleg und Verarbeitungsstand", () => {
    const db = vorbereitet();
    altzeile(db, "u1", { valuta: "2026-08-12" });
    apply(db, 43, 44);

    expect(db.exec("SELECT gegenpartei, valuta FROM umsatz_roh WHERE id='u1'")[0].values)
      .toEqual([["Kesselmann", "2026-08-12"]]);
    expect(db.exec("SELECT status, vorschlag_quelle, zahlungskonto_id FROM umsatz_verarbeitung WHERE umsatz_id='u1'")[0].values)
      .toEqual([["neu", "regel", "giro"]]);
    // Die alte Tabelle ist weg — nicht zurückgelassen, damit niemand versehentlich
    // weiterhin dorthin schreibt.
    expect(db.exec("SELECT name FROM sqlite_master WHERE name='umsatz'")).toEqual([]);
    db.close();
  });

  /**
   * Am echten Bestand gemessen und der Grund, warum diese Migration mehr tut als kopieren:
   * es stehen Zeilen auf „verbucht", deren Buchung es nicht mehr gibt. Mit dem
   * Fremdschlüssel auf `ist_buchung` scheiterte das Kopieren daran — und zwar NUR in der
   * App, weil sqlx Fremdschlüssel einschaltet und die sqlite3-CLI nicht.
   */
  it("stellt eine Zeile zurück, deren Buchung es nicht mehr gibt", () => {
    const db = vorbereitet();
    db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle) VALUES ('b-da','2026-08-11',-5700,'giro','Aufwand','import')");
    altzeile(db, "u-heil", { status: "verbucht", istId: "b-da" });
    altzeile(db, "u-verwaist", { status: "verbucht", istId: "b-weg" });

    apply(db, 43, 44);

    const zeilen = db.exec("SELECT umsatz_id, status, istbuchung_id FROM umsatz_verarbeitung ORDER BY umsatz_id")[0].values;
    expect(zeilen).toEqual([
      ["u-heil", "verbucht", "b-da"],
      // Zurück auf „neu" und NICHT gelöscht: die Zeile steht wieder in der Durchsicht,
      // die Entscheidung trifft ein Mensch.
      ["u-verwaist", "neu", null],
    ]);
    // Der Beleg bleibt in jedem Fall erhalten.
    expect(db.exec("SELECT COUNT(*) FROM umsatz_roh")[0].values).toEqual([[2]]);
    db.close();
  });

  it("übernimmt als Änderungszeitpunkt den Lauf, nicht das Jetzt", () => {
    const db = vorbereitet();
    altzeile(db, "u1");
    apply(db, 43, 44);
    expect(db.exec("SELECT geaendert_am FROM umsatz_verarbeitung WHERE umsatz_id='u1'")[0].values)
      .toEqual([["2026-08-11T09:00:00.000Z"]]);
    db.close();
  });

  /**
   * Die Migration bricht mittendrin ab, die Version steht noch nicht, der nächste Start
   * wiederholt sie — dann gibt es `umsatz` nicht mehr, und ein `INSERT … SELECT` daraus
   * scheiterte an „no such table". Dagegen steht `-- @wennTabelle`.
   */
  it("läuft ein zweites Mal folgenlos durch", () => {
    const db = vorbereitet();
    altzeile(db, "u1");
    apply(db, 43, 44);
    const vorher = db.exec("SELECT umsatz_id, status FROM umsatz_verarbeitung")[0].values;
    expect(() => apply(db, 43, 44)).not.toThrow();
    expect(db.exec("SELECT umsatz_id, status FROM umsatz_verarbeitung")[0].values).toEqual(vorher);
    db.close();
  });

  /**
   * Der Grund, warum die Trennung überhaupt gebaut wurde: „auf den Stand der Quelle
   * zurücksetzen" ist jetzt ein DELETE auf EINER Tabelle, und der Beleg merkt nichts.
   */
  it("lässt den Verarbeitungsstand löschen, ohne den Beleg anzutasten", () => {
    const db = vorbereitet();
    altzeile(db, "u1", { status: "verbucht", istId: null });
    apply(db, 43, 44);

    db.run("DELETE FROM umsatz_verarbeitung WHERE umsatz_id='u1'");

    expect(db.exec("SELECT gegenpartei FROM umsatz_roh WHERE id='u1'")[0].values)
      .toEqual([["Kesselmann"]]);
    db.close();
  });

  /**
   * Umgekehrt hängt der Stand am Beleg: verschwindet der Beleg, hat der Stand keinen
   * Gegenstand mehr. Das erledigt ON DELETE CASCADE — geprüft mit EINGESCHALTETEN
   * Fremdschlüsseln, weil sql.js sie standardmässig aus hat und die App (über sqlx) an.
   */
  it("nimmt den Verarbeitungsstand mit, wenn der Beleg gelöscht wird", () => {
    const db = vorbereitet();
    altzeile(db, "u1");
    apply(db, 43, 44);

    db.run("PRAGMA foreign_keys = ON");
    db.run("DELETE FROM umsatz_roh WHERE id='u1'");

    expect(db.exec("SELECT COUNT(*) FROM umsatz_verarbeitung")[0].values).toEqual([[0]]);
    db.close();
  });
});


describe("Migration 45 — der tote Verdacht faellt, die Freigabe wird abgesichert", () => {
  function vorbereitet() {
    const db = new SQL.Database();
    apply(db, 0, 44);
    db.run("INSERT INTO import_lauf (id, quelle, zeitpunkt) VALUES ('l1','fints','2026-08-11T09:00:00.000Z')");
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('giro','Girokonto','Giro','[]')");
    for (const id of ["u1", "u2"]) {
      db.run(
        `INSERT INTO umsatz_roh (id, lauf_id, buchungstag, betrag, waehrung, gegenpartei,
           verwendungszweck, roh_hash) VALUES (?, 'l1', '2026-08-11', -5700, 'EUR', 'Kesselmann', 'Rechnung', ?)`,
        [id, `h-${id}`],
      );
      db.run(
        `INSERT INTO umsatz_verarbeitung (umsatz_id, zahlungskonto_id, status, geaendert_am)
         VALUES (?, 'giro', 'neu', '2026-08-11T09:00:00.000Z')`,
        [id],
      );
    }
    return db;
  }

  it("nimmt die Verdachtsspalten weg", () => {
    const db = vorbereitet();
    apply(db, 44, 45);
    expect(spalten(db, "umsatz_verarbeitung")).not.toContain("verdacht_auf_id");
    expect(spalten(db, "umsatz_verarbeitung")).not.toContain("verdacht_gruende");
    db.close();
  });

  /**
   * Die FREIGABE bleibt, und zwar mit Inhalt: „diese beiden sind nicht dasselbe" ist eine
   * Entscheidung des Menschen und aus den Daten nicht wiederherstellbar. Wer sie beim
   * Umbau der Tabelle verliert, bekommt morgen dieselbe Mahnung wieder.
   */
  it("rettet vorhandene Freigaben in die neue Tabelle", () => {
    const db = vorbereitet();
    db.run("INSERT INTO dubletten_freigabe (umsatz_a, umsatz_b, angelegt) VALUES ('u1','u2','2026-08-12T00:00:00.000Z')");

    apply(db, 44, 45);

    expect(db.exec("SELECT umsatz_a, umsatz_b FROM dubletten_freigabe")[0].values)
      .toEqual([["u1", "u2"]]);
    db.close();
  });

  it("laesst eine verwaiste Freigabe zurueck, statt am Fremdschluessel zu scheitern", () => {
    const db = vorbereitet();
    db.run("INSERT INTO dubletten_freigabe (umsatz_a, umsatz_b, angelegt) VALUES ('u1','weg','2026-08-12T00:00:00.000Z')");

    expect(() => apply(db, 44, 45)).not.toThrow();
    expect(db.exec("SELECT COUNT(*) FROM dubletten_freigabe")[0].values).toEqual([[0]]);
    db.close();
  });

  /**
   * Der Grund fuer den ganzen Tabellenumbau: bisher blieb ein Freigabe-Paar nach dem
   * Loeschen einer Zeile stehen und griff beim naechsten Import nicht mehr, weil die neue
   * Zeile eine neue ID hat. Jetzt raeumt der Fremdschluessel mit auf.
   */
  it("raeumt die Freigabe mit weg, wenn ein Beleg geloescht wird", () => {
    const db = vorbereitet();
    db.run("INSERT INTO dubletten_freigabe (umsatz_a, umsatz_b, angelegt) VALUES ('u1','u2','2026-08-12T00:00:00.000Z')");
    apply(db, 44, 45);

    db.run("PRAGMA foreign_keys = ON");
    db.run("DELETE FROM umsatz_roh WHERE id='u1'");

    expect(db.exec("SELECT COUNT(*) FROM dubletten_freigabe")[0].values).toEqual([[0]]);
    db.close();
  });

  it("laeuft ein zweites Mal folgenlos durch", () => {
    const db = vorbereitet();
    db.run("INSERT INTO dubletten_freigabe (umsatz_a, umsatz_b, angelegt) VALUES ('u1','u2','2026-08-12T00:00:00.000Z')");
    apply(db, 44, 45);
    const vorher = db.exec("SELECT umsatz_a, umsatz_b FROM dubletten_freigabe")[0].values;
    expect(() => apply(db, 44, 45)).not.toThrow();
    expect(db.exec("SELECT umsatz_a, umsatz_b FROM dubletten_freigabe")[0].values).toEqual(vorher);
    db.close();
  });
});


describe("Migration 46 — der Dedup-Griff ins Ledger", () => {
  /**
   * Gemessen und nicht vermutet: die Abfrage aus `bestandsSchluessel` lief als SCAN. Der
   * Test prüft deshalb den ABFRAGEPLAN und nicht bloss, dass ein Index existiert — ein
   * Index, den der Planer nicht nimmt, ist keiner.
   */
  it("laesst die Dedup-Abfrage ueber den Index laufen statt zu scannen", () => {
    const db = new SQL.Database();
    apply(db);
    const plan = db.exec(
      "EXPLAIN QUERY PLAN SELECT roh_hash FROM ist_buchung WHERE roh_hash IS NOT NULL",
    )[0].values.map((z) => String(z[3])).join(" ");
    expect(plan).toContain("ix_ist_buchung_roh_hash");
    expect(plan).not.toContain("SCAN ist_buchung");
    db.close();
  });

  /**
   * Teilindex: von Hand erfasste Buchungen tragen keinen Roh-Hash und interessieren beim
   * Dedup nie. Steht das WHERE nicht im Index, traegt er sie mit.
   */
  it("nimmt nur Buchungen mit Roh-Hash auf", () => {
    const db = new SQL.Database();
    apply(db);
    const sql = String(
      db.exec("SELECT sql FROM sqlite_master WHERE name='ix_ist_buchung_roh_hash'")[0].values[0][0],
    );
    expect(sql).toContain("WHERE roh_hash IS NOT NULL");
    db.close();
  });
});


describe("Migration 47 — die Vertragszuordnung wandert an die Buchung", () => {
  function vorbereitet() {
    const db = new SQL.Database();
    apply(db, 0, 46);
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('giro','Girokonto','Giro','[]')");
    db.run(`INSERT INTO vertrag (id, anbieter, beginn, verlaengerung, status, art)
            VALUES ('v1','Talmberg Energie','2026-01-01','automatisch','aktiv','laufend')`);
    for (const id of ["b-zugeordnet", "b-ausdruecklich-keiner", "b-unberuehrt"]) {
      db.run(
        `INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle)
         VALUES (?, '2026-08-11', -4500, 'giro', 'Aufwand', 'import')`,
        [id],
      );
    }
    return db;
  }

  it("uebernimmt eine Zuordnung als Spalten der Buchung", () => {
    const db = vorbereitet();
    db.run("INSERT INTO vertrag_zuordnung (istbuchung_id, vertrag_id, herkunft) VALUES ('b-zugeordnet','v1','automatisch')");

    apply(db, 46, 47);

    expect(db.exec("SELECT vertrag_id, vertrag_herkunft FROM ist_buchung WHERE id='b-zugeordnet'")[0].values)
      .toEqual([["v1", "automatisch"]]);
    expect(db.exec("SELECT name FROM sqlite_master WHERE name='vertrag_zuordnung'")).toEqual([]);
    db.close();
  });

  /**
   * DIE STELLE, an der die Fachlichkeit hängt. In der alten Tabelle trug die blosse
   * EXISTENZ der Zeile die Aussage „hier wurde entschieden". Als Spalte wäre
   * `vertrag_id IS NULL` zweideutig: „noch nie zugeordnet" gegen „gehört ausdrücklich zu
   * keinem Vertrag". Die zweite ist eine Handentscheidung, die einen Fehlgriff der
   * Automatik korrigiert — geht sie verloren, kommt der Fehlgriff beim nächsten Abgleich
   * zurück.
   *
   * Unterschieden werden die beiden Fälle jetzt an `vertrag_herkunft`.
   */
  it("haelt ein ausdrueckliches Nein von noch-nie-entschieden auseinander", () => {
    const db = vorbereitet();
    db.run("INSERT INTO vertrag_zuordnung (istbuchung_id, vertrag_id, herkunft) VALUES ('b-ausdruecklich-keiner', NULL, 'manuell')");

    apply(db, 46, 47);

    const [entschieden] = db.exec(
      "SELECT vertrag_id, vertrag_herkunft FROM ist_buchung WHERE id='b-ausdruecklich-keiner'",
    )[0].values;
    expect(entschieden).toEqual([null, "manuell"]);

    // Die unberuehrte Buchung hat BEIDES leer — daran haengt, dass die Automatik ran darf.
    const [unberuehrt] = db.exec(
      "SELECT vertrag_id, vertrag_herkunft FROM ist_buchung WHERE id='b-unberuehrt'",
    )[0].values;
    expect(unberuehrt).toEqual([null, null]);
    db.close();
  });

  /**
   * Am echten Bestand gemessen und der eigentliche Anlass des Umbaus: es standen
   * Zuordnungen zu Buchungen da, die es nicht mehr gab. Sie haben nach dem Umzug keinen
   * Ort mehr — und koennen nicht wiederkommen, weil Zuordnung und Buchung dieselbe Zeile
   * sind.
   */
  it("laesst eine Zuordnung ohne Buchung zurueck", () => {
    const db = vorbereitet();
    db.run("INSERT INTO vertrag_zuordnung (istbuchung_id, vertrag_id, herkunft) VALUES ('gibtesnicht','v1','automatisch')");

    expect(() => apply(db, 46, 47)).not.toThrow();
    expect(db.exec("SELECT COUNT(*) FROM ist_buchung WHERE vertrag_herkunft IS NOT NULL")[0].values)
      .toEqual([[0]]);
    db.close();
  });

  it("laeuft ein zweites Mal folgenlos durch", () => {
    const db = vorbereitet();
    db.run("INSERT INTO vertrag_zuordnung (istbuchung_id, vertrag_id, herkunft) VALUES ('b-zugeordnet','v1','automatisch')");
    apply(db, 46, 47);
    const vorher = db.exec("SELECT id, vertrag_id, vertrag_herkunft FROM ist_buchung ORDER BY id")[0].values;
    expect(() => apply(db, 46, 47)).not.toThrow();
    expect(db.exec("SELECT id, vertrag_id, vertrag_herkunft FROM ist_buchung ORDER BY id")[0].values)
      .toEqual(vorher);
    db.close();
  });

  it("laesst die Zahlungen eines Vertrags ueber den Index finden", () => {
    const db = new SQL.Database();
    apply(db);
    const plan = db.exec(
      "EXPLAIN QUERY PLAN SELECT id FROM ist_buchung WHERE vertrag_id = 'v1'",
    )[0].values.map((z) => String(z[3])).join(" ");
    expect(plan).toContain("ix_ist_buchung_vertrag");
    db.close();
  });
});


describe("Migrationen 48/49 — Fremdschluessel fuer die Achse Buchung-Konto-Kategorie", () => {
  function bestand() {
    const db = new SQL.Database();
    apply(db, 0, 47);
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('giro','Girokonto','Giro','[]')");
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('bar','Bargeld','Bargeld','[]')");
    db.run("INSERT INTO kategorie (id, name, default_charakter) VALUES ('kat','Lebensmittel','Aufwand')");
    return db;
  }

  function buchung(db: InstanceType<typeof SQL.Database>, id: string, katId: string | null) {
    db.run(
      `INSERT INTO ist_buchung (id, datum, betrag, konto_id, kategorie_id, charakter, quelle,
         notiz, transfer_id, gegenkonto_id, kategorie_herkunft, zu_pruefen, roh_hash)
       VALUES (?, '2026-08-11', -4500, 'giro', ?, 'Aufwand', 'import',
         'eine Notiz', 't-1', 'bar', 'manuell', 1, ?)`,
      [id, katId, `h-${id}`],
    );
  }

  /**
   * Am Bestand gemessen: es zeigen Buchungen auf geloeschte Kategorien. In der Anzeige
   * sieht das aus wie "ohne Kategorie" — in einer Auswertung, die ueber die Kategorie
   * gruppiert, faellt die Zeile still heraus.
   */
  it("raeumt Verweise auf geloeschte Kategorien auf, statt sie mitzuschleppen", () => {
    const db = bestand();
    buchung(db, "b-heil", "kat");
    buchung(db, "b-verwaist", "weg");

    apply(db, 47, 48);

    expect(db.exec("SELECT id, kategorie_id FROM ist_buchung ORDER BY id")[0].values).toEqual([
      // Die Buchung bleibt und ist richtig — nur ihre Einordnung ist verlorengegangen.
      ["b-heil", "kat"],
      ["b-verwaist", null],
    ]);
    db.close();
  });

  /**
   * DIE RISKANTESTE STELLE DES GANZEN UMBAUS. SQLite kann Constraints nicht nachruesten,
   * die Tabelle wird also neu gebaut und umkopiert. Eine dabei vergessene Spalte faellt
   * niemandem auf — sie ist einfach leer, und das Ledger ist die falsche Tabelle, um das
   * erst spaeter zu merken.
   */
  it("traegt beim Neubau der Buchungstabelle JEDEN Wert mit", () => {
    const db = bestand();
    db.run(`INSERT INTO vertrag (id, anbieter, beginn, verlaengerung, status, art)
            VALUES ('v1','Talmberg Energie','2026-01-01','automatisch','aktiv','laufend')`);
    buchung(db, "b1", "kat");
    db.run("UPDATE ist_buchung SET vertrag_id='v1', vertrag_herkunft='manuell'");

    const vorher = db.exec("SELECT * FROM ist_buchung")[0];
    apply(db, 47, 49);
    const nachher = db.exec("SELECT * FROM ist_buchung")[0];

    expect(nachher.columns).toEqual(vorher.columns);
    expect(nachher.values).toEqual(vorher.values);
    db.close();
  });

  it("haelt die Indizes der Buchungstabelle ueber den Neubau", () => {
    const db = new SQL.Database();
    apply(db);
    for (const i of ["ix_ist_buchung_roh_hash", "ix_ist_buchung_vertrag"]) {
      expect(indexExistiert(db, i)).toBe(true);
    }
    db.close();
  });

  /**
   * Die Loeschregeln sind fachliche Entscheidungen, keine Formsache — deshalb wird jede
   * einzeln geprueft und nicht bloss, dass "Fremdschluessel da sind".
   */
  it("nimmt Aufteilungen mit, wenn ihre Buchung faellt", () => {
    const db = bestand();
    buchung(db, "b1", "kat");
    db.run("INSERT INTO ist_buchung_aufteilung (id, istbuchung_id, kategorie_id, betrag) VALUES ('a1','b1','kat',-4500)");
    apply(db, 47, 49);

    db.run("PRAGMA foreign_keys = ON");
    db.run("DELETE FROM ist_buchung WHERE id='b1'");
    expect(db.exec("SELECT COUNT(*) FROM ist_buchung_aufteilung")[0].values).toEqual([[0]]);
    db.close();
  });

  it("laesst die Buchung stehen, wenn ihre Kategorie faellt", () => {
    const db = bestand();
    buchung(db, "b1", "kat");
    apply(db, 47, 49);

    db.run("PRAGMA foreign_keys = ON");
    db.run("DELETE FROM kategorie WHERE id='kat'");
    // Die Zahlung hat stattgefunden — nur ihre Einordnung ist weg.
    expect(db.exec("SELECT id, kategorie_id FROM ist_buchung")[0].values).toEqual([["b1", null]]);
    db.close();
  });

  /**
   * Andersherum als die beiden davor: ein Konto mit Buchungen darf NICHT verschwinden.
   * Ohne diese Sperre faellt sein Geld aus jedem Saldo, und die Buchungen zeigen ins Leere.
   */
  it("verweigert das Loeschen eines Kontos, an dem Buchungen haengen", () => {
    const db = bestand();
    buchung(db, "b1", "kat");
    apply(db, 47, 49);

    db.run("PRAGMA foreign_keys = ON");
    expect(() => db.run("DELETE FROM zahlungskonto WHERE id='giro'")).toThrow();
    db.close();
  });

  it("nimmt Depotwerte und -positionen mit ihrem Depot", () => {
    const db = bestand();
    db.run(`INSERT INTO bankzugang (id, bezeichnung, url, blz, benutzer, angelegt_am)
            VALUES ('z1','Talmberger Bank','https://example.invalid','99999999','nutzer','2026-08-11T00:00:00.000Z')`);
    db.run("INSERT INTO depot (id, zugang_id, schluessel, bezeichnung) VALUES ('d1','z1','s1','Depot')");
    db.run("INSERT INTO depotwert (depot_id, stichtag, gesamtwert, erfasst_am) VALUES ('d1','2026-08-11',100000,'2026-08-11T00:00:00.000Z')");
    db.run("INSERT INTO depotposition (depot_id, stichtag, kennung) VALUES ('d1','2026-08-11','k1')");
    apply(db, 47, 49);

    db.run("PRAGMA foreign_keys = ON");
    db.run("DELETE FROM depot WHERE id='d1'");
    expect(db.exec("SELECT COUNT(*) FROM depotwert")[0].values).toEqual([[0]]);
    expect(db.exec("SELECT COUNT(*) FROM depotposition")[0].values).toEqual([[0]]);
    db.close();
  });

  it("laeuft ein zweites Mal folgenlos durch", () => {
    const db = bestand();
    buchung(db, "b1", "kat");
    apply(db, 47, 49);
    const vorher = db.exec("SELECT * FROM ist_buchung")[0].values;
    expect(() => apply(db, 47, 49)).not.toThrow();
    expect(db.exec("SELECT * FROM ist_buchung")[0].values).toEqual(vorher);
    db.close();
  });

  /**
   * Die Gesamtprobe: nach der ganzen Kette darf SQLite selbst nichts zu bemaengeln haben.
   * Mit eingeschalteten Fremdschluesseln, so wie die App laeuft — sql.js hat sie aus.
   */
  it("hinterlaesst eine Datenbank ohne verletzte Fremdschluessel", () => {
    const db = bestand();
    buchung(db, "b1", "kat");
    apply(db, 47);
    db.run("PRAGMA foreign_keys = ON");
    expect(db.exec("PRAGMA foreign_key_check")).toEqual([]);
    db.close();
  });
});


describe("Migration 93 — Art und Rechte eines Zugangs", () => {
  it("macht jede bestehende Zeile zum Gerät ohne Rechte und weist eine dritte Art ab", () => {
    const db = new SQL.Database();
    apply(db, 0, 92);
    db.run("INSERT INTO geraet (id, name, token_hash, angelegt_am) VALUES ('g1', 'Handy', 'h1', '2026-12-01T00:00:00.000Z')");
    apply(db, 92, 93);
    expect(db.exec("SELECT art, rechte FROM geraet WHERE id = 'g1'")[0].values).toEqual([["geraet", "[]"]]);
    expect(() =>
      db.run("INSERT INTO geraet (id, name, token_hash, angelegt_am, art) VALUES ('g2', 'X', 'h2', '2026-12-01T00:00:00.000Z', 'roboter')"),
    ).toThrow();
    db.close();
  });
});

describe("Migration 95 — Passkeys und Eingang eines Geräts", () => {
  it("lässt bestehende Geräte ohne Eingang, weist einen dritten ab und hält Passkeys am Gerät", () => {
    const db = new SQL.Database();
    apply(db, 0, 94);
    db.run("INSERT INTO geraet (id, name, token_hash, angelegt_am) VALUES ('g1', 'Handy', 'h1', '2026-12-01T00:00:00.000Z')");
    apply(db, 94, 95);
    expect(db.exec("SELECT eingang FROM geraet WHERE id = 'g1'")[0].values).toEqual([[null]]);
    expect(() => db.run("UPDATE geraet SET eingang = 'roboter' WHERE id = 'g1'")).toThrow();
    db.run("UPDATE geraet SET eingang = 'fenster' WHERE id = 'g1'");
    expect(spalten(db, "geraet_passkey")).toEqual([
      "id", "geraet_id", "oeffentlicher_schluessel", "zaehler", "transporte", "angelegt_am", "zuletzt_am",
    ]);
    db.run("INSERT INTO geraet_passkey (id, geraet_id, oeffentlicher_schluessel, angelegt_am) VALUES ('c1', 'g1', 'k', '2026-12-06T00:00:00.000Z')");
    expect(() => db.run("INSERT INTO geraet_passkey (id, geraet_id, oeffentlicher_schluessel, angelegt_am) VALUES ('c1', 'g1', 'k', 'x')")).toThrow();
    expect(db.exec("PRAGMA foreign_key_check")).toEqual([]);
    db.close();
  });
});

describe("Migration 99 — einen Vertrag behalten", () => {
  it("legt eine leere Spalte an: über keinen bestehenden Vertrag ist entschieden", () => {
    const db = new SQL.Database();
    apply(db, 0, 98);
    db.run("INSERT INTO vertrag (id, anbieter, beginn, verlaengerung) VALUES ('v1', 'Ohlert', '2025-01-01', 'automatisch')");
    apply(db, 98, 99);
    expect(db.exec("SELECT id, anbieter, behalten_zum FROM vertrag")[0].values).toEqual([["v1", "Ohlert", null]]);
    db.close();
  });
});

describe("Migration 100 — der Tag, an dem der Turnus gewechselt hat", () => {
  it("legt eine leere Spalte an: an keinem bestehenden Vertrag ist ein Wechsel bekannt", () => {
    const db = new SQL.Database();
    apply(db, 0, 99);
    db.run("INSERT INTO vertrag (id, anbieter, beginn, verlaengerung) VALUES ('v1', 'Ohlert', '2025-01-01', 'automatisch')");
    apply(db, 99, 100);
    expect(db.exec("SELECT id, anbieter, turnus_seit FROM vertrag")[0].values).toEqual([["v1", "Ohlert", null]]);
    db.close();
  });
});

describe("Migration 101 — nach dem Behalten fragt niemand mehr", () => {
  it("nimmt nur die Spalte weg, auch wo etwas darin stand; der Vertrag bleibt", () => {
    const db = new SQL.Database();
    apply(db, 0, 100);
    db.run("INSERT INTO vertrag (id, anbieter, beginn, verlaengerung, ende, turnus_seit, behalten_zum) VALUES ('v1', 'Ohlert', '2025-01-01', 'automatisch', '2026-12-31', '2026-02-01', '2027-01-01')");
    const vorher = spalten(db, "vertrag");
    apply(db, 100, 101);
    expect(spalten(db, "vertrag")).toEqual(vorher.filter((s) => s !== "behalten_zum"));
    expect(db.exec("SELECT id, anbieter, ende, turnus_seit FROM vertrag")[0].values).toEqual([["v1", "Ohlert", "2026-12-31", "2026-02-01"]]);
    db.close();
  });
});

describe("Migration 102 — das Ziel einer Rücklage darf sich ab einem Monat ändern", () => {
  const zeilen = (db: Database, sql: string) => db.exec(sql)[0]?.values ?? [];
  function vor102(): Database {
    const db = new SQL.Database();
    apply(db, 0, 101);
    db.run("INSERT INTO ruecklage (id, bezeichnung, ziel, frist_monate, beginn, findet_ab, anfangsbestand) VALUES ('r-ziel','Tellwick',120000,12,'2026-01-01','2026-01-01',5000), ('r-frei','Ombrast',NULL,NULL,'2026-02-01','2026-02-01',NULL)");
    db.run("INSERT INTO ruecklage_rate (ruecklage_id, ab_monat, betrag) VALUES ('r-frei','2026-02',5000)");
    return db;
  }

  it("lässt jede Rücklage, wie sie ist, und beginnt leer", () => {
    const db = vor102();
    const stand = () => ["ruecklage", "ruecklage_rate", "ruecklage_ausbuchung"].map((t) => zeilen(db, `SELECT * FROM ${t} ORDER BY 1`));
    const vorher = stand();
    apply(db, 101, 102);
    expect(stand()).toEqual(vorher);
    expect(zeilen(db, "SELECT COUNT(*) FROM ruecklage_zielaenderung")).toEqual([[0]]);
    db.close();
  });

  it("nimmt je Monat ein Ziel über null an, und geht mit der Rücklage", () => {
    const db = vor102();
    apply(db, 101, 102);
    db.run("PRAGMA foreign_keys = ON");
    db.run("INSERT INTO ruecklage_zielaenderung VALUES ('r-ziel','2026-07',180000,'2027-01')");
    for (const schlecht of ["('r-ziel','2026-07',1,'2027-01')", "('r-ziel','2026-08',0,'2027-01')", "('r-fehlt','2026-08',1,'2027-01')"]) {
      expect(() => db.run(`INSERT INTO ruecklage_zielaenderung VALUES ${schlecht}`), schlecht).toThrow();
    }
    db.run("DELETE FROM ruecklage WHERE id = 'r-ziel'");
    expect(zeilen(db, "SELECT COUNT(*) FROM ruecklage_zielaenderung")).toEqual([[0]]);
    db.close();
  });
});

describe("Migration 97 — Index auf die Beine einer Umbuchung", () => {
  it("legt den Teilindex an, und die Frage nach einer transfer_id nimmt ihn", () => {
    const db = new SQL.Database();
    apply(db);
    expect(indexExistiert(db, "ix_ist_buchung_transfer")).toBe(true);
    // Die Frage, wie `nachTransfer` sie stellt: ohne den Index liefe sie über das Ledger.
    const plan = db.exec("EXPLAIN QUERY PLAN SELECT id FROM ist_buchung WHERE transfer_id = 't1' ORDER BY datum, rowid");
    expect(JSON.stringify(plan)).toContain("ix_ist_buchung_transfer");
    db.close();
  });
});

describe("Migration 96 — Zeitplan des täglichen Abrufs", () => {
  it("legt die Einstellung mit Vorgabe an (an, 06:00) und lässt nur eine Zeile zu", () => {
    const db = new SQL.Database();
    apply(db);
    expect(db.exec("SELECT an, uhrzeit, letzter_start_tag FROM server_zeitplan")[0]!.values).toEqual([[1, "06:00", null]]);
    expect(() => db.run("INSERT INTO server_zeitplan (id) VALUES (2)")).toThrow();
    db.close();
  });

  it("hält den Zustand je Zugang auf einen festen Wortschatz", () => {
    const db = new SQL.Database();
    apply(db);
    expect(spalten(db, "server_zeitplan_zugang")).toEqual(["zugang_id", "lauf_am", "ergebnis", "fehler", "freigabe_seit"]);
    db.run("INSERT INTO server_zeitplan_zugang (zugang_id, ergebnis) VALUES ('z1', 'freigabeNoetig')");
    expect(() => db.run("INSERT INTO server_zeitplan_zugang (zugang_id, ergebnis) VALUES ('z2', 'irgendwas')")).toThrow();
    db.close();
  });
});

describe("Migration 94 — Server-Geheimnisse", () => {
  it("legt die Tabelle an, hält den Namen eindeutig und weist einen leeren Namen ab", () => {
    const db = new SQL.Database();
    apply(db);
    expect(spalten(db, "server_geheimnis")).toEqual(["name", "wert", "geaendert_am"]);
    db.run("INSERT INTO server_geheimnis (name, wert, geaendert_am) VALUES ('passwort', 'hash', '2026-12-06T00:00:00.000Z')");
    expect(() => db.run("INSERT INTO server_geheimnis (name, wert, geaendert_am) VALUES ('passwort', 'x', '2026-12-06T00:00:00.000Z')")).toThrow();
    expect(() => db.run("INSERT INTO server_geheimnis (name, wert, geaendert_am) VALUES ('', 'x', '2026-12-06T00:00:00.000Z')")).toThrow();
    db.close();
  });
});

describe("Migration 50 — der Rest der Verweise", () => {
  /**
   * Der Nachweis, dass hier nichts unter den Tisch faellt: nach der ganzen Kette traegt
   * JEDE Verweisspalte, die auf eine unserer Tabellen zeigt, auch einen Fremdschluessel.
   * Ohne so einen Test bleibt beim naechsten Umbau eine Tabelle uebrig, und niemand
   * merkt es — die Datenbank laeuft ja weiter.
   *
   * Die Ausnahmen stehen NAMENTLICH da und mit Grund. Eine Ausnahmeliste ohne Begruendung
   * waechst, bis sie alles enthaelt.
   */
  it("laesst keine Verweisspalte ohne Fremdschluessel zurueck", () => {
    const db = new SQL.Database();
    apply(db);

    const OHNE_SCHLUESSEL_MIT_GRUND = new Set([
      // Keine Verweise auf unsere Tabellen, sondern Kennungen der Bank bzw. der Quelle.
      "bankzugang.kunden_id", "bankzugang.tan_verfahren_id",
      "umsatz_roh.glaeubiger_id", "umsatz_roh.native_id", "umsatz_roh.transaktions_id",
      "vormerkung.glaeubiger_id",
      // Gemeinsame Marke der beiden Beine einer Umbuchung, kein Verweis auf eine Zeile.
      "ist_buchung.transfer_id",
      // JSON-Liste, kein Einzelverweis.
      "zahlungskonto.inhaber_ids",
      // Das Journal muss die LOESCHUNG ueberleben — dafuer gibt es die Tabelle. Ein
      // Schluessel mit CASCADE raeumte genau den Eintrag weg, der die Loeschung
      // festhaelt; einer mit RESTRICT verboete das Loeschen ganz.
      "buchung_journal.istbuchung_id",
      // Die ZAHLUNG, zu der ein Beleg gehoert. Sie ist keine eigene Tabelle, sondern die
      // Id des namengebenden Belegs — ein Fremdschluessel auf `umsatz_roh(id)` waere ein
      // Selbstverweis, den die erste Zeile jeder Zahlung im Moment ihres INSERTs noch
      // nicht erfuellen kann. Was ihn ersetzt: `umsatz_verarbeitung.umsatz_id` zeigt auf
      // dieselbe Id und IST abgesichert, und ohne Verarbeitung gibt es keine Zahlung.
      "umsatz_roh.zahlung_id",
    ]);

    const tabellen = db
      .exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name != '_migration'")[0]
      .values.map((z) => String(z[0]));

    const ohne: string[] = [];
    for (const tabelle of tabellen) {
      const spalten = db.exec(`PRAGMA table_info(${tabelle})`)[0].values;
      const fk = db.exec(`PRAGMA foreign_key_list(${tabelle})`);
      const abgesichert = new Set(
        fk.length ? fk[0].values.map((z) => String(z[3])) : [],
      );
      for (const s of spalten) {
        const name = String(s[1]);
        const istPk = Number(s[5]) > 0;
        if (istPk && name === "id") continue;
        if (!name.endsWith("_id") && !name.endsWith("_ids")) continue;
        const voll = `${tabelle}.${name}`;
        if (OHNE_SCHLUESSEL_MIT_GRUND.has(voll)) continue;
        if (!abgesichert.has(name)) ohne.push(voll);
      }
    }

    expect(ohne).toEqual([]);
    db.close();
  });

  it("laesst ein Budget mit seiner Kategorie fallen, einen Vertrag aber nicht", () => {
    const db = new SQL.Database();
    apply(db);
    db.run("INSERT INTO kategorie (id, name, default_charakter) VALUES ('kat','Wohnen','Aufwand')");
    db.run("INSERT INTO budget (id, kategorie_id, art) VALUES ('b1','kat','monatlich')");
    db.run("INSERT INTO budget_betrag (budget_id, ab_monat, betrag) VALUES ('b1','2026-01',50000)");
    db.run(`INSERT INTO vertrag (id, anbieter, beginn, verlaengerung, betrag, rhythmus, erste_zahlung, charakter, kategorie_id)
            VALUES ('r1','Ebbinghaus','2026-01-01','keine',-50000,'monatlich','2026-01-01','Aufwand','kat')`);

    db.run("PRAGMA foreign_keys = ON");
    db.run("DELETE FROM kategorie WHERE id='kat'");

    // Ein Budget OHNE Kategorie haette keinen Gegenstand — es faellt mit. Und seine
    // Betragsreihe mit ihm: sie haengt per CASCADE am Budget.
    expect(db.exec("SELECT COUNT(*) FROM budget")[0].values).toEqual([[0]]);
    expect(db.exec("SELECT COUNT(*) FROM budget_betrag")[0].values).toEqual([[0]]);
    // Ein Vertrag dagegen bleibt und ist nur uneingeordnet: die Zahlung findet weiter
    // statt, sie gehoert nur gerade nirgendwohin. (Bis v84 stand das an `zahlungsregel`.)
    expect(db.exec("SELECT id, kategorie_id FROM vertrag")[0].values).toEqual([["r1", null]]);
    db.close();
  });

  /**
   * Der Anspruch ist genau dieser: eine Version muss in dem Zustand wiederholbar sein,
   * den sie selbst hinterlässt. Das ist der Fall, den es in der App gibt — v50 bricht
   * mittendrin ab, die Version steht noch nicht, der nächste Start fährt sie erneut.
   *
   * Vorher stand hier `apply(db)` gefolgt von `apply(db, 49)`: v50 wurde also im
   * ENDzustand des Schemas wiederholt, mitsamt allem, was danach kam. Das ist strenger,
   * als `migrate()` es je verlangt — eine verbuchte Version läuft nicht noch einmal —,
   * und es kollidiert mit dem ABLÖSEN einer Spalte: v58 liest `budget.betrag_pro_monat`
   * ein letztes Mal, v59 lässt sie fallen, und danach kommt auch v50 nicht mehr an sie
   * heran. Dass die ganze Kette folgenlos wiederholbar ist, prüft weiter unten der Test
   * über `migrate()` selbst, und der weiss von den Versionen.
   */
  it("laeuft ein zweites Mal folgenlos durch", () => {
    const db = new SQL.Database();
    apply(db, 0, 50);
    db.run("INSERT INTO kategorie (id, name, default_charakter) VALUES ('kat','Wohnen','Aufwand')");
    const vorher = db.exec("SELECT id, name FROM kategorie")[0].values;
    expect(() => apply(db, 49, 50)).not.toThrow();
    expect(db.exec("SELECT id, name FROM kategorie")[0].values).toEqual(vorher);
    db.close();
  });
});


describe("Migration 58/59 — der Budgetbetrag wird eine Reihe", () => {
  it("macht aus dem Einzelbetrag die erste Version, gültig ab dem Startmonat", () => {
    const db = new SQL.Database();
    apply(db, 0, 57);
    db.run("INSERT INTO kategorie (id, name, default_charakter) VALUES ('k1','Wohnen','Aufwand')");
    db.run(`INSERT INTO budget (id, kategorie_id, betrag_pro_monat, art, start)
            VALUES ('b1','k1',43000,'monatlich','2026-03-01')`);

    apply(db, 57, 58);

    // Rückwirkend etwas anderes anzunehmen wäre erfunden: mehr als „so war es zuletzt
    // geplant" wissen wir über die Vergangenheit nicht.
    expect(db.exec("SELECT budget_id, ab_monat, betrag FROM budget_betrag")[0].values).toEqual([
      ["b1", "2026-03", 43000],
    ]);
    db.close();
  });

  it("räumt die alte Spalte erst in der NÄCHSTEN Version ab", () => {
    const db = new SQL.Database();
    apply(db, 0, 58);
    // Nach v58 steht der Betrag noch zweimal da — das ist der Zwischenzustand, in dem ein
    // Abbruch keinen Schaden anrichtet.
    expect(spalten(db, "budget")).toContain("betrag_pro_monat");
    apply(db, 58, 59);
    expect(spalten(db, "budget")).not.toContain("betrag_pro_monat");
    db.close();
  });

  /**
   * `-- @wennSpalte budget.betrag_pro_monat` ist der Grund, warum v58 nach v59 nicht mehr
   * scheitert: SQLite prüft Spaltennamen beim PARSEN, ein `WHERE … IS NOT NULL` rettete
   * daran nichts, und ein Statement, das die App beim nächsten Start umbringt, ist genau
   * das, wogegen die Wiederholbarkeit steht.
   */
  it("überspringt das Einlesen, wenn die Spalte schon weg ist", () => {
    const db = new SQL.Database();
    apply(db);
    expect(spalten(db, "budget")).not.toContain("betrag_pro_monat");
    expect(() => apply(db, 57, 58)).not.toThrow();
    db.close();
  });

  it("lässt die Betragsreihe mit ihrem Budget fallen", () => {
    const db = new SQL.Database();
    apply(db);
    db.run("INSERT INTO kategorie (id, name, default_charakter) VALUES ('k1','Wohnen','Aufwand')");
    db.run("INSERT INTO budget (id, kategorie_id, art, start) VALUES ('b1','k1','monatlich','2026-03-01')");
    db.run("INSERT INTO budget_betrag (budget_id, ab_monat, betrag) VALUES ('b1','2026-03',43000)");

    db.run("PRAGMA foreign_keys = ON");
    db.run("DELETE FROM budget WHERE id='b1'");

    expect(db.exec("SELECT COUNT(*) FROM budget_betrag")[0].values).toEqual([[0]]);
    db.close();
  });
});

describe("Migration 54 — zwei Einordnungen der Bank", () => {
  it("legt Zweckcode und Endempfaenger am Beleg an", () => {
    const db = new SQL.Database();
    apply(db);
    // Am BELEG und nicht am Verarbeitungsstand: beides kommt von der Bank und aendert
    // sich nie wieder.
    expect(spalten(db, "umsatz_roh")).toEqual(
      expect.arrayContaining(["zweck_code", "endempfaenger"]),
    );
    expect(spalten(db, "umsatz_verarbeitung")).not.toContain("zweck_code");
    db.close();
  });

  it("laesst nach dem Zweckcode ueber den Index suchen", () => {
    const db = new SQL.Database();
    apply(db);
    const plan = db.exec(
      "EXPLAIN QUERY PLAN SELECT id FROM umsatz_roh WHERE zweck_code = 'SALA'",
    )[0].values.map((z) => String(z[3])).join(" ");
    expect(plan).toContain("ix_umsatz_roh_zweck");
    db.close();
  });
});


describe("Migration 56 — Abrufe von vor v42 finden ihren Zugang", () => {
  function bestand() {
    const db = new SQL.Database();
    apply(db, 0, 55);
    db.run(`INSERT INTO bankzugang (id, bezeichnung, url, blz, benutzer, angelegt_am)
            VALUES ('z1','Talmberger Bank','https://example.invalid','99999998','nutzer','2026-08-01T00:00:00.000Z')`);
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('k1','Girokonto','Giro','[]')");
    db.run(`INSERT INTO bankkonto_zuordnung (zugang_id, schluessel, zahlungskonto_id)
            VALUES ('z1','s1','k1')`);
    return db;
  }

  /** Ein Abruf im Zustand von vor v42: ohne zugang_id und ohne zahlungskonto_id. */
  function altlauf(db: InstanceType<typeof SQL.Database>, id: string, dateiname: string | null) {
    db.run(
      `INSERT INTO import_lauf (id, quelle, zeitpunkt, dateiname) VALUES (?, 'fints', ?, ?)`,
      [id, "2026-08-11T09:00:00.000Z", dateiname],
    );
  }

  it("leitet den Zugang aus den Zeilen des Laufs ab", () => {
    const db = bestand();
    altlauf(db, "l1", null);
    db.run(`INSERT INTO umsatz_roh (id, lauf_id, buchungstag, betrag, waehrung, gegenpartei,
              verwendungszweck, roh_hash) VALUES ('u1','l1','2026-08-11',-4500,'EUR','Kesselmann','Rechnung','h1')`);
    db.run(`INSERT INTO umsatz_verarbeitung (umsatz_id, zahlungskonto_id, status, geaendert_am)
            VALUES ('u1','k1','neu','2026-08-11T09:00:00.000Z')`);

    apply(db, 55, 56);

    expect(db.exec("SELECT zugang_id, zahlungskonto_id FROM import_lauf WHERE id='l1'")[0].values)
      .toEqual([["z1", "k1"]]);
    db.close();
  });

  /**
   * Der Regelfall, nicht die Ausnahme: der Rueckgriff holt bei jedem Abruf einige Tage
   * doppelt, und die Mehrzahl aller Abrufe bringt deshalb nichts Neues. Ueber die Zeilen
   * ist da nichts abzuleiten — der Dateiname trug den Zugangsnamen als Praefix.
   */
  it("leitet ihn bei einem Lauf ohne Zeilen aus dem Dateinamen ab", () => {
    const db = bestand();
    altlauf(db, "l-leer", "Talmberger Bank · Girokonto · 2026-07-01 bis 2026-08-11");

    apply(db, 55, 56);

    expect(db.exec("SELECT zugang_id FROM import_lauf WHERE id='l-leer'")[0].values)
      .toEqual([["z1"]]);
    db.close();
  });

  /**
   * Lieber gar nicht zugeordnet als falsch: passen zwei Zugaenge auf denselben
   * Dateinamen, bleibt der Lauf leer. Eine geratene Zuordnung saehe aus wie eine
   * gemessene und waere schlechter als die Luecke.
   */
  it("laesst ihn leer, wenn zwei Zugaenge passen wuerden", () => {
    const db = bestand();
    db.run(`INSERT INTO bankzugang (id, bezeichnung, url, blz, benutzer, angelegt_am)
            VALUES ('z2','Talmberger','https://example.invalid','99999997','nutzer','2026-08-01T00:00:00.000Z')`);
    altlauf(db, "l-leer", "Talmberger Bank · Girokonto · 2026-07-01 bis 2026-08-11");

    apply(db, 55, 56);

    expect(db.exec("SELECT zugang_id FROM import_lauf WHERE id='l-leer'")[0].values)
      .toEqual([[null]]);
    db.close();
  });

  it("laesst Datei-Importe unberuehrt", () => {
    const db = bestand();
    db.run(`INSERT INTO import_lauf (id, quelle, zeitpunkt, dateiname)
            VALUES ('l-datei','finanzguru','2026-08-11T09:00:00.000Z','Talmberger Bank auszug.csv')`);

    apply(db, 55, 56);

    expect(db.exec("SELECT zugang_id FROM import_lauf WHERE id='l-datei'")[0].values)
      .toEqual([[null]]);
    db.close();
  });

  it("laeuft ein zweites Mal folgenlos durch", () => {
    const db = bestand();
    altlauf(db, "l-leer", "Talmberger Bank · Girokonto · 2026-07-01 bis 2026-08-11");
    apply(db, 55, 56);
    const vorher = db.exec("SELECT id, zugang_id FROM import_lauf")[0].values;
    expect(() => apply(db, 55, 56)).not.toThrow();
    expect(db.exec("SELECT id, zugang_id FROM import_lauf")[0].values).toEqual(vorher);
    db.close();
  });
});


describe("Migration 57 — Buchungen, die ihrem Beleg widersprechen", () => {
  function bestand() {
    const db = new SQL.Database();
    apply(db, 0, 56);
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('k1','Girokonto','Giro','[]')");
    db.run("INSERT INTO import_lauf (id, quelle, zeitpunkt) VALUES ('l1','fints','2026-08-11T09:00:00.000Z')");
    return db;
  }

  /** Beleg und Buchung mit frei waehlbaren Vorzeichen. */
  function paar(db: InstanceType<typeof SQL.Database>, id: string, belegBetrag: number, buchungBetrag: number) {
    db.run(
      `INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle)
       VALUES (?, '2026-08-11', ?, 'k1', 'Aufwand', 'import')`,
      [id, buchungBetrag],
    );
    db.run(
      `INSERT INTO umsatz_roh (id, lauf_id, buchungstag, betrag, waehrung, gegenpartei,
         verwendungszweck, roh_hash) VALUES (?, 'l1', '2026-08-11', ?, 'EUR', 'Talmberg', 'Erstattung', ?)`,
      [`u-${id}`, belegBetrag, `h-${id}`],
    );
    db.run(
      `INSERT INTO umsatz_verarbeitung (umsatz_id, zahlungskonto_id, status, istbuchung_id, geaendert_am)
       VALUES (?, 'k1', 'verbucht', ?, '2026-08-11T09:00:00.000Z')`,
      [`u-${id}`, id],
    );
  }

  /**
   * Der gemeldete Fall: eine Erstattung kam als ZUFLUSS herein und wurde beim Einsortieren
   * in eine Aufwandskategorie zum Abfluss. Im Budget belastete sie damit, statt zu
   * entlasten.
   */
  it("stellt die Richtung aus dem Beleg wieder her", () => {
    const db = bestand();
    paar(db, "b-verdreht", 4995, -4995);
    paar(db, "b-heil", -4995, -4995);

    apply(db, 56, 57);

    expect(db.exec("SELECT id, betrag FROM ist_buchung ORDER BY id")[0].values).toEqual([
      ["b-heil", -4995],
      ["b-verdreht", 4995],
    ]);
    db.close();
  });

  /**
   * Eine Korrektur, die sich selbst nicht protokolliert, ist genau die stille Aenderung,
   * gegen die es das Journal gibt — auch wenn sie diesmal von uns kommt.
   */
  it("haelt die Korrektur im Journal fest, mit dem Zustand davor", () => {
    const db = bestand();
    paar(db, "b-verdreht", 4995, -4995);

    apply(db, 56, 57);

    const eintraege = db.exec(
      "SELECT istbuchung_id, art, vorher, nachher FROM buchung_journal",
    )[0].values;
    expect(eintraege).toHaveLength(1);
    expect(String(eintraege[0][1])).toBe("geaendert");
    expect(JSON.parse(String(eintraege[0][2])).betrag).toBe(-4995);
    expect(JSON.parse(String(eintraege[0][3])).betrag).toBe(4995);
    db.close();
  });

  it("laesst Buchungen ohne Beleg in Ruhe", () => {
    const db = bestand();
    db.run(`INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle)
            VALUES ('b-hand','2026-08-11',-2000,'k1','Aufwand','manuell')`);

    apply(db, 56, 57);

    expect(db.exec("SELECT betrag FROM ist_buchung WHERE id='b-hand'")[0].values).toEqual([[-2000]]);
    expect(db.exec("SELECT COUNT(*) FROM buchung_journal")[0].values).toEqual([[0]]);
    db.close();
  });

  it("laeuft ein zweites Mal folgenlos durch", () => {
    const db = bestand();
    paar(db, "b-verdreht", 4995, -4995);
    apply(db, 56, 57);
    const vorher = db.exec("SELECT id, betrag FROM ist_buchung")[0].values;

    expect(() => apply(db, 56, 57)).not.toThrow();

    // Und vor allem: NICHT wieder zurueckgedreht, und kein zweiter Journaleintrag.
    expect(db.exec("SELECT id, betrag FROM ist_buchung")[0].values).toEqual(vorher);
    expect(db.exec("SELECT COUNT(*) FROM buchung_journal")[0].values).toEqual([[1]]);
    db.close();
  });
});

describe("Versionsschema", () => {
  it("hat streng aufsteigende, eindeutige Versionen", () => {
    const versionen = MIGRATIONS.map((m) => m.version);
    expect(versionen).toEqual([...versionen].sort((a, b) => a - b));
    expect(new Set(versionen).size).toBe(versionen.length);
  });
});

/**
 * Tests für `migrate()` selbst — die Funktion, die in der App läuft. Die Tests darüber
 * bilden das Anwenden nach; hier geht es um das, was NUR migrate() macht: Versionsstand
 * führen und einen Abbruch überstehen.
 */
describe("migrate() gegen echtes SQLite", () => {
  /** Minimaler MigrationsDb-Adapter auf sql.js — dasselbe, was tauri-plugin-sql liefert. */
  function adapter(db: Database): MigrationsDb {
    return {
      async execute(sql: string, werte: unknown[] = []) {
        db.run(sql, Object.fromEntries(werte.map((w, i) => [`$${i + 1}`, w as never])));
      },
      async select<T>(sql: string): Promise<T> {
        const r = db.exec(sql);
        if (!r.length) return [] as unknown as T;
        return r[0].values.map((row) =>
          Object.fromEntries(r[0].columns.map((c, i) => [c, row[i]])),
        ) as unknown as T;
      },
    };
  }

  const version = (db: Database) =>
    Number(db.exec("SELECT COALESCE(MAX(version), 0) FROM _migration")[0].values[0][0]);

  it("zieht eine frische Datenbank auf den letzten Stand", async () => {
    const db = new SQL.Database();
    await migrate(adapter(db));
    // migrate() führt zusätzlich seine eigene Versionstabelle — apply() oben tut das nicht.
    expect(tabellen(db)).toEqual(["_migration", ...ERWARTETE_TABELLEN]);
    expect(version(db)).toBe(MIGRATIONS[MIGRATIONS.length - 1].version);
    db.close();
  });

  /**
   * **Jede Migration ist atomar — geprüft an JEDER einzelnen.**
   *
   * Der Fehler kommt an der spätesten Stelle, die es gibt: beim Versionseintrag, nachdem
   * alle Statements der Migration gelaufen sind. Danach muss das Schema Zeichen für
   * Zeichen so dastehen wie vorher. Das ist die Zusage, die vorher jede Migration von
   * Hand halten musste (einzeln wiederholbar) und die jetzt die Transaktion hält.
   *
   * Je Version zwei Läufe: der erste scheitert AN ihr (nichts darf sich ändern), der
   * zweite lässt sie durch und scheitert an der nächsten — so rückt der Stand genau
   * eine Version vor, und der Vergleichsstand ist immer der unmittelbar davor.
   */
  it("nimmt eine gescheiterte Migration vollständig zurück — jede einzelne", async () => {
    const db = new SQL.Database();
    let scheitertBei = 0;
    const basis = adapter(db);
    const stoerend: MigrationsDb = {
      ...basis,
      async execute(sql: string, werte: unknown[] = []) {
        if (sql.startsWith("INSERT INTO _migration") && werte[0] === scheitertBei) {
          throw new Error("Strom weg");
        }
        return basis.execute(sql, werte);
      },
    };
    const schema = () =>
      JSON.stringify(db.exec("SELECT type, name, sql FROM sqlite_master ORDER BY type, name"));

    db.run("CREATE TABLE IF NOT EXISTS _migration (version INTEGER PRIMARY KEY)");
    let davor = 0;
    for (const m of MIGRATIONS) {
      // Zweiter Lauf der vorigen Runde: bis `davor` durch, an `m.version` gescheitert.
      const vorher = schema();
      scheitertBei = m.version;
      await expect(migrate(stoerend), `v${m.version}`).rejects.toThrow("Strom weg");
      expect(version(db), `Stand nach gescheiterter v${m.version}`).toBe(davor);
      expect(schema(), `Schema nach gescheiterter v${m.version}`).toBe(vorher);

      // Jetzt darf sie durch — und die Kette hält erst an der nächsten an.
      const naechste = MIGRATIONS[MIGRATIONS.indexOf(m) + 1]?.version ?? -1;
      scheitertBei = naechste;
      if (naechste === -1) await migrate(stoerend);
      else await expect(migrate(stoerend)).rejects.toThrow("Strom weg");
      expect(version(db)).toBe(m.version);
      davor = m.version;
    }

    expect(tabellen(db)).toEqual(["_migration", ...ERWARTETE_TABELLEN]);
    db.close();
  });

  it("nimmt auch die DATEN einer gescheiterten Migration zurück", async () => {
    const db = new SQL.Database();
    const basis = adapter(db);
    await migrate(basis);
    const letzte = MIGRATIONS[MIGRATIONS.length - 1].version;
    db.run("INSERT INTO person (id, name) VALUES ('p1', 'Vorher')");
    // Die letzte Migration noch einmal ansetzen, mit einem Eingriff mittendrin.
    db.run(`DELETE FROM _migration WHERE version = ${letzte}`);
    let eingegriffen = false;
    const stoerend: MigrationsDb = {
      ...basis,
      async execute(sql: string, werte: unknown[] = []) {
        if (sql.startsWith("INSERT INTO _migration")) {
          db.run("UPDATE person SET name = 'Halb' WHERE id = 'p1'");
          eingegriffen = true;
          throw new Error("Strom weg");
        }
        return basis.execute(sql, werte);
      },
    };

    await expect(migrate(stoerend)).rejects.toThrow("zurückgenommen");

    expect(eingegriffen).toBe(true);
    expect(db.exec("SELECT name FROM person WHERE id = 'p1'")[0].values[0][0]).toBe("Vorher");
    expect(version(db)).toBe(letzte - 1);
    db.close();
  });

  // Beide wirken innerhalb einer Transaktion nicht: `VACUUM` scheitert, `PRAGMA
  // foreign_keys` wird still übergangen — eine Migration, die sich darauf verlässt,
  // täte etwas anderes, als dasteht.
  it("enthält kein Statement, das in einer Transaktion nicht wirkt", () => {
    const verboten = MIGRATIONS.flatMap((m) =>
      m.sql
        .filter((stmt) => /^\s*(--[^\n]*\n\s*)*(VACUUM|PRAGMA\s+foreign_keys|BEGIN|COMMIT|ROLLBACK)\b/i.test(stmt))
        .map((stmt) => `v${m.version}: ${stmt.trim().slice(0, 60)}`),
    );
    expect(verboten).toEqual([]);
  });

  it("läuft ein zweites Mal folgenlos durch", async () => {
    const db = new SQL.Database();
    await migrate(adapter(db));
    await migrate(adapter(db)); // darf nicht werfen
    expect(tabellen(db)).toEqual(["_migration", ...ERWARTETE_TABELLEN]);
    db.close();
  });

  /**
   * Der Fall, für den früher eine Scheintransaktion hier stand: v11 fügt ZWEI Spalten
   * hinzu. Bricht es nach der ersten ab, steht die Version nicht — und der nächste Start
   * lief in „duplicate column name" und ließ die App dauerhaft nicht mehr hochkommen.
   * Seit 2026-11-10 läuft jede Migration in einer echten Transaktion (siehe db.ts) und
   * dieser Zustand entsteht nicht mehr neu; das Wiederholen bleibt trotzdem folgenlos,
   * für Bestände, die unter dem alten Ablauf stehengeblieben sind.
   */
  /**
   * v18 nimmt weg statt hinzuzufügen — dieselbe Wiederholbarkeit muss auch dann halten.
   * `DROP TABLE` trägt `IF EXISTS`, für `DROP COLUMN` hat SQLite kein Gegenstück; das
   * fängt migrate() über PRAGMA table_info ab. Ohne diese Prüfung stünde nach einem
   * Abbruch dauerhaft „no such column" zwischen der App und ihren Daten.
   */
  it("übersteht ein mittendrin abgebrochenes Aufräumen", async () => {
    const db = new SQL.Database();
    apply(db, 0, 17);
    db.run("CREATE TABLE IF NOT EXISTS _migration (version INTEGER PRIMARY KEY)");
    for (const m of MIGRATIONS) {
      if (m.version <= 17) db.run(`INSERT INTO _migration (version) VALUES (${m.version})`);
    }
    // v18 halb ausgeführt: eine Tabelle und eine Spalte schon weg, Versionseintrag fehlt.
    db.run("DROP TABLE szenario_posten");
    db.run("ALTER TABLE topf DROP COLUMN wiederbeschaffung");

    await migrate(adapter(db));

    expect(tabellen(db)).not.toContain("szenario");
    expect(spalten(db, "topf")).not.toContain("inventar_id");
    expect(version(db)).toBe(MIGRATIONS[MIGRATIONS.length - 1].version);
    db.close();
  });

  it("übersteht eine mittendrin abgebrochene Migration", async () => {
    const db = new SQL.Database();
    apply(db, 0, 10);
    db.run("CREATE TABLE IF NOT EXISTS _migration (version INTEGER PRIMARY KEY)");
    for (const m of MIGRATIONS) {
      if (m.version <= 10) db.run(`INSERT INTO _migration (version) VALUES (${m.version})`);
    }
    // v11 halb ausgeführt: erste Spalte da, Versionseintrag fehlt.
    db.run("ALTER TABLE ist_buchung ADD COLUMN transfer_id TEXT");

    await migrate(adapter(db));

    expect(spalten(db, "ist_buchung")).toEqual(
      expect.arrayContaining(["transfer_id", "gegenkonto_id"]),
    );
    expect(version(db)).toBe(MIGRATIONS[MIGRATIONS.length - 1].version);
    db.close();
  });
  /**
   * `-- @wennLeer` in `migrate()` selbst, nicht nur im Nachbau `apply()`: v84 lässt
   * `zahlungsregel` nur fallen, wenn jede Zeile überführt ist. Hier bleibt eine liegen
   * (ihre Id gibt es schon als Vertrag), und die Tabelle muss mit ihr stehen bleiben —
   * die Version ist trotzdem verbucht, der nächste Start läuft durch.
   */
  it("lässt eine Tabelle hinter @wennLeer stehen, solange sie Zeilen trägt", async () => {
    const db = new SQL.Database();
    apply(db, 0, 83);
    db.run("CREATE TABLE _migration (version INTEGER PRIMARY KEY)");
    db.run("INSERT INTO _migration (version) VALUES (83)");
    db.run("INSERT INTO vertrag (id, anbieter, beginn, verlaengerung, status) VALUES ('gleich','Venske','2025-01-01','keine','aktiv')");
    db.run(`INSERT INTO zahlungsregel (id, bezeichnung, betrag, rhythmus, startdatum, charakter, vertrag_id)
            VALUES ('r-1','Venske',-100,'monatlich','2025-01-01','Aufwand','gleich'),
                   ('gleich','Wessolek',-999,'monatlich','2025-01-01','Aufwand',NULL)`);
    await migrate(adapter(db));
    expect(version(db)).toBe(MIGRATIONS[MIGRATIONS.length - 1].version);
    expect(db.exec("SELECT id, betrag FROM zahlungsregel")[0].values).toEqual([["gleich", -999]]);
    expect(db.exec("SELECT id, betrag FROM vertrag")[0].values).toEqual([["gleich", -100]]);
    db.close();
  });
});

describe("Vertrags-Kategorie nachtragen (v23)", () => {
  /** Ein Vertrag mit abgeleiteter Zahlungsregel, auf dem Stand VOR der neuen Spalte. */
  function bestand(db: Database) {
    apply(db, 0, 22);
    db.run(
      `INSERT INTO vertrag (id, anbieter, beginn, verlaengerung, status)
       VALUES ('v1', 'O2', '2024-01-01', 'automatisch', 'aktiv')`,
    );
    db.run(
      `INSERT INTO zahlungsregel (id, bezeichnung, betrag, rhythmus, startdatum, charakter, vertrag_id, kategorie_id)
       VALUES ('r1', 'O2', -2999, 'monatlich', '2024-01-01', 'Aufwand', 'v1', 'kat-telefon')`,
    );
  }

  const kategorieVon = (db: Database, id: string) => {
    const r = db.exec(`SELECT kategorie_id FROM vertrag WHERE id = '${id}'`);
    return r[0].values[0][0];
  };

  it("holt die Kategorie aus der Zahlungsregel", () => {
    const db = new SQL.Database();
    bestand(db);

    apply(db, 22, 23);

    // Ohne das trüge kein Bestandsvertrag eine Kategorie, und die Kette begänne erst
    // beim nächsten neu erfassten zu wirken.
    expect(kategorieVon(db, "v1")).toBe("kat-telefon");
    db.close();
  });

  it("ein zweiter Durchgang ändert nichts", () => {
    const db = new SQL.Database();
    bestand(db);
    apply(db, 22, 23);
    // Von Hand nachgesteuert — das darf eine Wiederholung nicht wegwischen.
    db.run("UPDATE vertrag SET kategorie_id = 'kat-vonhand' WHERE id = 'v1'");

    // Nur das UPDATE erneut: das ADD COLUMN fängt `migrate()` über PRAGMA table_info ab
    // (siehe db.ts), der einfache apply()-Helfer hier kennt diese Prüfung nicht.
    const nachtrag = MIGRATIONS.find((m) => m.version === 23)!.sql.find((q) => q.startsWith("UPDATE"))!;
    db.run(nachtrag);

    expect(kategorieVon(db, "v1")).toBe("kat-vonhand");
    db.close();
  });

  it("ein Vertrag ohne Regel-Kategorie bleibt leer", () => {
    const db = new SQL.Database();
    apply(db, 0, 22);
    db.run(
      `INSERT INTO vertrag (id, anbieter, beginn, verlaengerung, status)
       VALUES ('v2', 'Ohne Regel', '2024-01-01', 'keine', 'aktiv')`,
    );

    apply(db, 22, 23);

    expect(kategorieVon(db, "v2")).toBeNull();
    db.close();
  });
});

describe("Vertrags-Kategorie erneut nachtragen (v25)", () => {
  it("holt nach, was v23 im laufenden Betrieb verpasst hat", () => {
    // Der reale Fall: die App hatte Version 23 verbucht, als die Migration erst aus dem
    // ALTER bestand. Der Bestand steht also auf 24, hat die Spalte — und sie ist leer.
    const db = new SQL.Database();
    apply(db, 0, 24);
    db.run(
      `INSERT INTO vertrag (id, anbieter, beginn, verlaengerung, status)
       VALUES ('v1', 'O2', '2024-01-01', 'automatisch', 'aktiv')`,
    );
    db.run(
      `INSERT INTO zahlungsregel (id, bezeichnung, betrag, rhythmus, startdatum, charakter, vertrag_id, kategorie_id)
       VALUES ('r1', 'O2', -2999, 'monatlich', '2024-01-01', 'Aufwand', 'v1', 'kat-telefon')`,
    );

    apply(db, 24, 25);

    expect(db.exec("SELECT kategorie_id FROM vertrag WHERE id = 'v1'")[0].values[0][0]).toBe("kat-telefon");
    db.close();
  });

  it("überschreibt nichts von Hand Gepflegtes", () => {
    const db = new SQL.Database();
    apply(db, 0, 24);
    db.run(
      `INSERT INTO vertrag (id, anbieter, beginn, verlaengerung, status, kategorie_id)
       VALUES ('v1', 'O2', '2024-01-01', 'automatisch', 'aktiv', 'kat-vonhand')`,
    );
    db.run(
      `INSERT INTO zahlungsregel (id, bezeichnung, betrag, rhythmus, startdatum, charakter, vertrag_id, kategorie_id)
       VALUES ('r1', 'O2', -2999, 'monatlich', '2024-01-01', 'Aufwand', 'v1', 'kat-telefon')`,
    );

    apply(db, 24, 25);
    apply(db, 24, 25); // und ein zweites Mal

    expect(db.exec("SELECT kategorie_id FROM vertrag WHERE id = 'v1'")[0].values[0][0]).toBe("kat-vonhand");
    db.close();
  });
});

/**
 * Migration 60 — „Einnahmen > Erstattungen" faellt weg.
 *
 * Entschieden: ein Rueckfluss gehoert in die Kategorie der AUSGABE. Eine Kategorie fuer
 * Erstattungen UNTER den Einnahmen widerspricht dem frontal — derselbe Vorgang stuende je
 * nach Einsortierung fuer zwei verschiedene Aussagen, und die Erkennung nahm liebend gern
 * die falsche.
 *
 * Geloescht wird nur, was leer ist. Das ist keine Vorsicht um ihrer selbst willen: eine
 * Kategorie mit Buchungen wegzuraeumen hiesse, Zuordnungen still zu verlieren, und was
 * dann in der Auswertung fehlt, sucht man an einer ganz anderen Stelle.
 */
describe("Migration 60 — die Kategorie fuer Erstattungen", () => {
  function mitErstattungen(db: InstanceType<typeof SQL.Database>) {
    db.run("INSERT INTO kategorie (id, name, default_charakter) VALUES ('einn','Einnahmen','Ertrag')");
    db.run("INSERT INTO kategorie (id, name, eltern_id, default_charakter) VALUES ('erst','Erstattungen','einn','Ertrag')");
  }
  const namen = (db: InstanceType<typeof SQL.Database>) =>
    (db.exec("SELECT name FROM kategorie ORDER BY name")[0]?.values ?? []).map((z) => z[0]);

  it("raeumt sie weg, solange sie leer ist", () => {
    const db = new SQL.Database();
    apply(db, 0, 59);
    mitErstattungen(db);

    apply(db, 59, 60);

    expect(namen(db)).toEqual(["Einnahmen"]);
    db.close();
  });

  it("laesst sie stehen, wenn Buchungen daran haengen", () => {
    const db = new SQL.Database();
    apply(db, 0, 59);
    mitErstattungen(db);
    db.run(
      `INSERT INTO ist_buchung (id, datum, betrag, konto_id, kategorie_id, charakter, quelle)
       VALUES ('b1','2026-04-08',3490,'giro','erst','Ertrag','import')`,
    );

    apply(db, 59, 60);

    expect(namen(db)).toContain("Erstattungen");
    db.close();
  });

  /**
   * Nicht nur Buchungen halten sie fest. Ein Budget, eine Zahlungsregel, ein Vertrag —
   * jede Spalte, die auf eine Kategorie zeigt, ist ein Grund; eine davon zu vergessen
   * hiesse, einen Verweis ins Leere laufen zu lassen.
   */
  it("laesst sie stehen, wenn eine Zahlungsregel darauf zeigt", () => {
    const db = new SQL.Database();
    apply(db, 0, 59);
    mitErstattungen(db);
    db.run(
      `INSERT INTO zahlungsregel (id, bezeichnung, betrag, rhythmus, startdatum, charakter, kategorie_id)
       VALUES ('r1','Kesselmann',2990,'monatlich','2026-01-01','Ertrag','erst')`,
    );

    apply(db, 59, 60);

    expect(namen(db)).toContain("Erstattungen");
    db.close();
  });

  it("ruehrt eine gleichnamige Kategorie ausserhalb der Einnahmen nicht an", () => {
    const db = new SQL.Database();
    apply(db, 0, 59);
    db.run("INSERT INTO kategorie (id, name, default_charakter) VALUES ('wohn','Wohnen','Aufwand')");
    db.run("INSERT INTO kategorie (id, name, eltern_id, default_charakter) VALUES ('erst2','Erstattungen','wohn','Aufwand')");

    apply(db, 59, 60);

    expect(namen(db)).toContain("Erstattungen");
    db.close();
  });

  it("laeuft ein zweites Mal folgenlos durch", () => {
    const db = new SQL.Database();
    apply(db, 0, 59);
    mitErstattungen(db);

    apply(db, 59, 60);
    expect(() => apply(db, 59, 60)).not.toThrow();

    expect(namen(db)).toEqual(["Einnahmen"]);
    db.close();
  });
});

describe("Migration 63 — halbe Umbuchungen bekommen ihre Richtung zurueck", () => {
  /**
   * Eine Umbuchung ohne Gegenbuchung gibt es nicht. Bis 2026-08-29 legte der Import solche
   * Zeilen als einseitige Umschichtung an, und die zaehlte in kein Budget und in keine
   * Ausgabe — das Geld war weg und fehlte nirgends.
   *
   * Die Zeilen werden NICHT geloescht: die Zahlung hat stattgefunden und steht im Saldo.
   */
  function bestand() {
    const db = new SQL.Database();
    apply(db, 0, 62);
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('giro','Girokonto','Giro','[]')");
    db.run("INSERT INTO kategorie (id, name, default_charakter) VALUES ('sp','Sparen','Umschichtung')");
    return db;
  }

  function umschichtung(
    db: InstanceType<typeof SQL.Database>,
    id: string,
    betrag: number,
    over: { katId?: string | null; transferId?: string | null } = {},
  ) {
    db.run(
      `INSERT INTO ist_buchung (id, datum, betrag, konto_id, kategorie_id, charakter, quelle,
         transfer_id, kategorie_herkunft)
       VALUES (?, '2026-08-11', ?, 'giro', ?, 'Umschichtung', 'import', ?, 'automatisch')`,
      [id, betrag, over.katId ?? null, over.transferId ?? null],
    );
  }

  const charakterVon = (db: InstanceType<typeof SQL.Database>, id: string) =>
    String(db.exec(`SELECT charakter FROM ist_buchung WHERE id='${id}'`)[0].values[0][0]);

  it("macht aus einem halben Abgang einen Aufwand und aus einem Zugang einen Ertrag", () => {
    const db = bestand();
    umschichtung(db, "ab", -4500);
    umschichtung(db, "zu", 4500);
    apply(db, 62, 63);
    expect(charakterVon(db, "ab")).toBe("Aufwand");
    expect(charakterVon(db, "zu")).toBe("Ertrag");
    // Die Zeilen bleiben — der Saldo haengt an ihnen.
    expect(db.exec("SELECT count(*) FROM ist_buchung")[0].values[0][0]).toBe(2);
    db.close();
  });

  it("laesst ein echtes Paar unberuehrt", () => {
    const db = bestand();
    umschichtung(db, "paar", -4500, { transferId: "t1" });
    apply(db, 62, 63);
    expect(charakterVon(db, "paar")).toBe("Umschichtung");
    db.close();
  });

  it("laesst eine gewollte Umschichtung MIT Kategorie unberuehrt", () => {
    const db = bestand();
    umschichtung(db, "sparen", -4500, { katId: "sp" });
    apply(db, 62, 63);
    expect(charakterVon(db, "sparen")).toBe("Umschichtung");
    db.close();
  });

  /**
   * Der Fall, der ohne die vierte Bedingung falsch liefe: bei einer geteilten Buchung ist
   * `kategorie_id` leer, OHNE dass sie unkategorisiert waere — ihre Kategorien stehen in
   * `ist_buchung_aufteilung`. Sie sieht damit aus wie eine halbe Umbuchung.
   */
  it("laesst eine GETEILTE Umschichtung unberuehrt", () => {
    const db = bestand();
    umschichtung(db, "geteilt", -4500);
    db.run(
      "INSERT INTO ist_buchung_aufteilung (istbuchung_id, kategorie_id, betrag) VALUES ('geteilt','sp',-4500)",
    );
    apply(db, 62, 63);
    expect(charakterVon(db, "geteilt")).toBe("Umschichtung");
    db.close();
  });

  it("ist wiederholbar — ein zweiter Lauf aendert nichts mehr", () => {
    const db = bestand();
    umschichtung(db, "ab", -4500);
    apply(db, 62, 63);
    const nachErstem = db.exec("SELECT charakter, betrag FROM ist_buchung")[0].values;
    apply(db, 62, 63);
    expect(db.exec("SELECT charakter, betrag FROM ist_buchung")[0].values).toEqual(nachErstem);
    db.close();
  });
});

describe("Migration 73 — ein Konto stilllegen", () => {
  it("führt jedes vorhandene Konto weiter als aktiv", () => {
    // Die wichtigste Zusicherung der Spalte: der Altbestand darf sie nicht spüren. Mit
    // Vorgabe 0 wären nach dem ersten Start nach dem Update ALLE Konten stillgelegt — die
    // Buchungsmaske hätte keine Auswahl mehr und die Übersicht sähe leer aus.
    const db = new SQL.Database();
    apply(db, 0, 72);
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('k1','Girokonto','Giro','[]')");
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('k2','Bargeld','Bargeld','[]')");

    apply(db, 72, 73);

    expect(db.exec("SELECT id, aktiv FROM zahlungskonto ORDER BY id")[0].values).toEqual([
      ["k1", 1],
      ["k2", 1],
    ]);
    db.close();
  });

  it("läuft ein zweites Mal folgenlos durch", () => {
    // `ALTER TABLE … ADD COLUMN` kennt kein `IF NOT EXISTS`; dass es trotzdem wiederholbar
    // ist, leistet die Spaltenprüfung in `migrate()` — und `apply()` spiegelt sie.
    const db = new SQL.Database();
    apply(db, 0, 73);
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('k1','Girokonto','Giro','[]')");
    db.run("UPDATE zahlungskonto SET aktiv = 0 WHERE id = 'k1'");

    apply(db, 72, 73);

    expect(db.exec("SELECT aktiv FROM zahlungskonto")[0].values).toEqual([[0]]);
    db.close();
  });
});

describe("Migration 79 — eine Rücklage: nur das Schema", () => {
  /** Ein Bestand vor v79 mit einer Rücklage jeder Form, ohne Fremdschlüssel-Widerspruch. */
  function vor79(): Database {
    const db = new SQL.Database();
    apply(db, 0, 78);
    db.run("INSERT INTO kategorie (id, name, default_charakter) VALUES ('kat-a','Haushalt','Aufwand'), ('kat-b','Freizeit','Aufwand')");
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('k1','Girokonto','Giro','[]')");
    db.run(
      `INSERT INTO ruecklage (id, bezeichnung, ziel, frist_monate, rate, beginn, kategorie_id, konto_id, beendet_am) VALUES
         ('r-ziel','Brammert',120000,24,NULL,'2025-03-01','kat-a','k1',NULL),
         ('r-frei','Ossenkamp',NULL,NULL,5000,'2025-06-01',NULL,NULL,NULL),
         ('r-ende','Tiedjen',NULL,NULL,2000,'2024-01-01',NULL,NULL,'2025-02-10')`,
    );
    return db;
  }

  it("legt die beiden Tabellen und die beiden Spalten an", () => {
    const db = vor79();
    apply(db, 78, 79);
    expect(spalten(db, "ruecklage")).toEqual(expect.arrayContaining(["art", "findet_ab"]));
    expect(spalten(db, "ruecklage_rate")).toEqual(["ruecklage_id", "ab_monat", "betrag"]);
    // Ohne `herkunft`: es gäbe nur einen Wert (Begründung an der Migration).
    expect(spalten(db, "ruecklage_zuordnung")).toEqual(["istbuchung_id", "kategorie_id", "ruecklage_id"]);
    expect(indexExistiert(db, "ux_ruecklage_zuordnung")).toBe(true);
    expect(indexExistiert(db, "ix_ruecklage_zuordnung_ruecklage")).toBe(true);
    db.close();
  });

  it("macht jede bestehende Rücklage abschliessend, ohne Fundfenster, und füllt nichts", () => {
    // Die Zusicherung, auf der das ganze Paket steht: nach v79 rechnet der Bestand wie
    // davor. Kein `findet_ab` heisst, keine Kategorie findet etwas von selbst; keine Rate
    // in der Reihe heisst, `rate` bleibt die einzige Quelle.
    const db = vor79();
    apply(db, 78, 79);
    expect(db.exec("SELECT id, art, findet_ab, rate FROM ruecklage ORDER BY id")[0].values).toEqual([
      ["r-ende", "abschliessend", null, 2000],
      ["r-frei", "abschliessend", null, 5000],
      ["r-ziel", "abschliessend", null, null],
    ]);
    expect(db.exec("SELECT COUNT(*) FROM ruecklage_rate")[0].values[0][0]).toBe(0);
    expect(db.exec("SELECT COUNT(*) FROM ruecklage_zuordnung")[0].values[0][0]).toBe(0);
    db.close();
  });

  it("läuft ein zweites Mal folgenlos durch", () => {
    const db = vor79();
    apply(db, 78, 79);
    db.run("UPDATE ruecklage SET art = 'fortlaufend', findet_ab = '2025-07-01' WHERE id = 'r-frei'");
    db.run("INSERT INTO ruecklage_rate (ruecklage_id, ab_monat, betrag) VALUES ('r-frei','2025-06',5000)");
    apply(db, 78, 79);
    expect(db.exec("SELECT art, findet_ab FROM ruecklage WHERE id = 'r-frei'")[0].values).toEqual([["fortlaufend", "2025-07-01"]]);
    expect(db.exec("SELECT COUNT(*) FROM ruecklage_rate")[0].values[0][0]).toBe(1);
    db.close();
  });

  it("lässt je Buchung und Kategorie genau eine Zuordnung zu, auch für die ganze Buchung", () => {
    const db = vor79();
    apply(db, 78, 79);
    db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle) VALUES ('b1','2025-08-04',-12000,'k1','Aufwand','manuell')");
    db.run("INSERT INTO ruecklage_zuordnung (istbuchung_id, kategorie_id, ruecklage_id) VALUES ('b1','kat-a','r-ziel')");
    // Ein anderer Anteil derselben Buchung ist eine eigene Frage.
    db.run("INSERT INTO ruecklage_zuordnung (istbuchung_id, kategorie_id, ruecklage_id) VALUES ('b1','kat-b','r-frei')");
    db.run("INSERT INTO ruecklage_zuordnung (istbuchung_id, kategorie_id, ruecklage_id) VALUES ('b1',NULL,NULL)");
    expect(() =>
      db.run("INSERT INTO ruecklage_zuordnung (istbuchung_id, kategorie_id, ruecklage_id) VALUES ('b1','kat-a','r-frei')"),
    ).toThrow(/UNIQUE/);
    // Der Fall, für den der Index ein Ausdruck ist: zweimal NULL wäre in einem gewöhnlichen
    // UNIQUE erlaubt, weil SQLite NULL als verschieden zählt.
    expect(() =>
      db.run("INSERT INTO ruecklage_zuordnung (istbuchung_id, kategorie_id, ruecklage_id) VALUES ('b1',NULL,'r-ziel')"),
    ).toThrow(/UNIQUE/);
    db.close();
  });

  it("räumt Reihe und Zuordnung per CASCADE mit ab, wenn die Fremdschlüssel an sind wie in der App", () => {
    // sql.js hat sie von Haus aus AUS (`persistence/CLAUDE.md`); ohne diese Zeile prüfte
    // der Test etwas anderes, als die App tut.
    const db = vor79();
    apply(db, 78, 79);
    db.run("PRAGMA foreign_keys = ON");
    db.run(
      "INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle) VALUES ('b1','2025-08-04',-12000,'k1','Aufwand','manuell'), ('b2','2025-08-05',-3000,'k1','Aufwand','manuell')",
    );
    db.run("INSERT INTO ruecklage_rate (ruecklage_id, ab_monat, betrag) VALUES ('r-frei','2025-06',5000), ('r-ziel','2025-03',5000)");
    db.run(
      `INSERT INTO ruecklage_zuordnung (istbuchung_id, kategorie_id, ruecklage_id) VALUES
         ('b1',NULL,'r-frei'), ('b2','kat-a','r-ziel'), ('b2','kat-b','r-ziel')`,
    );
    const zuordnungen = () =>
      db.exec("SELECT istbuchung_id, kategorie_id, ruecklage_id FROM ruecklage_zuordnung ORDER BY istbuchung_id, kategorie_id")[0]
        ?.values ?? [];

    db.run("DELETE FROM ruecklage WHERE id = 'r-frei'");
    expect(db.exec("SELECT ruecklage_id FROM ruecklage_rate")[0].values).toEqual([["r-ziel"]]);
    expect(zuordnungen()).toEqual([["b2", "kat-a", "r-ziel"], ["b2", "kat-b", "r-ziel"]]);

    db.run("DELETE FROM kategorie WHERE id = 'kat-b'");
    expect(zuordnungen()).toEqual([["b2", "kat-a", "r-ziel"]]);

    db.run("DELETE FROM ist_buchung WHERE id = 'b2'");
    expect(zuordnungen()).toEqual([]);

    // Eine Zuordnung auf eine Rücklage, die es nicht gibt, kommt gar nicht erst hinein.
    expect(() =>
      db.run("INSERT INTO ruecklage_zuordnung (istbuchung_id, kategorie_id, ruecklage_id) VALUES ('b1',NULL,'gibt-es-nicht')"),
    ).toThrow(/FOREIGN KEY/);
    expect(db.exec("PRAGMA foreign_key_check")).toEqual([]);
    db.close();
  });
});

describe("Migration 80 — eine Rücklage: freie Rate in die Reihe, Fundfenster ab heute", () => {
  /** Ein Bestand vor v80: jede Form, mit und ohne Kategorie, laufend und beendet. */
  function vor80(): Database {
    const db = new SQL.Database();
    apply(db, 0, 79);
    db.run("INSERT INTO kategorie (id, name, default_charakter) VALUES ('kat-a','Haushalt','Aufwand')");
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('k1','Girokonto','Giro','[]')");
    db.run(
      `INSERT INTO ruecklage (id, bezeichnung, ziel, frist_monate, rate, beginn, kategorie_id, konto_id, beendet_am) VALUES
         ('r-ziel','Brammert',120000,24,NULL,'2025-03-01','kat-a','k1',NULL),
         ('r-frei','Ossenkamp',NULL,NULL,5000,'2025-06-14','kat-a',NULL,NULL),
         ('r-ohne','Luedersen',NULL,NULL,3000,'2024-11-02',NULL,NULL,NULL),
         ('r-ende','Tiedjen',NULL,NULL,2000,'2024-01-01','kat-a',NULL,'2025-02-10'),
         ('r-beides','Wernholt',60000,12,1500,'2025-01-01',NULL,NULL,NULL)`,
    );
    return db;
  }
  const heute = (db: Database) => String(db.exec("SELECT date('now','localtime')")[0].values[0][0]);

  it("legt die freie Rate als erste Zeile der Reihe an, ab dem Monat des Beginns, und leert `rate`", () => {
    const db = vor80();
    apply(db, 79, 80);
    expect(db.exec("SELECT ruecklage_id, ab_monat, betrag FROM ruecklage_rate ORDER BY ruecklage_id")[0].values).toEqual([
      ["r-ende", "2024-01", 2000],
      ["r-frei", "2025-06", 5000],
      ["r-ohne", "2024-11", 3000],
    ]);
    // Mit Ziel und Frist folgt die Rate aus beiden; eine daneben eingetragene Rate wurde
    // nie gelesen und bleibt, wo sie ist.
    expect(db.exec("SELECT id, rate FROM ruecklage ORDER BY id")[0].values).toEqual([
      ["r-beides", 1500],
      ["r-ende", null],
      ["r-frei", null],
      ["r-ohne", null],
      ["r-ziel", null],
    ]);
    db.close();
  });

  it("lässt nur eine laufende Rücklage mit Kategorie ab dem Tag der Umstellung finden", () => {
    const db = vor80();
    apply(db, 79, 80);
    const tag = heute(db);
    // Die Form, nicht der Wert: der Tag hängt an Uhr und Zeitzone.
    expect(tag).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(db.exec("SELECT id, findet_ab FROM ruecklage ORDER BY id")[0].values).toEqual([
      ["r-beides", null], // ohne Kategorie
      ["r-ende", null], // beendet
      ["r-frei", tag],
      ["r-ohne", null], // ohne Kategorie
      ["r-ziel", tag],
    ]);
    db.close();
  });

  it("läuft ein zweites Mal folgenlos durch und überschreibt kein gesetztes Fundfenster", () => {
    const db = vor80();
    apply(db, 79, 80);
    db.run("UPDATE ruecklage SET findet_ab = '2026-12-01' WHERE id = 'r-ziel'");
    const vorher = db.exec("SELECT * FROM ruecklage ORDER BY id")[0].values;
    const reiheVorher = db.exec("SELECT * FROM ruecklage_rate ORDER BY ruecklage_id")[0].values;
    apply(db, 79, 80);
    expect(db.exec("SELECT * FROM ruecklage ORDER BY id")[0].values).toEqual(vorher);
    expect(db.exec("SELECT * FROM ruecklage_rate ORDER BY ruecklage_id")[0].values).toEqual(reiheVorher);
    db.close();
  });

  it("lässt `rate` stehen, wo die Reihe für den Monat schon einen anderen Betrag trägt", () => {
    // Überführt ist nur, was je Zeile geprüft in der Reihe steht — sonst ginge die Zahl
    // verloren, ohne dass sie irgendwo anders stünde.
    const db = vor80();
    db.run("INSERT INTO ruecklage_rate (ruecklage_id, ab_monat, betrag) VALUES ('r-frei','2025-06',4000)");
    apply(db, 79, 80);
    expect(db.exec("SELECT rate FROM ruecklage WHERE id = 'r-frei'")[0].values).toEqual([[5000]]);
    expect(db.exec("SELECT betrag FROM ruecklage_rate WHERE ruecklage_id = 'r-frei'")[0].values).toEqual([[4000]]);
    db.close();
  });

  it("hinterlässt mit eingeschalteten Fremdschlüsseln keinen Widerspruch", () => {
    const db = vor80();
    db.run("PRAGMA foreign_keys = ON");
    apply(db, 79, 80);
    expect(db.exec("PRAGMA foreign_key_check")).toEqual([]);
    db.close();
  });
});

describe("Migration 81 — eine Rücklage: die aufbauenden Budgets werden Rücklagen", () => {
  /**
   * Ein Bestand nach v80: aufbauende Budgets in jeder Lage — mit Konto, mit verschwundenem
   * Konto, mit verwaister Kategorie, ohne `start`, eines mit einer Id, die schon eine
   * Rücklage trägt —, dazu ein monatliches, das bleiben muss, wie es ist.
   */
  function vor81(fremdschluessel = false): Database {
    const db = new SQL.Database();
    if (fremdschluessel) db.run("PRAGMA foreign_keys = ON");
    apply(db, 0, 80);
    db.run("INSERT INTO kategorie (id, name, default_charakter) VALUES ('kat-reise','Tellwick','Aufwand'), ('kat-markt','Ombrast','Aufwand')");
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('k-tg','Tagesgeld','Tagesgeld','[]'), ('k-giro','Girokonto','Giro','[]')");
    db.run(
      `INSERT INTO budget (id, kategorie_id, konto_id, art, start) VALUES
         ('b-reise','kat-reise','k-tg','aufbauend','2025-03-01'),
         ('b-markt','kat-markt','k-giro','monatlich','2025-01-01')`,
    );
    db.run(
      `INSERT INTO budget_betrag (budget_id, ab_monat, betrag) VALUES
         ('b-reise','2025-03',8000), ('b-reise','2025-09',9500),
         ('b-markt','2025-01',30000)`,
    );
    // Eine Rücklage von Hand, deren Id ein aufbauendes Budget unten auch trägt.
    db.run("INSERT INTO ruecklage (id, bezeichnung, ziel, frist_monate, beginn, kategorie_id, art) VALUES ('b-kollision','Quelvin',60000,12,'2025-01-01','kat-reise','abschliessend')");
    if (!fremdschluessel) {
      // Was nur mit abgeschalteten Fremdschlüsseln entsteht: verschwundenes Konto,
      // verwaiste Kategorie, kein Start.
      db.run(
        `INSERT INTO budget (id, kategorie_id, konto_id, art, start) VALUES
           ('b-weg','kat-reise','k-geloescht','aufbauend','2025-05-01'),
           ('b-waise','kat-geloescht','k-tg','aufbauend','2025-02-01'),
           ('b-ohne','kat-markt','k-tg','aufbauend',NULL),
           ('b-kollision','kat-reise','k-tg','aufbauend','2025-04-01')`,
      );
      db.run(
        `INSERT INTO budget_betrag (budget_id, ab_monat, betrag) VALUES
           ('b-weg','2025-05',2000), ('b-waise','2025-02',1000), ('b-ohne','2025-07',3000),
           ('b-kollision','2025-04',4000)`,
      );
    }
    return db;
  }
  const zeilen = (db: Database, sql: string) => db.exec(sql)[0]?.values ?? [];

  it("überführt ein aufbauendes Budget mit derselben Id als Rücklage, die weiterläuft", () => {
    const db = vor81();
    apply(db, 80, 81);
    expect(zeilen(db, "SELECT id, bezeichnung, ziel, frist_monate, rate, beginn, kategorie_id, konto_id, beendet_am, art, findet_ab FROM ruecklage WHERE id = 'b-reise'")).toEqual([
      ["b-reise", "Tellwick", null, null, null, "2025-03-01", "kat-reise", "k-tg", null, "fortlaufend", null],
    ]);
    expect(zeilen(db, "SELECT ab_monat, betrag FROM ruecklage_rate WHERE ruecklage_id = 'b-reise' ORDER BY ab_monat")).toEqual([
      ["2025-03", 8000],
      ["2025-09", 9500],
    ]);
    // Abgeräumt: das Budget und seine Beträge.
    expect(zeilen(db, "SELECT COUNT(*) FROM budget WHERE id = 'b-reise'")).toEqual([[0]]);
    expect(zeilen(db, "SELECT COUNT(*) FROM budget_betrag WHERE budget_id = 'b-reise'")).toEqual([[0]]);
    db.close();
  });

  it("lässt das monatliche Budget unberührt", () => {
    const db = vor81();
    apply(db, 80, 81);
    expect(zeilen(db, "SELECT id, art FROM budget WHERE art = 'monatlich'")).toEqual([["b-markt", "monatlich"]]);
    expect(zeilen(db, "SELECT budget_id, ab_monat, betrag FROM budget_betrag WHERE budget_id = 'b-markt'")).toEqual([["b-markt", "2025-01", 30000]]);
    expect(zeilen(db, "SELECT COUNT(*) FROM ruecklage WHERE id = 'b-markt'")).toEqual([[0]]);
    db.close();
  });

  it("nimmt ein verschwundenes Konto nicht mit — die Rücklage ist dann reine Rechnung", () => {
    const db = vor81();
    apply(db, 80, 81);
    expect(zeilen(db, "SELECT konto_id, kategorie_id, bezeichnung FROM ruecklage WHERE id = 'b-weg'")).toEqual([[null, "kat-reise", "Tellwick"]]);
    db.close();
  });

  it("lässt bei verwaister Kategorie die Kategorie leer und nennt sie schlicht Rücklage", () => {
    const db = vor81();
    apply(db, 80, 81);
    expect(zeilen(db, "SELECT kategorie_id, bezeichnung, konto_id FROM ruecklage WHERE id = 'b-waise'")).toEqual([[null, "Rücklage", "k-tg"]]);
    db.close();
  });

  it("beginnt ohne `start` mit dem ersten Betragsmonat", () => {
    const db = vor81();
    apply(db, 80, 81);
    expect(zeilen(db, "SELECT beginn, findet_ab FROM ruecklage WHERE id = 'b-ohne'")).toEqual([["2025-07-01", null]]);
    db.close();
  });

  it("lässt ein Budget stehen, dessen Id schon eine Rücklage trägt — nichts geht verloren", () => {
    const db = vor81();
    apply(db, 80, 81);
    // Die Rücklage von Hand ist dieselbe wie vorher, ohne fremde Raten.
    expect(zeilen(db, "SELECT bezeichnung, art, ziel FROM ruecklage WHERE id = 'b-kollision'")).toEqual([["Quelvin", "abschliessend", 60000]]);
    expect(zeilen(db, "SELECT COUNT(*) FROM ruecklage_rate WHERE ruecklage_id = 'b-kollision'")).toEqual([[0]]);
    // Das Budget samt Betrag steht weiter da.
    expect(zeilen(db, "SELECT art, start FROM budget WHERE id = 'b-kollision'")).toEqual([["aufbauend", "2025-04-01"]]);
    expect(zeilen(db, "SELECT ab_monat, betrag FROM budget_betrag WHERE budget_id = 'b-kollision'")).toEqual([["2025-04", 4000]]);
    db.close();
  });

  it("läuft ein zweites Mal folgenlos durch", () => {
    const db = vor81();
    apply(db, 80, 81);
    const stand = (t: string) => zeilen(db, `SELECT * FROM ${t} ORDER BY 1, 2`);
    const vorher = ["ruecklage", "ruecklage_rate", "budget", "budget_betrag"].map(stand);
    apply(db, 80, 81);
    expect(["ruecklage", "ruecklage_rate", "budget", "budget_betrag"].map(stand)).toEqual(vorher);
    db.close();
  });

  it("hinterlässt mit eingeschalteten Fremdschlüsseln keinen Widerspruch", () => {
    // Mit den Fremdschlüsseln an lassen sich die Altfälle mit verwaisten Verweisen nicht
    // anlegen; geprüft wird der Normalfall samt Kollision und monatlichem Budget.
    const db = vor81(true);
    apply(db, 80, 81);
    expect(db.exec("PRAGMA foreign_key_check")).toEqual([]);
    expect(zeilen(db, "SELECT id, art FROM ruecklage ORDER BY id")).toEqual([["b-kollision", "abschliessend"], ["b-reise", "fortlaufend"]]);
    db.close();
  });

  it("hinterlässt auch nach den Altfällen, nach der Kette geprüft, keinen neuen Widerspruch", () => {
    // Die verwaisten Verweise lagen VOR der Migration im Bestand (Budget auf ein
    // verschwundenes Konto bzw. eine verschwundene Kategorie). Was 81 hinzufügt, verweist
    // auf nichts, was es nicht gibt — die Prüfung nach der Kette meldet nur noch das
    // stehengebliebene Budget der Kollision nicht, und das hat gültige Verweise.
    const db = vor81();
    apply(db, 80, 81);
    expect(db.exec("PRAGMA foreign_key_check")).toEqual([]);
    db.close();
  });
});

describe("Migration 87 — die Art der Rücklage, gewählt statt abgeleitet", () => {
  it("macht jede Rücklage zur Sparrate, ausser der mit Kauf und Nutzungsdauer", () => {
    const db = new SQL.Database();
    db.run("PRAGMA foreign_keys = ON");
    apply(db, 0, 86);
    db.run("INSERT INTO kategorie (id, name, default_charakter) VALUES ('kat-heim','Wellbrock','Aufwand')");
    const zeile = (id: string, art: string, kauf: string) =>
      db.run(
        `INSERT INTO ruecklage (id, bezeichnung, ziel, frist_monate, beginn, kategorie_id, art, findet_ab, kauf_datum, kauf_preis, nutzungsdauer_monate)
         VALUES ('${id}','${id}',60000,12,'2026-01-01','kat-heim','${art}','2026-01-01',${kauf})`,
      );
    zeile("r-ohne", "abschliessend", "NULL,NULL,NULL");
    zeile("r-kauf", "abschliessend", "'2024-03-15',120000,60");
    // Eine halbe Angabe (nur von Hand in der Datei möglich) ist keine Aussage.
    zeile("r-halb", "abschliessend", "'2024-03-15',NULL,NULL");
    zeile("r-laeuft", "fortlaufend", "NULL,NULL,NULL");
    const alt = "SELECT id, bezeichnung, ziel, frist_monate, beginn, kategorie_id, art, findet_ab, kauf_datum, kauf_preis, nutzungsdauer_monate FROM ruecklage ORDER BY id";
    const vorher = db.exec(alt)[0].values;
    apply(db, 86, 87);
    expect(db.exec(alt)[0].values).toEqual(vorher);
    const gruppen = "SELECT id, gruppe FROM ruecklage ORDER BY id";
    const erwartet = [["r-halb", "sparrate"], ["r-kauf", "wertverlust"], ["r-laeuft", "sparrate"], ["r-ohne", "sparrate"]];
    expect(db.exec(gruppen)[0].values).toEqual(erwartet);
    // Ein zweiter Lauf überspringt die Spalte und überschreibt keine Wahl, die danach fiel.
    db.run("UPDATE ruecklage SET gruppe = 'sparrate' WHERE id = 'r-kauf'");
    db.run("UPDATE ruecklage SET kauf_datum = NULL, kauf_preis = NULL, nutzungsdauer_monate = NULL WHERE id = 'r-kauf'");
    apply(db, 86, 87);
    expect(db.exec("SELECT gruppe FROM ruecklage WHERE id = 'r-kauf'")[0].values).toEqual([["sparrate"]]);
    expect(db.exec("PRAGMA foreign_key_check")).toEqual([]);
    db.close();
  });
});

describe("Migration 82 — Kauf und Nutzungsdauer an der Rücklage, nur das Schema", () => {
  it("legt drei leere Spalten an und lässt jede bestehende Rücklage, wie sie ist", () => {
    const db = new SQL.Database();
    db.run("PRAGMA foreign_keys = ON");
    apply(db, 0, 81);
    db.run("INSERT INTO kategorie (id, name, default_charakter) VALUES ('kat-heim','Wellbrock','Aufwand')");
    db.run(
      "INSERT INTO ruecklage (id, bezeichnung, ziel, frist_monate, beginn, kategorie_id, art, findet_ab) VALUES ('r-1','Ostendorp',60000,12,'2026-01-01','kat-heim','abschliessend','2026-01-01')",
    );
    const alt = "SELECT id, bezeichnung, ziel, frist_monate, beginn, kategorie_id, art, findet_ab FROM ruecklage";
    const vorher = db.exec(alt)[0].values;
    apply(db, 81, 82);
    expect(db.exec(alt)[0].values).toEqual(vorher);
    expect(db.exec("SELECT kauf_datum, kauf_preis, nutzungsdauer_monate FROM ruecklage")[0].values).toEqual([[null, null, null]]);
    // Ein zweiter Lauf überspringt die Spalten (`PRAGMA table_info`) und ändert nichts.
    apply(db, 81, 82);
    expect(db.exec("SELECT kauf_datum, kauf_preis, nutzungsdauer_monate FROM ruecklage")[0].values).toEqual([[null, null, null]]);
    expect(db.exec("PRAGMA foreign_key_check")).toEqual([]);
    db.close();
  });
});

describe("Migration 83 — ein Depot wählt, ob es zum Vorsorgeziel zählt, und kennt sein Verrechnungskonto", () => {
  /** Ein Bestand vor 83: zwei Depots, dazu keines, eines oder zwei Vorsorgeziele. */
  function vor83(ziele: readonly (readonly [string, string])[], fremdschluessel = false): Database {
    const db = new SQL.Database();
    if (fremdschluessel) db.run("PRAGMA foreign_keys = ON");
    // Bis 81: die 82 gehört einem anderen Bereich und berührt das Depot nicht.
    apply(db, 0, 81);
    db.run("INSERT INTO bankzugang (id, bezeichnung, url, blz, benutzer, angelegt_am) VALUES ('z','Ormelbank','https://example.invalid','99999990','u','2025-01-01')");
    db.run("INSERT INTO depot (id, zugang_id, schluessel, bezeichnung) VALUES ('d-1','z','1|','Erstdepot'), ('d-2','z','2|','Zweitdepot')");
    for (const [id, erfasstAm] of ziele) {
      db.run("INSERT INTO vorsorgeziel (id, bezeichnung, erfasst_am) VALUES (?, ?, ?)", [id, id, erfasstAm]);
    }
    return db;
  }
  const zeilen = (db: Database, sql: string) => db.exec(sql)[0]?.values ?? [];

  it("ordnet jedes bestehende Depot dem vorhandenen Ziel zu — bis hierher zählten alle", () => {
    const db = vor83([["ziel-a", "2025-01-01"]]);
    apply(db, 81, 83);
    expect(zeilen(db, "SELECT id, vorsorgeziel_id, verrechnungskonto_id FROM depot ORDER BY id")).toEqual([
      ["d-1", "ziel-a", null],
      ["d-2", "ziel-a", null],
    ]);
    db.close();
  });

  it("lässt die Zuordnung ohne Ziel leer und belegt kein Verrechnungskonto vor", () => {
    const db = vor83([]);
    apply(db, 81, 83);
    expect(zeilen(db, "SELECT vorsorgeziel_id, verrechnungskonto_id FROM depot")).toEqual([[null, null], [null, null]]);
    db.close();
  });

  it("nimmt bei mehreren Zielen das zuerst angelegte, wie die Use-Cases", () => {
    const db = vor83([["ziel-spaet", "2025-06-01"], ["ziel-frueh", "2025-02-01"]]);
    apply(db, 81, 83);
    expect(zeilen(db, "SELECT DISTINCT vorsorgeziel_id FROM depot")).toEqual([["ziel-frueh"]]);
    db.close();
  });

  it("läuft ein zweites Mal folgenlos durch", () => {
    const db = vor83([["ziel-a", "2025-01-01"]]);
    apply(db, 81, 83);
    const vorher = zeilen(db, "SELECT * FROM depot ORDER BY id");
    apply(db, 81, 83);
    expect(zeilen(db, "SELECT * FROM depot ORDER BY id")).toEqual(vorher);
    db.close();
  });

  it("hinterlässt mit eingeschalteten Fremdschlüsseln keinen Widerspruch; Ziel und Konto lösen beim Löschen nur den Verweis", () => {
    const db = vor83([["ziel-a", "2025-01-01"]], true);
    apply(db, 81, 83);
    expect(db.exec("PRAGMA foreign_key_check")).toEqual([]);
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('k-v','Verrechnung','Giro','[]')");
    db.run("UPDATE depot SET verrechnungskonto_id = 'k-v' WHERE id = 'd-1'");
    db.run("DELETE FROM zahlungskonto WHERE id = 'k-v'");
    db.run("DELETE FROM vorsorgeziel WHERE id = 'ziel-a'");
    expect(zeilen(db, "SELECT id, vorsorgeziel_id, verrechnungskonto_id FROM depot ORDER BY id")).toEqual([
      ["d-1", null, null],
      ["d-2", null, null],
    ]);
    db.close();
  });
});

describe("Migration 84 — die Zahlungsregel geht im Vertrag auf", () => {
  /** Ein Bestand vor 84: ein Konto, ein Zielkonto, eine Kategorie; Verträge und Regeln je Fall. */
  function vor84(fremdschluessel = false): Database {
    const db = new SQL.Database();
    if (fremdschluessel) db.run("PRAGMA foreign_keys = ON");
    apply(db, 0, 83);
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('k-giro','Giro','Giro','[]'), ('k-ziel','Tagesgeld','Tagesgeld','[]')");
    db.run("INSERT INTO kategorie (id, name, default_charakter) VALUES ('kat-a','Erste','Aufwand'), ('kat-b','Zweite','Aufwand')");
    return db;
  }
  const vertrag = (db: Database, id: string, anbieter: string, kategorie: string | null = null) =>
    db.run(
      `INSERT INTO vertrag (id, anbieter, vertragsnummer, beginn, mindestlaufzeit_monate, verlaengerung, verlaengerung_monate,
                            kuendigungsfrist_monate, status, kategorie_id, art)
       VALUES (?, ?, 'N-1', '2025-01-01', 12, 'automatisch', 12, 3, 'aktiv', ?, 'abo')`,
      [id, anbieter, kategorie],
    );
  const regel = (db: Database, id: string, o: Record<string, string | number | null> = {}) => {
    const z = {
      bezeichnung: id, betrag: -1000, rhythmus: "monatlich", startdatum: "2025-02-01", charakter: "Aufwand",
      konto_id: "k-giro", gegenkonto_id: null, kategorie_id: null, vertrag_id: null, ...o,
    };
    db.run(
      `INSERT INTO zahlungsregel (id, bezeichnung, betrag, rhythmus, startdatum, charakter, konto_id, gegenkonto_id, kategorie_id, vertrag_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, z.bezeichnung, z.betrag, z.rhythmus, z.startdatum, z.charakter, z.konto_id, z.gegenkonto_id, z.kategorie_id, z.vertrag_id],
    );
  };
  const zeilen = (db: Database, sql: string) => db.exec(sql)[0]?.values ?? [];
  const ZAHLUNG = "id, anbieter, betrag, rhythmus, erste_zahlung, charakter, konto_id, gegenkonto_id, kategorie_id";

  it("trägt die Zahlung in ihren Vertrag und lässt seine Konditionen stehen", () => {
    const db = vor84();
    vertrag(db, "v-1", "Kesselmann", "kat-a");
    regel(db, "r-1", { vertrag_id: "v-1", betrag: -4500, rhythmus: "quartalsweise", startdatum: "2025-03-15", kategorie_id: "kat-a" });
    apply(db, 83, 84);
    expect(zeilen(db, `SELECT ${ZAHLUNG} FROM vertrag`)).toEqual([
      ["v-1", "Kesselmann", -4500, "quartalsweise", "2025-03-15", "Aufwand", "k-giro", null, "kat-a"],
    ]);
    expect(zeilen(db, "SELECT vertragsnummer, beginn, mindestlaufzeit_monate, verlaengerung, kuendigungsfrist_monate, status, art FROM vertrag")).toEqual([
      ["N-1", "2025-01-01", 12, "automatisch", 3, "aktiv", "abo"],
    ]);
    expect(tabellen(db)).not.toContain("zahlungsregel");
    db.close();
  });

  it("lässt die Kategorie des Vertrags gelten und nimmt die der Regel nur, wo er keine hat", () => {
    const db = vor84();
    vertrag(db, "v-mit", "Vibora", "kat-a");
    vertrag(db, "v-ohne", "Ohlert", null);
    regel(db, "r-1", { vertrag_id: "v-mit", kategorie_id: "kat-b" });
    regel(db, "r-2", { vertrag_id: "v-ohne", kategorie_id: "kat-b" });
    apply(db, 83, 84);
    expect(zeilen(db, "SELECT id, kategorie_id FROM vertrag ORDER BY id")).toEqual([["v-mit", "kat-a"], ["v-ohne", "kat-b"]]);
    db.close();
  });

  it("macht aus einer Regel ohne Vertrag einen Dauervertrag mit ihrer Id — auch wenn ihr Verweis ins Leere zeigt", () => {
    const db = vor84();
    regel(db, "r-frei", { bezeichnung: "Tessmar", betrag: -24000, rhythmus: "jaehrlich", startdatum: "2025-05-20", kategorie_id: "kat-b" });
    regel(db, "r-waise", { bezeichnung: "Lüdemann", vertrag_id: "gibt-es-nicht" });
    apply(db, 83, 84);
    expect(zeilen(db, `SELECT ${ZAHLUNG}, beginn, verlaengerung, status, art FROM vertrag ORDER BY id`)).toEqual([
      ["r-frei", "Tessmar", -24000, "jaehrlich", "2025-05-20", "Aufwand", "k-giro", null, "kat-b", "2025-05-20", "keine", "aktiv", "dauervertrag"],
      ["r-waise", "Lüdemann", -1000, "monatlich", "2025-02-01", "Aufwand", "k-giro", null, null, "2025-02-01", "keine", "aktiv", "dauervertrag"],
    ]);
    // Erfunden wird nichts: keine Erkennungsregel für einen Vertrag, den es nie gab.
    expect(zeilen(db, "SELECT COUNT(*) FROM vertrag_erkennung")).toEqual([[0]]);
    expect(tabellen(db)).not.toContain("zahlungsregel");
    db.close();
  });

  it("macht aus einer geplanten Umbuchung ohne Vertrag einen Umbuchungsvertrag", () => {
    const db = vor84();
    regel(db, "r-spar", { charakter: "Umschichtung", gegenkonto_id: "k-ziel" });
    apply(db, 83, 84);
    expect(zeilen(db, "SELECT id, art, charakter, konto_id, gegenkonto_id FROM vertrag")).toEqual([
      ["r-spar", "umbuchung", "Umschichtung", "k-giro", "k-ziel"],
    ]);
    db.close();
  });

  it("gibt jeder weiteren Regel eines Vertrags einen eigenen Vertrag, statt sie zusammenzulegen", () => {
    const db = vor84();
    vertrag(db, "v-1", "Pagenkopf", "kat-a");
    regel(db, "r-spaet", { vertrag_id: "v-1", bezeichnung: "Pagenkopf Zusatz", betrag: -700, startdatum: "2025-06-01" });
    regel(db, "r-frueh", { vertrag_id: "v-1", betrag: -300, startdatum: "2025-02-01" });
    apply(db, 83, 84);
    expect(zeilen(db, `SELECT ${ZAHLUNG} FROM vertrag ORDER BY id`)).toEqual([
      // Die spätere wird ein eigener Vertrag — mit ihrem Namen, den Konditionen und der Kategorie des ersten.
      ["r-spaet", "Pagenkopf Zusatz", -700, "monatlich", "2025-06-01", "Aufwand", "k-giro", null, "kat-a"],
      // Die früheste bleibt beim Vertrag, wie `vertragAktualisieren` sie nahm.
      ["v-1", "Pagenkopf", -300, "monatlich", "2025-02-01", "Aufwand", "k-giro", null, "kat-a"],
    ]);
    expect(zeilen(db, "SELECT vertragsnummer, kuendigungsfrist_monate, art FROM vertrag WHERE id = 'r-spaet'")).toEqual([["N-1", 3, "abo"]]);
    expect(tabellen(db)).not.toContain("zahlungsregel");
    db.close();
  });

  it("lässt einen Vertrag ohne Regel ohne Zahlung stehen", () => {
    const db = vor84();
    vertrag(db, "v-leer", "Quistorp");
    apply(db, 83, 84);
    expect(zeilen(db, "SELECT id, betrag, rhythmus, erste_zahlung, charakter FROM vertrag")).toEqual([["v-leer", null, null, null, null]]);
    db.close();
  });

  it("übernimmt ein Konto oder eine Kategorie nicht, die es nicht mehr gibt", () => {
    const db = vor84();
    vertrag(db, "v-1", "Rehbein");
    regel(db, "r-1", { vertrag_id: "v-1", konto_id: "weg", kategorie_id: "weg" });
    regel(db, "r-frei", { konto_id: "weg", gegenkonto_id: "weg", charakter: "Umschichtung" });
    apply(db, 83, 84);
    expect(zeilen(db, "SELECT id, konto_id, gegenkonto_id, kategorie_id, art FROM vertrag ORDER BY id")).toEqual([
      ["r-frei", null, null, null, "dauervertrag"],
      ["v-1", null, null, null, "abo"],
    ]);
    db.close();
  });

  it("lässt die Tabelle stehen, solange eine Regel nicht überführt ist", () => {
    // Der einzige Weg dorthin: die Id der Regel gibt es schon als Vertrag (mit anderer
    // Zahlung). Nichts wird überschrieben, die Regel bleibt liegen, und mit ihr die Tabelle.
    const db = vor84();
    vertrag(db, "gleich", "Sievers");
    regel(db, "r-eigen", { vertrag_id: "gleich", betrag: -100 });
    regel(db, "gleich", { betrag: -999 });
    apply(db, 83, 84);
    expect(zeilen(db, "SELECT id, betrag FROM vertrag")).toEqual([["gleich", -100]]);
    expect(zeilen(db, "SELECT id, betrag FROM zahlungsregel")).toEqual([["gleich", -999]]);
    db.close();
  });

  it("läuft ein zweites Mal folgenlos durch", () => {
    const db = vor84();
    vertrag(db, "v-1", "Tornquist", "kat-a");
    regel(db, "r-1", { vertrag_id: "v-1" });
    regel(db, "r-frei");
    apply(db, 83, 84);
    const vorher = zeilen(db, "SELECT * FROM vertrag ORDER BY id");
    apply(db, 83, 84);
    expect(zeilen(db, "SELECT * FROM vertrag ORDER BY id")).toEqual(vorher);
    db.close();
  });

  it("hinterlässt mit eingeschalteten Fremdschlüsseln keinen Widerspruch; ein gelöschtes Konto löst nur den Verweis", () => {
    const db = vor84(true);
    vertrag(db, "v-1", "Uhlenbrock", "kat-a");
    regel(db, "r-1", { vertrag_id: "v-1", charakter: "Umschichtung", gegenkonto_id: "k-ziel" });
    db.run("PRAGMA foreign_keys = OFF"); // wie die Schemasitzung
    apply(db, 83, 84);
    db.run("PRAGMA foreign_keys = ON");
    expect(db.exec("PRAGMA foreign_key_check")).toEqual([]);
    db.run("DELETE FROM zahlungskonto WHERE id = 'k-ziel'");
    expect(zeilen(db, "SELECT id, konto_id, gegenkonto_id, betrag FROM vertrag")).toEqual([["v-1", "k-giro", null, -1000]]);
    db.close();
  });
});

describe("Vertragsende statt Vertragsstatus (v85/v86)", () => {
  /** Zwei Verträge auf dem Stand VOR dem Ende. */
  function bestand(db: Database) {
    apply(db, 0, 84);
    db.run(
      `INSERT INTO vertrag (id, anbieter, beginn, verlaengerung, status)
       VALUES ('v-laeuft', 'Kesselmann', '2024-01-01', 'automatisch', 'aktiv'),
              ('v-anders', 'Ohlert', '2024-01-01', 'automatisch', 'gekuendigt')`,
    );
  }

  const zeile = (db: Database, sql: string) => db.exec(sql)[0]?.values[0];

  it("ein laufender Vertrag bleibt ohne Ende, die Spalte status ist danach weg", () => {
    const db = new SQL.Database();
    bestand(db);
    apply(db, 84, 86);
    expect(zeile(db, "SELECT ende FROM vertrag WHERE id = 'v-laeuft'")).toEqual([null]);
    expect(spalten(db, "vertrag")).not.toContain("status");
    expect(spalten(db, "vertrag")).toContain("ende");
    db.close();
  });

  it("ein Status, den es nicht geben dürfte, geht nicht verloren, sondern wird ein Ende", () => {
    // Kein Code hat je etwas anderes als 'aktiv' geschrieben. Steht trotzdem etwas
    // anderes da, wird es in die einzige Form übersetzt, die es jetzt gibt — und der
    // Vertrag plant ab dann nicht mehr.
    const db = new SQL.Database();
    bestand(db);
    apply(db, 84, 86);
    const [ende] = zeile(db, "SELECT ende FROM vertrag WHERE id = 'v-anders'")!;
    expect(ende).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    db.close();
  });

  it("v85 lässt sich in dem Zustand wiederholen, den sie selbst hinterlässt", () => {
    const db = new SQL.Database();
    bestand(db);
    apply(db, 84, 85);
    db.run("UPDATE vertrag SET ende = '2030-01-31' WHERE id = 'v-anders'");
    apply(db, 84, 85);
    // Ein von Hand nachgetragenes Ende überschreibt der zweite Lauf nicht.
    expect(zeile(db, "SELECT ende FROM vertrag WHERE id = 'v-anders'")).toEqual(["2030-01-31"]);
    apply(db, 85, 86);
    expect(spalten(db, "vertrag")).not.toContain("status");
    db.close();
  });
});

describe("Migration 90 — das Budget mit Übertrag ist wieder ein Budget", () => {
  /**
   * Ein Bestand nach v89 mit Rücklagen, die weiterlaufen, in jeder Lage: eine, die wie
   * ihre Kategorie heisst (so hinterliess sie v81), eine mit eigenem Namen, Fundfenster
   * und verschwundenem Konto, eine mit Ziel, eine zweite an derselben Kategorie, eine
   * neben einem monatlichen Budget — dazu eine, die abgeschlossen wird, und zwei
   * ausdrückliche Zuordnungen.
   */
  function vor90(fremdschluessel = false): Database {
    const db = new SQL.Database();
    apply(db, 0, 89);
    db.run(
      `INSERT INTO kategorie (id, name, default_charakter) VALUES
         ('kat-a','Tellwick','Aufwand'), ('kat-b','Ombrast','Aufwand'), ('kat-c','Quelvin','Aufwand'),
         ('kat-d','Fennel','Aufwand'), ('kat-e','Ruhnau','Aufwand')`,
    );
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('k-tg','Tagesgeld','Tagesgeld','[]'), ('k-giro','Girokonto','Giro','[]')");
    db.run("INSERT INTO budget (id, kategorie_id, konto_id, art, start) VALUES ('b-monat','kat-d','k-giro','monatlich','2025-01-01')");
    db.run("INSERT INTO budget_betrag (budget_id, ab_monat, betrag) VALUES ('b-monat','2025-01',30000)");
    db.run(
      `INSERT INTO ruecklage (id, bezeichnung, ziel, frist_monate, beginn, kategorie_id, konto_id, art, findet_ab) VALUES
         ('r-eins','Tellwick',NULL,NULL,'2025-03-17','kat-a','k-tg','fortlaufend',NULL),
         ('r-name','Hofseite',NULL,NULL,'2025-06-01','kat-b',${fremdschluessel ? "NULL" : "'k-geloescht'"},'fortlaufend','2025-06-01'),
         ('r-ziel','Sandvoss',60000,12,'2025-02-01','kat-c','k-tg','fortlaufend',NULL),
         ('r-zweite','Brakholm',NULL,NULL,'2025-08-01','kat-a','k-tg','fortlaufend','2025-08-01'),
         ('r-neben','Kronsfeld',NULL,NULL,'2025-04-01','kat-d','k-tg','fortlaufend',NULL),
         ('r-normal','Ostendal',90000,18,'2025-05-01','kat-e','k-tg','abschliessend','2025-05-01')`,
    );
    db.run(
      `INSERT INTO ruecklage_rate (ruecklage_id, ab_monat, betrag) VALUES
         ('r-eins','2025-03',8000), ('r-eins','2025-09',9500), ('r-name','2025-06',4000),
         ('r-zweite','2025-08',2000), ('r-neben','2025-04',1500)`,
    );
    db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle) VALUES ('bu-1','2025-09-03',-5000,'k-giro','Aufwand','manuell'), ('bu-2','2025-09-04',-7000,'k-giro','Aufwand','manuell')");
    db.run("INSERT INTO ruecklage_zuordnung (istbuchung_id, kategorie_id, ruecklage_id) VALUES ('bu-1','kat-a','r-eins'), ('bu-2','kat-a','r-zweite')");
    // Wie die App: erst nach dem Einspielen an, damit ein CASCADE beim Abräumen auffiele.
    if (fremdschluessel) db.run("PRAGMA foreign_keys = ON");
    return db;
  }
  const zeilen = (db: Database, sql: string) => db.exec(sql)[0]?.values ?? [];
  const budgets = (db: Database) => zeilen(db, "SELECT id, kategorie_id, konto_id, art, start, bezeichnung, traegt_ab FROM budget ORDER BY id");

  it("überführt die Rücklage, die weiterläuft, mit derselben Id als Budget mit Übertrag", () => {
    const db = vor90();
    apply(db, 89, 90);
    expect(budgets(db)).toEqual([
      ["b-monat", "kat-d", "k-giro", "monatlich", "2025-01-01", null, null],
      // Hiess wie ihre Kategorie: kein eigener Name. Ohne Fundanfang: trägt ohne Anfang.
      // Der Start ist der Beginn auf den Tag.
      ["r-eins", "kat-a", "k-tg", "uebertrag", "2025-03-17", null, null],
      // Der eigene Name und das Fundfenster kommen mit; das verschwundene Konto nicht.
      ["r-name", "kat-b", null, "uebertrag", "2025-06-01", "Hofseite", "2025-06-01"],
    ]);
    expect(zeilen(db, "SELECT budget_id, ab_monat, betrag FROM budget_betrag WHERE budget_id LIKE 'r-%' ORDER BY budget_id, ab_monat")).toEqual([
      ["r-eins", "2025-03", 8000],
      ["r-eins", "2025-09", 9500],
      ["r-name", "2025-06", 4000],
    ]);
    // Abgeräumt: die Rücklage und ihre Raten.
    expect(zeilen(db, "SELECT COUNT(*) FROM ruecklage WHERE id IN ('r-eins','r-name')")).toEqual([[0]]);
    expect(zeilen(db, "SELECT COUNT(*) FROM ruecklage_rate WHERE ruecklage_id IN ('r-eins','r-name')")).toEqual([[0]]);
    db.close();
  });

  it("lässt als Rücklage stehen, was kein Budget sein kann — und macht daraus eine, die abgeschlossen wird", () => {
    const db = vor90();
    apply(db, 89, 90);
    expect(zeilen(db, "SELECT id, art, findet_ab, ziel FROM ruecklage ORDER BY id")).toEqual([
      // Neben einem monatlichen Budget: je Kategorie ein Budget. „Ohne Anfang" bleibt es
      // über einen Tag vor jeder Buchung.
      ["r-neben", "abschliessend", "1900-01-01", null],
      // War schon eine, die abgeschlossen wird: unberührt.
      ["r-normal", "abschliessend", "2025-05-01", 90000],
      // Mit Ziel: ein Budget hat keins.
      ["r-ziel", "abschliessend", "1900-01-01", 60000],
      // Die zweite an derselben Kategorie — die frühere ist das Budget geworden. Ihr
      // Fundfenster bleibt, wie es war.
      ["r-zweite", "abschliessend", "2025-08-01", null],
    ]);
    // Ihre Raten bleiben, wo sie sind.
    expect(zeilen(db, "SELECT ruecklage_id, betrag FROM ruecklage_rate ORDER BY ruecklage_id")).toEqual([["r-neben", 1500], ["r-zweite", 2000]]);
    expect(zeilen(db, "SELECT COUNT(*) FROM ruecklage WHERE art = 'fortlaufend'")).toEqual([[0]]);
    db.close();
  });

  it("macht aus der Zuordnung zu einer überführten „keine Rücklage“ und lässt die anderen stehen", () => {
    for (const fremdschluessel of [false, true]) {
      const db = vor90(fremdschluessel);
      // Wie die Schemasitzung der App: die Prüfung ist während der Migration aus.
      db.run("PRAGMA foreign_keys = OFF");
      apply(db, 89, 90);
      if (fremdschluessel) db.run("PRAGMA foreign_keys = ON");
      expect(zeilen(db, "SELECT istbuchung_id, kategorie_id, ruecklage_id FROM ruecklage_zuordnung ORDER BY istbuchung_id")).toEqual([
        ["bu-1", "kat-a", null],
        ["bu-2", "kat-a", "r-zweite"],
      ]);
      // Kein Verweis zeigt danach ins Leere.
      expect(zeilen(db, "PRAGMA foreign_key_check")).toEqual([]);
      db.close();
    }
  });

  it("ist wiederholbar: ein zweiter Lauf ändert nichts", () => {
    const db = vor90();
    apply(db, 89, 90);
    const stand = () => [budgets(db), zeilen(db, "SELECT * FROM budget_betrag ORDER BY 1, 2"), zeilen(db, "SELECT id, art, findet_ab FROM ruecklage ORDER BY id"), zeilen(db, "SELECT * FROM ruecklage_rate ORDER BY 1, 2"), zeilen(db, "SELECT * FROM ruecklage_zuordnung ORDER BY 1")];
    const vorher = stand();
    apply(db, 89, 90);
    expect(stand()).toEqual(vorher);
    db.close();
  });

  it("rührt einen Bestand ohne solche Rücklagen nicht an", () => {
    const db = new SQL.Database();
    apply(db, 0, 89);
    db.run("INSERT INTO kategorie (id, name, default_charakter) VALUES ('kat-e','Ruhnau','Aufwand')");
    db.run("INSERT INTO ruecklage (id, bezeichnung, ziel, frist_monate, beginn, kategorie_id, art, findet_ab) VALUES ('r-normal','Ostendal',90000,18,'2025-05-01','kat-e','abschliessend',NULL)");
    apply(db, 89, 90);
    expect(zeilen(db, "SELECT id, art, findet_ab FROM ruecklage")).toEqual([["r-normal", "abschliessend", null]]);
    expect(zeilen(db, "SELECT COUNT(*) FROM budget")).toEqual([[0]]);
    db.close();
  });
});

describe("Migration 98 — die Art eines Budgets darf wechseln", () => {
  const zeilen = (db: Database, sql: string) => db.exec(sql)[0]?.values ?? [];
  function vor98(): Database {
    const db = new SQL.Database();
    apply(db, 0, 97);
    db.run("INSERT INTO kategorie (id, name, default_charakter) VALUES ('kat-a','Tellwick','Aufwand'), ('kat-b','Ombrast','Aufwand')");
    db.run("INSERT INTO budget (id, kategorie_id, art, start, bezeichnung, traegt_ab) VALUES ('b-monat','kat-a','monatlich','2026-01-01',NULL,NULL), ('b-sammelt','kat-b','uebertrag','2026-02-17','Hofseite','2026-02-17')");
    db.run("INSERT INTO budget_betrag (budget_id, ab_monat, betrag) VALUES ('b-monat','2026-01',30000), ('b-sammelt','2026-02',5000), ('b-sammelt','2026-04',6000)");
    return db;
  }

  it("lässt jedes Budget, wie es ist: nichts mitgebracht, nie gewechselt", () => {
    const db = vor98();
    const stand = () => [zeilen(db, "SELECT id, kategorie_id, konto_id, art, start, bezeichnung, traegt_ab FROM budget ORDER BY id"), zeilen(db, "SELECT * FROM budget_betrag ORDER BY 1, 2")];
    const vorher = stand();
    apply(db, 97, 98);
    expect(stand()).toEqual(vorher);
    expect(zeilen(db, "SELECT DISTINCT anfangsbestand FROM budget")).toEqual([[null]]);
    expect(zeilen(db, "SELECT COUNT(*) FROM budget_artwechsel")).toEqual([[0]]);
    db.close();
  });

  it("nimmt nur die beiden Arten an, eine je Monat, und geht mit dem Budget", () => {
    const db = vor98();
    apply(db, 97, 98);
    db.run("PRAGMA foreign_keys = ON");
    db.run("INSERT INTO budget_artwechsel VALUES ('b-monat','2026-06','uebertrag')");
    expect(() => db.run("INSERT INTO budget_artwechsel VALUES ('b-monat','2026-06','monatlich')")).toThrow();
    expect(() => db.run("INSERT INTO budget_artwechsel VALUES ('b-monat','2026-07','aufbauend')")).toThrow();
    expect(() => db.run("INSERT INTO budget_artwechsel VALUES ('b-fehlt','2026-07','monatlich')")).toThrow();
    db.run("DELETE FROM budget WHERE id = 'b-monat'");
    expect(zeilen(db, "SELECT COUNT(*) FROM budget_artwechsel")).toEqual([[0]]);
    db.close();
  });
});
