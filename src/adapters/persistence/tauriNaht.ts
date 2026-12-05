// Die Tauri-Umsetzung der Naht: eigene Kommandos an den Rust-Pool
// (`src-tauri/src/datenbank.rs`, `src-tauri/src/transaktion.rs`). Sie gilt, solange die
// Shell keine andere gesetzt hat — also in der Desktop-App immer.
//
// **Warum eigene Kommandos und nicht `tauri-plugin-sql`** (abgelöst 2026-08-26): eine
// verschlüsselte Datenbank verlangt `PRAGMA key`, und das gilt pro Verbindung. Der eigene
// Pool setzt den Schlüssel in den Verbindungsoptionen, damit bekommt ihn jede Verbindung,
// die je entsteht. Nach oben ist die Naht dieselbe geblieben (`select`, `execute`).
//
// **Ein `datenbankOeffnen` gibt es hier nicht (seit 2026-11-10).** Geöffnet wird
// ausschliesslich über den Zugang (`zugang.ts` → `zugang_entsperren` und Verwandte), also
// mit einem Schlüssel, den nur Rust kennt. Die Funktion stammte aus der Zeit vor der
// Verschlüsselung und reichte den Wert für `PRAGMA key` durch den Webview — das Gegenteil
// der Zusage in `application/zugang.ts`, dass die Anwendung den Schlüssel nie sieht.
//
// Die `invoke`-Zweige erreicht kein Test (sie laufen nur in der Tauri-Shell); was die
// Kommandos leisten, prüfen die Rust-Tests. Wer sie „abdecken" will, indem er `invoke`
// wegmockt, testet die Attrappe und nicht den Weg — `naht.test.ts` und `db.test.ts`
// prüfen deshalb nur, WELCHER Weg gewählt wird und was `getDb` mit der Antwort tut.

import { invoke } from "@tauri-apps/api/core";
import { tauriSicherungPort } from "./sicherung";
import type { Anweisung, Datenbanknaht, MigrationsDb, Wirkung } from "./naht";

/**
 * Eine Sitzung auf EINER festgehaltenen Verbindung, mit abgeschalteten Fremdschlüsseln.
 *
 * Alles, was `arbeit` über das übergebene `db` schickt, läuft auf derselben Verbindung —
 * das ist die Voraussetzung dafür, dass `BEGIN`, die Statements, die Blicke auf den
 * Zwischenstand und `COMMIT` zusammengehören. Beendet wird in jedem Fall: eine Sitzung,
 * die hängenbleibt, hält eine Schreibsperre, und an ihr wartet auch das Sperren der App.
 */
async function inSchemasitzung<T>(arbeit: (db: MigrationsDb) => Promise<T>): Promise<T> {
  await invoke("schemasitzung_beginnen");
  try {
    return await arbeit({
      execute: (sql, werte = []) => invoke("schemasitzung_execute", { sql, werte }),
      select: <T,>(sql: string) => invoke<T>("schemasitzung_select", { sql, werte: [] }),
    });
  } finally {
    await invoke("schemasitzung_beenden");
  }
}

export const tauriNaht: Datenbanknaht = {
  select: <T,>(sql: string, werte: unknown[] = []) => invoke<T>("db_select", { sql, werte }),
  execute: (sql: string, werte: unknown[] = []) => invoke<Wirkung>("db_execute", { sql, werte }),
  // In EINEM Aufruf an Rust: der Command nimmt sich mit `pool.begin()` eine Verbindung
  // und hält sie bis zum Ende.
  transaktion: async (anweisungen: readonly Anweisung[]) => {
    await invoke("transaktion", {
      anweisungen: anweisungen.map((a) => ({ sql: a.sql, werte: [...(a.werte ?? [])] })),
    });
  },
  schemasitzung: inSchemasitzung,
  sicherung: tauriSicherungPort,
};

/** Die Datenbank schliessen — der Bestand ist danach wieder zu. */
export function datenbankSchliessen(): Promise<void> {
  return invoke<void>("datenbank_schliessen");
}

/**
 * Ob gerade offen.
 *
 * Gebraucht nach einem Neuladen des Webviews: die Oberfläche weiss dann nicht mehr, ob
 * schon entsperrt wurde, der Rust-Teil aber schon.
 */
export function datenbankIstOffen(): Promise<boolean> {
  return invoke<boolean>("datenbank_ist_offen");
}
