// Die Naht zur Datenbank — die EINE Stelle, an der entschieden wird, WOHER die Zugriffe
// kommen.
//
// Die Repositories reden nicht mit Tauri, sondern mit dieser Form: lesen, schreiben, eine
// Liste atomar schreiben, und eine Sitzung für Schemaarbeiten. Was dahinter steht, setzt
// die Shell beim Start:
//
//  • **Desktop-App:** nichts. Ohne gesetzte Umsetzung gilt `tauriNaht` (Kommandos an den
//    Rust-Pool, `src-tauri/src/datenbank.rs`) — die Vorgabe der App, und an ihr ändert sich
//    nichts.
//  • **Server ohne Fenster:** `server/` setzt beim Start seine Node-Umsetzung
//    (`server/datenbank.ts`, SQLCipher über better-sqlite3-multiple-ciphers).
//
// **Warum eine Naht und kein Austausch beim Bündeln.** Der erste Versuch biegt beim Bauen
// jeden Import von `./db` auf eine Ersatzdatei um. Das funktioniert, aber es ist ein
// Eingriff in den Build, den niemand liest: die Repositories sähen im Quelltext nach
// Tauri aus und liefen im Server gegen etwas anderes. Hier steht die Form im Quelltext,
// und jede Umsetzung muss sie erfüllen — der Compiler prüft das, nicht ein Bündelskript.
//
// **Die Form ist so breit, wie die Repositories und `migrate` sie brauchen, nicht breiter.**
// Kein `begin()` und kein `commit()` nach aussen: eine Transaktion über mehrere `await`s
// auf einer geteilten Verbindung ist genau die Falle, die der Pool in Rust nie hatte (jede
// Transaktion hält dort ihre eigene Verbindung). `transaktion` nimmt deshalb eine fertige
// Liste, und `schemasitzung` hält die Verbindung für die Dauer ihrer Arbeit allein.

import type { SicherungPort } from "../../application/sicherung";
import { tauriNaht } from "./tauriNaht";

/** Was ein Schreibzugriff meldet. */
export interface Wirkung {
  rowsAffected: number;
  lastInsertId: number;
}

/** Ein Statement mit seinen Parametern. */
export interface Anweisung {
  readonly sql: string;
  readonly werte?: readonly unknown[];
}

/**
 * Was die Anwendung von der Datenbank sieht.
 *
 * Platzhalter sind `$1`, `$2` … (wie sqlx sie liest, ein Platzhalter darf mehrfach
 * vorkommen). Ganzzahlen bleiben Ganzzahlen: Geld sind Cent, und ein Betrag, der als
 * Fliesskomma durch die Naht geht, ist irgendwann 1234.99999.
 */
export interface Datenbankzugang {
  select<T>(sql: string, werte?: unknown[]): Promise<T>;
  execute(sql: string, werte?: unknown[]): Promise<Wirkung>;
}

/**
 * Das Minimum, das `migrate` von einer Datenbank braucht. Hält die Migrationslogik
 * unabhängig von der Umsetzung und damit testbar (sql.js im Test, echte DB in der App).
 */
export interface MigrationsDb {
  execute(sql: string, werte?: unknown[]): Promise<unknown>;
  select<T>(sql: string): Promise<T>;
}

/** Die Umsetzung der Naht. */
export interface Datenbanknaht extends Datenbankzugang {
  /**
   * Führt die Liste in EINER Transaktion aus; bei einem Fehler wird nichts davon wirksam.
   * Der Aufrufer (`inTransaktion`) kümmert sich um die leere Liste.
   */
  transaktion(anweisungen: readonly Anweisung[]): Promise<void>;

  /**
   * Eine Sitzung auf EINER festgehaltenen Verbindung, mit abgeschalteten Fremdschlüsseln.
   *
   * Alles, was `arbeit` über das übergebene `db` schickt, läuft auf derselben Verbindung
   * und ohne dass sich fremde Zugriffe dazwischenschieben — das ist die Voraussetzung dafür,
   * dass `BEGIN`, die Statements, die Blicke auf den Zwischenstand und `COMMIT` zusammengehören.
   * Beendet wird in jedem Fall; die Fremdschlüssel gelten danach wieder.
   */
  schemasitzung<T>(arbeit: (db: MigrationsDb) => Promise<T>): Promise<T>;

  /**
   * Die Sicherung des Tages. Fehlt sie, gibt es sie an dieser Stelle nicht, und eine Naht,
   * die so tut, als ob, wäre schlimmer als keine. Die App hat sie über Tauri, der Server
   * über Dateien neben der Datenbank (`server/sicherung.ts`); eine Umsetzung ohne Ort
   * (im Speicher) hat keine.
   */
  readonly sicherung?: SicherungPort;

  /**
   * Welcher Tag es für die Sicherung ist (`JJJJ-MM-TT`). Ohne Angabe gilt die Ortszeit der
   * Maschine (`persistence/sicherung.ts`) — richtig für die App, die auf dem Rechner ihres
   * Nutzers läuft. Der Server rechnet in der Zeitzone des Haushalts und sagt es hier, damit
   * die Sicherung vor den Migrationen und die im Betrieb denselben Tag meinen.
   */
  readonly stichtag?: () => string;
}

let gesetzt: Datenbanknaht | null = null;

/**
 * Die Shell setzt hier beim Start ihre Umsetzung. `null` nimmt sie zurück (Tests).
 *
 * Eine Umsetzung, die man nach dem ersten Zugriff noch tauschen kann, wäre ein
 * Zustand, den niemand überblickt: `getDb` merkt sich seine Zusage. Gesetzt wird deshalb
 * VOR dem ersten `getDb`, und wer es danach tut, bekommt einen Fehler statt eines
 * stillen Wechsels mitten im Betrieb.
 */
export function nahtSetzen(naht: Datenbanknaht | null): void {
  if (naht !== null && gesetzt !== null && gesetzt !== naht) {
    throw new Error("Die Datenbank-Naht ist schon gesetzt.");
  }
  gesetzt = naht;
}

/** Die gesetzte Umsetzung — oder `null`, wenn die Shell keine gesetzt hat. */
export function gesetzteNaht(): Datenbanknaht | null {
  return gesetzt;
}

/** Die Umsetzung, die gilt: die gesetzte, sonst die Vorgabe der App (Tauri). */
export function aktuelleNaht(): Datenbanknaht {
  return gesetzt ?? tauriNaht;
}
