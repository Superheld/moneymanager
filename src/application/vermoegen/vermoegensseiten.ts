// Die Seiten des Vermögens in der neuen Oberfläche: Stand, Details, das Blatt eines Eintrags
// oder Depots und die Auswahl, was zur Vorsorge zählt. Je Seite ein Aufruf, und er trägt nur,
// was dort steht.
//
// Jede Zeile folgt derselben Regel wie `nettovermoegen` für die Summe darüber, und was dort
// nicht mehr zählt, steht hier getrennt: so gehen die Listen auf die Summe auf.

import {
  addMonate,
  beobachtungAm,
  buchungenJeKonto,
  istAktiv,
  istVorsorgekonto,
  nettovermoegen,
  nettovermoegenVerlauf,
  parseIso,
  tageImMonat,
  tilgungIm,
  toIso,
  vertragLaeuft,
  wertAm,
  wirdGefuehrt,
  type Cent,
  type Kontoklasse,
  type Nettovermoegen,
  type Verbindlichkeitsart,
  type VermoegensEingabe,
  type Vermoegensart,
  type Zahlungskonto,
} from "../../core";
import { depotsichtenLaden, type Positionszeile } from "../depot/depotsichten";
import type { VorsorgeRepository } from "../ports";
import type { Vorsorgewahl } from "./vermoegensangaben";
import { vermoegensbestandLaden, type Beobachtungszeile, type VermoegenDeps } from "./vermoegensichten";

/** So viele Monate zeigt der Verlauf eines Depots, der laufende eingeschlossen. */
const VERLAUF_MONATE = 6;

export interface VermoegensseitenDeps extends VermoegenDeps {
  readonly vorsorgeRepo: VorsorgeRepository;
}

const LEER: VermoegensEingabe = { konten: [], buchungen: [], depots: [], depotwerte: [], gegenstaende: [], werte: [], verbindlichkeiten: [], staende: [] };

/** Der Stand je Konto, aus nur dessen Buchungen. */
function kontostaende(e: VermoegensEingabe, heute: string): (k: Zahlungskonto) => Cent {
  const je = buchungenJeKonto(e.buchungen);
  return (k) => nettovermoegen({ ...LEER, konten: [k], buchungen: je.get(k.id) ?? [] }, heute).konten;
}

const wertVon = (e: VermoegensEingabe, id: string, heute: string): Beobachtungszeile | undefined => {
  const w = beobachtungAm(e.werte.filter((x) => x.gegenstandId === id), heute);
  return w && { stichtag: w.stichtag, betrag: w.wert };
};

const depotwertVon = (e: VermoegensEingabe, id: string, heute: string): Beobachtungszeile | undefined => {
  const w = wertAm(e.depotwerte.filter((x) => x.depotId === id), heute);
  return w && { stichtag: w.stichtag, betrag: w.gesamtwert };
};

// ── Der Stand ────────────────────────────────────────────────────────────────────────

/** Eine Zeile. Ohne `betrag` hat noch niemand etwas eingetragen oder gemeldet. */
export interface Vermoegensposten {
  readonly id: string;
  readonly name: string;
  readonly betrag?: Cent;
  /** Von wann der Betrag ist; fehlt am Konto, dort gilt er heute. */
  readonly am?: string;
  /** Verkauft oder abbezahlt. */
  readonly beendet?: true;
}

export type Eintragsart = "vermoegenswert" | "schuld";

export interface Vermoegensstand {
  /** `besitz` minus `schulden`. */
  readonly netto: Cent;
  /** Konten, Depots und Vermögenswerte. Ein überzogenes Konto mindert ihn. */
  readonly besitz: Cent;
  readonly schulden: Cent;
  readonly konten: readonly Vermoegensposten[];
  readonly depots: readonly Vermoegensposten[];
  readonly vermoegenswerte: readonly Vermoegensposten[];
  /** Beträge positiv: was noch offen ist. */
  readonly offen: readonly Vermoegensposten[];
  /** Verkauft oder abbezahlt, zählt nicht mehr mit. */
  readonly beendet: readonly (Vermoegensposten & { readonly art: Eintragsart })[];
  /** Gibt es ein Ziel, zu dem etwas zählen kann? */
  readonly mitVorsorge: boolean;
}

export async function vermoegensstandLaden(deps: VermoegensseitenDeps, heute: string): Promise<Vermoegensstand> {
  const [e, ziele] = await Promise.all([vermoegensbestandLaden(deps), deps.vorsorgeRepo.ziele()]);
  const n = nettovermoegen(e, heute);
  const stand = kontostaende(e, heute);
  const zeile = (x: { readonly id: string; readonly bezeichnung: string; readonly aktiv?: boolean }, art: Eintragsart, b: Beobachtungszeile | undefined) => ({
    art,
    // Am Tag des letzten Werts zählt auch Verkauftes noch mit (`beitragAm` im Kern).
    zaehlt: wirdGefuehrt(x) || b?.stichtag === heute,
    posten: { ...posten(x, b), ...(wirdGefuehrt(x) ? {} : { beendet: true as const }) },
  });
  const zeilen = [
    ...e.gegenstaende.map((g) => zeile(g, "vermoegenswert", wertVon(e, g.id, heute))),
    ...e.verbindlichkeiten.map((v) => {
      const s = beobachtungAm(e.staende.filter((x) => x.verbindlichkeitId === v.id), heute);
      return zeile(v, "schuld", s && { stichtag: s.stichtag, betrag: s.restschuld });
    }),
  ];
  const zaehlend = (art: Eintragsart) => zeilen.filter((z) => z.zaehlt && z.art === art).map((z) => z.posten);
  return {
    netto: n.netto,
    besitz: n.konten + n.depots + n.vermoegenswerte,
    schulden: n.schulden,
    konten: e.konten
      .map((k) => ({ gefuehrt: istAktiv(k), posten: { id: k.id, name: k.bezeichnung, betrag: stand(k) } }))
      // Ein stillgelegtes zählt mit, solange noch etwas darauf steht.
      .filter((k) => k.gefuehrt || k.posten.betrag !== 0)
      .map((k) => k.posten),
    depots: e.depots.map((d) => posten(d, depotwertVon(e, d.id, heute))),
    vermoegenswerte: zaehlend("vermoegenswert"),
    offen: zaehlend("schuld"),
    beendet: zeilen.filter((z) => !z.zaehlt).map((z) => ({ ...z.posten, art: z.art })),
    mitVorsorge: ziele.length > 0,
  };
}

function posten(x: { readonly id: string; readonly bezeichnung: string }, b: Beobachtungszeile | undefined): Vermoegensposten {
  return { id: x.id, name: x.bezeichnung, ...(b ? { betrag: b.betrag, am: b.stichtag } : {}) };
}

// ── Details: die Papiere und der Verlauf ─────────────────────────────────────────────

/** Ein Papier im Depot, wie die Bank es zuletzt gemeldet hat. */
export interface Papier {
  readonly id: string;
  readonly name: string;
  readonly wert?: Cent;
  readonly stueck?: number;
  /** Fehlt, wenn die Bank nicht sagt, was es gekostet hat. */
  readonly seitKauf?: Cent;
}

const papier = ({ kennung, name, wert, stueck, ergebnis }: Positionszeile): Papier => ({
  id: kennung,
  name: name ?? kennung,
  ...(wert === undefined ? {} : { wert }),
  ...(stueck === undefined ? {} : { stueck }),
  ...(ergebnis.veraenderung === undefined ? {} : { seitKauf: ergebnis.veraenderung }),
});

/** Das wertvollste zuerst; was keinen Wert hat, zuletzt. */
const papiere = (liste: readonly Positionszeile[]): Papier[] => liste.map(papier).sort((a, b) => (b.wert ?? -1) - (a.wert ?? -1) || a.name.localeCompare(b.name));

export interface Vermoegensdetails {
  readonly depots: readonly { readonly id: string; readonly name: string; readonly papiere: readonly Papier[] }[];
}

export async function vermoegensdetailsLaden(deps: VermoegensseitenDeps): Promise<Vermoegensdetails> {
  const depots = await depotsichtenLaden(deps);
  return { depots: depots.map((d) => ({ id: d.depot.id, name: d.depot.bezeichnung, papiere: papiere(d.positionen) })) };
}

/** Dieselben Stufen wie der Verlauf der Analyse; anders als dort steht der laufende Monat dabei. */
export const VERMOEGENSSPANNEN = ["6", "12", "jahre"] as const;
export type Vermoegensspanne = (typeof VERMOEGENSSPANNEN)[number];

/** Was am letzten Tag blieb; im laufenden Monat oder Jahr heute. */
export interface Vermoegensstufe {
  /** „YYYY-MM", bei den Jahren „YYYY". */
  readonly id: string;
  readonly konten: Cent;
  readonly depots: Cent;
  readonly vermoegenswerte: Cent;
  readonly schulden: Cent;
  readonly netto: Cent;
}

/** Der älteste zuerst, der letzte ist heute. Nie vor dem ersten Tag, zu dem es etwas gibt. */
export async function vermoegensverlaufLaden(deps: VermoegensseitenDeps, spanne: Vermoegensspanne, heute: string): Promise<readonly Vermoegensstufe[]> {
  if (!VERMOEGENSSPANNEN.includes(spanne)) throw new Error(`Unbekannte Spanne: ${String(spanne)}`);
  const e = await vermoegensbestandLaden(deps);
  const tage = [...e.buchungen.map((b) => b.datum), ...[...e.depotwerte, ...e.werte, ...e.staende].map((w) => w.stichtag)];
  const erster = tage.reduce((a, b) => (b < a ? b : a), heute);
  const stufe = (id: string, n: Nettovermoegen): Vermoegensstufe => ({ id, konten: n.konten, depots: n.depots, vermoegenswerte: n.vermoegenswerte, schulden: n.schulden, netto: n.netto });
  if (spanne === "jahre") {
    const [von, bis] = [parseIso(erster).y, parseIso(heute).y];
    return Array.from({ length: bis - von + 1 }, (_, i) => von + i).map((y) => stufe(String(y), nettovermoegen(e, y === bis ? heute : toIso({ y, m: 12, d: 31 }))));
  }
  const ab = toIso(addMonate({ ...parseIso(heute), d: 1 }, 1 - Number(spanne)));
  return nettovermoegenVerlauf(e, erster > ab ? erster : ab, heute).map((n) => stufe(n.stichtag.slice(0, 7), n));
}

// ── Das Blatt eines Vermögenswerts oder einer Schuld ─────────────────────────────────

export interface Verweis {
  readonly id: string;
  readonly name: string;
}

interface Eintragsblatt {
  readonly id: string;
  readonly name: string;
  readonly gefuehrt: boolean;
  /** Alles Eingetragene, das jüngste zuerst. */
  readonly reihe: readonly Beobachtungszeile[];
}

export interface Wertblatt extends Eintragsblatt {
  readonly eintrag: "vermoegenswert";
  readonly art: Vermoegensart;
  /** Fehlt, solange es kein Ziel gibt. */
  readonly vorsorge?: boolean;
}

export interface Schuldblatt extends Eintragsblatt {
  readonly eintrag: "schuld";
  readonly art: Verbindlichkeitsart;
  readonly vertrag?: Verweis;
  /** Was damit bezahlt wurde. */
  readonly wofuer?: Verweis;
  /** Nur mit Vertrag, und nur, wenn die Restschulden eine hergeben (`tilgungIm`). */
  readonly tilgungImMonat?: Cent;
}

export type Vermoegensblatt = Wertblatt | Schuldblatt;

const juengsteZuerst = (liste: readonly Beobachtungszeile[]) => [...liste].sort((a, b) => b.stichtag.localeCompare(a.stichtag));

/** `null`: den Eintrag gibt es nicht mehr. */
export async function vermoegensblattLaden(deps: VermoegensseitenDeps, art: Eintragsart, id: string, heute: string): Promise<Vermoegensblatt | null> {
  if (art === "vermoegenswert") {
    const [gegenstaende, werte, ziele] = await Promise.all([deps.vermoegenRepo.gegenstaende(), deps.vermoegenRepo.werte(), deps.vorsorgeRepo.ziele()]);
    const g = gegenstaende.find((x) => x.id === id);
    if (!g) return null;
    return {
      eintrag: "vermoegenswert",
      id,
      name: g.bezeichnung,
      art: g.art,
      gefuehrt: wirdGefuehrt(g),
      reihe: juengsteZuerst(werte.filter((w) => w.gegenstandId === id).map((w) => ({ stichtag: w.stichtag, betrag: w.wert }))),
      ...(ziele[0] ? { vorsorge: g.vorsorgezielId === ziele[0].id } : {}),
    };
  }
  const [schulden, alleStaende, gegenstaende, vertraege] = await Promise.all([
    deps.vermoegenRepo.verbindlichkeiten(),
    deps.vermoegenRepo.staende(),
    deps.vermoegenRepo.gegenstaende(),
    deps.vertragRepo.alle(),
  ]);
  const v = schulden.find((x) => x.id === id);
  if (!v) return null;
  const staende = alleStaende.filter((s) => s.verbindlichkeitId === id);
  const vertrag = vertraege.find((x) => x.id === v.vertragId);
  const wofuer = gegenstaende.find((x) => x.id === v.gegenstandId);
  const tilgung = vertrag ? tilgungIm(staende, wirdGefuehrt(v), heute.slice(0, 7)) : undefined;
  return {
    eintrag: "schuld",
    id,
    name: v.bezeichnung,
    art: v.art,
    gefuehrt: wirdGefuehrt(v),
    reihe: juengsteZuerst(staende.map((s) => ({ stichtag: s.stichtag, betrag: s.restschuld }))),
    ...(vertrag ? { vertrag: { id: vertrag.id, name: vertrag.anbieter } } : {}),
    ...(wofuer ? { wofuer: { id: wofuer.id, name: wofuer.bezeichnung } } : {}),
    ...(tilgung ? { tilgungImMonat: tilgung } : {}),
  };
}

/** Was die Formulare zur Wahl stellen, erst wenn eines aufgeht. */
export interface Vermoegenswahl {
  readonly vertraege: readonly Verweis[];
  readonly vermoegenswerte: readonly Verweis[];
  readonly mitVorsorge: boolean;
}

/** Zur Wahl steht, was läuft; für das Formular einer Schuld auch, was schon an ihr steht. */
export async function vermoegenswahlLaden(deps: VermoegensseitenDeps, schuldId: string | null, heute: string): Promise<Vermoegenswahl> {
  const [vertraege, gegenstaende, schulden, ziele] = await Promise.all([
    deps.vertragRepo.alle(),
    deps.vermoegenRepo.gegenstaende(),
    deps.vermoegenRepo.verbindlichkeiten(),
    deps.vorsorgeRepo.ziele(),
  ]);
  const schuld = schulden.find((s) => s.id === schuldId);
  return {
    vertraege: vertraege
      .filter((v) => v.id === schuld?.vertragId || vertragLaeuft(v, heute))
      .map((v) => ({ id: v.id, name: v.anbieter }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    vermoegenswerte: gegenstaende.filter((g) => g.id === schuld?.gegenstandId || wirdGefuehrt(g)).map((g) => ({ id: g.id, name: g.bezeichnung })),
    mitVorsorge: ziele.length > 0,
  };
}

// ── Das Blatt eines Depots ───────────────────────────────────────────────────────────

export interface Depotblatt {
  readonly id: string;
  readonly name: string;
  readonly wert?: Cent;
  readonly am?: string;
  /** `zaehlt`: ob sein Stand zur Vorsorge zählt; das entscheidet das Konto, nicht das Depot. */
  readonly verrechnungskonto?: Verweis & { readonly stand: Cent; readonly zaehlt: boolean };
  /** Fehlt, solange es kein Ziel gibt. */
  readonly vorsorge?: boolean;
  /** Je Monat der letzte Wert, den die Bank bis dahin gemeldet hat; davor fehlt der Monat. */
  readonly verlauf: readonly { readonly monat: string; readonly wert: Cent }[];
  readonly papiere: readonly Papier[];
  /** Zur Wahl als Verrechnungskonto. */
  readonly konten: readonly Verweis[];
}

/** `null`: das Depot gibt es nicht mehr. */
export async function depotblattLaden(deps: VermoegensseitenDeps, id: string, heute: string): Promise<Depotblatt | null> {
  const [e, sichten, ziele] = await Promise.all([vermoegensbestandLaden(deps), depotsichtenLaden(deps), deps.vorsorgeRepo.ziele()]);
  const sicht = sichten.find((s) => s.depot.id === id);
  if (!sicht) return null;
  const { depot } = sicht;
  const aktuell = depotwertVon(e, id, heute);
  const konto = e.konten.find((k) => k.id === depot.verrechnungskontoId);
  const erster = { ...parseIso(heute), d: 1 };
  return {
    id,
    name: depot.bezeichnung,
    ...(aktuell ? { wert: aktuell.betrag, am: aktuell.stichtag } : {}),
    ...(konto ? { verrechnungskonto: { id: konto.id, name: konto.bezeichnung, stand: kontostaende(e, heute)(konto), zaehlt: istVorsorgekonto(konto) } } : {}),
    ...(ziele[0] ? { vorsorge: depot.vorsorgezielId === ziele[0].id } : {}),
    verlauf: Array.from({ length: VERLAUF_MONATE }, (_, i) => addMonate(erster, i + 1 - VERLAUF_MONATE)).flatMap((m) => {
      const letzter = toIso({ ...m, d: tageImMonat(m.y, m.m) });
      const w = wertAm(sicht.reihe, letzter < heute ? letzter : heute);
      return w ? [{ monat: letzter.slice(0, 7), wert: w.gesamtwert }] : [];
    }),
    papiere: papiere(sicht.positionen),
    konten: e.konten.filter((k) => istAktiv(k) || k.id === konto?.id).map((k) => ({ id: k.id, name: k.bezeichnung })),
  };
}

// ── Was zur Vorsorge zählt ───────────────────────────────────────────────────────────

export interface Vorsorgewahlposten extends Vorsorgewahl {
  readonly name: string;
  readonly betrag?: Cent;
  readonly zaehlt: boolean;
  /** Nur am Konto: wozu es heute gehört. Es hat EINE Klasse; wer es dazunimmt, nimmt es dort weg. */
  readonly klasse?: Kontoklasse;
}

/** Alles, was zählen kann. `null`, solange es kein Ziel gibt. */
export async function vorsorgewahlLaden(deps: VermoegensseitenDeps, heute: string): Promise<readonly Vorsorgewahlposten[] | null> {
  const [e, ziele] = await Promise.all([vermoegensbestandLaden(deps), deps.vorsorgeRepo.ziele()]);
  const ziel = ziele[0];
  if (!ziel) return null;
  const stand = kontostaende(e, heute);
  const betrag = (b: Beobachtungszeile | undefined) => (b ? { betrag: b.betrag } : {});
  return [
    ...e.depots.map((d) => ({ art: "depot" as const, id: d.id, name: d.bezeichnung, ...betrag(depotwertVon(e, d.id, heute)), zaehlt: d.vorsorgezielId === ziel.id })),
    ...e.konten.flatMap((k) => {
      const p = { art: "konto" as const, id: k.id, name: k.bezeichnung, betrag: stand(k), zaehlt: istVorsorgekonto(k), klasse: k.klasse };
      return istAktiv(k) || (p.zaehlt && p.betrag !== 0) ? [p] : [];
    }),
    ...e.gegenstaende.filter(wirdGefuehrt).map((g) => ({ art: "vermoegenswert" as const, id: g.id, name: g.bezeichnung, ...betrag(wertVon(e, g.id, heute)), zaehlt: g.vorsorgezielId === ziel.id })),
  ];
}
