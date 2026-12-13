// Die eine Stelle, an der die Oberfläche hört, was ein Schreibaufruf geändert hat.
//
// Jeder Schreibaufruf bringt eine Änderungsmeldung mit (`application/aenderungsmeldung.ts`),
// lokal wie über die Leitung; die Tür verteilt sie (`dienstzugang.ts`, `beiAenderung`). Ein
// Bildschirm, der etwas zeigt, meldet sich hier an und entscheidet selbst, ob ihn die Meldung
// betrifft (`betrifft`, `buchungslisteBetroffen`) und was er dann neu fragt — heute der
// Kontoauszug (`nachMeldung` in `kontoauszug/KontenScreen.tsx`, mit `useSeitenweise.abgleichen`).
//
// **Warum hier und nicht im Dialog, der geschrieben hat:** bis dahin sagte der Dialog dem
// Bildschirm, was er vermutlich geändert hatte (`Buchungsaenderung`), und jeder Bildschirm,
// der eine Änderung auslöste, musste wissen, wer sonst noch davon abhing. Jetzt kommt die
// Meldung vom Ort der Daten, und wer etwas zeigt, hört sie, gleich wer geschrieben hat.
//
// **Hier wird nichts gespeichert.** Kein Ergebnis eines anderen Bildschirms, keine Antwort
// zum späteren Wiederverwenden — nur die Meldung, im Augenblick, an die, die gerade
// angemeldet sind. Ein Bildschirm, der nicht offen ist, verpasst sie und lädt beim Öffnen
// ohnehin frisch.

import { useEffect, useRef } from "react";
import type { Aenderungsmeldung } from "../../../application";
import { beiAenderung } from "../../dienstzugang";

/** Hört jede Änderungsmeldung, solange die Komponente steht. Der jüngste `hoerer` gilt. */
export function useAenderung(hoerer: (meldung: Aenderungsmeldung) => void): void {
  const aktuell = useRef(hoerer);
  aktuell.current = hoerer;
  useEffect(() => beiAenderung((m) => aktuell.current(m)), []);
}
