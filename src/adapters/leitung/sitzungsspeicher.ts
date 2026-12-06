// Die Sitzung des Fensters: ein Token in einer Variable, nirgends sonst.
//
// **Warum nur hier.** Jeder Start der App soll nach dem Passkey fragen. Was in einem Cookie,
// in `localStorage`, `sessionStorage` oder IndexedDB läge, überlebte das Beenden der App und
// öffnete sie ohne Face ID wieder. Eine Modulvariable lebt genau so lange wie die geladene
// Seite: Neuladen, Kaltstart und Beenden verlieren sie, und der Server verlangt den Passkey
// erneut (`server/sitzung.ts`).
//
// **Warum kein Cookie, obwohl es HttpOnly sein könnte.** Ein Cookie bliebe nach dem Beenden
// im Browser. Der Preis der Variable: ein Skript der Seite könnte das Token lesen. Es gilt
// höchstens 15 Minuten ohne Anfrage und nur zusammen mit dem Geräte-Cookie, das HttpOnly
// bleibt — ein eingeschlepptes Skript hätte also kurz Zugriff, aber nur aus dieser Seite.
//
// Nicht exportiert wird die Variable selbst, nur Merken, Lesen, Vergessen.

import { KOPF_SITZUNG } from "./version";

let sitzung: string | null = null;

export const sitzungMerken = (token: string): void => {
  sitzung = token;
};

export const sitzungVergessen = (): void => {
  sitzung = null;
};

/** Der Kopf für eine Anfrage des Fensters; leer, wenn es keine Sitzung hat. */
export const sitzungsKopf = (): Record<string, string> => (sitzung ? { [KOPF_SITZUNG]: sitzung } : {});
