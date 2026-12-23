// Die Seiten der Verträge in der neuen Oberfläche: Stand, Details, das Blatt eines Vertrags und
// was das Formular „Neuer Vertrag" annimmt. Je Seite ein Aufruf, und er trägt nur, was dort steht.
//
// Keine Zahl entsteht hier: was abging und was noch abgeht, kommt aus `vertragskosten`, der
// nächste Termin aus `offeneZahlungen` wie in der alten Liste und in der Übersicht, der
// Kündigungstermin aus `kuendigungsaufgaben` wie in „Zu erledigen". Dass sie überall gleich
// sind, prüft `adapters/vertragsseiten.test.ts`.

import {
  addMonate,
  anbieterSchluessel,
  istAktiv,
  istLiquide,
  jederzeitKuendbar,
  kuendigungsterminNaht,
  monateZwischen,
  naechsterKuendigungstermin,
  naechsterTermin,
  offeneZahlungen,
  parseIso,
  RHYTHMUS_MONATE,
  tageImMonat,
  toIso,
  vertragskandidaten,
  vertragskosten,
  vertragsstatus,
  wirdBehalten,
  type Cent,
  type Charakter,
  type IstBuchung,
  type OffeneZahlung,
  type Rhythmus,
  type Vertrag,
  type Vertragskandidat,
  type Vertragskosten,
  type Zahlungskonto,
  type Zahlungsregel,
  type Zahlungsspur,
} from "../../core";
import { belegZuBuchung } from "../buchung/belegZuBuchung";
import { kurzzeile, type Kurzzeile } from "../buchung/kurzzeile";
import { spurenAus } from "../buchung/zahlungsspuren";
import type {
  BelegeNachBuchung,
  EinstellungenRepository,
  KategorieRepository,
  LedgerPort,
  UmsatzRepository,
  VertragRepository,
  VertragserkennungRepository,
  VertragszuordnungRepository,
  VormerkungRepository,
  ZahlungskontoRepository,
  ZahlungsregelRepository,
} from "../ports";
import { seitePruefen, type Seitenwahl } from "../seitenwahl";
import { ignorierteSchluessel, nochOhneVertrag } from "./vertragsvorschlaege";

const summe = <T>(liste: readonly T[], wert: (x: T) => Cent): Cent => liste.reduce((s, x) => s + wert(x), 0);

/** Was ein Vertrag ist: Geld geht weg, kommt herein, oder wechselt zwischen eigenen Konten. */
export type Zahlungsart = "ausgabe" | "einnahme" | "umbuchung";

const ART: Readonly<Record<Charakter, Zahlungsart>> = { Aufwand: "ausgabe", Ertrag: "einnahme", Umschichtung: "umbuchung" };

// ── Kündigen oder behalten ───────────────────────────────────────────────────────────

/** Ein Vertrag, über den bald zu entscheiden ist. */
export interface Kuendigungsaufgabe {
  readonly vertragId: string;
  readonly name: string;
  /** Spätester Tag, an dem die Kündigung raus sein muss. */
  readonly kuendigenBis: string;
  /** Der Tag, zu dem der Vertrag dann endet; für ihn gilt ein „Behalten". */
  readonly endeDatum: string;
  /** Kündbar an jedem Tag: `kuendigenBis` ist heute und kein letzter Tag. */
  readonly jederzeit?: true;
}

function kuendigungsaufgabe(v: Vertrag, heute: string): Kuendigungsaufgabe | null {
  const termin = naechsterKuendigungstermin(v, heute);
  return termin && { vertragId: v.id, name: v.anbieter, ...termin, ...(jederzeitKuendbar(v) ? { jederzeit: true as const } : {}) };
}

/** Worüber bald zu entscheiden ist, der nächste Termin zuerst. */
export function kuendigungsaufgaben(vertraege: readonly Vertrag[], heute: string): Kuendigungsaufgabe[] {
  return vertraege
    .flatMap((v) => (kuendigungsterminNaht(v, heute) ? (kuendigungsaufgabe(v, heute) ?? []) : []))
    .sort((a, b) => a.kuendigenBis.localeCompare(b.kuendigenBis) || a.name.localeCompare(b.name));
}

// ── Was alle Seiten lesen ────────────────────────────────────────────────────────────

export interface VertragsseitenDeps {
  readonly vertragRepo: VertragRepository;
  readonly regelRepo: ZahlungsregelRepository;
  readonly zuordnungRepo: VertragszuordnungRepository;
  readonly erkennungRepo: VertragserkennungRepository;
  readonly ledger: LedgerPort;
  readonly kontoRepo: ZahlungskontoRepository;
  readonly vormerkungRepo: VormerkungRepository;
}

async function bestandLaden(deps: VertragsseitenDeps, heute: string) {
  const [vertraege, regeln, zuordnungen, erkennungen, buchungen, konten, vormerkungen] = await Promise.all([
    deps.vertragRepo.alle(),
    deps.regelRepo.alle(),
    deps.zuordnungRepo.alle(),
    deps.erkennungRepo.alle(),
    deps.ledger.alle(),
    deps.kontoRepo.alle(),
    deps.vormerkungRepo.alle(),
  ]);
  const vertragJeBuchung = new Map(zuordnungen.flatMap((z) => (z.vertragId ? [[z.istbuchungId, z.vertragId] as const] : [])));
  return { vertraege, regeln, erkennungen, buchungen, konten, vormerkungen, vertragJeBuchung, heute };
}

type Bestand = Awaited<ReturnType<typeof bestandLaden>>;

/** Die Buchungen je Vertrag, neueste zuerst. */
function buchungenJeVertrag(b: Bestand): Map<string, IstBuchung[]> {
  const raus = new Map<string, IstBuchung[]>();
  for (const x of b.buchungen) {
    const id = b.vertragJeBuchung.get(x.id);
    if (id) raus.set(id, [...(raus.get(id) ?? []), x]);
  }
  for (const liste of raus.values()) liste.reverse().sort((x, y) => y.datum.localeCompare(x.datum));
  return raus;
}

const letzteBis = (buchungen: readonly IstBuchung[] | undefined, heute: string) => buchungen?.find((x) => x.datum <= heute)?.datum;

/** Eine Zahlung eines Vertrags, wie sie in einer Liste steht. */
export interface Vertragsposten extends Vertragskosten {
  readonly name: string;
  /** Fehlt nur bei einem Vertrag ohne Betrag (Altbestand). */
  readonly rhythmus?: Rhythmus;
}

function posten(b: Bestand, von: string, bis: string): Vertragsposten[] {
  const vertraege = new Map(b.vertraege.map((v) => [v.id, v]));
  return vertragskosten(b, von, bis).flatMap((k) => {
    const v = vertraege.get(k.vertragId);
    return v ? [{ ...k, name: v.anbieter, ...(v.zahlung ? { rhythmus: v.zahlung.rhythmus } : {}) }] : [];
  });
}

function monatsrand(monat: string): { von: string; bis: string } {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monat)) throw new Error(`Ungültiger Monat: ${monat}`);
  const { y, m } = parseIso(`${monat}-01`);
  return { von: `${monat}-01`, bis: toIso({ y, m, d: tageImMonat(y, m) }) };
}

// ── Der Stand ────────────────────────────────────────────────────────────────────────

export interface Standposten extends Vertragsposten {
  /** Bei einer offenen: wann zuletzt gebucht wurde. */
  readonly zuletzt?: string;
  /** Bei einer abgegangenen: wann die nächste kommt. */
  readonly wieder?: string;
}

/** Eine Zahlung, die regelmässig wiederkommt und noch kein Vertrag ist. */
export interface Vertragsidee {
  readonly schluessel: string;
  readonly name: string;
  readonly art: Zahlungsart;
  readonly betrag: Cent;
  readonly rhythmus: Rhythmus;
  /** Die erste gefundene Zahlung. */
  readonly seit: string;
}

export interface Vertragsstand {
  /** Gibt es überhaupt einen Vertrag? */
  readonly leer: boolean;
  /** Was diesen Monat noch abgeht, und was schon abging: Σ der Listen darunter, nur Ausgaben. */
  readonly offen: Cent;
  readonly abgegangen: Cent;
  readonly kuendigungen: readonly Kuendigungsaufgabe[];
  /** Nach Tag, überfällige zuerst. */
  readonly offene: readonly Standposten[];
  /** Neueste zuerst. */
  readonly abgegangene: readonly Standposten[];
  readonly ideen: readonly Vertragsidee[];
}

export interface VertragsstandDeps extends VertragsseitenDeps {
  readonly umsatzRepo: UmsatzRepository;
  readonly einstellungenRepo: EinstellungenRepository;
}

export async function vertragsstandLaden(deps: VertragsstandDeps, heute: string): Promise<Vertragsstand> {
  const [b, umsaetze, ignoriert] = await Promise.all([
    bestandLaden(deps, heute),
    deps.umsatzRepo.alle(),
    ignorierteSchluessel(deps.einstellungenRepo),
  ]);
  const { von, bis } = monatsrand(heute.slice(0, 7));
  const alle = posten(b, von, bis);
  const naechste = offeneZahlungen(b).naechste;
  const je = buchungenJeVertrag(b);
  const offene = alle
    .filter((p) => p.offen)
    .sort((x, y) => x.datum.localeCompare(y.datum) || Number(!x.ueberfaelligSeit) - Number(!y.ueberfaelligSeit) || x.name.localeCompare(y.name));
  const abgegangene = alle.filter((p) => !p.offen).reverse();
  const kandidaten = nochOhneVertrag(vertragskandidaten(spurenAus(b.buchungen, umsaetze), heute), b.vertraege, ignoriert);
  return {
    leer: b.vertraege.length === 0,
    offen: summe(offene, (p) => p.kosten),
    abgegangen: summe(abgegangene, (p) => p.kosten),
    kuendigungen: kuendigungsaufgaben(b.vertraege, heute),
    offene: offene.map((p) => {
      const zuletzt = letzteBis(je.get(p.vertragId), heute);
      return { ...p, ...(zuletzt ? { zuletzt } : {}) };
    }),
    abgegangene: abgegangene.map((p) => {
      const wieder = naechste.get(p.vertragId)?.datum;
      return { ...p, ...(wieder ? { wieder } : {}) };
    }),
    ideen: kandidaten.map((k) => ({
      schluessel: k.schluessel, name: k.anbieter, art: ART[k.charakter], betrag: k.betrag, rhythmus: k.rhythmus, seit: k.ersteZahlung,
    })),
  };
}

// ── Details: ein Jahr, einer seiner Monate, alle Verträge ────────────────────────────

export interface Vertragsjahr {
  readonly jahr: number;
  readonly davor: boolean;
  readonly danach: boolean;
  readonly summe: Cent;
  /** Je Monat, gerechnet ab dem ersten Monat, aus dem es eine Zahlung gibt. */
  readonly schnitt: Cent;
  /** Zwölf, Januar zuerst. `kommt`: darin steht noch etwas aus. */
  readonly monate: readonly { readonly monat: string; readonly summe: Cent; readonly kommt?: true }[];
}

/** So weit reicht der Blick nach vorn: weiter kennt niemand seine Verträge. */
const JAHRE_VORAUS = 1;

export async function vertragsjahrLaden(deps: VertragsseitenDeps, jahr: number, heute: string): Promise<Vertragsjahr> {
  const dieses = Number(heute.slice(0, 4));
  if (!Number.isInteger(jahr) || jahr < 1900 || jahr > dieses + JAHRE_VORAUS) throw new Error(`Ungültiges Jahr: ${jahr}`);
  const b = await bestandLaden(deps, heute);
  const zahlungen = vertragskosten(b, `${jahr}-01-01`, `${jahr}-12-31`);
  const monate = Array.from({ length: 12 }, (_, i) => {
    const monat = toIso({ y: jahr, m: i + 1, d: 1 }).slice(0, 7);
    const darin = zahlungen.filter((z) => z.datum.startsWith(monat));
    return { monat, summe: summe(darin, (z) => z.kosten), ...(darin.some((z) => z.offen) ? { kommt: true as const } : {}) };
  });
  const frueher = vertragskosten(b, "0001-01-01", `${jahr - 1}-12-31`).length > 0;
  const gesamt = summe(monate, (m) => m.summe);
  const ab = frueher || zahlungen.length === 0 ? `${jahr}-01-01` : zahlungen[0].datum;
  return {
    jahr,
    davor: frueher,
    danach: jahr < dieses + JAHRE_VORAUS,
    summe: gesamt,
    schnitt: Math.round(gesamt / (12 - monateZwischen(`${jahr}-01-01`, ab))),
    monate,
  };
}

/** Die Zahlungen eines Monats, die teuerste zuerst. */
export async function vertragsmonatLaden(deps: VertragsseitenDeps, monat: string, heute: string): Promise<readonly Vertragsposten[]> {
  const { von, bis } = monatsrand(monat);
  return posten(await bestandLaden(deps, heute), von, bis).sort((x, y) => y.kosten - x.kosten || x.name.localeCompare(y.name));
}

/** Ein Vertrag in der Liste aller: Turnus, letzte und nächste Buchung. */
export interface Vertragskurz {
  readonly id: string;
  readonly name: string;
  readonly art: Zahlungsart;
  /** Je Zahlung, vorzeichenbehaftet. Fehlt mit `rhythmus` nur im Altbestand. */
  readonly betrag?: Cent;
  readonly rhythmus?: Rhythmus;
  /** Bei einer Umbuchung: auf welches Konto. */
  readonly nach?: string;
  readonly letzte?: string;
  readonly naechste?: OffeneZahlung;
  /** Gesetzt, solange er kündbar ist. */
  readonly kuendbar?: true;
  /** Gekündigt: der letzte Tag. */
  readonly ende?: string;
  readonly beendet?: true;
  /** Ohne Konto weiss die App nicht, wo das Geld fehlt, und plant ihn nicht ein. */
  readonly ohneKonto?: true;
}

/** Alle Verträge: die laufenden nach ihrem nächsten Termin, danach die beendeten, der jüngste zuerst. */
export async function vertragsuebersichtLaden(deps: VertragsseitenDeps, heute: string): Promise<readonly Vertragskurz[]> {
  const b = await bestandLaden(deps, heute);
  const naechste = offeneZahlungen(b).naechste;
  const je = buchungenJeVertrag(b);
  const kontoNamen = new Map(b.konten.map((k) => [k.id, k.bezeichnung]));
  const zeilen = b.vertraege.map((v): Vertragskurz => {
    const z = v.zahlung;
    const letzte = letzteBis(je.get(v.id), heute);
    const kommt = naechste.get(v.id);
    const beendet = vertragsstatus(v, heute) === "beendet";
    return {
      id: v.id,
      name: v.anbieter,
      art: ART[z?.charakter ?? "Aufwand"],
      ...(z ? { betrag: z.betrag, rhythmus: z.rhythmus } : {}),
      ...(z?.gegenkontoId ? { nach: kontoNamen.get(z.gegenkontoId) ?? "" } : {}),
      ...(letzte ? { letzte } : {}),
      ...(kommt ? { naechste: kommt } : {}),
      ...(naechsterKuendigungstermin(v, heute) ? { kuendbar: true as const } : {}),
      ...(v.ende ? { ende: v.ende } : {}),
      ...(beendet ? { beendet: true as const } : {}),
      ...(z && !z.kontoId ? { ohneKonto: true as const } : {}),
    };
  });
  const rang = (z: Vertragskurz) => (z.beendet ? 2 : z.naechste ? 0 : 1);
  return zeilen.sort(
    (x, y) =>
      rang(x) - rang(y) ||
      (x.beendet ? (y.ende ?? "").localeCompare(x.ende ?? "") : (x.naechste?.datum ?? "").localeCompare(y.naechste?.datum ?? "")) ||
      x.name.localeCompare(y.name),
  );
}

// ── Das Blatt eines Vertrags ─────────────────────────────────────────────────────────

/** So viele der angesehenen Buchungen gibt eine Seite höchstens her; so bleibt die Antwort unter der Grenze. */
export const VERTRAGSSEITE_HOECHSTENS = 12;
/** So viele zum Abhaken stehen auf einmal da; sind sie abgehakt, rücken die nächsten nach. */
export const VERTRAG_ANSEHEN_HOECHSTENS = 8;
/** So viele Zahlungen zeigt der Verlauf. */
const VERLAUF_ZAHLUNGEN = 6;

export interface Vertragsblatt {
  readonly id: string;
  readonly name: string;
  readonly art: Zahlungsart;
  /** Je Zahlung, ohne Vorzeichen. Fehlt mit `rhythmus` nur im Altbestand. */
  readonly betrag?: Cent;
  readonly rhythmus?: Rhythmus;
  readonly imJahr?: Cent;
  readonly konto?: { readonly id: string; readonly name: string };
  /** Nur bei einer Umbuchung. */
  readonly nachKonto?: { readonly id: string; readonly name: string };
  readonly kategorie?: { readonly id: string; readonly name: string };
  readonly naechste?: OffeneZahlung;
  /** Gekündigt: der letzte Tag. */
  readonly ende?: string;
  readonly beendet?: true;
  /** Der nächste Kündigungstermin; `fragt`, solange die App daran erinnert. */
  readonly kuendigung?: Omit<Kuendigungsaufgabe, "vertragId" | "name"> & { readonly fragt?: true; readonly behalten?: true };
  /** Was das Formular zum Ändern sonst noch braucht. */
  readonly angaben: {
    /** Der nächste Termin nach dem Turnus; er kann in der Zukunft liegen, auch wenn einer überfällig ist. */
    readonly termin?: string;
    readonly seit: string;
    readonly mindestMonate?: number;
    readonly fristMonate?: number;
    readonly verlaengerungMonate?: number;
    readonly erinnern: boolean;
  };
  /** Die letzten Zahlungen, die älteste zuerst, ohne Vorzeichen; ohne Erstattungen. */
  readonly verlauf: readonly { readonly id: string; readonly datum: string; readonly betrag: Cent }[];
  /** Buchungen, die noch niemand angesehen hat, neueste zuerst. */
  readonly ansehen: { readonly treffer: number; readonly zeilen: readonly Kurzzeile[] };
  /** Die übrigen, eine Seite davon. */
  readonly uebrige: { readonly treffer: number; readonly ab: number; readonly zeilen: readonly Kurzzeile[] };
}

export interface VertragsblattDeps extends VertragsseitenDeps {
  readonly umsatzRepo: BelegeNachBuchung;
  readonly kategorieRepo: KategorieRepository;
}

/** `null`, wenn es den Vertrag nicht (mehr) gibt. */
export async function vertragsblattLaden(deps: VertragsblattDeps, vertragId: string, seite: Seitenwahl, heute: string): Promise<Vertragsblatt | null> {
  seitePruefen(seite, VERTRAGSSEITE_HOECHSTENS);
  const [b, kategorien] = await Promise.all([bestandLaden(deps, heute), deps.kategorieRepo.alle()]);
  const v = b.vertraege.find((x) => x.id === vertragId);
  if (!v) return null;
  const z = v.zahlung;
  const regel = b.regeln.find((r) => r.vertragId === v.id);
  const buchungen = buchungenJeVertrag(b).get(v.id) ?? [];
  const konto = (id: string | undefined) => (id ? { id, name: b.konten.find((k) => k.id === id)?.bezeichnung ?? "" } : undefined);
  const kategorieNamen = new Map(kategorien.map((k) => [k.id, k.name]));

  const ansehen = buchungen.filter((x) => x.zuPruefen);
  const uebrige = buchungen.filter((x) => !x.zuPruefen);
  const oben = ansehen.slice(0, VERTRAG_ANSEHEN_HOECHSTENS);
  const unten = uebrige.slice(seite.ab, seite.ab + seite.anzahl);
  const belege = belegZuBuchung(await deps.umsatzRepo.zuBuchungen([...oben, ...unten].map((x) => x.id)));
  const zeile = (x: IstBuchung) => kurzzeile(x, belege.get(x.id), kategorieNamen);

  const naechste = offeneZahlungen(b).naechste.get(v.id);
  const termin = regel && naechsterTermin(regel, buchungen, heute);
  const vonKonto = konto(z?.kontoId);
  const nachKonto = konto(z?.gegenkontoId);
  return {
    id: v.id,
    name: v.anbieter,
    art: ART[z?.charakter ?? "Aufwand"],
    ...(z ? { betrag: Math.abs(z.betrag), rhythmus: z.rhythmus, imJahr: (Math.abs(z.betrag) * 12) / RHYTHMUS_MONATE[z.rhythmus] } : {}),
    ...(vonKonto ? { konto: vonKonto } : {}),
    ...(nachKonto ? { nachKonto } : {}),
    ...(v.kategorieId ? { kategorie: { id: v.kategorieId, name: kategorieNamen.get(v.kategorieId) ?? "" } } : {}),
    ...(naechste ? { naechste } : {}),
    ...(v.ende ? { ende: v.ende } : {}),
    ...(vertragsstatus(v, heute) === "beendet" ? { beendet: true as const } : {}),
    ...kuendigungZu(v, heute),
    angaben: {
      ...(termin ? { termin } : {}),
      seit: v.beginn,
      ...(v.mindestlaufzeitMonate ? { mindestMonate: v.mindestlaufzeitMonate } : {}),
      ...(v.kuendigungsfristMonate ? { fristMonate: v.kuendigungsfristMonate } : {}),
      ...(v.verlaengerung === "automatisch" && v.verlaengerungMonate ? { verlaengerungMonate: v.verlaengerungMonate } : {}),
      erinnern: (v.art ?? "abo") === "abo",
    },
    verlauf: buchungen
      .filter((x) => x.datum <= heute && (!z || Math.sign(x.betrag) === Math.sign(z.betrag)))
      .slice(0, VERLAUF_ZAHLUNGEN)
      .reverse()
      .map((x) => ({ id: x.id, datum: x.datum, betrag: Math.abs(x.betrag) })),
    ansehen: { treffer: ansehen.length, zeilen: oben.map(zeile) },
    uebrige: { treffer: uebrige.length, ab: seite.ab, zeilen: unten.map(zeile) },
  };
}

function kuendigungZu(v: Vertrag, heute: string): Pick<Vertragsblatt, "kuendigung"> {
  // Eine Umbuchung zwischen eigenen Konten kündigt niemand.
  const k = v.art === "umbuchung" ? null : kuendigungsaufgabe(v, heute);
  if (!k) return {};
  const { vertragId: _id, name: _name, ...termin } = k;
  return {
    kuendigung: {
      ...termin,
      ...(kuendigungsterminNaht(v, heute) ? { fragt: true as const } : {}),
      ...(wirdBehalten(v, termin) ? { behalten: true as const } : {}),
    },
  };
}

// ── Ein neuer Vertrag: was die App dazu schon weiss ──────────────────────────────────

export interface Vertragskonto {
  readonly id: string;
  readonly name: string;
}

export interface Vertragswahl {
  readonly konten: readonly Vertragskonto[];
  /** Das Konto, von dem die meisten Verträge abgehen; ohne Verträge das erste für den Alltag. */
  readonly kontoId?: string;
  /** Wer regelmässig Geld bekommt oder schickt und noch keinen Vertrag hat. */
  readonly namen: readonly string[];
}

export interface VertragswahlDeps {
  readonly vertragRepo: VertragRepository;
  readonly kontoRepo: ZahlungskontoRepository;
  readonly ledger: LedgerPort;
  readonly umsatzRepo: UmsatzRepository;
}

/** So viele Namen schlägt das Feld vor. */
const NAMEN_HOECHSTENS = 20;

export async function vertragswahlLaden(deps: VertragswahlDeps, heute: string): Promise<Vertragswahl> {
  const [vertraege, alleKonten, buchungen, umsaetze] = await Promise.all([
    deps.vertragRepo.alle(), deps.kontoRepo.alle(), deps.ledger.alle(), deps.umsatzRepo.alle(),
  ]);
  const konten = alleKonten.filter(istAktiv);
  const kontoId = ueblichesVertragskonto(vertraege, konten);
  const kandidaten = nochOhneVertrag(vertragskandidaten(spurenAus(buchungen, umsaetze), heute), vertraege, new Set());
  return {
    konten: konten.map((k) => ({ id: k.id, name: k.bezeichnung })),
    ...(kontoId ? { kontoId } : {}),
    namen: [...new Set(kandidaten.map((k) => k.anbieter))].slice(0, NAMEN_HOECHSTENS),
  };
}

function ueblichesVertragskonto(vertraege: readonly Vertrag[], konten: readonly Zahlungskonto[]): string | undefined {
  const wieOft = (id: string) => vertraege.filter((v) => v.zahlung?.kontoId === id).length;
  const meist = [...konten].sort((a, b) => wieOft(b.id) - wieOft(a.id))[0];
  return (meist && wieOft(meist.id) > 0 ? meist : (konten.find(istLiquide) ?? konten[0]))?.id;
}

/** Was die bisherigen Buchungen über eine Zahlung sagen. */
export interface Vertragsspur {
  /** Fehlt bei einer einzelnen Zahlung: sie hat keinen Turnus. */
  readonly kandidat?: Vertragskandidat;
  readonly art: Zahlungsart;
  readonly betrag: Cent;
  readonly kontoId?: string;
  readonly kategorieId?: string;
  readonly erste: string;
  readonly letzte: string;
}

/** Die Zahlungen an diesen Namen: die wiederkehrende, sonst die jüngste; `undefined`, wenn es keine gibt. */
export function vertragsspur(spuren: readonly Zahlungsspur[], name: string, schluessel: string | undefined, heute: string): Vertragsspur | undefined {
  const gesucht = anbieterSchluessel(name);
  const alle = vertragskandidaten(spuren, heute);
  const kandidat = alle.find((k) => k.schluessel === schluessel) ?? (gesucht ? alle.find((k) => anbieterSchluessel(k.anbieter) === gesucht) : undefined);
  if (kandidat) {
    const { charakter, betrag, kontoId, kategorieId, ersteZahlung: erste, letzteZahlung: letzte } = kandidat;
    return { kandidat, art: ART[charakter], betrag, kontoId, kategorieId, erste, letzte };
  }
  if (!gesucht) return undefined;
  const eine = spuren
    .filter((s) => s.charakter !== "Umschichtung" && s.betrag !== 0 && s.datum <= heute && anbieterSchluessel(s.gegenpartei) === gesucht)
    .reduce<Zahlungsspur | undefined>((juengste, s) => (!juengste || s.datum >= juengste.datum ? s : juengste), undefined);
  return eine && {
    // Die Richtung, nicht die Einordnung: eine Erstattung ist keine Ausgabe, die wiederkommt.
    art: eine.betrag < 0 ? "ausgabe" : "einnahme",
    betrag: Math.abs(eine.betrag),
    kontoId: eine.kontoId,
    kategorieId: eine.kategorieId,
    erste: eine.datum,
    letzte: eine.datum,
  };
}

/** Wann die nächste Zahlung kommt, wenn sie sich seit `erste` in diesem Turnus wiederholt. */
export function naechsteNach(spur: Pick<Vertragsspur, "erste" | "letzte" | "betrag">, rhythmus: Rhythmus, heute: string): string {
  const regel: Zahlungsregel = { id: "", bezeichnung: "", betrag: spur.betrag, rhythmus, startdatum: spur.erste, charakter: "Aufwand" };
  return naechsterTermin(regel, [{ datum: spur.letzte, betrag: spur.betrag }], heute) ?? heute;
}

export const TURNUSSE = Object.keys(RHYTHMUS_MONATE) as Rhythmus[];

/** Was sich für das Formular annehmen lässt; was fehlt, weiss die App nicht. */
export interface Vertragsannahme {
  readonly art?: Zahlungsart;
  readonly betrag?: Cent;
  /** Nur, wenn die Zahlung wirklich wiederkam. */
  readonly rhythmus?: Rhythmus;
  /** Die nächste Zahlung je Turnus: der steht im Formular zur Wahl. */
  readonly naechste: Readonly<Record<Rhythmus, string>>;
  readonly kontoId?: string;
  readonly kategorieId?: string;
}

export async function vertragsannahmeLaden(
  deps: Pick<VertragswahlDeps, "ledger" | "umsatzRepo" | "kontoRepo">,
  name: string,
  schluessel: string | null,
  heute: string,
): Promise<Vertragsannahme> {
  const [buchungen, umsaetze, konten] = await Promise.all([deps.ledger.alle(), deps.umsatzRepo.alle(), deps.kontoRepo.alle()]);
  const spur = vertragsspur(spurenAus(buchungen, umsaetze), String(name), schluessel ?? undefined, heute);
  const inEinemMonat = toIso(addMonate(parseIso(heute), 1));
  const naechste = Object.fromEntries(TURNUSSE.map((r) => [r, spur ? naechsteNach(spur, r, heute) : inEinemMonat])) as Record<Rhythmus, string>;
  if (!spur) return { naechste };
  const gefuehrt = konten.some((k) => k.id === spur.kontoId && istAktiv(k));
  return {
    art: spur.art,
    betrag: spur.betrag,
    ...(spur.kandidat ? { rhythmus: spur.kandidat.rhythmus } : {}),
    naechste,
    ...(spur.kontoId && gefuehrt ? { kontoId: spur.kontoId } : {}),
    ...(spur.kategorieId ? { kategorieId: spur.kategorieId } : {}),
  };
}
