// Globales Test-Setup für die UI-Tests: jest-dom-Matcher (toBeInTheDocument etc.) und
// Aufräumen nach jedem Test. Nur für Dateien mit jsdom-Umgebung relevant.
import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => cleanup());

// `findBy…` und `waitFor` warten von sich aus nur eine Sekunde. Das ist dieselbe Frage wie die
// Zeitgrenze je Test (`vitest.config.ts`), und sie bekommt dieselbe Antwort: im Prüflauf soll das
// Warten einen Bildschirm fangen, der etwas NIE zeigt, nicht einen auf einem ausgelasteten Rechner.
// Ein bestandener Test wird davon nicht langsamer, gewartet wird nur, bis das Element da ist.
if (process.env.CI) configure({ asyncUtilTimeout: 10_000 });

// jsdom kennt kein Layout und deshalb auch kein `scrollIntoView` — die Methode fehlt am
// Element ganz, statt nichts zu tun. Jede Komponente, die eine markierte Zeile ins Bild
// holt (Kategorie-Picker), stirbt daran im Test, obwohl sie im Browser richtig ist. Die
// Attrappe hier ist die ehrliche Antwort: „gescrollt wird nicht, weil es nichts zu
// scrollen gibt" — nicht ein Fallschirm im Produktivcode, der die Frage offen liesse, ob
// die Methode wirklich existiert.
if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}
