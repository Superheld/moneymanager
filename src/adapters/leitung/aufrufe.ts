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
// **Was ausgeschlossen ist, hat einen von fünf Gründen:** es nimmt eine Funktion als
// Argument oder liefert eine (geht nicht als JSON), es hängt an Tauri, Dateien oder dem
// Schlüssel der Desktop-App (der Server hat dafür keine Entsprechung), es ist der
// Updater der App, es ist der Bankabruf selbst (Funktionen als Argument, die PIN des
// Nutzers), oder es liefert den ganzen Bestand für einen Leser im Prozess des Servers
// (`buchungsbestand`, die Werkzeuge unter `/mcp`). Den Abruf und die Prüfung eines Zugangs führt seit 3c der Server als AUFTRAG
// (`abrufform.ts`, `abrufclient.ts`): ein eigener Weg mit Zustand statt eines Aufrufs, der
// antwortet. Die Bankzugänge und ihre Zuordnungen
// gehen seit 3b über die Leitung — ohne Geheimnis, siehe unten.
//
// **Die Namen der Aufrufe sind Teil der Schnittstelle** (`LEITUNG_VERSION`): wer die
// Bedeutung eines erlaubten Aufrufs ändert, hebt die Version.

/** Aufrufe, die über die Leitung gehen, in der Reihenfolge von `dienste.ts`. */
export const ERLAUBT: readonly string[] = [
  "budgetuebersicht",
  "uebersicht",
  // Was die Übersicht und der Bereich Budgets nachfragen, statt es aus einer mitgeschickten
  // Sicht selbst zu rechnen (seit Leitung 2): lesend, je ein kleines Ergebnis.
  "budgetmonat",
  "budgetverlauf",
  "budgetzeilen",
  "buchungLaden",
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
  // Der Kategorienbaum allein, für Auswahlfelder (seit Leitung 10; vorher stand er in `konten`).
  "kategorienliste",
  "personAnlegen",
  "kontoAnlegen",
  // Ein Konto in der neuen Oberfläche: seine Angaben, geändert mit Kennung und Änderung.
  "kontoAendern",
  "kontoangaben",
  "bereichskontenLaden",
  "bereichskontenSetzen",
  "kategorieAnlegen",
  "kategorieAendern",
  "standardkategorienAnlegen",
  "abrufstand",
  // Die Bankzugänge gehen über die Leitung, aber nie mit einem Geheimnis: PIN und
  // Produktnummer sind nicht Teil von `Bankzugang`, und den Ausweis (`token`) schneidet der
  // Server zu (`server/schnitt.ts`). Beides legt die Verwaltung ab (`/api/verwaltung/*`).
  "bankzugaenge",
  "bankzugangSpeichern",
  "bankzugangLoeschen",
  // Die Bankzugänge der neuen Oberfläche: nur Namen und Tage, geändert mit Kennung und Änderung.
  "bankzugangAendern",
  "bankzugangsseite",
  // Was mit den gemeldeten Konten geschieht: nur Schlüssel, IBAN und Namen.
  "bankkontenwahl",
  "bankkontenUebernehmen",
  "umsatzformatSetzen",
  // Die Tagessicherungen: wie viele und von welchen Tagen, kein Name und kein Pfad.
  "sicherungsstand",
  "kontozuordnungen",
  "kontozuordnungenNachZugang",
  "kontozuordnungSpeichern",
  "kontozuordnungLoeschen",
  "personLoeschen",
  "kategorieLoeschen",
  "kontoLoeschen",
  "kontoStilllegen",
  "kontoWiederaufnehmen",
  "kontoloeschung",
  "kontoVollstaendigLoeschen",
  "letzterBelegtag",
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
  // Dasselbe für den Bereich Rücklagen (seit Leitung 2): lesend, je ein kleines Ergebnis.
  "ruecklageVerlauf",
  "ruecklagezeilen",
  "abschlussvorschau",
  "buchungswahl",
  "kaufsuche",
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
  // Was die Analyse je Register nachfragt (seit Leitung 5 nicht mehr die ganze Analysebasis):
  // lesend, je ein Ergebnis für einen Zeitraum oder eine Auswahl.
  "analysekopf",
  "analyseverlauf",
  "analysekosten",
  "analyseaufschluesselung",
  "analysebuchungen",
  "analysekategorien",
  "analyseausblick",
  "analyseplanrechnung",
  "analysebefunde",
  "analyseungeplant",
  "analysebericht",
  "depotentwicklung",
  "vertraege",
  "vertragAnlegen",
  "vertragAktualisieren",
  "vertragLoeschen",
  "vertragsvorschlagIgnorieren",
  "vertragskategorieUebertragen",
  "vertragsliste",
  "vertragserkennungen",
  "vertragserkennungSpeichern",
  // Was die Verträge auf eine Handlung nachfragen (seit Leitung 6 nicht mehr alle
  // Zahlungsspuren und Zuordnungen des Bestands): lesend, je für einen Vertrag oder eine Regel.
  "vertragszahlungen",
  "zuordnungsvorschlaege",
  "erkennungsprobe",
  "merkmalsvorschlag",
  "importUebernehmen",
  // Was die Review-Inbox nachfragt (seit Leitung 7 nicht mehr jeden Beleg des Bestands und
  // die Quellen der Kategorisierungskette): eine Seite mit Verdacht und Begründung je Zeile,
  // der Rückweg seitenweise, und die beiden Schreibwege über die ganze Inbox.
  "inbox",
  "weggelegte",
  "inboxVerbuchen",
  "inboxRestVerwerfen",
  // Dasselbe in der neuen Oberfläche: eine gekürzte Seite, geschrieben mit Kennungen oder Filter.
  "entwuerfe",
  "entwuerfeVerbuchen",
  "entwuerfeZuordnen",
  "entwuerfeWeglegen",
  "entwurfZurueckholen",
  "umsatzSpeichern",
  "umsaetzeSammelKategorisieren",
  "umsaetzeSammelVerwerfen",
  "umsaetzeBuchen",
  "merkmalskonfiguration",
  // Was die Werkbank des Trainings je Karte nachfragt (seit Leitung 8 nicht mehr das ganze
  // Trainingsmaterial): die Zahlen über das Material, eine Seite des Wortbestands, das Modell
  // ohne seine Gewichte, die Läufe ohne ihre Vorhersagen, der Abgleich ohne den Plan.
  "trainingsdaten",
  "wortbestand",
  "verwechslungszeilen",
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
  // Seit Leitung 10: Vormerkungen und Depot des gewählten Kontos, vorher in `konten` für jedes.
  "kontodetail",
  // Die Seiten der neuen Oberfläche, je eine Frage: Übersicht (Stand, alles, was noch
  // kommt, der Monat mit Planung), ein Konto (Stand, ein Monat, die nächsten Wochen),
  // „Zu erledigen", eine Buchung. Neue Namen heben die Version nicht.
  "uebersichtsstand",
  "kommtNoch",
  "monatsplan",
  "kontostand",
  "kontomonat",
  "kontosuche",
  "kontowochen",
  "aufgaben",
  "buchungsblatt",
  // Analyse: ein Monat je Kategorie, eine Kategorie, die Monate davor, das Geld je Woche.
  "ausgabenmonat",
  "ausgabenblatt",
  "ohneBudget",
  "ohneBudgetBlatt",
  "ausgabenverlauf",
  "geldausblick",
  // Budgets: Stand, ein Monat, ein Budget, und was das Formular annimmt; die beiden letzten schreiben.
  "budgetsstand",
  "budgetdetails",
  "budgetblatt",
  "budgetwahl",
  "budgetannahme",
  "budgetErstellen",
  "budgetAendern",
  // Rücklagen: Stand, je Art, eine Rücklage, was das Formular anbietet, die Geschichte, was sich
  // zuordnen lässt; die übrigen schreiben.
  "ruecklagenseite",
  "ruecklagendetails",
  "ruecklageblatt",
  "ruecklagenformular",
  "ruecklagengeschichte",
  "zuordenbareBuchungen",
  "ruecklageErstellen",
  "ruecklageAendern",
  "ersatzErstellen",
  "ersatzAendern",
  "ruecklageKategorieAendern",
  "ruecklageFormAendern",
  "ruecklageAlsSparziel",
  "altruecklageAusbuchen",
  // Vorsorge: Stand mit der Rechnung dahinter, Details; die beiden letzten schreiben.
  "vorsorgeueberblick",
  "vorsorgedetails",
  "vorsorgeAendern",
  "vorsorgeAnnahmeLoeschen",
  // Vermögen: Stand, Details, der Verlauf, das Blatt eines Eintrags und eines Depots, was zur Wahl steht;
  // die letzten sechs schreiben.
  "vermoegensstand",
  "vermoegensdetails",
  "vermoegensverlauf",
  "vermoegensblatt",
  "vermoegenswahl",
  "depotblatt",
  "depotverlauf",
  "vorsorgewahl",
  "vermoegenswertErstellen",
  "vermoegenswertAngabenAendern",
  "schuldErstellen",
  "schuldAngabenAendern",
  "depotAngabenAendern",
  "vorsorgeZaehlt",
  // Verträge: Stand, ein Jahr und einer seiner Monate, alle Verträge, einer, und was das
  // Formular annimmt, woran seine Buchungen zu erkennen sind; die letzten drei schreiben.
  "vertragsstand",
  "vertragsjahr",
  "vertragsmonat",
  "vertragsuebersicht",
  "vertragsblatt",
  "vertragswahl",
  "vertragsannahme",
  "vertragsregel",
  "vertragErstellen",
  "vertragAendern",
  "vertragsregelAendern",
  // Was der Kontoauszug nachfragt, statt aus einer mitgeschickten Sicht selbst zu rechnen
  // (seit Leitung 3): das Gebuchte eines Kontos seitenweise, der Vergleich eines Verdachts.
  "kontoauszug",
  // Seit Leitung 9: einzelne Zeilen davon, nach einer Änderung, die nur sie betrifft.
  "kontoauszugzeilen",
  "dublettenvergleich",
  "kontostandFesthalten",
  "anfangsbestandAbgleichen",
  "dublettenFreigeben",
  "dublettenFreigabeAufheben",
  "umbuchungErfassen",
  "buchungenSammelbearbeiten",
  "kategorieSetzen",
  "buchungenLoeschen",
  "abgleich",
  "kontoabgleich",
  // Die Herkunft der Zeilen eines Kontos, seitenweise (seit Leitung 3).
  "herkunftszeilen",
  "herkunftslaeufe",
  "kontolaeufe",
  "kontolauf",
  // Was der Buchungsdialog über EINE Zeile zeigt (seit Leitung 4 nicht mehr der ganze
  // Bestand), und die Gegenseiten einer Umbuchung, wenn er die Wahl zeigt.
  "buchungsdetail",
  "gegenbeinkandidaten",
  "paarungskandidaten",
  "buchungErfassen",
  "buchungBearbeiten",
  "buchungLoeschen",
  "pruefmarkerSetzen",
  "buchungenAbhaken",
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
  // Das Buchungsblatt der neuen Oberfläche: hinein Kennung und Änderung, nie eine ganze Buchung.
  "buchungsbearbeitung",
  "buchungsverlauf",
  "eintragskonten",
  "buchungAendern",
  "buchungAufteilen",
  "buchungsaufteilungAufheben",
  "buchungUmbuchen",
  "umbuchungLoesen",
  "buchungEntfernen",
  "buchungsaenderungenZuruecknehmen",
  "appStarten",
  "letztesKonto",
  "letztesKontoMerken",
];

/** Aufrufe, die nicht über die Leitung gehen, je mit einem Satz Grund. */
export const AUSGESCHLOSSEN: Readonly<Record<string, string>> = {
  konfigurationExport:
    "Schreibt eine Datei ins Exportverzeichnis der Desktop-App (Tauri); eine Datei gehört auf das Gerät, das sie anlegt, nicht auf den Server. Im Server-Betrieb geht der Export über die Verwaltung (`export-konfiguration`, Recht `verwalten` und Server-Passwort, `verwaltungsform.ts`), nicht über die Leitung.",
  bestandExport:
    "Wie `konfigurationExport`, und es trägt den ganzen Bestand: ein Aufruf, den jedes freigegebene Gerät ohne Weiteres ruft, wäre ein Weg, ihn auf ein Gerät zu ziehen. Im Server-Betrieb nur über die Verwaltung (`export-bestand`), mit Recht `verwalten`, Server-Passwort und der Sperre gegen Fehlversuche.",
  buchungsbestand:
    "Liefert jede Buchung des Bestands samt Belegen, für die Werkzeuge unter `/mcp`, die im Prozess des Servers laufen. Über die Leitung wäre es genau die Antwort, die mit dem Bestand wächst und die der Kontoauszug abgelegt hat (`adapters/ui/CLAUDE.md`, „Die Oberfläche zeigt nur an“) — und ein Weg, den ganzen Bestand ohne Verwaltung auf ein Gerät zu ziehen.",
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
    "Nimmt eine Funktion als Argument (`TanFrager`) und die PIN des Nutzers und dauert Minuten mit Rückfragen; das geht nicht als ein Aufruf mit Antwort. Im Server-Betrieb führt die Weiche ihn als Auftrag (`/api/abruf/*`, `abrufclient.ts`).",
  bankzugangPruefen:
    "Wie `bankAbrufen`: eine Funktion als Argument (`TanFrager`) und Rückfragen zwischendurch; im Server-Betrieb ein Auftrag (`/api/abruf/*`).",
  bankAbrufenMit:
    "Nimmt einen Adapter mit Funktionen als Argument; nicht kodierbar. Nur der Server ruft ihn, mit seinem eigenen FinTS-Adapter (`server/abruf.ts`).",
  bankzugangPruefenMit:
    "Nimmt einen Adapter mit Funktionen als Argument; nicht kodierbar. Nur der Server ruft ihn (`server/abruf.ts`).",
  abrufAdapterFuer:
    "Liefert einen Adapter mit Funktionen statt eines Datenwerts; nicht kodierbar — und kein Weg, mit einem Gerät den Adapter des Servers zu bekommen.",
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
