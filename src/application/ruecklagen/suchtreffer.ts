// Die Suche nach einer Buchung im Bereich Rücklagen: jedes Wort muss treffen, im Namen, im Datum
// oder am Anfang des Betrags.

import type { Cent } from "../../core";

export function suchtreffer(suche: string): (b: { readonly name: string; readonly datum: string; readonly betrag: Cent }) => boolean {
  const worte = suche.toLowerCase().split(/\s+/).filter(Boolean);
  return ({ name, datum, betrag }) => {
    const klein = name.toLowerCase();
    // Der Betrag in Haupteinheiten, mit Punkt und mit Komma: wer „1199" oder „1199,00"
    // tippt, meint dieselbe Zahlung.
    const zahl = (Math.abs(betrag) / 100).toFixed(2);
    return worte.every((w) => klein.includes(w) || datum.includes(w) || zahl.startsWith(w.replace(",", ".")));
  };
}
