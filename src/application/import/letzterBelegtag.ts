// Der jüngste Buchungstag, an dem für ein Konto schon ein Beleg vorliegt.
//
// Gebraucht beim Verknüpfen eines Kontos mit einer Bank: liegen dort schon Zeilen (aus
// einer Datei), beginnt der erste Abruf an diesem Tag statt einen Monat davor — sonst holt
// er einen Zeitraum, der längst im Bestand liegt, und jede Zeile davon ist ein
// Dublettenverdacht. Bis 2026-12-07 holte die Oberfläche dafür jeden Beleg des Bestands
// (`umsaetze`) und suchte selbst; zurück kommt jetzt nur der Tag.

import type { UmsatzRepository } from "../ports";

/**
 * Zählt jeder Beleg, gleich in welchem Zustand: auch ein verworfener sagt, dass die Bank
 * diesen Tag schon einmal geliefert hat. `undefined`, wenn für das Konto nichts vorliegt.
 */
export async function letzterBelegtagLaden(repo: UmsatzRepository, kontoId: string): Promise<string | undefined> {
  if (typeof kontoId !== "string") throw new Error("Ungültige Konto-Id");
  let juengster: string | undefined;
  for (const u of await repo.alle()) {
    if (u.zahlungskontoId === kontoId && (juengster === undefined || u.buchungstag > juengster)) juengster = u.buchungstag;
  }
  return juengster;
}
