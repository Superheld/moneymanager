// Die Altlast der Rangfolge: Bezüge, die gegen die Rangfolge der Bereiche verstossen und
// (noch) bleiben dürfen. Die Regel selbst steht in `architektur.test.ts` (`RANG`), ihr
// Grund in der `CLAUDE.md` des Projekts unter „Zwischen den Bereichen gibt es eine Rangfolge".
//
// **Sie ist leer.** Jeder Bezug im Code folgt der Rangfolge; solange der Abbau lief, stand
// die Restschuld hier, nach Bereichspaar gruppiert, je Gruppe ein Satz, wie der Abbau
// aussieht.
//
// Sie bleibt stehen, aus demselben Grund wie die leere `ALTLAST` der Schichtgrenzen: sie
// benennt den Ausnahmefall, falls es je wieder einen gibt, und der Test hält sie ehrlich.
// Wie sie gehalten wird (geprüft im Test):
//
// - Ein Eintrag ist `quelldatei → zieldatei`, Pfade relativ zu `src/` mit `/`. Ein weiterer
//   Name aus DERSELBEN Zieldatei bricht nichts; ein Bezug auf eine ANDERE Datei des
//   höheren Bereichs ist ein neuer Verstoss und macht den Test rot.
// - Ein Eintrag, der nichts mehr verletzt, macht den Test ebenfalls rot. Wer eine Datei
//   umzieht, streicht ihre Einträge hier — ein abgebauter Bezug kann nicht still
//   zurückkommen.
// - Jeder Eintrag steht in der Gruppe seines Paares; sonst stimmte der Satz darüber nicht.
//
// Neue Einträge gehören nicht hinein: was neu gebaut wird, wird gleich richtig gebaut.

export interface AltlastGruppe {
  /** Der Bereich, aus dem bezogen wird. */
  readonly von: string;
  /** Der gleich- oder höherrangige Bereich, auf den er sich bezieht. */
  readonly auf: string;
  /** Was zu tun ist, damit die Gruppe verschwindet. */
  readonly abbau: string;
  readonly eintraege: readonly string[];
}

export const RANG_ALTLAST: readonly AltlastGruppe[] = [];

// ---------------------------------------------------------------------------
// Die Altlast der Regel „Die Oberfläche zeigt nur an“ (`architektur.test.ts`, gleichnamiger
// Block; die Regel in `adapters/ui/CLAUDE.md`).
//
// Je Eintrag ein Name, den die Oberfläche aus `application/` holt und mit dem sie selbst über
// Bewegungsdaten rechnet — über etwas, das mit der Zeit wächst (Buchungen, Belege,
// Zahlungsspuren, Wertreihen, Vorhersagen eines Trainings). Ein Ladeaufruf liefert dafür
// eine Basis, und der Bildschirm rechnet daraus; im Server-Betrieb geht die Basis jedes Mal
// ganz über die Leitung. So arbeiteten bis 2026-12-06 auch Übersicht, Budgets und Rücklagen.
//
// Gehalten wie die Rangfolge oben: ein Name, den die Oberfläche nicht mehr holt, macht den
// Test rot (wer abbaut, streicht hier), und neue Namen gehören nicht hinein — was neu gebaut
// wird, fragt nach einem Ergebnis statt nach einer Basis.
// ---------------------------------------------------------------------------

export interface RechnungsAltlast {
  /** Wo die Oberfläche rechnet, in Worten (die Dateien nennt der Test, wenn er rot wird). */
  readonly thema: string;
  /** Was zu tun ist, damit die Gruppe verschwindet. */
  readonly abbau: string;
  readonly namen: readonly string[];
}

export const RECHNUNG_ALTLAST: readonly RechnungsAltlast[] = [
  {
    thema: "Analyse",
    abbau:
      "Wie die Übersicht: je Register ein Use-Case mit Zeitraum, der sein Ergebnis liefert. `analyseLaden` hört auf, die Analysebasis an die Oberfläche zu geben.",
    namen: [
      "analyseAufschluesselung",
      "analyseAusblick",
      "analyseBefunde",
      "analyseBericht",
      "analyseBuchungen",
      "analyseFenster",
      "analyseGruppen",
      "analyseKategorienreihen",
      "analyseKostenverlauf",
      "analyseLiquiditaet",
      "analysePlanrechnung",
      "analyseReichweite",
      "analyseVerlauf",
    ],
  },
  {
    thema: "Analyse, Depot",
    abbau: "Ein Use-Case mit Depot und Zeitraum liefert die Entwicklung; die Depotsicht trägt dann keine ganze Wertreihe mehr.",
    namen: ["depotEntwicklung"],
  },
  {
    thema: "Kontoauszug",
    abbau: "Das Register eines Kontos kommt seitenweise von einem Use-Case; die Kontensicht trägt keine Buchungsliste mehr.",
    namen: ["registerSicht"],
  },
  {
    thema: "Dubletten, im Review und im Buchungsdialog",
    abbau: "Die Dublettenprüfung wird ein Use-Case: die zu prüfenden Umsätze hin, der Verdacht zurück. Den Bestand vergleicht er am Ort der Daten.",
    namen: ["entwurfVerdacht", "stapelVerdacht"],
  },
  {
    thema: "Verträge, die Erkennungsregel",
    abbau: "Probe und Merkmalsvorschlag werden Use-Cases mit Regel bzw. Vertrag als Argument; die Oberfläche bekommt keine Zahlungsspuren mehr.",
    namen: ["erkennungProbieren", "merkmaleVorschlagen"],
  },
  {
    thema: "Buchungsdialog, das Gegenbein einer Umbuchung",
    abbau: "Die Kandidaten kommen von einem Use-Case mit der Buchung als Argument; der Dialog bekommt keine Liste aller Buchungen.",
    namen: ["paarungsKandidaten"],
  },
  {
    thema: "Review, die Herkunft eines Vorschlags",
    abbau: "Der Befund kommt fertig mit der Zeile; die Quellen der Kategorisierungskette (Modell, Karten, Regeln) bleiben am Ort der Daten.",
    namen: ["vorschlagsbefundFuer"],
  },
  {
    thema: "Training",
    abbau:
      "Die Werkbank fragt je Karte nach: Matrix, Wortbestand und Übergänge des Abgleichs kommen fertig. Bewertung, Material und Abgleichsplan bleiben am Ort der Daten.",
    namen: ["bestandszahlen", "charakterWechsel", "merkmalsbestand", "uebergaenge", "verwechslungsmatrix"],
  },
];

// ---------------------------------------------------------------------------
// Die Altlast des Grössenwächters (`adapters/antwortgroesse.test.ts`): lesende Aufrufe,
// deren Antwort heute noch mit dem Bestand wächst. Die zweite Hälfte der Regel „Die
// Oberfläche zeigt nur an“ (`adapters/ui/CLAUDE.md`).
//
// Gehalten wie die beiden oben: ein Aufruf, der nicht mehr wächst, macht den Test rot (wer
// abbaut, streicht hier), und neue gehören nicht hinein.
// ---------------------------------------------------------------------------

export interface GroessenAltlast {
  /** Welcher Bildschirm die Antwort braucht. */
  readonly thema: string;
  /** Was zu tun ist, damit die Gruppe verschwindet. */
  readonly abbau: string;
  readonly aufrufe: readonly string[];
}

export const GROESSE_ALTLAST: readonly GroessenAltlast[] = [
  {
    thema: "Kontoauszug",
    abbau: "Das Register eines Kontos kommt seitenweise, die Herkunft je Konto und Zeitraum; keine Sicht trägt mehr alle Buchungen und Belege.",
    aufrufe: ["konten", "herkunft"],
  },
  {
    thema: "Buchungsdialog",
    abbau: "Der Dialog fragt für EINE Buchung nach: Einordnung, Auswahlen und Kandidaten für das Gegenbein kommen fertig.",
    aufrufe: ["buchungsdetail"],
  },
  {
    thema: "Review und Dubletten",
    abbau: "Die Dublettenprüfung wird ein Use-Case (`RECHNUNG_ALTLAST`, Dubletten); die Oberfläche bekommt nicht mehr alle Umsätze.",
    aufrufe: ["umsaetze"],
  },
  {
    thema: "Analyse",
    abbau: "Je Register ein Use-Case mit Zeitraum (`RECHNUNG_ALTLAST`, Analyse); das Depot ohne ganze Wertreihe, seine Entwicklung je Zeitraum.",
    aufrufe: ["analyse", "depots"],
  },
  {
    thema: "Verträge",
    abbau:
      "Die Sicht trägt, was der Bildschirm zeigt; Probe und Merkmalsvorschlag werden Use-Cases statt mitgeschickter Spuren und Zuordnungen.",
    aufrufe: ["vertraege", "vertragszuordnungen", "spuren"],
  },
  {
    thema: "Training",
    abbau: "Die Werkbank fragt je Karte nach (`RECHNUNG_ALTLAST`, Training); das Material bleibt am Ort der Daten.",
    aufrufe: ["trainingsdaten"],
  },
];
