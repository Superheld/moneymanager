// Die Seiten der Vorsorge in der neuen Oberfläche: Stand (samt „So ist das gerechnet") und
// Details. Je Seite ein Aufruf, und er trägt nur, was dort steht.
//
// Was da ist und was das Ziel verlangt, kommt aus `vorsorgeAus`, derselben Rechnung wie die
// Karte im alten Bereich Vermögen. Dazu kommt hier nur, was laufend überwiesen wird: das fragt
// niemand ab, es steht in den Verträgen.

import {
  addMonate,
  istVorsorgekonto,
  istVorsorgeregel,
  kostenJeMonat,
  monateZwischen,
  parseIso,
  tageImMonat,
  toIso,
  vertragLaeuft,
  vorsorgeaussicht,
  vorsorgevermoegen,
  type Cent,
  type LaufendeSparrate,
  type Verbindlichkeit,
  type Vertrag,
  type Vorsorgeaussicht,
  type Vorsorgeposten,
  type Vorsorgestand,
  type Vorsorgezielannahme,
  type Zahlungskonto,
  type Zahlungsregel,
} from "../../core";
import type { VertragRepository, ZahlungsregelRepository } from "../ports";
import { vermoegensbestandLaden } from "../vermoegen/vermoegensichten";
import { vorsorgeAus, type VorsorgeDeps } from "./vorsorge";
import { entfernbar } from "./vorsorgePflege";

/** So viele Monate zeigt der Verlauf, der laufende eingeschlossen. */
const VERLAUF_MONATE = 6;

export interface VorsorgeseitenDeps extends VorsorgeDeps {
  readonly vertragRepo: VertragRepository;
  readonly regelRepo: ZahlungsregelRepository;
}

/** Ein Vertrag, der laufend in die Vorsorge überweist. */
export interface Vorsorgerate {
  readonly vertragId: string;
  readonly name: string;
  /** Auf den Monat verteilt, positiv. */
  readonly jeMonat: Cent;
  /** Der letzte Tag, wenn einer feststeht: danach kommt nichts mehr dazu. */
  readonly ende?: string;
}

/**
 * Dieselbe Grenze wie in der Ergebnisrechnung (`istVorsorgeregel`), mit einer Ausnahme: ein
 * Vertrag, der eine Schuld abzahlt. Er baut Vermögen auf, aber nichts, das je ausgezahlt
 * wird, und hier entschiede er sonst mit, ob es reicht.
 */
function vorsorgeraten(
  konten: readonly Zahlungskonto[],
  regeln: readonly Zahlungsregel[],
  vertraege: readonly Vertrag[],
  schulden: readonly Verbindlichkeit[],
  heute: string,
): Vorsorgerate[] {
  const vorsorgeKonten = new Set(konten.filter(istVorsorgekonto).map((k) => k.id));
  const zahltSchuld = new Set(schulden.map((s) => s.vertragId));
  const nachId = new Map(vertraege.map((v) => [v.id, v]));
  return regeln
    .flatMap((r): Vorsorgerate[] => {
      const v = r.vertragId ? nachId.get(r.vertragId) : undefined;
      if (!v || r.betrag >= 0 || !vertragLaeuft(v, heute) || zahltSchuld.has(v.id) || !istVorsorgeregel({ vorsorgeKonten }, r)) return [];
      return [{ vertragId: v.id, name: v.anbieter, jeMonat: -kostenJeMonat(r), ...(v.ende ? { ende: v.ende } : {}) }];
    })
    .sort((a, b) => b.jeMonat - a.jeMonat || a.name.localeCompare(b.name));
}

async function laden(deps: VorsorgeseitenDeps, heute: string) {
  const [ziele, annahmen, bestand, konten, vertraege, regeln] = await Promise.all([
    deps.vorsorgeRepo.ziele(),
    deps.vorsorgeRepo.annahmen(),
    vermoegensbestandLaden(deps),
    // Alle: im Bestand fehlt ein Konto, dessen Stand als Depot zählt, und gerade dorthin geht ein Sparplan.
    deps.kontoRepo.alle(),
    deps.vertragRepo.alle(),
    deps.regelRepo.alle(),
  ]);
  const sicht = vorsorgeAus(ziele, annahmen, bestand, heute);
  if (!sicht) return null;
  const raten = vorsorgeraten(konten, regeln, vertraege, bestand.verbindlichkeiten, heute);
  return {
    sicht,
    bestand,
    annahmen: annahmen.filter((a) => a.zielId === sicht.ziel.id),
    raten,
    jeMonat: raten.reduce((s, r) => s + r.jeMonat, 0),
  };
}

// ── Der Stand ────────────────────────────────────────────────────────────────────────

/** Ein Eintrag der Reihe, wie ihn das Formular zeigt. */
export interface Vorsorgeangaben extends Omit<Vorsorgezielannahme, "zielId"> {
  /** Ohne ihn gälte heute nichts mehr: er lässt sich ändern, aber nicht entfernen. */
  readonly bleibt?: true;
}

export interface Vorsorgeueberblick {
  readonly zielId: string;
  /** Was heute für das Ziel da ist. */
  readonly angelegt: Cent;
  /** Was laufend dazukommt, aus den Verträgen. */
  readonly jeMonat: Cent;
  /** Was heute gilt. */
  readonly annahme: Vorsorgeangaben;
  /** Die ganze Reihe, die älteste zuerst. */
  readonly annahmen: readonly Vorsorgeangaben[];
  readonly stand: Pick<Vorsorgestand, "luecke" | "kapitalbedarf" | "hochgerechnet">;
  /** Geschätzt: gerechnet mit der Rendite, die jemand angenommen hat. */
  readonly aussicht: Vorsorgeaussicht;
}

/** `null`, solange kein Ziel angelegt ist. */
export async function vorsorgeueberblickLaden(deps: VorsorgeseitenDeps, heute: string): Promise<Vorsorgeueberblick | null> {
  const b = await laden(deps, heute);
  if (!b) return null;
  const { ziel, annahme, vermoegen, stand } = b.sicht;
  const angaben = (a: Vorsorgezielannahme): Vorsorgeangaben => ({
    abMonat: a.abMonat,
    zielMonat: a.zielMonat,
    wunschMonatlich: a.wunschMonatlich,
    renteMonatlich: a.renteMonatlich,
    entnahmeMonate: a.entnahmeMonate,
    renditeBp: a.renditeBp,
    ...(entfernbar(b.annahmen, a.abMonat, heute.slice(0, 7)) ? {} : { bleibt: true as const }),
  });
  const raten = b.raten.map((r): LaufendeSparrate => ({ jeMonat: r.jeMonat, ...(r.ende ? { monate: monateZwischen(heute, r.ende) } : {}) }));
  return {
    zielId: ziel.id,
    angelegt: vermoegen.netto,
    jeMonat: b.jeMonat,
    annahme: angaben(annahme),
    annahmen: b.annahmen.map(angaben),
    stand: { luecke: stand.luecke, kapitalbedarf: stand.kapitalbedarf, hochgerechnet: stand.hochgerechnet },
    aussicht: vorsorgeaussicht(annahme, stand, raten),
  };
}

// ── Details: was zählt, was dazukommt, wie es sich entwickelt hat ────────────────────

export interface Vorsorgedetails {
  /** Geht auf `angelegt` im Stand auf; was dabeisteht und nicht zählt, sagt es (`verrechnungskonto.zaehlt`). */
  readonly posten: readonly Vorsorgeposten[];
  readonly raten: readonly Vorsorgerate[];
  /** Je Monat, was an seinem letzten Tag da war; im laufenden heute. Der älteste zuerst. */
  readonly verlauf: readonly { readonly monat: string; readonly angelegt: Cent }[];
}

/** `null`, solange kein Ziel angelegt ist. */
export async function vorsorgedetailsLaden(deps: VorsorgeseitenDeps, heute: string): Promise<Vorsorgedetails | null> {
  const b = await laden(deps, heute);
  if (!b) return null;
  const erster = { ...parseIso(heute), d: 1 };
  return {
    posten: b.sicht.posten,
    raten: b.raten,
    verlauf: Array.from({ length: VERLAUF_MONATE }, (_, i) => {
      const m = addMonate(erster, i + 1 - VERLAUF_MONATE);
      const letzter = toIso({ ...m, d: tageImMonat(m.y, m.m) });
      const stichtag = letzter < heute ? letzter : heute;
      return { monat: letzter.slice(0, 7), angelegt: vorsorgevermoegen(b.bestand, b.sicht.ziel.id, stichtag).netto };
    }),
  };
}
