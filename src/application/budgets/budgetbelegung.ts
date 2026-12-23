// Wo das Geld der Budgets liegt — je Konto, auf dem ein Budget mit Übertrag etwas
// beansprucht, die ganze Belegung dieses Kontos; dazu die Budgets mit Übertrag, die
// keinem Konto zugeordnet sind.
//
// Das Gegenstück zu „Wo das Geld liegt" im Bereich Rücklagen
// (`../ruecklagen/geldJeKonto.ts`). Bis 2026-12-01 gab es nur jene Richtung: der Bereich
// Rücklagen zeigte ein Budget, das sich ein Konto mit einer Rücklage teilt, der Bereich
// Budgets zeigte gar nichts — wer wissen wollte, ob das Angesammelte eines Budgets
// wirklich auf seinem Konto liegt, musste das Konto im Kontoauszug öffnen.
//
// Gerechnet wird hier NICHTS: die Zahlen kommen aus der Kontobelegung
// (`../kontobelegung.ts`), derselben wie im Kontoauszug und im Bereich Rücklagen. Deshalb
// steht ein Konto mit seiner GANZEN Belegung da, die Rücklagen eingeschlossen — sie
// teilen sich den Stand mit den Budgets, und ohne sie ginge „frei" nicht auf.
// Ausgewählt wird nur, welche Konten ein Budget tragen und welches auf keinem liegt.

import type { Budget, Kontobelegung, Zahlungskonto } from "../../core";
import { type Belegungssicht } from "../kontobelegung";

/** Ein Konto, auf dem mindestens ein Budget mit Übertrag Geld beansprucht. */
export interface BudgetAufKonto {
  readonly kontoId: string;
  /** Bezeichnung des Kontos. */
  readonly konto: string;
  /** Die Belegung dieses Kontos — alle Ansprüche, grösster zuerst. */
  readonly belegung: Kontobelegung;
}

export interface Budgetbelegung {
  /** In der Reihenfolge der Kontenliste; nur Konten mit dem Anspruch eines Budgets. */
  readonly konten: readonly BudgetAufKonto[];
  /** Wie ein Anspruch heisst, was er ist und was zu einem Konto dazugesagt werden muss (`Belegungssicht`). */
  readonly namen: Belegungssicht["namen"];
  readonly arten: Belegungssicht["arten"];
  readonly hinweise: Belegungssicht["hinweise"];
  /**
   * Die Namen der Budgets mit Übertrag, die auf keinem Konto liegen — keines eingetragen,
   * oder das eingetragene gibt es nicht mehr. Ihr Stand ist reine Rechnung und wird
   * gegen keinen Kontostand gehalten. Nach Name.
   */
  readonly ohneKonto: readonly string[];
}

/**
 * Die Sicht aus einer schon gerechneten Belegung.
 *
 * Ein Budget, dessen Stand null oder im Minus ist, beansprucht nichts; liegt auf seinem
 * Konto sonst kein Budget, fehlt das Konto — es gäbe dort keine Zeile, die zu ihm gehört.
 * Ein monatliches Budget hat nie einen Anspruch (sein Rest verfällt) und kommt hier
 * nicht vor, auch nicht unter „ohne Konto".
 */
export function budgetbelegung(
  belegung: Belegungssicht,
  konten: readonly Zahlungskonto[],
  budgets: readonly Budget[],
): Budgetbelegung {
  const bekannt = new Set(konten.map((k) => k.id));
  // Welche heute sammeln, hat die Belegung schon entschieden.
  const mitUebertrag = budgets.filter((b) => belegung.arten.get(b.id) === "budget");
  const eigene = new Set(mitUebertrag.map((b) => b.id));

  const aufKonten: BudgetAufKonto[] = [];
  for (const k of konten) {
    const b = belegung.jeKonto.get(k.id);
    if (!b || !b.posten.some((p) => eigene.has(p.id))) continue;
    aufKonten.push({
      kontoId: k.id,
      konto: k.bezeichnung,
      belegung: { ...b, posten: [...b.posten].sort((x, y) => y.betrag - x.betrag) },
    });
  }

  const ohneKonto = mitUebertrag
    .filter((b) => !b.kontoId || !bekannt.has(b.kontoId))
    .map((b) => belegung.namen.get(b.id) ?? "?")
    .sort((a, b) => a.localeCompare(b));

  return { konten: aufKonten, namen: belegung.namen, arten: belegung.arten, hinweise: belegung.hinweise, ohneKonto };
}
