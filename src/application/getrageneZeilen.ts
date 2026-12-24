// Die Buchungen, die ein Budget oder eine Rücklage trägt, als Zeilen ihres Blatts: was noch
// niemand angesehen hat, und eine Seite der übrigen.
//
// **Liegt direkt in `src/application/`**, weil beide Blätter dasselbe zeigen und keines das des
// anderen kennt. Was getragen wird, hat `getrageneBuchungen` (`core/zustaendigkeit.ts`) schon
// entschieden; hier wird nichts mehr ausgewählt.

import type { Cent, IstBuchung, Verbrauchsposten } from "../core";
import { belegZuBuchung } from "./buchung/belegZuBuchung";
import { kurzzeile, type Kurzzeile } from "./buchung/kurzzeile";
import type { BelegeNachBuchung } from "./ports";
import type { Seitenwahl } from "./seitenwahl";

/** So viele zum Abhaken stehen auf einmal da; sind sie abgehakt, rücken die nächsten nach. */
const ANSEHEN_HOECHSTENS = 8;

export interface GetrageneZeilen {
  /** Die noch niemand angesehen hat, neueste zuerst. */
  readonly ansehen: { readonly treffer: number; readonly zeilen: readonly Kurzzeile[] };
  /** Die übrigen: eine Seite davon. */
  readonly uebrige: { readonly treffer: number; readonly ab: number; readonly zeilen: readonly Kurzzeile[] };
}

export interface Getragen {
  readonly buchung: IstBuchung;
  /** Was die Buchung hier verbraucht; negativ bei einer Erstattung. */
  readonly betrag: Cent;
}

/** Eine Zeile je Buchung, neueste zuerst: zwei Teile derselben Buchung können hier zusammenkommen. */
export function jeBuchung(posten: readonly Verbrauchsposten[]): Getragen[] {
  const je = new Map<string, Getragen>();
  for (const p of posten) je.set(p.buchung.id, { buchung: p.buchung, betrag: (je.get(p.buchung.id)?.betrag ?? 0) + p.betrag });
  return [...je.values()].reverse();
}

export async function getrageneZeilen(
  posten: readonly Verbrauchsposten[],
  seite: Seitenwahl,
  umsatzRepo: BelegeNachBuchung,
  kategorieNamen: ReadonlyMap<string, string>,
): Promise<GetrageneZeilen> {
  const alle = jeBuchung(posten);
  const ansehen = alle.filter((z) => z.buchung.zuPruefen);
  const uebrige = alle.filter((z) => !z.buchung.zuPruefen);
  const oben = ansehen.slice(0, ANSEHEN_HOECHSTENS);
  const unten = uebrige.slice(seite.ab, seite.ab + seite.anzahl);
  const belege = belegZuBuchung(await umsatzRepo.zuBuchungen([...oben, ...unten].map((z) => z.buchung.id)));
  // Mit dem getragenen Anteil statt des Betrags der Buchung: die Liste ergibt den Verbrauch.
  const zeile = (z: Getragen): Kurzzeile => ({ ...kurzzeile(z.buchung, belege.get(z.buchung.id), kategorieNamen), betrag: -z.betrag });
  return {
    ansehen: { treffer: ansehen.length, zeilen: oben.map(zeile) },
    uebrige: { treffer: uebrige.length, ab: seite.ab, zeilen: unten.map(zeile) },
  };
}
