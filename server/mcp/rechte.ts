// Der Katalog der Rechte, die ein Agent-Zugang tragen kann.
//
// **Warum ein Katalog im Code und nicht freie Wörter in der Tabelle.** Ein Recht, das nur
// als Text in `geraet.rechte` steht, kann sich vertippen („lessen") und tut dann still
// nichts — oder, schlimmer, ein späteres Werkzeug fragt nach einem Recht, das es nie gab.
// Der Katalog ist die einzige Liste: `geraete agent-anlegen` und `geraete rechte` nehmen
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
