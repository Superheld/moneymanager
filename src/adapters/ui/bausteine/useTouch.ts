// Bedient ein Finger das Gerät? Die zweite Frage, die die Oberfläche in JavaScript
// stellen muss — neben `useSchmal`, aber eine ANDERE: nicht wie breit das Fenster ist,
// sondern womit gezeigt wird.
//
// **Warum nicht die Breite.** Ein schmales Fenster am Rechner hat eine Tastatur und eine
// Maus; ein Tablet hat ein breites Fenster und keine von beiden. Wo es um die
// Bildschirmtastatur geht (`Modal`: kein Schreibfeld fokussieren, das sie aufspringen
// lässt), zählt die Bedienart. `(hover: none) and (pointer: coarse)` heisst: der
// Hauptzeiger kann nicht schweben und ist grob — ein Finger. Ein Rechner mit Touchscreen
// und Maus meldet `fine` und `hover` und bleibt damit beim Rechner.

import { useSyncExternalStore } from "react";

export const TOUCH_ABFRAGE = "(hover: none) and (pointer: coarse)";

function verfuegbar(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function";
}

function abonnieren(neuZeichnen: () => void): () => void {
  if (!verfuegbar()) return () => {};
  const abfrage = window.matchMedia(TOUCH_ABFRAGE);
  abfrage.addEventListener("change", neuZeichnen);
  return () => abfrage.removeEventListener("change", neuZeichnen);
}

/** Ohne `matchMedia` (jsdom) gilt „kein Touch": die Tests prüfen den Rechner, den Fall mit Finger stellen sie gezielt. */
function lesen(): boolean {
  if (!verfuegbar()) return false;
  return window.matchMedia(TOUCH_ABFRAGE).matches;
}

export function useTouch(): boolean {
  return useSyncExternalStore(abonnieren, lesen, () => false);
}
