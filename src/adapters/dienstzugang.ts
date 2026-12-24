// Die Tür: der EINE Weg, auf dem die Oberfläche Use-Cases aufruft.
//
// Die Oberfläche importiert nicht mehr aus `dienste.ts`, sondern von hier. Jeder Export von
// `dienste.ts` steht hier mit derselben Signatur noch einmal; ob ein Aufruf dann lokal
// ausgeführt wird oder über die Leitung zum Server geht, entscheidet die Weiche
// (`leitung/weiche.ts`) bei jedem Aufruf. `architektur.test.ts` hält fest, dass die
// Oberfläche `dienste.ts` nicht mehr direkt benutzt, und `dienstzugang.test.ts`, dass diese
// Datei keinen Export von `dienste.ts` auslässt — ein neuer Use-Case ist sonst für die
// Oberfläche unsichtbar, nicht still lokal.
//
// **Warum eine Tür und nicht ein Schalter in jedem Screen:** rund fünfzig Stellen rufen
// Use-Cases auf. Jede, die den Betrieb selbst abfragte, wäre eine, die ihn vergessen kann —
// und ein vergessener Aufruf läse still den falschen Bestand.
//
// Der Server importiert weiter `dienste.ts` direkt: er IST der Bestand, den die Leitung
// anbietet.
//
// **Die Datei liest sich in zwei Teilen.** Zuerst die Tür (für jeden Export eine Zeile),
// dann, was nur die App hat und nie über die Leitung geht: der Anschluss selbst (Adresse,
// Token, Schalter) und der Zustand „nicht erreichbar".

import * as dienste from "./dienste";
import { meldungZu } from "./aenderungen";
import type { Aenderungsmeldung } from "../application";
import { abmelden as leitungAbmelden, anmelden as leitungAnmelden, aufrufen, LeitungFehler } from "./leitung/client";
import {
  passkeyEinrichten,
  passkeyEntsperren,
  passkeySperren,
  passkeyZustand,
  type Anmeldedaten,
  type PasskeyZustand,
} from "./leitung/passkey";
import { verwaltungAufrufen } from "./leitung/verwaltungsclient";
import { dateiHerunterladen } from "./leitung/download";
import type { VerwaltungAgent, VerwaltungExport, VerwaltungGeheimnisse, VerwaltungIch, VerwaltungZeitplan, VerwaltungZugang } from "./leitung/verwaltungsform";
import { weicheBauen, type Betrieb } from "./leitung/weiche";
import { tauriExportZiel } from "./persistence/export";
import { sqliteEinstellungenRepository } from "./persistence/sqliteEinstellungenRepository";
import {
  adresseTesten,
  type Adressbefund,
  serverAbmelden as serverAbmeldenUseCase,
  serverBetriebSchalten as serverBetriebSchaltenUseCase,
  serverFreigabeVermerken,
  serveranschlussLaden,
  serveranschlussSpeichern,
  type Serveranschluss,
} from "../application/serveranschluss";

// --- Welcher Betrieb gilt ---------------------------------------------------

let aktuellerBetrieb: Betrieb = { art: "lokal" };
const stoerungsHoerer = new Set<(fehler: LeitungFehler) => void>();
/**
 * Wer wissen will, was ein Schreibaufruf geändert hat. Angemeldet wird hier genau EIN
 * Baustein (`ui/bausteine/aenderungen.ts`), der an die Bildschirme weiterreicht; er speichert
 * keine Antworten, er verteilt nur Meldungen.
 */
const aenderungsHoerer = new Set<(meldung: Aenderungsmeldung) => void>();

/**
 * Setzt den Betrieb für diese Sitzung. Die App ruft das einmal nach dem Entsperren, mit
 * dem, was im lokalen Bestand steht (`betriebLaden`); ein Fenster im Browser mit Adresse
 * und Token aus einer anderen Quelle.
 */
export function betriebSetzen(betrieb: Betrieb): void {
  aktuellerBetrieb = betrieb;
}

export const betrieb = (): Betrieb => aktuellerBetrieb;

/** Arbeitet die Oberfläche gerade mit dem Server (als Desktop-App oder im Fenster)? */
export const serverBetrieb = (): boolean => aktuellerBetrieb.art !== "lokal";

/**
 * Läuft die Oberfläche als Fenster im Browser, ausgeliefert vom Server? Dann gibt es
 * zusätzlich nicht, was nur die Desktop-App hat (Updater, Passphrase, Karte „Server“).
 */
export const fensterBetrieb = (): boolean => aktuellerBetrieb.art === "fenster";

let vorschau = false;

/** `main.tsx` sagt es einmal beim Start: die Form wird gewählt, nicht erraten (`leitung/form.ts`). */
export function vorschauSetzen(an: boolean): void {
  vorschau = an;
}

/**
 * Läuft die Oberfläche als Vorschau (`npm run vorschau`)? Dort gibt es weder Verschlüsselung
 * noch Sicherungen, Export, Update oder Server; eine Seite, die sie anböte, liefe ins Leere.
 */
export const vorschauBetrieb = (): boolean => vorschau;

/** Die Adresse des Servers im Server-Betrieb, sonst `null` — für die Anzeige. */
export const serverAdresse = (): string | null => (aktuellerBetrieb.art === "lokal" ? null : aktuellerBetrieb.adresse);

/** Meldet sich an, wenn die Leitung versagt (Netz, Anmeldung, Version). Gibt die Abmeldung zurück. */
export function beiLeitungsstoerung(hoerer: (fehler: LeitungFehler) => void): () => void {
  stoerungsHoerer.add(hoerer);
  return () => void stoerungsHoerer.delete(hoerer);
}

/**
 * Meldet sich für die Änderungsmeldungen an: nach jedem gelungenen Schreibaufruf, lokal wie
 * über die Leitung, mit dem, was er geändert hat. Gibt die Abmeldung zurück.
 */
export function beiAenderung(hoerer: (meldung: Aenderungsmeldung) => void): () => void {
  aenderungsHoerer.add(hoerer);
  return () => void aenderungsHoerer.delete(hoerer);
}

export { LeitungFehler } from "./leitung/client";
export { PasskeyFehler } from "./leitung/passkey";
export type { PasskeyZustand } from "./leitung/passkey";
export { VerwaltungFehler } from "./leitung/verwaltungsclient";
export type { VerwaltungAgent, VerwaltungFehlercode, VerwaltungGeheimnisse, VerwaltungIch, VerwaltungZeitplan, VerwaltungZugang, VerwaltungZugangslauf } from "./leitung/verwaltungsform";
export { NichtImServerbetrieb } from "./leitung/serverbetrieb";

const weiche = weicheBauen(() => dienste, {
  betrieb: () => aktuellerBetrieb,
  beiStoerung: (fehler) => stoerungsHoerer.forEach((h) => h(fehler)),
  meldung: meldungZu,
  beiAenderung: (meldung) => aenderungsHoerer.forEach((h) => h(meldung)),
});

// --- Die Tür: jeder Export von dienste.ts ------------------------------------

export const budgetuebersicht = weiche("budgetuebersicht");
export const uebersicht = weiche("uebersicht");
export const budgetmonat = weiche("budgetmonat");
export const budgetverlauf = weiche("budgetverlauf");
export const budgetzeilen = weiche("budgetzeilen");
export const buchungLaden = weiche("buchungLaden");
export const einrichtung = weiche("einrichtung");
export const budgetbereich = weiche("budgetbereich");
export const budgetLoeschen = weiche("budgetLoeschen");
export const budgetBetragLoeschen = weiche("budgetBetragLoeschen");
export const budgetAnlegen = weiche("budgetAnlegen");
export const budgetvorschlagVerwerfen = weiche("budgetvorschlagVerwerfen");
export const einstellungen = weiche("einstellungen");
export const regionSetzen = weiche("regionSetzen");
export const experimente = weiche("experimente");
export const experimentSetzen = weiche("experimentSetzen");
export const konfigurationExport = weiche("konfigurationExport");
export const bestandExport = weiche("bestandExport");
export const konfigurationPlan = weiche("konfigurationPlan");
export const konfigurationImport = weiche("konfigurationImport");
export const aktualisierungSuchen = weiche("aktualisierungSuchen");
export const aktualisierungJetztSuchen = weiche("aktualisierungJetztSuchen");
export const aktualisierungInstallieren = weiche("aktualisierungInstallieren");
export const aktualisierungspruefung = weiche("aktualisierungspruefung");
export const aktualisierungspruefungSetzen = weiche("aktualisierungspruefungSetzen");
export const aktualisierungBeta = weiche("aktualisierungBeta");
export const aktualisierungBetaSetzen = weiche("aktualisierungBetaSetzen");
export const stammdaten = weiche("stammdaten");
export const kategorienliste = weiche("kategorienliste");
export const personAnlegen = weiche("personAnlegen");
export const kontoAnlegen = weiche("kontoAnlegen");
export const kontoAendern = weiche("kontoAendern");
export const kontoangaben = weiche("kontoangaben");
export const bereichskontenLaden = weiche("bereichskontenLaden");
export const bereichskontenSetzen = weiche("bereichskontenSetzen");
export const kategorieAnlegen = weiche("kategorieAnlegen");
export const kategorieAendern = weiche("kategorieAendern");
export const standardkategorienAnlegen = weiche("standardkategorienAnlegen");
export const bankzugaenge = weiche("bankzugaenge");
export const bankzugangSpeichern = weiche("bankzugangSpeichern");
export const bankzugangLoeschen = weiche("bankzugangLoeschen");
export const bankzugangAendern = weiche("bankzugangAendern");
export const bankzugangsseite = weiche("bankzugangsseite");
export const bankkontenwahl = weiche("bankkontenwahl");
export const bankkontenUebernehmen = weiche("bankkontenUebernehmen");
export const umsatzformatSetzen = weiche("umsatzformatSetzen");
export const abrufstand = weiche("abrufstand");
export const sicherungsstand = weiche("sicherungsstand");
export const kontozuordnungen = weiche("kontozuordnungen");
export const kontozuordnungenNachZugang = weiche("kontozuordnungenNachZugang");
export const kontozuordnungSpeichern = weiche("kontozuordnungSpeichern");
export const kontozuordnungLoeschen = weiche("kontozuordnungLoeschen");
export const personLoeschen = weiche("personLoeschen");
export const kategorieLoeschen = weiche("kategorieLoeschen");
export const kontoLoeschen = weiche("kontoLoeschen");
export const kontoStilllegen = weiche("kontoStilllegen");
export const kontoWiederaufnehmen = weiche("kontoWiederaufnehmen");
export const kontoloeschung = weiche("kontoloeschung");
export const kontoVollstaendigLoeschen = weiche("kontoVollstaendigLoeschen");
export const letzterBelegtag = weiche("letzterBelegtag");
export const depots = weiche("depots");
export const vermoegen = weiche("vermoegen");
export const vorsorge = weiche("vorsorge");
export const vorsorgezielFestlegen = weiche("vorsorgezielFestlegen");
export const vorsorgezielLoeschen = weiche("vorsorgezielLoeschen");
export const depotAendern = weiche("depotAendern");
export const vermoegenswertAnlegen = weiche("vermoegenswertAnlegen");
export const vermoegenswertAendern = weiche("vermoegenswertAendern");
export const vermoegenswertFuehren = weiche("vermoegenswertFuehren");
export const vermoegenswertLoeschen = weiche("vermoegenswertLoeschen");
export const wertEintragen = weiche("wertEintragen");
export const wertEntfernen = weiche("wertEntfernen");
export const schuldAnlegen = weiche("schuldAnlegen");
export const schuldAendern = weiche("schuldAendern");
export const schuldFuehren = weiche("schuldFuehren");
export const schuldLoeschen = weiche("schuldLoeschen");
export const restschuldEintragen = weiche("restschuldEintragen");
export const restschuldEntfernen = weiche("restschuldEntfernen");
export const ruecklagen = weiche("ruecklagen");
export const ruecklageVerlauf = weiche("ruecklageVerlauf");
export const ruecklagezeilen = weiche("ruecklagezeilen");
export const abschlussvorschau = weiche("abschlussvorschau");
export const buchungswahl = weiche("buchungswahl");
export const kaufsuche = weiche("kaufsuche");
export const uebertragvorschlaege = weiche("uebertragvorschlaege");
export const uebertragvorschlagVerwerfen = weiche("uebertragvorschlagVerwerfen");
export const kontobelegung = weiche("kontobelegung");
export const geldJeKonto = weiche("geldJeKonto");
export const ruecklageAnlegen = weiche("ruecklageAnlegen");
export const ruecklageAktualisieren = weiche("ruecklageAktualisieren");
export const ruecklageRateLoeschen = weiche("ruecklageRateLoeschen");
export const ruecklageZuordnen = weiche("ruecklageZuordnen");
export const ruecklageAbschliessen = weiche("ruecklageAbschliessen");
export const ruecklageAusbuchen = weiche("ruecklageAusbuchen");
export const ruecklageLoeschen = weiche("ruecklageLoeschen");
export const analysekopf = weiche("analysekopf");
export const analyseverlauf = weiche("analyseverlauf");
export const analysekosten = weiche("analysekosten");
export const analyseaufschluesselung = weiche("analyseaufschluesselung");
export const analysebuchungen = weiche("analysebuchungen");
export const analysekategorien = weiche("analysekategorien");
export const analyseausblick = weiche("analyseausblick");
export const analyseplanrechnung = weiche("analyseplanrechnung");
export const analysebefunde = weiche("analysebefunde");
export const analyseungeplant = weiche("analyseungeplant");
export const analysebericht = weiche("analysebericht");
export const depotentwicklung = weiche("depotentwicklung");
export const vertraege = weiche("vertraege");
export const vertragAnlegen = weiche("vertragAnlegen");
export const vertragAktualisieren = weiche("vertragAktualisieren");
export const vertragLoeschen = weiche("vertragLoeschen");
export const vertragsvorschlagIgnorieren = weiche("vertragsvorschlagIgnorieren");
export const vertragskategorieUebertragen = weiche("vertragskategorieUebertragen");
export const vertragsliste = weiche("vertragsliste");
export const vertragserkennungen = weiche("vertragserkennungen");
export const vertragserkennungSpeichern = weiche("vertragserkennungSpeichern");
export const vertragszahlungen = weiche("vertragszahlungen");
export const zuordnungsvorschlaege = weiche("zuordnungsvorschlaege");
export const erkennungsprobe = weiche("erkennungsprobe");
export const merkmalsvorschlag = weiche("merkmalsvorschlag");
export const importUebernehmen = weiche("importUebernehmen");
export const inbox = weiche("inbox");
export const weggelegte = weiche("weggelegte");
export const inboxVerbuchen = weiche("inboxVerbuchen");
export const inboxRestVerwerfen = weiche("inboxRestVerwerfen");
export const entwuerfe = weiche("entwuerfe");
export const entwuerfeVerbuchen = weiche("entwuerfeVerbuchen");
export const entwuerfeZuordnen = weiche("entwuerfeZuordnen");
export const entwuerfeWeglegen = weiche("entwuerfeWeglegen");
export const entwurfZurueckholen = weiche("entwurfZurueckholen");
export const umsatzSpeichern = weiche("umsatzSpeichern");
export const umsaetzeSammelKategorisieren = weiche("umsaetzeSammelKategorisieren");
export const umsaetzeSammelVerwerfen = weiche("umsaetzeSammelVerwerfen");
export const umsaetzeBuchen = weiche("umsaetzeBuchen");
export const abrufAdapterFuer = weiche("abrufAdapterFuer");
export const bankAbrufen = weiche("bankAbrufen");
export const bankAbrufenMit = weiche("bankAbrufenMit");
export const bankzugangPruefen = weiche("bankzugangPruefen");
export const bankzugangPruefenMit = weiche("bankzugangPruefenMit");
export const merkmalskonfiguration = weiche("merkmalskonfiguration");
export const trainingsdaten = weiche("trainingsdaten");
export const wortbestand = weiche("wortbestand");
export const modellStand = weiche("modellStand");
export const modellTrainieren = weiche("modellTrainieren");
export const verwechslungszeilen = weiche("verwechslungszeilen");
export const laufhistorie = weiche("laufhistorie");
export const merkmalswirkung = weiche("merkmalswirkung");
export const herkunftUmschalten = weiche("herkunftUmschalten");
export const wortSperren = weiche("wortSperren");
export const wortFreigeben = weiche("wortFreigeben");
export const grundausstattungZurueck = weiche("grundausstattungZurueck");
export const kategorieAbgleichVorschau = weiche("kategorieAbgleichVorschau");
export const kategorieAbgleichAnwenden = weiche("kategorieAbgleichAnwenden");
export const merkmaleZuBuchung = weiche("merkmaleZuBuchung");
export const konten = weiche("konten");
export const kontodetail = weiche("kontodetail");
export const uebersichtsstand = weiche("uebersichtsstand");
export const kommtNoch = weiche("kommtNoch");
export const monatsplan = weiche("monatsplan");
export const kontostand = weiche("kontostand");
export const kontomonat = weiche("kontomonat");
export const kontosuche = weiche("kontosuche");
export const kontowochen = weiche("kontowochen");
export const ausgabenmonat = weiche("ausgabenmonat");
export const ausgabenblatt = weiche("ausgabenblatt");
export const ohneBudget = weiche("ohneBudget");
export const ohneBudgetBlatt = weiche("ohneBudgetBlatt");
export const ausgabenverlauf = weiche("ausgabenverlauf");
export const geldausblick = weiche("geldausblick");
export const aufgaben = weiche("aufgaben");
export const buchungsblatt = weiche("buchungsblatt");
export const budgetsstand = weiche("budgetsstand");
export const budgetdetails = weiche("budgetdetails");
export const budgetblatt = weiche("budgetblatt");
export const budgetwahl = weiche("budgetwahl");
export const budgetannahme = weiche("budgetannahme");
export const budgetErstellen = weiche("budgetErstellen");
export const budgetAendern = weiche("budgetAendern");
export const ruecklagenseite = weiche("ruecklagenseite");
export const ruecklagendetails = weiche("ruecklagendetails");
export const ruecklageblatt = weiche("ruecklageblatt");
export const ruecklagenformular = weiche("ruecklagenformular");
export const ruecklageErstellen = weiche("ruecklageErstellen");
export const ruecklageAendern = weiche("ruecklageAendern");
export const ruecklagengeschichte = weiche("ruecklagengeschichte");
export const zuordenbareBuchungen = weiche("zuordenbareBuchungen");
export const ersatzErstellen = weiche("ersatzErstellen");
export const ersatzAendern = weiche("ersatzAendern");
export const ruecklageKategorieAendern = weiche("ruecklageKategorieAendern");
export const ruecklageFormAendern = weiche("ruecklageFormAendern");
export const ruecklageAlsSparziel = weiche("ruecklageAlsSparziel");
export const altruecklageAusbuchen = weiche("altruecklageAusbuchen");
export const vorsorgeueberblick = weiche("vorsorgeueberblick");
export const vorsorgedetails = weiche("vorsorgedetails");
export const vorsorgeAendern = weiche("vorsorgeAendern");
export const vorsorgeAnnahmeLoeschen = weiche("vorsorgeAnnahmeLoeschen");
export const vermoegensstand = weiche("vermoegensstand");
export const vermoegensdetails = weiche("vermoegensdetails");
export const vermoegensverlauf = weiche("vermoegensverlauf");
export const vermoegensblatt = weiche("vermoegensblatt");
export const vermoegenswahl = weiche("vermoegenswahl");
export const depotblatt = weiche("depotblatt");
export const depotverlauf = weiche("depotverlauf");
export const vorsorgewahl = weiche("vorsorgewahl");
export const vermoegenswertErstellen = weiche("vermoegenswertErstellen");
export const vermoegenswertAngabenAendern = weiche("vermoegenswertAngabenAendern");
export const schuldErstellen = weiche("schuldErstellen");
export const schuldAngabenAendern = weiche("schuldAngabenAendern");
export const depotAngabenAendern = weiche("depotAngabenAendern");
export const vorsorgeZaehlt = weiche("vorsorgeZaehlt");
export const vertragsstand = weiche("vertragsstand");
export const vertragsjahr = weiche("vertragsjahr");
export const vertragsmonat = weiche("vertragsmonat");
export const vertragsuebersicht = weiche("vertragsuebersicht");
export const vertragsblatt = weiche("vertragsblatt");
export const vertragswahl = weiche("vertragswahl");
export const vertragsannahme = weiche("vertragsannahme");
export const vertragErstellen = weiche("vertragErstellen");
export const vertragAendern = weiche("vertragAendern");
export const vertragsregel = weiche("vertragsregel");
export const vertragsregelAendern = weiche("vertragsregelAendern");
export const kontoauszug = weiche("kontoauszug");
export const kontoauszugzeilen = weiche("kontoauszugzeilen");
export const dublettenvergleich = weiche("dublettenvergleich");
export const buchungsbestand = weiche("buchungsbestand");
export const kontostandFesthalten = weiche("kontostandFesthalten");
export const anfangsbestandAbgleichen = weiche("anfangsbestandAbgleichen");
export const dublettenFreigeben = weiche("dublettenFreigeben");
export const dublettenFreigabeAufheben = weiche("dublettenFreigabeAufheben");
export const umbuchungErfassen = weiche("umbuchungErfassen");
export const buchungenSammelbearbeiten = weiche("buchungenSammelbearbeiten");
export const kategorieSetzen = weiche("kategorieSetzen");
export const buchungenLoeschen = weiche("buchungenLoeschen");
export const abgleich = weiche("abgleich");
export const kontoabgleich = weiche("kontoabgleich");
export const herkunftszeilen = weiche("herkunftszeilen");
export const herkunftslaeufe = weiche("herkunftslaeufe");
export const kontolaeufe = weiche("kontolaeufe");
export const kontolauf = weiche("kontolauf");
export const buchungsdetail = weiche("buchungsdetail");
export const gegenbeinkandidaten = weiche("gegenbeinkandidaten");
export const paarungskandidaten = weiche("paarungskandidaten");
export const buchungErfassen = weiche("buchungErfassen");
export const buchungBearbeiten = weiche("buchungBearbeiten");
export const buchungLoeschen = weiche("buchungLoeschen");
export const pruefmarkerSetzen = weiche("pruefmarkerSetzen");
export const buchungenAbhaken = weiche("buchungenAbhaken");
export const umbuchungLoeschen = weiche("umbuchungLoeschen");
export const bankzeileVerwerfen = weiche("bankzeileVerwerfen");
export const buchungSplitten = weiche("buchungSplitten");
export const splitAufheben = weiche("splitAufheben");
export const buchungenPaaren = weiche("buchungenPaaren");
export const gegenbeinErzeugen = weiche("gegenbeinErzeugen");
export const umbuchungsBeinBearbeiten = weiche("umbuchungsBeinBearbeiten");
export const vertragZuordnenVonHand = weiche("vertragZuordnenVonHand");
export const vertraegeSammelZuordnen = weiche("vertraegeSammelZuordnen");
export const vertragZuordnungZuruecksetzen = weiche("vertragZuordnungZuruecksetzen");
export const paarungLoesen = weiche("paarungLoesen");
export const buchungshistorie = weiche("buchungshistorie");
export const buchungZuruecksetzen = weiche("buchungZuruecksetzen");
export const buchungsbearbeitung = weiche("buchungsbearbeitung");
export const buchungsverlauf = weiche("buchungsverlauf");
export const eintragskonten = weiche("eintragskonten");
export const buchungAendern = weiche("buchungAendern");
export const buchungAufteilen = weiche("buchungAufteilen");
export const buchungsaufteilungAufheben = weiche("buchungsaufteilungAufheben");
export const buchungUmbuchen = weiche("buchungUmbuchen");
export const umbuchungLoesen = weiche("umbuchungLoesen");
export const buchungEntfernen = weiche("buchungEntfernen");
export const buchungsaenderungenZuruecknehmen = weiche("buchungsaenderungenZuruecknehmen");
export const appStarten = weiche("appStarten");
export const zugangsstand = weiche("zugangsstand");
export const zugangEinrichten = weiche("zugangEinrichten");
export const zugangEntsperren = weiche("zugangEntsperren");
export const zugangMitCode = weiche("zugangMitCode");
export const zugangPassphraseWechseln = weiche("zugangPassphraseWechseln");
export const zugangCodeZeigen = weiche("zugangCodeZeigen");
export const zugangSchluesselWechseln = weiche("zugangSchluesselWechseln");
export const zugangSperren = weiche("zugangSperren");
export const letztesKonto = weiche("letztesKonto");
export const letztesKontoMerken = weiche("letztesKontoMerken");
export const zeitsperre = weiche("zeitsperre");
export const zeitsperreSetzen = weiche("zeitsperreSetzen");

// --- Was nur die App hat: der Anschluss an den Server ----------------------
//
// Alles hier läuft lokal und geht nie über die Leitung. Es liegt nicht in `dienste.ts`,
// weil der Server diese Datei benutzt und den Client (der `fetch` ruft) nicht im Bündel
// tragen soll: `server/ausgang.test.ts` hält den Server frei von Wegen nach draussen.

/** Was der lokale Bestand über den Server weiss; `null`, wenn die App nicht angemeldet ist. */
export function serverAnschluss(): Promise<Serveranschluss | null> {
  return serveranschlussLaden(sqliteEinstellungenRepository);
}

/**
 * Setzt den Betrieb dieser Sitzung aus dem lokalen Bestand: Server nur, wenn angemeldet,
 * freigegeben UND eingeschaltet. Einmal beim Start, nach dem Entsperren und vor dem
 * ersten Aufruf.
 */
export async function betriebLaden(): Promise<Betrieb> {
  const anschluss = await serveranschlussLaden(sqliteEinstellungenRepository);
  const neu: Betrieb = anschluss?.betrieb
    ? { art: "server", adresse: anschluss.adresse, token: anschluss.token }
    : { art: "lokal" };
  betriebSetzen(neu);
  return neu;
}

/**
 * Die Prüfung der Adresse für DIESEN Build: im Entwicklungs-Build (`tauri dev`) nur lokale
 * Adressen, damit die Entwicklung den Server im Betrieb nicht erreicht (siehe `adresseTesten`).
 * `import.meta.env.DEV` steht hier und nicht in der Anwendung, die kein Vite kennt.
 */
export function adresseFuerDiesenBau(eingabe: string): Adressbefund {
  return adresseTesten(eingabe, { entwicklung: import.meta.env.DEV });
}

/** Fehler der Eingabe, bevor etwas das Netz berührt. */
export class AdresseAbgelehnt extends Error {
  constructor(public readonly grund: "form" | "nichtErlaubt" | "pfad" | "entwicklung") {
    super(`Adresse abgelehnt: ${grund}`);
    this.name = "AdresseAbgelehnt";
  }
}

/** Meldet dieses Gerät beim Server an und merkt sich Token und Code. Es wartet danach auf die Freigabe. */
export async function serverAnmelden(adresse: string, geraetename: string): Promise<Serveranschluss> {
  const befund = adresseFuerDiesenBau(adresse);
  if (!befund.ok) throw new AdresseAbgelehnt(befund.grund);
  const name = geraetename.trim();
  const angemeldet = await leitungAnmelden({ adresse: befund.adresse }, name);
  // Ohne Cookie-Wunsch liefert der Server das Token; fehlt es, ist die Antwort nicht seine.
  if (!angemeldet.token) throw new LeitungFehler("antwort");
  await serveranschlussSpeichern(sqliteEinstellungenRepository, {
    adresse: befund.adresse,
    geraetename: name,
    token: angemeldet.token,
    freigabecode: angemeldet.freigabecode,
  });
  const gespeichert = await serveranschlussLaden(sqliteEinstellungenRepository);
  if (!gespeichert) throw new Error("Anschluss nicht gespeichert.");
  return gespeichert;
}

/**
 * Fragt den Server, ob er das Gerät angenommen hat. Nur auf Verlangen — es gibt keine
 * Nachfrage im Hintergrund: die App soll nicht von selbst bei einem Server anklopfen.
 *
 * Der Server meldet Wartende und Freigegebene mit demselben 401 und sagt nicht, ob es das
 * Gerät gibt; „noch nicht" ist deshalb die einzige Auskunft, die er geben kann.
 */
export async function serverFreigabePruefen(): Promise<"freigegeben" | "wartet"> {
  const anschluss = await serveranschlussLaden(sqliteEinstellungenRepository);
  if (!anschluss) throw new LeitungFehler("nichtAngemeldet");
  try {
    // Ein Aufruf, der nichts verändert und im Bestand keine Daten preisgibt.
    await aufrufen({ adresse: anschluss.adresse, token: anschluss.token }, "letztesKonto", []);
  } catch (fehler) {
    if (fehler instanceof LeitungFehler && fehler.art === "nichtAngemeldet") return "wartet";
    throw fehler;
  }
  await serverFreigabeVermerken(sqliteEinstellungenRepository);
  return "freigegeben";
}

/** Schaltet die Arbeit mit dem Server ein oder aus. Die Oberfläche lädt danach neu. */
export function serverBetriebSchalten(an: boolean): Promise<void> {
  return serverBetriebSchaltenUseCase(sqliteEinstellungenRepository, an);
}

/** Vergisst Token und Adresse; der Bestand auf diesem Rechner bleibt unberührt. */
export async function serverAbmelden(): Promise<void> {
  await serverAbmeldenUseCase(sqliteEinstellungenRepository);
  betriebSetzen({ art: "lokal" });
}

// --- Was nur das Fenster hat: Anmelden und Abmelden im Browser --------------
//
// Der Browser hat kein Token in der Hand: der Server legt es in ein Cookie (`HttpOnly`),
// das nur er und der Browser sehen. Alles hier geht an den eigenen Ursprung.

const fensterVerbindung = () => ({ adresse: window.location.origin, cookie: true });

/** Meldet diesen Browser an. Der Code, den der Betreiber am Server vergleicht, kommt zurück. */
export async function fensterAnmelden(geraetename: string): Promise<{ freigabecode: string; wartezeitMinuten: number }> {
  const a = await leitungAnmelden(fensterVerbindung(), geraetename.trim());
  return { freigabecode: a.freigabecode, wartezeitMinuten: a.wartezeitMinuten };
}

/**
 * Wo steht dieser Browser? Nicht angemeldet oder noch nicht freigegeben (der Server meldet
 * beides gleich, 401: `anmelden`), freigegeben ohne Passkey (`einrichten`), mit Passkey aber
 * ohne Sitzung (`gesperrt`), entsperrt (`offen`), oder der Server kennt seinen eigenen Namen
 * nicht (`nichtKonfiguriert`: ohne ihn lässt sich kein Passkey prüfen). Fragt nur, ändert nichts.
 */
export async function fensterStand(): Promise<"anmelden" | "offen" | Exclude<PasskeyZustand, "entsperrt">> {
  try {
    const z = await passkeyZustand(fensterVerbindung());
    return z === "entsperrt" ? "offen" : z;
  } catch (fehler) {
    if (fehler instanceof LeitungFehler && fehler.art === "nichtAngemeldet") return "anmelden";
    throw fehler;
  }
}

/**
 * Ist dieser Browser freigegeben? Wartende und Unbekannte meldet der Server gleich (401),
 * mehr als „noch nicht“ gibt es nicht zu sagen. Freigegeben heisst nicht entsperrt: das
 * zeigt `fensterStand`.
 */
export async function fensterFreigabePruefen(): Promise<"freigegeben" | "wartet"> {
  return (await fensterStand()) === "anmelden" ? "wartet" : "freigegeben";
}

/** Richtet den Passkey dieses Geräts ein (Face ID, Touch ID oder Gerätecode) und entsperrt es. */
export const fensterPasskeyEinrichten = (ersatz?: Anmeldedaten) => passkeyEinrichten(fensterVerbindung(), ersatz);

/** Entsperrt mit dem Passkey dieses Geräts. */
export const fensterEntsperren = (ersatz?: Anmeldedaten) => passkeyEntsperren(fensterVerbindung(), ersatz);

/** Beendet die Sitzung am Server. Ein Fehler hier ändert nichts am Sperrbildschirm: die Sitzung läuft dann von selbst ab. */
export const fensterSperren = () => passkeySperren(fensterVerbindung());

/** Löscht das Cookie dieses Browsers; das Gerät bleibt am Server freigegeben, bis der Betreiber es widerruft. */
export function fensterAbmelden(): Promise<void> {
  return leitungAbmelden(fensterVerbindung());
}

// --- Was nur der Server-Betrieb hat: die Verwaltung der Zugänge -------------
//
// `POST /api/verwaltung/*` (`server/CLAUDE.md`, „Server verwalten“). Es geht nicht über die
// Weiche: die Verwaltung ist kein Aufruf aus `dienste`, sondern ein eigener Endpunkt mit
// eigenem Recht und eigenem Passwort. Und es gibt sie nur, wenn die Oberfläche ohnehin mit
// dem Server arbeitet — die App klopft nicht von selbst an, weil jemand die Karte öffnet.

function verwaltungsverbindung() {
  const b = aktuellerBetrieb;
  if (b.art === "fenster") return { adresse: b.adresse, cookie: true };
  if (b.art === "server") return { adresse: b.adresse, token: b.token };
  throw new LeitungFehler("nichtAngemeldet");
}

/**
 * Wie `verwaltungAufrufen`, nur dass eine abgelaufene Sitzung dieselbe Meldung auslöst wie
 * jeder Aufruf der Leitung: die Oberfläche zeigt den Sperrbildschirm, nicht einen Fehler in
 * der Karte.
 */
function verwaltet<T>(aktion: Parameters<typeof verwaltungAufrufen>[1], koerper: Record<string, unknown> = {}): Promise<T> {
  return verwaltungAufrufen<T>(verwaltungsverbindung(), aktion, koerper).catch((fehler: unknown) => {
    if (fehler instanceof LeitungFehler && fehler.art === "appGesperrt") stoerungsHoerer.forEach((h) => h(fehler));
    throw fehler;
  });
}

/** Was dieses Gerät am Server darf; `rechte` enthält `verwalten`, wenn der Abschnitt gezeigt wird. */
export const verwaltungIch = () => verwaltet<VerwaltungIch>("ich");

export async function verwaltungGeraete(): Promise<VerwaltungZugang[]> {
  return (await verwaltet<{ geraete: VerwaltungZugang[] }>("geraete")).geraete;
}

/** Gibt das wartende Gerät frei, dessen Code getippt wird. */
export const verwaltungFreigeben = (code: string) =>
  verwaltet<{ kennung: string; name: string }>("freigeben", { code });

/** Widerruft ein Gerät oder einen Agenten; das Passwort nur, wenn das Ziel ein Verwalter ist. */
export const verwaltungWiderrufen = (kennung: string, passwort?: string) =>
  verwaltet<{ kennung: string; name: string }>("widerrufen", { kennung, ...(passwort ? { passwort } : {}) });

/** Macht ein Gerät zum Verwalter (`verwalter`) oder nimmt es ihm; verlangt das Server-Passwort. */
export const verwaltungVerwalterSetzen = (kennung: string, verwalter: boolean, passwort: string) =>
  verwaltet<{ kennung: string; name: string }>("rechte", {
    kennung,
    rechte: verwalter ? ["verwalten"] : [],
    passwort,
  });

/** Setzt die Passkeys eines Geräts zurück (Passwort nötig): es richtet beim nächsten Öffnen neu ein. Nur für ein Gerät, das man in der Hand hat. */
export const verwaltungPasskeyZuruecksetzen = (kennung: string, passwort: string) =>
  verwaltet<{ kennung: string; name: string }>("passkey-zuruecksetzen", { kennung, passwort });

/** Legt einen Agenten mit lesendem Zugriff an; das Token kommt genau einmal in der Antwort. */
export const verwaltungAgentAnlegen = (name: string, passwort: string) =>
  verwaltet<VerwaltungAgent>("agent-anlegen", { name, rechte: ["lesen"], passwort });

// --- Die Geheimnisse des Bankabrufs auf dem Server (Stufe 3b) ----------------
//
// Produktnummer und PIN gehen mit `…setzen` genau einmal zum Server und kommen nie zurück:
// die Auskunft sagt nur, ob und seit wann. Der Wert steht hier nur als Argument — kein
// Zustand, kein Ergebnis, kein Speicher hält ihn (`ServerVerwaltung`).

/** Ob die Produktnummer und je Bankzugang eine PIN hinterlegt ist, und seit wann — nie was. */
export const verwaltungGeheimnisse = () => verwaltet<VerwaltungGeheimnisse>("geheimnisse");

export const verwaltungProduktnummerSetzen = (produktnummer: string, passwort: string) =>
  verwaltet<VerwaltungGeheimnisse>("produktnummer-setzen", { produktnummer, passwort });

export const verwaltungProduktnummerLoeschen = (passwort: string) =>
  verwaltet<VerwaltungGeheimnisse>("produktnummer-loeschen", { passwort });

export const verwaltungPinSetzen = (zugang: string, pin: string, passwort: string) =>
  verwaltet<VerwaltungGeheimnisse>("pin-setzen", { zugang, pin, passwort });

export const verwaltungPinLoeschen = (zugang: string, passwort: string) =>
  verwaltet<VerwaltungGeheimnisse>("pin-loeschen", { zugang, passwort });

// --- Der tägliche Abruf des Servers (Stufe 3d) -------------------------------
//
// Einstellung (an/aus, Uhrzeit) und der Schalter je Zugang vergeben keinen Zugang und öffnen
// nichts: sie brauchen das Recht `verwalten`, aber kein Passwort (`server/verwaltung.ts`).

/** Einstellung, Schalter und letzter Lauf je FinTS-Zugang. */
export const verwaltungZeitplan = () => verwaltet<VerwaltungZeitplan>("zeitplan");

/** Ändert die Einstellung (`an`, `uhrzeit`) und/oder den Schalter eines Zugangs (`zugang` + `taeglich`). */
export const verwaltungZeitplanSetzen = (neu: { an?: boolean; uhrzeit?: string; zugang?: string; taeglich?: boolean }) =>
  verwaltet<VerwaltungZeitplan>("zeitplan-setzen", neu);

// --- Die beiden Exporte im Server-Betrieb ------------------------------------
//
// `konfigurationExport` und `bestandExport` bleiben ausserhalb der Leitung (`aufrufe.ts`): ein
// Aufruf, den jedes freigegebene Gerät ohne Weiteres ruft, wäre ein Weg, den ganzen Bestand
// auf ein Gerät zu ziehen. Der Weg geht über die Verwaltung (Recht `verwalten`, Server-Passwort,
// dieselbe Sperre wie `agent-anlegen`). Der Server liefert den Inhalt, den die App lokal selbst
// erzeugt hätte; geschrieben wird hier, auf dem Gerät, das ihn angefordert hat.

/** Wo die Datei gelandet ist: ein Pfad (Desktop-App) oder ein Download des Browsers (Fenster). */
export type ExportErgebnis = { readonly art: "pfad"; readonly pfad: string } | { readonly art: "download"; readonly name: string };

/** Holt einen Export vom Server und legt ihn auf diesem Gerät ab. */
export async function serverExportAusgeben(art: "konfiguration" | "bestand", passwort: string): Promise<ExportErgebnis> {
  const datei = await verwaltet<VerwaltungExport>(art === "bestand" ? "export-bestand" : "export-konfiguration", { passwort });
  if (aktuellerBetrieb.art === "fenster") {
    dateiHerunterladen(datei.name, datei.inhalt, datei.typ);
    return { art: "download", name: datei.name };
  }
  // Dasselbe Kommando wie lokal: Download-Ordner, einfacher Dateiname, Pfad als Antwort.
  return { art: "pfad", pfad: await tauriExportZiel.schreiben(datei.name, datei.inhalt) };
}
