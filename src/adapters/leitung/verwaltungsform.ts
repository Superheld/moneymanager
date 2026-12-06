// Die Form der Verwaltung: was Client und Server über `/api/verwaltung/*` einander schicken.
//
// Wie `version.ts` und `kodierung.ts` eine Datei, die beide Seiten lesen — damit ein Feld nicht
// auf der einen Seite anders heisst als auf der anderen. Sie enthält nur Typen und Namen,
// keinen Code, der etwas tut.
//
// **Warum eigene Endpunkte und nicht die Aufrufe der Leitung (`dienste`).** Die Leitung
// reicht Use-Cases der Oberfläche durch; ein Use-Case, der Zugänge vergibt, wäre damit einer
// von hundert, erreichbar für jedes Gerät. Die Verwaltung verlangt ein Recht, das die Leitung
// nicht kennt, und ein zweites Passwort für das Heikle (`server/CLAUDE.md`).

export const PRAEFIX_VERWALTUNG = "/api/verwaltung/";

export const VERWALTUNGSAKTIONEN = ["ich", "geraete", "freigeben", "widerrufen", "rechte", "agent-anlegen"] as const;
export type Verwaltungsaktion = (typeof VERWALTUNGSAKTIONEN)[number];

/** Was das Gerät über sich selbst erfährt — für jedes angemeldete, nicht nur für Verwalter. */
export interface VerwaltungIch {
  /** Die Kennung dieses Geräts, damit die Liste es als „dieses Gerät“ zeigen kann. */
  readonly kennung: string;
  readonly rechte: readonly string[];
  /** Nur für Verwalter richtig; für alle anderen immer `false`. */
  readonly passwortGesetzt: boolean;
}

export type VerwaltungZustand = "wartend" | "freigegeben" | "widerrufen" | "verfallen";

/** Eine Zeile der Liste. Nie ein Token, nie sein Hash, nie der Freigabecode. */
export interface VerwaltungZugang {
  readonly kennung: string;
  readonly name: string;
  readonly art: "geraet" | "agent";
  readonly rechte: readonly string[];
  readonly zustand: VerwaltungZustand;
  readonly angelegtAm: string;
  readonly zuletztAm: string | null;
  /** Ist es das Gerät, das gerade fragt? */
  readonly dies: boolean;
}

export interface VerwaltungAgent {
  readonly kennung: string;
  readonly name: string;
  readonly rechte: readonly string[];
  /** Das Token — in genau dieser einen Antwort, danach nie wieder. */
  readonly token: string;
}

/**
 * Die Fehlercodes im Körper (`{ "fehler": <code>, "meldung": … }`). Die Oberfläche übersetzt
 * sie über den Code; `meldung` ist für den, der den Endpunkt von Hand ruft.
 */
export type VerwaltungFehlercode =
  /** Angemeldet, aber ohne das Recht `verwalten` (403). */
  | "keinRecht"
  /** Der Server hat noch kein Passwort; es wird am Server gesetzt (403). */
  | "passwortNichtGesetzt"
  /** Die Aktion verlangt das Passwort, die Anfrage trug keines (403). */
  | "passwortNoetig"
  | "passwortFalsch"
  /** Zu viele Fehlversuche; `wartenSekunden` sagt, wie lange noch (429). */
  | "gesperrt"
  /** Das letzte Verwaltungsgerät soll sich selbst aussperren (409). */
  | "letzterVerwalter"
  /** Kein Gerät mit dieser Kennung oder diesem Code (404). */
  | "unbekannt"
  /** Die Eingabe passt nicht (400). */
  | "ungueltig";

export interface VerwaltungFehlerkoerper {
  readonly fehler: VerwaltungFehlercode;
  readonly meldung?: string;
  readonly wartenSekunden?: number;
}
