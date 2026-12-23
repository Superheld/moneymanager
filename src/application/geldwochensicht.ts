// „In welcher Woche habe ich wie viel Geld zur Verfügung?" — je Konto und zusammen.
//
// Dieselbe Vorschau wie „Reicht das Geld?" (`liquideVorschauen` in `analysesichten.ts`),
// nach Wochen zusammengefasst (`core/geldJeWoche.ts`). Beide Sichten fragen dieselbe
// Funktion nach ihren Konten, Regeln und Budgets: wählte diese hier selbst aus, zeigte sie
// früher oder später einen anderen Stand als die Kurve.

import { analyseLaden, LIQUIDITAET_TAGE, liquideVorschauen, type AnalyseDeps, type Analysebasis } from "./analysesichten";
import { geldJeWoche, type Cent, type Geldwoche } from "../core";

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
export function analyseGeldJeWoche(basis: Analysebasis, heute: string, tage = LIQUIDITAET_TAGE): Geldwochensicht {
  const vorschauen = liquideVorschauen(basis, heute, tage);
  return {
    summe: {
      start: vorschauen.reduce((s, v) => s + v.start, 0),
      wochen: geldJeWoche(vorschauen),
    },
    konten: vorschauen.map((v) => ({
      kontoId: v.kontoId,
      name: basis.kontoNamen.get(v.kontoId) ?? v.kontoId,
      start: v.start,
      wochen: geldJeWoche([v]),
    })),
  };
}

/** Die Nachfrage dazu: lädt den Bestand am Ort der Daten, zurück kommt nur die Sicht. */
export async function geldJeWocheLaden(deps: AnalyseDeps, heute: string): Promise<Geldwochensicht> {
  return analyseGeldJeWoche(await analyseLaden(deps), heute);
}
