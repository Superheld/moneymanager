// Das Budget mit Übertrag — das Budget für Unregelmässiges (Reparaturen): jeden Monat
// kommt sein Betrag dazu, und was übrig ist, verfällt nicht, sondern geht in den nächsten
// Monat mit.
//
// **Ein eigenes Ding im Bereich Budgets, keine Rücklage.** Von Migration 81 bis Ende
// November 2026 war es eine Rücklage der Sorte `fortlaufend`, einen Tag lang zusätzlich
// eine, die sich in der Oberfläche Budget nannte. Zwei Bereiche zählten dann dieselbe
// Sache, und jede Summe musste wissen, ob sie sie mitnimmt. Jetzt rechnet es hier, mit
// seiner eigenen Reihe von Beträgen (`Budget.betraege`), und der Bereich Rücklagen kennt
// nur noch, was abgeschlossen wird.
//
// Die Rechnung ist die des früheren aufbauenden Budgets, und sie ist klein, weil es keine
// Zyklen gibt — es beginnt einmal und läuft:
//
//     zugeführt bis M = Σ Beträge vom ersten Monat bis M
//     Stand          = zugeführt bis zum laufenden Monat − Ausgaben bis zu dessen Ende
//     Kosten bis M   = max(zugeführt bis M, Ausgaben bis Ende M)
//
// und ein Monat kostet die Differenz zum Vormonat: reicht es, den Betrag; wird überzogen,
// den Betrag plus das Ungedeckte; solange es danach im Minus steht, nichts — das Loch war
// schon Kosten. Welche Ausgaben es trägt, entscheidet die Zuständigkeit
// (`../zustaendigkeit.ts`); hier wird nur gezählt, und die Ausgaben kommen als Liste herein.

import { addMonate, parseIso, toIso } from "../basis/datum";
import type { Cent } from "../basis/geld";
import { rueckfluss, type Fortschreibungsmonat } from "../fortschreibung";
import type { Anspruch } from "../konten/kontobelegung";
import { betragImMonat, type Budget } from "./budget";

/**
 * Eine Ausgabe, die das Budget trägt — vorzeichenbehaftet wie die Buchung (Abfluss
 * negativ, eine Erstattung positiv).
 */
export interface Budgetentnahme {
  readonly datum: string;
  readonly betrag: Cent;
}

const monatVon = (iso: string): string => iso.slice(0, 7);
const monatVerschoben = (monat: string, n: number): string => monatVon(toIso(addMonate(parseIso(`${monat}-01`), n)));
const ersterTag = (monat: string): string => `${monat}-01`;

/**
 * Der erste Monat, in dem etwas dazukommt: der des Starts — oder der der ersten
 * Betragsversion, wenn die später liegt. Eine Version VOR dem Start zählt erst ab dem
 * Start: gesammelt wird ab dem Tag, den der Nutzer genannt hat.
 */
export function ersterUebertragsmonat(budget: Budget): string {
  const start = monatVon(budget.start ?? "");
  const erste = budget.betraege[0]?.abMonat ?? start;
  return start > erste ? start : erste;
}

/**
 * Trägt das Budget die Ausgaben seiner Kategorie an diesem Tag? Ohne `traegtAb` zu jedem
 * Datum (`Budget.traegtAb`).
 */
export function traegtAm(budget: Budget, datum: string): boolean {
  return !budget.traegtAb || datum >= budget.traegtAb;
}

/** Was in `monat` dazukommt — 0 vor dem ersten Monat. */
export function uebertragZufuehrungIm(budget: Budget, monat: string): Cent {
  return monat < ersterUebertragsmonat(budget) ? 0 : betragImMonat(budget, monat);
}

/**
 * Was bis einschliesslich `monat` dazugekommen ist. Aufsummiert über die Reihe, nicht
 * multipliziert: sonst rechnete ein geänderter Betrag rückwirkend in jeden Monat davor.
 *
 * Beispiel: 100 je Monat ab Januar, ab Juni 150 → bis Juli 800.
 */
export function uebertragZugefuehrtBis(budget: Budget, monat: string): Cent {
  const erster = ersterUebertragsmonat(budget);
  if (!erster) return 0;
  let summe = 0;
  for (let m = erster; m <= monat; m = monatVerschoben(m, 1)) summe += betragImMonat(budget, m);
  return summe;
}

/**
 * Was das Budget vor `bisAusschliesslich` getragen hat, POSITIV (eine Erstattung senkt
 * es). Gezählt ab dem Tag des Starts: was davor auf seiner Kategorie lag, hat es nicht
 * getragen — es war noch nicht da.
 */
function entnommen(budget: Budget, entnahmen: readonly Budgetentnahme[], bisAusschliesslich: string): Cent {
  const ab = budget.start ?? "";
  return -entnahmen.filter((e) => e.datum >= ab && e.datum < bisAusschliesslich).reduce((s, e) => s + e.betrag, 0) || 0;
}

/**
 * Der Stand am Tag `am`: was bis zum laufenden Monat dazukam, minus was bis zum Ende
 * dieses Monats abging. Der Betrag des laufenden Monats zählt mit — er steht am Ersten
 * zur Verfügung. Negativ heisst überzogen.
 *
 * Beispiel: 100 je Monat ab Januar, Ausgaben 250 im Mai und 400 im Juli, am 20.07.:
 * 700 − 650 = 50.
 */
export function uebertragStand(budget: Budget, entnahmen: readonly Budgetentnahme[], am: string): Cent {
  const monat = monatVon(am);
  return uebertragZugefuehrtBis(budget, monat) - entnommen(budget, entnahmen, ersterTag(monatVerschoben(monat, 1)));
}

/**
 * Was die Budgets mit Übertrag am Tag `am` auf ihren Konten beanspruchen: je Budget sein
 * Stand über null — eines im Minus beansprucht nichts, und eines ohne Konto ist reine
 * Rechnung. `entnahmen` je Budget-Id (`uebertragEntnahmenAus` der Zuständigkeit).
 *
 * Sie teilen sich den Kontostand mit den Ansprüchen der Rücklagen: wer die Belegung eines
 * Kontos rechnet, gibt beide zusammen hinein, sonst wäre dasselbe Geld zweimal verteilt.
 */
export function uebertragAnsprueche(
  budgets: readonly Budget[],
  entnahmen: ReadonlyMap<string, readonly Budgetentnahme[]>,
  am: string,
): Anspruch[] {
  return budgets
    .filter((b) => b.art === "uebertrag" && b.kontoId)
    .map((b) => ({ id: b.id, kontoId: b.kontoId as string, betrag: Math.max(0, uebertragStand(b, entnahmen.get(b.id) ?? [], am)) }));
}

/**
 * Was das Budget in `monat` KOSTET, positiv — die max-Regel aus dem Kopf dieser Datei.
 *
 * Beispiel wie oben: der Juli kostet max(700, 650) − max(600, 250) = 100.
 */
export function uebertragKosten(budget: Budget, entnahmen: readonly Budgetentnahme[], monat: string): Cent {
  const kostenBis = (m: string) =>
    Math.max(uebertragZugefuehrtBis(budget, m), entnommen(budget, entnahmen, ersterTag(monatVerschoben(m, 1))));
  return kostenBis(monat) - kostenBis(monatVerschoben(monat, -1)) || 0;
}

/**
 * Das Budget Monat für Monat in [`vonMonat`, `bisMonat`]: Übertrag aus dem Vormonat, plus
 * der Betrag dieses Monats, minus was es getragen hat, ergibt den Rest — dieselbe Form
 * wie beim monatlichen Budget (`Fortschreibungsmonat`), nur dass der Übertrag hier nicht
 * null ist. Der Rest eines Monats ist der Stand an seinem letzten Tag (`uebertragStand`).
 *
 * Vor dem ersten Monat gibt es keine Zeilen: da war das Budget noch nicht da.
 */
export function uebertragFortschreibung(
  budget: Budget,
  entnahmen: readonly Budgetentnahme[],
  vonMonat: string,
  bisMonat: string,
): Fortschreibungsmonat[] {
  const startMonat = monatVon(budget.start ?? "");
  if (!startMonat) return [];
  const zu = (m: string) => uebertragZugefuehrtBis(budget, m);
  const weg = (m: string) => entnommen(budget, entnahmen, ersterTag(monatVerschoben(m, 1)));
  // Was im Monat zurückkam — über dieselben Entnahmen und dasselbe Fenster wie
  // `verbraucht` darunter (ab dem Tag des Starts, siehe `entnommen`), nur nach der
  // Richtung geteilt.
  const ab = budget.start ?? "";
  const zurueckIm = (m: string) => {
    const bis = ersterTag(monatVerschoben(m, 1));
    return rueckfluss(entnahmen.filter((e) => e.datum >= ab && e.datum >= ersterTag(m) && e.datum < bis).map((e) => e.betrag));
  };
  const raus: Fortschreibungsmonat[] = [];
  let letzteZufuehrung: Cent | undefined;
  for (let m = startMonat > vonMonat ? startMonat : vonMonat; m <= bisMonat; m = monatVerschoben(m, 1)) {
    const vormonat = monatVerschoben(m, -1);
    const uebertrag = zu(vormonat) - weg(vormonat);
    const zufuehrung = zu(m) - zu(vormonat);
    const verbraucht = weg(m) - weg(vormonat);
    const verfuegbar = uebertrag + zufuehrung;
    raus.push({
      monat: m,
      // Im Monat des Starts zählt erst ab seinem Tag — dasselbe Fenster wie `verbraucht`.
      von: m === startMonat ? (budget.start as string) : ersterTag(m),
      bis: ersterTag(monatVerschoben(m, 1)),
      uebertrag,
      zufuehrung,
      verfuegbar,
      verbraucht,
      zurueck: zurueckIm(m),
      rest: verfuegbar - verbraucht,
      // Die Stufe braucht ihren Grund daneben — aber nicht im ersten Monat: der Sprung von
      // „noch nicht da" auf den ersten Betrag ist sein Anfang, keine Änderung.
      ...(m > startMonat && letzteZufuehrung != null && letzteZufuehrung !== zufuehrung ? { zufuehrungVorher: letzteZufuehrung } : {}),
    });
    letzteZufuehrung = zufuehrung;
  }
  return raus;
}
