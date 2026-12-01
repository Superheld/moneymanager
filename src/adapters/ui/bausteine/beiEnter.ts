// Enter bestätigt — der Handgriff, der sonst an jedem Feld einzeln fehlt.
//
// Wer eine PIN oder TAN tippt, hat beide Hände auf der Tastatur. Zur Maus zu greifen, um
// einen Knopf zu treffen, ist genau an dieser Stelle der unnötigste Weg — und es fällt
// erst auf, wenn man es zum zwanzigsten Mal tut.
//
// **Leere Eingabe tut nichts.** Ein Abbruch geschieht über das Schliessen, nicht über ein
// leeres Enter, das wie ein Versehen aussieht: der Dialog verschwände, und niemand wüsste,
// ob abgebrochen oder abgeschickt wurde. Deshalb `aktiv`, und deshalb ist die Vorgabe
// `true` nur für Fälle ohne Eingabefeld gedacht.
//
// **Die Taste ist in JEDEM Fall verbraucht, auch wenn `aktiv` nein sagt.** Ein Feld mit
// `beiEnter` hat für Enter eine eigene Antwort, und „jetzt nicht" ist eine. Seit `Modal`
// Enter in einem Feld als Hauptaktion liest, hiesse ein unverbrauchtes Enter sonst: das
// Feld lehnt ab (leere TAN), und der Dialog schickt trotzdem ab — genau der Fall, gegen
// den `aktiv` steht. Und mit Bedingung erfüllt liefe die Handlung zweimal.
//
// **Wann man es noch braucht.** In einem `Modal` speichert Enter von selbst (dort
// nachlesen). `beiEnter` ist für ein Feld AUSSERHALB eines Dialogs (der Sperrbildschirm,
// eine Karte) und für eines, das Enter nur unter einer Bedingung gelten lässt.

import type { KeyboardEvent } from "react";

export function beiEnter(handler: () => void, aktiv = true) {
  return (e: KeyboardEvent) => {
    if (e.key !== "Enter") return;
    // Verbraucht: weder ein umgebendes Formular (ein Neuladen der ganzen Seite) noch der
    // Dialog darum herum sollen dieselbe Taste noch einmal deuten.
    e.preventDefault();
    if (aktiv) handler();
  };
}
