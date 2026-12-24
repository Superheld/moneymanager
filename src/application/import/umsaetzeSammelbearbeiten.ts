// Dieselbe Änderung an vielen ENTWÜRFEN — das Gegenstück zu `buchungenSammelbearbeiten`,
// eine Stufe früher.
//
// **Warum eine eigene Datei und nicht dieselbe.** Ein Umsatz im Stapel ist keine Buchung:
// er hat noch keinen Saldo bewegt, seine Kategorie ist ein VORSCHLAG, und weglegen heisst
// hier nicht löschen. Die beiden Sammelwege sehen sich ähnlich und meinen Verschiedenes;
// sie zusammenzulegen hiesse, eine Funktion zu bauen, die je nach Argument das eine oder
// das andere tut.
//
// **Warum es sie überhaupt gibt.** Die Übersetzung der Quelle deckt ab, was die Quelle
// weiss; der Rest kommt vom Modell oder gar nicht. Diesen Rest Zeile für Zeile
// anzuklicken ist bei einem Jahresexport keine Arbeit, die jemand macht — und was niemand
// macht, bleibt liegen. Genau dafür ist der Stapel der richtige Ort: dort steht alles
// nebeneinander, bevor es Buchungen sind.

import type { UmsatzRepository } from "../ports";
import { verwerfen, type Umsatz } from "./umsatz";

/**
 * Legt viele Entwürfe auf einmal weg.
 *
 * Weggelegt ist nicht gelöscht: die Zeile bleibt mit Status `verworfen` stehen, zählt bei
 * der Dublettenprüfung weiter mit und lässt sich zurückholen. Deshalb braucht dieser Weg
 * keine zweite Frage — anders als das Sammel-Löschen von Buchungen, das nichts
 * zurücklässt.
 */
export async function umsaetzeVerwerfen(
  repo: UmsatzRepository,
  umsaetze: readonly Umsatz[],
): Promise<number> {
  let n = 0;
  for (const u of umsaetze) {
    await repo.speichern(verwerfen(u));
    n++;
  }
  return n;
}
