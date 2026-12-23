// Was ein Bereich vom Rahmen braucht, ohne ihn zu kennen: woandershin gehen, sperren.
//
// Ein Kontext und kein Import, weil der Rahmen die Registrierung kennt und sie jeden
// Bereich: ein Bereich, der ihn importierte, erreichte darüber alle anderen, an der
// Rangfolge vorbei (`architektur.test.ts`, „Die neue Oberfläche").

import { createContext, useContext, type ComponentType } from "react";
import type { ScreenId } from "../../bausteine/AppShell";

export type BereichId =
  | "uebersicht"
  | "vertraege"
  | "budgets"
  | "ruecklagen"
  | "vorsorge"
  | "aufgaben"
  | "konten"
  | "vermoegen"
  | "analyse"
  | "einstellungen";

export interface Rahmen {
  /** Womit der Bereich geöffnet wurde, z. B. die Kennung eines Kontos. */
  readonly angabe?: string;
  readonly oeffnen: (bereich: BereichId, ziel?: { readonly seite?: string; readonly angabe?: string }) => void;
  /**
   * Die Angabe des offenen Bereichs wechseln (ein anderes Konto), ohne eine Stelle für den
   * Zurück-Knopf: wer drei Konten ansieht, will danach mit EINEM Schritt zurück.
   */
  readonly angabeSetzen: (angabe: string) => void;
  /**
   * Denselben Bereich in der alten Oberfläche zeigen; „Zurück" führt wieder hierher. `screen`,
   * wo die alte die Sache in einem anderen Bereich führt (ein Konto ändern).
   */
  readonly altOeffnen: (bereich: BereichId, screen?: ScreenId) => void;
  readonly sperren: () => void;
  /**
   * Das Blatt eines Budgets. Hereingereicht, weil das Blatt einer Buchung es öffnet und als
   * Baustein keinen Bereich kennt: die Rücklagen zeigen dasselbe Blatt und kennen keine Budgets.
   */
  readonly BudgetBlatt?: ComponentType<{ readonly budget: { readonly id: string; readonly name: string }; readonly onSchliessen: () => void }>;
  /** Das Blatt eines Vertrags, aus demselben Grund. */
  readonly VertragBlatt?: ComponentType<{ readonly vertrag: { readonly id: string; readonly name: string }; readonly onSchliessen: () => void }>;
}

/** Ohne Rahmen (Test eines einzelnen Bereichs) tun die Wege nichts. */
export const RahmenKontext = createContext<Rahmen>({ oeffnen: () => {}, angabeSetzen: () => {}, altOeffnen: () => {}, sperren: () => {} });

export function useRahmen(): Rahmen {
  return useContext(RahmenKontext);
}
