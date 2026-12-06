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

export const LEITUNG_VERSION = 1;

/** Der Kopf, in dem der Client seine Version schickt. */
export const KOPF_LEITUNG = "x-mm-leitung";

/**
 * Der Kopf, in dem das Fenster seine Sitzung mitschickt (`sitzungsspeicher.ts`, `server/sitzung.ts`).
 * Einen Namen für beide Seiten, damit sie nicht auseinanderlaufen.
 */
export const KOPF_SITZUNG = "x-mm-sitzung";

/** Die Versionen, die ein Server dieses Standes versteht: seine eigene und die vorige. */
export function angenommeneVersionen(eigene: number = LEITUNG_VERSION): number[] {
  return [eigene, eigene - 1].filter((v) => v >= 1);
}
