// Wohin das Geld ging: das Ausgegebene je Kategorie, Monat für Monat, auf jeder Ebene des Baums.
//
// `kategorieReihen` (`historie.ts`) bündelt eine Ebene hoch und nimmt den Charakter von der
// Kategorie. Hier ist beides anders, und deshalb eine eigene Funktion:
//
//   • Gezählt wird, was eine AUSGABE ist: Buchungen mit Charakter `Aufwand`, ohne interne
//     Umbuchungen. Nur so ist die Summe aller Zeilen das Ausgegebene des Monats, auch bei
//     Buchungen ohne Kategorie, unter denen sonst Einnahmen gegen Ausgaben stünden.
//   • Gebündelt wird bis zur Wurzel, und unter jeder Kategorie wieder in ihre Kinder. Ein Baum
//     darf mehr als zwei Ebenen haben, und keine Ausgabe soll auf dem Weg hinunter verschwinden.
//
// Das Ausgegebene ist POSITIV (die negierte Summe): eine Erstattung macht es kleiner und kann
// einen Monat unter null drücken.

import type { Cent } from "../basis/geld";
import { elternkarte, type Kategorie } from "../kategorien/kategorie";
import { istInterneUmbuchung } from "./historie";
import { kategorieAnteile, type IstBuchung } from "./istbuchung";

export interface Ausgabenreihe {
  /** `null`: ohne Kategorie. */
  readonly kategorieId: string | null;
  /** Je Monat der Frage, in ihrer Reihenfolge; positiv ist ausgegeben. */
  readonly monate: readonly Cent[];
}

export interface Ausgabenposten {
  readonly buchung: IstBuchung;
  /** Was davon hierher gehört; positiv ist ausgegeben. */
  readonly betrag: Cent;
}

const istAusgabe = (b: IstBuchung) => b.charakter === "Aufwand" && !istInterneUmbuchung(b);

/**
 * Unter welcher Zeile eine Kategorie zählt. Ohne `unter` die oberste über ihr; mit `unter` das
 * Kind davon, in dem sie liegt, oder `unter` selbst, wenn sie es ist. `undefined`: gehört nicht dazu.
 */
function zeileFuer(kategorien: readonly Kategorie[], unter: string | null | undefined): (kategorieId: string | undefined) => string | null | undefined {
  const eltern = elternkarte(kategorien);
  const gemerkt = new Map<string, string | undefined>();
  const suchen = (id: string): string | undefined => {
    let hier = id;
    const gesehen = new Set<string>();
    while (hier !== unter && !gesehen.has(hier)) {
      gesehen.add(hier);
      const oben = eltern.get(hier);
      if (oben === undefined || !eltern.has(oben)) return unter === undefined ? hier : undefined;
      if (oben === unter) return hier;
      hier = oben;
    }
    return hier === unter ? hier : undefined;
  };
  return (id) => {
    // Eine Kategorie, die es nicht mehr gibt, ist keine.
    if (id === undefined || !eltern.has(id)) return unter === undefined || unter === null ? null : undefined;
    if (unter === null) return undefined;
    if (!gemerkt.has(id)) gemerkt.set(id, suchen(id));
    return gemerkt.get(id);
  };
}

/**
 * Das Ausgegebene je Monat (`monate` als „YYYY-MM"). Ohne `unter` je oberster Kategorie, mit
 * `unter` je Kind davon; was direkt auf `unter` gebucht ist, steht unter ihrer eigenen Kennung.
 * Die Zeilen ergeben zusammen immer die Zeile darüber.
 */
export function ausgabenreihen(
  buchungen: readonly IstBuchung[],
  kategorien: readonly Kategorie[],
  monate: readonly string[],
  unter?: string | null,
): Ausgabenreihe[] {
  const stelle = new Map(monate.map((m, i) => [m, i]));
  const zeile = zeileFuer(kategorien, unter);
  const reihen = new Map<string | null, Cent[]>();
  for (const b of buchungen) {
    const i = stelle.get(b.datum.slice(0, 7));
    if (i === undefined || !istAusgabe(b)) continue;
    for (const a of kategorieAnteile(b)) {
      const id = zeile(a.kategorieId);
      if (id === undefined) continue;
      const werte = reihen.get(id) ?? monate.map(() => 0);
      werte[i] -= a.betrag;
      reihen.set(id, werte);
    }
  }
  return [...reihen].map(([kategorieId, werte]) => ({ kategorieId, monate: werte }));
}

/**
 * Die Buchungen eines Monats hinter einer Kategorie samt allem darunter, neueste zuerst; `null`
 * für die ohne Kategorie. Eine aufgeteilte steht einmal da, mit dem Teil, der hierher gehört.
 */
export function ausgabenposten(buchungen: readonly IstBuchung[], kategorien: readonly Kategorie[], monat: string, unter: string | null): Ausgabenposten[] {
  const zeile = zeileFuer(kategorien, unter);
  return buchungen
    .filter((b) => b.datum.slice(0, 7) === monat && istAusgabe(b))
    .flatMap((buchung): Ausgabenposten[] => {
      const teile = kategorieAnteile(buchung).filter((a) => zeile(a.kategorieId) !== undefined);
      return teile.length > 0 ? [{ buchung, betrag: teile.reduce((s, a) => s - a.betrag, 0) }] : [];
    })
    .sort((a, b) => b.buchung.datum.localeCompare(a.buchung.datum) || a.buchung.id.localeCompare(b.buchung.id));
}
