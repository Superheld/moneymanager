// Budgetverlauf — dasselbe Budget, Monat für Monat aufgeschrieben: Rahmen des Monats,
// Verbrauch des Monats, Rest. Der Rest eines monatlichen verfällt zum Ersten; der Übertrag
// ist deshalb immer 0.
//
// Die Monate, in denen es sammelt, schreibt `uebertragFortschreibung`; beide zusammen, für ein
// Budget, das die Art gewechselt hat, `verlaufBeiderArten` unten. Alle schreiben dieselbe Form
// (`Fortschreibungsmonat` in `../fortschreibung.ts`), damit eine Ansicht beide zeigen kann.
//
// **Sie ist keine zweite Wahrheit neben `budgetStand`, sondern dessen Zerlegung.** Der
// Rest ist in beiden Rechnungen derselbe. Festgehalten in `budgetverlauf.test.ts`.

import { addMonate, parseIso, toIso } from "../basis/datum";
import {
  artIm,
  budgetBuchungen,
  ersterBudgetmonat,
  monatDanach,
  monatsFenster,
  zufuehrungIm,
  type Budget,
} from "./budget";
import { rueckfluss, type Fortschreibungsmonat } from "../fortschreibung";
import { uebertragEntnahmenAus, type Zustaendigkeitssicht } from "../zustaendigkeit";
import { uebertragFortschreibung } from "./uebertrag";

/**
 * Die Monate `vonMonat`..`bisMonat` (beide `YYYY-MM`, einschließlich) als Fortschreibung.
 *
 * Unbegrenzt nach hinten: jeder Monat steht für sich, und was vor der ersten
 * Betragsversion ausgegeben wurde, ist eine Tatsache und die interessanteste Zeile am
 * Verlauf — „so war es, bevor ich das Budget hatte". Diese Monate bekommen keinen
 * erfundenen Rahmen, sondern `ohnePlan`. Monate, in denen es sammelt, fehlen hier: die
 * schreibt `uebertragFortschreibung`.
 */
export function budgetFortschreibung(
  sicht: Zustaendigkeitssicht,
  budget: Budget,
  vonMonat: string,
  bisMonat: string,
): Fortschreibungsmonat[] {
  const geplantAb = ersterBudgetmonat(budget);
  const rate = (m: string) => zufuehrungIm(budget, m);

  const raus: Fortschreibungsmonat[] = [];
  for (let m = vonMonat; m <= bisMonat; m = monatDanach(m)) {
    if (artIm(budget, m) !== "monatlich") continue;
    const { von, bis } = monatsFenster(`${m}-01`);
    const zufuehrung = rate(m);
    // Der Vergleich läuft über den echten Vormonat, nicht über die vorige Zeile: die
    // Reihe kann mitten in der Historie anfangen, und dann wäre die erste Zeile immer
    // eine Änderung.
    const ohnePlan = m < geplantAb;
    // Die Marke nur zwischen zwei GEPLANTEN Monaten: der Sprung von „gar kein Budget" auf
    // die erste Rate ist keine Änderung des Rahmens, sondern sein Anfang, und „vorher
    // 0,00" wäre dafür die falsche Auskunft.
    const vorher = !ohnePlan && vormonat(m) >= geplantAb ? rate(vormonat(m)) : zufuehrung;
    // Verbrauch und Rückfluss aus DENSELBEN Posten: die Summe ist `budgetVerbrauch`, und
    // was zurückkam, ist ihr positiver Teil. Eine zweite Abfrage mit eigener Auswahl
    // könnte von der ersten weglaufen. Ein Posten zählt „positiv heisst verbraucht",
    // `rueckfluss` liest die Richtung der Buchung — daher das Minus.
    const posten = budgetBuchungen(sicht, budget, von, bis);
    const verbraucht = posten.reduce((s, p) => s + p.betrag, 0);
    const zurueck = rueckfluss(posten.map((p) => -p.betrag));
    raus.push({
      monat: m, von, bis, uebertrag: 0, zufuehrung, verfuegbar: zufuehrung, verbraucht, zurueck, rest: zufuehrung - verbraucht,
      ...(vorher !== zufuehrung ? { zufuehrungVorher: vorher } : {}),
      ...(ohnePlan ? { ohnePlan: true as const } : {}),
    });
  }
  return raus;
}

/** Der Verlauf über beide Arten, jeder Monat nach der, die in ihm gilt. */
export function verlaufBeiderArten(
  sicht: Zustaendigkeitssicht,
  budget: Budget,
  vonMonat: string,
  bisMonat: string,
): Fortschreibungsmonat[] {
  const entnahmen = uebertragEntnahmenAus(sicht).get(budget.id) ?? [];
  return [
    ...budgetFortschreibung(sicht, budget, vonMonat, bisMonat),
    ...uebertragFortschreibung(budget, entnahmen, vonMonat, bisMonat),
  ].sort((a, b) => a.monat.localeCompare(b.monat));
}

/** Die Fortschreibung EINES Monats, in dem es monatlich ist — was Liste und Übersicht je Zeile brauchen. */
export function budgetMonatsstand(sicht: Zustaendigkeitssicht, budget: Budget, am: string): Fortschreibungsmonat {
  const monat = am.slice(0, 7);
  return budgetFortschreibung(sicht, budget, monat, monat)[0];
}

/** `YYYY-MM` einen Monat zurück. */
function vormonat(monat: string): string {
  return toIso(addMonate(parseIso(`${monat}-01`), -1)).slice(0, 7);
}
