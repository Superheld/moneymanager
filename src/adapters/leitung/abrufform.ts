// Die Form der Abrufaufträge: `POST /api/abruf/<aktion>` (Gegenstück zu `server/abruf.ts`).
//
// Client und Server benutzen dieselben Namen und Typen, damit es keine zweite Fassung gibt,
// die auseinanderläuft (wie `verwaltungsform.ts`). Die Datei kennt weder Tauri noch den
// Server noch `dienste.ts`.
//
// **Warum Aufträge und kein Aufruf über `/api/aufruf/bankAbrufen`.** Ein Bankabruf ist kein
// Aufruf, der antwortet: er dauert Minuten und fragt zwischendurch den Menschen (TAN, oder
// eine Freigabe in der Banking-App). Der lokale Ablauf löst das mit einer Funktion als
// Argument (`TanFrager`), und die geht nicht über eine JSON-Leitung. Hier läuft der Abruf
// deshalb als Auftrag im Speicher des Servers; der Client fragt den Stand ab und
// beantwortet die Fragen mit seinem ÖRTLICHEN `frageTan`.

/** Das Präfix aller Aktionen. */
export const PRAEFIX_ABRUF = "/api/abruf/";

export const ABRUFAKTIONEN = ["starten", "stand", "tan", "abbrechen", "freigaben"] as const;
export type Abrufaktion = (typeof ABRUFAKTIONEN)[number];

/** `abruf` holt die Umsätze (`bankAbrufen`), `pruefen` meldet nur an und liest Konten und Salden. */
export type Auftragsart = "abruf" | "pruefen";

export type Auftragszustand = "laeuft" | "tanNoetig" | "fertig" | "fehler" | "abgebrochen";

/** Was der Server zum Start braucht. Die PIN ist freiwillig: fehlt sie, gilt die hinterlegte. */
export interface AuftragStart {
  readonly art: Auftragsart;
  readonly zugangId: string;
  /** Nur für diesen einen Auftrag; wird nicht gespeichert und steht in keiner Antwort. */
  readonly pin?: string;
  /** Nur für `abruf`: wie weit zurück, statt des fortlaufenden Stands. */
  readonly rueckgriffTage?: number;
  /** Heute als ISO-Datum — vom Aufrufer, wie beim lokalen `bankAbrufen`. Pflicht für `abruf`. */
  readonly heute?: string;
}

/** Eine offene Rückfrage der Bank. */
export interface AuftragFrage {
  /** Welche Frage gemeint ist: eine Antwort auf eine alte Frage zählt nicht für die neue. */
  readonly id: string;
  readonly text?: string;
  /** photoTAN: das Bild als Base64, damit es durch JSON geht. */
  readonly bild?: { readonly mimeType: string; readonly base64: string };
  /** true = Freigabe in der Banking-App; es gibt keine TAN zu schicken. */
  readonly decoupled: boolean;
}

/** Ein Fehler als Schlüssel (`FachlicherFehler.code`), nie als Text der Bank. */
export interface AuftragFehler {
  readonly code: string;
  readonly werte?: Record<string, string | number>;
}

export interface AuftragStand<E = unknown> {
  readonly zustand: Auftragszustand;
  readonly art: Auftragsart;
  readonly zugangId: string;
  /** Wer ihn gestartet hat (Gerätename oder später der Zeitplan) — nur für die Anzeige. */
  readonly gestartetVon: string;
  readonly frage?: AuftragFrage;
  /** Grobe Stufe: `anmelden`, `saldo`, `umsaetze`, `depot`. */
  readonly fortschritt?: string;
  /** Bei `fertig`: für `abruf` ein `Abrufergebnis`, für `pruefen` eine `Bankzugangspruefung`. */
  readonly ergebnis?: E;
  readonly fehler?: AuftragFehler;
}

/**
 * Die Schlüssel der Fehler, die der Server meldet (`FachlicherFehler.code`; die Texte stehen
 * in `i18n.ts` unter `fehler.server.abruf`).
 */
export const ABRUF_FEHLER = [
  "server.abruf.laeuftSchon",
  "server.abruf.pinFehlt",
  "server.abruf.produktnummerFehlt",
  "server.abruf.zugangUnbekannt",
  "server.abruf.nurFints",
  "server.abruf.nurProbebank",
  "server.abruf.endpunktUnbekannt",
  "server.abruf.frageAbgelaufen",
  "server.abruf.abgebrochen",
  "server.abruf.fehlgeschlagen",
  "server.abruf.auftragUnbekannt",
  "server.abruf.frageUnbekannt",
] as const;
