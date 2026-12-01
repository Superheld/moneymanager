// Wem ein Klick in einer klickbaren Tabellenzeile gehört — der Zeile oder etwas darin.
//
// Eine Zeile, die als Ganzes etwas öffnet (`DataTable` mit `onRowClick`, die
// `Aufklapptabelle` mit `onZeile`), hört auf JEDEN Klick, der bei ihr ankommt. Zwei Arten
// davon sind nicht für sie gemeint, und beide sehen im Handler zuerst gleich aus:
//
//   • Der Klick auf ein Bedienteil IN der Zeile (Bearbeiten, Löschen, eine Auswahl). Ohne
//     die Regel öffnete „Löschen" nebenbei auch, was die Zeile öffnet.
//   • Der Klick, der gar nicht in der Zeile lag. Ein Dialog, der aus einer Zelle aufgeht
//     (der Kategorie-Wähler im Kontoauszug), hängt per Portal am `body` — aber React
//     reicht seine Ereignisse den KOMPONENTENBAUM hinauf, nicht das Dokument, und damit
//     bis zur Zeile. Ohne die Prüfung öffnete die Wahl einer Kategorie nebenbei die
//     ganze Buchung.
//
// Eine Datei für beide Tabellen, weil die Regel bis dahin nur an einer stand: die
// `DataTable` kannte den ersten Fall, die `Aufklapptabelle` keinen von beiden.

import type { SyntheticEvent } from "react";

const BEDIENTEIL = "button, a, input, select, textarea, label, [role=button], [role=checkbox], [role=combobox], [role=switch]";

/** Ein Klick auf die Zeile selbst: in ihrem DOM, und auf keinem Bedienteil darin. */
export function klickGehoertZeile(e: SyntheticEvent<HTMLElement>): boolean {
  const zeile = e.currentTarget;
  if (!(e.target instanceof Element) || !zeile.contains(e.target)) return false;
  // Die Zeile kann selbst ein Bedienteil sein (`role="button"` in der Aufklapptabelle) —
  // gemeint ist nur eines UNTER ihr.
  const teil = e.target.closest(BEDIENTEIL);
  return !teil || teil === zeile || !zeile.contains(teil);
}

/**
 * Eine Taste, während die ZEILE den Fokus hat. Eine Taste in einem Feld oder Knopf darin
 * gehört diesem — und eine aus einem Dialog im Portal kommt wie der Klick oben nur über
 * den Komponentenbaum hier an.
 */
export function tasteGehoertZeile(e: SyntheticEvent<HTMLElement>): boolean {
  return e.target === e.currentTarget;
}
