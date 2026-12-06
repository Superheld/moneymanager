// Die Kataloge der Rechte — EINER je Art von Zugang.
//
// **Zwei Kataloge, weil die Arten verschiedene Dinge dürfen.** Ein Agent kennt `lesen` (der
// Bestand über `/mcp`), ein Gerät kennt `verwalten` (die Zugänge am Server über
// `/api/verwaltung/*`). Ein Recht gehört genau EINEM Katalog: `verwalten` bei einem Agenten
// ist ein Abbruch, kein stilles Überspringen — ein Agent-Token liegt in der Konfiguration
// eines Programms, und ein Programm soll nie Zugänge vergeben können, auch nicht aus
// einem Tippfehler des Betreibers. Umgekehrt trägt ein Gerät kein `lesen`: seinen Bestand
// liest es über die Leitung, die keine Abstufung kennt.
//
// **Warum ein Katalog im Code und nicht freie Wörter in der Tabelle.** Ein Recht, das nur
// als Text in `geraet.rechte` steht, kann sich vertippen („lessen") und tut dann still
// nichts — oder, schlimmer, ein späteres Werkzeug fragt nach einem Recht, das es nie gab.
// Die Kataloge sind die einzigen Listen: `geraete agent-anlegen` und `geraete rechte` nehmen
// nur, was hier steht (und nennen im Fehlerfall die bekannten), und jedes Werkzeug
// (`werkzeuge.ts`) nennt ein Recht von hier — ein Test hält das fest.
//
// **So kommt ein Schreibrecht dazu — später, und nur mit eigener Entscheidung:**
//  1. ein Eintrag hier (z. B. `buchen`), mit einem Satz, was er erlaubt;
//  2. Werkzeuge, die genau dieses Recht verlangen (`recht: "buchen"`) — `tools/list` und
//     `tools/call` filtern und prüfen schon nach Recht, dort ändert sich nichts;
//  3. die Entscheidung des Eigentümers, dass ein Agent das darf (Wurzel-`CLAUDE.md`,
//     „Was die App nach draussen spricht"). Heute gilt: nur lesen.
// Bestehende Zugänge behalten ihre Rechte; ein neues Recht bekommt nur, wem man es
// ausdrücklich gibt (`geraete rechte`).

/** Der Katalog für AGENTEN. */
export const RECHTE = {
  lesen: "Den Bestand lesen: Konten, Buchungen, Kategorien, Budgets, Rücklagen, Verträge. Ändert nichts.",
} as const;

export type Recht = keyof typeof RECHTE;

export const RECHTE_NAMEN = Object.keys(RECHTE) as Recht[];

export const istRecht = (wert: string): wert is Recht => Object.hasOwn(RECHTE, wert);

/** Zerlegt `lesen,schreiben` in Wörter; leere Teile fallen weg, Doppelte auch. */
export function rechteZerlegen(text: string): string[] {
  return [...new Set(text.split(",").map((t) => t.trim()).filter(Boolean))];
}

/**
 * Der Katalog für GERÄTE (App, Handy). Die Leitung selbst kennt keine Abstufung — ein
 * freigegebenes Gerät darf alle Aufrufe —; hier steht, was darüber hinausgeht.
 *
 * **`verwalten` ist das Recht, andere Zugänge zu vergeben.** Es ist das stärkste, das es gibt:
 * wer es hat, kann Geräte freigeben und Agenten anlegen, also jedem den Bestand öffnen.
 * Deshalb vergibt es kein Gerät sich selbst. Das erste Verwaltungsgerät bestimmt der
 * Betreiber am Server (`geraete freigeben <code> --verwalter`, `geraete rechte <kennung>
 * verwalten`); alles Weitere ist durch das Server-Passwort gedeckt (`passwort.ts`).
 */
export const GERAETE_RECHTE = {
  verwalten: "Zugänge am Server verwalten: Geräte freigeben und widerrufen, Agenten anlegen, Verwalter ernennen.",
} as const;

export type GeraeteRecht = keyof typeof GERAETE_RECHTE;

export const GERAETE_RECHTE_NAMEN = Object.keys(GERAETE_RECHTE) as GeraeteRecht[];

export const istGeraeteRecht = (wert: string): wert is GeraeteRecht => Object.hasOwn(GERAETE_RECHTE, wert);
