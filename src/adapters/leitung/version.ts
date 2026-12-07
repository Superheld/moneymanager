// Die Version der Schnittstelle zwischen Geräten und Server.
//
// Eine ganze Zahl, nicht die App-Version: die App kann sich oft ändern, ohne dass sich
// ein Aufruf ändert, und umgekehrt. Der Client schickt sie bei jedem Aufruf im Kopf
// (`KOPF_LEITUNG`), der Server nimmt die eigene und die vorige an und weist alles andere
// mit 426 ab — sein Körper nennt beide Seiten, damit der Client sagen kann, wer
// aktualisieren muss.
//
// **Wann sie steigt:** wer die BEDEUTUNG eines Aufrufs ändert (ein Argument, ein Ergebnis,
// eine Regel dahinter) oder die Kodierung, hebt sie um eins. Ein neuer Aufruf braucht
// keine neue Version: ein alter Client kennt ihn nicht und ruft ihn nicht. Weil der Server
// die vorige mitversteht, kann man Server und Geräte nacheinander aktualisieren, nicht
// nur gleichzeitig — auf einem Handy gelingt Gleichzeitigkeit nie.
//
// **Version 2 (2026-12-06): `uebersicht`, `budgetbereich` und `ruecklagen` liefern nur
// noch, was der Bildschirm sofort zeigt.** Bis dahin trugen sie die ganze Sicht über jede
// Buchung des Bestands mit, und die Oberfläche rechnete daraus selbst weiter (Monatswechsel,
// Verlauf, Buchungen eines Budgets oder einer Rücklage, Abschlussvorschau, Auswahlen).
// Dafür gibt es jetzt eigene, kleine Aufrufe. Ein Client der Version 1 fände die Felder
// nicht mehr, auf die er rechnet — die Bedeutung bestehender Aufrufe hat sich geändert.

export const LEITUNG_VERSION = 2;

/** Der Kopf, in dem der Client seine Version schickt. */
export const KOPF_LEITUNG = "x-mm-leitung";

/**
 * Der Kopf, in dem das Fenster seine Sitzung mitschickt (`sitzungsspeicher.ts`, `server/sitzung.ts`).
 * Einen Namen für beide Seiten, damit sie nicht auseinanderlaufen.
 */
export const KOPF_SITZUNG = "x-mm-sitzung";

/**
 * Versionen, deren Server die VORIGE nicht mitversteht — die Ausnahme von der Regel oben,
 * je mit Grund. Wer hier einträgt, sperrt alle Geräte des alten Standes aus, bis sie
 * aktualisiert sind; sie melden dann „App zu alt" (426) über den gewohnten Weg.
 *
 * - **2** (2026-12-06, Entscheidung des Eigentümers): die vorige Form zu bedienen hiesse,
 *   die Sichten über den ganzen Kontoauszug als zweiten Weg zu behalten, und genau sie
 *   sollten aus der Leitung verschwinden. Eine Version 1 war nur auf Vorabständen
 *   unterwegs.
 */
const OHNE_VORGAENGER: ReadonlySet<number> = new Set([2]);

/** Die Versionen, die ein Server dieses Standes versteht: seine eigene und — ausser oben — die vorige. */
export function angenommeneVersionen(eigene: number = LEITUNG_VERSION): number[] {
  if (OHNE_VORGAENGER.has(eigene)) return [eigene];
  return [eigene, eigene - 1].filter((v) => v >= 1);
}
