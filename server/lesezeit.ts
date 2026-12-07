// Wie lange ein Aufruf in der Datenbank gelesen hat — für die Zeile im Protokoll
// (`aufrufMessen` in `leitung.ts`).
//
// **Warum nicht einfach um `select` herum messen:** Ein Use-Case fragt oft mehrere Tabellen
// gleichzeitig (`Promise.all`), und die Warteschlange arbeitet sie nacheinander ab. Von aussen
// gemessen zählte jede Abfrage die Wartezeit auf die vorige mit, und die Summe läge über der
// Dauer des ganzen Aufrufs. Gezählt wird deshalb nur, was eine Abfrage IN der Warteschlange
// tatsächlich braucht (`datenbank.ts`).
//
// **Warum `AsyncLocalStorage`:** Zwei Aufrufe laufen nebeneinander, und die Naht kennt keinen
// Aufrufer. Der Speicher hängt am asynchronen Ablauf: was innerhalb von `mitLesezeit` geschieht,
// auch über `await`s und die Warteschlange hinweg, zählt auf genau dessen Konto.

import { AsyncLocalStorage } from "node:async_hooks";

const konto = new AsyncLocalStorage<{ ms: number }>();

/** Führt `arbeit` aus und sagt, wie lange sie davon in der Datenbank gelesen hat. */
export async function mitLesezeit<T>(arbeit: () => Promise<T>): Promise<{ ergebnis: T; lesenMs: number }> {
  const stand = { ms: 0 };
  const ergebnis = await konto.run(stand, arbeit);
  return { ergebnis, lesenMs: stand.ms };
}

/** Schreibt einer laufenden Messung Lesezeit gut; ohne Messung tut es nichts. */
export function lesezeitZaehlen(ms: number): void {
  const stand = konto.getStore();
  if (stand) stand.ms += ms;
}
