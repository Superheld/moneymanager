// Was auf einem Konto wirklich frei ist — mit jedem Abzug einzeln.
//
// Die Regel (entschieden vom Eigentümer, 2026-12-23):
//
//     frei = Kontostand
//          − zurückgelegtes Geld (Rücklagen, angesammelte Budgets mit Übertrag)
//          − was aus Verträgen bis zum Monatsende noch abgeht
//          − was in monatlichen Budgets bis zum Monatsende noch offen ist
//
// Beispiel: 2.000 auf dem Konto, 500 Rücklage, 700 offene Verträge, 300 offenes Budget —
// frei sind 500. Frei darf negativ sein: dann ist mehr verplant, als da ist.
//
// **Die Probe auf jede Kante: eine erwartete Zahlung zu buchen ändert `frei` nicht.** Vorher
// ist sie ein Abzug, nachher fehlt sie im Stand. Springt die Zahl, war etwas doppelt oder
// gar nicht abgezogen. Daraus folgt, was keinen Sonderfall braucht:
//
//   • Ein Vertrag in einer Budgetkategorie: beides geht ab. Vertragsraten zählen nie gegen
//     ein Budget (Kopf von `budgets/budget.ts`), der Budgetrest ist also Geld NEBEN der Rate.
//     Für ein Budget mit Übertrag gilt dasselbe.
//   • Eine Vormerkung für eine Vertragsrate: die Vormerkung geht ab, die Fälligkeit gilt als
//     erledigt (`erledigteFaelligkeiten`).
//
// **Nichts davon wird hier neu gerechnet:** Stand und Zurückgelegtes kommen aus der
// Kontobelegung, offene Fälligkeiten aus `vertraege/offeneFaelligkeiten.ts`, der Budgetrest
// aus `budgetStand`. Mit der Liquiditätsvorschau (`liquiditaet.ts`) teilt die Rechnung
// Stand, Fälligkeiten und Umgang mit Vormerkungen. Wo sie abweicht, ist es gewollt:
//
//   • **Zurückgelegtes geht hier ab, dort nicht.** Die Vorschau fragt, ob das Konto ins
//     Minus läuft, und Zurückgelegtes liegt darauf. Hier wird gefragt, was keinem gehört.
//   • **Eingänge zählen hier nicht, dort schon** — auch eine vorgemerkte Gutschrift nicht,
//     die dort im Startwert steckt. Ausgeben kann man erst, was da ist. Sie kommen als
//     eigene Angabe heraus.
//   • **Ein monatliches Budget misst hier MIT den Rücklagen** (`Zustaendigkeitssicht`), dort
//     ohne. Ein Kauf, den eine Rücklage trägt, senkt den Stand und ihren Anspruch; senkte er
//     zusätzlich den Rest des Budgets darüber, stiege `frei` durch eine Ausgabe.
//   • **Der ganze Budgetrest geht ab**, nicht tageweise: gefragt ist das Monatsende.
//
// **Eine Grenze, die beide teilen:** eine vorgemerkte Kartenzahlung ohne Vertrag geht ab,
// der Rest ihres Budgets sinkt aber erst mit der Buchung — die Vormerkung trägt keine
// Kategorie. Bis dahin steht `frei` um sie zu tief; geraten wird nicht.
//
// **Liegt direkt in `src/core/`**, weil hier Konto, Verträge, Rücklagen und Budgets
// zusammenkommen und keiner der Bereiche alle anderen kennt.

import { parseIso, tageImMonat, toIso } from "./basis/datum";
import type { Cent } from "./basis/geld";
import type { Zahlungsregel } from "./basis/zahlungsregel";
import type { IstBuchung } from "./buchung/istbuchung";
import { artIm, budgetStand } from "./budgets/budget";
import { uebertragStand, uebertragZufuehrungIm } from "./budgets/uebertrag";
import type { Kontobelegung } from "./konten/kontobelegung";
import { istAktiv, istLiquide, type Zahlungskonto } from "./konten/konto";
import type { Vormerkung } from "./konten/vormerkung";
import { anspruchAm, type Ruecklage } from "./ruecklagen/ruecklage";
import { erledigteFaelligkeiten, offeneFaelligkeiten, vertragFuerVormerkung } from "./vertraege/offeneFaelligkeiten";
import type { Vertragserkennung } from "./vertraege/vertragZuordnung";
import { ruecklagenEntnahmenAus, uebertragEntnahmenAus, type Zustaendigkeitssicht } from "./zustaendigkeit";

/** Die Gruppen in der Reihenfolge, in der sie abgezogen werden. */
export const ABZUGSARTEN = ["zurueckgelegt", "vertraege", "umbuchungen", "vorgemerkt", "budgets"] as const;

/**
 * `zurueckgelegt`: Rücklagen und Budgets mit Übertrag. `vertraege`: was noch abgeht.
 * `umbuchungen`: geplante auf ein anderes eigenes Konto. `vorgemerkt`: was die Bank schon
 * kennt und kein Vertrag erklärt. `budgets`: der offene Rest der monatlichen.
 */
export type Abzugsart = (typeof ABZUGSARTEN)[number];

/** Ein einzelner Abzug. */
export interface Abzugsposten {
  /** Woher er kommt; `id` ist die Id genau dieser Sache. */
  readonly quelle: "ruecklage" | "budget" | "vertrag" | "vormerkung";
  readonly id: string;
  readonly bezeichnung: string;
  /** POSITIV: um so viel sinkt, was frei ist. */
  readonly betrag: Cent;
  /** Der Tag, an dem er abgeht; bei einer überfälligen Rate heute. Fehlt ohne Termin. */
  readonly datum?: string;
  readonly ueberfaelligSeit?: string;
  /** Die Bank kennt die Zahlung schon; Betrag und Tag sind dann ihre. */
  readonly vorgemerkt?: true;
  /** Nur bei einer geplanten Umbuchung: wohin. */
  readonly gegenkontoId?: string;
}

export interface Abzugsgruppe {
  readonly art: Abzugsart;
  readonly summe: Cent;
  readonly posten: readonly Abzugsposten[];
}

/** Was bis zum Monatsende noch hereinkommen soll. Zählt nicht zu `frei`. */
export interface ErwarteterEingang {
  readonly quelle: "vertrag" | "vormerkung";
  readonly id: string;
  readonly bezeichnung: string;
  readonly betrag: Cent;
  readonly datum?: string;
  readonly ueberfaelligSeit?: string;
  readonly vorgemerkt?: true;
  /** Nur bei einer Umbuchung: von welchem eigenen Konto — sie ist keine Einnahme. */
  readonly vonKontoId?: string;
  /** Nur bei einer Umbuchung: der Teil, der in `unterwegs` steckt. */
  readonly angerechnet?: Cent;
}

/** frei = stand − Σ `gruppen` + `unterwegs`. */
export interface FreiesGeld {
  readonly kontoId: string;
  readonly bezeichnung: string;
  readonly liquide: boolean;
  /** Der gebuchte Stand — Vormerkungen sind noch nicht darin, sie sind Posten. */
  readonly stand: Cent;
  /** Nur Gruppen mit Posten, in der Reihenfolge von `ABZUGSARTEN`. */
  readonly gruppen: readonly Abzugsgruppe[];
  /**
   * Der Betrag dieses Monats eines Budgets mit Übertrag, dessen Umbuchung hierher noch
   * aussteht (`unterwegsAnrechnen`). 0 im Normalfall.
   */
  readonly unterwegs: Cent;
  readonly frei: Cent;
  readonly erwartet: readonly ErwarteterEingang[];
}

/** Ein Posten, der von keinem geführten Konto abgeht — und deshalb in keinem `frei` steckt. */
export interface PostenOhneKonto extends Abzugsposten {
  readonly art: Abzugsart;
}

/** Alle liquiden, geführten Konten zusammen. */
export interface FreiesGeldSumme {
  readonly stand: Cent;
  readonly gruppen: readonly { readonly art: Abzugsart; readonly summe: Cent }[];
  readonly unterwegs: Cent;
  /**
   * Geplante Umbuchungen zwischen zwei dieser Konten. Sie stehen beim abgebenden als Abzug
   * und kommen beim anderen erst an; für beide zusammen geht nichts weg.
   */
  readonly umbuchungenDazwischen: Cent;
  /** stand − Σ `gruppen` + `unterwegs` + `umbuchungenDazwischen`. */
  readonly frei: Cent;
  /** Erwartete Einnahmen, ohne Umbuchungen. Nicht in `frei`. */
  readonly erwarteteEinnahmen: Cent;
}

export interface FreiJeKonto {
  /** Der letzte Tag, der mitzählt: das Ende des laufenden Monats. */
  readonly bis: string;
  /** Jedes geführte Konto, auch die nicht liquiden. */
  readonly konten: readonly FreiesGeld[];
  readonly summe: FreiesGeldSumme;
  /** Was kein Konto nennt oder eines, das nicht mehr geführt wird. */
  readonly ohneKonto: readonly PostenOhneKonto[];
}

export interface FreiJeKontoEingabe {
  readonly konten: readonly Zahlungskonto[];
  readonly buchungen: readonly IstBuchung[];
  /** Stand und Ansprüche je Konto — aus derselben Belegung wie jede andere Anzeige. */
  readonly belegung: ReadonlyMap<string, Kontobelegung>;
  /** Die laufenden Rücklagen. */
  readonly ruecklagen: readonly Ruecklage[];
  /** MIT den Rücklagen, siehe Kopf. */
  readonly sicht: Zustaendigkeitssicht;
  readonly regeln: readonly Zahlungsregel[];
  readonly vertragJeBuchung: ReadonlyMap<string, string>;
  readonly vormerkungen: readonly Vormerkung[];
  readonly erkennungen: readonly Vertragserkennung[];
  /** Wie Rücklagen und Budgets heissen, je Id. */
  readonly namen: ReadonlyMap<string, string>;
  readonly heute: string;
}

type Abzug = PostenOhneKonto & { readonly kontoId?: string };
type Eingang = ErwarteterEingang & { readonly kontoId?: string };

const summeVon = (posten: readonly { readonly betrag: Cent }[]): Cent => posten.reduce((s, p) => s + p.betrag, 0);

/** Rücklagen und Budgets mit Übertrag: die Ansprüche der Belegung, dazu die ohne Konto. */
function zurueckgelegt(e: FreiJeKontoEingabe): Abzug[] {
  const ruecklagen = new Set(e.ruecklagen.map((r) => r.id));
  const posten = (id: string, betrag: Cent, kontoId?: string): Abzug => ({
    art: "zurueckgelegt",
    quelle: ruecklagen.has(id) ? "ruecklage" : "budget",
    id,
    bezeichnung: e.namen.get(id) ?? "?",
    betrag,
    kontoId,
  });
  const mitKonto = [...e.belegung.values()].flatMap((b) => b.posten.map((p) => posten(p.id, p.betrag, b.kontoId)));

  // Die Belegung kennt nur Ansprüche auf ein Konto. Der Rest wird hier mit denselben
  // Funktionen gemessen, damit er genannt werden kann statt zu fehlen.
  const bestand = { entnahmen: ruecklagenEntnahmenAus(e.sicht), abschluesse: e.sicht.ausbuchungen ?? [] };
  const entnahmen = uebertragEntnahmenAus(e.sicht);
  return [
    ...mitKonto,
    ...e.ruecklagen.filter((r) => !r.kontoId).map((r) => posten(r.id, anspruchAm(r, e.heute, bestand))),
    ...e.sicht.budgets
      .filter((b) => artIm(b, e.heute.slice(0, 7)) === "uebertrag" && !b.kontoId)
      .map((b) => posten(b.id, uebertragStand(b, entnahmen.get(b.id) ?? [], e.heute))),
  ];
}

/** Der offene Rest der monatlichen Budgets; ein überzogenes hat keinen. */
function offeneBudgets(e: FreiJeKontoEingabe): Abzug[] {
  return e.sicht.budgets
    .filter((b) => artIm(b, e.heute.slice(0, 7)) === "monatlich")
    .map((b): Abzug => ({
      art: "budgets",
      quelle: "budget",
      id: b.id,
      bezeichnung: e.namen.get(b.id) ?? "?",
      betrag: Math.max(0, budgetStand(e.sicht, b, e.heute).rest),
      kontoId: b.kontoId,
    }));
}

/** Die offenen Fälligkeiten bis `bis`, getrennt nach Abgang und Eingang. */
function faelligkeiten(e: FreiJeKontoEingabe, gefuehrt: ReadonlySet<string>, bis: string): { ab: Abzug[]; zu: Eingang[] } {
  const erledigt = erledigteFaelligkeiten(e);
  const ab: Abzug[] = [];
  const zu: Eingang[] = [];
  for (const r of e.regeln) {
    const umbuchung = r.charakter === "Umschichtung";
    // Ein Monat ab heute reicht immer bis über das Monatsende.
    for (const p of offeneFaelligkeiten(r, e.heute, 1, erledigt.get(r.id))) {
      if (p.datum > bis) continue;
      const kopf = {
        quelle: "vertrag" as const,
        id: r.vertragId ?? r.id,
        bezeichnung: p.bezeichnung,
        betrag: Math.abs(p.betrag),
        datum: p.datum,
        ...(p.ueberfaelligSeit ? { ueberfaelligSeit: p.ueberfaelligSeit } : {}),
      };
      if (p.betrag >= 0) {
        zu.push({ ...kopf, kontoId: r.kontoId });
        continue;
      }
      ab.push({
        ...kopf,
        art: umbuchung ? "umbuchungen" : "vertraege",
        kontoId: r.kontoId,
        ...(umbuchung && r.gegenkontoId ? { gegenkontoId: r.gegenkontoId } : {}),
      });
      // Von einem Konto, das niemand mehr führt, kommt nichts mehr an.
      if (umbuchung && r.gegenkontoId && r.kontoId && gefuehrt.has(r.kontoId)) {
        zu.push({ ...kopf, kontoId: r.gegenkontoId, vonKontoId: r.kontoId });
      }
    }
  }
  return { ab, zu };
}

/**
 * Die Vormerkungen, jede ab sofort und ohne Blick auf ihren Tag — wie in der
 * Liquiditätsvorschau. Erkennt ein Vertrag sie, steht sie bei den Verträgen und trägt
 * seinen Namen; sonst für sich.
 *
 * Eine vorgemerkte Umbuchung gibt dem Zielkonto KEINEN erwarteten Eingang: dort kann sie
 * schon gebucht sein, während die abgebende Bank sie noch vormerkt, und dann zählte
 * dasselbe Geld zweimal. Bis zur Buchung stehen Zielkonto und Summe lieber zu tief.
 */
function vorgemerktes(e: FreiJeKontoEingabe): { ab: Abzug[]; zu: Eingang[] } {
  const ab: Abzug[] = [];
  const zu: Eingang[] = [];
  for (const v of e.vormerkungen) {
    // Die Bank bucht diese Zeile nicht (`vormerkungslast`).
    if (v.buchungsstand === "INFO") continue;
    const vertragId = vertragFuerVormerkung(e.erkennungen, v, e.heute, e);
    const regel = vertragId ? e.regeln.find((r) => r.vertragId === vertragId) : undefined;
    const kopf = {
      quelle: regel ? ("vertrag" as const) : ("vormerkung" as const),
      id: regel?.vertragId ?? v.id,
      bezeichnung: regel?.bezeichnung ?? (v.gegenpartei.trim() || v.verwendungszweck.trim()),
      betrag: Math.abs(v.betrag),
      vorgemerkt: true as const,
      kontoId: v.zahlungskontoId,
      ...(v.datum ? { datum: v.datum } : {}),
    };
    if (v.betrag > 0) zu.push(kopf);
    else if (!regel) ab.push({ ...kopf, art: "vorgemerkt" });
    else if (regel.charakter !== "Umschichtung") ab.push({ ...kopf, art: "vertraege" });
    else ab.push({ ...kopf, art: "umbuchungen", ...(regel.gegenkontoId ? { gegenkontoId: regel.gegenkontoId } : {}) });
  }
  return { ab, zu };
}

/**
 * Rechnet ausstehende Umbuchungen auf den Betrag dieses Monats der Budgets mit Übertrag an.
 *
 * Ein solches Budget beansprucht seinen Monatsbetrag ab dem Ersten (`uebertragStand`), das
 * Geld dafür kommt aber oft erst später per Umbuchung. Bis dahin stünde derselbe Betrag
 * zweimal als Abzug da: beim abgebenden Konto als Abgang und hier als Anspruch auf Geld,
 * das noch nicht da ist. Angerechnet wird höchstens der Betrag dieses Monats, und nie mehr
 * als das Budget beansprucht.
 *
 * Rücklagen brauchen das nicht: sie beanspruchen nur die Raten bis zum Vormonat. Und
 * Einnahmen werden nie angerechnet, nur eigenes Geld, das schon auf einem anderen Konto liegt.
 */
function unterwegsAnrechnen(e: FreiJeKontoEingabe, abzuege: readonly Abzug[], eingaenge: readonly Eingang[]): ErwarteterEingang[] {
  const monat = e.heute.slice(0, 7);
  const zufuehrung = new Map(e.sicht.budgets.map((b) => [b.id, uebertragZufuehrungIm(b, monat)]));
  let offen = abzuege
    .filter((a) => a.art === "zurueckgelegt" && a.quelle === "budget")
    .reduce((s, a) => s + Math.min(a.betrag, zufuehrung.get(a.id) ?? 0), 0);
  return eingaenge.map(({ kontoId: _, ...x }) => {
    const angerechnet = x.vonKontoId ? Math.min(offen, x.betrag) : 0;
    offen -= angerechnet;
    return angerechnet > 0 ? { ...x, angerechnet } : x;
  });
}

function gruppieren(abzuege: readonly Abzug[]): Abzugsgruppe[] {
  return ABZUGSARTEN.flatMap((art) => {
    const posten = nachTermin(abzuege.filter((a) => a.art === art).map(({ art: _a, kontoId: _k, ...p }) => p));
    return posten.length > 0 ? [{ art, summe: summeVon(posten), posten }] : [];
  });
}

/** Nach Termin, ohne Termin zuerst; bei Gleichstand nach Name, damit zwei Läufe gleich sind. */
function nachTermin<T extends { readonly datum?: string; readonly bezeichnung: string }>(posten: readonly T[]): T[] {
  return [...posten].sort((a, b) => (a.datum ?? "").localeCompare(b.datum ?? "") || a.bezeichnung.localeCompare(b.bezeichnung));
}

function summieren(konten: readonly FreiesGeld[]): FreiesGeldSumme {
  const dabei = new Set(konten.map((k) => k.kontoId));
  const gruppen = ABZUGSARTEN.flatMap((art) => {
    const summe = konten.reduce((s, k) => s + (k.gruppen.find((g) => g.art === art)?.summe ?? 0), 0);
    return summe > 0 ? [{ art, summe }] : [];
  });
  const eingaenge = konten.flatMap((k) => k.erwartet);
  // Der angerechnete Teil steckt schon im `frei` des Zielkontos.
  const umbuchungenDazwischen = eingaenge
    .filter((x) => x.vonKontoId && dabei.has(x.vonKontoId))
    .reduce((s, x) => s + x.betrag - (x.angerechnet ?? 0), 0);
  return {
    stand: konten.reduce((s, k) => s + k.stand, 0),
    gruppen,
    unterwegs: konten.reduce((s, k) => s + k.unterwegs, 0),
    umbuchungenDazwischen,
    frei: konten.reduce((s, k) => s + k.frei, 0) + umbuchungenDazwischen,
    erwarteteEinnahmen: summeVon(eingaenge.filter((x) => !x.vonKontoId)),
  };
}

/**
 * Was je geführtem Konto frei ist, bis zum Ende des Monats von `heute`.
 *
 * Stillgelegte Konten kommen nicht vor, aus demselben Grund wie in der
 * Liquiditätsvorschau: ausgeben kann man von ihnen nichts mehr. Was an einem hängt, steht
 * unter `ohneKonto` — sonst verschwände mit dem Konto auch die Rücklage darauf.
 */
export function freiJeKonto(e: FreiJeKontoEingabe): FreiJeKonto {
  const { y, m } = parseIso(e.heute);
  const bis = toIso({ y, m, d: tageImMonat(y, m) });
  const aktive = e.konten.filter(istAktiv);
  const gefuehrt = new Set(aktive.map((k) => k.id));

  const termine = faelligkeiten(e, gefuehrt, bis);
  const vorgemerkt = vorgemerktes(e);
  // Was null oder überzogen ist, ist kein Abzug.
  const abzuege = [...zurueckgelegt(e), ...termine.ab, ...vorgemerkt.ab, ...offeneBudgets(e)].filter((a) => a.betrag > 0);
  const eingaenge = [...termine.zu, ...vorgemerkt.zu];

  const konten = aktive.map((k): FreiesGeld => {
    const eigene = abzuege.filter((a) => a.kontoId === k.id);
    const stand = e.belegung.get(k.id)?.stand ?? 0;
    const gruppen = gruppieren(eigene);
    const erwartet = unterwegsAnrechnen(e, eigene, nachTermin(eingaenge.filter((x) => x.kontoId === k.id)));
    const unterwegs = erwartet.reduce((s, x) => s + (x.angerechnet ?? 0), 0);
    return {
      kontoId: k.id,
      bezeichnung: k.bezeichnung,
      liquide: istLiquide(k),
      stand,
      gruppen,
      unterwegs,
      frei: stand - summeVon(eigene) + unterwegs,
      erwartet,
    };
  });

  return {
    bis,
    konten,
    summe: summieren(konten.filter((k) => k.liquide)),
    ohneKonto: nachTermin(abzuege.filter((a) => !a.kontoId || !gefuehrt.has(a.kontoId)).map(({ kontoId: _, ...p }) => p)),
  };
}
