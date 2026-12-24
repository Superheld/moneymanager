// Was aus den ausgeschlossenen Aufrufen wird, wenn die App mit dem Server arbeitet.
//
// `AUSGESCHLOSSEN` (aufrufe.ts) sagt, was nicht über die Leitung geht. Die App muss dann
// für jeden dieser Aufrufe entscheiden, was sie tut — und es gibt genau zwei Antworten:
//
// - **lokal:** der Aufruf gehört der App selbst (Passphrase, Sperre, Updater). Es gibt
//   keinen Bestand dahinter, der auf dem Server anders stünde; ihn auf dem Server zu
//   suchen wäre falsch.
// - **nicht da:** der Aufruf betrifft Daten des Haushalts (Bankabruf, Export). Lokal
//   auszuführen hiesse, den Bestand AUF DIESEM RECHNER zu lesen, während die Oberfläche den
//   des Servers zeigt — zwei Wahrheiten in einem Fenster. Er geht deshalb gar nicht und
//   die Oberfläche blendet ihn aus. Der Bankabruf läuft seit 3c als Auftrag auf dem Server
//   (eigene Seite „auftrag“, unten); der lokale Export ist ein Weg, den Bestand eines Geräts in eine Datei zu holen, und
//   dort ist er nicht der des Servers (der Export des Servers ist die Verwaltung).
//
// `serverbetrieb.test.ts` hält fest, dass jeder ausgeschlossene Aufruf in genau einer
// Liste steht.
//
// **Das Fenster im Browser (Handy) ist der strengere Fall derselben Frage.** Es hat keinen
// lokalen Bestand und keine App darum herum: was im Server-Betrieb „lokal“ läuft (Updater,
// Passphrase, Zeitsperre), gibt es dort nicht — der Updater gehört der Desktop-App, und die
// Sperre des Handys ist der Schutz, den der Besitzer schon hat. Dazu kommt, was „nicht da“
// ist. Dieselben Listen, eine Seite mehr: `seiteImFenster`.

import { AUSGESCHLOSSEN } from "./aufrufe";

const AKTUALISIERUNG = "Der Updater gehört der App, nicht dem Bestand.";
const ZUGANG = "Passphrase und Sperre gehören dem Rechner, auf dem die App läuft.";

/** Läuft weiter lokal, auch im Server-Betrieb — mit Grund. */
export const LOKAL_IM_SERVERBETRIEB: Readonly<Record<string, string>> = {
  aktualisierungSuchen: AKTUALISIERUNG,
  aktualisierungJetztSuchen: AKTUALISIERUNG,
  aktualisierungInstallieren: AKTUALISIERUNG,
  aktualisierungspruefung: AKTUALISIERUNG,
  aktualisierungspruefungSetzen: AKTUALISIERUNG,
  aktualisierungBeta: AKTUALISIERUNG,
  aktualisierungBetaSetzen: AKTUALISIERUNG,
  zugangsstand: ZUGANG,
  zugangEinrichten: ZUGANG,
  zugangEntsperren: ZUGANG,
  zugangMitCode: ZUGANG,
  zugangPassphraseWechseln: ZUGANG,
  zugangCodeZeigen: ZUGANG,
  zugangSchluesselWechseln: ZUGANG,
  zugangSperren: ZUGANG,
  zeitsperre: ZUGANG,
  zeitsperreSetzen: ZUGANG,
};

const ADAPTER =
  "Nimmt oder liefert einen Adapter mit Funktionen statt eines Datenwerts; nur der Server selbst baut und benutzt ihn (`server/abruf.ts`), kein Gerät ruft ihn.";
const EXPORT =
  "Der lokale Aufruf schriebe den Bestand DIESES Rechners, während die Oberfläche den des Servers zeigt. Im Server-Betrieb geht der Export über die Verwaltung (`serverExportAusgeben`: Recht `verwalten`, Server-Passwort).";

const MCP = "Eine ganze Sicht für die Werkzeuge unter `/mcp`, die auf dem Server im Prozess laufen; die Oberfläche ruft ihre eigenen Seiten.";

/** Gibt es im Server-Betrieb nicht — die Oberfläche blendet es aus. */
export const NICHT_DA_IM_SERVERBETRIEB: Readonly<Record<string, string>> = {
  konfigurationExport: EXPORT,
  bestandExport: EXPORT,
  abrufAdapterFuer: ADAPTER,
  bankAbrufenMit: ADAPTER,
  bankzugangPruefenMit: ADAPTER,
  uebersicht: MCP,
  budgetuebersicht: MCP,
  ruecklagen: MCP,
  vertraege: MCP,
  buchungsbestand:
    "Der ganze Buchungsbestand für die Werkzeuge unter `/mcp`, die auf dem Server im Prozess laufen; keine Oberfläche ruft ihn, auch nicht lokal (`architektur.test.ts`).",
};

/**
 * Läuft als AUFTRAG auf dem Server (`abrufclient.ts`, `server/abruf.ts`): der Aufruf selbst
 * nimmt eine Funktion als Argument und geht deshalb nicht über die Leitung, aber seine
 * Wirkung — der Abruf bei der Bank — gehört dem Server, der Bankzugänge, PIN und
 * Produktnummer hält. Lokal auszuführen hiesse, mit dem Bestand dieses Rechners bei der Bank
 * anzumelden, während die Oberfläche den des Servers zeigt. Der Mensch wird dabei weiter
 * gefragt (`frageTan` bleibt hier, im Gerät); der Auftragsclient fragt den Server nach dem
 * Stand und stellt die Fragen.
 */
export const AUFTRAG_IM_SERVERBETRIEB: Readonly<Record<string, string>> = {
  bankAbrufen: "Der Abruf läuft als Auftrag auf dem Server; die Rückfragen der Bank beantwortet dieses Gerät mit seinem eigenen Dialog.",
  bankzugangPruefen: "Die Prüfung läuft als Auftrag auf dem Server (er hält die PIN und die Produktnummer); die TAN-Fragen beantwortet dieses Gerät.",
};

export type Seite = "server" | "lokal" | "nichtDa" | "auftrag";

/** Wohin ein Aufruf im Server-Betrieb geht. */
export function seiteImServerbetrieb(name: string): Seite {
  if (name in LOKAL_IM_SERVERBETRIEB) return "lokal";
  if (name in NICHT_DA_IM_SERVERBETRIEB) return "nichtDa";
  if (name in AUFTRAG_IM_SERVERBETRIEB) return "auftrag";
  if (name in AUSGESCHLOSSEN) throw new Error(`Aufruf ${name} ist ausgeschlossen, aber im Server-Betrieb nicht zugeordnet.`);
  return "server";
}

/**
 * Wohin ein Aufruf im Fenster geht: zum Server (auch als Auftrag) oder gar nicht. „Lokal“ gibt es dort nicht,
 * denn ein Browser hat keine Datenbank und keine Tauri-Naht; was die Desktop-App für sich
 * behält, steht dort schlicht nicht zur Verfügung.
 */
export function seiteImFenster(name: string): Exclude<Seite, "lokal"> {
  const seite = seiteImServerbetrieb(name);
  return seite === "lokal" ? "nichtDa" : seite;
}

/** Fehler eines Aufrufs, den es im Server-Betrieb nicht gibt. */
export class NichtImServerbetrieb extends Error {
  constructor(public readonly aufruf: string) {
    super(`Im Server-Betrieb nicht verfügbar: ${aufruf}`);
    this.name = "NichtImServerbetrieb";
  }
}
