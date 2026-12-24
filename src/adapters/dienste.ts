// Verdrahtung — der Kompositionspunkt zwischen Use-Cases und SQLite.
//
// Die Use-Cases in `application/` nehmen Ports entgegen; die Umsetzungen liegen in
// `adapters/persistence/`. Irgendwo müssen die beiden zusammenkommen, und irgendwo heißt
// hier: in EINER Datei, nicht in achtundvierzig Screens. Genau das war der Zustand
// vorher — 100 Import-Stellen von Repositories über die UI verteilt, und mit jeder
// davon die Freiheit, die Regeln der Anwendungsschicht zu umgehen.
//
// Diese Datei liegt in `adapters/`, nicht in `application/`: sie darf beide Seiten
// kennen, weil sie selbst ein Adapter ist. Die Abhängigkeitsrichtung bleibt intakt —
// `application/` weiß nichts von SQLite.
//
// Sie wächst mit der Migration. Was hier noch fehlt, holt sich der jeweilige Screen
// vorerst noch selbst (siehe ALTLAST in `src/architektur.test.ts`).

import {
  budgetbereichLaden,
  budgetLoeschen as budgetLoeschenUseCase,
  budgetmonatLaden,
  budgetuebersichtLaden,
  budgetverlaufLaden,
  budgetzeilenLaden,
  type Budgetbereich,
  type Budgetmonat,
  type Budgetuebersicht,
} from "../application/budgets/budgetsichten";
import { buchungLaden as buchungLadenUseCase } from "../application/buchung/buchungLaden";
import { einrichtungLaden, uebersichtLaden, type Uebersichtsdaten } from "../application/uebersicht";
import type { Einrichtungsstand } from "../application";
import { appBootstrap } from "../application/bootstrap";
import {
  budgetAnlegen as budgetAnlegenUseCase,
  budgetBetragLoeschen as budgetBetragLoeschenUseCase,
  type BudgetEingabe,
} from "../application/budgets/budgetAnlegen";
import {
  budgetAendern as budgetAendernUseCase,
  budgetErstellen as budgetErstellenUseCase,
  type Budgetaenderung,
  type NeuesBudget,
} from "../application/budgets/budgetPflege";
import {
  budgetannahmeLaden,
  budgetblattLaden,
  budgetdetailsLaden,
  budgetsstandLaden,
  budgetwahlLaden,
  type Budgetannahme,
  type Budgetblatt,
  type Budgetdetails,
  type Budgetsstand,
  type Budgetwahl,
} from "../application/budgets/budgetseiten";
import { budgetvorschlagIgnorieren } from "../application/budgets/budgetvorschlaege";
import {
  abrufAusfuehren,
  type Abrufergebnis,
} from "../application/abrufAusfuehren";
import type { TanFrager } from "../application/fints/abrufPort";
import { fintsAbruf } from "./fints";
import { hanseaticAbruf } from "./hanseatic";
import { konfigurationLaden, grundausstattungHerstellen, herkunftSchalten, merkmalsansicht, type Merkmalsansicht, wirkungMessen, wortAusschliessen, wortZulassen } from "../application/klassifikator/merkmalskonfiguration";
import { klassifikatorTrainieren, modellzustand, trainingslaeufe } from "../application/klassifikator/klassifikatorTraining";
import {
  laufzeilen,
  materialsichtLaden,
  modellzustandsicht,
  pruefbefund,
  trainingssicht,
  verwechslungszeilen as verwechslungszeilenAus,
  wortbestandLaden,
  type Laufzeile,
  type Materialsicht,
  type Modellzustandsicht,
  type Pruefbefund,
  type Trainingssicht,
  type Verwechslungszeilen,
  type Wortausschnitt,
  type Wortfilter,
  type Wortsortierung,
} from "../application/klassifikator/trainingssichten";
import { sqliteTrainingslaufRepository } from "./persistence/sqliteTrainingslaufRepository";
import { abgleichUebernehmen, abgleichVorschau, abgleichsvorschau, type Abgleichsvorschau } from "../application/klassifikator/kategorieAbgleich";
import type { Merkmalskonfiguration, Merkmalsherkunft } from "../core";
import { buchungenPflegen, GEZIELT_HOECHSTENS, vertraegePflegen } from "../application/vertraege/vertragszuordnung";
import type {
  BelegeNachBuchung,
  BuchungenNachId,
  BuchungenSammelspeichern,
  DublettenfreigabeRepository,
  LedgerPort,
  RuecklagenzuordnungRepository,
  UmsatzRepository,
  VertragszuordnungRepository,
  ZuordnungenNachBuchung,
} from "../application/ports";
import { Aenderungsmitschrift, gemeldetVermerken } from "./aenderungen";
import { umbuchungenErkennen } from "../application/buchung/umbuchungenErkennen";
import { kategorisierungsquellen } from "../application/klassifikator/kategorisierungsquellen";
import { importUebernehmen as importUebernehmenUseCase } from "../application/importUebernehmen";
import { umsaetzeVerbuchen } from "../application/buchung/umsatzVerbuchen";
import type { Kategorie } from "../core";
import {
  letzterBelegtagLaden,
  umsaetzeKategorisieren as umsaetzeKategorisierenUseCase,
  umsaetzeVerwerfen as umsaetzeVerwerfenUseCase,
  type UebernahmeEingabe,
  type UebernahmeErgebnis,
  type Umsatz,
} from "../application/import";
import {
  inboxLaden,
  inboxRestVerwerfen as inboxRestVerwerfenUseCase,
  inboxzeilen,
  weggelegteLaden,
  type Inboxfilter,
  type Inboxseite,
  type Weggelegtseite,
} from "../application/inboxsicht";
import {
  entwuerfeAuswaehlen,
  entwuerfeLaden,
  entwuerfeWeglegen as entwuerfeWeglegenUseCase,
  entwuerfeZuordnen as entwuerfeZuordnenUseCase,
  entwurfZurueckholen as entwurfZurueckholenUseCase,
  type Entwurfsauswahl,
  type Entwurfsseite,
} from "../application/entwuerfe";
import { kontoabgleichLaden, type Kontoabgleich } from "../application/buchung/abgleichsicht";
import { kontoAendern as kontoAendernUseCase, kontoangabenLaden, type Kontoaenderung, type Kontoangaben } from "../application/konten/kontoAendern";
import {
  bankkontenUebernehmen as bankkontenUebernehmenUseCase,
  bankkontenwahlLaden,
  umsatzformatSetzen as umsatzformatSetzenUseCase,
  type Bankkontenwahl,
  type Bankkontouebernahme,
  type GemeldetesKonto,
} from "../application/fints/bankkontenUebernehmen";
import type { Formatwahl } from "../application/fints/bankzugangPort";
import {
  sqliteDublettenfreigabeRepository,
  sqliteImportLaufRepository,
} from "./persistence/sqliteImportRepositories";
import { sqliteKontostandsankerRepository } from "./persistence/sqliteKontostandRepository";
import { sqliteVormerkungRepository } from "./persistence/sqliteVormerkungRepository";
import { sqliteDepotRepository } from "./persistence/sqliteDepotRepository";
import { sqliteKlassifikatorRepository } from "./persistence/sqliteKlassifikatorRepository";
import { sqliteMerkmalskonfigurationRepository } from "./persistence/sqliteMerkmalskonfigurationRepository";
import { einstellungenLaden, regionWaehlen, type Haushaltseinstellungen } from "../application/einstellungen";
import {
  aktualisierungEinspielen,
  aktualisierungJetztPruefen,
  aktualisierungPruefen,
  betaErlaubt,
  betaSchalten,
  pruefungErlaubt,
  pruefungSchalten,
  type Aktualisierung,
  type Pruefergebnis,
} from "../application/aktualisierung";
import { tauriAktualisierung } from "./aktualisierung";
import {
  experimenteLaden,
  experimentSchalten,
  type ExperimentId,
  type Experimente,
} from "../application/experimente";
import {
  importplan,
  konfigurationLesen,
  konfigurationUebernehmen,
  type Importplan,
} from "../application/konfigurationsimport";
import { stammdatenLaden, type Stammdaten } from "../application/stammdatensichten";
import {
  abschlussvorschauLaden,
  buchungswahlLaden,
  kaufsucheLaden,
  ruecklageVerlaufLaden,
  ruecklagenLaden,
  ruecklagezeilenLaden,
  type Ruecklagensicht,
} from "../application/ruecklagen/ruecklagensichten";
import { kontobelegungLaden, type Belegungssicht } from "../application/kontobelegung";
import {
  ruecklageblattLaden,
  ruecklagendetailsLaden,
  ruecklagengeschichteLaden,
  ruecklagenformularLaden,
  ruecklagenseiteLaden,
  type Ruecklageblatt,
  type Ruecklagendetails,
  type Ruecklagenereignis,
  type Ruecklagenformular,
  type Ruecklagenseite,
} from "../application/ruecklagen/ruecklagenseiten";
import {
  ruecklageAendern as ruecklageAendernUseCase,
  ruecklageErstellen as ruecklageErstellenUseCase,
  type NeueRuecklage,
  type Ruecklagenaenderung,
} from "../application/ruecklagen/ruecklageAendern";
import {
  altruecklageAusbuchen as altruecklageAusbuchenUseCase,
  ersatzAendern as ersatzAendernUseCase,
  ersatzErstellen as ersatzErstellenUseCase,
  ruecklageAlsSparziel as ruecklageAlsSparzielUseCase,
  ruecklageFormAendern as ruecklageFormAendernUseCase,
  ruecklageKategorieAendern as ruecklageKategorieAendernUseCase,
  type Ausbuchung,
  type Ersatzaenderung,
  type NeuerErsatz,
} from "../application/ruecklagen/ruecklageUmstellen";
import type { Ruecklagenform } from "../application/ruecklagen/ruecklagenform";
import { zuordenbareLaden, type Zuordenbar } from "../application/ruecklagen/ruecklagensuche";
import { geldJeKontoLaden, type GeldJeKonto } from "../application/ruecklagen/geldJeKonto";
import {
  uebertragvorschlaegeLaden,
  uebertragvorschlagIgnorieren,
} from "../application/budgets/uebertragvorschlaege";
import type { Uebertragvorschlag } from "../core";
import { depotsLaden, type Depotdaten } from "../application/depot/depotsichten";
import { vermoegenLaden, type Vermoegenssicht } from "../application/vermoegen/vermoegensichten";
import {
  restschuldEintragen as restschuldEintragenUseCase,
  restschuldEntfernen as restschuldEntfernenUseCase,
  schuldAendern as schuldAendernUseCase,
  schuldAnlegen as schuldAnlegenUseCase,
  schuldFuehren as schuldFuehrenUseCase,
  schuldLoeschen as schuldLoeschenUseCase,
  depotAendern as depotAendernUseCase,
  vermoegenswertAendern as vermoegenswertAendernUseCase,
  vermoegenswertAnlegen as vermoegenswertAnlegenUseCase,
  vermoegenswertFuehren as vermoegenswertFuehrenUseCase,
  vermoegenswertLoeschen as vermoegenswertLoeschenUseCase,
  wertEintragen as wertEintragenUseCase,
  wertEntfernen as wertEntfernenUseCase,
  type BeobachtungEingabe,
  type SchuldEingabe,
  type DepotEingabe,
  type VermoegenswertEingabe,
} from "../application/vermoegen/vermoegenPflege";
import {
  depotAngabenAendern as depotAngabenAendernUseCase,
  schuldAngabenAendern as schuldAngabenAendernUseCase,
  schuldErstellen as schuldErstellenUseCase,
  vermoegenswertAngabenAendern as vermoegenswertAngabenAendernUseCase,
  vermoegenswertErstellen as vermoegenswertErstellenUseCase,
  vorsorgeZaehlt as vorsorgeZaehltUseCase,
  type Depotaenderung,
  type NeuerVermoegenswert,
  type NeueSchuld,
  type Schuldaenderung,
  type Vermoegenswertaenderung,
  type Vorsorgewahl,
} from "../application/vermoegen/vermoegensangaben";
import {
  depotblattLaden,
  depotverlaufLaden,
  type Depotstufe,
  vermoegensblattLaden,
  vermoegensdetailsLaden,
  vermoegensstandLaden,
  vermoegensverlaufLaden,
  vermoegenswahlLaden,
  vorsorgewahlLaden,
  type Depotblatt,
  type Eintragsart,
  type Vermoegensblatt,
  type Vermoegensdetails,
  type Vermoegensspanne,
  type Vermoegensstand,
  type Vermoegensstufe,
  type Vermoegenswahl,
  type Vorsorgewahlposten,
} from "../application/vermoegen/vermoegensseiten";
import { sqliteVermoegenRepository } from "./persistence/sqliteVermoegenRepository";
import { sqliteVorsorgeRepository } from "./persistence/sqliteVorsorgeRepository";
import {
  vorsorgeLaden,
  vorsorgezielFestlegen as vorsorgezielFestlegenUseCase,
  vorsorgezielFuerNeueDepots,
  vorsorgezielLoeschen as vorsorgezielLoeschenUseCase,
  type Vorsorgesicht,
  type VorsorgezielEingabe,
} from "../application/vorsorge/vorsorge";
import { vorsorgedetailsLaden, vorsorgeueberblickLaden, type Vorsorgedetails, type Vorsorgeueberblick } from "../application/vorsorge/vorsorgeseiten";
import {
  vorsorgeAendern as vorsorgeAendernUseCase,
  vorsorgeAnnahmeLoeschen as vorsorgeAnnahmeLoeschenUseCase,
  type Vorsorgeaenderung,
} from "../application/vorsorge/vorsorgePflege";
import {
  analyseaufschluesselungLaden,
  analyseausblickLaden,
  analysebefundeLaden,
  analyseberichtLaden,
  analysebuchungenLaden,
  analysekategorienLaden,
  analysekopfLaden,
  analysekostenLaden,
  analyseplanrechnungLaden,
  analyseungeplantLaden,
  analyseverlaufLaden,
  depotentwicklungLaden,
  type Analysekopf,
  type Aufschluesselungssicht,
  type Ausblickssicht,
  type Befundsicht,
  type Berichtssicht,
  type Depotentwicklungen,
  type Kategoriensicht,
  type Kostensicht,
  type Verlaufssicht,
  type Zeitraum,
} from "../application/analysesichten";
import type { Buchungsausschnitt } from "../application/buchung/buchungszeile";
import type { Berichtsart, Planrechnung, Vertragserkennung } from "../core";
import {
  erkennungsprobeLaden,
  merkmalsvorschlagLaden,
  vertraegeLaden,
  vertragszahlungenLaden,
  zuordnungsvorschlaegeLaden,
  type Erkennungsprobe,
  type Merkmalsvorschlag,
  type Vertragssicht,
  type Vertragszahlungen,
  type Zuordnungsvorschlaege,
} from "../application/vertraege/vertragssichten";
import {
  buchungsbestandLaden,
  dublettenvergleichLaden,
  kontenLaden,
  kontodetailLaden,
  kontoauszugLaden,
  kontoauszugzeilenLaden,
  type Buchungsbestand,
  type Dublettenvergleich,
  type Kontensicht,
  type Kontodetail,
  type Kontoauszugsseite,
  type Kontoauszugszeilen,
  type Registerfilter,
  type Seitenwahl,
} from "../application/kontensichten";
import { kommtNochLaden, type KommtNochSeite } from "../application/kommtNoch";
import { monatsplanLaden } from "../application/monatsplan";
import {
  ausgabenblattLaden,
  ohneBudgetLaden,
  ohneBudgetBlattLaden,
  type OhneBudget,
  type OhneBudgetBlatt,
  ausgabenmonatLaden,
  verlaufLaden,
  type Ausgabenblatt,
  type Ausgabenmonat,
  type Ausgabenverlauf,
  type Verlaufsspanne,
} from "../application/analyseseiten";
import type { Monatsplanung } from "../application";
import { uebersichtsstandLaden, type Uebersichtsstand } from "../application/uebersichtsstand";
import {
  kontomonatLaden,
  kontosucheLaden,
  type Kontofunde,
  kontostandLaden,
  type Kontomonat,
  type Kontostandsicht,
  type Monatsfilter,
} from "../application/kontoseiten";
import { geldausblickLaden, kontowochenLaden, type Geldausblick, type Kontoausblick } from "../application/geldwochensicht";
import { aufgabenLaden, type Aufgabensicht } from "../application/aufgabensicht";
import { buchungsblattLaden, type Buchungsblatt } from "../application/buchungsblatt";
import {
  buchungsbearbeitungLaden,
  buchungsverlaufLaden,
  eintragskontenLaden,
  type Benannt,
  type Buchungsbearbeitung,
  type Buchungsverlauf,
} from "../application/buchungsbearbeitung";
import {
  buchungAendern as buchungAendernUseCase,
  buchungAufteilen as buchungAufteilenUseCase,
  buchungEntfernen as buchungEntfernenUseCase,
  buchungUmbuchen as buchungUmbuchenUseCase,
  buchungsaenderungenZuruecknehmen as buchungsaenderungenZuruecknehmenUseCase,
  buchungsaufteilungAufheben as buchungsaufteilungAufhebenUseCase,
  umbuchungLoesen as umbuchungLoesenUseCase,
  type Buchungsaenderung,
  type Gegenseite,
} from "../application/buchung/buchungPflege";
import { buchungsdetailLaden, type Buchungsdetail, type Buchungsdetailfrage } from "../application/buchungsdetail";
import {
  gegenbeinkandidatenLaden,
  paarungskandidatenLaden,
  type Gegenbeinkandidaten,
  type Paarungskandidat,
} from "../application/buchung/gegenbeinkandidaten";
import {
  dublettenFreigabeAufheben as dublettenFreigabeAufhebenUseCase,
  dublettenFreigeben as dublettenFreigebenUseCase,
} from "../application/dubletten/dublettenFreigabe";
import {
  anfangsbestandAbgleichen as anfangsbestandAbgleichenUseCase,
  kontostandFesthalten as kontostandFesthaltenUseCase,
} from "../application/buchung/kontostandAnker";
import {
  buchungBearbeiten as buchungBearbeitenUseCase,
  buchungErfassen as buchungErfassenUseCase,
  buchungLoeschen as buchungLoeschenUseCase,
  type BuchungEingabe,
} from "../application/buchung/buchungErfassen";
import { umbuchungLoeschen as umbuchungLoeschenUseCase } from "../application/buchung/umbuchungErfassen";
import { bankzeileVerwerfen as bankzeileVerwerfenUseCase } from "../application/import/bankzeileVerwerfen";
import { abgleichLaden as abgleichLadenUseCase } from "../application/buchung/abgleichsicht";
import {
  herkunftslaeufeLaden,
  herkunftszeilenLaden,
  kontolaeufeLaden,
  kontolaufLaden,
  type Kontolaeufe,
  type Laufinhalt,
  type Herkunftsfilter,
  type Herkunftsseite,
  type Laufseite,
} from "../application/herkunftsicht";
import { buchungenAbhaken as buchungenAbhakenUseCase, pruefmarkerSetzen as pruefmarkerSetzenUseCase } from "../application/buchung/pruefmarker";
import { buchungSplitten as buchungSplittenUseCase, splitAufheben as splitAufhebenUseCase } from "../application/buchung/buchungSplitten";
import { paarungLoesen as paarungLoesenUseCase } from "../application/buchung/umbuchungAusBuchung";
import {
  buchungZuruecksetzen as buchungZuruecksetzenUseCase,
  historieLaden as historieLadenUseCase,
} from "../application/buchung/buchungshistorie";
import { sqliteJournalRepository } from "./persistence/sqliteJournalRepository";
import {
  buchungenPaaren as buchungenPaarenUseCase,
  gegenbeinErzeugen as gegenbeinErzeugenUseCase,
  umbuchungsBeinBearbeiten as umbuchungsBeinBearbeitenUseCase,
} from "../application/buchung/umbuchungAusBuchung";
import {
  zuordnungVonHand as zuordnungVonHandUseCase,
  zuordnungenVonHand as zuordnungenVonHandUseCase,
  zuordnungZuruecksetzen as zuordnungZuruecksetzenUseCase,
  type Sammelziel,
} from "../application/vertraege/vertragszuordnung";
import { umbuchungErfassen as umbuchungErfassenUseCase } from "../application/buchung/umbuchungErfassen";
import {
  buchungenLoeschen as buchungenLoeschenUseCase,
  buchungenSammelbearbeiten as buchungenSammelbearbeitenUseCase,
  kategorieSetzen as kategorieSetzenUseCase,
  type SammelAenderung,
} from "../application/buchung/buchungenSammelbearbeiten";
import type { IstBuchung } from "../core";
import {
  vertragAktualisieren as vertragAktualisierenUseCase,
  vertragAnlegen as vertragAnlegenUseCase,
  vertragLoeschen as vertragLoeschenUseCase,
  type VertragEingabe,
} from "../application/vertraege/vertragAnlegen";
import {
  vertragAendern as vertragAendernUseCase,
  vertragErstellen as vertragErstellenUseCase,
  type NeuerVertrag,
  type Vertragsaenderung,
} from "../application/vertraege/vertragPflege";
import {
  vertragsregelAendern as vertragsregelAendernUseCase,
  vertragsregelLaden,
  type Regelaenderung,
  type Vertragsregel,
} from "../application/vertraege/vertragsregel";
import {
  vertragsannahmeLaden,
  vertragsblattLaden,
  vertragsjahrLaden,
  vertragsmonatLaden,
  vertragsstandLaden,
  vertragsuebersichtLaden,
  vertragswahlLaden,
  type Vertragsannahme,
  type Vertragsblatt,
  type Vertragsjahr,
  type Vertragskurz,
  type Vertragsposten,
  type Vertragsstand,
  type Vertragswahl,
} from "../application/vertraege/vertragsseiten";
import { vertragskategorieUebertragen as vertragskategorieUebertragenUseCase } from "../application/vertraege/vertragskategorie";
import { vorschlagIgnorieren as vertragsvorschlagIgnorierenUseCase } from "../application/vertraege/vertragsvorschlaege";
import { sqliteVertragRepository } from "./persistence/sqliteVertragRepository";
import {
  sqliteVertragserkennungRepository,
  vertragspflegeDeps,
} from "./persistence/sqliteVertragZuordnungRepositories";
import {
  ruecklageAktualisieren as ruecklageAktualisierenUseCase,
  ruecklageAnlegen as ruecklageAnlegenUseCase,
  ruecklageAusbuchen as ruecklageAusbuchenUseCase,
  ruecklageLoeschen as ruecklageLoeschenUseCase,
  ruecklageRateLoeschen as ruecklageRateLoeschenUseCase,
  type AusbuchenEingabe,
  type RuecklagenEingabe,
} from "../application/ruecklagen/ruecklagenPflege";
import {
  ruecklageZuordnen as ruecklageZuordnenUseCase,
  type RuecklagenzuordnenEingabe,
} from "../application/ruecklagen/ruecklageZuordnen";
import {
  ruecklageAbschliessen as ruecklageAbschliessenUseCase,
  type AbschliessenEingabe,
} from "../application/ruecklagen/ruecklageAbschliessen";
import {
  personAnlegen as personAnlegenUseCase,
  type PersonEingabe,
} from "../application/stammdaten/stammdatenAnlegen";
import {
  kontoAnlegen as kontoAnlegenUseCase,
  type KontoEingabe,
} from "../application/konten/kontoAnlegen";
import {
  bereichskontenLaden as bereichskontenLadenUseCase,
  bereichskontenSetzen as bereichskontenSetzenUseCase,
  type Bereichskonto,
  type Kontenbereich,
} from "../application/konten/kontenbereich";
import {
  kategorieAnlegen as kategorieAnlegenUseCase,
  type KategorieEingabe,
} from "../application/kategorien/kategorieAnlegen";
import {
  kontoloeschungPruefen as kontoloeschungPruefenUseCase,
  kontoVollstaendigLoeschen as kontoVollstaendigLoeschenUseCase,
  type Kontoloeschung,
} from "../application/konten/kontoentfernen";
import { sqliteKontoentfernen } from "./persistence/sqliteKontoentfernen";
import { standardkategorienAnlegen as standardkategorienUseCase } from "../application/kategorien/standardkategorien";
import type { Abrufadapter, Bankzugang, Zugangsart } from "../application/fints/abrufPort";
import type { Kontozuordnung } from "../application/fints/bankzugangPort";
import { abrufstandLaden, type Abrufstand } from "../application/fints/abrufstand";
import { bankzugangPruefen as bankzugangPruefenUseCase, type Bankzugangspruefung } from "../application/fints/bankzugangPruefen";
import {
  sqliteBankzugangRepository,
  sqliteKontozuordnungRepository,
} from "./persistence/sqliteBankzugangRepositories";
import {
  bankzugangAendern as bankzugangAendernUseCase,
  bankzugangsseiteLaden,
  type Bankzugangsaenderung,
  type Bankzugangszeile,
} from "../application/fints/bankzugangsseite";
import { kategorieAendern as kategorieAendernUseCase, type Kategorieaenderung } from "../application/kategorien/kategorieAendern";
import { sicherungsstandLaden, type Sicherungsstand } from "../application/sicherung";
import { aktuelleNaht } from "./persistence/naht";
import { sqliteAbrufFreigabenLeser } from "./persistence/sqliteAbrufFreigaben";
import { sqlitePersonRepository } from "./persistence/sqliteStammdatenRepositories";
import { sqliteBudgetRepository } from "./persistence/sqliteBudgetRepository";
import { sqliteLedgerRepository } from "./persistence/sqliteLedgerRepository";
import { sqliteKategorieRepository } from "./persistence/sqliteStammdatenRepositories";
import { tauriExportZiel } from "./persistence/export";
import { bestandAusgeben, konfigurationAusgeben } from "./persistence/exportdatei";
import { DATEINAME } from "./persistence/datenbankdatei";
import { sqliteVertragszuordnungRepository } from "./persistence/sqliteVertragZuordnungRepositories";
import { sqliteZahlungsregelRepository } from "./persistence/sqliteZahlungsregelRepository";
import { sqliteRuecklagenRepository } from "./persistence/sqliteRuecklagenRepository";
import { sqliteRuecklagenzuordnungRepository } from "./persistence/sqliteRuecklagenzuordnungRepository";
import { sqliteUmsatzRepository } from "./persistence/sqliteImportRepositories";
import { sqliteZahlungskontoRepository } from "./persistence/sqliteStammdatenRepositories";
import { sqliteEinstellungenRepository } from "./persistence/sqliteEinstellungenRepository";

const BUDGET_DEPS = {
  ledger: sqliteLedgerRepository,
  kategorieRepo: sqliteKategorieRepository,
  budgetRepo: sqliteBudgetRepository,
  zuordnungRepo: sqliteVertragszuordnungRepository,
  ruecklagenRepo: sqliteRuecklagenRepository,
  ruecklagenzuordnungRepo: sqliteRuecklagenzuordnungRepository,
};

/** Budgetstände zum Stichtag `am` — fertig gerechnet, Verträge herausgerechnet. */
export function budgetuebersicht(am: string): Promise<Budgetuebersicht> {
  return budgetuebersichtLaden(BUDGET_DEPS, am);
}

/** Alles, was der Übersichts-Screen zeigt — drei Monatskarten plus Budgetliste. */
export function uebersicht(heute: string): Promise<Uebersichtsdaten> {
  return uebersichtLaden(
    {
      ...BUDGET_DEPS,
      regelRepo: sqliteZahlungsregelRepository,
      umsatzRepo: sqliteUmsatzRepository,
      kontoRepo: sqliteZahlungskontoRepository,
      ruecklagenRepo: sqliteRuecklagenRepository,
      ruecklagenzuordnungRepo: sqliteRuecklagenzuordnungRepository,
      vormerkungRepo: sqliteVormerkungRepository,
      erkennungRepo: sqliteVertragserkennungRepository,
      vorsorge: VORSORGE_DEPS,
    },
    heute,
  );
}

/**
 * Die Karte „Budgets" der Übersicht für einen anderen Monat als den laufenden. Bis
 * 2026-12-06 rechnete die Oberfläche das selbst aus einer Sicht, die `uebersicht` dafür
 * mitschickte — mit jeder Buchung des Bestands.
 */
export function budgetmonat(am: string): Promise<Budgetmonat> {
  return budgetmonatLaden(BUDGET_DEPS, am);
}

/** Was die Buchungszeilen eines Budgets brauchen: die Sicht und die Namen dazu. */
const BUDGETZEILEN_DEPS = {
  ...BUDGET_DEPS,
  kontoRepo: sqliteZahlungskontoRepository,
  umsatzRepo: sqliteUmsatzRepository,
  vertragRepo: sqliteVertragRepository,
};

/** Der Verlauf EINES Budgets über zwölf Monate bis zum Monat von `am`. */
export function budgetverlauf(budgetId: string, am: string) {
  return budgetverlaufLaden(BUDGET_DEPS, budgetId, am);
}

/** Die Buchungen hinter dem Verbrauch EINES Budgets in einem Monat (`von` bis `bis`). */
export function budgetzeilen(budgetId: string, von: string, bis: string) {
  return budgetzeilenLaden(BUDGETZEILEN_DEPS, budgetId, von, bis);
}

/** Eine Buchung zu ihrer ID — für den Dialog aus den Monatskarten; `null`, wenn sie weg ist. */
export function buchungLaden(id: string) {
  return buchungLadenUseCase(sqliteLedgerRepository, id);
}

/** Was dem Haushalt noch fehlt — derselbe Stand wie in der Karte der Übersicht. */
export function einrichtung(heute: string): Promise<Einrichtungsstand> {
  return einrichtungLaden(
    {
      ledger: sqliteLedgerRepository,
      kontoRepo: sqliteZahlungskontoRepository,
      regelRepo: sqliteZahlungsregelRepository,
      budgetRepo: sqliteBudgetRepository,
      ruecklagenRepo: sqliteRuecklagenRepository,
    },
    heute,
  );
}

/** Alles, was der Bereich „Budgets" zeigt — Stände, Konten, Kategorien, Vorschläge. */
export function budgetbereich(heute: string): Promise<Budgetbereich> {
  return budgetbereichLaden({ ...BUDGETZEILEN_DEPS, einstellungenRepo: sqliteEinstellungenRepository }, heute);
}

export function budgetLoeschen(id: string): Promise<void> {
  return budgetLoeschenUseCase(sqliteBudgetRepository, id);
}

export function budgetBetragLoeschen(budgetId: string, abMonat: string): Promise<void> {
  return budgetBetragLoeschenUseCase(sqliteBudgetRepository, budgetId, abMonat);
}

export function budgetAnlegen(eingabe: BudgetEingabe, id?: string) {
  return budgetAnlegenUseCase(sqliteBudgetRepository, eingabe, id, sqliteRuecklagenRepository);
}

// Die Budgets der neuen Oberfläche: je Seite EIN Aufruf (`application/budgets/budgetseiten.ts`).

/** Budgets, Stand: beide Arten, was offen und was angespart ist, und wofür sich eines lohnt. */
export function budgetsstand(heute: string): Promise<Budgetsstand> {
  return budgetsstandLaden({ ...BUDGETZEILEN_DEPS, einstellungenRepo: sqliteEinstellungenRepository }, heute);
}

/** Budgets, Details: ein Monat („YYYY-MM") und alle monatlichen zusammen über sechs Monate. */
export function budgetdetails(monat: string, heute: string): Promise<Budgetdetails> {
  return budgetdetailsLaden(BUDGET_DEPS, monat, heute);
}

/** Ein Budget mit seinen Buchungen dieses Monats (seitenweise) und seinem Verlauf; `null`, wenn es weg ist. */
export function budgetblatt(budgetId: string, seite: Seitenwahl, heute: string): Promise<Budgetblatt | null> {
  return budgetblattLaden(BUDGETZEILEN_DEPS, budgetId, seite, heute);
}

/** Was das Formular „Neues Budget" anbietet: Kategorien (und warum eine nicht geht) und Konten. */
export function budgetwahl(heute: string): Promise<Budgetwahl> {
  return budgetwahlLaden(BUDGETZEILEN_DEPS, heute);
}

/** Was sich aus den Ausgaben einer Kategorie annehmen lässt: Betrag, Art, Konto. */
export function budgetannahme(kategorieId: string, heute: string): Promise<Budgetannahme> {
  return budgetannahmeLaden(BUDGETZEILEN_DEPS, kategorieId, heute);
}

/** Ein Budget anlegen, mit einer neuen Kategorie zusammen oder gar nicht. Gibt die Kennung zurück. */
export function budgetErstellen(neu: NeuesBudget): Promise<string> {
  return budgetErstellenUseCase({ ...BUDGETZEILEN_DEPS, budgetRepo: sqliteBudgetRepository }, neu);
}

/** Betrag (ab einem Monat) oder Konto ändern; was nicht genannt ist, bleibt. */
export function budgetAendern(budgetId: string, aenderung: Budgetaenderung): Promise<void> {
  return budgetAendernUseCase(BUDGETZEILEN_DEPS, budgetId, aenderung);
}

/** Einen Budgetvorschlag verwerfen — nur im Bereich Budgets. */
export function budgetvorschlagVerwerfen(kategorieId: string): Promise<void> {
  return budgetvorschlagIgnorieren(sqliteEinstellungenRepository, kategorieId);
}

/** Die Haushaltseinstellungen — Währung, Locale, Sprache. */
export function einstellungen(): Promise<Haushaltseinstellungen> {
  return einstellungenLaden(sqliteEinstellungenRepository);
}

export function regionSetzen(locale: string): Promise<void> {
  return regionWaehlen(sqliteEinstellungenRepository, locale);
}

/** Welche experimentellen Funktionen eingeschaltet sind. Ohne Zutun: alle aus. */
export function experimente(): Promise<Experimente> {
  return experimenteLaden(sqliteEinstellungenRepository);
}

export function experimentSetzen(id: ExperimentId, an: boolean): Promise<void> {
  return experimentSchalten(sqliteEinstellungenRepository, id, an);
}

/**
 * Schreibt die Konfiguration ins Exportverzeichnis und meldet den Pfad.
 *
 * Die Uhr sitzt hier und nicht im Use-Case — derselbe Schnitt wie bei den Sicherungen:
 * ein Zeitpunkt ist eine Beobachtung der Umwelt.
 */
export function konfigurationExport(): Promise<string> {
  return konfigurationAusgeben(tauriExportZiel, new Date(), DATEINAME);
}

/**
 * Schreibt den BESTAND ins Exportverzeichnis und meldet den Pfad.
 *
 * Getrennt von `konfigurationExport` und nicht als dessen Parameter: die beiden Dateien
 * tragen verschiedene Zusicherungen (Ordnung gegen Kontoauszug), und ein Schalter an einem
 * Knopf machte aus zwei unterscheidbaren Dateien zwei gleich aussehende. Siehe
 * `application/bestandsexport`.
 */
export function bestandExport(): Promise<string> {
  return bestandAusgeben(tauriExportZiel, new Date(), DATEINAME);
}

/**
 * Was eine Konfigurationsdatei mit dem Bestand machen WUERDE.
 *
 * Der Text kommt aus der Oberflaeche und nicht aus einem Kommando: eingelesen wird ueber
 * die Dateiauswahl des Systems, dieselbe Naht wie beim Dateiimport. Der Webview bekommt
 * damit keinen Lesezugriff aufs Dateisystem — er bekommt die eine Datei, die jemand
 * ausgesucht hat.
 */
export async function konfigurationPlan(text: string): Promise<Importplan> {
  return importplan(konfigurationLesen(text), await sqliteKategorieRepository.alle());
}

/** Legt an, was in der Datei steht und hier fehlt. Meldet, wie viele es waren. */
export function konfigurationImport(text: string): Promise<number> {
  return konfigurationUebernehmen(sqliteKategorieRepository, konfigurationLesen(text));
}

/**
 * Liegt eine neuere Fassung bereit? `null` heißt „nein" — und ebenso „ging nicht" und
 * „ist abgeschaltet". Die Oberfläche behandelt alle drei gleich, absichtlich.
 */
export function aktualisierungSuchen(): Promise<Aktualisierung | null> {
  return aktualisierungPruefen(tauriAktualisierung, sqliteEinstellungenRepository);
}

/** Prüft auf Knopfdruck — auch wenn die Prüfung beim Start abgeschaltet ist. */
export function aktualisierungJetztSuchen(): Promise<Pruefergebnis> {
  return aktualisierungJetztPruefen(tauriAktualisierung, sqliteEinstellungenRepository);
}

/** Spielt die bereitliegende Fassung ein und startet neu. Kehrt im Erfolgsfall nie zurück. */
export function aktualisierungInstallieren(): Promise<void> {
  return aktualisierungEinspielen(tauriAktualisierung);
}

/** Ob beim Start nach Aktualisierungen gesucht wird. Ohne Zutun: ja. */
export async function aktualisierungspruefung(): Promise<boolean> {
  return pruefungErlaubt(await sqliteEinstellungenRepository.lesen());
}

export function aktualisierungspruefungSetzen(erlaubt: boolean): Promise<void> {
  return pruefungSchalten(sqliteEinstellungenRepository, erlaubt);
}

/** Ob auch Betaversionen angeboten werden. Ohne Zutun: nein. */
export async function aktualisierungBeta(): Promise<boolean> {
  return betaErlaubt(await sqliteEinstellungenRepository.lesen());
}

export function aktualisierungBetaSetzen(erlaubt: boolean): Promise<void> {
  return betaSchalten(sqliteEinstellungenRepository, erlaubt);
}


// --- Stammdaten ------------------------------------------------------------

const STAMMDATEN_DEPS = {
  personRepo: sqlitePersonRepository,
  kontoRepo: sqliteZahlungskontoRepository,
  kategorieRepo: sqliteKategorieRepository,
  ledger: sqliteLedgerRepository,
};

/** Personen, Konten, Kategorien — samt fertig gerechneter Kontostände. */
export function stammdaten(): Promise<Stammdaten> {
  return stammdatenLaden(STAMMDATEN_DEPS);
}

/**
 * Der Kategorienbaum als blosse Liste — für Auswahlfelder und die Kategorie einer Zeile.
 *
 * Nicht `stammdaten()`: das rechnet über den ganzen Buchungsbestand die Kontostände mit. Und
 * nicht als Feld einer Sicht, die nach jeder Änderung neu kommt: der Baum ändert sich mit
 * keiner Buchung. Der Kontoauszug holt ihn einmal beim Öffnen (seit Leitung 10; vorher stand
 * er in `konten`).
 */
export function kategorienliste(): Promise<Kategorie[]> {
  return sqliteKategorieRepository.alle();
}

export function personAnlegen(eingabe: PersonEingabe, id?: string) {
  return personAnlegenUseCase(sqlitePersonRepository, eingabe, id);
}

export function kontoAnlegen(eingabe: KontoEingabe, id?: string) {
  return kontoAnlegenUseCase(sqliteZahlungskontoRepository, eingabe, id);
}

/** Ändert ein Konto mit Kennung und Änderung; was nicht genannt ist, bleibt. */
export function kontoAendern(id: string, aenderung: Kontoaenderung): Promise<void> {
  return kontoAendernUseCase(sqliteZahlungskontoRepository, id, aenderung);
}

/** Die Angaben eines Kontos für die Maske, die es ändert; `null`, wenn es weg ist. */
export function kontoangaben(id: string): Promise<Kontoangaben | null> {
  return kontoangabenLaden({ kontoRepo: sqliteZahlungskontoRepository, personRepo: sqlitePersonRepository }, id);
}

/** Die geführten Konten und ob ein Bereich sie benutzt (`application/konten/kontenbereich.ts`). */
export function bereichskontenLaden(bereich: Kontenbereich): Promise<Bereichskonto[]> {
  return bereichskontenLadenUseCase(sqliteZahlungskontoRepository, bereich);
}

/** Setzt die Konten eines Bereichs — schreibt die Kontoklasse, kein zweites Feld. */
export function bereichskontenSetzen(bereich: Kontenbereich, kontoIds: readonly string[]): Promise<void> {
  return bereichskontenSetzenUseCase(sqliteZahlungskontoRepository, bereich, kontoIds);
}

export function kategorieAnlegen(eingabe: KategorieEingabe, id?: string) {
  return kategorieAnlegenUseCase(sqliteKategorieRepository, eingabe, id);
}

/** Umbenennen, verschieben, anders zählen: mit Kennung und Änderung, was nicht genannt ist, bleibt. */
export function kategorieAendern(id: string, aenderung: Kategorieaenderung) {
  return kategorieAendernUseCase(sqliteKategorieRepository, id, aenderung);
}

export function standardkategorienAnlegen(): Promise<number> {
  return standardkategorienUseCase(sqliteKategorieRepository);
}

// --- Bankzugänge -----------------------------------------------------------
//
// Hier gibt es (noch) keinen Use-Case dazwischen: die Screens legen Zugänge und
// Zuordnungen unverändert ab, es ist nichts zu entscheiden. Der Weg über diese Datei
// hält die Repositories trotzdem aus der Oberfläche heraus — kommt morgen eine Regel
// dazu, hat sie hier bereits ihren Platz.

export function bankzugaenge(): Promise<Bankzugang[]> {
  return sqliteBankzugangRepository.alle();
}

export function bankzugangSpeichern(zugang: Bankzugang): Promise<void> {
  return sqliteBankzugangRepository.speichern(zugang);
}

export function bankzugangLoeschen(id: string): Promise<void> {
  return sqliteBankzugangRepository.loeschen(id);
}

/** Das TAN-Verfahren wählen, den täglichen Abruf an- oder ausschalten. */
export function bankzugangAendern(id: string, aenderung: Bankzugangsaenderung): Promise<void> {
  return bankzugangAendernUseCase(sqliteBankzugangRepository, id, aenderung);
}

const ABRUFSTAND_DEPS = {
  zugangRepo: sqliteBankzugangRepository,
  zuordnungRepo: sqliteKontozuordnungRepository,
  kontoRepo: sqliteZahlungskontoRepository,
  // Offene Freigaben des täglichen Abrufs: der Server schreibt sie, hier wird nur gelesen
  // (in der Desktop-App ist die Tabelle leer).
  freigaben: sqliteAbrufFreigabenLeser,
};

/** Die Bankzugänge, wie die neue Oberfläche sie zeigt: ohne Bankparameter, Profil und Anmeldenamen. */
export function bankzugangsseite(heute: string): Promise<Bankzugangszeile[]> {
  return bankzugangsseiteLaden(heute, ABRUFSTAND_DEPS);
}

/** Wie frisch der letzte Abruf je Zugang ist — für den Hinweis in der Übersicht. */
export function abrufstand(heute: string): Promise<Abrufstand> {
  return abrufstandLaden(heute, ABRUFSTAND_DEPS);
}

/** Womit sich die Konten verbinden lassen, die die Bank gerade gemeldet hat. */
export function bankkontenwahl(zugangId: string, gemeldet: readonly GemeldetesKonto[]): Promise<Bankkontenwahl> {
  return bankkontenwahlLaden(ABRUFSTAND_DEPS, zugangId, gemeldet);
}

/** Konten der Bank übernehmen: neu anlegen oder mit einem vorhandenen verbinden. Liefert unsere Kennungen. */
export function bankkontenUebernehmen(zugangId: string, uebernahmen: readonly Bankkontouebernahme[]): Promise<string[]> {
  return bankkontenUebernehmenUseCase({ ...ABRUFSTAND_DEPS, umsatzRepo: sqliteUmsatzRepository }, zugangId, uebernahmen);
}

/** Das Umsatzformat eines Bankkontos festlegen, zur Fehlersuche. */
export function umsatzformatSetzen(zugangId: string, schluessel: string, formatwahl: Formatwahl): Promise<void> {
  return umsatzformatSetzenUseCase(sqliteKontozuordnungRepository, zugangId, schluessel, formatwahl);
}

/** Die Tagessicherungen des Bestands, mit dem gerade gearbeitet wird: wie viele, von wann bis wann. */
export function sicherungsstand(): Promise<Sicherungsstand> {
  return sicherungsstandLaden(aktuelleNaht().sicherung);
}

export function kontozuordnungen(): Promise<Kontozuordnung[]> {
  return sqliteKontozuordnungRepository.alle();
}

export function kontozuordnungenNachZugang(zugangId: string): Promise<Kontozuordnung[]> {
  return sqliteKontozuordnungRepository.nachZugang(zugangId);
}

export function kontozuordnungSpeichern(z: Kontozuordnung): Promise<void> {
  return sqliteKontozuordnungRepository.speichern(z);
}

export function kontozuordnungLoeschen(zugangId: string, schluessel: string): Promise<void> {
  return sqliteKontozuordnungRepository.loeschen(zugangId, schluessel);
}

export function personLoeschen(id: string): Promise<void> {
  return sqlitePersonRepository.loeschen(id);
}

export function kategorieLoeschen(id: string): Promise<void> {
  return sqliteKategorieRepository.loeschen(id);
}

export function kontoLoeschen(id: string): Promise<void> {
  return sqliteZahlungskontoRepository.loeschen(id);
}

/**
 * Legt ein Konto still: es behält alle seine Buchungen und verschwindet nur aus der
 * Gegenwart — aus der Buchungsmaske, dem Abruf, dem Abgleich und den liquiden Mitteln.
 *
 * Ohne Vorbedingung, ausdrücklich: mit Buchungen wie ohne, mit Restgeld wie ohne. Wer ein
 * Konto nicht mehr führt, soll es wegräumen können, ohne vorher etwas aufräumen zu müssen
 * — und was noch darauf liegt, bleibt in der Übersicht sichtbar, statt zu verschwinden.
 */
export function kontoStilllegen(id: string): Promise<void> {
  return sqliteZahlungskontoRepository.aktivSetzen(id, false);
}

/** Nimmt ein stillgelegtes Konto wieder auf. Der Weg zurück, und er kostet nichts. */
export function kontoWiederaufnehmen(id: string): Promise<void> {
  return sqliteZahlungskontoRepository.aktivSetzen(id, true);
}

/** Was an dem Konto hängt — für die Rückfrage und für die Meldung, wenn es nicht geht. */
export function kontoloeschung(id: string): Promise<Kontoloeschung> {
  return kontoloeschungPruefenUseCase(sqliteKontoentfernen, id);
}

/**
 * Löscht das Konto samt Buchungen, Belegen und Bankverbindung — nur ein stillgelegtes.
 *
 * Neben `kontoLoeschen`, nicht statt dessen: das eine räumt ein leeres Konto weg, das
 * andere nimmt alles mit. Ein Knopf, der je nach Lage das eine oder das andere tut, wäre
 * einer, dem man nicht ansieht, welches.
 */
export function kontoVollstaendigLoeschen(id: string): Promise<void> {
  // Gepflegt, weil das Gegenbein einer Umbuchung auf einem anderen Konto seinen Weg
  // verliert — und damit seinen Umbuchungsvertrag.
  return danachPflegen(() => kontoVollstaendigLoeschenUseCase(
    { kontoRepo: sqliteZahlungskontoRepository, port: sqliteKontoentfernen },
    id,
  ));
}

/**
 * Der jüngste Buchungstag, an dem für ein Konto schon ein Beleg vorliegt — dort beginnt der
 * erste Abruf, wenn ein Konto mit einer Bank verknüpft wird. Bis 2026-12-07 holte die
 * Oberfläche dafür jeden Beleg des Bestands (`umsaetze`).
 */
export function letzterBelegtag(kontoId: string): Promise<string | undefined> {
  return letzterBelegtagLaden(sqliteUmsatzRepository, kontoId);
}


// --- Depots ----------------------------------------------------------------
//
// Ein einziger Port: Depots stehen für sich und rechnen gegen nichts anderes. Das ist der
// sichtbare Ausdruck davon, dass ein Depotwert weder ein Kontostand noch eine Buchung ist.

export function depots(): Promise<Depotdaten> {
  return depotsLaden({ depotRepo: sqliteDepotRepository });
}

// --- Vermögen --------------------------------------------------------------
//
// Der Bereich liest quer — Konten, Buchungen, Depots — und schreibt nur in seine eigenen
// vier Tabellen, mit einer Ausnahme (`vorsorgeZaehlt` ändert die Klasse eines Kontos). Kein
// Schreibweg hier fasst eine Buchung an.

const VERMOEGEN_PFLEGE = {
  vermoegenRepo: sqliteVermoegenRepository,
  vertragRepo: sqliteVertragRepository,
};

/** Der Bestand, über den Vermögen UND Vorsorge rechnen — dieselben Quellen für beide. */
const VERMOEGEN_BESTAND = {
  ...VERMOEGEN_PFLEGE,
  kontoRepo: sqliteZahlungskontoRepository,
  ledger: sqliteLedgerRepository,
  depotRepo: sqliteDepotRepository,
  kontozuordnungen: () => sqliteKontozuordnungRepository.alle(),
};

export function vermoegen(heute: string): Promise<Vermoegenssicht> {
  return vermoegenLaden(VERMOEGEN_BESTAND, heute);
}

/**
 * Das Ziel samt dem Bestand, gegen den es rechnet — für die Karte im Bereich Vermögen UND
 * für die Zeile Vorsorge der Ergebnisrechnung (Übersicht, Kostensicht der Analyse).
 * Eine Konstante, damit alle drei aus denselben Quellen lesen.
 */
const VORSORGE_DEPS = { ...VERMOEGEN_BESTAND, vorsorgeRepo: sqliteVorsorgeRepository };

export function vorsorge(heute: string): Promise<Vorsorgesicht | null> {
  return vorsorgeLaden(VORSORGE_DEPS, heute);
}

export function vorsorgezielFestlegen(eingabe: VorsorgezielEingabe, heute: string) {
  return vorsorgezielFestlegenUseCase(
    { vorsorgeRepo: sqliteVorsorgeRepository, depotRepo: sqliteDepotRepository },
    eingabe,
    heute,
    new Date().toISOString(),
  );
}

export function vorsorgezielLoeschen() {
  return vorsorgezielLoeschenUseCase({ vorsorgeRepo: sqliteVorsorgeRepository });
}

const VORSORGESEITEN_DEPS = { ...VORSORGE_DEPS, regelRepo: sqliteZahlungsregelRepository };

/** Vorsorge, Stand: reicht es, was ist da, was kommt dazu, und die Rechnung dahinter. */
export function vorsorgeueberblick(heute: string): Promise<Vorsorgeueberblick | null> {
  return vorsorgeueberblickLaden(VORSORGESEITEN_DEPS, heute);
}

/** Vorsorge, Details: jeder Posten, jeder Vertrag und die letzten Monate. */
export function vorsorgedetails(heute: string): Promise<Vorsorgedetails | null> {
  return vorsorgedetailsLaden(VORSORGESEITEN_DEPS, heute);
}

export function vorsorgeAendern(zielId: string, aenderung: Vorsorgeaenderung): Promise<void> {
  return vorsorgeAendernUseCase(VORSORGE_DEPS, zielId, aenderung);
}

export function vorsorgeAnnahmeLoeschen(zielId: string, abMonat: string, heute: string): Promise<void> {
  return vorsorgeAnnahmeLoeschenUseCase(VORSORGE_DEPS, zielId, abMonat, heute);
}

// Die Seiten des Vermögens in der neuen Oberfläche; wer ändert, nennt Kennung und Änderung.

/** Vermögen, Stand: was da ist, was geschuldet wird, und jede Zeile dazu. */
export function vermoegensstand(heute: string): Promise<Vermoegensstand> {
  return vermoegensstandLaden(VORSORGE_DEPS, heute);
}

/** Vermögen, Details: sechs Monate und die Papiere in den Depots. */
export function vermoegensdetails(): Promise<Vermoegensdetails> {
  return vermoegensdetailsLaden(VORSORGE_DEPS);
}

/** Vermögen, Details: was an jedem Monats- oder Jahresende blieb, und woraus. */
export function vermoegensverlauf(spanne: Vermoegensspanne, heute: string): Promise<readonly Vermoegensstufe[]> {
  return vermoegensverlaufLaden(VORSORGE_DEPS, spanne, heute);
}

export function vermoegensblatt(art: Eintragsart, id: string, heute: string): Promise<Vermoegensblatt | null> {
  return vermoegensblattLaden(VORSORGE_DEPS, art, id, heute);
}

export function vermoegenswahl(schuldId: string | null, heute: string): Promise<Vermoegenswahl> {
  return vermoegenswahlLaden(VORSORGE_DEPS, schuldId, heute);
}

export function depotblatt(id: string, heute: string): Promise<Depotblatt | null> {
  return depotblattLaden(VORSORGE_DEPS, id, heute);
}

/** Der Wert eines Depots je Monats- oder Jahresende. */
export function depotverlauf(id: string, spanne: Vermoegensspanne, heute: string): Promise<readonly Depotstufe[]> {
  return depotverlaufLaden(VORSORGE_DEPS, id, spanne, heute);
}

/** Jedes Depot, Konto und jeder Vermögenswert, mit der Auskunft, ob es zur Vorsorge zählt. */
export function vorsorgewahl(heute: string): Promise<readonly Vorsorgewahlposten[] | null> {
  return vorsorgewahlLaden(VORSORGE_DEPS, heute);
}

export function vermoegenswertErstellen(neu: NeuerVermoegenswert, heute: string): Promise<string> {
  return vermoegenswertErstellenUseCase(VORSORGE_DEPS, neu, heute, new Date().toISOString());
}

export function vermoegenswertAngabenAendern(id: string, aenderung: Vermoegenswertaenderung): Promise<void> {
  return vermoegenswertAngabenAendernUseCase(VORSORGE_DEPS, id, aenderung);
}

export function schuldErstellen(neu: NeueSchuld, heute: string): Promise<string> {
  return schuldErstellenUseCase(VERMOEGEN_PFLEGE, neu, heute, new Date().toISOString());
}

export function schuldAngabenAendern(id: string, aenderung: Schuldaenderung): Promise<void> {
  return schuldAngabenAendernUseCase(VERMOEGEN_PFLEGE, id, aenderung);
}

export function depotAngabenAendern(id: string, aenderung: Depotaenderung): Promise<void> {
  return depotAngabenAendernUseCase(VORSORGE_DEPS, id, aenderung);
}

/** Der einzige Weg hier, der ein Konto anfasst: seine Klasse sagt, ob es zur Vorsorge zählt. */
export function vorsorgeZaehlt(was: Vorsorgewahl, zaehlt: boolean): Promise<void> {
  return vorsorgeZaehltUseCase(VORSORGE_DEPS, was, zaehlt);
}

/** Verrechnungskonto und Vorsorgeziel eines Depots — die beiden Angaben, die nur der Nutzer kennt. */
export function depotAendern(id: string, eingabe: DepotEingabe) {
  return depotAendernUseCase({ depotRepo: sqliteDepotRepository, kontoRepo: sqliteZahlungskontoRepository }, id, eingabe);
}

export function vermoegenswertAnlegen(eingabe: VermoegenswertEingabe) {
  return vermoegenswertAnlegenUseCase(VERMOEGEN_PFLEGE, eingabe);
}

export function vermoegenswertAendern(id: string, eingabe: VermoegenswertEingabe) {
  return vermoegenswertAendernUseCase(VERMOEGEN_PFLEGE, id, eingabe);
}

export function vermoegenswertFuehren(id: string, aktiv: boolean) {
  return vermoegenswertFuehrenUseCase(VERMOEGEN_PFLEGE, id, aktiv);
}

export function vermoegenswertLoeschen(id: string) {
  return vermoegenswertLoeschenUseCase(VERMOEGEN_PFLEGE, id);
}

// `erfasstAm` entsteht HIER und nicht im Use-Case: die Uhr ist ein Adapter. Der Stichtag
// sagt, für wann die Beobachtung gilt; dieser Zeitpunkt nur, wann sie eingetippt wurde.
export function wertEintragen(gegenstandId: string, eingabe: BeobachtungEingabe, heute: string) {
  return wertEintragenUseCase(VERMOEGEN_PFLEGE, gegenstandId, eingabe, heute, new Date().toISOString());
}

export function wertEntfernen(gegenstandId: string, stichtag: string) {
  return wertEntfernenUseCase(VERMOEGEN_PFLEGE, gegenstandId, stichtag);
}

export function schuldAnlegen(eingabe: SchuldEingabe) {
  return schuldAnlegenUseCase(VERMOEGEN_PFLEGE, eingabe);
}

export function schuldAendern(id: string, eingabe: SchuldEingabe) {
  return schuldAendernUseCase(VERMOEGEN_PFLEGE, id, eingabe);
}

export function schuldFuehren(id: string, aktiv: boolean) {
  return schuldFuehrenUseCase(VERMOEGEN_PFLEGE, id, aktiv);
}

export function schuldLoeschen(id: string) {
  return schuldLoeschenUseCase(VERMOEGEN_PFLEGE, id);
}

export function restschuldEintragen(verbindlichkeitId: string, eingabe: BeobachtungEingabe, heute: string) {
  return restschuldEintragenUseCase(VERMOEGEN_PFLEGE, verbindlichkeitId, eingabe, heute, new Date().toISOString());
}

export function restschuldEntfernen(verbindlichkeitId: string, stichtag: string) {
  return restschuldEntfernenUseCase(VERMOEGEN_PFLEGE, verbindlichkeitId, stichtag);
}

// --- Rücklagen -------------------------------------------------------------

const RUECKLAGEN_DEPS = {
  ...BUDGET_DEPS,
  ruecklagenRepo: sqliteRuecklagenRepository,
  ruecklagenzuordnungRepo: sqliteRuecklagenzuordnungRepository,
  ledger: sqliteLedgerRepository,
  kontoRepo: sqliteZahlungskontoRepository,
  regelRepo: sqliteZahlungsregelRepository,
  vertragRepo: sqliteVertragRepository,
  umsatzRepo: sqliteUmsatzRepository,
};

export function ruecklagen(heute: string): Promise<Ruecklagensicht> {
  return ruecklagenLaden(RUECKLAGEN_DEPS, heute);
}

// Was der Bereich Rücklagen zu EINER Rücklage nachfragt. Bis 2026-12-06 rechnete die
// Oberfläche das aus Teilen, die `ruecklagen` dafür mitschickte — darunter die Sicht über
// jede Buchung des Bestands und zwei Listen über fast alle Buchungen.

/** Verlauf einer Rücklage über zwölf Monate bis heute, mit dem Wertverlust daneben. */
export function ruecklageVerlauf(ruecklageId: string, heute: string) {
  return ruecklageVerlaufLaden(RUECKLAGEN_DEPS, ruecklageId, heute);
}

/** Die Buchungen, die eine Rücklage in einem Monat (`von` bis `bis`) getragen hat. */
export function ruecklagezeilen(ruecklageId: string, von: string, bis: string) {
  return ruecklagezeilenLaden(RUECKLAGEN_DEPS, ruecklageId, von, bis);
}

/** Was ein Abschluss am Tag `am` ergäbe — der Dialog fragt bei jedem Datum. */
export function abschlussvorschau(ruecklageId: string, am: string) {
  return abschlussvorschauLaden(RUECKLAGEN_DEPS, ruecklageId, am);
}

/** Die Auswahl beim Ausbuchen einer Rücklage (Altbestand ohne Kategorie). */
export function buchungswahl(ruecklageId: string) {
  return buchungswahlLaden(RUECKLAGEN_DEPS, ruecklageId);
}

/** Die Suche nach der Buchung des Kaufs eines Wertverlusts; `ruecklageId` fehlt beim Anlegen. */
export function kaufsuche(suche: string, ruecklageId: string | undefined, gewaehlt: string | undefined) {
  return kaufsucheLaden(RUECKLAGEN_DEPS, suche, ruecklageId, gewaehlt);
}

/** Wofür sich nach den bisherigen Ausgaben ein Budget mit Übertrag lohnt — ohne die verworfenen. */
export function uebertragvorschlaege(heute: string): Promise<Uebertragvorschlag[]> {
  return uebertragvorschlaegeLaden({ ...RUECKLAGEN_DEPS, einstellungenRepo: sqliteEinstellungenRepository }, heute);
}

/** Den Vorschlag eines Budgets mit Übertrag verwerfen — die monatlichen Vorschläge berührt das nicht. */
export function uebertragvorschlagVerwerfen(kategorieId: string): Promise<void> {
  return uebertragvorschlagIgnorieren(sqliteEinstellungenRepository, kategorieId);
}

/** Wem das Geld auf jedem Konto gehört — Rücklagen und Budgets mit Übertrag, anteilig gedeckt. */
export function kontobelegung(heute: string): Promise<Belegungssicht> {
  return kontobelegungLaden(RUECKLAGEN_DEPS, heute);
}

/** Wo das Geld der Rücklagen liegt — je Konto, dieselbe Belegung wie oben; dazu, was auf keinem liegt. */
export function geldJeKonto(heute: string): Promise<GeldJeKonto> {
  return geldJeKontoLaden(RUECKLAGEN_DEPS, heute);
}

// Die Rücklagen der neuen Oberfläche: je Seite EIN Aufruf (`application/ruecklagen/ruecklagenseiten.ts`).

/** Rücklagen, Stand: jede mit Stand, Ziel und was fehlt, und was auf eine Zuordnung wartet. */
export function ruecklagenseite(heute: string): Promise<Ruecklagenseite> {
  return ruecklagenseiteLaden(RUECKLAGEN_DEPS, heute);
}

/** Rücklagen, Details: je Art, alle zusammen über sechs Monate, und was diesen Monat eingegangen ist. */
export function ruecklagendetails(heute: string): Promise<Ruecklagendetails> {
  return ruecklagendetailsLaden(RUECKLAGEN_DEPS, heute);
}

/** Eine Rücklage mit ihren Buchungen (seitenweise) und ihrem Verlauf; `null`, wenn sie weg oder beendet ist. */
export function ruecklageblatt(ruecklageId: string, seite: Seitenwahl, heute: string): Promise<Ruecklageblatt | null> {
  return ruecklageblattLaden(RUECKLAGEN_DEPS, ruecklageId, seite, heute);
}

/** Was das Formular „Neue Rücklage" anbietet: Konten und Kategorien. */
export function ruecklagenformular(): Promise<Ruecklagenformular> {
  return ruecklagenformularLaden(RUECKLAGEN_DEPS);
}

/** Ein Sparziel anlegen, auf Wunsch vergangen begonnen und mit schon Angespartem. Gibt die Kennung zurück. */
export function ruecklageErstellen(neu: NeueRuecklage): Promise<string> {
  return ruecklageErstellenUseCase(RUECKLAGEN_DEPS, neu);
}

/** Name, Konto, Betrag (ab einem Monat) oder Ziel ändern; was nicht genannt ist, bleibt. */
export function ruecklageAendern(ruecklageId: string, aenderung: Ruecklagenaenderung): Promise<void> {
  return ruecklageAendernUseCase(RUECKLAGEN_DEPS, ruecklageId, aenderung);
}

/** Jedes Mal, dass eine Rücklage gebraucht oder abgeschlossen wurde, auch die inzwischen erledigten. */
export function ruecklagengeschichte(): Promise<readonly Ruecklagenereignis[]> {
  return ruecklagengeschichteLaden(RUECKLAGEN_DEPS);
}

/** Buchungen, die sich dieser Rücklage zuordnen lassen und zum Suchtext passen. */
export function zuordenbareBuchungen(ruecklageId: string, suche: string): Promise<readonly Zuordenbar[]> {
  return zuordenbareLaden(RUECKLAGEN_DEPS, ruecklageId, suche);
}

/** Eine Rücklage für den Ersatz einer Sache anlegen; gibt die Kennung zurück. */
export function ersatzErstellen(neu: NeuerErsatz, heute: string): Promise<string> {
  return ersatzErstellenUseCase(RUECKLAGEN_DEPS, neu, heute);
}

/** Name, Konto oder die Sache selbst; was nicht genannt ist, bleibt. */
export function ersatzAendern(ruecklageId: string, aenderung: Ersatzaenderung, heute: string): Promise<void> {
  return ersatzAendernUseCase(RUECKLAGEN_DEPS, ruecklageId, aenderung, heute);
}

/** `null`: keine Kategorie mehr. */
export function ruecklageKategorieAendern(ruecklageId: string, kategorieId: string | null, heute: string): Promise<void> {
  return ruecklageKategorieAendernUseCase(RUECKLAGEN_DEPS, ruecklageId, kategorieId, heute);
}

/** Vom Ziel zum festen Betrag oder umgekehrt, seit ihrem Beginn. */
export function ruecklageFormAendern(ruecklageId: string, form: Ruecklagenform, heute: string): Promise<void> {
  return ruecklageFormAendernUseCase(RUECKLAGEN_DEPS, ruecklageId, form, heute);
}

/** Eine von früher ab heute wie jede andere führen. */
export function ruecklageAlsSparziel(ruecklageId: string, heute: string): Promise<void> {
  return ruecklageAlsSparzielUseCase(RUECKLAGEN_DEPS, ruecklageId, heute);
}

/** Eine von früher ausbuchen; die Buchung dazu zählt dann in kein Budget. */
export function altruecklageAusbuchen(ruecklageId: string, ausbuchung: Ausbuchung): Promise<void> {
  return gemeldet((m) => altruecklageAusbuchenUseCase({ ruecklagenRepo: sqliteRuecklagenRepository, ledger: m.ledger }, ruecklageId, ausbuchung));
}

export function ruecklageAnlegen(eingabe: RuecklagenEingabe) {
  return ruecklageAnlegenUseCase(sqliteRuecklagenRepository, eingabe, sqliteBudgetRepository, sqliteLedgerRepository);
}

export function ruecklageAktualisieren(id: string, eingabe: RuecklagenEingabe, heute: string) {
  return ruecklageAktualisierenUseCase(sqliteRuecklagenRepository, id, eingabe, heute, sqliteBudgetRepository, sqliteLedgerRepository);
}

/** Eine Version der Ratenreihe einer Rücklage entfernen — nie die letzte. */
export function ruecklageRateLoeschen(id: string, abMonat: string): Promise<void> {
  return ruecklageRateLoeschenUseCase(sqliteRuecklagenRepository, id, abMonat);
}

/**
 * Einen Anteil einer Buchung einer Rücklage zuordnen, ausdrücklich keiner, oder die
 * Entscheidung lösen (`ruecklageZuordnen`).
 */
export function ruecklageZuordnen(eingabe: RuecklagenzuordnenEingabe) {
  return gemeldet((m) => ruecklageZuordnenUseCase(
    {
      ledger: m.ledger,
      kategorieRepo: sqliteKategorieRepository,
      ruecklagenRepo: sqliteRuecklagenRepository,
      ruecklagenzuordnungRepo: m.ruecklagenzuordnungRepo,
    },
    eingabe,
  ));
}

/**
 * Eine Rücklage mit Kategorie abschliessen — neu beginnen oder beenden. Der Rest wird auf
 * dem Konto frei, kein Monat ändert sich (`ruecklageAbschliessen`).
 */
export function ruecklageAbschliessen(id: string, eingabe: AbschliessenEingabe, heute: string) {
  return ruecklageAbschliessenUseCase(RUECKLAGEN_DEPS, id, eingabe, heute);
}

export function ruecklageAusbuchen(
  r: Parameters<typeof ruecklageAusbuchenUseCase>[2],
  eingabe: AusbuchenEingabe,
) {
  return gemeldet((m) => ruecklageAusbuchenUseCase(sqliteRuecklagenRepository, m.ledger, r, eingabe));
}

export function ruecklageLoeschen(id: string) {
  return ruecklageLoeschenUseCase(sqliteRuecklagenRepository, id);
}

// --- Analyse ---------------------------------------------------------------
//
// Jedes Register fragt mit seinem Zeitraum und seiner Auswahl nach und bekommt sein
// Ergebnis fertig (seit 2026-12-07). Bis dahin gab es hier `analyse()`, die ganze
// Analysebasis, aus der die Oberfläche jedes Register selbst rechnete.

/** Die Quellen der Analysebasis — dieselben für jedes Register. */
const ANALYSE_DEPS = {
  ledger: sqliteLedgerRepository,
  kontoRepo: sqliteZahlungskontoRepository,
  kategorieRepo: sqliteKategorieRepository,
  umsatzRepo: sqliteUmsatzRepository,
  zuordnungRepo: sqliteVertragszuordnungRepository,
  vertragRepo: sqliteVertragRepository,
  budgetRepo: sqliteBudgetRepository,
  regelRepo: sqliteZahlungsregelRepository,
  ruecklagenRepo: sqliteRuecklagenRepository,
  ruecklagenzuordnungRepo: sqliteRuecklagenzuordnungRepository,
  vormerkungRepo: sqliteVormerkungRepository,
  erkennungRepo: sqliteVertragserkennungRepository,
  vorsorge: VORSORGE_DEPS,
};

/** Ob es etwas auszuwerten gibt und welche Reiter die Analyse zeigt. */
export function analysekopf(heute: string): Promise<Analysekopf> {
  return analysekopfLaden(ANALYSE_DEPS, heute);
}

/** Register „Verlauf", Frage nach den Auszahlungen: die Monate des Zeitraums. */
export function analyseverlauf(zeitraum: Zeitraum, heute: string): Promise<Verlaufssicht> {
  return analyseverlaufLaden(ANALYSE_DEPS, zeitraum, heute);
}

/** Register „Verlauf", Frage nach den Kosten: die Ergebnisrechnung je Monat des Zeitraums. */
export function analysekosten(zeitraum: Zeitraum, heute: string): Promise<Kostensicht> {
  return analysekostenLaden(ANALYSE_DEPS, zeitraum, heute);
}

/** Die Aufschlüsselung eines angeklickten Monats nach Kategorien. */
export function analyseaufschluesselung(von: string, bis: string): Promise<Aufschluesselungssicht> {
  return analyseaufschluesselungLaden(ANALYSE_DEPS, von, bis);
}

/** Die Buchungen einer aufgeklappten Kategorie im Fenster, begrenzt. */
export function analysebuchungen(kategorieId: string, von: string, bis: string): Promise<Buchungsausschnitt> {
  return analysebuchungenLaden(ANALYSE_DEPS, kategorieId, von, bis);
}

/** Register „Kategorien": jede Kategorie Monat für Monat. */
export function analysekategorien(zeitraum: Zeitraum, heute: string): Promise<Kategoriensicht> {
  return analysekategorienLaden(ANALYSE_DEPS, zeitraum, heute);
}

/** Register „Ausblick": Blick nach vorn, „Reicht das Geld?", „Wie lange reicht es?". */
export function analyseausblick(heute: string): Promise<Ausblickssicht> {
  return analyseausblickLaden(ANALYSE_DEPS, heute);
}

/** Register „Planrechnung": zwölf Monate Plan ab dem laufenden. */
export function analyseplanrechnung(heute: string): Promise<Planrechnung> {
  return analyseplanrechnungLaden(ANALYSE_DEPS, heute);
}

/** Register „Befunde" über den Zeitraum. */
export function analysebefunde(zeitraum: Zeitraum, heute: string): Promise<Befundsicht> {
  return analysebefundeLaden(ANALYSE_DEPS, zeitraum, heute);
}

/** Die Buchungen unter einer Kategorie von „Ungeplant" (`null`: ohne Kategorie), begrenzt. */
export function analyseungeplant(kategorieId: string | null, von: string, bis: string): Promise<Buchungsausschnitt> {
  return analyseungeplantLaden(ANALYSE_DEPS, kategorieId, von, bis);
}

/** Register „Bericht": ein abgeschlossener Monat oder ein Kalenderjahr. */
export function analysebericht(art: Berichtsart, schluessel: string | null, heute: string): Promise<Berichtssicht> {
  return analyseberichtLaden(ANALYSE_DEPS, art, schluessel, heute);
}

/** Register „Depot": jedes Depot mit seiner Entwicklung über den Zeitraum. */
export function depotentwicklung(zeitraum: Zeitraum, heute: string): Promise<Depotentwicklungen> {
  return depotentwicklungLaden({ depotRepo: sqliteDepotRepository, ledger: sqliteLedgerRepository }, zeitraum, heute);
}


// --- Verträge --------------------------------------------------------------

const VERTRAG_DEPS = {
  vertragRepo: sqliteVertragRepository,
  regelRepo: sqliteZahlungsregelRepository,
  personRepo: sqlitePersonRepository,
  kategorieRepo: sqliteKategorieRepository,
  erkennungRepo: sqliteVertragserkennungRepository,
  zuordnungRepo: sqliteVertragszuordnungRepository,
  ledger: sqliteLedgerRepository,
  umsatzRepo: sqliteUmsatzRepository,
  einstellungenRepo: sqliteEinstellungenRepository,
  kontoRepo: sqliteZahlungskontoRepository,
  vormerkungRepo: sqliteVormerkungRepository,
};

/**
 * Schreibt, und bringt danach Erkennungen und Zuordnungen der Verträge auf Stand — VOLL,
 * über den ganzen Bestand.
 *
 * Um jeden Schreibweg, der ändert, was eine Zuordnung entscheidet, und dabei mehr als
 * einzelne Buchungen trifft: ein Vertrag, seine Zahlung oder seine Regel (sie können jede
 * Buchung betreffen), ein Dateiimport, das Löschen eines ganzen Kontos, der Start. Wege,
 * die nur einzelne Buchungen ändern, pflegen gezielt (`danachGezieltPflegen`). Was nur
 * Kategorie, Notiz, Prüfmarke oder eine Handzuordnung schreibt, braucht keine Pflege — eine
 * Handzuordnung überspringt der Abgleich ohnehin. Die Einteilung jedes Schreibwegs steht in
 * `testwerkzeug/schreibwege.ts` und ist in `vertragspflege.test.ts` je Weg geprüft.
 *
 * Hier und nicht im Use-Case, weil die Use-Cases der Buchung unter den Verträgen liegen
 * (Rangfolge) und sie nicht kennen dürfen; der Bankabruf pflegt selbst, weil er schon
 * über alle Bereiche orchestriert (`abrufAusfuehren`). Scheitert das Schreiben, wird hier
 * nicht gepflegt: was halb geschah, holt der nächste volle Lauf mit — spätestens der Start.
 */
function danachPflegen<T>(schreiben: (m: Mitschrift) => Promise<T>): Promise<T> {
  return gemeldet(async (m) => {
    const ergebnis = await schreiben(m);
    await vertraegePflegen(m.pflegeDeps);
    return ergebnis;
  });
}

/**
 * Was ein Schreibweg an Buchungen berührt hat — mitgeschrieben an den Ports, die er bekommt.
 * Zwei Leser: die Pflege der Verträge (`beruehrt`, jede Buchung, die er anfasst) und die
 * Änderungsmeldung (`meldung`, nur was sich wirklich geändert hat, samt Konto und Reichweite,
 * `aenderungen.ts`).
 *
 * Mitgeschrieben statt vom Use-Case gemeldet: ein Weg ändert oft mehr als die Zeile, um die
 * es geht (Paaren und Lösen fassen das Gegenbein an, Löschen nimmt bei einer Umbuchung
 * beide Beine), und eine Liste, die jeder Use-Case selbst führt, vergässe beim nächsten
 * Umbau genau diese zweite Zeile. Am Port sieht man jede.
 */
interface Mitschrift {
  readonly ledger: LedgerPort & BuchungenNachId & BuchungenSammelspeichern;
  readonly umsatzRepo: UmsatzRepository & BelegeNachBuchung;
  readonly zuordnungRepo: VertragszuordnungRepository & ZuordnungenNachBuchung;
  readonly ruecklagenzuordnungRepo: RuecklagenzuordnungRepository;
  readonly freigabeRepo: DublettenfreigabeRepository;
  /** Die Pflege der Verträge über diese Ports: was sie an Zuordnungen ändert, steht in der Meldung. */
  readonly pflegeDeps: typeof vertragspflegeDeps;
  /** Jede Buchung, die der Weg angefasst hat — was die Pflege danach ansieht. */
  readonly beruehrt: ReadonlySet<string>;
  /** Buchungen, die der Weg ausdrücklich nennt (eine Zuordnung, die an die Regel zurückgeht). */
  betroffen(ids: readonly string[]): void;
  readonly meldung: Aenderungsmitschrift;
}

function mitschreiben(meldung: Aenderungsmitschrift): Mitschrift {
  const buchungen = new Set<string>();
  // Über der Grenze pflegt die Pflege ohnehin voll, und die Meldung sagt „alle"; dann muss
  // niemand mehr nachsehen, an welcher Buchung ein Beleg hing oder wie eine Buchung vorher
  // aussah (eine Abfrage je Zeile, bei einem Stapel ganz umsonst).
  const nachsehen = () => buchungen.size <= GEZIELT_HOECHSTENS || meldung.einzeln;
  const merken = (id: string | undefined) => { if (id) buchungen.add(id); };
  /** Die Buchung vor dem Schreiben — wie weit eine Änderung reicht, sagt nur der Vergleich. */
  const vorher = async (id: string) => (meldung.einzeln ? (await sqliteLedgerRepository.nachIds([id]))[0] : undefined);
  /**
   * Ein Beleg an einer gebuchten Zeile hat sich geändert. Er trägt den Dublettenvergleich, und
   * der urteilt über PAARE: ändert sich der Beleg einer Zeile, kann die Markierung einer anderen
   * auf demselben Konto kommen oder gehen. Deshalb die ganze Liste des Kontos (`lage`), nicht
   * nur die Zeile.
   */
  const belegGeaendert = (buchungId: string | undefined) => {
    merken(buchungId);
    meldung.bereich("import");
    if (buchungId) meldung.buchung(buchungId, "lage");
  };
  /** Die Buchung, an der ein Beleg VOR dem Schreiben hängt — der neue Stand sagt sie nicht immer. */
  const bisher = async (umsatzId: string) => {
    meldung.bereich("import");
    if (nachsehen()) belegGeaendert(await sqliteUmsatzRepository.buchungVon(umsatzId));
    else meldung.allesGeaendert();
  };
  const ledger: Mitschrift["ledger"] = {
    alle: () => sqliteLedgerRepository.alle(),
    nachIds: (ids) => sqliteLedgerRepository.nachIds(ids),
    // Gemerkt VOR dem Schreiben: scheitert es halb, wird trotzdem gepflegt, was schon geschah.
    async speichern(b) {
      merken(b.id);
      const alt = await vorher(b.id);
      await sqliteLedgerRepository.speichern(b);
      meldung.schritt(alt, b);
    },
    async speichernViele(bs) {
      for (const b of bs) merken(b.id);
      const alte = new Map((meldung.einzeln ? await sqliteLedgerRepository.nachIds(bs.map((b) => b.id)) : []).map((b) => [b.id, b]));
      await sqliteLedgerRepository.speichernViele(bs);
      for (const b of bs) meldung.schritt(alte.get(b.id), b);
    },
    async loeschen(id) {
      merken(id);
      const alt = await vorher(id);
      await sqliteLedgerRepository.loeschen(id);
      // Ohne den Stand vorher (über der Grenze) ist das Konto unbekannt — die Meldung sagt dann ohnehin „alle".
      if (alt) meldung.schritt(alt, undefined);
      else if (!meldung.einzeln) meldung.allesGeaendert();
    },
  };
  const umsatzRepo: Mitschrift["umsatzRepo"] = {
    ...sqliteUmsatzRepository,
    async anlegen(u) { belegGeaendert(u.istbuchungId); await sqliteUmsatzRepository.anlegen(u); },
    async anlegenViele(umsaetze) { for (const u of umsaetze) belegGeaendert(u.istbuchungId); await sqliteUmsatzRepository.anlegenViele(umsaetze); },
    // Wer einen Beleg zurücksetzt, löst ihn von seiner Buchung: die steht danach ohne
    // Empfänger da, und nur der Stand VORHER nennt sie.
    async speichern(u) { await bisher(u.id); belegGeaendert(u.istbuchungId); await sqliteUmsatzRepository.speichern(u); },
    async belegAnhaengen(zahlungId, beleg) { await bisher(zahlungId); await sqliteUmsatzRepository.belegAnhaengen(zahlungId, beleg); },
    async loeschen(id) { await bisher(id); await sqliteUmsatzRepository.loeschen(id); },
  };
  // Eine Zuordnung zu einem Vertrag oder einer Rücklage ändert, wohin eine Buchung zählt.
  const zuordnungRepo: Mitschrift["zuordnungRepo"] = {
    ...sqliteVertragszuordnungRepository,
    async speichern(z) { await sqliteVertragszuordnungRepository.speichern(z); meldung.buchung(z.istbuchungId, "einordnung"); },
    async loeschen(id) { await sqliteVertragszuordnungRepository.loeschen(id); meldung.buchung(id, "einordnung"); },
  };
  return {
    ledger,
    umsatzRepo,
    zuordnungRepo,
    ruecklagenzuordnungRepo: {
      ...sqliteRuecklagenzuordnungRepository,
      async setzen(z) { await sqliteRuecklagenzuordnungRepository.setzen(z); meldung.buchung(z.istbuchungId, "einordnung"); },
      async entfernen(id, kategorieId) { await sqliteRuecklagenzuordnungRepository.entfernen(id, kategorieId); meldung.buchung(id, "einordnung"); },
    },
    // Eine Freigabe hängt zwischen zwei Belegen; betroffen sind ihre Buchungen.
    freigabeRepo: {
      ...sqliteDublettenfreigabeRepository,
      async speichern(f) { await sqliteDublettenfreigabeRepository.speichern(f); await bisher(f.umsatzA); await bisher(f.umsatzB); },
      async entfernen(a, b) { await sqliteDublettenfreigabeRepository.entfernen(a, b); await bisher(a); await bisher(b); },
    },
    pflegeDeps: { ...vertragspflegeDeps, ledger, umsatzRepo, zuordnungRepo },
    beruehrt: buchungen,
    betroffen(ids) { for (const id of ids) merken(id); },
    meldung,
  };
}

/**
 * Führt einen Schreibweg mit einer frischen Mitschrift aus und hängt seine Änderungsmeldung
 * an das Versprechen, das er zurückgibt (`aenderungen.ts`, `meldungZu`). Jeder Weg, der
 * Buchungen ändern kann, läuft hier hindurch; das Versprechen geht unverändert an den
 * Aufrufer, damit die Tür und der Server die Meldung daran finden.
 */
function gemeldet<T>(schreiben: (m: Mitschrift) => Promise<T>): Promise<T> {
  const meldung = new Aenderungsmitschrift(GEZIELT_HOECHSTENS);
  const m = mitschreiben(meldung);
  let fertig: () => void = () => undefined;
  const ende = new Promise<void>((r) => { fertig = r; });
  // Auch nach einem Fehler: was bis dahin geschah, steht in der Mitschrift.
  const versprechen = (async () => schreiben(m))().finally(() => fertig());
  return gemeldetVermerken(versprechen, ende.then(() => meldung.meldung(kontenVon)));
}

/** Die Konten zu Buchungen, die es (noch) gibt. */
async function kontenVon(ids: readonly string[]): Promise<ReadonlyMap<string, string>> {
  return new Map((await sqliteLedgerRepository.nachIds(ids)).map((b) => [b.id, b.kontoId]));
}

/**
 * Schreibt, und pflegt danach nur die Buchungen, die der Weg berührt hat
 * (`buchungenPflegen`) — für jeden Schreibweg, der nur einzelne Buchungen ändert.
 *
 * Warum gezielt: der volle Lauf liest den ganzen Bestand und gleicht jede Buchung ab, und
 * im Server-Betrieb liest er kalt, weil ein Schreiben den Lesespeicher leert. Das Speichern
 * EINER Buchung wartete damit auf einen Lauf über alle. Gezielt ist dasselbe Ergebnis, weil
 * die Zuordnung einer Buchung an keiner anderen hängt (Begründung an `buchungenPflegen`,
 * Beweis gegen den vollen Lauf in `vertragspflegeGezielt.test.ts`). Über
 * `GEZIELT_HOECHSTENS` Buchungen (ein grosser Stapel aus dem Eingang) läuft er voll.
 *
 * Scheitert das Schreiben, wird trotzdem gepflegt, was es bis dahin berührt hat, und der
 * Fehler geht weiter. Anders als beim vollen Weg holt ein späterer gezielter Lauf eine
 * halb geschriebene Buchung nicht mit, wenn er sie nicht selbst berührt.
 */
function danachGezieltPflegen<T>(schreiben: (m: Mitschrift) => Promise<T>): Promise<T> {
  return gemeldet(async (m) => {
    let ergebnis: T;
    try {
      ergebnis = await schreiben(m);
    } catch (fehler) {
      // Der Fehler des Schreibens ist die Auskunft; einer der Pflege danach verdeckte sie.
      await betroffenePflegen(m).catch(() => undefined);
      throw fehler;
    }
    await betroffenePflegen(m);
    return ergebnis;
  });
}

async function betroffenePflegen(m: Mitschrift): Promise<void> {
  if (m.beruehrt.size > GEZIELT_HOECHSTENS) {
    // Der volle Lauf zieht auch fehlende Erkennungsregeln nach.
    m.meldung.bereich("vertraege");
    await vertraegePflegen(m.pflegeDeps);
  } else await buchungenPflegen(m.pflegeDeps, [...m.beruehrt]);
}

/** Die Verträge samt abgeleiteten Terminen, Zahlungen und Kennzahlen. */
export function vertraege(heute: string): Promise<Vertragssicht> {
  return vertraegeLaden(VERTRAG_DEPS, heute);
}

/** Eine Seite der Zahlungen eines Vertrags — die Liste unter seiner Zeile. */
export function vertragszahlungen(vertragId: string, seite: Seitenwahl): Promise<Vertragszahlungen> {
  return vertragszahlungenLaden(VERTRAG_DEPS, vertragId, seite);
}

/** Eine Seite der Buchungen, die zu einem Vertrag gehören könnten — „Könnte dazugehören". */
export function zuordnungsvorschlaege(vertragId: string, seite: Seitenwahl): Promise<Zuordnungsvorschlaege> {
  return zuordnungsvorschlaegeLaden(VERTRAG_DEPS, vertragId, seite);
}

/**
 * Was eine Erkennungsregel im Bestand trifft, die gerade im Dialog steht — gegen alle
 * Zahlungsspuren, zurück kommen nur die jüngsten Treffer mit der Zahl aller.
 */
export function erkennungsprobe(regel: Vertragserkennung | null): Promise<Erkennungsprobe> {
  return erkennungsprobeLaden(VERTRAG_DEPS, regel);
}

/** Was die Handzuordnungen eines Vertrags für seine Merkmalsliste hergeben. */
export function merkmalsvorschlag(vertragId: string): Promise<Merkmalsvorschlag> {
  return merkmalsvorschlagLaden(VERTRAG_DEPS, vertragId);
}

/** Die Zuordnungsseite, die beim Anlegen/Ändern eines Vertrags mitgezogen wird — über die Mitschrift. */
const vertragZuordnung = (m: Mitschrift) => ({
  erkennungRepo: sqliteVertragserkennungRepository,
  zuordnungRepo: m.zuordnungRepo,
});

export function vertragAnlegen(eingabe: VertragEingabe) {
  return danachPflegen((m) => vertragAnlegenUseCase(sqliteVertragRepository, eingabe, vertragZuordnung(m)));
}

export function vertragAktualisieren(id: string, eingabe: VertragEingabe, heute: string) {
  return danachPflegen((m) => vertragAktualisierenUseCase(sqliteVertragRepository, id, eingabe, vertragZuordnung(m), heute));
}

export function vertragLoeschen(id: string) {
  return danachPflegen((m) => vertragLoeschenUseCase(sqliteVertragRepository, id, vertragZuordnung(m)));
}

// Die Verträge der neuen Oberfläche: je Seite EIN Aufruf (`application/vertraege/vertragsseiten.ts`).

/** Verträge, Stand: was diesen Monat noch abgeht und was schon abging, Termine und Vorschläge. */
export function vertragsstand(heute: string): Promise<Vertragsstand> {
  return vertragsstandLaden(VERTRAG_DEPS, heute);
}

/** Verträge, Details: was ein Jahr gekostet hat und noch kosten wird, je Monat. */
export function vertragsjahr(jahr: number, heute: string): Promise<Vertragsjahr> {
  return vertragsjahrLaden(VERTRAG_DEPS, jahr, heute);
}

/** Verträge, Details: die Zahlungen eines Monats („YYYY-MM"). */
export function vertragsmonat(monat: string, heute: string): Promise<readonly Vertragsposten[]> {
  return vertragsmonatLaden(VERTRAG_DEPS, monat, heute);
}

/** Verträge, Details: alle Verträge mit Turnus, letzter und nächster Buchung. */
export function vertragsuebersicht(heute: string): Promise<readonly Vertragskurz[]> {
  return vertragsuebersichtLaden(VERTRAG_DEPS, heute);
}

/** Ein Vertrag mit seinen Buchungen (seitenweise) und seinem Verlauf; `null`, wenn er weg ist. */
export function vertragsblatt(vertragId: string, seite: Seitenwahl, heute: string): Promise<Vertragsblatt | null> {
  return vertragsblattLaden(VERTRAG_DEPS, vertragId, seite, heute);
}

/** Was das Formular „Neuer Vertrag" anbietet: Konten und Namen. */
export function vertragswahl(heute: string): Promise<Vertragswahl> {
  return vertragswahlLaden(VERTRAG_DEPS, heute);
}

/** Was die Buchungen über eine Zahlung sagen: Betrag, Turnus, nächster Tag, Konto, Kategorie. */
export function vertragsannahme(name: string, schluessel: string | null, heute: string): Promise<Vertragsannahme> {
  return vertragsannahmeLaden(VERTRAG_DEPS, name, schluessel, heute);
}

/** Einen Vertrag anlegen; gibt die Kennung zurück. */
export function vertragErstellen(neu: NeuerVertrag, heute: string): Promise<string> {
  return danachPflegen((m) => vertragErstellenUseCase({ ...VERTRAG_DEPS, zuordnung: vertragZuordnung(m) }, neu, heute));
}

/** Einen Vertrag ändern oder beenden; was nicht genannt ist, bleibt. */
export function vertragAendern(vertragId: string, aenderung: Vertragsaenderung, heute: string): Promise<void> {
  return danachPflegen(() => vertragAendernUseCase(VERTRAG_DEPS, vertragId, aenderung, heute));
}

/** Woran die App die Buchungen dieses Vertrags erkennt. */
export function vertragsregel(vertragId: string): Promise<Vertragsregel> {
  return vertragsregelLaden(VERTRAG_DEPS, vertragId);
}

/** Merkmale oder Grenzen ändern; die Buchungen ordnet die App danach neu zu, ausser den von Hand zugeordneten. */
export function vertragsregelAendern(vertragId: string, aenderung: Regelaenderung): Promise<void> {
  return danachPflegen(() => vertragsregelAendernUseCase(VERTRAG_DEPS, vertragId, aenderung));
}

export function vertragsvorschlagIgnorieren(schluessel: string) {
  return vertragsvorschlagIgnorierenUseCase(sqliteEinstellungenRepository, schluessel);
}

/**
 * Die Kategorie des Vertrags auf seine zugeordneten Zahlungen schreiben — rückwirkend.
 *
 * Läuft NUR, wenn jemand den Haken in der Maske setzt; warum, steht im Kopf des
 * Use-Cases. Gehört hinter den Abgleich: vorher gibt es die Zuordnungen nicht, die es
 * auswertet.
 */
export function vertragskategorieUebertragen(vertragId: string) {
  return gemeldet((m) => vertragskategorieUebertragenUseCase(
    {
      ledger: m.ledger,
      zuordnungRepo: m.zuordnungRepo,
      vertragRepo: sqliteVertragRepository,
      kategorieRepo: sqliteKategorieRepository,
    },
    vertragId,
  ));
}

/**
 * Die Verträge als blosse Liste — für Auswahlfelder.
 *
 * Nicht `vertraege(heute)`: das ist die ganze Sicht mit Kennzahlen, Fälligkeiten und
 * Kündigungsterminen. Wer nur Namen in ein Auswahlfeld schreiben will, soll dafür nicht
 * den halben Bereich rechnen lassen.
 */
export function vertragsliste() {
  return sqliteVertragRepository.alle();
}

/** Alle Erkennungsregeln — je Vertrag eine. */
export function vertragserkennungen() {
  return sqliteVertragserkennungRepository.alle();
}

export function vertragserkennungSpeichern(regel: Parameters<typeof sqliteVertragserkennungRepository.speichern>[0]) {
  return danachPflegen(() => sqliteVertragserkennungRepository.speichern(regel));
}


// --- Import ----------------------------------------------------------------

/**
 * Die Kategorisierungs-Kette: Umbuchung → Vertrag → Modell.
 *
 * Einmal vor einem Lauf geladen, nicht je Zeile — der Bestand ändert sich währenddessen
 * nicht, und ein Import über tausende Zeilen soll nicht tausendmal dasselbe holen.
 *
 * Nicht mehr exportiert (seit 2026-12-07): die Review-Inbox holte damit die Quellen samt
 * Modell, um die Begründung eines Vorschlags selbst zu rechnen. Die kommt jetzt fertig mit
 * der Zeile (`inbox`); gebraucht wird die Kette nur noch hier im Prozess, beim Bankabruf.
 */
function kategorisierung() {
  return kategorisierungsquellen({
    kategorieRepo: sqliteKategorieRepository,
    vertragRepo: sqliteVertragRepository,
    erkennungRepo: sqliteVertragserkennungRepository,
    klassifikatorRepo: sqliteKlassifikatorRepository,
    merkmalRepo: sqliteMerkmalskonfigurationRepository,
  });
}

/** Einen Dateiimport übernehmen — mit Dedup, Kategorie-Vorschlag und Review-Inbox. */
export function importUebernehmen(auftrag: UebernahmeEingabe): Promise<UebernahmeErgebnis> {
  // Gepflegt wird auch hier, obwohl der Import nichts bucht: ein neuer Beleg kann an eine
  // Buchung gehen, die es schon gibt (mehrere Belege je Zahlung), und bringt dann einen
  // Empfänger mit, an dem eine Regel greift.
  return danachPflegen(() => importUebernehmenUseCase(auftrag, {
    // Die Quellen der Kategorisierungs-Kette, dieselben wie beim Training (unten).
    ...KETTE,
    kontoRepo: sqliteZahlungskontoRepository,
    umsatzRepo: sqliteUmsatzRepository,
    laufRepo: sqliteImportLaufRepository,
    id: () => crypto.randomUUID(),
  }));
}

const INBOX_DEPS = { umsatzRepo: sqliteUmsatzRepository, laufRepo: sqliteImportLaufRepository };

/**
 * Eine Seite der Review-Inbox: was ein Dateiimport brachte und noch offen ist, gefiltert über
 * die ganze Inbox, mit Dublettenverdacht und der Begründung eines Vorschlags je Zeile.
 */
export function inbox(filter: Inboxfilter, seite: Seitenwahl): Promise<Inboxseite> {
  return inboxLaden({ ...INBOX_DEPS, kette: KETTE }, filter, seite);
}

/** Die weggelegten Zeilen aus Dateiimporten, jüngste zuerst — eine Seite davon. Der Rückweg. */
export function weggelegte(seite: Seitenwahl): Promise<Weggelegtseite> {
  return weggelegteLaden(INBOX_DEPS, seite);
}

/**
 * Bucht, was in der Inbox eine Kategorie trägt — die ganze Inbox, nicht nur die geladenen
 * Seiten. Derselbe Weg wie `umsaetzeBuchen`; welche Zeilen dazugehören, entscheidet die
 * Inbox selbst (`inboxzeilen`).
 */
export function inboxVerbuchen() {
  return danachGezieltPflegen(async (m) => umsaetzeBuchenMit(m, await inboxzeilen(INBOX_DEPS), {}));
}

/** Legt weg, was in der Inbox zum Filter passt und keine Kategorie hat. */
export function inboxRestVerwerfen(filter: Inboxfilter): Promise<number> {
  // Gepflegt wie `umsatzSpeichern`, über das dieser Weg bis 2026-12-07 Zeile für Zeile lief.
  return danachGezieltPflegen((m) => inboxRestVerwerfenUseCase({ ...INBOX_DEPS, umsatzRepo: m.umsatzRepo }, filter));
}

const ENTWURF_DEPS = { ...INBOX_DEPS, kontoRepo: sqliteZahlungskontoRepository, kategorieRepo: sqliteKategorieRepository };

/** Eine Seite dessen, was eine Datei brachte und noch nicht verbucht ist, in der neuen Oberfläche. */
export function entwuerfe(filter: Inboxfilter, seite: Seitenwahl): Promise<Entwurfsseite> {
  return entwuerfeLaden(ENTWURF_DEPS, filter, seite);
}

/** Bucht die genannten Zeilen, soweit sie noch offen sind und eine Kategorie tragen. */
export function entwuerfeVerbuchen(ids: readonly string[]) {
  return danachGezieltPflegen(async (m) => umsaetzeBuchenMit(m, await entwuerfeAuswaehlen(INBOX_DEPS, { ids }), {}));
}

/** Setzt die Kategorie der gemeinten Zeilen (`null`: keine), mit `verbuchen` im selben Zug gebucht. */
export function entwuerfeZuordnen(auswahl: Entwurfsauswahl, kategorieId: string | null, optionen: { readonly verbuchen?: boolean } = {}): Promise<number> {
  return danachGezieltPflegen(async (m) => {
    const zeilen = await entwuerfeZuordnenUseCase({ ...ENTWURF_DEPS, umsatzRepo: m.umsatzRepo }, auswahl, kategorieId);
    if (optionen.verbuchen) await umsaetzeBuchenMit(m, zeilen, {});
    return zeilen.length;
  });
}

/** Legt die gemeinten Zeilen weg; weggelegt ist nicht gelöscht. */
export function entwuerfeWeglegen(auswahl: Entwurfsauswahl): Promise<number> {
  return danachGezieltPflegen((m) => entwuerfeWeglegenUseCase({ ...INBOX_DEPS, umsatzRepo: m.umsatzRepo }, auswahl));
}

/** Holt eine weggelegte Zeile zurück. */
export function entwurfZurueckholen(id: string): Promise<void> {
  return danachGezieltPflegen((m) => entwurfZurueckholenUseCase({ ...INBOX_DEPS, umsatzRepo: m.umsatzRepo }, id));
}

export function umsatzSpeichern(u: Umsatz): Promise<void> {
  // Ein Beleg, der zurückgeholt oder verworfen wird, kann den Empfänger seiner Buchung
  // mitnehmen — dann trifft eine Regel nicht mehr, oder eine andere.
  return danachGezieltPflegen((m) => m.umsatzRepo.speichern(u));
}

export function umsaetzeSammelKategorisieren(
  umsaetze: readonly Umsatz[],
  kategorie: Kategorie | undefined,
) {
  return umsaetzeKategorisierenUseCase(sqliteUmsatzRepository, umsaetze, kategorie);
}

export function umsaetzeSammelVerwerfen(umsaetze: readonly Umsatz[]) {
  return umsaetzeVerwerfenUseCase(sqliteUmsatzRepository, umsaetze);
}

/**
 * Offene Umsätze ins Ledger buchen, Umbuchungen verbinden und die frischen Zahlungen
 * ihren Verträgen zuordnen.
 *
 * `umbuchungenErkennen: false` für den Dialog einer einzelnen Zeile: dort entscheidet
 * gerade jemand selbst über das Gegenbein, und die Automatik käme ihm zuvor — sein
 * Paaren scheiterte danach mit „schon gepaart".
 */
export function umsaetzeBuchen(
  umsaetze: readonly Umsatz[],
  optionen: { readonly umbuchungenErkennen?: boolean } = {},
) {
  // Gezielt über die frischen Buchungen und was das Paaren an Gegenbeinen anfasst; ein
  // Stapel über `GEZIELT_HOECHSTENS` pflegt voll (`danachGezieltPflegen`).
  return danachGezieltPflegen((m) => umsaetzeBuchenMit(m, umsaetze, optionen));
}

async function umsaetzeBuchenMit(
  m: Mitschrift,
  umsaetze: readonly Umsatz[],
  optionen: { readonly umbuchungenErkennen?: boolean },
) {
  const ergebnis = await umsaetzeVerbuchen(umsaetze, {
    ledgerRepo: m.ledger,
    umsatzRepo: m.umsatzRepo,
    id: () => crypto.randomUUID(),
  });
  // Bewusst HIER und nicht in `umsaetzeVerbuchen`: der Use-Case schreibt Fakten ins
  // Ledger, die Zuordnung ist eine Interpretation darüber. Die Umbuchungen zuerst, damit
  // der Abgleich einen Umbuchungsvertrag an der fertigen Umschichtung erkennt.
  if (optionen.umbuchungenErkennen !== false) {
    await umbuchungenErkennen({ umsatzIds: umsaetze.map((u) => u.id) }, {
      ledgerRepo: m.ledger,
      umsatzRepo: m.umsatzRepo,
      kontoRepo: sqliteZahlungskontoRepository,
    });
  }
  return ergebnis;
}


// --- Bankabruf -------------------------------------------------------------

/**
 * Eine Banksitzung: abrufen, verbuchen, den Verträgen zuordnen.
 *
 * Die PIN wird durchgereicht und nirgends gespeichert — sie lebt im State des Dialogs
 * und ist mit dem Schließen weg.
 */
/**
 * Welcher Adapter diesen Zugang bedient.
 *
 * Die einzige Stelle, an der aus der Art eines Zugangs sein Abrufweg wird. Sie steht hier
 * und nicht in der Oberflaeche, weil sonst jeder Aufrufer die Zuordnung selbst kennen
 * muesste — und der naechste sie anders traefe.
 *
 * Ein unbekannter Wert kann hier nicht ankommen: `Zugangsart` ist eine geschlossene
 * Aufzaehlung, und das Repository faengt ab, was in der Spalte sonst noch stehen koennte.
 */
export function abrufAdapterFuer(art: Zugangsart): Abrufadapter {
  return art === "hanseatic" ? hanseaticAbruf : fintsAbruf;
}

export async function bankAbrufen(
  zugang: Bankzugang,
  pin: string,
  // Der Typ aus dem Port, nicht eine eigene Schreibweise davon: die hier ausgeschriebene
  // Ein-Parameter-Fassung nahm den Aufrufern still den zweiten weg (das Rückzugssignal
  // bei decoupled), und der Adapter reichte ihn dann ins Leere.
  frageTan: TanFrager,
  heute: string,
  rueckgriffTage?: number,
): Promise<Abrufergebnis> {
  return bankAbrufenMit(abrufAdapterFuer(zugang.art), zugang, pin, frageTan, heute, rueckgriffTage);
}

/**
 * Derselbe Abruf mit einem Adapter, den der Aufrufer bestimmt.
 *
 * Der Server ruft ihn mit seinem eigenen FinTS-Adapter (Produktnummer aus der Verwaltung,
 * Endpunkt gegen die DK-Liste geprüft) statt mit dem der Desktop-App, der seine Nummer zur
 * Bauzeit trägt. Die Verdrahtung der Repositories ist dieselbe — es gibt EINEN Abruf, nur
 * einen anderen Zugang zur Bank.
 */
export async function bankAbrufenMit(
  adapter: Abrufadapter,
  zugang: Bankzugang,
  pin: string,
  frageTan: TanFrager,
  heute: string,
  rueckgriffTage?: number,
): Promise<Abrufergebnis> {
  return abrufAusfuehren(zugang, pin, frageTan, {
    adapter,
    zugangRepo: sqliteBankzugangRepository,
    zuordnungRepo: sqliteKontozuordnungRepository,
    kontoRepo: sqliteZahlungskontoRepository,
    kategorieRepo: sqliteKategorieRepository,
    ledgerRepo: sqliteLedgerRepository,
    ankerRepo: sqliteKontostandsankerRepository,
    // Die Vormerkungen stehen im zweiten Feld derselben Antwort und kosten keinen eigenen
    // Abruf. Sie werden je Konto ERSETZT, nicht ergänzt — was die Bank nicht mehr meldet,
    // gibt es nicht mehr.
    vormerkungRepo: sqliteVormerkungRepository,
    // Depots werden mitgeholt: sie hängen an keiner Kontozuordnung, weil sie keine Konten
    // sind — jedes, das die Bank freigibt, kommt als Beobachtung in die Wertreihe.
    depotRepo: sqliteDepotRepository,
    // Ein neues Depot zählt zum Vorsorgeziel, wie bisher jedes (`vorsorgezielFuerNeueDepots`).
    vorgabeVorsorgeziel: () => vorsorgezielFuerNeueDepots({ vorsorgeRepo: sqliteVorsorgeRepository }),
    umsatzRepo: sqliteUmsatzRepository,
    laufRepo: sqliteImportLaufRepository,
    // Der Abruf hängt die frisch gebuchten Zeilen selbst an ihre Verträge. Ohne das
    // zählte jede abgerufene Vertragsrate gegen das Budget ihrer Kategorie, bis jemand
    // zufällig einen Verträge-Screen öffnet.
    vertragspflege: vertragspflegeDeps,
    id: () => crypto.randomUUID(),
    // Dieselbe Kette wie beim Dateiimport: Umbuchung → Vertrag → Modell.
    kategorisierung: await kategorisierung(),
    heute,
    rueckgriffTage,
  });
}

/**
 * Einen Bankzugang prüfen (anmelden, Bankparameter und Profil speichern, Salden holen).
 * Im Server-Betrieb geht der Aufruf über die Weiche zum Auftragsclient — er läuft dann auf
 * dem Server, mit dessen PIN und Produktnummer.
 */
export async function bankzugangPruefen(
  zugang: Bankzugang,
  pin: string,
  frageTan: TanFrager,
): Promise<Bankzugangspruefung> {
  return bankzugangPruefenMit(abrufAdapterFuer(zugang.art), zugang, pin, frageTan);
}

/** Die Prüfung mit einem Adapter, den der Aufrufer bestimmt — der Server nimmt seinen eigenen. */
export async function bankzugangPruefenMit(
  adapter: Abrufadapter,
  zugang: Bankzugang,
  pin: string,
  frageTan: TanFrager,
): Promise<Bankzugangspruefung> {
  return bankzugangPruefenUseCase(zugang, pin, frageTan, { adapter, zugangRepo: sqliteBankzugangRepository });
}


// --- Training und Kategorisierungs-Kette -----------------------------------
//
// Hier stehen keine neuen Regeln, nur die Verdrahtung: die Use-Cases gab es schon, der
// Bereich „Training" hat sie sich bisher nur selbst zusammengesteckt (acht Repositories
// in einer Datei).

/** Alle Quellen der Kategorisierungs-Kette — dieselben wie beim Import. */
const KETTE = {
  kategorieRepo: sqliteKategorieRepository,
  vertragRepo: sqliteVertragRepository,
  erkennungRepo: sqliteVertragserkennungRepository,
  klassifikatorRepo: sqliteKlassifikatorRepository,
  merkmalRepo: sqliteMerkmalskonfigurationRepository,
};

const MODELL_DEPS = {
  ledger: sqliteLedgerRepository,
  umsatzRepo: sqliteUmsatzRepository,
  klassifikatorRepo: sqliteKlassifikatorRepository,
};

export function merkmalskonfiguration() {
  return konfigurationLaden(sqliteMerkmalskonfigurationRepository);
}

// Seit 2026-12-07 (Leitung 8) liefert jeder Aufruf der Werkbank, was seine Karte zeigt, und
// nicht das Material dahinter (`application/klassifikator/trainingssichten.ts`).

/** Die Zahlen über das Trainingsmaterial — die Karte „Trainingsdaten". */
export function trainingsdaten(konfiguration: Merkmalskonfiguration): Promise<Materialsicht> {
  return materialsichtLaden(sqliteLedgerRepository, sqliteUmsatzRepository, konfiguration);
}

/** Eine Seite des Wortbestands, gefiltert und sortiert über alle Zeilen — die Karte „Wörter". */
export function wortbestand(filter: Wortfilter, sortierung: Wortsortierung | null, seite: Seitenwahl): Promise<Wortausschnitt> {
  return wortbestandLaden(
    { ledger: sqliteLedgerRepository, umsatzRepo: sqliteUmsatzRepository, merkmalRepo: sqliteMerkmalskonfigurationRepository },
    filter,
    sortierung,
    seite,
  );
}

/** Wie aktuell das gespeicherte Modell ist — ohne seine Gewichte. */
export async function modellStand(konfiguration: Merkmalskonfiguration): Promise<Modellzustandsicht> {
  return modellzustandsicht(await modellzustand({ ...MODELL_DEPS, konfiguration }));
}

/**
 * Die Prüfung des jüngsten Trainings, im Prozess gehalten und nicht gespeichert
 * (`Pruefbefund`): aus ihr kommen die Zeilen hinter einem Verwechslungspaar. Im
 * Server-Betrieb liegt sie im Prozess des Servers, für jedes Gerät dieselbe.
 */
let juengstePruefung: Pruefbefund | null = null;

/** Trainiert neu; zurück kommt, was die Karte zeigt — Matrix und Paare fertig, ohne Material. */
export async function modellTrainieren(konfiguration: Merkmalskonfiguration): Promise<Trainingssicht> {
  const laufId = crypto.randomUUID();
  const ergebnis = await klassifikatorTrainieren({
    ...MODELL_DEPS,
    laufRepo: sqliteTrainingslaufRepository,
    neueId: () => laufId,
    konfiguration,
    jetzt: () => new Date().toISOString(),
  });
  juengstePruefung = pruefbefund(ergebnis, laufId);
  return trainingssicht(ergebnis, laufId);
}

/** Die Zeilen hinter einem Verwechslungspaar des Laufs `laufId`, seitenweise. */
export async function verwechslungszeilen(
  laufId: string,
  paar: { tatsaechlich: string; vorhergesagt: string },
  seite: Seitenwahl,
): Promise<Verwechslungszeilen> {
  return verwechslungszeilenAus(juengstePruefung, laufId, paar, seite);
}

/** Die aufgezeichneten Trainingsläufe, neuester zuerst — ohne die Vorhersagen je Prüfzeile. */
export async function laufhistorie(): Promise<Laufzeile[]> {
  return laufzeilen(await trainingslaeufe({ laufRepo: sqliteTrainingslaufRepository }));
}

export function merkmalswirkung(konfiguration: Merkmalskonfiguration) {
  return wirkungMessen({
    ledger: sqliteLedgerRepository,
    umsatzRepo: sqliteUmsatzRepository,
    konfiguration,
  });
}

export function herkunftUmschalten(h: Merkmalsherkunft, aktiv: boolean) {
  return herkunftSchalten(sqliteMerkmalskonfigurationRepository, h, aktiv);
}

export function wortSperren(wort: string, herkuenfte?: readonly Merkmalsherkunft[]) {
  return wortAusschliessen(sqliteMerkmalskonfigurationRepository, wort, herkuenfte);
}

export function wortFreigeben(wort: string) {
  return wortZulassen(sqliteMerkmalskonfigurationRepository, wort);
}

export function grundausstattungZurueck() {
  return grundausstattungHerstellen(sqliteMerkmalskonfigurationRepository);
}

/** Was ein rückwirkender Abgleich ändern würde — zusammengefasst, samt Kennung des Plans. */
export async function kategorieAbgleichVorschau(): Promise<Abgleichsvorschau> {
  return abgleichsvorschau(await abgleichVorschau(sqliteLedgerRepository, sqliteUmsatzRepository, KETTE));
}

/** Schreibt den Plan, den die Vorschau mit dieser Kennung zeigte — oder nichts, wenn er sich geändert hat. */
export function kategorieAbgleichAnwenden(kennung: string): Promise<number> {
  return gemeldet((m) => abgleichUebernehmen(m.ledger, m.umsatzRepo, KETTE, kennung));
}

/** Was das Modell an EINER Buchung sieht — die Antwort auf „warum diese Kategorie?". */
export function merkmaleZuBuchung(
  quelle: { gegenpartei: string; verwendungszweck: string; betrag?: number; kategorieId?: string },
): Promise<Merkmalsansicht> {
  return merkmalsansicht(
    {
      ledger: sqliteLedgerRepository,
      umsatzRepo: sqliteUmsatzRepository,
      klassifikatorRepo: sqliteKlassifikatorRepository,
      merkmalRepo: sqliteMerkmalskonfigurationRepository,
    },
    quelle,
  );
}


// --- Konten ----------------------------------------------------------------

const KONTEN_DEPS = {
  kontoRepo: sqliteZahlungskontoRepository,
  ledger: sqliteLedgerRepository,
  kategorieRepo: sqliteKategorieRepository,
  umsatzRepo: sqliteUmsatzRepository,
  laufRepo: sqliteImportLaufRepository,
  freigabeRepo: sqliteDublettenfreigabeRepository,
  ankerRepo: sqliteKontostandsankerRepository,
  // Damit der Auszug zeigt, was die Bank schon kennt und noch nicht gebucht hat.
  vormerkungRepo: sqliteVormerkungRepository,
  kontozuordnungen: () => sqliteKontozuordnungRepository.alle(),
  // Damit ein Depot-Konto seinen Bestand zeigt statt einer leeren Buchungsliste.
  depotRepo: sqliteDepotRepository,
  // Damit eine Vertragszahlung im Auszug als solche zu erkennen ist.
  zuordnungRepo: sqliteVertragszuordnungRepository,
  vertragRepo: sqliteVertragRepository,
  // Damit jede Zeile sagt, was sie kaufmännisch ist — ohne Budgets hiesse alles „ungeplant".
  budgetRepo: sqliteBudgetRepository,
  ruecklagenRepo: sqliteRuecklagenRepository,
  ruecklagenzuordnungRepo: sqliteRuecklagenzuordnungRepository,
};

/** Die Kontoliste mit Stand und Abgleich — was der Kontoauszug beim Öffnen und nach jeder Änderung zeigt. */
export function konten(): Promise<Kontensicht> {
  return kontenLaden(KONTEN_DEPS);
}

/** Vormerkungen und Depot des gewählten Kontos — was der Kontoauszug über die Liste hinaus zeigt. */
export function kontodetail(kontoId: string): Promise<Kontodetail | null> {
  return kontodetailLaden(KONTEN_DEPS, kontoId);
}

// Die Seiten der neuen Oberfläche: je Seite EIN Aufruf mit genau dem, was dort steht.

const FREI_DEPS = {
  ...BUDGET_DEPS,
  kontoRepo: sqliteZahlungskontoRepository,
  regelRepo: sqliteZahlungsregelRepository,
  vormerkungRepo: sqliteVormerkungRepository,
  erkennungRepo: sqliteVertragserkennungRepository,
  // Damit ein Depot seinen Wert zeigt statt des gebuchten Stands.
  depotRepo: sqliteDepotRepository,
  kontozuordnungen: () => sqliteKontozuordnungRepository.alle(),
};

const AUFGABEN_DEPS = {
  ledger: sqliteLedgerRepository,
  umsatzRepo: sqliteUmsatzRepository,
  laufRepo: sqliteImportLaufRepository,
  freigabeRepo: sqliteDublettenfreigabeRepository,
  kontoRepo: sqliteZahlungskontoRepository,
  kategorieRepo: sqliteKategorieRepository,
};

/** Übersicht, Stand: was frei ist, zuletzt gebucht, was noch kommt, Konten, monatliche Budgets, Zahl der Aufgaben. */
export function uebersichtsstand(heute: string): Promise<Uebersichtsstand> {
  return uebersichtsstandLaden({ ...FREI_DEPS, ...AUFGABEN_DEPS }, heute);
}

/** Alles, was bis zum Ende des nächsten Monats noch kommt: eine Seite, die Summen über alle Zeilen. */
export function kommtNoch(seite: Seitenwahl, heute: string): Promise<KommtNochSeite> {
  return kommtNochLaden({ ...FREI_DEPS, umsatzRepo: sqliteUmsatzRepository }, seite, heute);
}

/** Übersicht, Details: der laufende Monat je Zeile, gebucht, noch erwartet und am Ende. */
export function monatsplan(heute: string): Promise<Monatsplanung> {
  return monatsplanLaden({ ...FREI_DEPS, vorsorge: VORSORGE_DEPS }, heute);
}

/** Konto, Stand: ein Konto mit jedem Abzug, dazu die Auswahl aller Konten. `null`: das erste. */
export function kontostand(kontoId: string | null, heute: string): Promise<Kontostandsicht> {
  return kontostandLaden(FREI_DEPS, kontoId, heute);
}

/** Konto, Buchungen eines Monats („YYYY-MM"): eine Seite, mit Stand am Anfang und am Ende. */
export function kontomonat(
  kontoId: string,
  monat: string,
  filter: Monatsfilter,
  seite: Seitenwahl,
  heute: string,
): Promise<Kontomonat | null> {
  return kontomonatLaden(KONTEN_DEPS, kontoId, monat, filter, seite, heute);
}

/** Konto, Buchungen: was zur Suche passt, über alle Monate; eine Seite. */
export function kontosuche(kontoId: string, filter: Monatsfilter, seite: Seitenwahl): Promise<Kontofunde | null> {
  return kontosucheLaden(KONTEN_DEPS, kontoId, filter, seite);
}

/** Konto, die nächsten Wochen — erst, wenn jemand sie aufklappt. */
export function kontowochen(kontoId: string, heute: string): Promise<Kontoausblick | null> {
  return kontowochenLaden(ANALYSE_DEPS, kontoId, heute);
}

/** Analyse, Ausgaben: ein Monat („YYYY-MM") je oberster Kategorie gegen den Schnitt der Monate davor. */
export function ausgabenmonat(monat: string, heute: string): Promise<Ausgabenmonat> {
  return ausgabenmonatLaden(ANALYSE_DEPS, monat, heute);
}

/** Eine Kategorie samt allem darunter, mit einer Seite ihrer Buchungen des Monats. `null`: ohne Kategorie. */
export function ausgabenblatt(kategorieId: string | null, monat: string, seite: Seitenwahl, heute: string): Promise<Ausgabenblatt | null> {
  return ausgabenblattLaden(ANALYSE_DEPS, kategorieId, monat, seite, heute);
}

/** Was in einem Monat weder ein Vertrag noch ein Budget noch eine Rücklage trug, je Kategorie. */
export function ohneBudget(monat: string, heute: string): Promise<OhneBudget> {
  return ohneBudgetLaden(ANALYSE_DEPS, monat, heute);
}

/** Die Buchungen dahinter, eine Seite. `null`: ohne Kategorie. */
export function ohneBudgetBlatt(kategorieId: string | null, monat: string, seite: Seitenwahl, heute: string): Promise<OhneBudgetBlatt | null> {
  return ohneBudgetBlattLaden(ANALYSE_DEPS, kategorieId, monat, seite, heute);
}

/** Analyse, Verlauf: eingenommen, gekostet und übrig je abgeschlossenem Monat oder je Jahr. */
export function ausgabenverlauf(spanne: Verlaufsspanne, heute: string): Promise<Ausgabenverlauf> {
  return verlaufLaden({ ...FREI_DEPS, vorsorge: VORSORGE_DEPS }, spanne, heute);
}

/** Analyse, Ausblick: das Geld je Woche, auf einem Konto oder (`null`) auf allen für den Alltag. */
export function geldausblick(kontoId: string | null, heute: string): Promise<Geldausblick> {
  return geldausblickLaden(ANALYSE_DEPS, kontoId, heute);
}

/** Zu erledigen: Buchungen zum Ansehen (seitenweise) und Doppelte. */
export function aufgaben(seite: Seitenwahl): Promise<Aufgabensicht> {
  return aufgabenLaden(AUFGABEN_DEPS, seite);
}

/** Eine Buchung mit Budget, Vertrag und weiteren vom selben Empfänger; `null`, wenn sie weg ist. */
export function buchungsblatt(istId: string, heute: string): Promise<Buchungsblatt | null> {
  return buchungsblattLaden({ ...BUDGETZEILEN_DEPS, freigabeRepo: sqliteDublettenfreigabeRepository }, istId, heute);
}

/** Das Gebuchte eines Kontos, neueste zuerst, gefiltert über das ganze Register — eine Seite davon. */
export function kontoauszug(
  kontoId: string,
  filter: Registerfilter,
  seite: Seitenwahl,
  heute: string,
): Promise<Kontoauszugsseite | null> {
  return kontoauszugLaden(KONTEN_DEPS, kontoId, filter, seite, heute);
}

/**
 * Bestimmte Zeilen des Kontoauszugs unter dem Filter des Bildschirms, gerechnet wie eine
 * Seite, samt dem Kopf der Liste — nach einer Änderung, die nur diese Zeilen betrifft, statt
 * Kontoliste und Seiten neu zu holen.
 */
export function kontoauszugzeilen(
  kontoId: string,
  istIds: readonly string[],
  filter: Registerfilter,
  heute: string,
): Promise<Kontoauszugszeilen | null> {
  return kontoauszugzeilenLaden(KONTEN_DEPS, kontoId, istIds, filter, heute);
}

/** Die beiden Seiten eines Dublettenverdachts, wenn jemand ihn öffnet. */
export function dublettenvergleich(istId: string): Promise<Dublettenvergleich | null> {
  return dublettenvergleichLaden(KONTEN_DEPS, istId);
}

/**
 * Alle Buchungen samt Belegen, für die Werkzeuge unter `/mcp`, die im Prozess des Servers
 * laufen. Nicht über die Leitung (`leitung/aufrufe.ts`) und nicht für die Oberfläche
 * (`architektur.test.ts`): eine Antwort über den ganzen Bestand ist genau das, was die
 * Regel „Die Oberfläche zeigt nur an" abgebaut hat.
 */
export function buchungsbestand(): Promise<Buchungsbestand> {
  return buchungsbestandLaden(KONTEN_DEPS);
}

const ANKER_DEPS = {
  kontoRepo: sqliteZahlungskontoRepository,
  ledger: sqliteLedgerRepository,
  ankerRepo: sqliteKontostandsankerRepository,
};

/** Kassensturz: den Stand eines Kontos zu einem Stichtag festhalten. */
export function kontostandFesthalten(eingabe: { kontoId: string; datum: string; betrag: number }) {
  return kontostandFesthaltenUseCase(ANKER_DEPS, eingabe);
}

/** Den Anfangsbestand einmalig auf den jüngsten Anker ausrichten. */
export function anfangsbestandAbgleichen(kontoId: string) {
  // Der Anfangsbestand trägt jeden laufenden Saldo des Kontos — die ganze Liste verschiebt sich.
  return gemeldet(async (m) => {
    const ergebnis = await anfangsbestandAbgleichenUseCase(ANKER_DEPS, kontoId);
    m.meldung.konto(kontoId, "lage");
    return ergebnis;
  });
}

/** „Diese beiden sind NICHT dasselbe" — und der Weg zurück. */
export function dublettenFreigeben(umsatzA: string, umsatzB: string) {
  return gemeldet((m) => dublettenFreigebenUseCase(m.freigabeRepo, umsatzA, umsatzB));
}

export function dublettenFreigabeAufheben(umsatzA: string, umsatzB: string) {
  return gemeldet((m) => dublettenFreigabeAufhebenUseCase(m.freigabeRepo, umsatzA, umsatzB));
}

export function umbuchungErfassen(eingabe: Parameters<typeof umbuchungErfassenUseCase>[1]) {
  return danachGezieltPflegen((m) => umbuchungErfassenUseCase(m.ledger, eingabe));
}



export function buchungenSammelbearbeiten(
  buchungen: readonly IstBuchung[],
  aenderung: SammelAenderung,
  kategorien: readonly Kategorie[],
) {
  return gemeldet((m) => buchungenSammelbearbeitenUseCase(m.ledger, buchungen, aenderung, kategorien));
}

/** Ordnet Buchungen einer Kategorie zu (`null`: keiner) und hakt sie ab: alle oder keine. */
export function kategorieSetzen(istbuchungIds: readonly string[], kategorieId: string | null) {
  return gemeldet((m) => kategorieSetzenUseCase({ ledger: m.ledger, kategorieRepo: sqliteKategorieRepository }, istbuchungIds, kategorieId));
}

export function buchungenLoeschen(
  buchungen: readonly IstBuchung[],
  gesperrteIds: ReadonlySet<string>,
) {
  return danachGezieltPflegen((m) => buchungenLoeschenUseCase(
    m.ledger, buchungen, gesperrteIds, m.umsatzRepo,
  ));
}


// --- Buchungsdialog --------------------------------------------------------

/**
 * Der Kontoabgleich — unsere Rechnung gegen die Meldungen von Bank und Kassensturz.
 *
 * Eigener Dienst statt eines Ausschnitts aus dem Kontoauszug: der lädt Umsätze, Läufe,
 * Kategorien und Dublettenurteile, weil ein Register das alles braucht. Der Abgleich
 * braucht davon nichts.
 */
export function abgleich() {
  return abgleichLadenUseCase({
    kontoRepo: sqliteZahlungskontoRepository,
    ledger: sqliteLedgerRepository,
    ankerRepo: sqliteKontostandsankerRepository,
    kontozuordnungen: () => sqliteKontozuordnungRepository.alle(),
  });
}

/** Der Abgleich eines Kontos mit seinen jüngsten Stichtagen; `null`, wenn es weg ist. */
export function kontoabgleich(kontoId: string): Promise<Kontoabgleich | null> {
  return kontoabgleichLaden({ ...ANKER_DEPS, kontozuordnungen: () => sqliteKontozuordnungRepository.alle() }, kontoId);
}

const HERKUNFT_DEPS = {
  kontoRepo: sqliteZahlungskontoRepository,
  umsatzRepo: sqliteUmsatzRepository,
  laufRepo: sqliteImportLaufRepository,
  ledger: sqliteLedgerRepository,
};

/** Woher die Zeilen eines Kontos kommen — die Rohdaten, auch die weggelegten, eine Seite davon. */
export function herkunftszeilen(kontoId: string, filter: Herkunftsfilter, seite: Seitenwahl): Promise<Herkunftsseite | null> {
  return herkunftszeilenLaden(HERKUNFT_DEPS, kontoId, filter, seite);
}

/** Die Importe eines Kontos (unter einem Zugang nur seine), mit dem, was jeder brachte — eine Seite davon. */
export function herkunftslaeufe(kontoId: string, zugangId: string | undefined, seite: Seitenwahl): Promise<Laufseite> {
  return herkunftslaeufeLaden(HERKUNFT_DEPS, kontoId, zugangId, seite);
}

/** Jeder Abruf und jede Datei eines Kontos, auch was nichts Neues brachte; eine Seite. */
export function kontolaeufe(kontoId: string, seite: Seitenwahl): Promise<Kontolaeufe> {
  return kontolaeufeLaden(HERKUNFT_DEPS, kontoId, seite);
}

/** Was einer davon brachte, Zeile für Zeile; eine Seite. */
export function kontolauf(kontoId: string, laufId: string, seite: Seitenwahl): Promise<Laufinhalt | null> {
  return kontolaufLaden(HERKUNFT_DEPS, kontoId, laufId, seite);
}

/**
 * Was der Buchungsdialog über EINE Zeile zeigt, samt den Auswahlen der Maske — nicht mehr
 * der ganze Bestand, aus dem er sich die Zeile selbst heraussuchte (seit Leitung 4).
 */
export function buchungsdetail(frage: Buchungsdetailfrage): Promise<Buchungsdetail> {
  return buchungsdetailLaden(BUCHUNGSDETAIL_DEPS, frage);
}

const BUCHUNGSDETAIL_DEPS = {
  kontoRepo: sqliteZahlungskontoRepository,
  kategorieRepo: sqliteKategorieRepository,
  umsatzRepo: sqliteUmsatzRepository,
  laufRepo: sqliteImportLaufRepository,
  ledger: sqliteLedgerRepository,
  vertragRepo: sqliteVertragRepository,
  zuordnungRepo: sqliteVertragszuordnungRepository,
  freigabeRepo: sqliteDublettenfreigabeRepository,
  budgetRepo: sqliteBudgetRepository,
  ruecklagenRepo: sqliteRuecklagenRepository,
  ruecklagenzuordnungRepo: sqliteRuecklagenzuordnungRepository,
  kontozuordnungen: () => sqliteKontozuordnungRepository.alle(),
};

/** Was sich an einer Buchung ändern lässt, und was dafür zur Wahl steht; `null`, wenn sie weg ist. */
export function buchungsbearbeitung(istId: string): Promise<Buchungsbearbeitung | null> {
  return buchungsbearbeitungLaden(BUCHUNGSDETAIL_DEPS, istId);
}

/** Was an einer Buchung geändert wurde, und ob es sich zurücknehmen lässt. */
export function buchungsverlauf(istId: string): Promise<Buchungsverlauf> {
  return buchungsverlaufLaden(
    { ledger: sqliteLedgerRepository, journal: sqliteJournalRepository, kontoRepo: sqliteZahlungskontoRepository, kategorieRepo: sqliteKategorieRepository },
    istId,
  );
}

/** Die Konten, auf denen man von Hand einträgt. */
export function eintragskonten(): Promise<readonly Benannt[]> {
  return eintragskontenLaden(sqliteZahlungskontoRepository, onlineKonten);
}

/** Konten an einer Bank, frisch gelesen: ein Blatt kann seit Minuten offen sein. */
async function onlineKonten(): Promise<ReadonlySet<string>> {
  return new Set((await sqliteKontozuordnungRepository.alle()).map((z) => z.zahlungskontoId));
}

// Die Schreibwege des Buchungsblatts: hinein kommen Kennung und Änderung, gelesen wird frisch.

export function buchungAendern(istId: string, aenderung: Buchungsaenderung): Promise<void> {
  return danachGezieltPflegen((m) => buchungAendernUseCase(
    { ledger: m.ledger, umsatzRepo: m.umsatzRepo, kategorieRepo: sqliteKategorieRepository, kontoRepo: sqliteZahlungskontoRepository, onlineKonten },
    istId,
    aenderung,
  ));
}

export function buchungAufteilen(istId: string, teile: Parameters<typeof buchungAufteilenUseCase>[2]): Promise<void> {
  return danachGezieltPflegen((m) => buchungAufteilenUseCase(m.ledger, istId, teile));
}

export function buchungsaufteilungAufheben(istId: string): Promise<void> {
  return danachGezieltPflegen((m) => buchungsaufteilungAufhebenUseCase(m.ledger, istId));
}

/** Macht aus einer Buchung eine Umbuchung, mit einer vorhandenen oder einer neuen Gegenseite. */
export function buchungUmbuchen(istId: string, mit: Gegenseite): Promise<void> {
  return danachGezieltPflegen((m) => buchungUmbuchenUseCase({ ledger: m.ledger, onlineKonten }, istId, mit));
}

export function umbuchungLoesen(istId: string): Promise<void> {
  return danachGezieltPflegen((m) => umbuchungLoesenUseCase(m.ledger, istId));
}

/** Löscht oder verwirft, je nach Herkunft; `nurDiese` lässt die andere Seite einer Umbuchung stehen. */
export function buchungEntfernen(istId: string, nurDiese?: boolean): Promise<void> {
  return danachGezieltPflegen((m) => buchungEntfernenUseCase({ ledger: m.ledger, umsatzRepo: m.umsatzRepo, laufRepo: sqliteImportLaufRepository }, istId, nurDiese));
}

export function buchungsaenderungenZuruecknehmen(istId: string): Promise<void> {
  return danachGezieltPflegen((m) => buchungsaenderungenZuruecknehmenUseCase(m.ledger, sqliteJournalRepository, istId));
}

/** Wo die Gegenseite eines Entwurfs stecken kann, der eine Umschichtung werden soll. */
export function gegenbeinkandidaten(umsatzId: string, kontoId: string): Promise<Gegenbeinkandidaten> {
  return gegenbeinkandidatenLaden({ ledger: sqliteLedgerRepository, umsatzRepo: sqliteUmsatzRepository }, umsatzId, kontoId);
}

/** Die Gegenbuchungen, die zu einer gebuchten Zeile passen, wenn sie zur Umbuchung wird (S-1). */
export function paarungskandidaten(istId: string): Promise<readonly Paarungskandidat[]> {
  return paarungskandidatenLaden({ ledger: sqliteLedgerRepository, umsatzRepo: sqliteUmsatzRepository }, istId);
}

/** Eine Buchung von Hand anlegen und nachsehen, ob sie das Gegenbein einer Umbuchung ist. */
export function buchungErfassen(eingabe: BuchungEingabe) {
  return danachGezieltPflegen(async (m) => {
    const buchung = await buchungErfassenUseCase(m.ledger, eingabe);
    await umbuchungenErkennen({ buchungIds: [buchung.id] }, {
      ledgerRepo: m.ledger,
      umsatzRepo: m.umsatzRepo,
      kontoRepo: sqliteZahlungskontoRepository,
    });
    // Gepflegt nach dem Paaren: erst als Umschichtung trifft die Buchung einen
    // Umbuchungsvertrag. Das Gegenbein, das dabei seinen Weg bekommt, steht mit in der
    // Mitschrift.
    return buchung;
  });
}

export function buchungBearbeiten(buchung: IstBuchung, eingabe: Parameters<typeof buchungBearbeitenUseCase>[2]) {
  return danachGezieltPflegen((m) => buchungBearbeitenUseCase(m.ledger, buchung, eingabe));
}

export function buchungLoeschen(id: string) {
  return danachGezieltPflegen((m) => buchungLoeschenUseCase(m.ledger, id));
}

/** Setzt den „noch ansehen"-Marker einer Buchung oder nimmt ihn weg. */
export function pruefmarkerSetzen(istbuchungId: string, vorgemerkt: boolean) {
  return gemeldet((m) => pruefmarkerSetzenUseCase(m.ledger, istbuchungId, vorgemerkt));
}

/** Nimmt den Marker von mehreren Buchungen: alle oder keine. */
export function buchungenAbhaken(istbuchungIds: readonly string[]) {
  return gemeldet((m) => buchungenAbhakenUseCase(m.ledger, istbuchungIds));
}

export function umbuchungLoeschen(transferId: string) {
  return danachGezieltPflegen((m) => umbuchungLoeschenUseCase(m.ledger, transferId));
}

/**
 * Verwirft eine Bankzeile: Buchung raus, Umsatz auf „verworfen" — der nächste Abruf holt
 * sie damit nicht zurück. Der Gegenweg zum Löschen einer Datei-Zeile.
 */
export function bankzeileVerwerfen(istbuchungId: string) {
  return danachGezieltPflegen((m) => bankzeileVerwerfenUseCase(
    { ledger: m.ledger, umsatzRepo: m.umsatzRepo },
    istbuchungId,
  ));
}

export function buchungSplitten(buchung: IstBuchung, teile: Parameters<typeof buchungSplittenUseCase>[2]) {
  return danachGezieltPflegen((m) => buchungSplittenUseCase(m.ledger, buchung, teile));
}

export function splitAufheben(buchung: IstBuchung) {
  return danachGezieltPflegen((m) => splitAufhebenUseCase(m.ledger, buchung));
}

export function buchungenPaaren(a: IstBuchung, b: IstBuchung) {
  return danachGezieltPflegen((m) => buchungenPaarenUseCase(m.ledger, a, b));
}

export function gegenbeinErzeugen(buchung: IstBuchung, kontoId: string) {
  return danachGezieltPflegen(async (m) => {
    // Die Online-Konten werden hier frisch geholt und nicht vom Aufrufer mitgegeben: der
    // Dialog kann seit Minuten offen sein, und eine inzwischen angelegte Bankverbindung
    // soll sofort greifen.
    const zuordnungen = await sqliteKontozuordnungRepository.alle();
    return gegenbeinErzeugenUseCase(
      m.ledger,
      buchung,
      kontoId,
      new Set(zuordnungen.map((z) => z.zahlungskontoId)),
    );
  });
}

export function umbuchungsBeinBearbeiten(buchung: IstBuchung, eingabe: Parameters<typeof umbuchungsBeinBearbeitenUseCase>[2]) {
  return danachGezieltPflegen((m) => umbuchungsBeinBearbeitenUseCase(m.ledger, buchung, eingabe));
}

export function vertragZuordnenVonHand(istbuchungId: string, vertragId: string | null) {
  return gemeldet((m) => zuordnungVonHandUseCase(m.zuordnungRepo, istbuchungId, vertragId));
}

/** Dieselbe Entscheidung für viele Buchungen — der zweite Weg ins Belegset. */
export function vertraegeSammelZuordnen(istbuchungIds: readonly string[], ziel: Sammelziel) {
  // Gezielt über genau diese Buchungen: nur `automatik` gibt sie an die Regel zurück, die
  // beiden anderen Ziele machen sie zur Handarbeit, die der Abgleich überspringt.
  return danachGezieltPflegen((m) => {
    m.betroffen(istbuchungIds);
    return zuordnungenVonHandUseCase(m.zuordnungRepo, istbuchungIds, ziel);
  });
}

export function vertragZuordnungZuruecksetzen(istbuchungId: string) {
  return danachGezieltPflegen((m) => {
    m.betroffen([istbuchungId]);
    return zuordnungZuruecksetzenUseCase(m.zuordnungRepo, istbuchungId);
  });
}

export function paarungLoesen(transferId: string) {
  return danachGezieltPflegen((m) => paarungLoesenUseCase(m.ledger, transferId));
}

/** Was mit dieser Buchung geschah — und ob sich etwas davon zurücknehmen lässt. */
export function buchungshistorie(aktuell: IstBuchung) {
  return historieLadenUseCase(sqliteJournalRepository, aktuell);
}

/** Zurück auf den Stand bei der Entstehung. Wirft, wenn der Weg verschlossen ist. */
export function buchungZuruecksetzen(aktuell: IstBuchung) {
  return danachGezieltPflegen((m) => buchungZuruecksetzenUseCase(m.ledger, sqliteJournalRepository, aktuell));
}

// --- Zugang: einrichten, entsperren, sperren ------------------------------------

import {
  mitCodeRetten,
  passphraseWechseln as passphraseWechselnUseCase,
  zugangEinrichten as zugangEinrichtenUseCase,
  type Einrichtung,
  type Rettung,
  type Schluesselwechsel,
  type Wechsel,
  type Zugangsstand,
} from "../application/zugang";
import { tauriZugangPort } from "./persistence/zugang";
import {
  zeitsperreLaden,
  zeitsperreSetzen as zeitsperreSetzenUseCase,
  letztesKontoLaden as letztesKontoLadenUseCase,
  letztesKontoMerken as letztesKontoMerkenUseCase,
} from "../application/einstellungen";

/**
 * Was nach dem Entsperren einmal laufen muss, bevor ein Screen lädt.
 *
 * Steht hier, damit auch der Einstieg (`App.tsx`) kein Repository in die Hand nimmt —
 * er liegt direkt in `src/` und damit ausserhalb jeder Schicht, und genau
 * deshalb hatte ihn der Architekturtest bis 2026-11-10 nicht gesehen.
 *
 * Pflegt danach die Verträge (`danachPflegen`): ein Bestand aus einer Fassung, in der
 * erst das Öffnen der Verträge pflegte, oder einer, den eine Migration geändert hat, ist
 * damit auf Stand, bevor jemand liest. Ebenso der Spielstand, der seine Zuordnungen
 * direkt schreibt.
 */
export function appStarten(): Promise<void> {
  return danachPflegen(() => appBootstrap(sqliteKategorieRepository));
}

export function zugangsstand(): Promise<Zugangsstand> {
  return tauriZugangPort.stand();
}

export function zugangEinrichten(passphrase: string): Promise<Einrichtung> {
  return zugangEinrichtenUseCase(tauriZugangPort, passphrase);
}

export function zugangEntsperren(passphrase: string): Promise<boolean> {
  return tauriZugangPort.entsperren(passphrase);
}

export function zugangMitCode(code: string, neue: string): Promise<Rettung> {
  return mitCodeRetten(tauriZugangPort, code, neue);
}

export function zugangPassphraseWechseln(alte: string, neue: string): Promise<Wechsel> {
  return passphraseWechselnUseCase(tauriZugangPort, alte, neue);
}

export function zugangCodeZeigen(passphrase: string): Promise<string | null> {
  return tauriZugangPort.codeZeigen(passphrase);
}

/** Neuer Datenschlüssel, neuer Code — nur gegen die Passphrase. `null`: sie war falsch. */
export function zugangSchluesselWechseln(passphrase: string): Promise<Schluesselwechsel | null> {
  return tauriZugangPort.schluesselWechseln(passphrase);
}

export function zugangSperren(): Promise<void> {
  return tauriZugangPort.sperren();
}

/**
 * Wo man im Bereich Konten zuletzt war — ein Vorschlag, den die Oberflaeche gegen die
 * vorhandenen Konten prueft (siehe `letztesKontoLaden`).
 */
export function letztesKonto(): Promise<string> {
  return letztesKontoLadenUseCase(sqliteEinstellungenRepository);
}

export function letztesKontoMerken(kontoId: string): Promise<void> {
  return letztesKontoMerkenUseCase(sqliteEinstellungenRepository, kontoId);
}

export function zeitsperre(): Promise<number> {
  return zeitsperreLaden(sqliteEinstellungenRepository);
}

export function zeitsperreSetzen(minuten: number): Promise<void> {
  return zeitsperreSetzenUseCase(sqliteEinstellungenRepository, minuten);
}
