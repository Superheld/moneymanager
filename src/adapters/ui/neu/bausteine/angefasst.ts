// Ein Feld sagt seinem Formular, dass jemand etwas eingegeben hat. Ein Kontext und kein
// `onInput` am Formular: Auswahl, Kalender und Wahlknöpfe schreiben, ohne dass eines ausgelöst
// wird. Ausserhalb eines Formulars (ein Suchfeld) hört niemand zu.

import { createContext, useContext, useEffect } from "react";

export const Angefasst = createContext<() => void>(() => {});

export function useAngefasst(): () => void {
  return useContext(Angefasst);
}

/** Für etwas, das ausserhalb des Formulars gewählt wird (ein Blatt darüber) und doch dazugehört. */
export function Beruehrt({ wenn }: { wenn: boolean }): null {
  const angefasst = useAngefasst();
  useEffect(() => {
    if (wenn) angefasst();
  }, [wenn]);
  return null;
}
