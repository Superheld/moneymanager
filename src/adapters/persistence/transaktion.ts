// Mehrere Statements atomar ausführen.
//
// **Warum das nicht einfach `BEGIN … COMMIT` über `db.execute` ist.** tauri-plugin-sql
// schickt jedes Statement über den Verbindungs-Pool und bekommt dabei irgendeine der
// Verbindungen. Ein `BEGIN` landete auf der einen, die Schreibvorgänge auf anderen, das
// `COMMIT` wieder woanders — eine Klammer, die aussieht wie Sicherheit und keine ist.
// Ausführlich steht das in `db.ts` bei `migrate` und in `src-tauri/src/transaktion.rs`.
//
// Deshalb drei Wege, die dasselbe leisten:
//
//  • **Mit gesetzter Naht** (der Server) geht die ganze Liste an deren `transaktion`.
//    Sie sorgt dafür, dass sich keine zweite Transaktion dazwischenschiebt.
//  • **In der App** geht die ganze Liste in EINEM Aufruf an den Rust-Command (Vorgabe der
//    Naht, `tauriNaht.ts`). Der nimmt sich mit `pool.begin()` eine Verbindung und hält sie
//    bis zum Ende.
//  • **Im Test** (sql.js) gibt es nur eine Verbindung, dort ist die direkte Klammer echt.
//
// Beide rollen bei einem Fehler zurück, und der Test prüft genau das — die Zusicherung
// gilt also nicht nur auf dem Papier.
//
// **Die Grenze, die man kennen muss:** In einer Transaktion wird nur GESCHRIEBEN. Die
// Anweisungen stehen fest, bevor die erste läuft; ein `SELECT` mittendrin, dessen Ergebnis
// die nächste Anweisung bestimmt, geht nicht. Das ist kein Versehen — es hält die Liste
// als Ganzes prüfbar und über die Prozessgrenze schickbar. Wer zwischendurch lesen muss,
// liest vorher.

import { gesetzteNaht, type Anweisung } from "./naht";
import { tauriNaht } from "./tauriNaht";

export type { Anweisung } from "./naht";

/** Das Minimum, das der Fallback-Weg braucht — dieselbe Form wie `MigrationsDb`. */
export interface AusfuehrbareDb {
  execute(sql: string, werte?: unknown[]): Promise<unknown>;
}

/**
 * Läuft dieser Code in der Tauri-Shell?
 *
 * Tauri legt beim Start `__TAURI_INTERNALS__` auf `window`. Im Test (jsdom, sql.js) fehlt
 * es, und `invoke` liefe ins Leere. Geprüft wird die Umgebung, nicht der Import — der
 * Import gelingt auch dort, wo der Aufruf scheitert.
 */
function inTauri(): boolean {
  return typeof globalThis === "object" && "__TAURI_INTERNALS__" in globalThis;
}

/**
 * Führt alle Anweisungen in EINER Transaktion aus; bei einem Fehler wird nichts davon
 * wirksam.
 *
 * Die leere Liste ist ausdrücklich erlaubt und tut nichts: Aufrufer, die ihre Anweisungen
 * aus einer Schleife sammeln, sollen keinen Sonderfall dafür brauchen.
 */
export async function inTransaktion(db: AusfuehrbareDb, anweisungen: readonly Anweisung[]): Promise<void> {
  if (anweisungen.length === 0) return;

  // Gesetzte Naht vor Tauri-Erkennung: wer eine Umsetzung setzt, will sie auch hier.
  const naht = gesetzteNaht() ?? (inTauri() ? tauriNaht : null);
  if (naht) {
    await naht.transaktion(anweisungen);
    return;
  }

  await db.execute("BEGIN");
  try {
    for (const a of anweisungen) await db.execute(a.sql, [...(a.werte ?? [])]);
    await db.execute("COMMIT");
  } catch (fehler) {
    // Der Rollback-Fehler darf den eigentlichen nicht verdecken: was schiefging, steht im
    // ersten Fehler, nicht darin, dass das Aufräumen auch scheiterte.
    try {
      await db.execute("ROLLBACK");
    } catch {
      /* der ursprüngliche Fehler zählt */
    }
    throw fehler;
  }
}

/** Das Minimum, um die Prüfung nachzuholen. */
export interface PruefbareDb extends AusfuehrbareDb {
  select<T>(sql: string): Promise<T>;
}

/**
 * Holt nach, was während des Umbaus ausgeschaltet war.
 *
 * Wer eine Prüfung abschaltet und nicht nachholt, hat sie abgeschafft — und ein Wächter,
 * der nichts sieht, ist schlimmer als keiner, weil er beruhigt.
 */
export async function fremdschluesselPruefen(db: PruefbareDb): Promise<void> {
  const verletzt = await db.select<unknown[]>("PRAGMA foreign_key_check");
  if (Array.isArray(verletzt) && verletzt.length > 0) {
    throw new Error(
      `Nach der Migration sind ${verletzt.length} Fremdschluessel verletzt. ` +
        "Das Schema ist in einem Zustand, den die App nicht halten kann.",
    );
  }
}
