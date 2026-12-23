// Eine Rücklage als Folge von Zyklen — die Rechenbausteine für „eine Rücklage" (ADR-0006).
//
// Seit Paket 3 des Umbaus (Migration 80) rechnet die Ergebnisrechnung jede Rücklage über
// diese Bausteine. `topf.test.ts` hält fest, dass sie auf den Daten von davor DASSELBE
// ergeben wie die Rechnung von davor, und `src/umstellungsprobe.test.ts` prüft es Zahl
// für Zahl an ganzen Beständen. Von Migration 81 bis 90 rechnete hier auch die Rücklage,
// die weiterläuft; sie ist seit 90 ein Budget mit Übertrag und rechnet in
// `budgets/uebertrag.ts`.
//
// Das Bild dahinter: eine Rücklage legt Monat für Monat ihre Rate zurück und trägt die
// Ausgaben, die zu ihr gehören, bis der Nutzer sie abschliesst — danach beginnt sie bei
// null (oder endet). Jedes Stück zwischen zwei Abschlüssen ist ein ZYKLUS, und jeder Zyklus rechnet
// für sich:
//
//     Kosten bis M = max(Σ Raten bis M, Σ Entnahmen bis Ende M)
//
// die Regel des aufbauenden Budgets (bis Paket 3 `topfKosten` in `ergebnis.ts`), jetzt je Zyklus.
// Ausgenommen sind nur Zyklen, die vor der Umstellung mit einer verknüpften Buchung
// ausgebucht wurden: für die gilt die alte Regel weiter (`altabschlussKosten`), damit
// kein vergangener Monat anders kostet als vorher.

import { addMonate, addTage, parseIso, toIso } from "../basis/datum";
import type { Cent } from "../basis/geld";
import type { Fortschreibungsmonat } from "../fortschreibung";
import { hatGeschichte, ruecklagengruppe, zielGesamt, zielmonat, type Ruecklage, type Ruecklagenrate, type Ruecklagenzyklus } from "./ruecklage";
import { laufendeZielaenderungen, monatsabstand, zielDaVor, zielratenBis, type Zielaenderung, type Zielangaben } from "./zielplan";

/**
 * Eine Ausgabe, die eine Rücklage trägt — vorzeichenbehaftet wie die Buchung (Abfluss
 * negativ, eine Erstattung positiv). Welche Ausgaben das sind, entscheidet
 * `zustaendigkeit`; hier wird nur noch gezählt.
 */
export interface Ruecklagenentnahme {
  readonly datum: string;
  readonly betrag: Cent;
}

/**
 * Ein Zyklus: von einem Beginn bis zum Abschluss oder, beim laufenden, offen.
 *
 * Zwei Fenster, und sie sind absichtlich nicht dasselbe:
 *
 *   • RATEN zählen von Monat(beginn) bis Monat(ende) − 1. Die Rate des Abschlussmonats
 *     gehört dem neuen Zyklus — so rechnet heute `zyklusSoll`, und so beginnt der neue
 *     Zyklus am Abschlusstag mit der Rate seines ersten Monats.
 *   • ENTNAHMEN zählen von `entnahmenAb` bis einschliesslich `ende`. Der Kauf am Tag des
 *     Abschlusses gehört dem Zyklus, den er abschliesst; der neue beginnt deshalb erst am
 *     Tag DANACH zu entnehmen. Sonst stünde eine Ausgabe dieses Tages in beiden.
 */
export interface Zyklus {
  readonly ruecklageId: string;
  /**
   * Der erste Tag (ISO). Fehlt er, ist die Geschichte unbekannt (eine Ausbuchung von vor
   * Migration 76): der Zyklus kostet dann nichts und trägt nichts — erfunden wird nichts.
   */
  readonly beginn?: string;
  /** Der Tag des Abschlusses; fehlt beim laufenden Zyklus. */
  readonly ende?: string;
  /** Ab welchem Tag (einschliesslich) Entnahmen zu diesem Zyklus zählen. */
  readonly entnahmenAb?: string;
  readonly ziel?: Cent;
  readonly fristMonate?: number;
  /** Die Änderungen von Ziel und Endmonat in diesem Zyklus (`zielplan.ts`). */
  readonly zielaenderungen?: readonly Zielaenderung[];
  /** Die freien Raten; leer bei einem Zyklus mit Ziel. */
  readonly raten: readonly Ruecklagenrate[];
  /**
   * Womit er beginnt (`Ruecklage.anfangsbestand`): ein Bestand, den kein Monat gekostet
   * hat. `ratenBis` zählt ihn zu JEDEM Monat dazu, auch vor dem Beginn — so bleibt die
   * Rate jedes Monats der blosse Zuwachs, und die Kostenregel rechnet ihn von selbst als
   * schon da: max(Anfang + Raten, Entnahmen) wächst erst, wenn die Entnahmen ihn aufzehren.
   */
  readonly anfang?: Cent;
  /** Die Ausbuchung, die ihn abgeschlossen hat. */
  readonly abschlussId?: string;
  /**
   * Die Buchung, mit der er vor der Umstellung ausgebucht wurde. Ist sie gesetzt, rechnet
   * der Zyklus nach der alten Regel (`altabschlussKosten`) — Teil B des Entwurfs, Abschnitt 2.
   */
  readonly istbuchungId?: string;
}

const monatVon = (iso: string): string => iso.slice(0, 7);
const monatVerschoben = (monat: string, n: number): string =>
  monatVon(toIso(addMonate(parseIso(`${monat}-01`), n)));
const tagDanach = (iso: string): string => toIso(addTage(parseIso(iso), 1));
const spaeter = (a: string, b: string): string => (a > b ? a : b);

function zyklusHatZiel(z: Pick<Zyklus, "ziel" | "fristMonate">): boolean {
  return (z.ziel ?? 0) > 0 && (z.fristMonate ?? 0) > 0;
}

const angabenVon = (z: Zyklus): Zielangaben => ({
  beginn: monatVon(z.beginn as string),
  ziel: z.ziel as Cent,
  fristMonate: z.fristMonate as number,
  anfang: z.anfang,
  aenderungen: z.zielaenderungen,
});

/**
 * Die freien Raten des LAUFENDEN Zyklus. Solange die Reihe leer ist — bis die freie Rate
 * aus `rate` überführt ist —, gilt `rate` ab dem Monat von `beginn`. Genau das rechnet
 * heute `sollRuecklage`, und die Äquivalenz in den Tests hängt an dieser Rückfalllinie.
 */
function laufendeRaten(r: Ruecklage): readonly Ruecklagenrate[] {
  if (zyklusHatZiel({ ziel: r.ziel, fristMonate: r.fristMonate })) return [];
  if (r.raten && r.raten.length > 0) return r.raten;
  return (r.rate ?? 0) > 0 ? [{ abMonat: monatVon(r.beginn), betrag: r.rate as Cent }] : [];
}

/**
 * Die Zyklen einer Rücklage, ältester zuerst: einer je Abschluss und, solange sie nicht
 * beendet ist, der laufende.
 *
 * Ein abgeschlossener Zyklus nimmt Ziel, Frist und Rate aus dem, was der Abschluss
 * festgehalten hat (`Ruecklagenzyklus`). Fehlt dort die Rate bei einem freien Zyklus,
 * kommt sie aus der Reihe der Rücklage — die schreibt keine Änderung rückwirkend um, und
 * deshalb braucht ein künftiger Abschluss sie nicht mehr festzuhalten. Ebenso die Änderungen
 * des Ziels: eine gehört dem Zyklus, in dessen Monaten sie gilt; die Rate des Abschlussmonats
 * gehört schon dem nächsten.
 *
 * Beispiel: Ziel 1200 in 12 Monaten ab 01.01., abgeschlossen am 15.07. → Zyklus 1 mit
 * Raten Januar bis Juni; Zyklus 2 ab 15.07., offen.
 */
export function zyklen(r: Ruecklage, abschluesse: readonly Ruecklagenzyklus[]): Zyklus[] {
  const eigene = abschluesse
    .filter((a) => a.ruecklageId === r.id)
    .sort((a, b) => a.datum.localeCompare(b.datum) || a.id.localeCompare(b.id));

  const raus: Zyklus[] = [];
  let letztesEnde: string | undefined;
  for (const a of eigene) {
    raus.push(abgeschlossenerZyklus(a, r.raten ?? [], letztesEnde, r.zielaenderungen));
    letztesEnde = a.datum;
  }

  if (!r.beendetAm) {
    const mitZiel = zyklusHatZiel({ ziel: r.ziel, fristMonate: r.fristMonate });
    raus.push({
      ruecklageId: r.id,
      beginn: r.beginn,
      entnahmenAb: letztesEnde ? spaeter(r.beginn, tagDanach(letztesEnde)) : r.beginn,
      ziel: mitZiel ? r.ziel : undefined,
      fristMonate: mitZiel ? r.fristMonate : undefined,
      ...(mitZiel && r.zielaenderungen?.length ? { zielaenderungen: laufendeZielaenderungen(r) } : {}),
      raten: laufendeRaten(r),
      ...(r.anfangsbestand ? { anfang: r.anfangsbestand } : {}),
    });
  }
  return raus;
}

/**
 * Ein abgeschlossener Zyklus aus dem, was sein Abschluss festgehalten hat. `reihe` ist die
 * Ratenreihe der Rücklage — sie gilt, wo der Abschluss bei einem freien Zyklus keine Rate
 * festgehalten hat; `letztesEnde` der Abschluss davor, ab dessen Folgetag entnommen wird.
 */
export function abgeschlossenerZyklus(
  a: Ruecklagenzyklus,
  reihe: readonly Ruecklagenrate[] = [],
  letztesEnde?: string,
  zielaenderungen: readonly Zielaenderung[] = [],
): Zyklus {
  const bekannt = hatGeschichte(a);
  const mitZiel = zyklusHatZiel({ ziel: a.zyklusZiel, fristMonate: a.zyklusFrist });
  const raten: readonly Ruecklagenrate[] =
    !bekannt || mitZiel
      ? []
      : a.zyklusRate != null
        ? [{ abMonat: monatVon(a.zyklusBeginn as string), betrag: a.zyklusRate }]
        : reihe;
  return {
    ruecklageId: a.ruecklageId,
    beginn: bekannt ? a.zyklusBeginn : undefined,
    ende: a.datum,
    entnahmenAb: bekannt
      ? letztesEnde ? spaeter(a.zyklusBeginn as string, tagDanach(letztesEnde)) : a.zyklusBeginn
      : undefined,
    ziel: mitZiel ? a.zyklusZiel : undefined,
    fristMonate: mitZiel ? a.zyklusFrist : undefined,
    ...(bekannt && mitZiel && zielaenderungen.length > 0
      ? { zielaenderungen: zielaenderungen.filter((x) => x.abMonat > monatVon(a.zyklusBeginn as string) && x.abMonat < monatVon(a.datum)) }
      : {}),
    raten,
    ...(bekannt && a.zyklusAnfang ? { anfang: a.zyklusAnfang } : {}),
    abschlussId: a.id,
    istbuchungId: a.istbuchungId,
  };
}

/** Der letzte Monat, dessen Rate der Zyklus trägt — beim laufenden keiner. */
function letzterRatenmonat(z: Zyklus): string | undefined {
  return z.ende ? monatVerschoben(monatVon(z.ende), -1) : undefined;
}

/**
 * Der Betrag der Reihe in `monat`: die jüngste Rate, die nicht später gilt; davor 0 —
 * dieselbe Regel wie `betragImMonat` beim Budget.
 */
export function rateDerReihe(raten: readonly Ruecklagenrate[], monat: string): Cent {
  let treffer = 0;
  for (const v of raten) {
    if (v.abMonat > monat) break;
    treffer = v.betrag;
  }
  return treffer;
}

/**
 * Was der Zyklus bis einschliesslich `monat` (`YYYY-MM`) zurückgelegt hat — der laufende
 * Monat zählt mit, wie heute `budgetRahmen`.
 *
 * Mit Ziel nach `zielratenBis`, wie `sollRuecklage`. Frei aufsummiert über die
 * Reihe, nicht multipliziert, wie `budgetRahmen`: sonst rechnete eine geänderte Rate
 * rückwirkend in jeden Monat davor.
 *
 * Beispiel: 1200 in 12 Monaten ab Januar, Stand Juni → 600.
 */
export function ratenBis(z: Zyklus, monat: string): Cent {
  if (!z.beginn) return 0;
  // Der Anfangsbestand steht zu jedem Monat da, auch vor dem Beginn (`Zyklus.anfang`):
  // sonst wäre er die „Rate" des ersten Monats und kostete ihn.
  const anfang = z.anfang ?? 0;
  const letzter = letzterRatenmonat(z);
  const bis = letzter && letzter < monat ? letzter : monat;
  const erster = monatVon(z.beginn);
  if (bis < erster) return anfang;
  if (zyklusHatZiel(z)) return anfang + zielratenBis(angabenVon(z), bis);
  let summe = anfang;
  for (let m = erster; m <= bis; m = monatVerschoben(m, 1)) summe += rateDerReihe(z.raten, m);
  return summe;
}

/**
 * Die Rate des Zyklus in `monat`. Mit Ziel der Zuwachs des Gedeckelten — ist das Ziel
 * erreicht, ist sie 0. Beispiel: 1200 in 12 Monaten, März → 100.
 */
export function rateIm(z: Zyklus, monat: string): Cent {
  return ratenBis(z, monat) - ratenBis(z, monatVerschoben(monat, -1));
}

/**
 * Hat der Zyklus sein Ziel schon VOR `monat` voll zurückgelegt? Dann ist seine Rate in
 * diesem Monat null, und zwar aus diesem Grund — nicht, weil er noch nicht begonnen hat.
 * Gemessen an den Raten, nicht am Stand: eine Entnahme nimmt dem Zyklus Geld, aber sie
 * lässt ihn nicht wieder zurücklegen. Ohne Ziel (freie Rate) nie. Gefragt ist das Ziel, das in
 * `monat` gilt: ein später erhöhtes ändert daran nichts.
 *
 * Beispiel: 1200 in 12 Monaten ab Januar → im Dezember noch nicht (die letzte Rate
 * steht in diesem Monat), ab dem Januar danach ja.
 */
export function zielErreichtVor(z: Zyklus, monat: string): boolean {
  if (!z.beginn || !zyklusHatZiel(z)) return false;
  // Nach dem Abschluss wächst nichts mehr: dann zählt der Stand am Ende.
  const letzter = letzterRatenmonat(z);
  return zielDaVor(angabenVon(z), letzter && letzter < monat ? monatVerschoben(letzter, 1) : monat);
}

/**
 * Die Rate, mit der eine Rücklage einen Monat PLANT: bei einer freien Rate der Betrag der
 * Reihe in diesem Monat — auch vor dem Beginn, wie `betragImMonat` beim aufbauenden Budget,
 * dessen Planzeile im Monatsausblick sie übernommen hat —, mit Ziel die Rate des laufenden
 * Zyklus.
 */
export function planrateIm(r: Ruecklage, monat: string): Cent {
  const z = zyklen(r, []).find((x) => !x.ende);
  if (!z) return 0;
  return z.raten.length > 0 ? rateDerReihe(z.raten, monat) : rateIm(z, monat);
}

/** Liegt der Tag im Entnahmefenster des Zyklus (und vor `bisAusschliesslich`)? */
function imFenster(z: Zyklus, datum: string, bisAusschliesslich?: string): boolean {
  if (!z.entnahmenAb || datum < z.entnahmenAb) return false;
  if (z.ende && datum > z.ende) return false;
  return !bisAusschliesslich || datum < bisAusschliesslich;
}

/** Was der Zyklus vor `bisAusschliesslich` getragen hat, POSITIV (eine Erstattung senkt es). */
function entnommen(z: Zyklus, entnahmen: readonly Ruecklagenentnahme[], bisAusschliesslich?: string): Cent {
  return -entnahmen.filter((e) => imFenster(z, e.datum, bisAusschliesslich)).reduce((s, e) => s + e.betrag, 0) || 0;
}

const ersterTag = (monat: string) => `${monat}-01`;

/**
 * Was der Zyklus in `monat` KOSTET, positiv — die Regel des aufbauenden Budgets
 * (bis Paket 3 `topfKosten`), je Zyklus:
 *
 *     Kosten bis M = max(Raten bis M, Entnahmen bis Ende M)
 *
 * und der Monat kostet die Differenz zum Vormonat. Reicht der Zyklus, kostet der Monat die
 * Rate; wird er überzogen, die Rate plus das Ungedeckte; solange er danach im Minus
 * steht, nichts — das Loch war schon Kosten.
 *
 * Ein abgeschlossener Zyklus kostet nach seinem Ende nichts mehr: seine Raten wachsen
 * nicht weiter, und Entnahmen nach dem Abschlusstag gehören dem nächsten. Ist seine
 * Geschichte unbekannt, kostet er nie etwas.
 *
 * Beispiel, frei 100 je Monat ab Januar, Entnahmen 250 im Mai und 400 im Juli: der Juli
 * kostet max(700, 650) − max(600, 250) = 100.
 */
export function zyklusKosten(z: Zyklus, entnahmen: readonly Ruecklagenentnahme[], monat: string): Cent {
  if (!z.beginn) return 0;
  const vormonat = monatVerschoben(monat, -1);
  const kostenBis = (m: string) => Math.max(ratenBis(z, m), entnommen(z, entnahmen, ersterTag(monatVerschoben(m, 1))));
  return kostenBis(monat) - kostenBis(vormonat) || 0;
}

/**
 * Was ein Zyklus kostet, der VOR der Umstellung mit einer verknüpften Buchung ausgebucht
 * wurde — die Regel, die bis Paket 3 inline in `ergebnis.ts` stand, unverändert:
 *
 *   • jeder Monat seine Rate (`rateIm`),
 *   • dazu im Monat des KAUFS, was der Kauf über dem Angesparten am Abschlusstag liegt:
 *     max(0, Kauf − Raten bis Abschlussmonat − 1).
 *
 * Gemessen am Abschlusstag, gezählt im Kaufmonat — auch wenn der Kauf vor oder nach dem
 * Abschlussmonat liegt. Die max-Regel verschöbe das Ungedeckte in andere Monate, sobald
 * beides auseinanderliegt, und einen Kauf NACH dem Abschluss sogar in den neuen Zyklus.
 * Deshalb gilt sie für diese Zyklen nicht.
 *
 * `kauf` ist die verknüpfte Buchung, wenn die Einordnung sie als Entnahme führt — sonst
 * fehlt sie, und es bleibt bei den Raten. Eine Rückbuchung deckt nichts auf. Ohne
 * Geschichte kostet der Zyklus 0, und der Kauf gilt als gedeckt.
 */
export function altabschlussKosten(z: Zyklus, kauf: Ruecklagenentnahme | undefined, monat: string): Cent {
  if (!z.beginn) return 0;
  const rate = rateIm(z, monat);
  if (!kauf || monatVon(kauf.datum) !== monat || !z.ende) return rate;
  return rate + (altabschlussUngedeckt(z, -kauf.betrag) ?? 0);
}

/**
 * Was von einer Ausgabe (POSITIV) über dem lag, was der Zyklus am Abschlusstag angespart
 * hatte — die Regel, die die Geschichte als „ungedeckt" zeigt und die
 * `altabschlussKosten` im Kaufmonat kostet. EINE Stelle für beide: bis Paket 3 stand
 * sie zweimal da (`zyklusUngedeckt` und inline in `ergebnis.ts`).
 *
 * `null` ohne Geschichte — „weiss man nicht", und der Kauf gilt als gedeckt. Eine
 * Rückbuchung deckt nichts auf.
 */
export function altabschlussUngedeckt(z: Zyklus, ausgabe: Cent): Cent | null {
  if (!z.beginn || !z.ende) return null;
  const angespart = ratenBis(z, monatVerschoben(monatVon(z.ende), -1));
  return Math.max(0, Math.max(0, ausgabe) - angespart);
}

/** Was ein Zyklus in `monat` getragen hat, vorzeichenbehaftet — fehlt, wenn nichts. */
export function entnahmeIm(z: Zyklus, entnahmen: readonly Ruecklagenentnahme[], monat: string): Cent | undefined {
  const eigene = entnahmen.filter((e) => monatVon(e.datum) === monat && imFenster(z, e.datum));
  return eigene.length === 0 ? undefined : eigene.reduce((s, e) => s + e.betrag, 0) || 0;
}

/** Ein Zyklus und was er in einem Monat kostet — ein Posten der Ergebnisrechnung. */
export interface Zyklusposten {
  readonly zyklus: Zyklus;
  /** Die Rate des Monats, positiv. */
  readonly rate: Cent;
  /** Was der Monat kostet, positiv (nach der Regel, die für den Zyklus gilt). */
  readonly kosten: Cent;
}

/**
 * Rate und Kosten je Zyklus — die Posten, aus denen die Ergebnisrechnung ihre Zeile
 * „Rücklagen" baut. Je Zyklus EINE der beiden Regeln (siehe `ruecklagenKostenIm`).
 */
export function zyklenpostenIm(
  r: Ruecklage,
  abschluesse: readonly Ruecklagenzyklus[],
  entnahmen: readonly Ruecklagenentnahme[],
  monat: string,
  altkaeufe: ReadonlyMap<string, Ruecklagenentnahme> = new Map(),
): Zyklusposten[] {
  return zyklen(r, abschluesse).map((z) => ({
    zyklus: z,
    rate: rateIm(z, monat),
    kosten: z.istbuchungId ? altabschlussKosten(z, altkaeufe.get(z.istbuchungId), monat) : zyklusKosten(z, entnahmen, monat),
  }));
}

/**
 * Rate und Kosten einer Rücklage in `monat`, über alle ihre Zyklen.
 *
 * Je Zyklus EINE der beiden Regeln: hat ihn eine Ausbuchung mit verknüpfter Buchung
 * abgeschlossen, die alte (`altabschlussKosten`, der Kauf aus `altkaeufe`); sonst die
 * max-Regel (`zyklusKosten`) über `entnahmen`. Beides trifft nie im selben Zyklus
 * zusammen: alte Verknüpfungen gibt es nur in Zyklen, die vor der Umstellung
 * abgeschlossen waren.
 *
 * `entnahmen` sind die Ausgaben, die `zustaendigkeit` dieser Rücklage gibt; `altkaeufe`
 * die verknüpften Buchungen je Buchungs-ID, soweit die Einordnung sie als Entnahme führt.
 */
export function ruecklagenKostenIm(
  r: Ruecklage,
  abschluesse: readonly Ruecklagenzyklus[],
  entnahmen: readonly Ruecklagenentnahme[],
  monat: string,
  altkaeufe: ReadonlyMap<string, Ruecklagenentnahme> = new Map(),
): { readonly rate: Cent; readonly kosten: Cent } {
  let rate = 0;
  let kosten = 0;
  for (const p of zyklenpostenIm(r, abschluesse, entnahmen, monat, altkaeufe)) {
    rate += p.rate;
    kosten += p.kosten;
  }
  return { rate, kosten };
}

/**
 * Der Zyklus, in dem der Tag liegt — am Abschlusstag schon der neue.
 *
 * Liegt der Tag vor dem Beginn, aber im selben MONAT, gilt der Zyklus trotzdem: Raten
 * sind Monatsgrössen, und ein aufbauendes Budget mit Start am 17. hat heute am 1. schon
 * die Rate des Monats (`budgetStand`). Die Entnahmen begrenzt `entnahmenAb` weiter auf
 * den Tag.
 */
function zyklusAm(zs: readonly Zyklus[], am: string): Zyklus | undefined {
  for (let i = zs.length - 1; i >= 0; i--) {
    const z = zs[i];
    if (z.beginn && z.beginn <= am && (!z.ende || am <= z.ende)) return z;
  }
  return zs.find((z) => z.beginn && monatVon(z.beginn) === monatVon(am) && (!z.ende || am <= z.ende));
}

export interface Ruecklagenstand {
  /** Was im Zyklus bis dahin zurückgelegt wurde. */
  readonly raten: Cent;
  /** Was er bis dahin getragen hat, positiv. */
  readonly entnahmen: Cent;
  /** `raten − entnahmen`; darf negativ sein. */
  readonly stand: Cent;
}

/**
 * Der Stand einer Rücklage am Tag `am`, im Zyklus, in dem der Tag liegt. Er darf negativ
 * sein — wird mehr gebraucht, als da war, läuft sie ins Minus.
 *
 * Die Rate eines Monats zählt erst ab dem Folgemonat (`sollRuecklage`), Entnahmen bis
 * einschliesslich `am`. Ein Budget mit Übertrag zählt anders — der Betrag des laufenden
 * Monats steht dort am Ersten zur Verfügung (`budgets/uebertrag.ts`).
 *
 * Beispiel, frei 100 je Monat ab Januar, Entnahmen 250 im Mai und 400 im Juli, am 20.07.:
 * Raten 600, Entnahmen 650, Stand −50.
 */
export function ruecklagenstand(
  r: Ruecklage,
  abschluesse: readonly Ruecklagenzyklus[],
  entnahmen: readonly Ruecklagenentnahme[],
  am: string,
): Ruecklagenstand {
  const z = zyklusAm(zyklen(r, abschluesse), am);
  if (!z) return { raten: 0, entnahmen: 0, stand: 0 };
  const monat = monatVon(am);
  const raten = ratenBis(z, monatVerschoben(monat, -1));
  const weg = entnommen(z, entnahmen, tagDanach(am));
  return { raten, entnahmen: weg, stand: raten - weg };
}

/**
 * Eine Rücklage Monat für Monat: Übertrag aus dem Vormonat, plus was in diesem Monat
 * zurückgelegt wurde, minus was sie getragen hat, ergibt den Rest — in derselben Form wie
 * die Fortschreibung eines Budgets (`Fortschreibungsmonat`).
 *
 * Der Rest am Ende eines Monats ist der Stand am letzten Tag (`ruecklagenstand`): die
 * Rate eines Monats kommt erst im Folgemonat dazu. Was „in diesem Monat zurückgelegt" heisst, ist deshalb der Zuwachs dieses Stands
 * und nicht stur die Rate des Monats — sonst ginge der Rest nicht auf den Stand auf, der
 * daneben in der Liste steht.
 *
 * **Im Monat eines Abschlusses rechnen beide Zyklen mit** (seit Paket 5): der alte bringt
 * seinen Übertrag und was er bis zum Abschlusstag trug, der neue, was er danach trug; was
 * der alte am Abschlusstag noch hatte, steht als `abgeschlossen` da — positiv frei
 * geworden, negativ das Minus, mit dem er abgeschlossen wurde. So geht der Monat auf:
 * Übertrag + Zuführung − Verbrauch − abgeschlossen = Rest, und der Rest ist der Stand des
 * neuen Zyklus. Bis dahin fing die Reihe dort bei null an, und was der alte Zyklus in
 * diesem Monat noch trug, stand nur in seiner Ausbuchung — der Monat zeigte Buchungen,
 * die in keiner Zahl darüber vorkamen.
 *
 * Vor dem ersten Beginn gibt es keine Monate — wie beim aufbauenden Budget vor seinem Start.
 */
export function ruecklagenFortschreibung(
  r: Ruecklage,
  abschluesse: readonly Ruecklagenzyklus[],
  entnahmen: readonly Ruecklagenentnahme[],
  vonMonat: string,
  bisMonat: string,
): Fortschreibungsmonat[] {
  // Ein Zyklus ohne bekannte Geschichte trägt nichts und kostet nichts (`Zyklus.beginn`).
  const zs = zyklen(r, abschluesse).filter((z): z is Zyklus & { beginn: string } => !!z.beginn);
  if (zs.length === 0) return [];
  // Raten und Entnahmen eines Zyklus bis zum Ende von `m`, wie `ruecklagenstand`.
  // Ein abgeschlossener wächst nach seinem Ende nicht mehr (`ratenBis`, `imFenster`).
  const raten = (z: Zyklus, m: string) => ratenBis(z, monatVerschoben(m, -1));
  const weg = (z: Zyklus, m: string) => entnommen(z, entnahmen, ersterTag(monatVerschoben(m, 1)));
  // Ein Zyklus zählt in `m`, wenn er bis dahin begonnen hat und nicht vorher abgeschlossen ist.
  const zaehlt = (z: Zyklus & { beginn: string }, m: string) => monatVon(z.beginn) <= m && (!z.ende || monatVon(z.ende) >= m);

  const erster = monatVon(zs[0].beginn);
  const start = erster > vonMonat ? erster : vonMonat;
  const raus: Fortschreibungsmonat[] = [];
  let letzteZufuehrung: Cent | undefined;
  for (let m = start; m <= bisMonat; m = monatVerschoben(m, 1)) {
    const vormonat = monatVerschoben(m, -1);
    const hier = zs.filter((z) => zaehlt(z, m));
    let uebertrag = 0;
    let zufuehrung = 0;
    let verbraucht = 0;
    let abgeschlossen: Cent | undefined;
    for (const z of hier) {
      // Beginnt der Zyklus erst in diesem Monat, ist beides im Vormonat 0 — von selbst.
      uebertrag += raten(z, vormonat) - weg(z, vormonat);
      zufuehrung += raten(z, m) - raten(z, vormonat);
      verbraucht += weg(z, m) - weg(z, vormonat);
      if (z.ende && monatVon(z.ende) === m) abgeschlossen = (abgeschlossen ?? 0) + raten(z, m) - weg(z, m);
    }
    const verfuegbar = uebertrag + zufuehrung;
    // Im Monat, in dem die Rücklage beginnt, zählt erst ab ihrem Beginn — dasselbe Fenster,
    // über das `verbraucht` hier zählt. Hat ein früherer Zyklus den Monat schon getragen,
    // gilt der ganze Monat.
    const frueher = hier.some((z) => monatVon(z.beginn) < m);
    const beginnImMonat = hier.map((z) => z.beginn).filter((b) => monatVon(b) === m).sort()[0];
    const weiter = abgeschlossen == null && m > erster;
    raus.push({
      monat: m,
      von: !frueher && beginnImMonat ? beginnImMonat : ersterTag(m),
      bis: ersterTag(monatVerschoben(m, 1)),
      uebertrag,
      zufuehrung,
      verfuegbar,
      verbraucht,
      rest: verfuegbar - verbraucht - (abgeschlossen ?? 0),
      ...(abgeschlossen != null ? { abgeschlossen } : {}),
      ...(weiter && letzteZufuehrung != null && letzteZufuehrung !== zufuehrung ? { zufuehrungVorher: letzteZufuehrung } : {}),
    });
    letzteZufuehrung = zufuehrung;
  }
  return raus;
}

/** Was ein Zyklus am Tag seines Abschlusses hatte. */
export interface Abschlussstand {
  /** Was er angespart hat: die Raten bis zum Vormonat des Abschlusses. */
  readonly raten: Cent;
  /** Was er bis einschliesslich zum Abschlusstag getragen hat, positiv. */
  readonly entnahmen: Cent;
  /** `raten − entnahmen`; über null frei geworden, darunter das Minus. */
  readonly stand: Cent;
}

/**
 * Der Stand eines Zyklus am Tag `am` (beim abgeschlossenen sein Ende), gezählt nach der
 * Regel der abschliessenden Rücklage: Raten bis zum Vormonat — die des Abschlussmonats
 * gehört dem neuen Zyklus —, Entnahmen bis einschliesslich `am`. EINE Stelle für das
 * Abschliessen selbst und für die Geschichte, die danach zeigt, was frei geworden ist.
 */
export function abschlussstand(z: Zyklus, entnahmen: readonly Ruecklagenentnahme[], am = z.ende): Abschlussstand {
  if (!am || !z.beginn) return { raten: 0, entnahmen: 0, stand: 0 };
  const raten = ratenBis(z, monatVerschoben(monatVon(am), -1));
  const weg = entnommen(z, entnahmen, tagDanach(am));
  return { raten, entnahmen: weg, stand: raten - weg };
}

/**
 * Je Abschluss einer Rücklage (ID der Ausbuchung) der Stand am Abschlusstag — nur für
 * Zyklen mit bekannter Geschichte. Ob eine Ausbuchung ein Abschliessen war oder ein
 * Ausbuchen mit Kauf, entscheidet der Aufrufer; gerechnet wird hier für beide gleich.
 */
export function abschlussstaende(
  r: Ruecklage,
  abschluesse: readonly Ruecklagenzyklus[],
  entnahmen: readonly Ruecklagenentnahme[],
): Map<string, Abschlussstand> {
  const raus = new Map<string, Abschlussstand>();
  for (const z of zyklen(r, abschluesse)) {
    if (z.abschlussId && z.beginn) raus.set(z.abschlussId, abschlussstand(z, entnahmen));
  }
  return raus;
}

/**
 * Womit ein neuer Zyklus beginnt: mit dem neuen Ziel und der Frist, die zuletzt galt. Hat sich
 * das Ziel nie geändert, sind das `ziel` und `fristMonate`, wie sie dastehen.
 */
function neuesZielFuer(r: Ruecklage, neuesZiel: Cent | undefined): Pick<Ruecklage, "ziel" | "fristMonate"> {
  const bis = zielmonat(r);
  if (!bis || laufendeZielaenderungen(r).length === 0) return { ziel: neuesZiel ?? r.ziel, fristMonate: r.fristMonate };
  return { ziel: neuesZiel ?? zielGesamt(r), fristMonate: monatsabstand(monatVon(r.beginn), bis) };
}

/**
 * Was am Ersten von `monat` im laufenden Zyklus zurückgelegt ist, der Anfangsbestand
 * eingeschlossen; Ausgaben zählen nicht. So viel bleibt, wenn ab `monat` ein anderes Ziel gilt.
 */
export function zurueckgelegtVor(r: Ruecklage, monat: string): Cent {
  const laufend = zyklen(r, []).find((z) => !z.ende);
  return laufend ? ratenBis(laufend, monatVerschoben(monat, -1)) : 0;
}

export interface Abschluss {
  /** Was festzuhalten ist — ohne ID, die vergibt der Aufrufer (der Kern würfelt nicht). */
  readonly abschluss: Omit<Ruecklagenzyklus, "id" | "bezeichnung" | "kategorieId" | "istbuchungId">;
  /** Die Rücklage danach: neu begonnen oder beendet. */
  readonly ruecklage: Ruecklage;
  readonly raten: Cent;
  readonly entnahmen: Cent;
  /** Was übrig war, über null. */
  readonly rest: Cent;
  /**
   * Was auf dem Konto frei wird — derselbe Betrag wie `rest`, mit anderer Frage: der
   * Anspruch der Rücklage fällt um ihn. NUR zur Anzeige; die Ergebnisrechnung bekommt
   * dafür keinen Posten (Teil B, Abschnitt 1: ein Rest verbessert keinen Monat).
   */
  readonly frei: Cent;
  /** Was mehr gebraucht wurde, als da war. Hat seinen Monat schon gekostet. */
  readonly ungedeckt: Cent;
}

/**
 * Schliesst den laufenden Zyklus am Tag `am` ab.
 *
 * Gerechnet wird der Stand am Abschlusstag nach der Regel der abschliessenden Rücklage:
 * Raten bis zum Vormonat (die des Abschlussmonats gehört dem neuen Zyklus), Entnahmen bis
 * einschliesslich `am`. Was übrig ist, wird frei; ein Minus hat seinen Monat schon
 * gekostet, und beim Abschliessen passiert damit nichts weiter.
 *
 * `folge` entscheidet der Nutzer: `neu` beginnt am Abschlusstag von vorn (mit Ziel auf
 * Wunsch mit neuem Ziel), `ende` beendet die Rücklage.
 *
 * Die festgehaltene Rate (`zyklusRate`) steht nur da, solange die Reihe leer ist: mit
 * einer Reihe kommt die Rate eines abgeschlossenen Zyklus von dort (`zyklen`).
 *
 * Beispiel, frei 100 je Monat ab Januar, Entnahmen 450, abgeschlossen am 20.07.: Raten
 * Januar bis Juni 600, Rest 150 — frei. Mit Entnahmen 950 am 20.08.: Raten 700,
 * ungedeckt 250.
 */
export function abschliessen(
  r: Ruecklage,
  abschluesse: readonly Ruecklagenzyklus[],
  entnahmen: readonly Ruecklagenentnahme[],
  am: string,
  folge: "neu" | "ende",
  neuesZiel?: Cent,
): Abschluss {
  const laufend = zyklen(r, abschluesse).find((z) => !z.ende);
  const { raten, entnahmen: weg, stand } = laufend ? abschlussstand(laufend, entnahmen, am) : { raten: 0, entnahmen: 0, stand: 0 };
  const mitReihe = (r.raten?.length ?? 0) > 0;
  // Eine Änderung ab dem Abschlussmonat hat hier keine Rate mehr; im neuen Zyklus gälte sie
  // für ein Ziel, für das sie niemand eingetragen hat.
  const reihe = r.zielaenderungen ? { zielaenderungen: r.zielaenderungen.filter((a) => a.abMonat < monatVon(am)) } : {};
  return {
    abschluss: {
      ruecklageId: r.id,
      datum: am,
      zyklusBeginn: r.beginn,
      zyklusZiel: r.ziel,
      zyklusFrist: r.fristMonate,
      zyklusRate: mitReihe ? undefined : r.rate,
      zyklusAnfang: r.anfangsbestand,
      zyklusKaufBuchungId: ruecklagengruppe(r) === "wertverlust" ? r.kauf?.buchungId : undefined,
    },
    // Der Anfangsbestand gehörte dem Zyklus, der hier endet; der neue beginnt bei null.
    // Ebenso die Kauf-Buchung: sie steht jetzt am Abschluss, und die nächste Sache
    // bekommt ihre eigene.
    ruecklage:
      folge === "neu"
        ? { ...r, beginn: am, ...neuesZielFuer(r, neuesZiel), ...reihe, anfangsbestand: undefined, kauf: r.kauf ? { ...r.kauf, buchungId: undefined } : undefined }
        : { ...r, ...reihe, beendetAm: am },
    raten,
    entnahmen: weg,
    rest: Math.max(0, stand),
    frei: Math.max(0, stand),
    ungedeckt: Math.max(0, -stand),
  };
}
