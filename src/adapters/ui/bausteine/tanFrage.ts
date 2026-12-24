// Die Rückfrage der Bank als Zustand, ohne ihr Aussehen: das zeichnet jede Oberfläche selbst.

import { useCallback, useState } from "react";
import type { TanHerausforderung } from "../../../application/fints/abrufPort";

/** Eine offene Rückfrage: was die Bank will, und der Weg, die Antwort zurückzugeben. */
export interface TanFrage {
  readonly herausforderung: TanHerausforderung;
  readonly antworten: (tan: string | undefined) => void;
}

/**
 * Die Rückfrage als Zustand eines Screens — gebraucht beim Abrufen, beim Prüfen und beim
 * Anlegen eines Bankzugangs, in der alten (`TanDialog`) und in der neuen Oberfläche
 * (`neu/fints/Bankfrage`), überall dieselbe.
 *
 * Der Rückgabewert `frageTan` ist ein `TanFrager` und wird so an den Adapter gereicht.
 * Sein zweiter Parameter ist der Grund für diesen Hook: bei decoupled beantwortet niemand
 * die Frage im Dialog, sondern die Bank, und der Adapter zieht sie dann zurück. Wer nur
 * `antworten` kennt, bekommt das nie mit — der Hinweis blieb bis zum Wegklicken stehen.
 */
export function useTanFrage() {
  const [tanFrage, setTanFrage] = useState<TanFrage | null>(null);

  const frageTan = useCallback(
    (h: TanHerausforderung, zurueckgezogen?: AbortSignal) =>
      new Promise<string | undefined>((antworten) => {
        const frage: TanFrage = { herausforderung: h, antworten };
        setTanFrage(frage);
        zurueckgezogen?.addEventListener(
          "abort",
          () => {
            // Nur die EIGENE Frage wegnehmen: bis das Signal kommt, kann längst eine
            // zweite offen sein (ein Abruf über mehrere Konten fragt mehrfach), und die
            // gehört nicht dieser hier.
            setTanFrage((aktuell) => (aktuell === frage ? null : aktuell));
            antworten(undefined);
          },
          { once: true },
        );
      }),
    [],
  );

  return { tanFrage, tanFrageSchliessen: () => setTanFrage(null), frageTan };
}
