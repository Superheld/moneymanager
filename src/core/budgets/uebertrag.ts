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
// Zyklen gibt — es beginnt und läuft:
//
//     zugeführt bis M = Σ Beträge vom ersten Monat bis M
//     Stand          = zugeführt bis zum laufenden Monat − Ausgaben bis zu dessen Ende
//     Kosten bis M   = max(zugeführt bis M, Ausgaben bis Ende M)
//
// und ein Monat kostet die Differenz zum Vormonat: reicht es, den Betrag; wird überzogen,
// den Betrag plus das Ungedeckte; solange es danach im Minus steht, nichts — das Loch war
// schon Kosten. Welche Ausgaben es trägt, entscheidet die Zuständigkeit
// (`../zustaendigkeit.ts`); hier wird nur gezählt, und die Ausgaben kommen als Liste herein.
//
// **Gerechnet wird je Phase** (`Sammelphase`): die Art darf ab einem Monat wechseln
// (`Budget.artwechsel`), und gesammelt wird nur, solange sie `uebertrag` ist. Der Wechsel
// weg davon ist, was bei der Rücklage das Abschliessen ist: was übrig war, ist frei, die
// Beträge davor bleiben Kosten ihrer Monate, ein Minus hat seinen Monat schon gekostet.

import { addMonate, parseIso, toIso } from "../basis/datum";
import type { Cent } from "../basis/geld";
import { rueckfluss, type Fortschreibungsmonat } from "../fortschreibung";
import type { Anspruch } from "../konten/kontobelegung";
import { artIm, betragImMonat, ersterBudgetmonat, type Budget } from "./budget";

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
 * Start: gesammelt wird ab dem Tag, den der Nutzer genannt hat. Gefragt an einem Budget,
 * das mit Übertrag beginnt.
 */
export function ersterUebertragsmonat(budget: Budget): string {
  const start = monatVon(budget.start ?? "");
  const erste = budget.betraege[0]?.abMonat ?? start;
  return start > erste ? start : erste;
}

/** Der erste Monat, in dem das Budget plant — nach der Art, mit der es beginnt. */
export function ersterPlanmonat(budget: Budget): string {
  return budget.art === "monatlich" ? ersterBudgetmonat(budget) : ersterUebertragsmonat(budget);
}

/**
 * Eine Zeit, in der das Budget sammelt. Ein Budget, das nie gewechselt hat, hat genau eine
 * oder keine; jeder Wechsel zu `uebertrag` beginnt eine neue, und sie beginnt bei NULL.
 */
interface Sammelphase {
  /** Ab diesem Tag zählen Ausgaben; leer nur an einem Altfall ohne `start`. */
  readonly abTag: string;
  /** Der erste Monat, dessen Betrag dazukommt. */
  readonly abMonat: string;
  /** Was beim Beginn schon da war (`Budget.anfangsbestand`). */
  readonly anfang: Cent;
}

/**
 * Die Sammelphase, zu der `monat` gehört — oder keine: dann ist das Budget dort monatlich.
 *
 * Monate VOR dem Start eines Budgets, das mit Übertrag beginnt, gehören zur ersten Phase; dort
 * kommt nichts dazu und geht nichts ab. Wird es schon in seinem ersten Monat monatlich, gibt
 * es diese Phase nicht, und das Mitgebrachte zählt dann nirgends mit.
 */
function phaseIm(budget: Budget, monat: string): Sammelphase | undefined {
  let art = budget.art;
  let beginn: string | undefined;
  for (const w of budget.artwechsel ?? []) {
    if (w.abMonat > monat) break;
    // Zwei gleiche hintereinander sind EINE Phase.
    if (w.art === "uebertrag" && art !== "uebertrag") beginn = w.abMonat;
    art = w.art;
  }
  if (art !== "uebertrag") return undefined;
  return beginn
    ? { abTag: ersterTag(beginn), abMonat: beginn, anfang: 0 }
    : { abTag: budget.start ?? "", abMonat: ersterUebertragsmonat(budget), anfang: budget.anfangsbestand ?? 0 };
}

/** Sammelt das Budget in `monat` schon — oder beginnt es damit erst später? */
export function sammeltSchon(budget: Budget, monat: string): boolean {
  const p = phaseIm(budget, monat);
  return !!p && monatVon(p.abTag) <= monat;
}

/**
 * Trägt das Budget die Ausgaben seiner Kategorie an diesem Tag? Ein monatliches zu jedem
 * Datum; eines, das mit Übertrag begonnen hat, erst ab `traegtAb` (`Budget.traegtAb`) — ausser
 * es hat an dem Tag schon gewechselt, dann ist der Anfang vorbei.
 */
export function traegtAm(budget: Budget, datum: string): boolean {
  if (budget.art === "monatlich" || !budget.traegtAb || datum >= budget.traegtAb) return true;
  const erster = budget.artwechsel?.[0];
  return !!erster && erster.abMonat <= monatVon(datum);
}

/** Was in `monat` dazukommt — 0 vor dem ersten Monat, und wo das Budget nicht sammelt. */
export function uebertragZufuehrungIm(budget: Budget, monat: string): Cent {
  const p = phaseIm(budget, monat);
  return !p || monat < p.abMonat ? 0 : betragImMonat(budget, monat);
}

/**
 * Was bis einschliesslich `monat` dazugekommen ist, in der Phase, zu der er gehört; das
 * Mitgebrachte zählt nicht dazu. Aufsummiert über die Reihe, nicht multipliziert: sonst
 * rechnete ein geänderter Betrag rückwirkend in jeden Monat davor.
 *
 * Beispiel: 100 je Monat ab Januar, ab Juni 150 → bis Juli 800.
 */
export function uebertragZugefuehrtBis(budget: Budget, monat: string): Cent {
  const p = phaseIm(budget, monat);
  return p ? zugefuehrt(budget, p, monat) : 0;
}

function zugefuehrt(budget: Budget, p: Sammelphase, bisMonat: string): Cent {
  if (!p.abMonat) return 0;
  let summe = 0;
  for (let m = p.abMonat; m <= bisMonat; m = monatVerschoben(m, 1)) summe += betragImMonat(budget, m);
  return summe;
}

/**
 * Was das Budget in dieser Phase bis Ende `monat` getragen hat, POSITIV (eine Erstattung senkt
 * es). Gezählt ab ihrem ersten Tag: was davor auf seiner Kategorie lag, hat es nicht aus dem
 * Angesammelten getragen.
 */
function entnommen(p: Sammelphase, entnahmen: readonly Budgetentnahme[], monat: string): Cent {
  const bis = ersterTag(monatVerschoben(monat, 1));
  return -entnahmen.filter((e) => e.datum >= p.abTag && e.datum < bis).reduce((s, e) => s + e.betrag, 0) || 0;
}

/**
 * Der Stand am Tag `am`: was bis zum laufenden Monat dazukam (und zum Start schon da war),
 * minus was bis zum Ende dieses Monats abging. Der Betrag des laufenden Monats zählt mit — er
 * steht am Ersten zur Verfügung. Negativ heisst überzogen; 0, wo das Budget nicht sammelt.
 *
 * Beispiel: 100 je Monat ab Januar, Ausgaben 250 im Mai und 400 im Juli, am 20.07.:
 * 700 − 650 = 50.
 */
export function uebertragStand(budget: Budget, entnahmen: readonly Budgetentnahme[], am: string): Cent {
  const monat = monatVon(am);
  const p = phaseIm(budget, monat);
  if (!p) return 0;
  // Vor dem Start gibt es das Mitgebrachte im Budget noch nicht.
  const anfang = monat < monatVon(p.abTag) ? 0 : p.anfang;
  return anfang + zugefuehrt(budget, p, monat) - entnommen(p, entnahmen, monat);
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
    .filter((b) => artIm(b, monatVon(am)) === "uebertrag" && b.kontoId)
    .map((b) => ({ id: b.id, kontoId: b.kontoId as string, betrag: Math.max(0, uebertragStand(b, entnahmen.get(b.id) ?? [], am)) }));
}

/**
 * Was das Budget in `monat` KOSTET, positiv — die max-Regel aus dem Kopf dieser Datei, je
 * Phase. Das Mitgebrachte steht auf beiden Seiten der Differenz: es kostet keinen Monat, und
 * was daraus bezahlt wird, auch nicht. 0 in einem Monat, in dem es monatlich ist — dort
 * kostet es, was ausgegeben wurde.
 *
 * Beispiel wie oben: der Juli kostet max(700, 650) − max(600, 250) = 100.
 */
export function uebertragKosten(budget: Budget, entnahmen: readonly Budgetentnahme[], monat: string): Cent {
  const p = phaseIm(budget, monat);
  if (!p) return 0;
  const kostenBis = (m: string) => Math.max(p.anfang + zugefuehrt(budget, p, m), entnommen(p, entnahmen, m));
  return kostenBis(monat) - kostenBis(monatVerschoben(monat, -1)) || 0;
}

/**
 * Das Budget Monat für Monat in [`vonMonat`, `bisMonat`]: Übertrag aus dem Vormonat, plus
 * der Betrag dieses Monats, minus was es getragen hat, ergibt den Rest — dieselbe Form
 * wie beim monatlichen Budget (`Fortschreibungsmonat`), nur dass der Übertrag hier nicht
 * null ist. Der Rest eines Monats ist der Stand an seinem letzten Tag (`uebertragStand`). Was
 * zum Start mitgebracht wurde, ist der Übertrag des ersten Monats.
 *
 * Zeilen gibt es nur für Monate, in denen es sammelt: vor dem ersten war es noch nicht da, und
 * die monatlichen schreibt `budgetFortschreibung`.
 */
export function uebertragFortschreibung(
  budget: Budget,
  entnahmen: readonly Budgetentnahme[],
  vonMonat: string,
  bisMonat: string,
): Fortschreibungsmonat[] {
  const raus: Fortschreibungsmonat[] = [];
  for (let m = vonMonat; m <= bisMonat; m = monatVerschoben(m, 1)) {
    const p = phaseIm(budget, m);
    if (!p?.abTag) continue;
    const erster = monatVon(p.abTag);
    if (m < erster) continue;
    const vormonat = monatVerschoben(m, -1);
    const bisher = entnommen(p, entnahmen, vormonat);
    const uebertrag = p.anfang + zugefuehrt(budget, p, vormonat) - bisher;
    const zufuehrung = uebertragZufuehrungIm(budget, m);
    const verbraucht = entnommen(p, entnahmen, m) - bisher;
    const verfuegbar = uebertrag + zufuehrung;
    // Im Monat des Starts zählt erst ab seinem Tag — dasselbe Fenster wie `verbraucht`.
    const von = m === erster ? p.abTag : ersterTag(m);
    const bis = ersterTag(monatVerschoben(m, 1));
    // Die Stufe braucht ihren Grund daneben — aber nicht im ersten Monat: der Sprung von
    // „noch nicht da" auf den ersten Betrag ist sein Anfang, keine Änderung.
    const zuvor = m > erster ? raus[raus.length - 1]?.zufuehrung : undefined;
    raus.push({
      monat: m,
      von,
      bis,
      uebertrag,
      zufuehrung,
      verfuegbar,
      verbraucht,
      // Was im Monat zurückkam — dieselben Entnahmen und dasselbe Fenster, nach der Richtung geteilt.
      zurueck: rueckfluss(entnahmen.filter((e) => e.datum >= von && e.datum < bis).map((e) => e.betrag)),
      rest: verfuegbar - verbraucht,
      ...(zuvor != null && zuvor !== zufuehrung ? { zufuehrungVorher: zuvor } : {}),
    });
  }
  return raus;
}
