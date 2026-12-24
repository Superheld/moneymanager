// Eine Buchung, wie sie in einer Liste steht — EINE Form für jede Stelle, die Buchungen
// unter einer Auswertung zeigt (Budget in der Übersicht, Budget-Verlauf, Analyse).
//
// **Warum es das gibt.** Bis 2026-11-12 baute jede dieser Stellen ihre Zeile selbst, aus
// einem eigenen Typ (`Verbrauchsposten` plus Empfänger-Map, `Analysezeile`), und die
// Oberfläche setzte daraus je eigene Spalten zusammen. Ergebnis: dieselbe Buchung hiess
// unter einem Budget nach der Notiz und in der Analyse nach dem Empfänger, ihr Betrag
// stand einmal ohne und einmal mit Vorzeichen da, und Konto, Zweck und Vertrag kannte nur
// die Analyse. Der Umbau vom 09.11. hatte nur die FLÄCHE vereinheitlicht
// ; der Inhalt war je Stelle geblieben.
//
// Was hier entschieden wird, gilt deshalb für alle:
//
// - **Der Name** nach EINER Regel (`buchungsname`) — dieselbe wie im Kontoauszug.
// - **Der Betrag mit Vorzeichen**, und zwar der, mit dem die Buchung in DIESER Auswertung
//   wirkt: bei einer geteilten Buchung ihr Anteil. Eine Liste unter einer Summe muss sich
//   auf diese Summe addieren.
//
// Die Monatskarten und der Kontoauszug bleiben eigene Formen: dort stehen auch geplante
// Posten, die keine Buchung sind, bzw. eine Arbeitsliste mit Saldo und Bearbeiten.

import type { IstBuchung } from "../../core";
import type { Umsatz } from "../import/umsatz";

/**
 * Wie eine Buchung heisst — von der eigenen Angabe zur fremden:
 *
 *   eigene Notiz → Empfänger aus dem Import → Verwendungszweck
 *
 * Der Verwendungszweck steht in der Kette, weil ein Teil der Bankzeilen gar keinen
 * Empfänger mitbringt (MT940 füllt das Feld je nach Institut nicht); ohne ihn stünde die
 * Zeile ohne Beschriftung da, obwohl die Angabe vorhanden ist. Die Kategorie steht NICHT
 * in der Kette: sie hat ihre eigene Spalte, und als Name gelesen sähe sie aus wie ein
 * Empfänger.
 */
export function buchungsname(notiz: string | undefined, umsatz: Umsatz | undefined): string {
  return notiz || umsatz?.gegenpartei || umsatz?.verwendungszweck || "";
}

/**
 * Derselbe Name in der Liste EINES Kontos: ein Bein ohne Notiz und ohne Beleg heisst dort
 * „Umbuchung" — ohne die Stufe stünde die Zeile leer da.
 */
export function zeilenname(b: IstBuchung, umsatz: Umsatz | undefined): string {
  return buchungsname(b.notiz, umsatz) || (b.gegenkontoId ? "Umbuchung" : "");
}

