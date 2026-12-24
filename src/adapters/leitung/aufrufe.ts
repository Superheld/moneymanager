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
  "budgetLoeschen",
  "budgetBetragLoeschen",
  "budgetvorschlagVerwerfen",
  "einstellungen",
  "regionSetzen",
  "experimente",
  "experimentSetzen",
  "konfigurationPlan",
  "konfigurationImport",
  "stammdaten",
  // Der Kategorienbaum allein, für Auswahlfelder (seit Leitung 10).
  "kategorienliste",
  "personAnlegen",
  "kontoAnlegen",
  // Ein Konto: seine Angaben, geändert mit Kennung und Änderung.
  "kontoAendern",
  "kontoangaben",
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
  // Die Seite der Bankzugänge: nur Namen und Tage, geändert mit Kennung und Änderung.
  "bankzugangAendern",
  "bankzugangsseite",
  // Was mit den gemeldeten Konten geschieht: nur Schlüssel, IBAN und Namen.
  "bankkontenwahl",
  "bankkontenUebernehmen",
  "umsatzformatSetzen",
  // Die Tagessicherungen: wie viele und von welchen Tagen, kein Name und kein Pfad.
  "sicherungsstand",
  "kontozuordnungLoeschen",
  "personLoeschen",
  "kategorieLoeschen",
  "kontoLoeschen",
  "kontoStilllegen",
  "kontoWiederaufnehmen",
  "kontoloeschung",
  "kontoVollstaendigLoeschen",
  "vorsorgezielFestlegen",
  "vorsorgezielLoeschen",
  "vermoegenswertFuehren",
  "vermoegenswertLoeschen",
  "wertEintragen",
  "wertEntfernen",
  "schuldFuehren",
  "schuldLoeschen",
  "restschuldEintragen",
  "restschuldEntfernen",
  // Was die Rücklagen auf eine Handlung nachfragen (seit Leitung 2): lesend, je ein kleines Ergebnis.
  "abschlussvorschau",
  "buchungswahl",
  "kaufsuche",
  "uebertragvorschlagVerwerfen",
  "ruecklageRateLoeschen",
  "ruecklageZuordnen",
  "ruecklageAbschliessen",
  "ruecklageLoeschen",
  // Was die Monate gekostet haben, für einen Zeitraum (seit Leitung 5).
  "analysekosten",
  "vertragLoeschen",
  "vertragsvorschlagIgnorieren",
  "vertragskategorieUebertragen",
  // Was die Verträge auf eine Handlung nachfragen (seit Leitung 6 nicht mehr alle
  // Zahlungsspuren und Zuordnungen des Bestands): lesend, je für einen Vertrag oder eine Regel.
  "zuordnungsvorschlaege",
  "erkennungsprobe",
  "merkmalsvorschlag",
  "importUebernehmen",
  // Was eine Datei brachte (seit Leitung 7): eine Seite, der Rückweg seitenweise, geschrieben mit
  // Kennungen oder Filter, oder über alles, was wartet.
  "weggelegte",
  "inboxVerbuchen",
  "inboxRestVerwerfen",
  "entwuerfe",
  "entwuerfeVerbuchen",
  "entwuerfeZuordnen",
  "entwuerfeWeglegen",
  "entwurfZurueckholen",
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
  // Die Seiten der Oberfläche, je eine Frage: Übersicht (Stand, alles, was noch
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
  // Budgets: Stand, ein Jahr und einer seiner Monate, was auf den Konten sein muss, alle, eines,
  // und was das Formular annimmt; die beiden letzten schreiben.
  "budgetsstand",
  "budgetjahr",
  "budgetdetails",
  "budgetbedarf",
  "budgetliste",
  "budgetblatt",
  "budgetwahl",
  "budgetannahme",
  "budgetErstellen",
  "budgetAendern",
  // Rücklagen: Stand, ein Jahr, ein Monat, je Art, eine Rücklage, was das Formular anbietet, die Geschichte, was sich
  // zuordnen lässt; die übrigen schreiben.
  "ruecklagenseite",
  "ruecklagenjahr",
  "ruecklagenmonat",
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
  // Der Vergleich zweier Buchungen, die womöglich dieselbe sind (seit Leitung 3).
  "dublettenvergleich",
  "kontostandFesthalten",
  "anfangsbestandAbgleichen",
  "dublettenFreigeben",
  "dublettenFreigabeAufheben",
  "umbuchungErfassen",
  "kategorieSetzen",
  "kontoabgleich",
  // Woher die Buchungen eines Kontos kamen, seitenweise.
  "kontolaeufe",
  "kontolauf",
  // Die Gegenseiten einer Umbuchung, wenn die Wahl dasteht.
  "paarungskandidaten",
  "buchungErfassen",
  "pruefmarkerSetzen",
  "buchungenAbhaken",
  "vertragZuordnenVonHand",
  "vertragZuordnungZuruecksetzen",
  // Das Blatt einer Buchung: hinein Kennung und Änderung, nie eine ganze Buchung.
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
];

/** Aufrufe, die nicht über die Leitung gehen, je mit einem Satz Grund. */
export const AUSGESCHLOSSEN: Readonly<Record<string, string>> = {
  konfigurationExport:
    "Schreibt eine Datei ins Exportverzeichnis der Desktop-App (Tauri); eine Datei gehört auf das Gerät, das sie anlegt, nicht auf den Server. Im Server-Betrieb geht der Export über die Verwaltung (`export-konfiguration`, Recht `verwalten` und Server-Passwort, `verwaltungsform.ts`), nicht über die Leitung.",
  bestandExport:
    "Wie `konfigurationExport`, und es trägt den ganzen Bestand: ein Aufruf, den jedes freigegebene Gerät ohne Weiteres ruft, wäre ein Weg, ihn auf ein Gerät zu ziehen. Im Server-Betrieb nur über die Verwaltung (`export-bestand`), mit Recht `verwalten`, Server-Passwort und der Sperre gegen Fehlversuche.",
  buchungsbestand:
    "Liefert jede Buchung des Bestands samt Belegen, für die Werkzeuge unter `/mcp`, die im Prozess des Servers laufen. Über die Leitung wäre es genau die Antwort, die mit dem Bestand wächst (`adapters/ui/CLAUDE.md`, „Die Oberfläche zeigt nur an“) — und ein Weg, den ganzen Bestand ohne Verwaltung auf ein Gerät zu ziehen.",
  budgetuebersicht:
    "Die Budgets eines Monats samt allen Kategorien, für die Werkzeuge unter `/mcp`, die im Prozess des Servers laufen. Die Oberfläche fragt ihre eigenen, kleinen Seiten (`budgetsstand`, `budgetdetails`).",
  uebersicht:
    "Wie `budgetuebersicht`: die ganze Übersicht für `/mcp`. Die Oberfläche fragt `uebersichtsstand`, `kommtNoch` und `monatsplan`.",
  ruecklagen:
    "Wie `budgetuebersicht`: alle Rücklagen für `/mcp`. Die Oberfläche fragt `ruecklagenseite` und `ruecklageblatt`.",
  vertraege:
    "Wie `budgetuebersicht`: alle Verträge für `/mcp`. Die Oberfläche fragt `vertragsstand` und `vertragsblatt`.",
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
