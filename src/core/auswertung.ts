/**
 * Auswertungen über einen Zeitraum — die Fragen, die man einem Haushalt stellt.
 *
 * Sie liegen DIREKT in `src/core/` und nicht in einem Bereichsordner, weil jede von
 * ihnen über mehrere Bereiche rechnet: Buchungen gegen Verträge, Kategorien gegen
 * Budgets, Konten gegen Ausgaben. Dieselbe Begründung wie bei `monatsausblick.ts`.
 *
 * ## Das Vorzeichen, einmal für alle Funktionen hier
 *
 * Eine Ist-Buchung trägt ihr Vorzeichen selbst (Abfluss negativ). Eine Rangliste von
 * Ausgaben liest sich mit negativen Zahlen aber schlecht, und ein Balken bräuchte
 * trotzdem einen Betrag. Deshalb dreht jede AUSGABEN-Größe hier das Vorzeichen um —
 * **durch Negieren der Summe, nie mit `Math.abs`**:
 *
 *     summe = -(Σ vorzeichenbehaftete Beträge)
 *
 * Der Unterschied ist der ganze Punkt. Wer im Zeitraum 200 ausgegeben und 50 erstattet
 * bekommen hat, steht mit 150 da. Mit `Math.abs` je Buchung stünden dort 250, und aus
 * „es kam Geld zurück" würde „es wurde noch mehr ausgegeben". Eine Kategorie, die im
 * Zeitraum unterm Strich Geld zurückgebracht hat, bekommt hier folgerichtig eine
 * NEGATIVE Ausgabe — dieselbe Regel wie bei `Verbrauchsposten.betrag`.
 */

import type { Cent } from "./basis/geld";
import { parseIso } from "./basis/datum";
import type { Kategorie } from "./kategorien/kategorie";
import type { Einordnung } from "./einordnung";

/** Der Monat einer ISO-Datumsangabe: „2026-08-13" → „2026-08". */
function monat(iso: string): string {
  return iso.slice(0, 7);
}

/** Wie viele Monate das Fenster umfasst — mindestens einer. */
export function monateImFenster(von: string, bis: string): number {
  const a = parseIso(von);
  const b = parseIso(bis);
  return Math.max(1, (b.y - a.y) * 12 + (b.m - a.m) + 1);
}

// ---------------------------------------------------------------- Kennzahlen

// ------------------------------------------------------------- Fest und frei

// ---------------------------------------------------------------- Empfänger

// ------------------------------------------------------------ Kategorien: wie oft

// ------------------------------------------------------------------ Ausreisser

// ------------------------------------------------------------------- Budgets

/** Eine Kategorie mit ungeplanten Anteilen im Zeitraum. */
export interface UngeplantJeKategorie {
  readonly kategorieId?: string;
  readonly name: string;
  /** Als Ausgabe: positiv heisst „ging raus" — durch Negieren der Summe, siehe oben. */
  readonly summe: Cent;
  /** Wie viele Anteile — eine geteilte Buchung zählt je Anteil in ihrer Kategorie. */
  readonly anzahl: number;
  /** Wie viele davon auf eine Zuordnung zu einer Rücklage warten (`wartetAuf`). */
  readonly wartend: number;
  /** Die Anteile selbst, jüngster zuerst — für die Liste unter der Zeile. */
  readonly anteile: readonly Einordnung[];
}

/**
 * Was im Zeitraum UNGEPLANT war, nach Kategorie — weder Vertrag noch Budget noch
 * Rücklage.
 *
 * **Die Menge kommt aus der Einordnung (`einordnung.ts`) und aus nichts sonst**: die
 * Anteile der Art `ungeplant`, dieselben, die die Monatskarten der Übersicht in ihrer
 * Zeile „Ungeplant" zeigen. Bis 2026-11-22 rechnete diese Auswertung als
 * `blindeFlecken` eine eigene Menge — Aufwand ohne Vertrag und ohne budgetierte
 * Kategorie —, und eine Ausgabe, die eine Rücklage trug, stand hier als ungeplant,
 * während die Übersicht sie als Entnahme führte. Zwei Mengen für dieselbe Frage.
 *
 * Ein Anteil, der auf eine Zuordnung WARTET, gehört dazu: die Ergebnisrechnung zählt
 * ihn als ungeplant, bis jemand wählt. Er wird mitgezählt und zusätzlich gezählt
 * (`wartend`), damit sichtbar ist, dass hier keine Rücklage fehlt, sondern eine Wahl.
 *
 * Erstattungen bleiben drin und senken die Summe — dieselbe Vorzeichenregel wie
 * überall hier. Eine Kategorie, die unterm Strich Geld zurückgebracht hat, steht mit
 * negativer Summe da und am Ende der Liste.
 */
export function ungeplantNachKategorie(
  einordnungen: readonly Einordnung[],
  kategorien: readonly Kategorie[],
  von: string,
  bis: string,
): UngeplantJeKategorie[] {
  const vonM = monat(von);
  const bisM = monat(bis);
  const byId = new Map(kategorien.map((k) => [k.id, k]));
  const gruppen = new Map<string, Einordnung[]>();

  for (const x of einordnungen) {
    if (x.art !== "ungeplant") continue;
    const m = monat(x.buchung.datum);
    if (m < vonM || m > bisM) continue;
    const key = x.kategorieId ?? "__ohne__";
    const liste = gruppen.get(key) ?? [];
    liste.push(x);
    gruppen.set(key, liste);
  }

  return [...gruppen.values()]
    .map((liste): UngeplantJeKategorie => {
      const id = liste[0].kategorieId;
      return {
        kategorieId: id,
        name: (id && byId.get(id)?.name) || "—",
        summe: -liste.reduce((s, x) => s + x.betrag, 0) || 0,
        anzahl: liste.length,
        wartend: liste.filter((x) => x.wartetAuf).length,
        anteile: [...liste].sort((a, b) => b.buchung.datum.localeCompare(a.buchung.datum)),
      };
    })
    .sort((a, b) => b.summe - a.summe);
}

// ------------------------------------------------------------------ Verträge

// ------------------------------------------------------------ Blick nach vorn

