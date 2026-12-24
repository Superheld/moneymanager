// Die Import-Fläche der Anwendungsschicht — alles, was ein Screen sehen darf.
//
// `adapters/ui/` importiert weder `core/` noch `adapters/persistence/` (CLAUDE.md,
// geprüft in `src/architektur.test.ts`). Was ein Screen braucht, kommt
// von hier. Die Datei zieht dabei eine Linie, und die ist der ganze Punkt:
//
//   VOKABULAR wird durchgereicht — Domänentypen und wertfreie Helfer. Ein Typ trifft
//   keine Entscheidung, `geldFormatieren` auch nicht; sie zu kapseln wäre Zeremonie
//   ohne Gegenwert.
//
//   ENTSCHEIDUNGEN nicht — alles, was AUSWÄHLT oder RECHNET (`budgetStand`,
//   `kontoRegister`, `kategorieAggregat`, `monatsAusblicke` …) liegt hinter einem
//   Use-Case, auch beim reinen Lesen. Wer eine solche Funktion hier vermisst, sucht in
//   Wahrheit eine Sicht, die es noch nicht gibt.
//
//   Reine Funktionen, mit denen die Oberfläche aus einer geladenen Basis selbst rechnete,
//   standen bis 2026-12-07 als Altlast der Regel „Die Oberfläche zeigt nur an“ hier
//   (`src/architektur.altlast.ts`, `RECHNUNG_ALTLAST`, heute leer); die letzte war
//   `verwechslungsmatrix`, die das Training jetzt fertig mitliefert. Neue kommen nicht dazu.
//
// Warum so streng: bis 2026-08-19 galt die Regel nur fürs Schreiben. Beim Lesen holte
// sich jeder Screen seine Rohteile selbst — und „welche Buchung zählt gegen ein Budget"
// war dadurch an drei Stellen erfunden und an der vierten vergessen. Dieselbe Übersicht
// zeigte für dasselbe Budget gleichzeitig null Verbrauch und einen überschrittenen Rahmen.

// ---------------------------------------------------------------------------
// Vokabular: sämtliche Domänentypen. `export type *` reicht ausschliesslich Typen
// durch — Funktionen kommen so nicht mit, die Linie hält sich also von selbst.
// ---------------------------------------------------------------------------
export type * from "../core";

// ---------------------------------------------------------------------------
// Vokabular: wertfreie Helfer und Konstanten. Formatieren, umrechnen, benennen —
// nichts davon wählt aus. Diese Liste ist bewusst explizit: was hinzukommt, ist eine
// Entscheidung, kein Automatismus.
// ---------------------------------------------------------------------------
export {
  // Geld: formatieren und parsen, immer über die Währungs-/Locale-Schicht
  geldFormatieren,
  geldFormatierenMitSymbol,
  parseBetrag,
  minorZuMajor,
  majorZuMinor,
  centZuEuro,
  euroZuCent,
  istCent,
  // Währung und Region
  waehrungssymbol,
  waehrungNachCode,
  REGIONEN,
  STANDARD_REGION,
  STANDARD_WAEHRUNG,
  // Datum: reine String-Arithmetik auf ISO-Daten
  toIso,
  parseIso,
  addTage,
  addMonate,
  monateZwischen,
  // Abgeleitete Eigenschaften EINES Objekts. Die Grenze läuft hier an der Frage, ob
  // etwas über eine SAMMLUNG geht: `monatsRuecklage(ruecklage)` ist Ziel durch Frist und
  // kann gar nichts auswählen. `ruecklagenDeckung(alle, …)` dagegen verteilt
  // Kontostände über alle Rücklagen — das ist eine Sicht.
  monatsRuecklage,
  // Welche der beiden Formen eine Rücklage hat. Eine Auskunft über EIN Objekt, und die
  // Oberfläche braucht sie: an ihr hängt, welche Felder die Maske zeigt.
  hatZiel,
  // Ihr ganzes Ziel, das am Anfang schon Angesparte eingeschlossen.
  zielGesamt,
  // Wird diese Rücklage noch ausgebucht statt abgeschlossen? Eine Auskunft über EINE Rücklage.
  istAltbestand,
  // Baum-Auskünfte über die Kategorien: sie ordnen ein, sie wählen nicht aus.
  hauptkategorie,
  // Liest EIN Modell zeilenweise — reine Umformung seiner eigenen Gewichte, keine
  // Auswahl über den Bestand.
  kategorieprofile,
  herkunftVon,
  // Zerlegen und Zusammensetzen eines Tokens — reine Umformung, keine Auswahl. Die
  // Oberfläche braucht beides, weil die Ausschlussliste am nackten Wort hängt.
  wortVon,
  merkmalName,
  // Eigenschaften EINER Buchung bzw. EINES Empfängernamens.
  istGeteilt,
  // Trifft ein Muster diesen Text? Ein Vergleich, keine Auswahl — und die Oberfläche
  // braucht ihn, um zu erkennen, ob ein vorhandenes Muster einen Namen schon abdeckt.
  musterTrifft,
  anbieterSchluessel,
  // Aufzählungen, die die UI als Auswahl anbietet
  KONTOTYPEN,
  KONTOKLASSEN,
  // Die Arten eines Vermögenswerts und einer Schuld — die Masken bieten sie zur Wahl.
  VERMOEGENSARTEN,
  VERBINDLICHKEITSARTEN,
  // Die Kostenarten der Ergebnisrechnung in ihrer Reihenfolge — eine Aufzählung, über
  // die Tabelle und Diagramm der Kostensicht laufen, keine Entscheidung.
  KOSTENZEILEN,
  // Ein Vorschlag ist keine Entscheidung: `klasseVorschlag` leitet aus dem Typ ab, was
  // beim Anlegen sinnvoll voreingestellt ist. Ändern kann der Nutzer es immer.
  klasseVorschlag,
  // Ebenso die Art aus dem Namen eines Vermögenswerts oder einer Schuld.
  vermoegensartVorschlag,
  schuldartVorschlag,
  MERKMALSHERKUENFTE,
  // Die drei Merkmalsarten einer Erkennungsregel — die Maske bietet sie je Zeile an.
  MERKMALSARTEN,
  RHYTHMUS_MONATE,
  // Fehler mit fachlichem Schlüssel — die UI übersetzt ihn
  FachlicherFehler,
  // Datum X Tage ab heute — eine Rechnung über zwei Zahlen, keine Auswahl. Die
  // Oberfläche braucht es, um das Fenster zu beschriften, das sie gerade zeigt.
  fensterEnde,
  // Die Summe der Vormerkungen und ihre Zahl — die Anzeige braucht dieselbe Rechnung
  // wie die Vorschau, und zwei Additionen an zwei Orten laufen auseinander.
  vormerkungslast,
  // Wird dieses Konto noch geführt? Eine Auskunft über EIN Konto, wie `hatZiel`.
  istAktiv,
  // **Die Ausnahme in dieser Liste, und sie steht hier mit Begründung.** `waehlbareKonten`
  // geht über eine SAMMLUNG und wäre nach der Grenze oben eine Sicht. Sie greift nicht auf
  // den Bestand zu: sie filtert die Liste, die der Screen ohnehin schon in der Hand hält,
  // und beantwortet keine Frage über die Daten, sondern über ein ANGEBOT — welche Konten
  // eine Auswahl anbieten darf.
  //
  // Hinter einen Use-Case gelegt bräuchte jeder Dialog einen zweiten Ladeaufruf für eine
  // Liste, die er schon hat. Ausgelassen müsste jeder von neun Dialogen die Regel selbst
  // hinschreiben — und ihre zweite Hälfte (`|| das schon Gewählte`) ist genau die, die
  // einer vergisst, worauf eine alte Buchung stillschweigend ihr Konto wechselt. Das ist
  // dieselbe Sorte Fehler, gegen die die Strenge dieser Datei überhaupt gebaut ist; hier
  // zeigt sie in die andere Richtung.
  waehlbareKonten,
} from "../core";

// ---------------------------------------------------------------------------
// Use-Cases. Schreibend wie lesend.
// ---------------------------------------------------------------------------
export {
  budgetuebersichtLaden,
  // Was die Oberfläche zu einem Monat oder einem Budget nachfragt — geladen und gerechnet
  // am Ort der Daten. Die reinen Funktionen dahinter (`budgetstaende`, `budgetVerlauf`,
  // `budgetzeilenImMonat` …) gibt es hier seit 2026-12-06 nicht mehr: die Oberfläche
  // rechnete mit ihnen aus einer mitgeschickten Sicht, und die trug den ganzen Kontoauszug.
  budgetmonatLaden,
  budgetverlaufLaden,
  budgetzeilenLaden,
  type Budgetmonat,
  type BudgetzeilenDeps,
  type Budgetstand,
  type Uebertragstand,
  type Kategoriezeile,
  type Zeilentraeger,
  type Budgetuebersicht,
  type BudgetsichtDeps,
  budgetbereichLaden,
  budgetLoeschen,
  type Budgetbereich,
  type BudgetbereichDeps,
} from "./budgets/budgetsichten";
export {
  budgetAnlegen,
  budgetBetragLoeschen,
  type BudgetEingabe,
} from "./budgets/budgetAnlegen";
export {
  budgetvorschlaegeLaden,
  budgetvorschlagIgnorieren,
  ignorierteBudgetvorschlaege,
} from "./budgets/budgetvorschlaege";
export {
  uebertragvorschlaegeLaden,
  uebertragvorschlagIgnorieren,
  ignorierteUebertragvorschlaege,
  type UebertragvorschlagDeps,
} from "./budgets/uebertragvorschlaege";
export {
  vertraegeLaden,
  type Vertragssicht,
  type Vertragszeile,
  type Vertragskennzahlen,
  type Zuordnungsvorschlag,
  type VertragsichtDeps,
  erkennungsentwurf,
  ENTWURF_VERTRAG_ID,
  type Erkennungsprobe,
  type Merkmalsvorschlag,
  vertragszahlungenLaden,
  type Vertragszahlungen,
  zuordnungsvorschlaegeLaden,
  type Zuordnungsvorschlaege,
  erkennungsprobeLaden,
  ERKENNUNGSPROBE_HOECHSTENS,
  merkmalsvorschlagLaden,
} from "./vertraege/vertragssichten";
export {
  vertragAnlegen,
  vertragAktualisieren,
  vertragLoeschen,
  type VertragEingabe,
  type VertragErgebnis,
} from "./vertraege/vertragAnlegen";
export {
  vertragskategorieUebertragen,
  type UebertragungErgebnis,
  type VertragskategorieDeps,
} from "./vertraege/vertragskategorie";
export { zahlungsspuren } from "./buchung/zahlungsspuren";
export {
  historieLaden,
  buchungZuruecksetzen,
  type Buchungshistorie,
  type Rueckwegstand,
} from "./buchung/buchungshistorie";
export { buchungenAbhaken, pruefmarkerSetzen } from "./buchung/pruefmarker";
export {
  zuordnungenAbgleichen,
  zuordnungVonHand,
  vertragsnamenLaden,
  vertragsBuchungenLaden,
  type Sammelziel,
} from "./vertraege/vertragszuordnung";
export { vorschlagIgnorieren as vertragsvorschlagIgnorieren } from "./vertraege/vertragsvorschlaege";
export {
  herkunftszeilenLaden,
  herkunftslaeufeLaden,
  type Herkunftsfilter,
  type Herkunftsseite,
  type Herkunftsstatus,
  type Herkunftszeile,
  type Laufbefund,
  type Laufseite,
  HERKUNFTSSEITE_HOECHSTENS,
  type Kontolaeufe,
  type Kontolauf,
  type Laufinhalt,
  type Laufzeile,
} from "./herkunftsicht";
export {
  abgleichLaden,
  type Abgleichzeile,
  type Kontoabgleich,
  type Ankerpunkt,
  type AbgleichDeps,
} from "./buchung/abgleichsicht";
export {
  kontenLaden,
  kontodetailLaden,
  kontoauszugLaden,
  kontoauszugzeilenLaden,
  dublettenvergleichLaden,
  ABRUF_QUELLEN,
  type Artfilter,
  type Dublettenvergleich,
  type Kontensicht,
  type Kontodetail,
  type Kontoauszugskopf,
  type Kontoauszugsseite,
  type Kontoauszugszeilen,
  type Kontozeile,
  type Registerfilter,
  type Registerkategorie,
  type Registerzeile,
  type Seitenwahl,
  type Vergleichsseite,
  type KontenDeps,
} from "./kontensichten";
export {
  AENDERUNGSBEREICHE,
  ALLES_GEAENDERT,
  KEINE_AENDERUNG,
  betrifft,
  buchungslisteBetroffen,
  hoehereReichweite,
  meldungenVereinen,
  type Abhaengigkeit,
  type Aenderungsbereich,
  type Aenderungsmeldung,
  type Listenbetroffenheit,
  type Reichweite,
} from "./aenderungsmeldung";
export {
  inboxLaden,
  inboxRestVerwerfen,
  weggelegteLaden,
  type Inboxfilter,
  type Inboxseite,
  type Inboxstatus,
  type Inboxverdacht,
  type Inboxzeile,
  type Vorschlagsbegruendung,
  type Weggelegtseite,
} from "./inboxsicht";
export { ENTWURFSSEITE_HOECHSTENS, type Entwurfsauswahl, type Entwurfsseite, type Entwurfszeile } from "./entwuerfe";
export {
  freigabeSchluessel,
  freigegebenePaare,
  type Dublettenfreigabe,
  type Dublettenverdacht,
} from "./dubletten/dublettensicht";
export { dublettenFreigeben, dublettenFreigabeAufheben } from "./dubletten/dublettenFreigabe";
export {
  anfangsbestandAbgleichen,
  kontostandFesthalten,
  type Abgleichergebnis,
} from "./buchung/kontostandAnker";
export { buchungErfassen, type BuchungEingabe } from "./buchung/buchungErfassen";
export { umbuchungErfassen } from "./buchung/umbuchungErfassen";
export { type VerbuchenErgebnis } from "./buchung/umsatzVerbuchen";
export {
  buchungenSammelbearbeiten,
  kategorieSetzen,
  buchungenLoeschen,
  type SammelAenderung,
} from "./buchung/buchungenSammelbearbeiten";
// Die Analyse fragt je Register nach (seit 2026-12-07): jeder Use-Case nimmt Zeitraum und
// Auswahl und liefert sein Ergebnis fertig. Die reinen Funktionen dahinter (`analyseVerlauf`,
// `analyseBefunde` …) stehen nicht mehr hier — sie rechnen über die ganze Analysebasis, und
// die bleibt am Ort der Daten.
export {
  analysekopfLaden,
  analyseverlaufLaden,
  analysekostenLaden,
  analyseaufschluesselungLaden,
  analysebuchungenLaden,
  analysekategorienLaden,
  analyseausblickLaden,
  analyseplanrechnungLaden,
  analysebefundeLaden,
  analyseungeplantLaden,
  analyseberichtLaden,
  depotentwicklungLaden,
  AUSBLICK_VORAUS,
  AUSBLICK_ZURUECK,
  AUSREISSER_HOECHSTENS,
  LIQUIDITAET_TAGE,
  type AnalyseDeps,
  type Analysefenster,
  type Analysekopf,
  type Aufschluesselungssicht,
  type Ausblickssicht,
  type Befunde,
  type Befundsicht,
  type Bericht,
  type Berichtssicht,
  type Depotentwicklung,
  type DepotentwicklungDeps,
  type Depotentwicklungen,
  type GrosspostenZeile,
  type Kategorienreihen,
  type Kategoriensicht,
  type KostenMonat,
  type Kostensicht,
  type Kostenverlauf,
  type Liquiditaetssicht,
  type Liquiditaetszeile,
  type Reichweitensicht,
  type UngeplantZeile,
  type Verlaufspunkt,
  type Verlaufssicht,
  type Zeitraum,
} from "./analysesichten";
export {
  geldausblickLaden,
  geldJeWocheLaden,
  kontowochenLaden,
  KONTOWOCHEN,
  type Ausblickswoche,
  type Geldausblick,
  type Kontoausblick,
  type Geldwochensicht,
  type Kontowochen,
  type Wochenreihe,
} from "./geldwochensicht";
export {
  AUSGABENSEITE_HOECHSTENS,
  VERLAUFSSPANNEN,
  type Ausgabenblatt,
  type Ausgabenmonat,
  type Ausgabenvergleich,
  type Ausgabenverlauf,
  type Ausgabenzeile,
  type OhneBudget,
  type OhneBudgetBlatt,
  type Unterkategorie,
  type Verlaufsabschnitt,
  type Verlaufsart,
  type Verlaufsspanne,
  type Verlaufswerte,
} from "./analyseseiten";
export {
  depotsLaden,
  type Depotdaten,
  type Depotstand,
  type Positionszeile,
  type DepotDeps,
} from "./depot/depotsichten";
export {
  vermoegenLaden,
  type Beobachtungszeile,
  type Depotzeile,
  type Verrechnungskontozeile,
  type Schuldzeile,
  type VermoegenDeps,
  type Vermoegenssicht,
  type Vermoegenswertzeile,
} from "./vermoegen/vermoegensichten";
export {
  vorsorgeLaden,
  vorsorgezielFestlegen,
  vorsorgezielLoeschen,
  type VorsorgeDeps,
  type Vorsorgesicht,
  type VorsorgezielEingabe,
} from "./vorsorge/vorsorge";
export {
  VERMOEGENSSPANNEN,
  type Depotblatt,
  type Depotstufe,
  type Eintragsart,
  type Papier,
  type Schuldblatt,
  type Vermoegensblatt,
  type Vermoegensdetails,
  type Vermoegensposten,
  type Vermoegensspanne,
  type Vermoegensstand,
  type Vermoegensstufe,
  type Vermoegenswahl,
  type Vorsorgewahlposten,
  type Wertblatt,
} from "./vermoegen/vermoegensseiten";
export type { Depotaenderung, NeuerVermoegenswert, NeueSchuld, Schuldaenderung, Vermoegenswertaenderung, Vorsorgewahl } from "./vermoegen/vermoegensangaben";
export type { Vorsorgeangaben, Vorsorgedetails, Vorsorgerate, Vorsorgeueberblick } from "./vorsorge/vorsorgeseiten";
export type { Vorsorgeaenderung } from "./vorsorge/vorsorgePflege";
export {
  vermoegenswertAnlegen,
  vermoegenswertAendern,
  vermoegenswertFuehren,
  vermoegenswertLoeschen,
  wertEintragen,
  wertEntfernen,
  schuldAnlegen,
  schuldAendern,
  schuldFuehren,
  schuldLoeschen,
  restschuldEintragen,
  restschuldEntfernen,
  depotAendern,
  type BeobachtungEingabe,
  type DepotEingabe,
  type DepotPflegeDeps,
  type SchuldEingabe,
  type VermoegenPflegeDeps,
  type VermoegenswertEingabe,
} from "./vermoegen/vermoegenPflege";
export {
  ruecklagenLaden,
  // Was die Oberfläche zu EINER Rücklage nachfragt — Verlauf, Buchungen eines Monats,
  // Abschlussvorschau, Buchungswahl beim Ausbuchen, Suche nach dem Kauf. Seit 2026-12-06
  // geladen und gerechnet am Ort der Daten statt aus einer mitgeschickten Sicht (wie bei
  // den Budgets, siehe dort).
  ruecklageVerlaufLaden,
  ruecklagezeilenLaden,
  abschlussvorschauLaden,
  buchungswahlLaden,
  kaufsucheLaden,
  type Ruecklagenverlauf,
  type Kaufbuchung,
  wertverlustVorschau,
  type Wertverlustvorschau,
  type Abschlussvorschau,
  type Ruecklagenzeile,
  type Ausbuchungszeile,
  type Buchungswahl,
  type Buchungsvorschlag,
  type Ruecklagensicht,
  type RuecklagenDeps,
  type Kategoriebelegung,
} from "./ruecklagen/ruecklagensichten";
export {
  ruecklageAnlegen,
  ruecklageAktualisieren,
  ruecklageAusbuchen,
  ruecklageLoeschen,
  ruecklageRateLoeschen,
  type RuecklagenEingabe,
} from "./ruecklagen/ruecklagenPflege";
export {
  ruecklageZuordnen,
  type Ruecklagenwahl,
  type RuecklagenzuordnenDeps,
  type RuecklagenzuordnenEingabe,
} from "./ruecklagen/ruecklageZuordnen";
export {
  ruecklageAbschliessen,
  type AbschliessenEingabe,
  type Abschlussergebnis,
} from "./ruecklagen/ruecklageAbschliessen";
export type { WartendeZuordnung } from "./ruecklagen/wartendeZuordnungen";
export {
  RUECKLAGENSEITE_HOECHSTENS,
  type Ruecklageblatt,
  type Ruecklagenart,
  type Ruecklagendetails,
  type Ruecklagenereignis,
  type Ruecklagenformular,
  type Ruecklagenposten,
  type Ruecklagenseite,
  type Wartende,
} from "./ruecklagen/ruecklagenseiten";
export type { NeueRuecklage, Ruecklagenaenderung } from "./ruecklagen/ruecklageAendern";
export type { Ausbuchung, Ersatzaenderung, Ersatzsache, NeuerErsatz } from "./ruecklagen/ruecklageUmstellen";
export type { Zuordenbar } from "./ruecklagen/ruecklagensuche";
export { ruecklagenplan, zielaenderungsplan, zielfelder, type Ruecklagenform } from "./ruecklagen/ruecklagenform";
export {
  kontoloeschungPruefen,
  kontoVollstaendigLoeschen,
  istLoeschbar,
  type Kontoloeschung,
  type KontoentfernenPort,
  type KontoentfernenDeps,
} from "./konten/kontoentfernen";
export {
  stammdatenLaden,
  type Stammdaten,
  type StammdatenDeps,
  type Kontostand,
} from "./stammdatensichten";
export { personAnlegen, type PersonEingabe } from "./stammdaten/stammdatenAnlegen";
export { typAusName } from "./konten/typAusName";
export { kontoAnlegen, type KontoEingabe } from "./konten/kontoAnlegen";
export type { Kontoaenderung, Kontoangaben } from "./konten/kontoAendern";
export { bereichskonten, type Bereichskonto, type Kontenbereich } from "./konten/kontenbereich";
export { kategorieAnlegen, type KategorieEingabe } from "./kategorien/kategorieAnlegen";
export type { Kategorieaenderung } from "./kategorien/kategorieAendern";
export type { Sicherungsstand } from "./sicherung";
export { standardkategorienAnlegen } from "./kategorien/standardkategorien";
export type {
  Abrufadapter,
  Bankkonto,
  Bankprofil,
  Bankzugang,
  TanFrager,
  TanHerausforderung,
  TanVerfahren,
  Vorfallprofil,
  Zugangsart,
} from "./fints/abrufPort";
export type { Formatwahl, Kontozuordnung } from "./fints/bankzugangPort";
export type { Bankzugangspruefung } from "./fints/bankzugangPruefen";
export type { AbrufBefund, Abrufergebnis, DepotBefund } from "./abrufAusfuehren";
export type { Abrufstand, Zugangsstand } from "./fints/abrufstand";
export type { Bankkontenwahl, Bankkontouebernahme, GemeldetesKonto } from "./fints/bankkontenUebernehmen";
export type { Bankverbindung, Bankzugangsaenderung, Bankzugangszeile, Tanwahl } from "./fints/bankzugangsseite";
export type { Anspruchsart, Belegungshinweis, Belegungssicht } from "./kontobelegung";
export { freiJeKontoLaden, type FreiJeKontoDeps } from "./freiJeKonto";
// Die Seiten der neuen Oberfläche: Übersicht, Konto, „Zu erledigen", eine Buchung.
export type { Standbudget, Standkonto, Uebersichtsstand } from "./uebersichtsstand";
export { KOMMT_SEITE_HOECHSTENS, type Geldzeile, type Kommtmonat, type KommtNochSeite, type Kommtzeile } from "./kommtNoch";
export type { Monatsplanung, Planungszeile } from "../core";
export {
  MONATSSEITE_HOECHSTENS,
  type Depotwertangabe,
  type Kontofunde,
  type Kontomonat,
  type Kontoseite,
  type Kontostandsicht,
  type Kontowahl,
  type Monatsfilter,
} from "./kontoseiten";
export {
  AUFGABENSEITE_HOECHSTENS,
  type Aufgabensicht,
  type Aufgabenzeile,
  type DoppelteAufgabe,
  type DoppelteZeile,
} from "./aufgabensicht";
export {
  VERTRAGSSEITE_HOECHSTENS,
  type Standposten,
  type Vertragsannahme,
  type Vertragsblatt,
  type Vertragsidee,
  type Vertragsjahr,
  type Vertragskonto,
  type Vertragskurz,
  type Vertragsposten,
  type Vertragsstand,
  type Vertragswahl,
  type Zahlungsart,
} from "./vertraege/vertragsseiten";
export type { Kuendigungsangaben, NeuerVertrag, Vertragsaenderung } from "./vertraege/vertragPflege";
export { mitRegelaenderung, type Regelaenderung, type Vertragsregel } from "./vertraege/vertragsregel";
export type { Blattbudget, Buchungsblatt } from "./buchungsblatt";
export type { Benannt, Buchungsbearbeitung, Buchungsstand, Buchungsverlauf } from "./buchungsbearbeitung";
export type { Buchungsaenderung, Gegenseite } from "./buchung/buchungPflege";
export {
  BUDGETSEITE_HOECHSTENS,
  type Budgetannahme,
  type Budgetblatt,
  type Budgetdetails,
  type Budgethindernis,
  type Budgetidee,
  type Budgetkategorie,
  type Budgetkonto,
  type Budgetsstand,
  type Budgetverlaufsmonat,
  type Budgetwahl,
  type Monatsbudget,
  type Sammelbudget,
} from "./budgets/budgetseiten";
export type { Budgetaenderung, NeuesBudget } from "./budgets/budgetPflege";
export type { Kurzzeile } from "./buchung/kurzzeile";
export type {
  Abzugsart,
  Abzugsgruppe,
  Abzugsposten,
  ErwarteterEingang,
  FreiesGeld,
  FreiesGeldSumme,
  FreiJeKonto,
  PostenOhneKonto,
} from "../core";
export type { BudgetAufKonto, Budgetbelegung } from "./budgets/budgetbelegung";
export type { GeldAufKonto, GeldJeKonto, RuecklageOhneKonto } from "./ruecklagen/geldJeKonto";
export type { Anspruch, Belegungsposten, Kaufangabe, Kontobelegung, Ruecklagengruppe, Wertverlust, Wertverlustpunkt } from "../core";
// Was das Bankprofil hergibt, wird GERECHNET — also nicht in der Oberfläche: welcher
// Speicherzeitraum gilt, wenn zwei Formate verschiedene nennen, und ob ein Konto einen
// Vorfall überhaupt darf, sind Entscheidungen mit genau einer richtigen Antwort.
export {
  alleKontenAmStueck,
  kannVorfall,
  kontoKannVorfall,
  speicherzeitraumJeFormat,
  speicherzeitraumTage,
  vorfall,
} from "./fints/bankprofil";
export {
  STANDARD_EINSTELLUNGEN,
  einstellungenLaden,
  regionWaehlen,
  type Haushaltseinstellungen,
} from "./einstellungen";
export {
  EXPERIMENTE,
  EXPERIMENTE_AUS,
  experimenteLaden,
  experimentSchalten,
  type ExperimentId,
  type Experimente,
} from "./experimente";

export {
  adresseTesten,
  SERVERSCHLUESSEL,
  type Adressbefund,
  type Serveranschluss,
} from "./serveranschluss";

export { exportDateiname, type ExportZiel, type Exportart } from "./export";
export {
  konfigurationExportieren,
  inExportform,
  EXPORT_FASSUNG,
  type ExportKategorie,
  type Konfigurationsexport,
} from "./konfiguration";
export {
  konfigurationLesen,
  importplan,
  konfigurationUebernehmen,
  type Befund,
  type Kategoriebefund,
  type Importplan,
} from "./konfigurationsimport";
export {
  bestandExportieren,
  BESTANDSEXPORT_FASSUNG,
  type Bestandsexport,
  type Bestandsquellen,
  type ExportBuchung,
  type ExportBeleg,
  type ExportKonto,
  type ExportPerson,
  type ExportVertrag,
} from "./bestandsexport";
export {
  einrichtungLaden,
  uebersichtLaden,
  waehlbareMonate,
  VORSCHAU_TAGE,
  type EinrichtungDeps,
  type Uebersichtsdaten,
  type UebersichtDeps,
} from "./uebersicht";
export {
  aktualisierungEinspielen,
  aktualisierungJetztPruefen,
  aktualisierungPruefen,
  pruefungErlaubt,
  pruefungSchalten,
  SCHLUESSEL_AKTUALISIERUNG,
  type Aktualisierung,
  type AktualisierungPort,
  type Pruefergebnis,
} from "./aktualisierung";
export { buchungLaden } from "./buchung/buchungLaden";
export {
  buchungsname,
  BUCHUNGSLISTE_HOECHSTENS,
  type Buchungsausschnitt,
  type Buchungszeile,
  type Zeilenkontext,
} from "./buchung/buchungszeile";
// Die Einordnung einer Buchung, anzeigefertig — die Art kommt aus `core/einordnung.ts`.
export type { Buchungseinordnung } from "./einordnungssicht";
// Was der Buchungsdialog über EINE Zeile zeigt, und die Gegenseiten einer Umbuchung.
export type { Buchungsdetail, Buchungsdetailfrage, Dublettenbefund } from "./buchungsdetail";
export type { Gegenbeinkandidaten, Paarungskandidat } from "./buchung/gegenbeinkandidaten";
