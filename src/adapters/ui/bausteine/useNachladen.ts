// Ein Ergebnis, das ein Bildschirm erst holt, wenn er es zeigt — beim Monatswechsel, beim
// Aufklappen, im Dialog.
//
// Seit 2026-12-06 schicken `uebersicht`, `budgetbereich` und `ruecklagen` nur, was sofort
// zu sehen ist; was dazu nachgefragt wird (der Verlauf eines Budgets, die Buchungen eines
// Monats, die Abschlussvorschau …), rechnet ein eigener Use-Case dort, wo die Daten
// liegen, und im Server-Betrieb geht nur sein Ergebnis über die Leitung. Drei Bereiche
// fragen so nach, und jeder braucht dieselben drei Dinge — deshalb ein Baustein:
//
// - **Ein Ladezustand**, solange die Antwort fehlt: `laedt` ist wahr, `wert` `null`. Der
//   Bildschirm zeigt dann seinen Satz dafür statt einer leeren Liste, die sich als „nichts
//   da" läse.
// - **Die jüngste Frage gewinnt.** Wechselt man den Monat zweimal schnell, kann die erste
//   Antwort nach der zweiten kommen; sie wird verworfen.
// - **Ein Fehler wird gemeldet** (`fehlerMelden`), nie still geschluckt. Danach ist
//   `laedt` falsch und `wert` `null` — der Bildschirm zeigt nicht ewig „lädt".
//
// `laden` ist `null`, solange nichts zu holen ist (nichts aufgeklappt); dann gilt weder
// „lädt" noch ein Wert. Neu geholt wird, wenn sich etwas in `abhaengig` ändert — dort
// steht, wovon die Frage abhängt, und der Stand des Bildschirms, der sich nach jedem
// Neuladen ändert (sonst zeigte ein aufgeklappter Verlauf nach einer Änderung den alten).
//
// **`behalten`** (seit 2026-12-07, für die Analyse): beim Neuladen bleibt der alte Wert
// stehen, bis der neue da ist, `laedt` ist dazwischen wahr. Ein Zeitraumwechsel ersetzt dann
// ein Diagramm durch das nächste, statt es kurz durch „lädt" zu ersetzen — die Analyse
// rechnete bis dahin in der Oberfläche und wechselte ohne Zwischenstand. Ohne die Option
// gilt das Verhalten oben: eine andere Frage (ein anderes Budget) zeigt nie die Antwort
// auf die vorige.

import { useEffect, useState } from "react";
import { fehlerMelden } from "./Meldungen";

export interface Nachgeladen<T> {
  readonly wert: T | null;
  readonly laedt: boolean;
}

export interface Nachladeoptionen {
  /** Den alten Wert stehen lassen, bis der neue da ist (siehe oben). */
  readonly behalten?: boolean;
}

export function useNachladen<T>(laden: (() => Promise<T>) | null, abhaengig: readonly unknown[], optionen: Nachladeoptionen = {}): Nachgeladen<T> {
  const [stand, setStand] = useState<Nachgeladen<T>>({ wert: null, laedt: laden !== null });
  const behalten = optionen.behalten === true;
  useEffect(() => {
    if (!laden) {
      setStand({ wert: null, laedt: false });
      return;
    }
    let aktuell = true;
    setStand((vorher) => ({ wert: behalten ? vorher.wert : null, laedt: true }));
    laden().then(
      (wert) => {
        if (aktuell) setStand({ wert, laedt: false });
      },
      (e: unknown) => {
        if (!aktuell) return;
        fehlerMelden(e);
        setStand((vorher) => ({ wert: behalten ? vorher.wert : null, laedt: false }));
      },
    );
    return () => {
      aktuell = false;
    };
  }, abhaengig);
  return stand;
}
