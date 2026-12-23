// Use-Case „Budget anlegen" — für beide Arten, das monatliche und das Budget mit Übertrag
// (`BudgetEingabe.art`). Bis Migration 90 war das zweite eine Rücklage, und eine eigene
// Datei übersetzte seinen Dialog in deren Use-Cases; jetzt ist es ein Budget und wird
// hier angelegt, mit denselben Regeln. Eindeutigkeit „ein Budget je Kategorie" wird hier per
// Repository geprüft (SPEC US-D1: bewusst nicht synchron erzwungen).
//
// Je Kategorie EINES — nicht mehr wie früher „eines je Kategorie + Periode". Ein zweites
// Budget auf derselben Kategorie wäre keine Verfeinerung, sondern eine Doppelzählung:
// beide zögen dieselben Buchungen. Wer
// unterschiedlich behandeln will, legt das zweite Budget auf eine UNTERkategorie —
// dann rechnet der Kern es automatisch aus dem Dach heraus (core/budget).

import {
  artIm,
  beginntMitUebertrag,
  FachlicherFehler,
  istCent,
  type Budget,
  type Budgetart,
  type Budgetbetrag,
  type Cent,
} from "../../core";
import type { BudgetRepository, RuecklagenRepository } from "../ports";

export interface BudgetEingabe {
  kategorieId: string;
  /**
   * Beim Anlegen: welches Budget — ohne Angabe ein monatliches. Beim Bearbeiten nicht
   * gelesen: gewechselt wird sie ab einem Monat, und das kann nur `budgetAendern`.
   */
  art?: Budgetart;
  /** Nur beim Anlegen eines Budgets mit Übertrag: was beim Start schon angespart ist. */
  anfangsbestand?: Cent;
  /** Pflicht am monatlichen Budget; eines mit Übertrag darf ohne Konto sein (reine Rechnung). */
  kontoId?: string;
  /** Betrag pro Monat in Minor Units — die UI parst die Eingabe währungsgerecht (ADR-0004). */
  betragProMonat: Cent;
  /** ISO-Datum; fehlt es, zählt der Erste des angegebenen Monats bzw. `heute`. */
  start: string;
  /**
   * Ab welchem Monat (`YYYY-MM`) der Betrag gilt.
   *
   * Beim Anlegen ist das der Startmonat, beim Bearbeiten der laufende: ein geänderter
   * Rahmen gilt ab jetzt und nicht rückwirkend — sonst wäre nicht mehr feststellbar,
   * wogegen man in den Monaten davor gemessen hat. Ältere Versionen ändert man einzeln
   * über `budgetBetragSpeichern`.
   */
  abMonat: string;
}

/**
 * `ruecklagenRepo` ist optional, damit ein Aufrufer ohne Rücklagen (die Tests der Formen)
 * keines mitbringen muss; `dienste` gibt es immer mit.
 */
export async function budgetAnlegen(
  repo: BudgetRepository,
  eingabe: BudgetEingabe,
  id?: string,
  ruecklagenRepo?: RuecklagenRepository,
): Promise<Budget> {
  if (!eingabe.kategorieId) throw new FachlicherFehler("kategorie.waehlen");
  if (!istCent(eingabe.betragProMonat) || eingabe.betragProMonat <= 0) {
    throw new FachlicherFehler("rahmen.groesserNull");
  }
  // Nur die FORM — ob es den Tag gibt, prüft der Kern beim Rechnen (CLAUDE.md).
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eingabe.start)) throw new FachlicherFehler("startdatum.ungueltig");
  if (!/^\d{4}-\d{2}$/.test(eingabe.abMonat)) throw new FachlicherFehler("startdatum.ungueltig");

  const bestehende = await repo.alle();
  if (bestehende.some((b) => b.id !== id && b.kategorieId === eingabe.kategorieId)) {
    throw new FachlicherFehler("budget.existiert");
  }

  const vorhanden = bestehende.find((b) => b.id === id);
  const art: Budgetart = vorhanden ? artIm(vorhanden, eingabe.abMonat) : eingabe.art ?? "monatlich";
  if (art === "monatlich" && !eingabe.kontoId) throw new FachlicherFehler("konto.waehlen");

  // Ein Budget — gleich welcher Art — nicht an eine Kategorie, an der schon eine Rücklage hängt —
  // die Gegenrichtung von `ruecklage.kategorieHatBudget` (Paket 5, ADR-0006). Am selben
  // Knoten gewinnt das Budget (`zustaendigkeit`), und die Rücklage fände ab dann nichts
  // mehr von selbst: ein neues Budget änderte still, was sie trägt. Wer beides will, nimmt
  // eine Unterkategorie. Geprüft wird nur, wo die Kategorie NEU gewählt wird — ein Altfall
  // bleibt stehen, wie er ist, und dort gewinnt weiter das Budget.
  if (ruecklagenRepo && vorhanden?.kategorieId !== eingabe.kategorieId) {
    const ruecklagen = await ruecklagenRepo.alle();
    if (ruecklagen.some((r) => r.kategorieId === eingabe.kategorieId)) {
      throw new FachlicherFehler("budget.kategorieHatRuecklage");
    }
  }
  // Die Betragsreihe kommt aus dem Bestand und wird ERGÄNZT, nicht ersetzt: `speichern`
  // rührt sie nicht an (siehe Repository), und ein Bearbeiten von Konto oder Art darf die
  // Planungshistorie nicht mitnehmen.
  const betraege = reiheMit(vorhanden?.betraege ?? [], {
    abMonat: eingabe.abMonat,
    betrag: eingabe.betragProMonat,
  });

  // Zum Ersten: ein Budget ist eine Monatsgrösse, der Monat zählt ganz oder gar nicht.
  const start = `${eingabe.start.slice(0, 7)}-01`;
  const kontoId = eingabe.kontoId || undefined;
  const budget: Budget = vorhanden
    ? {
        // Was die Eingabe nicht kennt, bleibt: Name, Tragebeginn, Mitgebrachtes, Wechsel der Art.
        ...vorhanden,
        kategorieId: eingabe.kategorieId,
        kontoId,
        betraege,
        // Der Start eines Budgets, das mit Übertrag beginnt, ist der Tag, ab dem es sammelt: er
        // bleibt, wenn es bearbeitet wird — sonst rechnete jeder Monat davor neu.
        start: vorhanden.start && beginntMitUebertrag(vorhanden) ? vorhanden.start : start,
      }
    : {
        id: id ?? crypto.randomUUID(),
        kategorieId: eingabe.kategorieId,
        kontoId,
        betraege,
        art,
        start,
        // Mit Übertrag trägt ein neues seine Kategorie ab seinem Start (`Budget.traegtAb`).
        ...(art === "uebertrag" ? { traegtAb: start } : {}),
        ...(art === "uebertrag" && eingabe.anfangsbestand ? { anfangsbestand: eingabe.anfangsbestand } : {}),
      };
  // `speichern` schreibt das Aggregat ganz — die zusammengeführte Reihe kommt mit.
  await repo.speichern(budget);
  return budget;
}

/**
 * Die Reihe mit dieser Version — ersetzt eine gleichmonatige, sonst einsortiert.
 *
 * Aufsteigend sortiert, weil `betragImMonat` von vorne durchgeht und beim ersten
 * zukünftigen Eintrag abbricht. Eine unsortierte Reihe lieferte dort still den falschen
 * Betrag statt einen Fehler.
 */
function reiheMit(bisher: readonly Budgetbetrag[], neu: Budgetbetrag): Budgetbetrag[] {
  return [...bisher.filter((v) => v.abMonat !== neu.abMonat), neu].sort((a, b) =>
    a.abMonat.localeCompare(b.abMonat),
  );
}

/**
 * Eine Betragsversion entfernen — aber nie die letzte.
 *
 * Ein Budget ohne Betrag wäre eine Kategorie mit einem Etikett: es stünde in der Liste,
 * hätte überall 0 und liesse sich nur über den Umweg „bearbeiten" wiederbeleben. Wer es
 * loswerden will, löscht das Budget.
 */
export async function budgetBetragLoeschen(
  repo: BudgetRepository,
  budgetId: string,
  abMonat: string,
): Promise<void> {
  const budget = (await repo.alle()).find((b) => b.id === budgetId);
  if (!budget) throw new FachlicherFehler("budget.unbekannt");
  if (budget.betraege.length <= 1) throw new FachlicherFehler("budget.letzterBetrag");
  await repo.betragLoeschen(budgetId, abMonat);
}
