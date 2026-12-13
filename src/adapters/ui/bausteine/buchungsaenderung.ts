// Was eine Handlung an Buchungen geändert hat — die Auskunft, mit der ein Dialog dem
// Bildschirm darunter sagt, wie viel er nachladen muss.
//
// Bis Leitung 9 hiess jede Änderung „lade alles neu": der Rückruf `onGeaendert` trug nichts,
// und der Kontoauszug holte danach die Kontoliste und jede geladene Seite, auch wenn nur der
// Prüf-Marker einer Zeile weg war. Im Server-Betrieb kostete das für eine Handlung von
// Millisekunden mehrere Sekunden. Jetzt sagt der Rückruf, WAS sich geändert hat, und der
// Bildschirm entscheidet, was er dafür holt — eine Zeile ersetzen oder neu laden.
//
// **Zwei Arten, und die zweite ist die Vorgabe.** `zeilen` heisst: geändert haben sich nur
// diese Buchungen selbst, und an keinem Feld, das ein Saldo, ein Kontostand, eine Summe,
// ein Filter, eine Trefferzahl oder eine Reihenfolge liest. Heute ist das genau ein Weg, der
// Prüf-Marker (`zuPruefen`): er beschreibt keine Tatsache über die Zahlung, und nichts rechnet
// mit ihm (`application/buchung/pruefmarker.ts`). Alles andere ist `bestand` — auch, was
// harmlos aussieht:
//
// - **Die Notiz** ist der Name der Zeile, und die Suche des Kontoauszugs liest ihn; mit
//   einer Suche im Feld kann die Zeile herausfallen. Ausserdem speichert der Dialog sie mit
//   allen Feldern zusammen (`buchungBearbeiten`), und danach werden die Verträge gepflegt.
// - **Kategorie** und **Vertrag** ändern die Einordnung, die Kategorie dazu den Filter, und
//   beide, was ein Konto bindet (Belegung).
// - **Die Rücklage einer Buchung** ändert, was die Rücklage hat, und damit die Belegung.
// - **Eine Dublettenentscheidung** betrifft auch den Zwilling und die Zahl der Verdachtsfälle.
//
// Wer einen neuen Weg einordnet, prüft jedes Feld, das er schreibt, gegen jeden Leser — im
// Zweifel `bestand`. Ein Weg, der fälschlich `zeilen` meldet, liesse eine falsche Zahl stehen,
// bis jemand neu lädt; einer, der fälschlich `bestand` meldet, kostet nur Zeit.
//
// Ein Typ statt eines Sonderfalls für den Kontoauszug: andere Bildschirme dürfen die
// Auskunft ignorieren und wie bisher alles neu laden — ein Rückruf ohne Parameter passt
// weiter. Wer gezielt nachladen will, liest `umfang`.

/** Was eine Handlung an Buchungen geändert hat. */
export type Buchungsaenderung =
  /** Nur diese Buchungen selbst, an keinem Feld, das gerechnet, gefiltert oder sortiert wird. */
  | { readonly umfang: "zeilen"; readonly istIds: readonly string[] }
  /** Mehr, oder es ist nicht sicher: alles Gezeigte kann sich geändert haben. */
  | { readonly umfang: "bestand" };

/** Die Vorgabe für jede Änderung, die nicht ausdrücklich nur Zeilen betrifft. */
export const BESTAND_GEAENDERT: Buchungsaenderung = { umfang: "bestand" };

/** Nur der Prüf-Marker dieser Buchungen hat sich geändert. */
export function nurZeilen(istIds: readonly string[]): Buchungsaenderung {
  return { umfang: "zeilen", istIds };
}
