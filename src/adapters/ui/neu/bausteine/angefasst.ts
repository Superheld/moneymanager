// Ein Feld sagt seinem Formular, dass jemand etwas eingegeben hat. Ein Kontext und kein
// `onInput` am Formular: Auswahl, Kalender und Wahlknöpfe schreiben, ohne dass eines ausgelöst
// wird. Ausserhalb eines Formulars (ein Suchfeld) hört niemand zu.

import { createContext, useContext } from "react";

export const Angefasst = createContext<() => void>(() => {});

export function useAngefasst(): () => void {
  return useContext(Angefasst);
}
