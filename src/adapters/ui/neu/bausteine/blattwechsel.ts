// Zwei Spalten: links die Liste, rechts das Blatt. Beide sind zugleich bedienbar, und daraus
// folgen drei Fragen, die es am Handy nicht gibt, weil das Blatt dort alles andere sperrt:
//
// - **Was wird aus dem offenen Blatt, wenn links jemand etwas anderes antippt?** Es geht samt
//   allem, was aus ihm heraus offen ist, zu, und erst dann geht das neue auf. Vorher und nicht
//   danach: sonst zeigte dasselbe Blatt eine andere Sache und behielte seinen Zustand (ein
//   Formular stünde mit den Werten des vorigen Vertrags beim nächsten).
// - **Was, wenn darin etwas eingegeben ist?** Dann fragt das Formular erst (`Formular.tsx`).
// - **Welche Zeile ist offen?** Die, die zuletzt geöffnet hat.
//
// Die Antworten stehen hier, einmal; was sich antippen lässt, fragt `useOeffner`. Ein Bereich
// merkt davon nichts.

import { createContext, useContext, useEffect, useId, useRef, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { formLesen, zweispaltig } from "./form";
import { alleBlaetterSchliessen, blaetterAbonnieren, blaetterOffen } from "./verlauf";

/** Steht in einem Blatt: was dort angetippt wird, öffnet daraus und ersetzt es nicht. */
export const ImBlatt = createContext(false);

/** Die Kennung der Zeile, in der ein Knopf steht: er öffnet für sie. */
export const InZeile = createContext<string | null>(null);

type Fragen = (tun: () => void) => void;

/** Die Formulare mit Eingaben, die noch nicht gespeichert sind, das oberste zuletzt. */
const ungespeichert: Fragen[] = [];
/** Die Zeile, aus der das offene Blatt kommt. */
let quelle: string | null = null;

/**
 * Etwas tun, das das offene Blatt ersetzt oder verlässt. `element` ist das Angetippte: dorthin
 * geht der Fokus zurück, wenn das neue Blatt schliesst (Safari gibt ihn einem Knopf nicht selbst).
 */
export function blattWechseln(tun: () => void, element?: HTMLElement, kennung: string | null = null): void {
  const daneben = zweispaltig(formLesen());
  const los = () => {
    if (daneben) {
      element?.focus({ preventScroll: true });
      // Sofort und nicht im selben Zug wie das Öffnen: sonst bliebe das alte Blatt stehen und
      // bekäme nur eine andere Sache.
      if (blaetterOffen() > 0) flushSync(alleBlaetterSchliessen);
    }
    quelle = kennung;
    tun();
  };
  const fragen = ungespeichert[ungespeichert.length - 1];
  if (daneben && fragen) fragen(los);
  else los();
}

export function useBlaetterOffen(): number {
  return useSyncExternalStore(blaetterAbonnieren, blaetterOffen, () => 0);
}

/** Für alles, was sich antippen lässt und woanders etwas zeigt. */
export function useOeffner() {
  const imBlatt = useContext(ImBlatt);
  const zeile = useContext(InZeile);
  const eigene = useId();
  const kennung = zeile ?? eigene;
  const offen = useSyncExternalStore(
    blaetterAbonnieren,
    () => !imBlatt && quelle === kennung && blaetterOffen() > 0,
    () => false,
  );
  return {
    kennung,
    /** Das offene Blatt gehört hierher. */
    offen,
    oeffnen: (tun: () => void, element?: HTMLElement) => (imBlatt ? tun() : blattWechseln(tun, element, kennung)),
  };
}

/** Meldet Eingaben an, die ein Klick in der linken Spalte nicht still wegwerfen darf. */
export function useUngespeichert(fragen: Fragen): { readonly angefasst: () => void; readonly erledigt: () => void } {
  const aktuell = useRef(fragen);
  aktuell.current = fragen;
  const eintrag = useRef<Fragen | null>(null);
  const erledigt = () => {
    if (eintrag.current) ungespeichert.splice(ungespeichert.indexOf(eintrag.current), 1);
    eintrag.current = null;
  };
  useEffect(() => erledigt, []);
  return {
    angefasst: () => {
      if (!eintrag.current) ungespeichert.push((eintrag.current = (tun) => aktuell.current(tun)));
    },
    erledigt,
  };
}
