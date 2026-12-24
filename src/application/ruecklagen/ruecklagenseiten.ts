// Die Seiten der Rücklagen: Stand, Details, Alle, das Blatt einer Rücklage und
// was das Formular „Neue Rücklage" anbietet. Je Seite ein Aufruf, und er trägt nur, was dort steht.
//
// Keine Zahl entsteht hier: Stand, Raten, Verlauf, Deckung und Fluss kommen aus denselben
// Funktionen wie im alten Bereich, am Konto und in der Ergebnisrechnung. Dass sie überall gleich
// sind, prüft `adapters/ruecklagenseiten.test.ts`.

import {
  addTage,
  getrageneBuchungen,
  istAktiv,
  istAltbestand,
  istRuecklagenkonto,
  monateZwischen,
  monatsRuecklageIm,
  parseIso,
  realerKontostand,
  ruecklagenDeckung,
  ruecklagenfluss,
  ruecklagenFortschreibung,
  ruecklagengruppe,
  ruecklagenstand,
  toIso,
  verlaufsfenster,
  wertverlustNeben,
  zielGesamt,
  zielmonat,
  zielreihe,
  zyklen,
  type Cent,
  type Fortschreibungsmonat,
  type IstBuchung,
  type Ruecklage,
  type Ruecklagenentnahme,
  type Ruecklagenrate,
  type Zielaenderung,
  type Zustaendigkeitssicht,
} from "../../core";
import { belegZuBuchung } from "../buchung/belegZuBuchung";
import { buchungsname } from "../buchung/buchungszeile";
import { kurzzeile, type Kurzzeile } from "../buchung/kurzzeile";
import { getrageneZeilen, jeBuchung, type GetrageneZeilen } from "../getrageneZeilen";
import { eindeutigeNamen } from "../kategorien/kategorienamen";
import { anspruchsbestandLaden, uebertragAnspruecheAus, type BudgetanspruchDeps } from "../kontobelegung";
import type { BelegeNachBuchung, RuecklagenAusbuchung, VertragRepository, ZahlungskontoRepository, ZahlungsregelRepository } from "../ports";
import { seitePruefen, type Seitenwahl } from "../seitenwahl";
import { ruecklagenGeschichte } from "./ruecklagensichten";
import { wartendeZuordnungen, type WartendeZuordnung } from "./wartendeZuordnungen";

/** So viele Monate zeigt ein Verlauf, der laufende eingeschlossen. */
const VERLAUF_MONATE = 6;
/** So viele wartende Buchungen stehen auf einmal da; ist eine zugeordnet, rückt die nächste nach. */
const WARTEND_HOECHSTENS = 6;
/** So viele Buchungen gibt eine Seite des Blatts höchstens her; so bleibt die Antwort unter der Grenze. */
export const RUECKLAGENSEITE_HOECHSTENS = 12;

const monatVon = (iso: string) => iso.slice(0, 7);
const tagNach = (iso: string) => toIso(addTage(parseIso(iso), 1));
const summe = <T>(liste: readonly T[], wert: (x: T) => Cent): Cent => liste.reduce((s, x) => s + wert(x), 0);

// ── Eine Rücklage in einer Liste ─────────────────────────────────────────────────────

/**
 * `ziel` und `frei` sind Sparziele mit Ziel und mit festem Betrag, `wertverlust` legt für den
 * Ersatz einer Sache zurück, `ausbuchen` ist der Altbestand, der noch mit einer Buchung
 * ausgebucht wird.
 */
export type Ruecklagenart = "ziel" | "frei" | "wertverlust" | "ausbuchen";

export interface Ruecklagenposten {
  readonly id: string;
  readonly name: string;
  readonly art: Ruecklagenart;
  /** Was heute da sein soll. Nie negativ; was mehr ausgegeben wurde, steht in `imMinus`. */
  readonly stand: Cent;
  readonly imMinus: Cent;
  /** Der Betrag dieses Monats; 0, sobald das Ziel erreicht ist. Vor dem Beginn der erste. */
  readonly jeMonat: Cent;
  /** „YYYY-MM", nur solange sie noch nicht begonnen hat. */
  readonly beginnt?: string;
  /** Alles, was am Ende zurückgelegt sein soll, und davon, was noch fehlt. */
  readonly ziel?: {
    readonly betrag: Cent;
    readonly fehlt: Cent;
    /** „YYYY-MM"; fehlt, wenn es erreicht ist. */
    readonly erreichtIm?: string;
  };
  /** Was seit dem Beginn hineinging, das schon Angesparte eingeschlossen. */
  readonly zurueckgelegt: Cent;
  /** Was seit dem Beginn herausging. Was fehlt, misst sich am Zurückgelegten, nicht am Stand. */
  readonly ausgegeben: Cent;
  readonly konto?: string;
}

type Bestand = Awaited<ReturnType<typeof anspruchsbestandLaden>>;

/** Was sie bis heute getragen hat; eine Buchung mit einem Tag nach heute zählt noch nicht. */
const entnahmenBis = (b: Bestand, r: Ruecklage, heute: string): readonly Ruecklagenentnahme[] =>
  (b.bestand.entnahmen?.get(r.id) ?? []).filter((e) => e.datum <= heute);

function artVon(r: Ruecklage): Ruecklagenart {
  if (ruecklagengruppe(r) === "wertverlust") return "wertverlust";
  if (istAltbestand(r)) return "ausbuchen";
  return zielGesamt(r) === undefined ? "frei" : "ziel";
}

function posten(b: Bestand, r: Ruecklage, kontoNamen: ReadonlyMap<string, string>, heute: string): Ruecklagenposten {
  const dieser = monatVon(heute);
  const beginn = monatVon(r.beginn);
  const s = ruecklagenstand(r, b.bestand.abschluesse ?? [], entnahmenBis(b, r, heute), heute);
  const ziel = zielGesamt(r);
  const fehlt = ziel === undefined ? 0 : Math.max(0, ziel - s.raten);
  const konto = r.kontoId && kontoNamen.get(r.kontoId);
  return {
    id: r.id,
    name: r.bezeichnung,
    art: artVon(r),
    stand: Math.max(0, s.stand),
    imMinus: Math.max(0, -s.stand),
    jeMonat: monatsRuecklageIm(r, beginn > dieser ? beginn : dieser),
    ...(beginn > dieser ? { beginnt: beginn } : {}),
    ...(ziel === undefined ? {} : { ziel: { betrag: ziel, fehlt, ...(fehlt > 0 ? { erreichtIm: zielmonat(r) } : {}) } }),
    zurueckgelegt: s.raten,
    ausgegeben: s.entnahmen,
    ...(konto ? { konto } : {}),
  };
}

// ── Der Stand ────────────────────────────────────────────────────────────────────────

/** Buchungen, bei denen offen ist, welche Rücklage sie trägt; bis dahin zählen sie als ungeplant. */
export interface Wartende {
  readonly treffer: number;
  /** Die jüngsten zuerst. */
  readonly zeilen: readonly WartendeZuordnung[];
}

export interface Ruecklagenseite {
  /** Σ `stand`. */
  readonly zurueckgelegt: Cent;
  /** Σ `jeMonat` derer, die begonnen haben. */
  readonly jeMonat: Cent;
  readonly ruecklagen: readonly Ruecklagenposten[];
  readonly wartend: Wartende;
}

export interface RuecklagenseitenDeps extends BudgetanspruchDeps {
  readonly kontoRepo: ZahlungskontoRepository;
  readonly vertragRepo: VertragRepository;
  readonly regelRepo: ZahlungsregelRepository;
  readonly umsatzRepo: BelegeNachBuchung;
}

async function laden(deps: RuecklagenseitenDeps) {
  const [b, konten] = await Promise.all([anspruchsbestandLaden(deps), deps.kontoRepo.alle()]);
  return { b, konten, kontoNamen: new Map(konten.map((k) => [k.id, k.bezeichnung])) };
}

/** Was wartet, mit dem Namen aus dem Beleg; gelesen werden nur die Belege der gezeigten. */
async function wartende(deps: RuecklagenseitenDeps, { b, konten }: Awaited<ReturnType<typeof laden>>, nur?: string): Promise<Wartende> {
  const { buchungen, kategorien } = b.sicht;
  const vertraege = await deps.vertragRepo.alle();
  const alle = wartendeZuordnungen({ ...b.ruecklagenbestand, buchungen, kategorien, budgets: b.budgets, konten, vertraege, zuordnungen: b.zuordnungen }, []).filter(
    (w) => !nur || w.ruecklagen.some((r) => r.id === nur),
  );
  const gezeigt = alle.slice(0, WARTEND_HOECHSTENS);
  const belege = belegZuBuchung(await deps.umsatzRepo.zuBuchungen(gezeigt.map((w) => w.buchungId)));
  const notizen = new Map(buchungen.map((x) => [x.id, x.notiz]));
  return { treffer: alle.length, zeilen: gezeigt.map((w) => ({ ...w, name: buchungsname(notizen.get(w.buchungId), belege.get(w.buchungId)) })) };
}

export async function ruecklagenseiteLaden(deps: RuecklagenseitenDeps, heute: string): Promise<Ruecklagenseite> {
  const l = await laden(deps);
  const ruecklagen = l.b.ruecklagenbestand.ruecklagen.map((r) => posten(l.b, r, l.kontoNamen, heute));
  return {
    zurueckgelegt: summe(ruecklagen, (r) => r.stand),
    jeMonat: summe(ruecklagen, (r) => (r.beginnt ? 0 : r.jeMonat)),
    ruecklagen,
    wartend: await wartende(deps, l),
  };
}

// ── Details: ein Jahr und einer seiner Monate ────────────────────────────────────────

export interface Ruecklagenjahr {
  /** Gab es nie eine Rücklage? */
  readonly leer: boolean;
  readonly jahr: number;
  readonly davor: boolean;
  readonly danach: boolean;
  /** Was in dem Jahr dazukam; im laufenden bis heute, in einem kommenden nach Plan. */
  readonly zurueckgelegt: Cent;
  /** Dasselbe je Monat, gerechnet ab dem ersten Monat, in dem überhaupt etwas dazukam. */
  readonly schnitt: Cent;
  /** Nur im laufenden Jahr: die beiden Summen gehen bis heute. */
  readonly bisHeute?: true;
  /** Zwölf, Januar zuerst: was am Monatsende zurückgelegt war. `kommt`: nach Plan, ohne neue Ausgaben. */
  readonly monate: readonly { readonly monat: string; readonly stand: Cent; readonly kommt?: true }[];
}

/** So weit reicht der Blick nach vorn, wie bei den Verträgen. */
const JAHRE_VORAUS = 1;

function jahrPruefen(jahr: number, heute: string): void {
  if (!Number.isInteger(jahr) || jahr < 1900 || jahr > Number(heute.slice(0, 4)) + JAHRE_VORAUS) throw new Error(`Ungültiges Jahr: ${jahr}`);
}

/** Jede Rücklage Monat für Monat, auch die beendeten in ihrer Zeit; kommende Monate nach Plan. */
function fortgeschrieben(b: Bestand, heute: string, von: string, bis: string): readonly { readonly r: Ruecklage; readonly monate: readonly Fortschreibungsmonat[] }[] {
  const { ruecklagen, beendete } = b.ruecklagenbestand;
  return [...ruecklagen, ...beendete].map((r) => ({ r, monate: ruecklagenFortschreibung(r, b.bestand.abschluesse ?? [], entnahmenBis(b, r, heute), von, bis) }));
}

export async function ruecklagenjahrLaden(deps: RuecklagenseitenDeps, jahr: number, heute: string): Promise<Ruecklagenjahr> {
  jahrPruefen(jahr, heute);
  const { b } = await laden(deps);
  const dieser = monatVon(heute);
  const dieses = Number(heute.slice(0, 4));
  const alle = fortgeschrieben(b, heute, `${jahr}-01`, `${jahr}-12`).flatMap((x) => x.monate);
  const monate = Array.from({ length: 12 }, (_, i) => {
    const monat = `${jahr}-${String(i + 1).padStart(2, "0")}`;
    const stand = summe(alle.filter((m) => m.monat === monat), (m) => Math.max(0, m.rest));
    return { monat, stand, ...(monat > dieser ? { kommt: true as const } : {}) };
  });
  const davor = fortgeschrieben(b, heute, "0001-01", `${jahr - 1}-12`).some((x) => x.monate.length > 0);
  const letzter = jahr === dieses ? dieser : `${jahr}-12`;
  const gezaehlt = alle.filter((m) => m.monat <= letzter);
  const zurueckgelegt = summe(gezaehlt, (m) => m.zufuehrung);
  // Der Betrag eines Monats ist am Ersten des nächsten da. Im allerersten kommt deshalb noch nichts
  // dazu; mitgezählt drückte er den Schnitt.
  const erster = davor ? `${jahr}-01` : gezaehlt.filter((m) => m.zufuehrung > 0).map((m) => m.monat).sort()[0];
  return {
    leer: b.ruecklagenbestand.ruecklagen.length + b.ruecklagenbestand.beendete.length === 0,
    jahr,
    davor,
    danach: jahr < dieses + JAHRE_VORAUS,
    zurueckgelegt,
    schnitt: erster ? Math.round(zurueckgelegt / (monateZwischen(`${erster}-01`, `${letzter}-01`) + 1)) : 0,
    ...(jahr === dieses ? { bisHeute: true as const } : {}),
    monate,
  };
}

/** Eine Rücklage in einem Monat. Was am Anfang da war + `dazu` − `ausgegeben` − `abgeschlossen` = Stand am Ende. */
export interface Ruecklagenmonatsposten extends Omit<Ruecklagenverlaufsmonat, "monat" | "danach"> {
  readonly id: string;
  readonly name: string;
  /** Was am Monatsende da war, heute im laufenden. Nie negativ; das Minus steht in `imMinus`. */
  readonly stand: Cent;
  readonly imMinus: Cent;
  /** Es gibt sie nicht mehr, also auch kein Blatt. */
  readonly beendet?: true;
  /** Was sie in dem Monat getragen hat, neueste zuerst. */
  readonly buchungen: readonly Kurzzeile[];
}

export interface Ruecklagenmonat {
  /** Ihre Stände ergeben die Säule des Monats. */
  readonly ruecklagen: readonly Ruecklagenmonatsposten[];
  /** Nur im laufenden Monat, bis heute; `offen` ist, was von `vorgesehen` noch nicht eingegangen ist. */
  readonly fluss?: Monatsfluss & { readonly offen: Cent };
}

interface Monatsfluss {
  /** Was zurückgelegt werden soll. */
  readonly vorgesehen: Cent;
  /** Was auf den Konten dafür eingegangen ist. */
  readonly eingegangen: Cent;
}

async function monatsfluss(deps: RuecklagenseitenDeps, { b, konten }: Awaited<ReturnType<typeof laden>>, heute: string): Promise<Monatsfluss> {
  const fluss = ruecklagenfluss(b.sicht.buchungen, konten, b.ruecklagenbestand.ruecklagen, await deps.regelRepo.alle(), `${monatVon(heute)}-01`, tagNach(heute));
  return { vorgesehen: fluss.bedarf, eingegangen: fluss.ist };
}

/** Was sie in dem Monat getragen hat, in denselben Fenstern, in denen ihr Verbrauch zählt. */
function getragenIm(b: Bestand, r: Ruecklage, monat: string, heute: string) {
  const zs = zyklen(r, b.bestand.abschluesse ?? []);
  const imZyklus = ({ datum }: IstBuchung) => zs.some((z) => z.entnahmenAb && datum >= z.entnahmenAb && (!z.ende || datum <= z.ende));
  return getrageneBuchungen(b.sicht, r.id, `${monat}-01`, tagNach(heute)).filter((p) => monatVon(p.buchung.datum) === monat && imZyklus(p.buchung));
}

export async function ruecklagenmonatLaden(deps: RuecklagenseitenDeps, monat: string, heute: string): Promise<Ruecklagenmonat> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monat)) throw new Error(`Ungültiger Monat: ${monat}`);
  jahrPruefen(Number(monat.slice(0, 4)), heute);
  const [l, ausbuchungen] = await Promise.all([laden(deps), deps.ruecklagenRepo.ausbuchungen()]);
  const { b } = l;
  const beendet = new Set(b.ruecklagenbestand.beendete.map((r) => r.id));
  const ausgebucht = geschichteAus(b, ausbuchungen).filter((z) => !z.abschluss && monatVon(z.datum) === monat);
  const zeilen = fortgeschrieben(b, heute, monat, monat).flatMap(({ r, monate: [m] }) => {
    // Nach ihrem Ende läuft die Reihe einer beendeten mit lauter Nullen weiter.
    if (!m || (beendet.has(r.id) && !m.uebertrag && !m.zufuehrung && !m.verbraucht && m.abgeschlossen === undefined)) return [];
    return [{ r, m, alt: m.abgeschlossen === undefined ? [] : ausgebucht.filter((z) => z.ruecklageId === r.id) }];
  });
  const getragen = zeilen.map(({ r, alt }) => [
    ...jeBuchung(getragenIm(b, r, monat, heute)),
    ...alt.flatMap(({ buchung, ausgabe }) => (buchung ? [{ buchung, betrag: ausgabe }] : [])),
  ]);
  const belege = belegZuBuchung(await deps.umsatzRepo.zuBuchungen(getragen.flat().map((g) => g.buchung.id)));
  const namen = new Map(b.sicht.kategorien.map((k) => [k.id, k.name]));
  const fluss = monat === monatVon(heute) ? await monatsfluss(deps, l, heute) : undefined;
  return {
    ruecklagen: zeilen.map(({ r, m, alt }, i) => {
      // Bei einer von früher steht das Ausgegebene an ihrer Ausbuchung, nicht im Verbrauch.
      const altweg = summe(alt, (z) => z.ausgabe);
      return {
        id: r.id,
        name: r.bezeichnung,
        stand: Math.max(0, m.rest),
        imMinus: Math.max(0, -m.rest),
        ...verlaufsmonat(r, { ...m, verbraucht: m.verbraucht + altweg, ...(m.abgeschlossen === undefined ? {} : { abgeschlossen: m.abgeschlossen - altweg }) }),
        ...(beendet.has(r.id) ? { beendet: true as const } : {}),
        buchungen: getragen[i]!.map((g) => ({ ...kurzzeile(g.buchung, belege.get(g.buchung.id), namen), betrag: -g.betrag })),
      };
    }),
    ...(fluss ? { fluss: { ...fluss, offen: Math.max(0, fluss.vorgesehen - fluss.eingegangen) } } : {}),
  };
}

// ── Alle: je Art ─────────────────────────────────────────────────────────────────────


/**
 * Die Seite „Alle" zeigt davon `gruppen` und `geschichte`. `zusammen` und `monat` liest nur noch
 * eine App von vor der Jahresansicht; solange die mit diesem Server spricht, bleibt die Form.
 */
export interface Ruecklagendetails {
  /** Je Art, was es davon gibt; eine Art ohne Rücklage fehlt. */
  readonly gruppen: readonly { readonly art: Ruecklagenart; readonly ruecklagen: readonly Ruecklagenposten[] }[];
  /**
   * Was alle zusammen am Ende jedes Monats zurückgelegt hatten, auch die inzwischen beendeten;
   * der letzte Monat ist der laufende bis heute.
   */
  readonly zusammen: readonly { readonly monat: string; readonly stand: Cent }[];
  /** Diesen Monat bis heute. */
  readonly monat: Monatsfluss;
  /** So viele Zeilen hat die Geschichte (`ruecklagengeschichteLaden`). */
  readonly geschichte: number;
}

const ARTEN: readonly Ruecklagenart[] = ["ziel", "frei", "wertverlust", "ausbuchen"];

export async function ruecklagendetailsLaden(deps: RuecklagenseitenDeps, heute: string): Promise<Ruecklagendetails> {
  const [l, ausbuchungen] = await Promise.all([laden(deps), deps.ruecklagenRepo.ausbuchungen()]);
  const { b, kontoNamen } = l;
  const alle = b.ruecklagenbestand.ruecklagen.map((r) => posten(b, r, kontoNamen, heute));
  const { vonMonat, bisMonat } = verlaufsfenster(heute, VERLAUF_MONATE);
  const je = new Map<string, Cent>();
  for (const { monate } of fortgeschrieben(b, heute, vonMonat, bisMonat)) {
    for (const m of monate) je.set(m.monat, (je.get(m.monat) ?? 0) + Math.max(0, m.rest));
  }
  return {
    gruppen: ARTEN.map((art) => ({ art, ruecklagen: alle.filter((r) => r.art === art) })).filter((g) => g.ruecklagen.length > 0),
    zusammen: [...je].map(([monat, stand]) => ({ monat, stand })).sort((x, y) => x.monat.localeCompare(y.monat)),
    monat: await monatsfluss(deps, l, heute),
    geschichte: geschichteAus(b, ausbuchungen).length,
  };
}

/** Ein Mal, dass eine Rücklage gebraucht oder abgeschlossen wurde, auch eine, die danach erledigt war. */
export interface Ruecklagenereignis {
  readonly id: string;
  readonly name: string;
  readonly datum: string;
  readonly ausgegeben: Cent;
  /** Fehlt, wenn es aus der Zeit stammt, in der das nicht festgehalten wurde. */
  readonly angespart?: Cent;
  /** Was mehr ausgegeben wurde, als da war. */
  readonly ungedeckt?: Cent;
  /** Was dabei auf dem Konto frei wurde. */
  readonly frei?: Cent;
  /** Danach war sie erledigt; sonst begann sie von vorn. */
  readonly beendet?: true;
  readonly buchung?: { readonly id: string; readonly name: string };
}

const geschichteAus = ({ bestand, sicht, ruecklagenbestand: { ruecklagen, beendete } }: Bestand, ausbuchungen: readonly RuecklagenAusbuchung[]) =>
  ruecklagenGeschichte(ausbuchungen, beendete, sicht.buchungen, [], { ruecklagen: [...ruecklagen, ...beendete], entnahmen: bestand.entnahmen ?? new Map() });

/** Die Geschichte aller Rücklagen, das jüngste zuerst. Es sind seltene Ereignisse, deshalb ohne Seiten. */
export async function ruecklagengeschichteLaden(deps: RuecklagenseitenDeps): Promise<readonly Ruecklagenereignis[]> {
  const zeilen = geschichteAus(...(await Promise.all([anspruchsbestandLaden(deps), deps.ruecklagenRepo.ausbuchungen()])));
  const belege = belegZuBuchung(await deps.umsatzRepo.zuBuchungen(zeilen.flatMap((z) => (z.buchung ? [z.buchung.id] : []))));
  return zeilen.map((z) => ({
    id: z.id,
    name: z.bezeichnung,
    datum: z.datum,
    ausgegeben: z.ausgabe,
    ...(z.angespart === null ? {} : { angespart: z.angespart }),
    ...(z.ungedeckt ? { ungedeckt: z.ungedeckt } : {}),
    ...(z.frei ? { frei: z.frei } : {}),
    ...(z.beendet ? { beendet: true as const } : {}),
    ...(z.buchung ? { buchung: { id: z.buchung.id, name: buchungsname(z.buchung.notiz, belege.get(z.buchung.id)) } } : {}),
  }));
}

// ── Das Blatt einer Rücklage ─────────────────────────────────────────────────────────

/** Ein Konto zur Wahl. */
export interface Ruecklagenkonto {
  readonly id: string;
  readonly name: string;
}

export interface Ruecklagenverlaufsmonat {
  readonly monat: string;
  /** Nur im ersten Monat: was da schon angespart war. */
  readonly schonDa?: Cent;
  readonly dazu: Cent;
  readonly ausgegeben: Cent;
  /** Nur im Monat, in dem sie abgeschlossen wurde: was dabei herausging (negativ: ein Minus). */
  readonly abgeschlossen?: Cent;
  readonly danach: Cent;
}

function verlaufsmonat(r: Ruecklage, m: Fortschreibungsmonat): Omit<Ruecklagenverlaufsmonat, "monat" | "danach"> {
  return {
    ...(r.anfangsbestand && m.monat === monatVon(r.beginn) && m.uebertrag > 0 ? { schonDa: m.uebertrag } : {}),
    dazu: m.zufuehrung,
    ausgegeben: m.verbraucht,
    ...(m.abgeschlossen ? { abgeschlossen: m.abgeschlossen } : {}),
  };
}

/** Die Buchungen sind alle, die sie seit ihrem Beginn getragen hat. */
export interface Ruecklageblatt extends Ruecklagenposten, GetrageneZeilen {
  readonly kontoId?: string;
  /** Die geführten Konten zur Wahl, und das eingetragene, auch wenn es stillgelegt ist. */
  readonly konten: readonly Ruecklagenkonto[];
  /** Nur wenn auf dem Konto weniger liegt, als sie braucht: was davon da ist. */
  readonly nurDa?: Cent;
  /** Deren Ausgaben trägt sie von selbst. */
  readonly kategorie?: string;
  readonly kategorieId?: string;
  /** Lässt sich zwischen Ziel und festem Betrag wechseln? Nicht mehr, sobald sich das Ziel ab einem Monat geändert hat. */
  readonly umstellbar?: true;
  /** Der erste Monat, seit dem letzten Abschliessen. */
  readonly beginn: string;
  /** Was am Beginn schon da war. */
  readonly angespart?: Cent;
  /** Der Monat, in dem das Ziel da sein soll, auch wenn er vorbei ist. */
  readonly bis?: string;
  /** Ab wann eine Änderung gilt, wenn niemand etwas anderes sagt: ab dem laufenden Monat, nie vor dem Beginn. */
  readonly aenderbarAb: string;
  /** Die festen Beträge je Monat mit dem Monat, ab dem sie gelten, der älteste zuerst; leer mit Ziel. */
  readonly betraege: readonly Ruecklagenrate[];
  /**
   * Bei einem Sparziel: jedes Ziel mit dem Monat, ab dem es gilt, das vom Beginn zuerst. Sonst
   * leer; bei einer, die noch ausgebucht wird, gilt ein geändertes Ziel seit dem Beginn.
   */
  readonly ziele: readonly Zielaenderung[];
  readonly wertverlust?: {
    readonly wert: Cent;
    readonly am: string;
    readonly bisHeute: Cent;
    /** Was ein Verkauf bringen müsste, damit zusammen mit dem Zurückgelegten der Wert wieder da ist. */
    readonly verkauf: Cent;
    /** So viele Monate hält sie ab dem Tag. */
    readonly haelt: number;
    /** Der Tag, an dem die Rücklage begann: bis dahin zählt, was die Sache schon verloren hatte. */
    readonly beginn: string;
    /** Die Buchung ihres Kaufs; fehlt, wenn keine gewählt ist oder es sie nicht mehr gibt. */
    readonly buchung?: { readonly id: string; readonly name: string };
  };
  /** Der älteste zuerst, der letzte ist der laufende Monat. */
  readonly verlauf: readonly Ruecklagenverlaufsmonat[];
  /** Buchungen, für die unter anderem diese zur Wahl steht. */
  readonly wartend: Wartende;
}

/** Was sie seit ihrem Beginn getragen hat; davor steht es im abgeschlossenen Zyklus. */
function getragenSeitBeginn(sicht: Zustaendigkeitssicht, r: Ruecklage, heute: string) {
  const laufend = zyklen(r, sicht.ausbuchungen ?? []).find((z) => !z.ende);
  return laufend?.entnahmenAb ? getrageneBuchungen(sicht, r.id, laufend.entnahmenAb, tagNach(heute)) : [];
}

/** `null`, wenn es die Rücklage nicht (mehr) gibt oder sie beendet ist. */
export async function ruecklageblattLaden(deps: RuecklagenseitenDeps, ruecklageId: string, seite: Seitenwahl, heute: string): Promise<Ruecklageblatt | null> {
  seitePruefen(seite, RUECKLAGENSEITE_HOECHSTENS);
  const l = await laden(deps);
  const { b, konten } = l;
  const { ruecklagen } = b.ruecklagenbestand;
  const r = ruecklagen.find((x) => x.id === ruecklageId);
  if (!r) return null;
  const p = posten(b, r, l.kontoNamen, heute);
  const beginn = monatVon(r.beginn);
  const dieser = monatVon(heute);
  const bis = zielmonat(r);
  const namen = new Map(b.sicht.kategorien.map((k) => [k.id, k.name]));
  const kategorie = r.kategorieId && namen.get(r.kategorieId);

  const kontostaende = new Map(konten.map((k) => [k.id, realerKontostand(k, b.sicht.buchungen)]));
  const deckung = ruecklagenDeckung(ruecklagen, heute, kontostaende, b.bestand, uebertragAnspruecheAus(b.sicht, heute)).posten.find((x) => x.ruecklage.id === r.id);
  const nurDa = deckung?.tatsaechlich != null && deckung.tatsaechlich < deckung.soll ? deckung.tatsaechlich : undefined;

  const { vonMonat, bisMonat } = verlaufsfenster(heute, VERLAUF_MONATE);
  const verlauf = ruecklagenFortschreibung(r, b.bestand.abschluesse ?? [], entnahmenBis(b, r, heute), vonMonat, bisMonat);
  const verlust = r.kauf && p.art === "wertverlust" ? wertverlustNeben(r.kauf, p.stand - p.imMinus, heute) : undefined;
  const [zeilen, wartend] = await Promise.all([
    getrageneZeilen(getragenSeitBeginn(b.sicht, r, heute), seite, deps.umsatzRepo, namen),
    wartende(deps, l, r.id),
  ]);
  const kauf = verlust && b.sicht.buchungen.find((x) => x.id === r.kauf?.buchungId);
  const kaufname = kauf && buchungsname(kauf.notiz, belegZuBuchung(await deps.umsatzRepo.zuBuchungen([kauf.id])).get(kauf.id));

  return {
    ...p,
    ...(r.kontoId ? { kontoId: r.kontoId } : {}),
    konten: konten.filter((k) => istAktiv(k) || k.id === r.kontoId).map((k) => ({ id: k.id, name: k.bezeichnung })),
    ...(nurDa === undefined ? {} : { nurDa }),
    ...(kategorie ? { kategorie, kategorieId: r.kategorieId } : {}),
    // Mit Ziel ruht eine Reihe fester Beträge aus der Zeit davor; sie gälte nach dem Wechsel wieder.
    ...(p.art !== "wertverlust" && (p.ziel ? !r.raten?.length && zielreihe(r).length === 1 : true) ? { umstellbar: true as const } : {}),
    beginn,
    ...(r.anfangsbestand ? { angespart: r.anfangsbestand } : {}),
    ...(bis ? { bis } : {}),
    aenderbarAb: beginn > dieser ? beginn : dieser,
    betraege: zielGesamt(r) !== undefined ? [] : r.raten?.length ? r.raten : r.rate ? [{ abMonat: beginn, betrag: r.rate }] : [],
    ziele: p.art === "ziel" ? zielreihe(r) : [],
    ...(verlust && r.kauf
      ? {
          wertverlust: {
            wert: verlust.kaufpreis,
            am: r.kauf.datum,
            bisHeute: verlust.bisHeute,
            verkauf: verlust.verkaufNoetig,
            haelt: r.kauf.nutzungsdauerMonate,
            beginn: r.beginn,
            ...(kauf ? { buchung: { id: kauf.id, name: kaufname ?? "" } } : {}),
          },
        }
      : {}),
    verlauf: verlauf.map((m) => ({ monat: m.monat, ...verlaufsmonat(r, m), danach: m.rest })),
    wartend,
    ...zeilen,
  };
}

// ── Eine neue Rücklage: was zur Wahl steht ───────────────────────────────────────────

/** Eine Kategorie, deren Ausgaben eine neue Rücklage tragen kann. */
export interface Ruecklagenkategorie {
  readonly id: string;
  /** Eindeutig, bei Gleichnamigen mit der Kategorie darüber. */
  readonly name: string;
  /** Rücklagen, die schon daran hängen: Buchungen dort warten dann auf eine Zuordnung. */
  readonly schon?: readonly string[];
}

export interface Ruecklagenformular {
  readonly konten: readonly Ruecklagenkonto[];
  /** Wo die meisten Rücklagen liegen, sonst ein Konto, das dafür da ist, sonst das erste. */
  readonly kontoId?: string;
  /** Ohne die, an denen schon etwas anderes hängt, das dort vorgeht. */
  readonly kategorien: readonly Ruecklagenkategorie[];
}

export async function ruecklagenformularLaden(
  deps: Pick<RuecklagenseitenDeps, "kontoRepo" | "kategorieRepo" | "ruecklagenRepo" | "budgetRepo">,
): Promise<Ruecklagenformular> {
  const [alleKonten, kategorien, ruecklagen, anderes] = await Promise.all([
    deps.kontoRepo.alle(),
    deps.kategorieRepo.alle(),
    deps.ruecklagenRepo.alle(),
    deps.budgetRepo.alle(),
  ]);
  const konten = alleKonten.filter(istAktiv);
  const wieOft = (id: string) => ruecklagen.filter((r) => r.kontoId === id).length;
  const vorn = [...konten].sort((x, y) => wieOft(y.id) - wieOft(x.id) || Number(istRuecklagenkonto(y)) - Number(istRuecklagenkonto(x)))[0];
  const vergeben = new Set(anderes.map((x) => x.kategorieId));
  const namen = eindeutigeNamen(kategorien);
  return {
    konten: konten.map((k) => ({ id: k.id, name: k.bezeichnung })),
    ...(vorn ? { kontoId: vorn.id } : {}),
    kategorien: kategorien
      .filter((k) => k.defaultCharakter === "Aufwand" && !vergeben.has(k.id))
      .map((k) => {
        const schon = ruecklagen.filter((r) => r.kategorieId === k.id).map((r) => r.bezeichnung);
        return { id: k.id, name: namen.get(k.id) ?? k.name, ...(schon.length > 0 ? { schon } : {}) };
      }),
  };
}
