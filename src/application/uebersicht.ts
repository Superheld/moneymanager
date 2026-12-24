// Die Sicht des Übersichts-Screens — alles, was er zeigt, fertig gerechnet.
//
// Der Screen lud vorher sechs Repositories selbst zusammen und rief damit die
// Kernfunktionen auf. Das war nicht bloß umständlich, es war die Stelle, an der die
// Vertragsregel verloren ging: die drei Monatskarten bekamen eine gefilterte
// Buchungsliste, die Budgetliste darunter die ungefilterte — und dasselbe Budget stand
// im selben Bild einmal ohne Verbrauch und einmal weit über seinem Rahmen.
//
// Jetzt entscheidet diese Datei einmal, was gilt, und der Screen zeigt es nur noch an.
//
// **Sie liefert nur, was die Übersicht sofort zeigt** (seit 2026-12-06). Bis dahin kam die
// ganze Sicht mit heraus — jede Buchung des Bestands und je Umsatz eine Zeile des
// Zeilenkontexts —, damit der Monatswechsel der Budgetliste und das Aufklappen eines
// Budgets ohne Nachladen auskamen. Lokal kostete das nichts; im Server-Betrieb ging so bei
// jedem Öffnen der Übersicht der ganze Kontoauszug über die Leitung und musste am Handy
// ausgepackt werden, für ein paar Zahlen. Was die Oberfläche nachfragt, rechnen jetzt
// eigene Use-Cases am Ort der Daten, aus derselben Sicht und mit denselben Funktionen:
// `budgetmonatLaden` (ein anderer Monat), `budgetzeilenLaden` (ein aufgeklapptes Budget),
// `buchungLaden` (eine Buchung aus den Monatskarten für den Dialog).
//
// Der Preis ist, wovor hier früher gewarnt stand: ein Wechsel rechnet gegen den Bestand
// von JETZT, während die Karten oben den beim Öffnen zeigen. Das ist derselbe Abstand wie
// zwischen zwei Bildschirmen, und nach jeder Änderung lädt die Übersicht ohnehin neu.

import {
  ergebnisbasis,
  monatsErgebnisse,
  staendeJeKlasse,
  vorschauAlleKonten,
  bilanzJeKlasse,
  type Klassenbilanz,
  type MonatsErgebnis,
  type Vorschauzeile,
} from "../core";
import type { Zustaendigkeitssicht } from "../core";
import { belegungssicht } from "./kontobelegung";
import { vermoegensbestandLaden } from "./vermoegen/vermoegensichten";
import { ergebnisvorsorgeLaden, type VorsorgeDeps } from "./vorsorge/vorsorge";
import type {
  BudgetRepository,
  KategorieRepository,
  LedgerPort,
  RuecklagenRepository,
  RuecklagenzuordnungRepository,
  VertragserkennungRepository,
  VertragszuordnungRepository,
  VormerkungRepository,
  ZahlungskontoRepository,
  ZahlungsregelRepository,
} from "./ports";
import { alleRuecklagen, ruecklagenbestandLaden } from "./ruecklagen/ruecklagenbestand";

export interface UebersichtDeps {
  readonly ledger: LedgerPort;
  readonly kategorieRepo: KategorieRepository;
  readonly regelRepo: ZahlungsregelRepository;
  readonly budgetRepo: BudgetRepository;
  readonly zuordnungRepo: VertragszuordnungRepository;
  readonly kontoRepo: ZahlungskontoRepository;
  readonly ruecklagenRepo: RuecklagenRepository;
  /** Die ausdrücklichen Zuordnungen zu einer Rücklage — Einordnung und Budgets lesen sie. */
  readonly ruecklagenzuordnungRepo: RuecklagenzuordnungRepository;
  /**
   * Für „Was noch kommt": was die Bank schon kennt und noch nicht gebucht hat. Die
   * Vorschau zeigt es als „vorgemerkt", nimmt es aber nicht aus der Summe — der Stand
   * daneben kommt aus den Buchungen und enthält es nicht.
   */
  readonly vormerkungRepo: VormerkungRepository;
  /** Woran eine Vormerkung ihrem Vertrag zugerechnet wird (`vertragFuerVormerkung`). */
  readonly erkennungRepo: VertragserkennungRepository;
  /**
   * Für die Zeile Vorsorge: hat der Haushalt ein Ziel, kostet der Monat dessen Rate.
   * Pflicht, nicht optional — fehlte es still, rechneten die Karten wieder mit der
   * Überweisung, und niemand sähe den Unterschied.
   */
  readonly vorsorge: VorsorgeDeps;
}

export interface Uebersichtsdaten {
  /**
   * Die drei Monatskarten: was im laufenden Monat und den beiden folgenden ANSTEHT, mit
   * der Überleitung zum Kontostand (`core/ergebnis.ts`). Verträge stehen nach Fälligkeit
   * — im Monat, in dem sie fällig werden, mit dem ganzen Betrag (`nachFaelligkeit`).
   */
  readonly ergebnisse: readonly MonatsErgebnis[];
  /**
   * Was in den nächsten Tagen fällig wird, über alle Konten — und die Namen dazu.
   *
   * Sie stand bis hierher im Kontoauszug, je Konto eine eigene Liste. Dort beantwortete
   * sie eine Frage, die niemand kontoweise stellt: „was kommt noch" gilt dem Haushalt,
   * nicht dem Girokonto. Wer vier Konten führt, musste vier Auszüge öffnen und im Kopf
   * zusammenzählen — und der Auszug, der „was ist passiert" beantwortet, trug eine
   * zweite Liste über die Zukunft neben sich.
   *
   * Das Fenster ist bewusst weit (`VORSCHAU_TAGE`) und wird erst in der Oberfläche
   * enger gestellt: ein Wechsel des Zeitraums soll nicht neu laden. Anders als beim
   * Monatswechsel der Budgetliste ist das hier billig — die Vorschau ist eine kurze Liste,
   * keine Sicht über alle Buchungen.
   */
  readonly vorschau: readonly Vorschauzeile[];
  /** Konto-ID → Bezeichnung. Die Vorschau gibt IDs heraus, die Oberfläche zeigt Namen. */
  readonly kontoNamen: ReadonlyMap<string, string>;
  /**
   * Das Vermögen je Kontoklasse: was da ist, was davon Rücklagen und aufbauende Budgets
   * binden, und was frei bleibt (`bilanzJeKlasse`).
   *
   * Es steht UNTER den Monatskarten, weil die etwas anderes beantworten: die Karten
   * sagen, was der Monat kostet, diese Liste sagt, was insgesamt da ist und wem es schon
   * gehört.
   */
  readonly vermoegen: readonly Klassenbilanz[];
}

/**
 * Wie weit die Vorschau vorgerechnet wird — unabhängig davon, wie weit sie ZEIGT.
 *
 * Der Wert ist die grösste Spanne, die die Oberfläche anbietet. Enger stellt sie selbst,
 * aus denselben Daten; weiter kommt sie nicht, und das ist die Grenze, an der ein
 * Nachladen nötig wäre.
 */
export const VORSCHAU_TAGE = 90;

export async function uebersichtLaden(
  deps: UebersichtDeps,
  heute: string,
): Promise<Uebersichtsdaten> {
  const bestand = vermoegensbestandLaden(deps.vorsorge);
  const [buchungen, kategorien, regeln, budgets, zuordnungen, konten, rb, vorsorge, vormerkungen, erkennungen] =
    await Promise.all([
      deps.ledger.alle(),
      deps.kategorieRepo.alle(),
      deps.regelRepo.alle(),
      deps.budgetRepo.alle(),
      deps.zuordnungRepo.alle(),
      deps.kontoRepo.alle(),
      ruecklagenbestandLaden(deps.ruecklagenRepo, deps.ruecklagenzuordnungRepo),
      ergebnisvorsorgeLaden(deps.vorsorge, bestand),
      deps.vormerkungRepo.alle(),
      deps.erkennungRepo.alle(),
    ]);
  const { ruecklagen, beendete, ausbuchungen, ruecklagenzuordnungen } = rb;
  // Die Schulden für die Teilung der Kreditraten: derselbe Bestand wie im Bereich
  // Vermögen und in der Vorsorge, EINMAL geholt.
  const { verbindlichkeiten, staende } = await bestand;
  const schulden = { verbindlichkeiten, staende };

  /**
   * DIE GANZE ÜBERSICHT RECHNET ÜBER ALLE KONTEN (seit 2026-11-15).
   *
   * Die Monatskarten zeigen, was im Monat ansteht, und das hängt nicht daran, von
   * welchem Konto bezahlt wird. Bis dahin rechneten sie über die liquiden Konten und
   * die Budgetliste darunter über alle — dasselbe Budget zeigte in Karte und Liste
   * verschiedene Zahlen, und der Untertitel musste es erklären.
   *
   * Die Vertragszuordnung kommt EINMAL aus dem Repository und speist beide Sichten:
   * als Menge für die Budgets, als Abbildung für die Einordnung. Zwei Ladewege wären
   * zwei Stände.
   */
  const vertragJeBuchung = new Map<string, string>();
  for (const z of zuordnungen) if (z.vertragId) vertragJeBuchung.set(z.istbuchungId, z.vertragId);
  const vertragsBuchungen = new Set(vertragJeBuchung.keys());
  const sicht: Zustaendigkeitssicht = {
    buchungen,
    kategorien,
    budgets,
    vertragsBuchungen,
    ruecklagen: alleRuecklagen(rb),
    ruecklagenzuordnungen,
    ausbuchungen,
  };
  const belegung = belegungssicht({ konten, buchungen, ruecklagen, sicht }, heute);

  // NACH FÄLLIGKEIT (seit 2026-11-22): ein Quartalsvertrag steht im Monat seiner
  // Fälligkeit mit dem ganzen Betrag und in den beiden anderen nicht. Die Übersicht
  // soll zeigen, was ansteht, damit man planen kann. Was ein Monat
  // anteilig kostet, steht in der Kostensicht.
  const ergebnisse = monatsErgebnisse(
    ergebnisbasis({ regeln, budgets, ruecklagen, beendete, ausbuchungen, ruecklagenzuordnungen, ist: buchungen, kategorien, konten, vertragJeBuchung, heute, vorsorge, schulden }),
    3,
    { nachFaelligkeit: true },
  );
  return {
    ergebnisse,
    // Dieselbe Zuordnung wie für die Monatskarten entscheidet, welche Fälligkeit schon
    // gebucht ist — sie steht dann nicht noch einmal unter „Was noch kommt". Vormerkungen
    // stehen dort mit, als „vorgemerkt": die Stände dieser Übersicht kommen aus den
    // Buchungen und enthalten sie nicht, die Zahlung geht also noch ab.
    vorschau: vorschauAlleKonten({
      konten,
      regeln,
      buchungen,
      vertragJeBuchung,
      vormerkungen,
      erkennungen,
      heute,
      tage: VORSCHAU_TAGE,
    }),
    kontoNamen: new Map(konten.map((k) => [k.id, k.bezeichnung])),
    vermoegen: bilanzJeKlasse(staendeJeKlasse(konten, buchungen), belegung.jeKonto),
  };
}
