// Die Node-Umsetzung der Datenbank-Naht (`src/adapters/persistence/naht.ts`):
// better-sqlite3-multiple-ciphers, eine Verbindung, SQLCipher 4.
//
// **Dasselbe Verhalten wie `db_select`/`db_execute` in Rust** (`src-tauri/src/datenbank.rs`),
// weil die Repositories es voraussetzen:
//
//  • Platzhalter `$1`, `$2` … (sqlx), auch mehrfach — SQLite kennt `$name` als BENANNTEN
//    Platzhalter, und better-sqlite3 bindet `?NNN` nicht nach Nummer.
//  • Bool wird 0/1, `undefined` NULL, ein Objekt oder eine Liste sein JSON.
//  • Ganzzahlen bleiben Ganzzahlen. better-sqlite3 bindet eine JS-Zahl nur dann als INTEGER,
//    wenn sie in 32 Bit passt, sonst als REAL; ein Cent-Betrag über 21 Millionen Euro
//    ginge sonst als Fliesskomma hinein. Grössere ganze Zahlen gehen deshalb als BigInt.
//  • Ein BLOB kommt als Liste von Zahlen zurück (`nach_typ` in Rust), nicht als Buffer.
//
// **Warteschlange.** Jeder Zugriff läuft nacheinander (`warteschlange.ts`): eine Verbindung,
// und eine Transaktion über mehrere `await`s darf sich mit keiner anderen Anfrage
// verschränken. `transaktion` ist ohnehin ein einziger synchroner Block; die
// `schemasitzung` ist der Fall, in dem es zählt — sie hält die Warteschlange für die Dauer
// ihrer ganzen Arbeit.
//
// **Lesespeicher.** `select` liest dieselbe Abfrage nur einmal, bis geschrieben wird
// (`lesespeicher.ts`, dort auch warum). Migrationen in der `schemasitzung` lesen ohne ihn.

import Database from "better-sqlite3-multiple-ciphers";
import type { SicherungPort } from "../src/application/sicherung";
import type { Anweisung, Datenbanknaht, MigrationsDb, Wirkung } from "../src/adapters/persistence/naht";
import { istSpeicherbar, Lesespeicher, speicherschluessel } from "./lesespeicher";
import { lesezeitZaehlen } from "./lesezeit";
import { pragmaWert } from "./schluessel";
import { sicherungPort } from "./sicherung";
import { Warteschlange } from "./warteschlange";

/**
 * `$n` → `?`, die Werte in der Reihenfolge des Auftretens neu angeordnet (`werte[n-1]`
 * wandert für jedes Vorkommen an seine Stelle). Ein `?` ohne Zahl bleibt. Zeichenketten,
 * Bezeichner in Anführungszeichen und Kommentare bleiben unangetastet — ein `$1` darin ist
 * Text.
 *
 * Ohne Werte wird nichts übersetzt: ein Statement ohne Parameter (jede Migration) soll
 * nicht an einem `$` scheitern, das zufällig darin steht.
 */
export function platzhalterUebersetzen(sql: string, werte: readonly unknown[]): { sql: string; werte: unknown[] } {
  if (werte.length === 0) return { sql, werte: [] };
  const neu: unknown[] = [];
  let hatNummern = false;
  const text = sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\/\*[\s\S]*?\*\/|\$(\d+)/g, (treffer, n?: string) => {
    if (n === undefined) return treffer;
    const stelle = Number(n) - 1;
    if (stelle < 0 || stelle >= werte.length) {
      throw new Error(`Platzhalter $${n} hat keinen Wert (${werte.length} übergeben).`);
    }
    hatNummern = true;
    neu.push(werte[stelle]);
    return "?";
  });
  return hatNummern ? { sql: text, werte: neu } : { sql, werte: [...werte] };
}

const INT32_MIN = -(2 ** 31);
const INT32_MAX = 2 ** 31 - 1;

/** Werte so binden, wie `binden()` in Rust es tut. */
export function binden(werte: readonly unknown[]): unknown[] {
  return werte.map((w) => {
    if (w === undefined || w === null) return null;
    if (typeof w === "boolean") return w ? 1 : 0;
    if (typeof w === "number" && Number.isSafeInteger(w) && (w < INT32_MIN || w > INT32_MAX)) return BigInt(w);
    if (typeof w === "object") return JSON.stringify(w);
    return w;
  });
}

/** Eine Zeile, wie Rust sie liefert: ein BLOB als Zahlenliste. */
function zeileNormieren(zeile: Record<string, unknown>): Record<string, unknown> {
  for (const [schluessel, wert] of Object.entries(zeile)) {
    if (wert instanceof Uint8Array) zeile[schluessel] = Array.from(wert);
  }
  return zeile;
}

/** Die Naht, die ihre Verbindung auch wieder abgibt. */
export interface KnotenDatenbank extends Datenbanknaht {
  /**
   * Synchrone Arbeit auf der rohen Verbindung, allein in der Warteschlange. Für alles, was
   * als EIN Block laufen soll und keine eigene Zeitachse braucht (der Spielstand).
   */
  exklusiv<T>(arbeit: (roh: Database.Database) => T): Promise<T>;
  /** Wartet auf alles Eingereihte und schliesst die Verbindung. */
  schliessen(): Promise<void>;
}

/** Führt eine Abfrage aus und sagt dazu, ob SQLite sie „nur lesend“ nennt (`readonly`). */
function abfragen(roh: Database.Database, sql: string, werte: readonly unknown[]): { zeilen: Record<string, unknown>[]; nurLesend: boolean } {
  const u = platzhalterUebersetzen(sql, werte);
  const stmt = roh.prepare(u.sql);
  if (!stmt.reader) {
    // Ein Schreib-Statement über `select` (kommt vor, etwa ein `PRAGMA` ohne Ergebnis): ausführen, keine Zeilen.
    stmt.run(...binden(u.werte));
    return { zeilen: [], nurLesend: false };
  }
  return { zeilen: (stmt.all(...binden(u.werte)) as Record<string, unknown>[]).map(zeileNormieren), nurLesend: stmt.readonly };
}

function lesen<T>(roh: Database.Database, sql: string, werte: readonly unknown[]): T {
  return abfragen(roh, sql, werte).zeilen as T;
}

function schreiben(roh: Database.Database, sql: string, werte: readonly unknown[]): Wirkung {
  const u = platzhalterUebersetzen(sql, werte);
  const stmt = roh.prepare(u.sql);
  if (stmt.reader) {
    // Ein PRAGMA wie `foreign_keys=OFF` liefert Zeilen und wird trotzdem „ausgeführt".
    stmt.all(...binden(u.werte));
    return { rowsAffected: 0, lastInsertId: 0 };
  }
  const r = stmt.run(...binden(u.werte));
  return { rowsAffected: r.changes, lastInsertId: Number(r.lastInsertRowid) };
}

/**
 * Öffnet die verschlüsselte Datei und setzt die Naht darauf.
 *
 * Die Reihenfolge ist nicht verhandelbar, wie in Rust: erst Chiffre, dann Schlüssel, vor
 * jedem anderen Zugriff auf die Datei. `legacy=4` wählt die SQLCipher-4-Voreinstellungen
 * (256000 Runden, HMAC-SHA512, 4096er Seiten) — dieselben, die das SQLCipher der App
 * benutzt; ohne sie öffnete sich nur, was SQLite3 Multiple Ciphers selbst geschrieben hat.
 * Dass beide Seiten dieselbe Datei lesen, prüfen die Vorlagen (`vorlagen/`).
 */
export function datenbankOeffnen(datei: string, schluessel: Uint8Array, anlegen: boolean): KnotenDatenbank & { readonly sicherung: SicherungPort } {
  const roh = new Database(datei, { fileMustExist: !anlegen });
  try {
    roh.pragma("cipher='sqlcipher'");
    roh.pragma("legacy=4");
    roh.pragma(`key=${pragmaWert(schluessel)}`);
    // Die Probe, die ohne gültigen Schlüssel scheitern MUSS: eine Verbindung lässt sich auch
    // mit falschem Schlüssel aufbauen, und erst die erste echte Abfrage fällt um (`oeffnen_intern`).
    roh.prepare("SELECT count(*) FROM sqlite_master").get();
  } catch {
    roh.close();
    // Ohne die Meldung von SQLite: „file is not a database" sieht nach kaputtem Bestand
    // aus statt nach falschem Schlüssel — die beunruhigendste denkbare Fehlmeldung.
    throw new Error("Die Datenbank lässt sich mit diesem Schlüssel nicht öffnen.");
  }
  // Wie sqlx es der App einstellt: WAL, NORMAL, Fremdschlüssel an, fünf Sekunden Geduld.
  roh.pragma("journal_mode=WAL");
  roh.pragma("synchronous=NORMAL");
  roh.pragma("busy_timeout=5000");
  roh.pragma("foreign_keys=ON");
  return naht(roh, datei) as KnotenDatenbank & { readonly sicherung: SicherungPort };
}

/**
 * Die Naht auf einer offenen, entsperrten Verbindung. Getrennt von `datenbankOeffnen`, damit Tests ohne Datei auskommen.
 *
 * Mit `datei` trägt die Naht die Sicherung (`sicherung.ts`): sie weiss, wohin neben die Datei
 * sie schreiben darf. Ohne Datei (im Speicher) gibt es keinen Ort, und die Naht trägt keine.
 */
export function naht(roh: Database.Database, datei?: string): KnotenDatenbank {
  const schlange = new Warteschlange();
  const speicher = new Lesespeicher();
  // Der Stand der Datei, wie ihn diese Verbindung zuletzt gesehen hat. `PRAGMA data_version`
  // ändert sich, sobald eine ANDERE Verbindung etwas festschreibt (die Kommandozeile
  // `geraete` öffnet eine eigene); was diese Verbindung selbst schreibt, ändert ihn nicht —
  // dafür leeren `execute`, `transaktion`, `schemasitzung` und `exklusiv` den Speicher selbst.
  let gesehenerStand: unknown;

  /** `select` mit Lesespeicher (`lesespeicher.ts`). Läuft in der Warteschlange, ein synchroner Block. */
  function gespeichertLesen<T>(sql: string, werte: readonly unknown[]): T {
    const beginn = performance.now();
    try {
      const stand = roh.pragma("data_version", { simple: true });
      if (stand !== gesehenerStand) {
        speicher.leeren();
        gesehenerStand = stand;
      }
      const schluessel = speicherschluessel(sql, werte);
      const gespeichert = speicher.holen(schluessel);
      if (gespeichert !== undefined) return gespeichert as T;
      const { zeilen, nurLesend } = abfragen(roh, sql, werte);
      if (nurLesend && istSpeicherbar(sql)) return speicher.ablegen(schluessel, zeilen) as T;
      // Was über `select` kommt und nicht nur liest (ein `INSERT … RETURNING`), hat vielleicht geschrieben.
      if (!nurLesend) speicher.leeren();
      return zeilen as T;
    } finally {
      lesezeitZaehlen(performance.now() - beginn);
    }
  }

  /** Ein Schreibvorgang dieser Verbindung: danach gilt nichts Gespeicherte mehr, auch wenn er scheitert. */
  function schreibend<T>(arbeit: () => T): T {
    try {
      return arbeit();
    } finally {
      speicher.leeren();
    }
  }

  const sitzungszugang: MigrationsDb = {
    execute: async (sql, werte = []) => schreiben(roh, sql, werte),
    select: async <T,>(sql: string) => lesen<T>(roh, sql, []),
  };

  const knoten: KnotenDatenbank = {
    select: <T,>(sql: string, werte: unknown[] = []) => schlange.einreihen(() => gespeichertLesen<T>(sql, werte)),
    execute: (sql, werte = []) => schlange.einreihen(() => schreibend(() => schreiben(roh, sql, werte))),

    transaktion: (anweisungen: readonly Anweisung[]) =>
      schlange.einreihen(() => schreibend(() => {
        roh.exec("BEGIN");
        try {
          for (const a of anweisungen) schreiben(roh, a.sql, a.werte ?? []);
          roh.exec("COMMIT");
        } catch (fehler) {
          // Der Rollback-Fehler darf den eigentlichen nicht verdecken.
          try {
            roh.exec("ROLLBACK");
          } catch {
            /* der ursprüngliche Fehler zählt */
          }
          throw fehler;
        }
      })),

    // Alles, was `arbeit` über `db` schickt, läuft hier und nur hier, solange es dauert:
    // die Warteschlange hält die Sitzung fest, bis `arbeit` fertig ist.
    schemasitzung: <T,>(arbeit: (db: MigrationsDb) => Promise<T>) =>
      schlange.einreihen(async () => {
        // Das Pragma wirkt nur AUSSERHALB einer Transaktion — hier gibt es keine, denn die
        // Warteschlange lässt nichts dazwischen.
        roh.pragma("foreign_keys=OFF");
        try {
          return await arbeit(sitzungszugang);
        } finally {
          // Eine Sitzung, die mit offener Transaktion endet, würde das Pragma still
          // übergehen und die Prüfung abgeschaltet lassen.
          if (roh.inTransaction) roh.exec("ROLLBACK");
          roh.pragma("foreign_keys=ON");
          speicher.leeren();
        }
      }),

    // Wer die rohe Verbindung hat, kann alles tun — danach gilt nichts Gespeicherte mehr.
    exklusiv: <T,>(arbeit: (roh: Database.Database) => T) => schlange.einreihen(() => schreibend(() => arbeit(roh))),

    async schliessen() {
      await schlange.leerlaufen();
      roh.close();
    },
  };
  return datei === undefined ? knoten : Object.assign(knoten, { sicherung: sicherungPort(datei, knoten.exklusiv) });
}
