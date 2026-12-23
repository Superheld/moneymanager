// Welche Oberfläche dieses Gerät zeigt: die alte oder die neue (`ui/neu/`).
//
// **Je Gerät und nicht im Bestand.** Wer am Handy die neue ausprobiert, soll sie nicht auf
// dem Rechner daneben umgestellt bekommen, und eine Wahl zwischen zwei Oberflächen ist keine
// Angabe über den Haushalt. Deshalb `localStorage` und keine Zeile in `einstellung`.
//
// **Speichern darf scheitern** (privates Fenster, gesperrte Website-Daten): dann gilt die
// Wahl bis zum nächsten Start, und danach wieder die alte Oberfläche. Ohne den Rückhalt im
// Speicher täte der Knopf in so einem Fenster nichts, und niemand sagte warum.
//
// Gelesen wird EINMAL. Läse jeder Aufruf neu, wechselte ein zweites Browser-Fenster die
// Oberfläche dieses hier, mitten in einer Eingabe, beim nächsten Zeichnen.

import { useSyncExternalStore } from "react";

export type Oberflaeche = "alt" | "neu";

export const OBERFLAECHE_SCHLUESSEL = "moneymanager.oberflaeche";

let gewaehlt: Oberflaeche | null = null;
const hoerer = new Set<() => void>();

function gespeichert(): Oberflaeche {
  try {
    return window.localStorage.getItem(OBERFLAECHE_SCHLUESSEL) === "neu" ? "neu" : "alt";
  } catch {
    return "alt";
  }
}

export function oberflaeche(): Oberflaeche {
  gewaehlt ??= gespeichert();
  return gewaehlt;
}

export function oberflaecheWaehlen(neu: Oberflaeche): void {
  gewaehlt = neu;
  try {
    // Die Vorgabe wird nicht gespeichert, sondern der Eintrag entfernt: ein Gerät, das zur
    // alten zurückkehrt, sieht danach aus wie eines, das nie gewechselt hat.
    if (neu === "neu") window.localStorage.setItem(OBERFLAECHE_SCHLUESSEL, "neu");
    else window.localStorage.removeItem(OBERFLAECHE_SCHLUESSEL);
  } catch {
    // siehe oben: die Wahl gilt bis zum nächsten Start
  }
  for (const h of hoerer) h();
}

function abonnieren(h: () => void): () => void {
  hoerer.add(h);
  return () => hoerer.delete(h);
}

export function useOberflaeche(): Oberflaeche {
  return useSyncExternalStore(abonnieren, oberflaeche, () => "alt");
}
