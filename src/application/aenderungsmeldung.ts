// Die Änderungsmeldung: was ein Schreibaufruf am Bestand geändert hat.
//
// **Wofür.** Nach einer Änderung wusste ein Bildschirm nicht, WAS sich geändert hatte, und
// holte deshalb alles neu, was er zeigte — im Server-Betrieb ein Aufruf nach dem anderen
// über die Leitung, jeder davon auf dem kleinen Rechner spürbar. Jetzt sagt jeder
// Schreibaufruf, was er berührt hat, und ein Bildschirm fragt nur neu, was davon abhängt.
//
// **Wo sie entsteht: am Ort der Daten, nicht in der Oberfläche.** Die Buchungen schreibt
// `adapters/dienste.ts` an den Ports mit, über die ein Weg schreibt (`adapters/aenderungen.ts`):
// welche Buchung er gespeichert, gelöscht, zugeordnet hat, auf welchem Konto sie steht und
// welche Felder sich dabei wirklich geändert haben. Die übrigen Bereiche stehen je Weg fest
// (`SCHREIBWEGE`). Ob beides stimmt, prüft `adapters/aenderungsmeldung.test.ts` gegen den
// Bestand vorher und nachher, für jeden Schreibweg.
//
// **Die Form ist klein, mit Absicht.** Sie nennt Buchungen und Konten, sagt, wie weit die
// Änderung an ihnen reicht, und zählt die übrigen Bereiche auf. Mehr braucht keiner der
// Bildschirme, um zu entscheiden, ob er neu fragt — und eine Meldung, die jedes Feld
// aufzählte, wäre eine zweite Fassung des Bestands, die über die Leitung ginge.
//
// **Die Reichweite ist eine Stufe, keine Liste von Feldern.** Drei Stufen, jede schliesst die
// darunter ein:
//
// - `zeile` — nur, was die Zeile selbst zeigt: Notiz, Prüf-Marker, Herkunft der Kategorie, der
//   Beleg dahinter. Keine Summe ausserhalb der Zeile liest das.
// - `einordnung` — was Summen ÜBER Buchungen auswählt: Kategorie, Aufteilung, Charakter,
//   Vertrag, die Rücklage, die sie trägt, ob sie gegen ein Budget zählt, die Paarung einer
//   Umbuchung. Budgets, Rücklagen und Belegung rechnen damit, Saldo und Reihenfolge nicht.
// - `lage` — was Saldo, Reihenfolge oder Zahl der Zeilen einer Liste verschiebt: Betrag,
//   Datum, Konto, eine neue oder gelöschte Buchung, der Anfangsbestand eines Kontos.
//
// Ob eine geänderte Zeile danach noch zu einem Filter passt, sagt die Meldung NICHT — das
// entscheidet, wer filtert (`kontoauszugzeilenLaden` mit dem Filter des Bildschirms).
//
// **`"alle"` ist die ehrliche Antwort, wo ein Weg es nicht eingrenzen kann** (ein Import, das
// Löschen eines Kontos, ein Stapel über der Grenze der Mitschrift). Ein Bildschirm lädt
// dann, was von Buchungen abhängt, ganz neu — dasselbe wie vor der Meldung.

/**
 * Die Bereiche ausser den Buchungen, in denen ein Schreibweg etwas ändern kann. Die Namen
 * folgen der Rangfolge der Bereiche (`CLAUDE.md` des Projekts), damit ein Thema an allen
 * Stellen gleich heisst; welche Tabelle zu welchem gehört, steht im Wächter
 * (`adapters/aenderungsmeldung.test.ts`, `TABELLEN`).
 */
export const AENDERUNGSBEREICHE = [
  "stammdaten",
  "kategorien",
  "konten",
  "import",
  "fints",
  "depot",
  "vertraege",
  "klassifikator",
  "ruecklagen",
  "budgets",
  "vermoegen",
  "einstellungen",
] as const;

export type Aenderungsbereich = (typeof AENDERUNGSBEREICHE)[number];

/** Wie weit eine Änderung an Buchungen reicht — jede Stufe schliesst die vorigen ein. */
export type Reichweite = "zeile" | "einordnung" | "lage";

const STUFE: Readonly<Record<Reichweite, number>> = { zeile: 1, einordnung: 2, lage: 3 };

/** Was ein Schreibaufruf geändert hat. */
export interface Aenderungsmeldung {
  /** Die Buchungen, die neu, weg oder anders sind; `"alle"`, wenn der Weg es nicht eingrenzt. */
  readonly buchungen: readonly string[] | "alle";
  /**
   * Die Konten, auf denen diese Buchungen stehen oder standen, und die, deren Anfangsbestand
   * sich geändert hat — die Listen, die sich verschoben haben können.
   */
  readonly konten: readonly string[] | "alle";
  /** Wie weit die Änderung an diesen Buchungen und Konten reicht; `null`: keine. */
  readonly reichweite: Reichweite | null;
  /** Die übrigen Bereiche, in denen sich etwas geändert hat. */
  readonly bereiche: readonly Aenderungsbereich[];
}

/** Ein Schreibaufruf, der nichts geändert hat. */
export const KEINE_AENDERUNG: Aenderungsmeldung = { buchungen: [], konten: [], reichweite: null, bereiche: [] };

/** Alles kann sich geändert haben — die Antwort, wo nichts genauer bekannt ist. */
export const ALLES_GEAENDERT: Aenderungsmeldung = {
  buchungen: "alle",
  konten: "alle",
  reichweite: "lage",
  bereiche: AENDERUNGSBEREICHE,
};

/** Die höhere zweier Reichweiten. */
export function hoehereReichweite(a: Reichweite | null, b: Reichweite | null): Reichweite | null {
  if (!a) return b;
  if (!b) return a;
  return STUFE[a] >= STUFE[b] ? a : b;
}

function vereinigt(a: readonly string[] | "alle", b: readonly string[] | "alle"): readonly string[] | "alle" {
  if (a === "alle" || b === "alle") return "alle";
  return [...new Set([...a, ...b])];
}

/** Zwei Meldungen als eine: was eine von beiden geändert hat. */
export function meldungenVereinen(a: Aenderungsmeldung, b: Aenderungsmeldung): Aenderungsmeldung {
  return {
    buchungen: vereinigt(a.buchungen, b.buchungen),
    konten: vereinigt(a.konten, b.konten),
    reichweite: hoehereReichweite(a.reichweite, b.reichweite),
    bereiche: AENDERUNGSBEREICHE.filter((x) => a.bereiche.includes(x) || b.bereiche.includes(x)),
  };
}

/**
 * Wovon eine Antwort abhängt — was ein Bildschirm zu einem Teil sagt, den er zeigt.
 * Ein Teil hängt von den Buchungen bestimmter Konten ab einer Reichweite ab und/oder von
 * Bereichen.
 */
export interface Abhaengigkeit {
  /** Die Buchungen dieser Konten (`"alle"`: jedes Konto), sobald sich etwas ab `ab` geändert hat. */
  readonly buchungen?: { readonly konten: readonly string[] | "alle"; readonly ab: Reichweite };
  readonly bereiche?: readonly Aenderungsbereich[];
}

function trifftKonten(gemeldet: readonly string[] | "alle", gefragt: readonly string[] | "alle"): boolean {
  if (gemeldet === "alle" || gefragt === "alle") return gemeldet === "alle" || gemeldet.length > 0;
  return gemeldet.some((k) => gefragt.includes(k));
}

/** Betrifft die Meldung etwas, wovon die Antwort abhängt? */
export function betrifft(m: Aenderungsmeldung, a: Abhaengigkeit): boolean {
  if (a.bereiche?.some((b) => m.bereiche.includes(b))) return true;
  const b = a.buchungen;
  if (!b || !m.reichweite || STUFE[m.reichweite] < STUFE[b.ab]) return false;
  return trifftKonten(m.konten, b.konten);
}

/**
 * Wie die Liste der Buchungen EINES Kontos (ein Kontoauszug) von einer Meldung betroffen ist:
 * gar nicht, nur in einzelnen Zeilen (die dann neu gefragt werden — samt der Frage, ob sie noch
 * zum Filter passen), oder ganz (Reihenfolge, Saldo oder Zahl der Zeilen können sich verschoben
 * haben, oder ein Bereich hat sich geändert, aus dem jede Zeile etwas zeigt).
 */
export type Listenbetroffenheit =
  | { readonly art: "nichts" }
  | { readonly art: "zeilen"; readonly buchungen: readonly string[] }
  | { readonly art: "ganz" };

export function buchungslisteBetroffen(
  m: Aenderungsmeldung,
  kontoId: string,
  bereiche: readonly Aenderungsbereich[],
): Listenbetroffenheit {
  if (bereiche.some((b) => m.bereiche.includes(b))) return { art: "ganz" };
  if (!m.reichweite || !trifftKonten(m.konten, [kontoId])) return { art: "nichts" };
  if (m.reichweite === "lage" || m.buchungen === "alle") return { art: "ganz" };
  return m.buchungen.length > 0 ? { art: "zeilen", buchungen: m.buchungen } : { art: "nichts" };
}
