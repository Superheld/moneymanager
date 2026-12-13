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
// ganz über die Leitung. So arbeiteten bis 2026-12-06 auch Übersicht, Budgets und Rücklagen, bis 2026-12-07 die
// Analyse, die Vertragserkennung, die Review-Inbox (Dublettenverdacht des Stapels und die
// Begründung eines Vorschlags, über `umsaetze` und die Quellen der Kategorisierungskette)
// und als letztes das Training (Wortbestand, Verwechslungsmatrix und die Übergänge eines
// Abgleichs, über das ganze Trainingsmaterial).
//
// **Sie ist leer**: die Oberfläche holt keinen Namen mehr, mit dem sie über Bewegungsdaten
// rechnet. Sie bleibt stehen, damit ein Ausnahmefall einen Ort hätte — mit dem Thema und
// einem Satz, wie der Abbau aussieht. Gehalten wie die Rangfolge oben: ein Name, den die
// Oberfläche nicht mehr holt, macht den Test rot (wer abbaut, streicht hier), und neue Namen
// gehören nicht hinein — was neu gebaut wird, fragt nach einem Ergebnis statt nach einer
// Basis. Wer doch einen Eintrag setzen will, begründet in `abbau`, warum die Rechnung heute
// nicht am Ort der Daten stehen kann und wann sie dorthin zieht.
// ---------------------------------------------------------------------------

export interface RechnungsAltlast {
  /** Wo die Oberfläche rechnet, in Worten (die Dateien nennt der Test, wenn er rot wird). */
  readonly thema: string;
  /** Was zu tun ist, damit die Gruppe verschwindet. */
  readonly abbau: string;
  readonly namen: readonly string[];
}

export const RECHNUNG_ALTLAST: readonly RechnungsAltlast[] = [];

// ---------------------------------------------------------------------------
// Die Altlast des Grössenwächters (`adapters/antwortgroesse.test.ts`): lesende Aufrufe,
// deren Antwort heute noch mit dem Bestand wächst. Die zweite Hälfte der Regel „Die
// Oberfläche zeigt nur an“ (`adapters/ui/CLAUDE.md`).
//
// **Sie ist leer** seit 2026-12-07: als letzter wuchs `trainingsdaten`, das ganze
// Trainingsmaterial der Werkbank; die fragt seitdem je Karte nach. Gehalten wie die beiden
// oben: ein Aufruf, der nicht mehr wächst, macht den Test rot (wer abbaut, streicht hier),
// und neue gehören nicht hinein. Wer doch einen Eintrag setzen will, begründet in `abbau`,
// warum die Antwort heute mit dem Bestand wachsen muss und wie sie begrenzt wird.
// ---------------------------------------------------------------------------

export interface GroessenAltlast {
  /** Welcher Bildschirm die Antwort braucht. */
  readonly thema: string;
  /** Was zu tun ist, damit die Gruppe verschwindet. */
  readonly abbau: string;
  readonly aufrufe: readonly string[];
}

export const GROESSE_ALTLAST: readonly GroessenAltlast[] = [];

// ---------------------------------------------------------------------------
// Die Ausnahmen von der festen Obergrenze des Grössenwächters (seit 2026-12-13,
// `ANTWORT_GRENZE` in `adapters/antwortgroesse.test.ts`). Die Altlast oben fragt, ob eine
// Antwort mit dem Bestand WÄCHST; die Grenze fragt, ob sie schon am Spielstand zu gross ist
// — eine Antwort, die den ganzen Kategorienbaum neben einer Liste trägt, wächst nicht und ist
// trotzdem zu dick für eine Handlung, die nur die Liste neu braucht.
//
// Je Aufruf ein Satz, warum er heute darüber liegt. Gehalten wie die Listen oben: eine
// Ausnahme, die nicht mehr darüber liegt, macht den Test rot (wer verkleinert, streicht
// hier). Eine neue gehört nur hinein, wenn die Antwort nachweislich nur trägt, was der
// Bildschirm beim Öffnen zeigt; wer den Baum oder eine Liste „für später“ mitschickt,
// fragt stattdessen nach. Mehrere tragen den Kategorienbaum ganz (`kategorien`), das ist
// der nächste Abbau: die Oberfläche holt ihn einmal mit `kategorienliste`.
// ---------------------------------------------------------------------------

export interface GroessenAusnahme {
  readonly aufruf: string;
  /** Warum die Antwort heute über der Grenze liegt, und was sie dafür trägt. */
  readonly warum: string;
}

export const GROESSE_AUSNAHMEN: readonly GroessenAusnahme[] = [
  { aufruf: "herkunftszeilen", warum: "Eine Seite von hundert Rohzeilen, jede mit allen Belegen und den Bankfeldern, die die Herkunft zeigt." },
  { aufruf: "kontoauszug", warum: "Eine Seite von hundert Zeilen; jede trägt die ganze Buchung, weil die Sammelbearbeitung sie zurückschreibt." },
  { aufruf: "analysebefunde", warum: "Alle Karten des Registers Befunde aus einer Nachfrage, damit sie denselben Bestand meinen; die Grossposten sind der grösste Teil." },
  { aufruf: "analysebuchungen", warum: "Eine begrenzte Liste von Buchungen unter einer Kategorie, je Zeile mit Namen und Einordnung." },
  { aufruf: "budgetbereich", warum: "Kategoriezeilen über alle Budgets, dazu Kategorienbaum, Konten und Kontonamen für die Masken des Bereichs." },
  { aufruf: "uebersicht", warum: "Drei Monatsergebnisse mit ihren Zeilen, Stände, Vorschau und Vermögen — alles, was die Übersicht beim Öffnen zeigt." },
  { aufruf: "ruecklagen", warum: "Rücklagen mit ihren Zeilen und der Deckung, dazu Kategorienbaum und Konten für die Masken des Bereichs." },
  { aufruf: "wortbestand", warum: "Eine Seite von fünfzig Wörtern, jedes mit seiner Verteilung über die Kategorien." },
  { aufruf: "budgetuebersicht", warum: "Kategoriezeilen über alle Budgets eines Monats, wie der Bereich Budgets sie zeigt." },
  { aufruf: "vertraege", warum: "Alle Verträge mit Regeln und Vorschlägen, dazu der Kategorienbaum für die Maske eines Vertrags." },
  { aufruf: "buchungsdetail", warum: "Die Auswahlen der Maske (Konten, Kategorienbaum, Verträge) neben der einen Zeile, die der Dialog zeigt." },
  { aufruf: "analyseausblick", warum: "Beide Karten des Ausblicks aus einer Nachfrage; die Liquiditätsvorschau trägt jeden Tag des Fensters." },
  { aufruf: "stammdaten", warum: "Personen, Konten mit Stand und der Kategorienbaum — die Stammdaten sind diese drei Listen." },
  { aufruf: "vermoegen", warum: "Der Verlauf des Nettovermögens je Monat neben allen Einträgen, die man daneben pflegt." },
  { aufruf: "merkmalskonfiguration", warum: "Die Konfiguration der Merkmale und jeder Ausschluss, den die Werkbank als Liste zeigt." },
];
