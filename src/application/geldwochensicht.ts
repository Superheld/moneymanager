// „In welcher Woche habe ich wie viel Geld zur Verfügung?" — je Konto und zusammen.
//
// Dieselbe Vorschau wie „Reicht das Geld?" (`liquideVorschauen` in `analysesichten.ts`),
// nach Wochen zusammengefasst (`core/geldJeWoche.ts`). Beide Sichten fragen dieselbe
// Funktion nach ihren Konten, Regeln und Budgets: wählte diese hier selbst aus, zeigte sie
// früher oder später einen anderen Stand als die Kurve.

import {
  analyseLaden,
  kontovorschauen,
  LIQUIDITAET_TAGE,
  liquideVorschauen,
  type AnalyseDeps,
  type Vorschaubasis,
} from "./analysesichten";
import { geldJeWoche, istLiquide, type Cent, type Geldwoche } from "../core";

/** Ein Stand und wie er sich Woche für Woche entwickelt. */
export interface Wochenreihe {
  /** Der Stand heute, bevor abgeht, was heute noch fällig ist; Vormerkungen sind abgezogen. */
  readonly start: Cent;
  readonly wochen: readonly Geldwoche[];
}

/** Ein liquides Konto mit seinen Wochen. */
export interface Kontowochen extends Wochenreihe {
  readonly kontoId: string;
  readonly name: string;
}

export interface Geldwochensicht {
  /**
   * Alle Konten zusammen. Eine Umbuchung zwischen zweien von ihnen fehlt darin; bei den
   * einzelnen Konten steht sie. Ohne liquides Konto ist `wochen` leer.
   */
  readonly summe: Wochenreihe;
  readonly konten: readonly Kontowochen[];
}

/**
 * Das Geld je Woche über `tage` Tage ab heute.
 *
 * Die Vorgabe ist das Fenster der Liquiditätsvorschau, damit beide Sichten dieselbe
 * Reichweite haben. Wer nur die nächsten Wochen zeigt, nimmt die ersten der Liste: das
 * ändert keine Zahl darin, weil jede Woche nur von den Tagen bis zu ihr abhängt.
 */
export function analyseGeldJeWoche(basis: Vorschaubasis, heute: string, tage = LIQUIDITAET_TAGE): Geldwochensicht {
  const vorschauen = liquideVorschauen(basis, heute, tage);
  const namen = new Map(basis.konten.map((k) => [k.id, k.bezeichnung]));
  return {
    summe: {
      start: vorschauen.reduce((s, v) => s + v.start, 0),
      wochen: geldJeWoche(vorschauen),
    },
    konten: vorschauen.map((v) => ({
      kontoId: v.kontoId,
      name: namen.get(v.kontoId) ?? v.kontoId,
      start: v.start,
      wochen: geldJeWoche([v]),
    })),
  };
}

/** Die Nachfrage dazu: lädt den Bestand am Ort der Daten, zurück kommt nur die Sicht. */
export async function geldJeWocheLaden(deps: AnalyseDeps, heute: string): Promise<Geldwochensicht> {
  return analyseGeldJeWoche(await analyseLaden(deps), heute);
}

// ── Ein Konto, die nächsten Wochen ───────────────────────────────────────────────────

/** So viele Wochen zeigt die Kontoseite; die erste beginnt heute und ist meist kürzer. */
export const KONTOWOCHEN = 5;

/** Die nächsten Wochen EINES Kontos. */
export interface Kontoausblick {
  readonly kontoId: string;
  /** Wie `Wochenreihe.start`: der Stand heute, Vormerkungen abgezogen. */
  readonly start: Cent;
  /** Ohne die einzelnen Tage: sie zeigt die Kontoseite nicht. */
  readonly wochen: readonly Omit<Geldwoche, "tage">[];
}

/** Nur, was die Vorschau liest — Belege, Vermögen und Vorsorge braucht sie nicht. */
export type KontoausblickDeps = Pick<
  AnalyseDeps,
  "ledger" | "kontoRepo" | "kategorieRepo" | "budgetRepo" | "regelRepo" | "zuordnungRepo" | "vormerkungRepo" | "erkennungRepo"
>;

/**
 * Die nächsten `KONTOWOCHEN` Wochen eines Kontos: für ein liquides dieselben Zahlen wie in
 * `geldJeWocheLaden`. `null`, wenn es das Konto nicht gibt oder niemand es mehr führt — dann
 * hat es keine nächsten Wochen.
 */
export async function kontowochenLaden(deps: KontoausblickDeps, kontoId: string, heute: string): Promise<Kontoausblick | null> {
  return kontoausblickAus(await vorschaubasisLaden(deps), kontoId, heute);
}

async function vorschaubasisLaden(deps: KontoausblickDeps): Promise<Vorschaubasis> {
  const [buchungen, konten, kategorien, budgets, regeln, zuordnungen, vormerkungen, erkennungen] = await Promise.all([
    deps.ledger.alle(),
    deps.kontoRepo.alle(),
    deps.kategorieRepo.alle(),
    deps.budgetRepo.alle(),
    deps.regelRepo.alle(),
    deps.zuordnungRepo.alle(),
    deps.vormerkungRepo.alle(),
    deps.erkennungRepo.alle(),
  ]);
  const vertragJeBuchung = new Map<string, string>();
  for (const z of zuordnungen) if (z.vertragId) vertragJeBuchung.set(z.istbuchungId, z.vertragId);
  return { buchungen, konten, kategorien, budgets, regeln, vertragJeBuchung, vormerkungen, erkennungen };
}

export function kontoausblickAus(basis: Vorschaubasis, kontoId: string, heute: string): Kontoausblick | null {
  // Die liquiden Konten bleiben in der Auswahl, auch wenn nur eines gefragt ist: an ihnen
  // erkennt die Vorschau eine vorgemerkte Umbuchung zwischen eigenen Konten.
  const vorschau = kontovorschauen(basis, (k) => istLiquide(k) || k.id === kontoId, heute, KONTOWOCHEN * 7)
    .find((v) => v.kontoId === kontoId);
  if (!vorschau) return null;
  return {
    kontoId,
    start: vorschau.start,
    wochen: geldJeWoche([vorschau]).slice(0, KONTOWOCHEN).map(({ tage: _, ...w }) => w),
  };
}

// ── Alle Wochen des Fensters, je Konto oder zusammen ─────────────────────────────────

/** Eine Woche auf der erwarteten Linie: `anfang` + Σ `posten` − `budgets` = `ende`. */
export interface Ausblickswoche {
  readonly von: string;
  readonly bis: string;
  readonly anfang: Cent;
  readonly ende: Cent;
  /** Der tiefste Tag dieser Woche; er kann unter dem Stand am Ende liegen. */
  readonly tiefstand: Cent;
  readonly tiefstandAm: string;
  /** Was die Budgets in dieser Woche voraussichtlich brauchen, positiv. */
  readonly budgets: Cent;
  readonly posten: Geldwoche["posten"];
}

export interface Geldausblick {
  /** Die Konten für den Alltag, zur Wahl. */
  readonly konten: readonly { readonly id: string; readonly name: string }[];
  /** Welches gezeigt ist; `null`: alle zusammen. */
  readonly kontoId: string | null;
  /** Der erste Tag im Minus. */
  readonly minusAb?: string;
  /** Leer ohne ein solches Konto. */
  readonly wochen: readonly Ausblickswoche[];
}

/** Die Wochen eines Kontos oder aller zusammen; ein Konto, das es hier nicht gibt, zeigt alle. */
export async function geldausblickLaden(deps: KontoausblickDeps, kontoId: string | null, heute: string): Promise<Geldausblick> {
  const sicht = analyseGeldJeWoche(await vorschaubasisLaden(deps), heute);
  const konto = sicht.konten.find((k) => k.kontoId === kontoId);
  const { start, wochen } = konto ?? sicht.summe;
  const minusAb = wochen.find((w) => w.erwartet.minusAb)?.erwartet.minusAb;
  return {
    konten: sicht.konten.map((k) => ({ id: k.kontoId, name: k.name })),
    kontoId: konto?.kontoId ?? null,
    ...(minusAb ? { minusAb } : {}),
    wochen: wochen.map((w, i) => ({
      von: w.von,
      bis: w.bis,
      anfang: i === 0 ? start : wochen[i - 1].stand.erwartet,
      ende: w.stand.erwartet,
      tiefstand: w.erwartet.tiefstand,
      tiefstandAm: w.erwartet.tiefstandAm,
      budgets: w.budgetanteil,
      posten: w.posten,
    })),
  };
}
