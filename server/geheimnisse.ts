// Die Tabelle `server_geheimnis` (Migration 94): was nur der Server hält und was über keine
// Leitung zurückkommt.
//
// **Schlüssel-Wert, damit jedes weitere Geheimnis nur ein Eintrag ist.** Heute steht dort der
// Hash des Server-Passworts (`passwort.ts`); mit Stufe 3b kommen die Produktnummer der DK und
// die PINs der Bankzugänge dazu, und dafür braucht es keine Migration mehr. Die Namen stehen
// als Konstanten bei dem, der sie benutzt — nicht frei im Code verstreut, damit eine Suche
// nach dem Namen jeden Zugriff findet.
//
// **Hier gibt es nur Lesen und Schreiben, nie Auflisten.** Wer einen Namen nicht kennt, kann
// ihn nicht erfragen; und kein Aufruf der Leitung führt hierher (die Verwaltung kennt nur
// `passwortGesetzt`, nie den Wert). Der Wert liegt in der verschlüsselten Datenbank
// (SQLCipher); ob er zusätzlich gehasht ist, entscheidet, wer ihn braucht: ein Passwort wird
// nur GEPRÜFT (Hash), eine PIN muss BENUTZT werden (Klartext in der Datenbank).

import type { Datenbankzugang } from "../src/adapters/persistence/naht";

/** Der Wert zu diesem Namen, oder `null`, wenn es ihn nicht gibt. */
export async function geheimnisLesen(db: Datenbankzugang, name: string): Promise<string | null> {
  const zeilen = await db.select<{ wert: string }[]>("SELECT wert FROM server_geheimnis WHERE name = $1", [name]);
  return zeilen[0]?.wert ?? null;
}

/** Setzt oder ersetzt den Wert. `geaendert_am` sagt, seit wann — ohne den Wert zu zeigen. */
export async function geheimnisSetzen(db: Datenbankzugang, name: string, wert: string, jetzt: Date): Promise<void> {
  await db.execute(
    `INSERT INTO server_geheimnis (name, wert, geaendert_am) VALUES ($1, $2, $3)
     ON CONFLICT(name) DO UPDATE SET wert = excluded.wert, geaendert_am = excluded.geaendert_am`,
    [name, wert, jetzt.toISOString()],
  );
}

/** Löscht einen Eintrag; gibt es ihn nicht, ist nichts zu tun. */
export async function geheimnisLoeschen(db: Datenbankzugang, name: string): Promise<void> {
  await db.execute("DELETE FROM server_geheimnis WHERE name = $1", [name]);
}

/**
 * Seit wann die genannten Einträge stehen — NIE ihr Wert. Der Aufrufer nennt die Namen; wer
 * einen nicht kennt, kann ihn auch hier nicht erfragen (es bleibt bei „nie Auflisten“). Für
 * die Auskunft der Verwaltung („hinterlegt seit …“): die Abfrage wählt `wert` gar nicht
 * erst aus, ein Wert berührt den Weg dorthin nie.
 */
export async function geheimnisStaende(db: Datenbankzugang, namen: readonly string[]): Promise<Map<string, string>> {
  const staende = new Map<string, string>();
  for (const name of namen) {
    const zeilen = await db.select<{ geaendert_am: string }[]>("SELECT geaendert_am FROM server_geheimnis WHERE name = $1", [name]);
    if (zeilen[0]) staende.set(name, zeilen[0].geaendert_am);
  }
  return staende;
}
