// Der Lesespeicher des Servers (ein Cache): dieselbe Abfrage mit denselben Werten liest die
// Datenbank nur einmal, bis jemand schreibt.
//
// **Warum es ihn gibt.** Ein lesender Aufruf verbringt den grösseren Teil seiner Zeit damit,
// Zeilen aus der Datei zu holen, nicht mit Rechnen. Auf einem Rechner ohne Krypto-Erweiterung
// (der Raspberry Pi 4) entschlüsselt SQLCipher dabei jede Seite in Software. Und dieselben
// Tabellen werden mehrfach gelesen: ein Use-Case liest die Buchungen in jedem seiner Schritte
// neu (die Verträge in vier), und jeder Bildschirm liest sie wieder. Zwischen zwei
// Schreibvorgängen ist die Antwort jedes Mal dieselbe.
//
// **Warum er im Server sitzt und nicht in den Repositories.** Die Repositories sind dieselben
// wie in der Desktop-App und wissen nicht, wer sonst noch schreibt. Die Naht des Servers weiss
// es: jeder Schreibvorgang dieses Prozesses läuft durch sie (`datenbank.ts` leert den Speicher
// bei `execute`, `transaktion`, `schemasitzung` und `exklusiv`), und was ein anderer Prozess
// schreibt (die Kommandozeile `geraete`, eine eigene Verbindung), zeigt `PRAGMA data_version`.
// Die Desktop-App hat ihre eigene Naht in Rust und bleibt, wie sie ist.
//
// **Warum Kopien.** Ein Use-Case darf die Zeilen, die er bekommt, verändern; ohne Kopie
// veränderte er damit die Antwort für den nächsten.
//
// **Warum eine Grenze.** Abfragen mit einer Id als Wert legen je Id einen Eintrag an. Ohne
// Grenze wüchse der Speicher mit jedem Aufruf; mit ihr fällt der am längsten unbenutzte heraus.

type Zeile = Record<string, unknown>;

/** Wie viele Abfragen der Speicher hält, bevor die am längsten unbenutzte herausfällt. */
export const LESESPEICHER_GRENZE = 256;

/**
 * Der Schlüssel einer Abfrage: der Text und die Werte. Die Werte als JSON, wie `binden` sie
 * ohnehin behandelt (`undefined` wie `null`); ein BigInt bekommt ein eigenes Zeichen, weil
 * JSON ihn nicht kennt.
 */
export function speicherschluessel(sql: string, werte: readonly unknown[]): string {
  return `${sql}\u0000${JSON.stringify(werte, (_, w: unknown) => (typeof w === "bigint" ? `${w}n` : w))}`;
}

/**
 * Nur eine Abfrage, die mit `SELECT` oder `WITH` beginnt, kommt in den Speicher. Ein `PRAGMA`
 * kann eine Einstellung der Verbindung ändern oder lesen, die sich ohne Schreibvorgang ändert;
 * ob SQLite ein Statement „nur lesend“ nennt, entscheidet zusätzlich `datenbank.ts`.
 */
export function istSpeicherbar(sql: string): boolean {
  return /^\s*(SELECT|WITH)\b/i.test(sql);
}

function kopieren(zeilen: readonly Zeile[]): Zeile[] {
  return zeilen.map((zeile) => {
    const kopie: Zeile = { ...zeile };
    // Ein BLOB kommt als Zahlenliste (`zeileNormieren`): die einzige Spalte, die kein Grundwert ist.
    for (const [spalte, wert] of Object.entries(kopie)) if (Array.isArray(wert)) kopie[spalte] = [...wert];
    return kopie;
  });
}

export class Lesespeicher {
  private readonly eintraege = new Map<string, readonly Zeile[]>();

  constructor(private readonly grenze = LESESPEICHER_GRENZE) {}

  /** Eine Kopie der gespeicherten Zeilen, oder `undefined`, wenn die Abfrage nicht darin ist. */
  holen(schluessel: string): Zeile[] | undefined {
    const zeilen = this.eintraege.get(schluessel);
    if (zeilen === undefined) return undefined;
    // Nach hinten stellen: die Map hält die Reihenfolge des Einfügens, vorn steht der am längsten unbenutzte.
    this.eintraege.delete(schluessel);
    this.eintraege.set(schluessel, zeilen);
    return kopieren(zeilen);
  }

  /** Legt die Zeilen ab und gibt dem Aufrufer eine Kopie; das Original behält der Speicher. */
  ablegen(schluessel: string, zeilen: readonly Zeile[]): Zeile[] {
    this.eintraege.set(schluessel, zeilen);
    if (this.eintraege.size > this.grenze) {
      const aeltester = this.eintraege.keys().next().value;
      if (aeltester !== undefined) this.eintraege.delete(aeltester);
    }
    return kopieren(zeilen);
  }

  leeren(): void {
    this.eintraege.clear();
  }

  get groesse(): number {
    return this.eintraege.size;
  }
}
