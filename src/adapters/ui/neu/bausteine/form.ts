// Handy-Form oder breite Form: die Schwelle steht genau hier.
//
// Eine Medienabfrage kann keine CSS-Variable lesen, deshalb stünde die Zahl sonst zweimal
// da (so bei `useSchmal` und `app.css`). Die breite Form ist noch nicht endgültig: hier
// fragt sie nur JavaScript, schreibt das Ergebnis als `data-neu` ans Wurzelelement, und
// `neu.css` hängt sich daran. Die Schwelle ändert man hier, die Anordnung im Abschnitt
// „Breit" von `neu.css`.
//
// Am Wurzelelement und nicht am Rahmen, weil Blätter und Auswahllisten per Portal am `body`
// hängen und dieselbe Form brauchen.

import { useLayoutEffect, useSyncExternalStore } from "react";

export const BREIT_ABFRAGE = "(min-width: 1000px)";

const abfrage = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(BREIT_ABFRAGE) : null);

function abonnieren(h: () => void): () => void {
  const a = abfrage();
  a?.addEventListener("change", h);
  return () => a?.removeEventListener("change", h);
}

/** Ohne `matchMedia` (jsdom) gilt die Handy-Form: sie ist die Grundform dieser Oberfläche. */
export function useBreit(): boolean {
  return useSyncExternalStore(abonnieren, () => abfrage()?.matches ?? false, () => false);
}

/** Setzt `data-neu` für die Dauer der neuen Oberfläche; die alte bleibt davon unberührt. */
export function useFormAmWurzelelement(breit: boolean): void {
  useLayoutEffect(() => {
    const wurzel = document.documentElement;
    wurzel.dataset.neu = breit ? "breit" : "handy";
    return () => {
      delete wurzel.dataset.neu;
    };
  }, [breit]);
}
