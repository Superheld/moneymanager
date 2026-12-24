// Historie — rückblickende Aggregation der Ist-Buchungen (Gegenstück zur zukunfts-reinen
// Projektion). Rein, ohne IO. Bündelt verbuchte Beträge je Monat nach Charakter und führt
// den realen Saldo (Σ Anfangsbestände + kumulierte Ist) über die Zeit mit.

import { addMonate, parseIso, toIso } from "../basis/datum";
import { type IstBuchung } from "./istbuchung";

const monatVon = (iso: string) => iso.slice(0, 7); // „YYYY-MM"

/**
 * Interne Umbuchung (Geld zwischen eigenen Konten) — gehört NICHT in eine Ausgaben-/
 * Einnahmen-Auswertung.
 *
 * **Erkennung ist allein die `transferId`**, also ein verknüpftes Gegenbein. Das ist
 * keine technische Abkürzung, sondern die Fachlichkeit: eine Umbuchung ohne Gegenbuchung
 * gibt es nicht. Liegt das Gegenkonto nicht im Bestand, hat das Geld den erfassten
 * Bereich verlassen — und das ist ein Abfluss, keine Verschiebung.
 *
 * Bis 2026-08-29 gab es einen zweiten Weg: „Umschichtung ohne Kategorie". Er fing
 * einseitige Umschichtungen, die der Import damals noch erzeugte. Beides ist weg — der
 * Import erzeugt sie nicht mehr (`application/buchung/umsatzVerbuchen`, Schritt 2), und
 * Migration 63 hat die vorhandenen auf ihre Richtung umgestellt.
 *
 * Was der zweite Weg nebenbei kostete: er unterschied „ungepaart" von „gewollt" allein an
 * der Kategorie. Damit war jede Umschichtung, der jemand eine Kategorie gab, plötzlich
 * eine Ausgabe — und jede, der er sie wegnahm, verschwand aus der Auswertung. Eine
 * Zuordnung, die über Sichtbarkeit entscheidet, ist zwei Dinge zugleich.
 *
 * Eine „Umschichtung MIT Kategorie" (Sparen & Anlegen) fällt weiterhin nur dann heraus,
 * wenn sie ein Gegenbein hat — sonst ist sie eine Zahlung wie jede andere.
 *
 * **Was das NICHT leistet, und das ist die offene Stelle:** ob eine Umbuchung intern ist,
 * hängt vom betrachteten Kontokreis ab. Innerhalb einer Auswahl von Konten kann dieselbe Zahlung
 * ein Transfer sein und aus Sicht der Gruppe ein Abfluss. Diese Funktion kennt den Kreis
 * nicht — sie beantwortet nur „ist es ein Transfer zwischen zwei erfassten Konten". Wer
 * gruppenweise auswertet, muss zusätzlich prüfen, ob BEIDE Beine im Kreis liegen.
 */
export function istInterneUmbuchung(b: IstBuchung): boolean {
  return b.transferId != null;
}

/** Frühester Buchungsmonat als „YYYY-MM-01", oder undefined bei leerer Liste. */
export function fruehesterMonat(buchungen: readonly IstBuchung[]): string | undefined {
  if (buchungen.length === 0) return undefined;
  let min = buchungen[0].datum;
  for (const b of buchungen) if (b.datum < min) min = b.datum;
  return monatVon(min) + "-01";
}

/**
 * Der erste VOLLE Monat mit Buchungen als „YYYY-MM-01". Liegt die erste Buchung nicht am
 * Ersten, ist ihr Monat vermutlich nur zum Teil erfasst und taugt für keinen Schnitt.
 */
export function ersterVollerMonat(buchungen: readonly Pick<IstBuchung, "datum">[]): string | undefined {
  // Der TAG der frühesten Buchung, nicht ihr Monat: genau daran hängt es.
  let erste: string | undefined;
  for (const b of buchungen) if (erste === undefined || b.datum < erste) erste = b.datum;
  if (!erste) return undefined;
  const tag = parseIso(erste);
  return toIso(tag.d === 1 ? tag : { ...addMonate({ ...tag, d: 1 }, 1), d: 1 });
}

