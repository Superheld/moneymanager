// Eine Warteschlange, die Arbeit strikt nacheinander ausführt.
//
// Der Server hat EINE Datenbankverbindung (SQLite kennt ohnehin nur einen Schreiber). Eine
// Transaktion ist dort kein Aufruf, sondern ein Zustand der Verbindung: zwischen `BEGIN`
// und `COMMIT` gehört alles, was auf dieser Verbindung läuft, zu ihr — auch ein Lesezugriff
// einer fremden Anfrage, und ein zweites `BEGIN` scheitert. Sobald eine Transaktion über
// mehrere `await`s geht (`migrate` tut es), kann Node dazwischen eine andere Anfrage
// bedienen. Die Warteschlange verhindert das: wer dran ist, ist allein, bis er fertig ist.
//
// In Rust gab es das Problem nie, weil jede Transaktion ihre eigene Verbindung aus dem
// Pool hält. Hier ersetzt die Reihenfolge, was dort die Verbindungen leisten.

export class Warteschlange {
  /** Das Ende der Kette: der nächste hängt sich daran, egal wie der vorige endete. */
  private ende: Promise<unknown> = Promise.resolve();
  private offen = 0;

  /**
   * Reiht `arbeit` ein und liefert ihr Ergebnis. Ein Fehler trifft nur den, der ihn
   * verursacht hat: die Nachfolger laufen weiter, statt an einem fremden Fehler zu
   * zerbrechen.
   */
  einreihen<T>(arbeit: () => Promise<T> | T): Promise<T> {
    this.offen++;
    const lauf = this.ende.then(arbeit);
    this.ende = lauf.then(
      () => undefined,
      () => undefined,
    );
    return lauf.finally(() => {
      this.offen--;
    });
  }

  /** Wie viel Arbeit gerade läuft oder wartet. */
  get laenge(): number {
    return this.offen;
  }

  /** Erst fertig, wenn alles bis jetzt Eingereihte durch ist. Für das Herunterfahren. */
  leerlaufen(): Promise<void> {
    return this.ende.then(() => undefined);
  }
}
