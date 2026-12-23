// Ports — Schnittstellen zwischen Anwendungsschicht und Außenwelt (hexagonal).
// Adapter (z. B. SQLite) implementieren sie; der Kern kennt sie nicht.

import type {
  Budget,
  Budgetbetrag,
  Cent,
  Depot,
  Depotposition,
  Depotwert,
  Ruecklage,
  Ruecklagenrate,
  Ruecklagenzuordnung,
  Ruecklagenzyklus,
  IstBuchung,
  Journaleintrag,
  Kategorie,
  Merkmalsausschluss,
  Merkmalsherkunft,
  Modell,
  Trainingslauf,
  Person,
  Vertrag,
  Vertragserkennung,
  Vertragszuordnung,
  Zahlungskonto,
  Zahlungsregel,
  Ankerherkunft,
  Kontostandsanker,
  Vormerkung,
  Verbindlichkeit,
  Verbindlichkeitsstand,
  Vermoegensgegenstand,
  Vermoegenswert,
  Vorsorgeziel,
  Vorsorgezielannahme,
} from "../core";
import type { ImportLauf, Umsatz } from "./import";
import type { Dublettenfreigabe } from "./dubletten/dublettensicht";

/**
 * Die Zahlungsregeln, wie die Planung sie liest. Nur LESEN: seit Migration 84 ist eine
 * Regel eine Sicht auf ihren Vertrag (`regelAusVertrag`), geschrieben wird der Vertrag.
 */
export interface ZahlungsregelRepository {
  alle(): Promise<Zahlungsregel[]>;
}

export interface PersonRepository {
  alle(): Promise<Person[]>;
  speichern(person: Person): Promise<void>;
  loeschen(id: string): Promise<void>;
}

export interface ZahlungskontoRepository {
  alle(): Promise<Zahlungskonto[]>;
  /**
   * Legt an oder ersetzt die STAMMDATEN — `aktiv` fasst es nicht an.
   *
   * Getrennt von `aktivSetzen`, weil `kontoAnlegen` auch zum Bearbeiten dient und ein
   * Konto ohne dieses Feld baut: mitgeschrieben machte jedes Speichern ein stillgelegtes
   * Konto wieder aktiv.
   */
  speichern(konto: Zahlungskonto): Promise<void>;
  /** Legt still (`false`) oder nimmt wieder auf (`true`). Ändert sonst nichts. */
  aktivSetzen(id: string, aktiv: boolean): Promise<void>;
  loeschen(id: string): Promise<void>;
}

export interface KategorieRepository {
  alle(): Promise<Kategorie[]>;
  speichern(kategorie: Kategorie): Promise<void>;
  loeschen(id: string): Promise<void>;
}

export interface VertragRepository {
  alle(): Promise<Vertrag[]>;
  speichern(vertrag: Vertrag): Promise<void>;
  loeschen(id: string): Promise<void>;
}

/**
 * Die Erkennungsregeln der Verträge — woran ihre Zahlungen zu erkennen sind.
 * Getrennt vom Vertrag wie die Zahlungsregel: der Vertrag beschreibt Konditionen,
 * die Erkennung beschreibt Zuordnungspolitik (siehe core/vertragZuordnung).
 */
export interface VertragserkennungRepository {
  alle(): Promise<Vertragserkennung[]>;
  speichern(erkennung: Vertragserkennung): Promise<void>;
  loeschen(vertragId: string): Promise<void>;
}

/**
 * Welche Buchung zu welchem Vertrag gehört — samt Herkunft, damit ein Abgleich die
 * Handarbeit nicht überschreibt. `loeschen` gibt eine Buchung wieder an die Automatik
 * zurück; das ist der Rückweg aus einer manuellen Entscheidung.
 */
export interface VertragszuordnungRepository {
  alle(): Promise<Vertragszuordnung[]>;
  speichern(zuordnung: Vertragszuordnung): Promise<void>;
  loeschen(istbuchungId: string): Promise<void>;
}

// ── Gezielt lesen: nur, was einzelne Buchungen betrifft ──────────────────────────────
//
// Die Pflege der Verträge nach einem Schreibweg, der nur einzelne Buchungen ändert
// (`buchungenPflegen` in `vertraege/vertragszuordnung.ts`), liest Buchungen, Belege und
// Zuordnungen nur für diese Ids — nicht den ganzen Bestand über `alle()`.
//
// Eigene kleine Ports neben den grossen und nicht als weitere Methoden darin: die grossen
// haben viele Attrappen in den Tests, und keine davon braucht das. Die SQLite-Repositories
// tragen beide (`sqliteLedgerRepository` ist `LedgerPort & BuchungenNachId`).

/** Buchungen nach Id. */
export interface BuchungenNachId {
  /** Die Buchungen mit diesen Ids, samt Aufteilungen; was es nicht (mehr) gibt, fehlt. */
  nachIds(ids: readonly string[]): Promise<IstBuchung[]>;
}

/** Mehrere Buchungen auf einmal speichern. */
export interface BuchungenSammelspeichern {
  /**
   * Speichert alle oder keine: eine Transaktion, je Buchung mit ihrem Journaleintrag wie bei
   * `LedgerPort.speichern`. Jede Buchung höchstens einmal in der Liste.
   */
  speichernViele(buchungen: readonly IstBuchung[]): Promise<void>;
}

/** Die jüngsten Buchungen eines Empfängers. */
export interface BuchungenNachEmpfaenger {
  /**
   * Die Buchungen, an denen ein Beleg mit genau diesem Empfänger hängt, jüngste zuerst,
   * höchstens `hoechstens` — ohne `ausser`. Gesucht wird in der Datenbank, damit für fünf
   * Zeilen nicht jeder Beleg des Bestands gelesen wird.
   */
  vomEmpfaenger(gegenpartei: string, ausser: string, hoechstens: number): Promise<IstBuchung[]>;
}

/** Die Belege einzelner Buchungen. */
export interface BelegeNachBuchung {
  /**
   * Die Zahlungen, die an einer dieser Buchungen hängen — jede mit ALLEN ihren Belegen,
   * zusammengeführt wie in `UmsatzRepository.alle()` und in derselben Reihenfolge. Nur
   * dann ergibt `spurenAus` für diese Buchungen dieselben Spuren wie über den Bestand.
   */
  zuBuchungen(istbuchungIds: readonly string[]): Promise<Umsatz[]>;
  /**
   * An welcher Buchung die Zahlung GERADE hängt (`umsatz.id`, die Id der Zahlung).
   *
   * Gebraucht, bevor ein Beleg gespeichert wird: wer ihn zurücksetzt, löst die Verbindung,
   * und die Buchung, die danach ohne Empfänger dasteht, sagt der neue Stand nicht mehr.
   */
  buchungVon(umsatzId: string): Promise<string | undefined>;
}

/** Die Vertragszuordnungen einzelner Buchungen. */
export interface ZuordnungenNachBuchung {
  /** Die Zuordnungen dieser Buchungen (nur die mit einer Entscheidung, wie `alle()`). */
  zuBuchungen(istbuchungIds: readonly string[]): Promise<Vertragszuordnung[]>;
}

// ── Gezielt lesen: was der Kontoauszug und der Buchungsdialog brauchen ───────────────
//
// `kontoauszugLaden`, `kontoauszugzeilenLaden` (`kontensichten.ts`) und
// `buchungsdetailLaden` (`buchungsdetail.ts`) zeigen EIN Konto bzw. EINE Buchung und lasen
// dafür bis 2026-12-13 alle Buchungen und alle Belege des Bestands. Im Server-Betrieb ist
// das nach jedem Schreiben ein kalter Lauf über den ganzen Bestand. Dieselbe Regel wie oben:
// eigene kleine Ports, damit die Attrappen der grossen unverändert bleiben.
//
// **Reihenfolge ist Teil des Vertrags.** Wo eine Rechnung „der erste gewinnt" sagt (der
// laufende Saldo bei gleichem Tag, `belegZuBuchung`, der Paarvergleich der Dubletten), muss
// die gezielte Abfrage ihre Zeilen in DERSELBEN Reihenfolge liefern wie `alle()`, nur ohne
// die übrigen. Deshalb sortieren beide mit derselben vollständigen Ordnung (Datum, dann die
// Reihenfolge des Einfügens), siehe die Umsetzungen.

/** Die Buchungen eines Kontos. */
export interface BuchungenNachKonto {
  /** Alle Buchungen dieses Kontos samt Aufteilungen, in der Reihenfolge von `alle()`. */
  nachKonto(kontoId: string): Promise<IstBuchung[]>;
}

/** Die Beine einer Umbuchung. */
export interface BuchungenNachTransfer {
  /** Alle Buchungen mit dieser `transferId`, in der Reihenfolge von `alle()`. */
  nachTransfer(transferId: string): Promise<IstBuchung[]>;
}

/** Ob es Buchungen noch gibt — ohne sie zu laden. */
export interface BuchungenVorhanden {
  /** Die Ids aus `ids`, zu denen eine Buchung steht. */
  vorhandene(ids: readonly string[]): Promise<Set<string>>;
}

/**
 * Die Belege, die die Dublettenprüfung über bestimmte Buchungen oder einen Entwurf braucht —
 * und nicht mehr (`dubletten/dublettensicht.ts`).
 *
 * Jede Methode liefert eine TEILMENGE von `UmsatzRepository.alle()`, in dessen Reihenfolge
 * und jede Zahlung mit allen ihren Belegen. Welche Teilmenge, folgt aus dem, was die Prüfung
 * über andere Zahlungen liest (die Begründung steht bei `ledgerVerdacht` und
 * `entwurfVerdacht`):
 *
 * - die Zahlungen, von denen aus gefragt wird (alle Stände: auch Name, Herkunft und Lauf einer
 *   Zeile stehen an ihnen),
 * - jede Zahlung auf einem Konto, auf dem eine davon liegt, mit einem Betrag, den einer ihrer
 *   Belege trägt (der Paarvergleich vergleicht je Konto und nur bei exakt gleichem Betrag),
 * - jede Zahlung, die eine Quellzeile mit einer davon teilt (der Blick über die Kontogrenze).
 *
 * Mehr zu liefern wäre nicht falsch (eine Rechnung über eine grössere Teilmenge in derselben
 * Reihenfolge urteilt gleich), nur teurer; die Attrappen der Tests liefern deshalb `alle()`.
 */
export interface BelegeImUmfeld {
  /**
   * Für das Urteil über die Buchungen EINES Kontos (`ledgerVerdacht` mit `nurFuer`): die
   * Zahlungen an seinen Buchungen samt Umfeld. Aus dem Umfeld zählt nur Verbuchtes — anderes
   * liest `ledgerVerdacht` nicht.
   */
  umfeldDesKontos(kontoId: string): Promise<Umsatz[]>;
  /** Dasselbe für einzelne Buchungen (der Buchungsdialog). */
  umfeldDerBuchungen(istbuchungIds: readonly string[]): Promise<Umsatz[]>;
  /**
   * Für „ist dieser Entwurf schon bekannt?" (`entwurfVerdacht`): der Entwurf, alles auf seinem
   * Konto und alles mit einer seiner Quellzeilen — in jedem Stand, auch Verworfenes.
   */
  umfeldDesEntwurfs(umsatzId: string): Promise<Umsatz[]>;
}

/** Import-Läufe nach Id. */
export interface LaeufeNachId {
  /** Die Läufe mit diesen Ids; was es nicht gibt, fehlt. */
  nachIds(ids: readonly string[]): Promise<ImportLauf[]>;
}

/** Die Rücklagen-Zuordnungen einzelner Buchungen. */
export interface RuecklagenzuordnungenNachBuchung {
  /** Die Zuordnungen dieser Buchungen, wie `alle()` sie für sie liefert. */
  zuBuchungen(istbuchungIds: readonly string[]): Promise<Ruecklagenzuordnung[]>;
}

export interface BudgetRepository {
  alle(): Promise<Budget[]>;
  /** Rührt `betraege` NICHT an — die Reihe hat ihren eigenen Weg. */
  speichern(budget: Budget): Promise<void>;
  /** Legt eine Betragsversion an oder überschreibt die eines Monats. */
  betragSpeichern(budgetId: string, betrag: Budgetbetrag): Promise<void>;
  betragLoeschen(budgetId: string, abMonat: string): Promise<void>;
  loeschen(id: string): Promise<void>;
}

/** Ein neues Budget, auf Wunsch zusammen mit der Kategorie, an der es hängt: beides oder nichts. */
export interface BudgetAnlegen {
  anlegen(budget: Budget, neueKategorie?: Kategorie): Promise<void>;
}

/**
 * Eine Ausbuchung: die Rücklage ist gebraucht worden.
 *
 * Sie ist eine AUFZEICHNUNG und kein Zustand — der Zustand steht an der Rücklage selbst
 * (`beginn` bzw. `beendetAm`). Seit Migration 76 hält sie zusätzlich fest, wie der Zyklus
 * aussah, den sie beendet hat (`Ruecklagenzyklus` im Kern). Deshalb trägt sie
 * bewusst keinen Fremdschlüssel auf `ist_buchung`, der sie mitrisse: welche Buchung es
 * war, soll auch dann noch dastehen, wenn die Buchung längst gelöscht ist.
 */
export interface RuecklagenAusbuchung extends Ruecklagenzyklus {
  /** Was tatsächlich ausgegeben wurde. */
  readonly betrag: Cent;
  readonly notiz?: string;
}

export interface RuecklagenRepository {
  /** Die LAUFENDEN Rücklagen — beendete liefert es nicht aus. */
  alle(): Promise<Ruecklage[]>;
  /**
   * Die beendeten Rücklagen (`beendetAm` gesetzt), jüngste zuerst. Ein eigener Weg und
   * kein Schalter an `alle()`: jede laufende Rechnung soll sie nicht sehen können, ohne
   * es zu wollen — gebraucht werden sie nur für die Geschichte.
   */
  beendete(): Promise<Ruecklage[]>;
  /**
   * Schreibt die Rücklage samt `art` und `findetAb` — die Reihe der Raten NICHT, die hat
   * ihren eigenen Weg (`rateSpeichern`, `rateLoeschen`). Wer eine Rücklage aus einer
   * Eingabe neu baut (`ruecklageAktualisieren`), kennt ihre Reihe nicht; schriebe
   * `speichern` sie mit, wäre sie nach dem ersten Bearbeiten weg.
   *
   * Die Zieländerungen schreibt es dagegen mit, in derselben Transaktion: sie sind ohne Ziel
   * und Frist daneben nicht zu lesen. Fehlt das Feld, bleiben die gespeicherten stehen.
   *
   * Fehlt `art`, bleibt die gespeicherte stehen (bei einer neuen gilt die Vorgabe
   * `abschliessend`): eine Rücklage ohne Sorte gibt es nicht, und ein Aufrufer, der das
   * Feld nicht kennt, soll sie nicht umstellen. `findetAb` wird geschrieben, wie es
   * kommt — dort heisst „fehlt" etwas (siehe `Ruecklage.findetAb`).
   */
  speichern(ruecklage: Ruecklage): Promise<void>;
  /** Legt eine Rate der Reihe an oder überschreibt die eines Monats. */
  rateSpeichern(ruecklageId: string, rate: Ruecklagenrate): Promise<void>;
  rateLoeschen(ruecklageId: string, abMonat: string): Promise<void>;
  loeschen(id: string): Promise<void>;
  ausbuchungSpeichern(a: RuecklagenAusbuchung): Promise<void>;
  ausbuchungen(): Promise<RuecklagenAusbuchung[]>;
}

/**
 * Die ausdrücklichen Zuordnungen (`Ruecklagenzuordnung`, im Kern bei `zustaendigkeit`,
 * weil sie dort gelesen werden).
 *
 * Seit Paket 3 des Umbaus liest jede Sicht, die einordnet, sie mit
 * (`ruecklagenbestandLaden`): die Einordnung fragt zuerst nach ihr.
 */
export interface RuecklagenzuordnungRepository {
  alle(): Promise<Ruecklagenzuordnung[]>;
  /**
   * Setzt die EINE Zuordnung für (Buchung, Kategorie oder ganze Buchung) — eine
   * bestehende für denselben Anteil wird ersetzt, nicht ergänzt.
   */
  setzen(z: Ruecklagenzuordnung): Promise<void>;
  /** Nimmt die Zuordnung des Anteils weg; danach gilt wieder, was die Kategorie sagt. */
  entfernen(istbuchungId: string, kategorieId?: string): Promise<void>;
}

/**
 * Ledger-Port (ADR-0002) — Zugang zum app-seitigen Ist-Journal.
 *
 * Hier stand, dass „später das echte Buchungspackage und der Bankimport" andocken. Der
 * Bankimport tut es längst (`adapters/fints`, `adapters/import`); das Buchungspackage
 * gibt es im Repo nicht, siehe `core/buchung/istbuchung`. Ein Port, dessen Zweck in der
 * Zukunft steht, lädt dazu ein, an ihm vorbeizubauen — er trägt heute den ganzen
 * Schreibverkehr auf Buchungen und ist die einzige Stelle, die ins Journal schreibt.
 */
export interface LedgerPort {
  alle(): Promise<IstBuchung[]>;
  speichern(buchung: IstBuchung): Promise<void>;
  loeschen(id: string): Promise<void>;
}

/**
 * Lesender Zugang zum Buchungsjournal. Geschrieben wird es vom Ledger-Adapter selbst —
 * eine Aufzeichnung, die man von aussen befuellen kann, ist keine.
 *
 * Getrennt vom `LedgerPort` und nicht als dessen vierte Methode: das Journal ist ein
 * ANGEBOT (siehe `core/buchung/journal`). Wer Buchungen speichert, muss es nicht lesen
 * koennen, und jede Attrappe des Ledgers in den Tests muesste es sonst mitbringen.
 */
export interface JournalRepository {
  /** Alle Eintraege zu einer Buchung, aeltester zuerst. Leer heisst: nichts protokolliert. */
  zuBuchung(istbuchungId: string): Promise<Journaleintrag[]>;
}

/**
 * Haushalts-Einstellungen (ADR-0004) — Key/Value, eine Zeile je Schlüssel. Bewusst
 * generisch (Währung, Locale, Sprache und künftige Schalter ohne neue Migration).
 */
export interface EinstellungenRepository {
  /** Alle Schlüssel→Wert; fehlende Schlüssel bedeuten „noch nicht gesetzt". */
  lesen(): Promise<Record<string, string>>;
  schreiben(schluessel: string, wert: string): Promise<void>;
}

/**
 * Das gespeicherte Modell samt der Angaben, die es einordnen — wann es entstand, aus wie
 * vielen Beispielen, und wie gut es an ungesehenen Zeilen abschnitt. Ohne diese drei ist
 * eine Genauigkeit eine Zahl ohne Grundlage.
 */
export interface Modellstand {
  readonly modell: Modell;
  /** ISO-Zeitpunkt des Trainings. */
  readonly trainiertAm: string;
  /** Genauigkeit an der Prüfmenge (0…1); fehlt, wenn zu wenig Material für einen Split war. */
  readonly genauigkeit?: number;
}

/**
 * Der Klassifikator der automatischen Kategorisierung. Genau EIN aktuelles Modell —
 * `speichern` ersetzt es. Eine Historie gäbe es nur, um alte Stände aufzuheben, die aus
 * dem Bestand in Millisekunden neu entstehen.
 */
export interface KlassifikatorRepository {
  /** Der gespeicherte Stand, oder null, wenn noch nie trainiert wurde. */
  laden(): Promise<Modellstand | null>;
  speichern(stand: Modellstand): Promise<void>;
}

/**
 * Die Trainingsläufe — jeder mit Konfiguration, Kennzahlen und den Vorhersagen an seiner
 * Prüfmenge, damit sich zwei Läufe Zeile für Zeile vergleichen lassen (siehe
 * `core/klassifikator/laeufe.ts`). Anders als das Modell, das es nur einmal gibt, ist das
 * hier eine Geschichte: sie ist das Gedächtnis beim Ausprobieren von Varianten.
 */
export interface TrainingslaufRepository {
  anlegen(lauf: Trainingslauf): Promise<void>;
  /** Die jüngsten Läufe, neuester zuerst. */
  juengste(anzahl: number): Promise<Trainingslauf[]>;
  /** Löscht alles ausser den `behalten` jüngsten. */
  ausduennen(behalten: number): Promise<void>;
}

/**
 * Ein Ausschluss samt seiner Herkunft im Sinne von „wer hat ihn gesetzt".
 * `standard` kam mit der App, `manuell` hat jemand entschieden — nur so lässt sich die
 * eigene Pflege von der Grundausstattung trennen.
 */
export interface GespeicherterAusschluss extends Merkmalsausschluss {
  readonly quelle: "standard" | "manuell";
}

/**
 * Was ins Training geht: die aktiven Merkmalsherkünfte und die Ausschlussliste.
 *
 * Getrennte Operationen für Schalter und Liste, weil sie sich verschieden verhalten —
 * die fünf Schalter entscheidet man einmal, die Liste wächst über Jahre am Einzelfall.
 */
export interface MerkmalskonfigurationRepository {
  /** Aktive Herkünfte; null, solange nie etwas gesetzt wurde (dann gilt der Standard). */
  herkuenfteLesen(): Promise<Merkmalsherkunft[] | null>;
  herkuenfteSetzen(herkuenfte: readonly Merkmalsherkunft[]): Promise<void>;
  ausschluesseLesen(): Promise<GespeicherterAusschluss[]>;
  ausschlussSetzen(a: GespeicherterAusschluss): Promise<void>;
  ausschlussEntfernen(wort: string): Promise<void>;
}

/**
 * Import-Repositories. Der Entwurfs-Stapel: Umsätze überleben den Lauf, werden in der
 * Review-Inbox bearbeitet und erst beim Verbuchen zu Ist-Buchungen.
 *
 * (Der Verweis auf „TAKTIK-IMPORT §5" stand hier und zeigte auf ein Dokument ausserhalb
 * des Repos — in einem Klon nicht auffindbar und damit keine Auskunft.)
 */
export interface ImportLaufRepository {
  alle(): Promise<ImportLauf[]>;
  speichern(lauf: ImportLauf): Promise<void>;
  loeschen(id: string): Promise<void>;
}

/**
 * Kontostands-Anker: was an einem Stichtag wirklich auf dem Konto lag.
 *
 * Sie werden AUFGEHOBEN, nicht überschrieben — ein einzelner Anker sagt „hier fehlen 600
 * Euro", zwei sagen „zwischen dem 31.07. und dem 31.08.". Das ist der Unterschied
 * zwischen einer Zahl und einer brauchbaren Auskunft.
 */
/**
 * Die Vormerkungen — und die einzige Schreiboperation ist ein ERSETZEN je Konto.
 *
 * Es gibt bewusst kein `speichern` fuer eine einzelne: was die Bank nicht mehr meldet,
 * gibt es nicht mehr, und eine Vormerkung einzeln nachzutragen liesse offen, was mit den
 * uebrigen ist. Der Bestand eines Kontos ist immer der Stand des letzten Abrufs — das
 * ist die einzige Aussage, die er treffen kann, und die Schnittstelle laesst keine
 * andere zu.
 */
export interface VormerkungRepository {
  alle(): Promise<Vormerkung[]>;
  /** Wirft die Vormerkungen dieses Kontos weg und legt die uebergebenen hin. */
  ersetzen(zahlungskontoId: string, vormerkungen: readonly Vormerkung[]): Promise<void>;
}

export interface KontostandsankerRepository {
  alle(): Promise<Kontostandsanker[]>;
  speichern(anker: Kontostandsanker): Promise<void>;
  entfernen(kontoId: string, datum: string, herkunft: Ankerherkunft): Promise<void>;
}

/**
 * Depots und ihre Wertreihe.
 *
 * Ein Port und nicht drei, weil die drei Tabellen immer zusammen gelesen und geschrieben
 * werden: ein Abruf liefert Depot, Stichtagswert und Positionen in einem Stück, und eine
 * Wertreihe ohne ihr Depot ist nichts.
 *
 * `positionenErsetzen` heisst so, wie es sich verhält: die Positionen eines Stichtags
 * werden vollständig ersetzt, nicht ergänzt. Ein zweiter Abruf desselben Tages liefert
 * dieselbe Aufstellung, und eine Position, die dabei verschwindet, ist verkauft — sie
 * stehen zu lassen ergäbe ein Depot, das nur wächst.
 */
export interface DepotRepository {
  alle(): Promise<Depot[]>;
  speichern(depot: Depot): Promise<void>;
  loeschen(id: string): Promise<void>;
  /** Alle Stichtagswerte, optional auf ein Depot eingegrenzt. */
  werte(depotId?: string): Promise<Depotwert[]>;
  wertSpeichern(wert: Depotwert, erfasstAm: string): Promise<void>;
  positionen(depotId: string, stichtag?: string): Promise<Depotposition[]>;
  positionenErsetzen(
    depotId: string,
    stichtag: string,
    positionen: readonly Depotposition[],
  ): Promise<void>;
}

/**
 * Vermögenswerte und Schulden samt ihren Beobachtungen.
 *
 * Ein Port für vier Tabellen, aus demselben Grund wie beim Depot: das Nettovermögen
 * braucht immer alle vier, und eine Reihe ohne ihren Stammsatz ist nichts.
 *
 * `…Eintragen` heisst so, weil es NICHT überschreibt — anders als `wertSpeichern` am
 * Depot. Dort ist die spätere Meldung der Bank die genauere; hier trägt ein Mensch einen
 * Betrag aus einem Schreiben ab, und ein zweiter Betrag zum selben Stichtag ist ein
 * Widerspruch, den er sehen soll. Der Schlüssel aus Stammsatz und Stichtag weist ihn ab;
 * die freundliche Meldung dazu baut der Use-Case, bevor es so weit kommt.
 */
export interface VermoegenRepository {
  gegenstaende(): Promise<Vermoegensgegenstand[]>;
  gegenstandSpeichern(gegenstand: Vermoegensgegenstand): Promise<void>;
  /** Stammsatz und erster Wert zusammen: beide oder keiner. */
  gegenstandAnlegen(gegenstand: Vermoegensgegenstand, wert: Vermoegenswert, erfasstAm: string): Promise<void>;
  /** Nimmt die Wertreihe mit und löst den Verweis der Schulden, die darauf zeigen. */
  gegenstandLoeschen(id: string): Promise<void>;
  werte(): Promise<Vermoegenswert[]>;
  wertEintragen(wert: Vermoegenswert, erfasstAm: string): Promise<void>;
  wertEntfernen(gegenstandId: string, stichtag: string): Promise<void>;

  verbindlichkeiten(): Promise<Verbindlichkeit[]>;
  verbindlichkeitSpeichern(verbindlichkeit: Verbindlichkeit): Promise<void>;
  /** Stammsatz und erste Restschuld zusammen: beide oder keine. */
  verbindlichkeitAnlegen(verbindlichkeit: Verbindlichkeit, stand: Verbindlichkeitsstand, erfasstAm: string): Promise<void>;
  /** Nimmt die Reihe der Restschulden mit. */
  verbindlichkeitLoeschen(id: string): Promise<void>;
  staende(): Promise<Verbindlichkeitsstand[]>;
  standEintragen(stand: Verbindlichkeitsstand, erfasstAm: string): Promise<void>;
  standEntfernen(verbindlichkeitId: string, stichtag: string): Promise<void>;
}

/**
 * Das Vorsorgeziel und die Reihe seiner Annahmen.
 *
 * `annahmeSpeichern` ÜBERSCHREIBT die Zeile desselben Monats — anders als eine
 * Beobachtung im Vermögen. Eine Annahme ist keine Messung, sondern ein Vorsatz: wer sie
 * im selben Monat zweimal ändert, hat sich korrigiert, und die erste Fassung hat nie
 * einen ganzen Monat gegolten. Über Monatsgrenzen hinweg bleibt jede Zeile stehen.
 */
export interface VorsorgeRepository {
  ziele(): Promise<Vorsorgeziel[]>;
  zielSpeichern(ziel: Vorsorgeziel, erfasstAm: string): Promise<void>;
  /** Nimmt die Annahmen mit und löst die Zuordnung der Vermögenswerte und Depots. */
  zielLoeschen(id: string): Promise<void>;
  annahmen(): Promise<Vorsorgezielannahme[]>;
  annahmeSpeichern(annahme: Vorsorgezielannahme): Promise<void>;
  /** Danach gilt ab diesem Monat wieder die Zeile davor. */
  annahmeLoeschen(zielId: string, abMonat: string): Promise<void>;
}

/**
 * Die von Hand gesetzten Entscheidungen „diese beiden sind NICHT dasselbe".
 *
 * Bewusst ein eigener Port und keine Spalte am Umsatz: festgehalten wird das PAAR. Dass A
 * nicht dasselbe ist wie B, sagt nichts darüber, ob A dasselbe ist wie C.
 */
export interface DublettenfreigabeRepository {
  alle(): Promise<Dublettenfreigabe[]>;
  speichern(freigabe: Dublettenfreigabe): Promise<void>;
  /** Nimmt eine Freigabe zurück — die Reihenfolge der beiden IDs ist egal. */
  entfernen(umsatzA: string, umsatzB: string): Promise<void>;
}

export interface UmsatzRepository {
  /**
   * Legt eine neue Importzeile an — Beleg und Verarbeitungsstand zusammen.
   *
   * Getrennt von `speichern`, weil die Rohdaten danach feststehen. Eine Methode, die
   * beides kann, zieht bei einer blossen Statusänderung irgendwann Rohfelder mit, und
   * niemand sieht der Aufrufstelle an, dass es passiert.
   */
  anlegen(umsatz: Umsatz): Promise<void>;
  anlegenViele(umsaetze: readonly Umsatz[]): Promise<void>;
  /** Schreibt NUR den Verarbeitungsstand (Status, Vorschlag, Verbuchung, Verdacht). */
  speichern(umsatz: Umsatz): Promise<void>;
  /**
   * Hängt einen weiteren Beleg an eine vorhandene Zahlung.
   *
   * Der Nachfolger von `ergaenzen`: statt fehlende Felder in die vorhandene Zeile zu
   * schreiben und die eingehende wegzuwerfen, legt sich die zweite Fassung DANEBEN — mit
   * ihrem eigenen Lauf. Welcher Wert gilt, entscheidet erst das Lesen
   * (`import/belege.ts`). Damit ist ein Beleg ohne Ausnahme unveränderlich.
   */
  belegAnhaengen(zahlungId: string, beleg: Umsatz): Promise<void>;
  /** Alle Umsätze (inkl. verbuchte) — z. B. für Detail-Join über istbuchungId. */
  alle(): Promise<Umsatz[]>;
  /** Umsätze eines Laufs. */
  nachLauf(laufId: string): Promise<Umsatz[]>;
  /** Noch nicht verbuchte/verworfene Umsätze — die Review-Inbox. */
  offene(): Promise<Umsatz[]>;
  loeschen(id: string): Promise<void>;
  // KEIN `bestandsSchluessel` mehr. Er lieferte die Dedup-Schlüssel des ganzen Bestands,
  // und beide Fragen, die er beantwortete, haben seit dem 06.09.2026 bessere Antworten:
  // ob zwei Zeilen dieselbe Zahlung meinen, entscheidet der Dublettenfinder, und ob ein
  // Beleg etwas beiträgt, ein Inhaltsvergleich gegen die Belege DIESER Zahlung
  // (`import/belege.ts`). Ein Schlüssel über fünf Felder konnte das zweite nie: eine
  // Quelle, die eine Spalte nachliefert, ändert ihn nicht.
}
