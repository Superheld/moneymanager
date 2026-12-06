// Welche Aufrufe aus `adapters/dienste.ts` über die Leitung gehen — und welche nicht.
//
// **Zwei Listen, und jeder Export steht in genau einer.** Die Leitung bietet nur an, was
// hier ausdrücklich als erlaubt steht. Ein neuer Use-Case in `dienste.ts` ist damit nie
// still von einem Gerät aus erreichbar: `aufrufe.test.ts` wird rot, bis er hier entweder
// freigegeben oder mit einem Grund ausgeschlossen ist. Die Begründung gehört zum
// Ausschluss, weil eine Regel ohne Grund am nächsten Randfall falsch angewendet wird.
//
// Die Datei kennt `dienste.ts` nicht (nur seine Namen): der Client darf sie lesen, ohne den
// Kern der App mitzuziehen.
//
// **Was ausgeschlossen ist, hat einen von vier Gründen:** es nimmt eine Funktion als
// Argument oder liefert eine (geht nicht als JSON), es hängt an Tauri, Dateien oder dem
// Schlüssel der Desktop-App (der Server hat dafür keine Entsprechung), es ist der
// Updater der App, oder es gehört zum Bankzugang und kommt mit Stufe 3 — dort liegen PIN
// und Produktnummer im Bestand, und was sie lesen könnte, soll nicht schon vorher über
// einen allgemeinen Aufruf erreichbar sein.
//
// **Die Namen der Aufrufe sind Teil der Schnittstelle** (`LEITUNG_VERSION`): wer die
// Bedeutung eines erlaubten Aufrufs ändert, hebt die Version.

/** Aufrufe, die über die Leitung gehen, in der Reihenfolge von `dienste.ts`. */
export const ERLAUBT: readonly string[] = [
  "budgetuebersicht",
  "uebersicht",
  "einrichtung",
  "budgetbereich",
  "budgetLoeschen",
  "budgetBetragLoeschen",
  "budgetAnlegen",
  "budgetvorschlagVerwerfen",
  "einstellungen",
  "regionSetzen",
  "experimente",
  "experimentSetzen",
  "konfigurationPlan",
  "konfigurationImport",
  "stammdaten",
  "personAnlegen",
  "kontoAnlegen",
  "bereichskontenLaden",
  "bereichskontenSetzen",
  "kategorieAnlegen",
  "standardkategorienAnlegen",
  "abrufstand",
  "personLoeschen",
  "kategorieLoeschen",
  "kontoLoeschen",
  "kontoStilllegen",
  "kontoWiederaufnehmen",
  "kontoloeschung",
  "kontoVollstaendigLoeschen",
  "umsaetze",
  "depots",
  "vermoegen",
  "vorsorge",
  "vorsorgezielFestlegen",
  "vorsorgezielLoeschen",
  "depotAendern",
  "vermoegenswertAnlegen",
  "vermoegenswertAendern",
  "vermoegenswertFuehren",
  "vermoegenswertLoeschen",
  "wertEintragen",
  "wertEntfernen",
  "schuldAnlegen",
  "schuldAendern",
  "schuldFuehren",
  "schuldLoeschen",
  "restschuldEintragen",
  "restschuldEntfernen",
  "ruecklagen",
  "uebertragvorschlaege",
  "uebertragvorschlagVerwerfen",
  "kontobelegung",
  "geldJeKonto",
  "ruecklageAnlegen",
  "ruecklageAktualisieren",
  "ruecklageRateLoeschen",
  "ruecklageZuordnen",
  "ruecklageAbschliessen",
  "ruecklageAusbuchen",
  "ruecklageLoeschen",
  "analyse",
  "vertraege",
  "vertragAnlegen",
  "vertragAktualisieren",
  "vertragLoeschen",
  "vertragsvorschlagIgnorieren",
  "vertragszuordnungenAbgleichen",
  "vertragskategorieUebertragen",
  "vertragsliste",
  "vertragserkennungen",
  "vertragserkennungSpeichern",
  "vertragszuordnungen",
  "spuren",
  // Die Quellen der Kategorisierungskette sind Daten (Karten, Regeln, Modell), keine Funktionen;
  // die Review-Inbox braucht sie, um die Herkunft eines Vorschlags zu zeigen.
  "kategorisierung",
  "importUebernehmen",
  "offeneUmsaetze",
  "umsatzSpeichern",
  "umsaetzeSammelKategorisieren",
  "umsaetzeSammelVerwerfen",
  "importLaeufe",
  "umsaetzeBuchen",
  "merkmalskonfiguration",
  "trainingsdaten",
  "modellStand",
  "modellTrainieren",
  "laufhistorie",
  "merkmalswirkung",
  "herkunftUmschalten",
  "wortSperren",
  "wortFreigeben",
  "grundausstattungZurueck",
  "kategorieAbgleichVorschau",
  "kategorieAbgleichAnwenden",
  "merkmaleZuBuchung",
  "konten",
  "kontostandFesthalten",
  "anfangsbestandAbgleichen",
  "dublettenFreigeben",
  "dublettenFreigabeAufheben",
  "umbuchungErfassen",
  "buchungenSammelbearbeiten",
  "buchungenLoeschen",
  "abgleich",
  "herkunft",
  "buchungsdetail",
  "buchungErfassen",
  "buchungBearbeiten",
  "buchungLoeschen",
  "pruefmarkerSetzen",
  "umbuchungLoeschen",
  "bankzeileVerwerfen",
  "buchungSplitten",
  "splitAufheben",
  "buchungenPaaren",
  "gegenbeinErzeugen",
  "umbuchungsBeinBearbeiten",
  "vertragZuordnenVonHand",
  "vertraegeSammelZuordnen",
  "vertragZuordnungZuruecksetzen",
  "paarungLoesen",
  "buchungshistorie",
  "buchungZuruecksetzen",
  "appStarten",
  "letztesKonto",
  "letztesKontoMerken",
];

/** Aufrufe, die nicht über die Leitung gehen, je mit einem Satz Grund. */
export const AUSGESCHLOSSEN: Readonly<Record<string, string>> = {
  konfigurationExport:
    "Schreibt eine Datei ins Exportverzeichnis der Desktop-App (Tauri); eine Datei gehört auf das Gerät, das sie anlegt, nicht auf den Server.",
  bestandExport:
    "Wie `konfigurationExport`, und es trägt den ganzen Bestand: ein Export über die Leitung wäre ein Weg, ihn auf ein Gerät zu ziehen.",
  aktualisierungSuchen:
    "Der Updater der Desktop-App (Tauri); der Server aktualisiert sich über sein Image.",
  aktualisierungJetztSuchen:
    "Der Updater der Desktop-App (Tauri); der Server aktualisiert sich über sein Image.",
  aktualisierungInstallieren:
    "Spielt eine neue App-Fassung ein und startet neu; auf dem Server ohne Sinn und mit Wirkung auf den falschen Prozess.",
  aktualisierungspruefung:
    "Einstellung des Updaters der Desktop-App; über die Leitung geändert, bliebe sie ohne Wirkung.",
  aktualisierungspruefungSetzen:
    "Einstellung des Updaters der Desktop-App; über die Leitung geändert, bliebe sie ohne Wirkung.",
  aktualisierungBeta:
    "Einstellung des Updaters der Desktop-App; über die Leitung geändert, bliebe sie ohne Wirkung.",
  aktualisierungBetaSetzen:
    "Einstellung des Updaters der Desktop-App; über die Leitung geändert, bliebe sie ohne Wirkung.",
  bankAbrufen:
    "Nimmt eine Funktion als Argument (`TanFrager`, Fortschritt) und die PIN des Nutzers; beides geht nicht über eine JSON-Leitung. Der Abruf kommt mit Stufe 3 als eigener Weg.",
  abrufAdapterFuer:
    "Liefert einen Adapter mit Funktionen statt eines Datenwerts; nicht kodierbar.",
  bankzugaenge:
    "Zugangsdaten zur Bank. Mit Stufe 3 kommen PIN und Produktnummer in den Bestand; ein Zugang soll nie über einen allgemeinen Aufruf lesbar werden, sondern über eine eigene Verwaltung ohne Geheimnisse.",
  bankzugangSpeichern:
    "Zugangsdaten zur Bank; siehe `bankzugaenge`.",
  bankzugangLoeschen:
    "Zugangsdaten zur Bank; siehe `bankzugaenge`.",
  kontozuordnungen:
    "Gehört zum Bankzugang (ordnet Bankkonten eigenen Konten zu) und kommt mit ihm in Stufe 3.",
  kontozuordnungenNachZugang:
    "Gehört zum Bankzugang; siehe `kontozuordnungen`.",
  kontozuordnungSpeichern:
    "Gehört zum Bankzugang; siehe `kontozuordnungen`.",
  kontozuordnungLoeschen:
    "Gehört zum Bankzugang; siehe `kontozuordnungen`.",
  zugangsstand:
    "Passphrase und Datenschlüssel der Desktop-App (Tauri-Port); der Server hat keinen Nutzer, der entsperrt, sein Schlüssel liegt in einer Datei.",
  zugangEinrichten:
    "Passphrase der Desktop-App; siehe `zugangsstand`.",
  zugangEntsperren:
    "Passphrase der Desktop-App; siehe `zugangsstand`.",
  zugangMitCode:
    "Passphrase der Desktop-App; siehe `zugangsstand`.",
  zugangPassphraseWechseln:
    "Passphrase der Desktop-App; siehe `zugangsstand`.",
  zugangCodeZeigen:
    "Würde den Wiederherstellungscode, also den Datenschlüssel, herausgeben; siehe `zugangsstand`.",
  zugangSchluesselWechseln:
    "Neuverschlüsselung der Desktop-App; der Server kann sie nicht (siehe `server/CLAUDE.md`).",
  zugangSperren:
    "Sperrt die Desktop-App; der Server hat keine Sperre, die ein Gerät setzen könnte.",
  zeitsperre:
    "Die Zeitsperre gehört zur Sperre der Desktop-App (siehe `zugangSperren`); der Server sperrt sich nicht. Ob ein Gerät sie je Gerät hält, entscheidet der Client (Stufe 2b).",
  zeitsperreSetzen:
    "Stellt die Zeitsperre der Desktop-App ein; siehe `zeitsperre`.",
};

const ERLAUBT_MENGE: ReadonlySet<string> = new Set(ERLAUBT);
const AUSGESCHLOSSEN_MENGE: ReadonlySet<string> = new Set(Object.keys(AUSGESCHLOSSEN));

export const istErlaubt = (name: string): boolean => ERLAUBT_MENGE.has(name);
export const istAusgeschlossen = (name: string): boolean => AUSGESCHLOSSEN_MENGE.has(name);
