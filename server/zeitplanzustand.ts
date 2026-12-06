// Der Zustand des täglichen Abrufs in der Datenbank: die Einstellung (an/aus, Uhrzeit) und je
// Bankzugang der letzte Lauf samt „Freigabe nötig seit" (Tabellen `server_zeitplan` und
// `server_zeitplan_zugang`, Migration 96; Gründe für die Wahl der Tabellen in `zeitplan.ts`).
//
// Eigene Datei, damit `abruf.ts` (nimmt „Freigabe nötig" nach einem Erfolg weg) und `zeitplan.ts`
// (benutzt `abruf.ts`) einander nicht ziehen.

import type { Datenbankzugang } from "../src/adapters/persistence/naht";

export const UHRZEIT_VORGABE = "06:00";

export type Zeitplanergebnis = "ok" | "freigabeNoetig" | "pinFehlt" | "fehler" | "uebersprungen";

export interface Zeitplaneinstellung {
  readonly an: boolean;
  /** `HH:MM`, Berlin. */
  readonly uhrzeit: string;
}

/** Der Zustand eines Zugangs: sein letzter Lauf und seit wann eine Freigabe fehlt. */
export interface Zugangslauf {
  readonly zugangId: string;
  readonly bezeichnung: string;
  /** Ob dieser Zugang nachts abgerufen wird (Schalter am Zugang, vorgabe aus). */
  readonly taeglich: boolean;
  readonly laufAm: string | null;
  readonly ergebnis: Zeitplanergebnis | null;
  /** Der Schlüssel (`FachlicherFehler.code`) bei `fehler` und `uebersprungen`; sonst `null`. */
  readonly fehler: string | null;
  readonly freigabeSeit: string | null;
}

const UHRZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Die Uhrzeit in Form `HH:MM` (24 Stunden), sonst `null`. */
export function uhrzeitGeprueft(wert: unknown): string | null {
  return typeof wert === "string" && UHRZEIT.test(wert) ? wert : null;
}

export async function einstellungLesen(db: Datenbankzugang): Promise<Zeitplaneinstellung> {
  const z = await db.select<{ an: number; uhrzeit: string }[]>("SELECT an, uhrzeit FROM server_zeitplan WHERE id = 1");
  // Die Zeile legt die Migration an; fehlt sie trotzdem, gilt die Vorgabe statt eines Absturzes.
  return z[0] ? { an: z[0].an !== 0, uhrzeit: z[0].uhrzeit } : { an: true, uhrzeit: UHRZEIT_VORGABE };
}

export async function einstellungSetzen(db: Datenbankzugang, neu: Partial<Zeitplaneinstellung>): Promise<Zeitplaneinstellung> {
  const alt = await einstellungLesen(db);
  const an = neu.an ?? alt.an;
  const uhrzeit = neu.uhrzeit ?? alt.uhrzeit;
  await db.execute(
    `INSERT INTO server_zeitplan (id, an, uhrzeit) VALUES (1, $1, $2)
     ON CONFLICT(id) DO UPDATE SET an = excluded.an, uhrzeit = excluded.uhrzeit`,
    [an, uhrzeit],
  );
  return { an, uhrzeit };
}

export async function letzterStartTag(db: Datenbankzugang): Promise<string | null> {
  const z = await db.select<{ t: string | null }[]>("SELECT letzter_start_tag AS t FROM server_zeitplan WHERE id = 1");
  return z[0]?.t ?? null;
}

export async function startTagMerken(db: Datenbankzugang, tag: string): Promise<void> {
  await db.execute("UPDATE server_zeitplan SET letzter_start_tag = $1 WHERE id = 1", [tag]);
}

/**
 * Alle FinTS-Zugänge mit ihrem Schalter und, falls es einen gibt, dem letzten Lauf. Auch die
 * ohne Lauf stehen da: wer den Schalter umlegen will, muss den Zugang sehen.
 */
export async function laeufeLesen(db: Datenbankzugang): Promise<Zugangslauf[]> {
  const zeilen = await db.select<
    {
      id: string;
      bezeichnung: string;
      taeglicher_abruf: number;
      lauf_am: string | null;
      ergebnis: Zeitplanergebnis | null;
      fehler: string | null;
      freigabe_seit: string | null;
    }[]
  >(
    `SELECT b.id, b.bezeichnung, b.taeglicher_abruf, s.lauf_am, s.ergebnis, s.fehler, s.freigabe_seit
       FROM bankzugang b LEFT JOIN server_zeitplan_zugang s ON s.zugang_id = b.id
      WHERE b.art = 'fints'
      ORDER BY b.bezeichnung, b.id`,
  );
  return zeilen.map((z) => ({
    zugangId: z.id,
    bezeichnung: z.bezeichnung,
    taeglich: z.taeglicher_abruf !== 0,
    laufAm: z.lauf_am,
    ergebnis: z.ergebnis,
    fehler: z.fehler,
    freigabeSeit: z.freigabe_seit,
  }));
}

/**
 * Schaltet den täglichen Abruf eines Zugangs. `false`, wenn es den Zugang nicht gibt. Aus
 * nimmt auch ein offenes „Freigabe nötig" weg: für einen Zugang, den der Server nachts nicht
 * abruft, gibt es keine Freigabe, die nachts fehlen könnte.
 */
export async function taeglichSetzen(db: Datenbankzugang, zugangId: string, an: boolean): Promise<boolean> {
  const da = await db.select<{ id: string }[]>("SELECT id FROM bankzugang WHERE id = $1", [zugangId]);
  if (da.length === 0) return false;
  await db.execute("UPDATE bankzugang SET taeglicher_abruf = $1 WHERE id = $2", [an, zugangId]);
  if (!an) await freigabeLoeschen(db, zugangId);
  return true;
}

/** Wo eine Freigabe fehlt: für jedes entsperrte Gerät (`abruf.ts`, `freigaben`). */
export async function freigabenOffen(db: Datenbankzugang): Promise<{ zugangId: string; seit: string }[]> {
  const z = await db.select<{ zugang_id: string; freigabe_seit: string }[]>(
    "SELECT zugang_id, freigabe_seit FROM server_zeitplan_zugang WHERE freigabe_seit IS NOT NULL ORDER BY freigabe_seit",
  );
  return z.map((x) => ({ zugangId: x.zugang_id, seit: x.freigabe_seit }));
}

/** Nimmt „Freigabe nötig" weg. Gibt es für den Zugang nichts, ist nichts zu tun. */
export async function freigabeLoeschen(db: Datenbankzugang, zugangId: string): Promise<void> {
  await db.execute("UPDATE server_zeitplan_zugang SET freigabe_seit = NULL WHERE zugang_id = $1 AND freigabe_seit IS NOT NULL", [zugangId]);
}

export async function laufSchreiben(db: Datenbankzugang, zugangId: string, ergebnis: Zeitplanergebnis, fehler: string | null, jetzt: Date): Promise<void> {
  const zeit = jetzt.toISOString();
  // „Freigabe nötig seit" bleibt, solange sie offen ist: der erste Zeitpunkt zählt, nicht der
  // jeder weiteren Nacht. `ok` nimmt sie weg, jedes andere Ergebnis lässt sie unberührt.
  await db.execute(
    `INSERT INTO server_zeitplan_zugang (zugang_id, lauf_am, ergebnis, fehler, freigabe_seit) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT(zugang_id) DO UPDATE SET lauf_am = excluded.lauf_am, ergebnis = excluded.ergebnis, fehler = excluded.fehler,
       freigabe_seit = CASE excluded.ergebnis
         WHEN 'ok' THEN NULL
         WHEN 'freigabeNoetig' THEN COALESCE(server_zeitplan_zugang.freigabe_seit, excluded.freigabe_seit)
         ELSE server_zeitplan_zugang.freigabe_seit END`,
    [zugangId, zeit, ergebnis, fehler, ergebnis === "freigabeNoetig" ? zeit : null],
  );
}

