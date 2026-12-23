// In welcher Woche steht wie viel Geld zur Verfügung?
//
// Eine ZUSAMMENFASSUNG der Liquiditätsvorschau, keine zweite Rechnung: jede Zahl hier ist
// ein Punkt der Tagesreihe oder ein Posten aus `liquiditaet.ts`. Rechnete die Woche selbst,
// könnten „am Freitag wird es eng" und „in dieser Woche reicht es" nebeneinanderstehen.
//
// **Der Stand am Ende der Woche genügt nicht**, deshalb steht der tiefste Tag daneben: geht
// die Miete am Mittwoch ab und kommt das Gehalt am Freitag, sieht der Sonntag gut aus, und
// das Konto war trotzdem zwei Tage im Minus.
//
// **Liegt direkt in `src/core/`** aus demselben Grund wie `liquiditaet.ts`: der Stand eines
// Kontos und die Last der Budgets kommen hier zusammen.

import { tageBis } from "./basis/datum";
import type { Cent } from "./basis/geld";
import {
  befund,
  liquiditaetskurve,
  type Kontovorschau,
  type Kurventag,
  type Tagesstand,
  type Verlaufsbefund,
} from "./liquiditaet";

/** Ein datierter Posten einer Woche — wie am `Kurventag`, dazu sein Tag. */
export type Wochenposten = Kurventag["posten"][number] & { readonly datum: string };

/** Eine Woche von Montag bis Sonntag; am Rand des Fensters kürzer. */
export interface Geldwoche {
  /** Montag — in der ersten Woche heute. */
  readonly von: string;
  /** Sonntag — in der letzten Woche das Ende des Fensters. */
  readonly bis: string;
  /** Der Stand am Ende des letzten Tages, auf beiden Linien. */
  readonly stand: { readonly fest: Cent; readonly erwartet: Cent };
  /** Der tiefste Tag DIESER Woche auf der festen Linie, und ihr erster Tag unter null. */
  readonly fest: Verlaufsbefund;
  /** Dasselbe auf der erwarteten Linie. Der tiefste Tag kann ein anderer sein. */
  readonly erwartet: Verlaufsbefund;
  /**
   * Was in dieser Woche aus den Budgets erwartet abfliesst, positiv: die Summe der
   * Tagesanteile. In der ersten Woche nur die Tage AB HEUTE — was davor ausgegeben wurde,
   * steckt schon im Stand. Es ist also, was noch kommt, nicht das Budget der ganzen Woche.
   */
  readonly budgetanteil: Cent;
  /** Die datierten Posten der Woche, nach Tag. */
  readonly posten: readonly Wochenposten[];
  /** Die Tage der Woche aus derselben Reihe — für den taggenauen Blick, ohne Nachfrage. */
  readonly tage: readonly Tagesstand[];
}

/** Irgendein Montag: von ihm aus gezählt, ist jeder siebte Tag wieder einer. */
const EIN_MONTAG = "2024-01-01";

const istMontag = (datum: string): boolean => tageBis(EIN_MONTAG, datum) % 7 === 0;

function woche(tage: readonly Kurventag[]): Geldwoche {
  const letzter = tage[tage.length - 1];
  return {
    von: tage[0].datum,
    bis: letzter.datum,
    stand: { fest: letzter.fest, erwartet: letzter.erwartet },
    fest: befund(tage.map((t) => ({ datum: t.datum, betrag: t.fest }))),
    erwartet: befund(tage.map((t) => ({ datum: t.datum, betrag: t.erwartet }))),
    budgetanteil: tage.reduce((s, t) => s + t.budgetanteil, 0),
    posten: tage.flatMap((t) => t.posten.map((p) => ({ datum: t.datum, ...p }))),
    // Ohne die Posten: sie stehen schon an der Woche, und jede Zahl geht im
    // Server-Betrieb über die Leitung.
    tage: tage.map(({ datum, fest, erwartet, budgetanteil }) => ({ datum, fest, erwartet, budgetanteil })),
  };
}

/**
 * Die Vorschauen nach Wochen — über EIN Konto (`[vorschau]`) oder als Summe über mehrere.
 *
 * Beides geht durch `liquiditaetskurve`, damit die Regel für Umbuchungen nur dort steht:
 * zwischen zwei der übergebenen Konten hebt sie sich auf, für ein einzelnes Konto ist sie
 * ein Ab- oder Zufluss.
 *
 * Ohne Vorschau gibt es keine Woche — ein Bestand ohne Konten hat keinen Stand von null.
 */
export function geldJeWoche(vorschauen: readonly Kontovorschau[]): Geldwoche[] {
  const wochen: Kurventag[][] = [];
  for (const tag of liquiditaetskurve(vorschauen)) {
    if (wochen.length === 0 || istMontag(tag.datum)) wochen.push([]);
    wochen[wochen.length - 1].push(tag);
  }
  return wochen.map(woche);
}
