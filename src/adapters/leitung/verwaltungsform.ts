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

export const VERWALTUNGSAKTIONEN = [
  "ich",
  "geraete",
  "freigeben",
  "widerrufen",
  "rechte",
  "agent-anlegen",
  "passkey-zuruecksetzen",
  "geheimnisse",
  "produktnummer-setzen",
  "produktnummer-loeschen",
  "pin-setzen",
  "pin-loeschen",
  "zeitplan",
  "zeitplan-setzen",
  "export-konfiguration",
  "export-bestand",
] as const;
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
  /**
   * Der Passkey eines Fenster-Geräts: `eingerichtet` oder `fehlt`. `keiner` für alles, was
   * kein Fenster ist (die Desktop-App, ein Agent, ein Gerät, dessen Art noch nicht bekannt
   * ist): es entsperrt sich nicht mit einem Passkey.
   */
  readonly passkey: "eingerichtet" | "fehlt" | "keiner";
}

export interface VerwaltungAgent {
  readonly kennung: string;
  readonly name: string;
  readonly rechte: readonly string[];
  /** Das Token — in genau dieser einen Antwort, danach nie wieder. */
  readonly token: string;
}

/**
 * Was der Server über die Geheimnisse des Bankabrufs sagt: ob und seit wann, **nie was**.
 * Weder die Produktnummer noch eine PIN hat in dieser Form einen Platz.
 */
export interface VerwaltungGeheimnisse {
  /** Wann die Produktnummer eingetragen wurde (ISO), oder `null`: sie fehlt, und der Abruf ist gesperrt. */
  readonly produktnummerSeit: string | null;
  /** Je Bankzugang mit hinterlegter PIN die Kennung und seit wann. Wer fehlt, hat keine. */
  readonly pins: readonly { readonly zugang: string; readonly seit: string }[];
}

/** Der letzte Lauf des täglichen Abrufs für einen Bankzugang (`server/zeitplan.ts`). */
export interface VerwaltungZugangslauf {
  readonly zugangId: string;
  readonly bezeichnung: string;
  /** Ob der Server ihn nachts abruft (Schalter am Zugang). */
  readonly taeglich: boolean;
  /** Wann der Zeitplan ihn zuletzt versucht hat (ISO), oder `null`. */
  readonly laufAm: string | null;
  readonly ergebnis: "ok" | "freigabeNoetig" | "pinFehlt" | "fehler" | "uebersprungen" | null;
  /** Der Schlüssel (`fehler.server.abruf.*`) bei `fehler` und `uebersprungen`; nie ein Text der Bank. */
  readonly fehler: string | null;
  readonly freigabeSeit: string | null;
}

/** Der tägliche Abruf: Einstellung, Schalter und letzter Lauf je FinTS-Zugang. Nur für Verwalter. */
export interface VerwaltungZeitplan {
  readonly an: boolean;
  /** `HH:MM`, Berlin. */
  readonly uhrzeit: string;
  /** Ohne Produktnummer läuft nichts (nicht in der Probebank). */
  readonly produktnummerFehlt: boolean;
  readonly zugaenge: readonly VerwaltungZugangslauf[];
}

/**
 * Die Antwort eines Exports: die Datei, wie die App sie lokal schriebe. Der Server schreibt
 * nichts; die Datei gehört auf das Gerät, das sie anfordert (`server/CLAUDE.md`, „Exporte“).
 */
export interface VerwaltungExport {
  /** Dateiname-Vorschlag; er trägt die Art (`konfiguration-…` darf man weitergeben, `bestand-…` nicht). */
  readonly name: string;
  readonly typ: "application/json";
  /** Der Inhalt als Text — derselbe, den `konfigurationExportieren` bzw. `bestandExportieren` erzeugen. */
  readonly inhalt: string;
}

/** Grösste Antwort eines Exports in Bytes; darüber meldet der Server `exportZuGross`. */
export const EXPORT_MAX_BYTES = 64 * 1024 * 1024;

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
  | "ungueltig"
  /** Der Export wäre grösser als `EXPORT_MAX_BYTES` (413). */
  | "exportZuGross";

export interface VerwaltungFehlerkoerper {
  readonly fehler: VerwaltungFehlercode;
  readonly meldung?: string;
  readonly wartenSekunden?: number;
}
