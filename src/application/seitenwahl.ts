// Welche Zeilen einer langen Liste geholt werden — für jede Liste, die mit dem Bestand
// wächst (Kontoauszug, Herkunft der Zeilen eines Kontos).
//
// Eine solche Liste geht nie ganz über die Tür, sondern seitenweise: der Use-Case rechnet
// über alles (Filter, laufender Saldo, Zählung), geliefert wird ein Ausschnitt. Die Regel
// steht in `adapters/ui/CLAUDE.md`, „Die Oberfläche zeigt nur an".
//
// Gezählt wird nach Position in der gefilterten Liste, nicht nach einem Schlüssel der
// letzten Zeile: die Listen sind nach Datum geordnet, und viele Zeilen teilen sich einen
// Tag. Eine Position ist dafür eindeutig; schreibt zwischen zwei Seiten jemand anderes
// etwas hinzu, verschiebt sie sich um diese Zeile (die Oberfläche lässt eine doppelte weg).

/** Ab der wievielten Zeile (ab 0) und wie viele. */
export interface Seitenwahl {
  readonly ab: number;
  readonly anzahl: number;
}

/**
 * Eine Seitenwahl kommt von aussen (im Server-Betrieb über die Leitung) und wird geprüft.
 *
 * `hoechstens`: die grösste Seite, die ein Aufruf hergibt. Mehr zu verlangen ist ein Fehler
 * und wird nicht still gekürzt — wer hundert fragt und zwanzig bekommt, blättert falsch weiter.
 */
export function seitePruefen(s: Seitenwahl, hoechstens = Infinity): void {
  if (!Number.isInteger(s.ab) || s.ab < 0 || !Number.isInteger(s.anzahl) || s.anzahl < 1 || s.anzahl > hoechstens) {
    throw new Error(`Ungültige Seitenwahl: ab ${s.ab}, anzahl ${s.anzahl}`);
  }
}
