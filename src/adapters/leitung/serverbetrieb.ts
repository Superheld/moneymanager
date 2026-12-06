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
//   die Oberfläche blendet ihn aus. Bankabruf und Bankzugänge kommen mit Stufe 3 auf den
//   Server; der Export ist ein Weg, den Bestand eines Geräts in eine Datei zu holen, und
//   dort ist er nicht der des Servers.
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

const BANK = "Der Bankabruf kommt mit Stufe 3 auf den Server; bis dahin gibt es ihn im Server-Betrieb nicht.";
const EXPORT = "Ein Export schreibt eine Datei dieses Rechners; im Server-Betrieb wäre es nicht der Bestand, den die Oberfläche zeigt.";

/** Gibt es im Server-Betrieb nicht — die Oberfläche blendet es aus. */
export const NICHT_DA_IM_SERVERBETRIEB: Readonly<Record<string, string>> = {
  konfigurationExport: EXPORT,
  bestandExport: EXPORT,
  bankAbrufen: BANK,
  abrufAdapterFuer: BANK,
  bankzugaenge: BANK,
  bankzugangSpeichern: BANK,
  bankzugangLoeschen: BANK,
  kontozuordnungen: BANK,
  kontozuordnungenNachZugang: BANK,
  kontozuordnungSpeichern: BANK,
  kontozuordnungLoeschen: BANK,
};

export type Seite = "server" | "lokal" | "nichtDa";

/** Wohin ein Aufruf im Server-Betrieb geht. */
export function seiteImServerbetrieb(name: string): Seite {
  if (name in LOKAL_IM_SERVERBETRIEB) return "lokal";
  if (name in NICHT_DA_IM_SERVERBETRIEB) return "nichtDa";
  if (name in AUSGESCHLOSSEN) throw new Error(`Aufruf ${name} ist ausgeschlossen, aber im Server-Betrieb nicht zugeordnet.`);
  return "server";
}

/**
 * Wohin ein Aufruf im Fenster geht: zum Server oder gar nicht. „Lokal“ gibt es dort nicht,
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
