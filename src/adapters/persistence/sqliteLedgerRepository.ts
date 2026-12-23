// SQLite-Implementierung des Ledger-Ports (ADR-0002) — das app-seitige Ist-Journal.

import type { Aufteilung, Charakter, IstBuchung, IstQuelle, Kategorieherkunft } from "../../core";
import type {
  BuchungenNachEmpfaenger,
  BuchungenNachId,
  BuchungenNachKonto,
  BuchungenNachTransfer,
  BuchungenSammelspeichern,
  BuchungenVorhanden,
  LedgerPort,
} from "../../application/ports";
import { getDb } from "./db";
import { inTransaktion, type Anweisung } from "./transaktion";

interface AufteilungZeile {
  id: string;
  istbuchung_id: string;
  kategorie_id: string;
  betrag: number;
  notiz: string | null;
}

interface Zeile {
  id: string;
  datum: string;
  betrag: number;
  konto_id: string;
  kategorie_id: string | null;
  kategorie_herkunft: string | null;
  charakter: string;
  quelle: string;
  notiz: string | null;
  transfer_id: string | null;
  gegenkonto_id: string | null;
  roh_hash: string | null;
  zu_pruefen: number | null;
  budgetrelevant: number | null;
}


// ── Das Journal: was mit einer Buchung geschah ────────────────────────────────────────
//
// Der BELEG ist seit v44 geschützt — `umsatz_roh` wird nach dem Anlegen nicht mehr
// beschrieben. Die BUCHUNG war es nie: jede Änderung überschrieb still, jedes Löschen
// löschte wirklich, und was vorher dastand, war danach nicht mehr feststellbar. Auch
// nicht für den, der es selbst geändert hat.
//
// Protokolliert wird der GANZE Zustand, nicht der Unterschied. Ein Eintrag soll für sich
// lesbar sein; wer eine Kette von Diffs zurückrechnen muss, um den Stand von damals zu
// sehen, hat kein Protokoll, sondern eine Aufgabe.

/** Der Zustand einer Buchung samt Aufteilungen — so, wie er in der Datenbank steht. */
export type Stand = Record<string, unknown>;

/**
 * **Exportiert, weil `sqliteKontoentfernen` dasselbe braucht.** Das Journal hat genau einen
 * Schreibweg, und der soll einer bleiben: wer Buchungen löscht, muss ihren Stand so
 * festhalten, wie es `loeschen` hier tut — bis auf das letzte Feld und mit derselben
 * Sortierung, sonst stünden im Protokoll zwei Formen desselben Eintrags und der Vergleich
 * „hat sich etwas geändert" liefe auseinander. Die Alternative wäre eine zweite, nachgebaute
 * Fassung, und genau die driftet.
 */
export async function standLesen(
  db: Awaited<ReturnType<typeof getDb>>,
  id: string,
): Promise<Stand | null> {
  const zeilen = await db.select<Stand[]>("SELECT * FROM ist_buchung WHERE id = $1", [id]);
  if (zeilen.length === 0) return null;
  const teile = await db.select<Stand[]>(
    "SELECT kategorie_id, betrag, notiz FROM ist_buchung_aufteilung WHERE istbuchung_id = $1 ORDER BY kategorie_id",
    [id],
  );
  return { ...zeilen[0], aufteilungen: teile };
}

/**
 * Der Zustand, wie er nach dem Schreiben dastehen wird.
 *
 * `vertrag_id` und `vertrag_herkunft` kommen aus dem ALTEN Stand: das Ledger-Repository
 * schreibt sie nicht (das tut die Vertragszuordnung), und sie bleiben beim `ON CONFLICT`
 * unberührt. Sie hier wegzulassen liesse das Protokoll behaupten, sie seien entfernt
 * worden.
 */
function standAus(b: IstBuchung, vorher: Stand | null): Stand {
  return {
    id: b.id,
    datum: b.datum,
    betrag: b.betrag,
    konto_id: b.kontoId,
    kategorie_id: b.kategorieId ?? null,
    kategorie_herkunft: b.kategorieHerkunft ?? "automatisch",
    charakter: b.charakter,
    quelle: b.quelle,
    notiz: b.notiz ?? null,
    transfer_id: b.transferId ?? null,
    gegenkonto_id: b.gegenkontoId ?? null,
    roh_hash: b.rohHash ?? null,
    zu_pruefen: b.zuPruefen ? 1 : 0,
    budgetrelevant: b.budgetrelevant === false ? 0 : 1,
    vertrag_id: vorher?.vertrag_id ?? null,
    vertrag_herkunft: vorher?.vertrag_herkunft ?? null,
    aufteilungen: (b.aufteilungen ?? []).map((a) => ({
      kategorie_id: a.kategorieId,
      betrag: a.betrag,
      notiz: a.notiz ?? null,
    })),
  };
}

/** Rekursiv nach Schlüsseln sortiert — Arrays behalten ihre Reihenfolge. */
function sortiert(wert: unknown): unknown {
  if (Array.isArray(wert)) return wert.map(sortiert);
  if (wert === null || typeof wert !== "object") return wert;
  const quelle = wert as Record<string, unknown>;
  const raus: Record<string, unknown> = {};
  for (const k of Object.keys(quelle).sort()) raus[k] = sortiert(quelle[k]);
  return raus;
}

/**
 * JSON mit SORTIERTEN Schlüsseln.
 *
 * Ohne das Sortieren stünde jeder Eintrag in der Reihenfolge, in der er zufällig gebaut
 * wurde — `SELECT *` liefert Tabellenreihenfolge, ein Objektliteral seine eigene —, und
 * der Vergleich „hat sich etwas geändert" schlüge bei jedem Speichern an, obwohl sich
 * nichts geändert hat. Gemessen: genau das passierte.
 *
 * **Sortiert wird rekursiv, und das ist seit 2026-08-28 keine Feinheit mehr.** Vorher
 * stand hier `JSON.stringify(stand, Object.keys(stand).sort())` — die Schlüsselliste ist
 * bei `JSON.stringify` aber ein FILTER, und er gilt auf allen Ebenen. Dass die
 * Aufteilungen ihn überlebten, war Zufall: ihre drei Felder heißen zufällig wie
 * Spalten der Buchung. Ein viertes Feld an einer Aufteilung wäre aus dem Protokoll
 * verschwunden, ohne Fehler und ohne Spur — und aufgefallen wäre es erst dem, der es
 * zurückholen will.
 */
function alsText(stand: Stand): string {
  return JSON.stringify(sortiert(stand));
}

/**
 * Ein Journaleintrag — oder keiner.
 *
 * Bleibt leer, wenn sich nichts geändert hat. Ein Speichern ohne Änderung ist keine
 * Tatsache über das Geld, und ein Protokoll, das jeden Klick festhält, wird zu Rauschen,
 * in dem die echten Änderungen untergehen.
 */
export function journalAnweisung(
  id: string,
  vorher: Stand | null,
  nachher: Stand | null,
): Anweisung[] {
  const a = vorher ? alsText(vorher) : null;
  const b = nachher ? alsText(nachher) : null;
  if (a === b) return [];

  const art = vorher === null ? "angelegt" : nachher === null ? "geloescht" : "geaendert";
  return [
    {
      sql: `INSERT INTO buchung_journal (id, istbuchung_id, zeitpunkt, art, vorher, nachher)
            VALUES ($1, $2, $3, $4, $5, $6)`,
      werte: [crypto.randomUUID(), id, new Date().toISOString(), art, a, b],
    },
  ];
}

/** `$1, $2, …` für eine Liste von Werten — die Platzhalter der Naht. */
export function platzhalter(anzahl: number): string {
  return Array.from({ length: anzahl }, (_, i) => `$${i + 1}`).join(", ");
}

/**
 * Ids in Stücken abfragen — für Listen, deren Länge von aussen oder vom Bestand kommt.
 *
 * Eine Abfrage trägt nur begrenzt viele Platzhalter (je nach Bau von SQLite fast 1000 oder
 * gut 32000), und eine Seite des Kontoauszugs oder die Buchungen eines Kontos können darüber
 * liegen. Nur für Antworten, deren Reihenfolge nichts bedeutet: jedes Stück ist für sich
 * sortiert, die Stücke hintereinander nicht.
 */
export async function inStuecken<T>(
  ids: readonly string[],
  abfrage: (stueck: readonly string[]) => Promise<T[]>,
): Promise<T[]> {
  const STUECK = 500;
  const raus: T[] = [];
  for (let i = 0; i < ids.length; i += STUECK) raus.push(...(await abfrage(ids.slice(i, i + STUECK))));
  return raus;
}

/**
 * Die Ordnung des Ledgers: nach Datum, bei gleichem Datum in der Reihenfolge des Einfügens.
 *
 * Die zweite Stufe stand bis 2026-12-13 nicht da, und SQLite verspricht für Gleichstände
 * keine Reihenfolge. Gebraucht wird sie, seit es neben `alle()` gezielte Abfragen gibt
 * (`nachKonto`, `nachTransfer`): der laufende Saldo des Kontoauszugs zählt Buchungen eines
 * Tages in der Reihenfolge, in der sie kommen, und der Auszug muss mit der gezielten Abfrage
 * dieselben Salden zeigen wie mit der vollen. Ohne die zweite Stufe hinge das daran, dass
 * zwei verschiedene Abfragepläne Gleichstände zufällig gleich ordnen.
 */
const LEDGER_ORDNUNG = "ORDER BY datum, rowid";

const SPALTEN = `id, datum, betrag, konto_id, kategorie_id, kategorie_herkunft, charakter,
                quelle, notiz, transfer_id, gegenkonto_id, roh_hash, zu_pruefen,
                budgetrelevant`;

/** Zeilen und Aufteilungen zu Buchungen — dieselbe Abbildung für `alle` und `nachIds`. */
function zuBuchungen(zeilen: readonly Zeile[], teile: readonly AufteilungZeile[]): IstBuchung[] {
  const teileJeBuchung = new Map<string, Aufteilung[]>();
  for (const t of teile) {
    const liste = teileJeBuchung.get(t.istbuchung_id) ?? [];
    liste.push({ kategorieId: t.kategorie_id, betrag: t.betrag, notiz: t.notiz ?? undefined });
    teileJeBuchung.set(t.istbuchung_id, liste);
  }

  return zeilen.map(
    (z): IstBuchung => ({
      aufteilungen: teileJeBuchung.get(z.id),
      id: z.id,
      datum: z.datum,
      betrag: z.betrag,
      kontoId: z.konto_id,
      kategorieId: z.kategorie_id ?? undefined,
      kategorieHerkunft: (z.kategorie_herkunft as Kategorieherkunft | null) ?? undefined,
      charakter: z.charakter as Charakter,
      quelle: z.quelle as IstQuelle,
      notiz: z.notiz ?? undefined,
      transferId: z.transfer_id ?? undefined,
      gegenkontoId: z.gegenkonto_id ?? undefined,
      rohHash: z.roh_hash ?? undefined,
      // Nur setzen, wenn er WIRKLICH steht: `zuPruefen: false` überall wäre dasselbe
      // wie undefined, macht aber jeden Objektvergleich in Tests und jeden Diff
      // unnötig laut.
      zuPruefen: z.zu_pruefen ? true : undefined,
      // Dieselbe Zurückhaltung wie darüber, nur andersherum: die Spalte steht auf 1,
      // solange niemand etwas anderes gesagt hat, und `budgetrelevant: true` an jeder
      // Buchung wäre dasselbe wie undefined — nur lauter.
      budgetrelevant: z.budgetrelevant === 0 ? false : undefined,
    }),
  );
}

/**
 * Was das Speichern einer Buchung schreibt: Journal, Zeile, Aufteilungen — für eine wie für
 * viele (`speichern`, `speichernViele`), damit beide dasselbe ins Journal schreiben.
 */
async function speicherAnweisungen(db: Awaited<ReturnType<typeof getDb>>, b: IstBuchung): Promise<Anweisung[]> {
  const vorher = await standLesen(db, b.id);
  const nachher = standAus(b, vorher);

  return [
    ...journalAnweisung(b.id, vorher, nachher),
    {
      sql: `INSERT INTO ist_buchung
       (id, datum, betrag, konto_id, kategorie_id, kategorie_herkunft, charakter, quelle, notiz, transfer_id, gegenkonto_id, roh_hash, zu_pruefen, budgetrelevant)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     ON CONFLICT(id) DO UPDATE SET datum = excluded.datum, betrag = excluded.betrag,
       konto_id = excluded.konto_id, kategorie_id = excluded.kategorie_id,
       kategorie_herkunft = excluded.kategorie_herkunft,
       charakter = excluded.charakter, quelle = excluded.quelle, notiz = excluded.notiz,
       transfer_id = excluded.transfer_id, gegenkonto_id = excluded.gegenkonto_id,
       roh_hash = excluded.roh_hash, zu_pruefen = excluded.zu_pruefen,
       budgetrelevant = excluded.budgetrelevant`,
      werte: [
        b.id, b.datum, b.betrag, b.kontoId, b.kategorieId ?? null,
        // Die Spalte ist NOT NULL: ein fehlendes Feld heißt „automatisch" (siehe
        // core/istbuchung#Kategorieherkunft) und wird hier explizit dazu gemacht.
        b.kategorieHerkunft ?? "automatisch",
        b.charakter, b.quelle, b.notiz ?? null, b.transferId ?? null, b.gegenkontoId ?? null,
        b.rohHash ?? null,
        b.zuPruefen ? 1 : 0,
        b.budgetrelevant === false ? 0 : 1,
      ],
    },
    // Aufteilungen: ersetzen statt abgleichen. Sie sind Value Objects ohne eigene
    // Identität — welche Zeile „dieselbe" ist, ist keine sinnvolle Frage, und ein
    // Abgleich würde nur Ordnung und Ids ohne Nutzen bewahren.
    //
    // Das Löschen und das Neuanlegen stehen jetzt in derselben Klammer wie die Buchung.
    // Vorher waren es einzelne Statements: brach es dazwischen ab, stand die Buchung
    // ohne ihre Teile da, und Σ Teile ≠ Betrag — eine Invariante, die der Kern
    // voraussetzt und die niemand nachträglich reparieren kann.
    { sql: "DELETE FROM ist_buchung_aufteilung WHERE istbuchung_id = $1", werte: [b.id] },
    ...(b.aufteilungen ?? []).map((a): Anweisung => ({
      sql: `INSERT INTO ist_buchung_aufteilung (id, istbuchung_id, kategorie_id, betrag, notiz)
       VALUES ($1, $2, $3, $4, $5)`,
      werte: [crypto.randomUUID(), b.id, a.kategorieId, a.betrag, a.notiz ?? null],
    })),
  ];
}

export const sqliteLedgerRepository: LedgerPort &
  BuchungenNachId &
  BuchungenNachKonto &
  BuchungenNachTransfer &
  BuchungenNachEmpfaenger &
  BuchungenSammelspeichern &
  BuchungenVorhanden = {
  async alle() {
    const db = await getDb();
    // Aufteilungen in EINER Abfrage mitziehen statt je Buchung nachzuladen — bei 5000+
    // Buchungen wäre das sonst ein N+1 über die gesamte Ledger-Ladung.
    const [zeilen, teile] = await Promise.all([
      db.select<Zeile[]>(`SELECT ${SPALTEN} FROM ist_buchung ${LEDGER_ORDNUNG}`),
      db.select<AufteilungZeile[]>(
        `SELECT id, istbuchung_id, kategorie_id, betrag, notiz
           FROM ist_buchung_aufteilung ORDER BY rowid`,
      ),
    ]);
    return zuBuchungen(zeilen, teile);
  },
  /**
   * Nur diese Buchungen — für die Pflege der Verträge nach einem Schreibweg, der nur sie
   * geändert hat (`buchungenPflegen`). Über den Primärschlüssel und den Index der
   * Aufteilungen, kein Lauf über das Ledger. Die Liste ist kurz (ab `GEZIELT_HOECHSTENS`
   * nimmt die Pflege den vollen Weg), ein `IN` bleibt damit weit unter jeder Grenze für
   * Platzhalter.
   */
  async nachIds(ids) {
    if (ids.length === 0) return [];
    const db = await getDb();
    const liste = platzhalter(ids.length);
    const [zeilen, teile] = await Promise.all([
      db.select<Zeile[]>(`SELECT ${SPALTEN} FROM ist_buchung WHERE id IN (${liste}) ${LEDGER_ORDNUNG}`, [...ids]),
      db.select<AufteilungZeile[]>(
        `SELECT id, istbuchung_id, kategorie_id, betrag, notiz
           FROM ist_buchung_aufteilung WHERE istbuchung_id IN (${liste}) ORDER BY rowid`,
        [...ids],
      ),
    ]);
    return zuBuchungen(zeilen, teile);
  },
  /**
   * Die Buchungen EINES Kontos — für den Kontoauszug, der den laufenden Saldo über alle
   * Buchungen des Kontos rechnet und keine eines anderen braucht. Über den Index auf
   * `konto_id` (`ix_ist_buchung_konto`), die Aufteilungen über ihren auf `istbuchung_id`.
   */
  async nachKonto(kontoId) {
    const db = await getDb();
    const [zeilen, teile] = await Promise.all([
      db.select<Zeile[]>(`SELECT ${SPALTEN} FROM ist_buchung WHERE konto_id = $1 ${LEDGER_ORDNUNG}`, [kontoId]),
      db.select<AufteilungZeile[]>(
        `SELECT id, istbuchung_id, kategorie_id, betrag, notiz
           FROM ist_buchung_aufteilung
          WHERE istbuchung_id IN (SELECT id FROM ist_buchung WHERE konto_id = $1)
          ORDER BY rowid`,
        [kontoId],
      ),
    ]);
    return zuBuchungen(zeilen, teile);
  },
  /**
   * Die Beine einer Umbuchung — für den Buchungsdialog (Gegenbuchung, Belege beim Löschen).
   * Über den Index auf `transfer_id` (Migration 97); ohne ihn lief die Frage über das Ledger.
   */
  async nachTransfer(transferId) {
    const db = await getDb();
    const [zeilen, teile] = await Promise.all([
      db.select<Zeile[]>(`SELECT ${SPALTEN} FROM ist_buchung WHERE transfer_id = $1 ${LEDGER_ORDNUNG}`, [transferId]),
      db.select<AufteilungZeile[]>(
        `SELECT id, istbuchung_id, kategorie_id, betrag, notiz
           FROM ist_buchung_aufteilung
          WHERE istbuchung_id IN (SELECT id FROM ist_buchung WHERE transfer_id = $1)
          ORDER BY rowid`,
        [transferId],
      ),
    ]);
    return zuBuchungen(zeilen, teile);
  },
  /**
   * Welche dieser Buchungen es noch gibt — die Dublettenprüfung fragt das für jeden Beleg,
   * dessen Buchung sie zählen will (`ledgerVerdacht`, `gebuchteIds`). Nur die Ids über den
   * Primärschlüssel; vorher kam dafür das ganze Ledger samt Aufteilungen.
   */
  async vorhandene(ids) {
    const db = await getDb();
    const zeilen = await inStuecken([...new Set(ids)], (stueck) =>
      db.select<{ id: string }[]>(`SELECT id FROM ist_buchung WHERE id IN (${platzhalter(stueck.length)})`, [...stueck]),
    );
    return new Set(zeilen.map((z) => z.id));
  },
  /**
   * Die jüngsten Buchungen eines Empfängers — für die Einzelheiten einer Buchung. Ein Lauf
   * über die Belege in der Datenbank (für den Empfänger gibt es keinen Index), aber nur die
   * wenigen Treffer kommen heraus.
   */
  async vomEmpfaenger(gegenpartei, ausser, hoechstens) {
    const db = await getDb();
    const treffer = await db.select<{ id: string }[]>(
      `SELECT id FROM ist_buchung
        WHERE id <> $2
          AND id IN (SELECT v.istbuchung_id
                       FROM umsatz_roh r
                            JOIN umsatz_verarbeitung v ON v.umsatz_id = COALESCE(r.zahlung_id, r.id)
                      WHERE r.gegenpartei = $1)
        ORDER BY datum DESC, rowid DESC LIMIT $3`,
      [gegenpartei, ausser, hoechstens],
    );
    return (await sqliteLedgerRepository.nachIds(treffer.map((t) => t.id))).reverse();
  },
  async speichern(b: IstBuchung) {
    const db = await getDb();
    await inTransaktion(db, await speicherAnweisungen(db, b));
  },
  /** Alle in EINER Transaktion — scheitert eine, ist keine geschrieben. */
  async speichernViele(buchungen) {
    const db = await getDb();
    const anweisungen: Anweisung[] = [];
    // Erst alles lesen, dann schreiben: in der Transaktion wird nur geschrieben (`transaktion.ts`).
    for (const b of buchungen) anweisungen.push(...(await speicherAnweisungen(db, b)));
    if (anweisungen.length > 0) await inTransaktion(db, anweisungen);
  },
  async loeschen(id: string) {
    const db = await getDb();
    const vorher = await standLesen(db, id);

    await inTransaktion(db, [
      ...journalAnweisung(id, vorher, null),
      { sql: "DELETE FROM ist_buchung_aufteilung WHERE istbuchung_id = $1", werte: [id] },
      { sql: "DELETE FROM ist_buchung WHERE id = $1", werte: [id] },
    ]);
  },
};
