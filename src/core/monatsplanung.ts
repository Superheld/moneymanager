// Der laufende Monat bis zu seinem Ende: was gebucht ist, was noch erwartet wird, was am Ende
// steht — je Zeile der Ergebnisrechnung, Verträge nach Fälligkeit.
//
// **Gebucht** kommt aus `monatsErgebnis`, über die Buchungen bis heute. **Noch erwartet** hat
// drei Quellen, und sie sind nicht austauschbar:
//
//   • Was aus Verträgen und von der Bank noch kommt, sagt `vorschauAlleKonten`, und nicht der
//     Plan des Kalendermonats. Der Plan fragt nur, welche Fälligkeit in diesem Monat LIEGT:
//     eine überfällige Rate vom Vormonat fehlte darin, und ein Gehalt, das am letzten Tag des
//     Vormonats schon kam, stünde noch einmal da. Was am Konto und in der Vertragsliste noch
//     offen ist, kommt aus derselben Vorschau; die Zahlen müssen gleich sein.
//   • Der offene Rest der Budgets kommt aus der Hochrechnung der Ergebnisrechnung: ein Budget
//     gilt als ausgegeben, bis der Monat das Gegenteil zeigt.
//   • Eine Buchung mit einem Tag nach heute ist noch nicht passiert. Ihre Fälligkeit gilt der
//     Vorschau als erledigt, deshalb kommt sie hier dazu: als Unterschied zwischen dem Monat
//     mit allen Buchungen und dem bis heute. Bei den Budgets steckt sie schon im Rest.
//
// Rücklagen, Budgets mit Übertrag und die Rate eines Vorsorgeziels stehen vom Ersten an mit
// dem ganzen Monat unter „gebucht"; dazu kommt dort nur, was eine vorausdatierte Buchung
// über das Zurückgelegte hinaus kostet.
//
// **Liegt direkt in `src/core/`**, weil Verträge, Budgets, Rücklagen und Vorsorge
// zusammenkommen, wie in `ergebnis.ts`.

import { parseIso, tageImMonat, toIso } from "./basis/datum";
import type { Cent } from "./basis/geld";
import type { Zahlungsregel } from "./basis/zahlungsregel";
import { ergebnisbasis, hochrechnung, istVorsorgeregel, monatsErgebnis, vorsorgerateIm, type ErgebnisZeileId, type Ergebnisbasis, type MonatsErgebnis } from "./ergebnis";
import { vorschauAlleKonten, type Vorschauzeile, type VorschauEingabe } from "./vertraege/offeneFaelligkeiten";

/** Einnahmen, dann die Kosten in der Reihenfolge von `KOSTENZEILEN`. Die Tilgung steht bei den Verträgen: sie ist Teil einer Rate. */
export const PLANUNGSZEILEN = ["einnahmen", "vertraege", "budgets", "ungeplant", "ruecklagen", "vorsorge"] as const;
export type Planungsart = (typeof PLANUNGSZEILEN)[number];

/** Vorzeichenbehaftet, Kosten negativ. `gebucht` reicht bis heute, `ende` ist `gebucht` + `erwartet`. */
export interface Planungswerte {
  readonly gebucht: Cent;
  readonly erwartet: Cent;
  readonly ende: Cent;
}

export interface Planungszeile extends Planungswerte {
  readonly art: Planungsart;
  /** Nur an den Verträgen: ein Teil davon tilgt eine Schuld. */
  readonly mitTilgung?: true;
}

export interface Monatsplanung {
  /** Der letzte Tag des Monats. */
  readonly bis: string;
  /** Alle Zeilen in der Reihenfolge von `PLANUNGSZEILEN`, auch die mit null. */
  readonly zeilen: readonly Planungszeile[];
  /** Σ der Zeilen: was übrig bleibt, wenn alles so kommt. */
  readonly uebrig: Planungswerte;
}

const HERKUNFT: Record<Planungsart, readonly ErgebnisZeileId[]> = {
  einnahmen: ["einnahmen"],
  vertraege: ["fixkosten", "tilgung"],
  budgets: ["laufend"],
  ruecklagen: ["abschreibungen"],
  vorsorge: ["vorsorge"],
  ungeplant: ["ungeplant"],
};

const summe = (werte: readonly Cent[]): Cent => werte.reduce((s, w) => s + w, 0);

/** Was in einem Monat unter einer dieser Arten gebucht ist, vorzeichenbehaftet wie die Zeilen. */
export function istDerArt(e: MonatsErgebnis, art: Planungsart): Cent {
  return summe(e.zeilen.filter((z) => HERKUNFT[art].includes(z.id)).map((z) => z.ist ?? 0));
}

/** Was die Vorschau über die Ergebnisbasis hinaus braucht. */
export type Planungseingabe = Pick<VorschauEingabe, "vormerkungen" | "erkennungen">;

export function monatsplanung(basis: Ergebnisbasis, eingabe: Planungseingabe): Monatsplanung {
  const { konten, regeln, ist, vertragJeBuchung, heute, vorsorge } = basis.eingabe;
  const { y, m, d } = parseIso(heute);
  const letzter = tageImMonat(y, m);
  const ergebnisVon = (b: Ergebnisbasis) => monatsErgebnis(b, toIso({ y, m, d: 1 }), { nachFaelligkeit: true });
  const monat = ergebnisVon(basis);
  // Ein zweites Mal eingeordnet wird nur, wenn es etwas Vorausdatiertes gibt.
  const bisHeute = ist.some((b) => b.datum > heute)
    ? ergebnisVon(ergebnisbasis({ ...basis.eingabe, ist: ist.filter((b) => b.datum <= heute) }))
    : monat;
  const mitRate = !!vorsorge && vorsorgerateIm(vorsorge, monat.label) !== undefined;
  const regelJeId = new Map(regeln.map((r) => [r.id, r]));

  /** In welche Zeile eine kommende Zahlung gehört; `null`, wenn sie nur eigenes Geld bewegt. */
  const artVon = (z: Vorschauzeile, regel: Zahlungsregel | undefined): Planungsart | null => {
    if (regel?.charakter === "Ertrag") return "einnahmen";
    if (regel?.charakter === "Aufwand") return "vertraege";
    // Mit Vorsorgeziel kostet der Monat dessen Rate, nicht die Überweisung.
    if (regel) return !mitRate && istVorsorgeregel(basis, regel) ? "vorsorge" : null;
    if (z.gegenkontoId) return null;
    // Eine Vormerkung trägt keine Kategorie; ob ein Budget sie trägt, weiss man erst nach der Buchung.
    return z.betrag > 0 ? "einnahmen" : "ungeplant";
  };

  const erwartet: Record<Planungsart, Cent> = { einnahmen: 0, vertraege: 0, budgets: 0, ruecklagen: 0, vorsorge: 0, ungeplant: 0 };
  for (const z of vorschauAlleKonten({ ...eingabe, konten, regeln, buchungen: ist, vertragJeBuchung, heute, tage: letzter - d })) {
    const art = artVon(z, z.planRef && regelJeId.get(z.planRef.quelleId));
    if (art) erwartet[art] += z.betrag;
  }
  erwartet.budgets = hochrechnung(monat.zeilen.filter((z) => z.id === "laufend")) - istDerArt(monat, "budgets");

  const zeilen = PLANUNGSZEILEN.map((art): Planungszeile => {
    const gebucht = istDerArt(bisHeute, art);
    const ende = istDerArt(monat, art) + erwartet[art];
    return {
      art,
      gebucht,
      erwartet: ende - gebucht,
      ende,
      ...(art === "vertraege" && monat.zeilen.some((z) => z.id === "tilgung") ? { mitTilgung: true as const } : {}),
    };
  });
  return {
    bis: toIso({ y, m, d: letzter }),
    zeilen,
    uebrig: {
      gebucht: summe(zeilen.map((z) => z.gebucht)),
      erwartet: summe(zeilen.map((z) => z.erwartet)),
      ende: summe(zeilen.map((z) => z.ende)),
    },
  };
}
