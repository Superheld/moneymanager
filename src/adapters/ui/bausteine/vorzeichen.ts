// Das Vorzeichen eines getippten Betrags — für beide Oberflächen: `Richtungswahl` in der alten
// Maske, `Betragsfeld` in der neuen. Warum Höhe und Richtung zwei Angaben sind, steht in
// `src/core/buchung/CLAUDE.md`, „Das Vorzeichen ist die Richtung".

/** Ab- oder Zufluss — die Richtung als eigene Grösse neben der Höhe. */
export type Richtung = "ab" | "zu";

/**
 * Ein getipptes oder eingefügtes Vorzeichen ist eine Richtungsangabe und wird als solche
 * genommen: es wandert aus dem Feld in die Auswahl daneben, statt abgewiesen zu werden.
 *
 * Wer einen Betrag von woanders hereinkopiert, bringt das Vorzeichen mit — es dort stumm
 * zu verschlucken hiesse, die Hälfte der Angabe wegzuwerfen. Erkannt werden dieselben
 * Schreibweisen wie in `parseBetrag`: vorne, hinten, oder Klammern für negativ.
 */
export function vorzeichenAbspalten(text: string): { rest: string; richtung?: Richtung } {
  const klammer = /^\s*\((.*)\)\s*$/.exec(text);
  if (klammer) return { rest: klammer[1], richtung: "ab" };
  const vorne = /^\s*([-−+])\s*/.exec(text);
  if (vorne) return { rest: text.slice(vorne[0].length), richtung: vorne[1] === "+" ? "zu" : "ab" };
  const hinten = /\s*([-−+])\s*$/.exec(text);
  if (hinten) return { rest: text.slice(0, hinten.index), richtung: hinten[1] === "+" ? "zu" : "ab" };
  return { rest: text };
}
