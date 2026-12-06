// Die Sperre nach Fehlversuchen: je Gerät, im Speicher.
//
// **Wozu.** Das Server-Passwort ist das Einzige, was ein gestohlenes Verwaltungsgerät noch
// von einem Angreifer trennt; wer es ungebremst raten dürfte, bräuchte nur Zeit. Dasselbe
// gilt für den Freigabecode (sechs Zeichen), den ein Verwaltungsgerät über das Netz eingibt:
// am Server gab es bisher keinen Weg, ihn zu raten, über die Verwaltung gibt es einen, und er
// braucht dieselbe Bremse.
//
// **Fünf Fehlversuche innerhalb von 15 Minuten, dann gesperrt bis 15 Minuten nach dem
// letzten.** Die Sperre trifft auch den richtigen Versuch: liesse sie ihn durch, hätte ein
// Angreifer nach jedem Fehlversuch einfach weitergeraten und die Sperre nur als Hinweis
// gelesen. Ein Erfolg setzt den Zähler zurück.
//
// **Je Gerät, nicht je Adresse.** Hinter `tailscale serve` kommen alle Anfragen von
// derselben Adresse; ein Zähler je Adresse sperrte entweder alle oder keinen. Ein Gerät mit
// dem Recht `verwalten` ist ausserdem schon angemeldet — gezählt wird, wer es ist.
//
// **Im Speicher, nicht in der Datenbank.** Ein Neustart des Servers hebt die Sperre auf. Das
// ist hier hinnehmbar: der Neustart ist ein Eingriff des Betreibers, nicht des Angreifers,
// und eine Tabelle für Zähler wäre ein weiterer Schreibzugriff bei jedem Fehlversuch. Der
// Speicher bleibt klein: es gibt nur so viele Einträge wie Verwaltungsgeräte, und abgelaufene
// werden beim nächsten Zugriff geräumt.

export const MAX_FEHLVERSUCHE = 5;
export const SPERRZEIT_MS = 15 * 60 * 1000;

interface Stand {
  anzahl: number;
  seit: number;
  gesperrtBis: number;
}

export class Sperre {
  private readonly staende = new Map<string, Stand>();

  /** Wie lange der Schlüssel noch gesperrt ist, in Millisekunden; 0, wenn er es nicht ist. */
  verbleibend(schluessel: string, jetzt: Date): number {
    const stand = this.staende.get(schluessel);
    if (!stand) return 0;
    const t = jetzt.getTime();
    if (stand.gesperrtBis > t) return stand.gesperrtBis - t;
    // Abgelaufen: entweder die Sperre oder das Beobachtungsfenster ohne Sperre.
    if (stand.gesperrtBis > 0 || stand.seit + SPERRZEIT_MS <= t) this.staende.delete(schluessel);
    return 0;
  }

  /** Zählt einen Fehlversuch; gibt zurück, ob der Schlüssel damit gesperrt ist. */
  fehlschlag(schluessel: string, jetzt: Date): boolean {
    const t = jetzt.getTime();
    this.verbleibend(schluessel, jetzt); // räumt Abgelaufenes
    const stand = this.staende.get(schluessel) ?? { anzahl: 0, seit: t, gesperrtBis: 0 };
    stand.anzahl += 1;
    if (stand.anzahl >= MAX_FEHLVERSUCHE) stand.gesperrtBis = t + SPERRZEIT_MS;
    this.staende.set(schluessel, stand);
    return stand.gesperrtBis > 0;
  }

  erfolg(schluessel: string): void {
    this.staende.delete(schluessel);
  }
}
