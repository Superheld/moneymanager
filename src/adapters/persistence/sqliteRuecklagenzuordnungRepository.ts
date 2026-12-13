// SQLite-Implementierung des RuecklagenzuordnungRepository-Ports (Migration 79).
//
// Im Umbau: noch von keinem Use-Case benutzt und deshalb in `dienste.ts` nicht verdrahtet.
// Was die Tabelle trägt und warum sie eine eigene ist, steht an der Migration.

import type { Ruecklagenzuordnung } from "../../core";
import type { RuecklagenzuordnungRepository, RuecklagenzuordnungenNachBuchung } from "../../application/ports";
import { getDb } from "./db";
import { inStuecken, platzhalter } from "./sqliteLedgerRepository";

interface Zeile {
  istbuchung_id: string;
  kategorie_id: string | null;
  ruecklage_id: string | null;
}

function zuZuordnung(z: Zeile): Ruecklagenzuordnung {
  return {
    istbuchungId: z.istbuchung_id,
    kategorieId: z.kategorie_id ?? undefined,
    ruecklageId: z.ruecklage_id ?? undefined,
  };
}

export const sqliteRuecklagenzuordnungRepository: RuecklagenzuordnungRepository & RuecklagenzuordnungenNachBuchung = {
  async alle() {
    const db = await getDb();
    const zeilen = await db.select<Zeile[]>(
      "SELECT istbuchung_id, kategorie_id, ruecklage_id FROM ruecklage_zuordnung ORDER BY istbuchung_id, kategorie_id",
    );
    return zeilen.map(zuZuordnung);
  },

  /**
   * Nur die Zuordnungen dieser Buchungen — die Einordnung einer Seite des Kontoauszugs oder
   * einer Buchung im Dialog fragt nur nach ihren eigenen (`zustaendigkeit` liest eine
   * Zuordnung allein über die Buchung, zu der sie gehört). Über den eindeutigen Index, der
   * mit `istbuchung_id` beginnt.
   */
  async zuBuchungen(istbuchungIds) {
    const db = await getDb();
    const zeilen = await inStuecken([...new Set(istbuchungIds)], (stueck) =>
      db.select<Zeile[]>(
        `SELECT istbuchung_id, kategorie_id, ruecklage_id FROM ruecklage_zuordnung
          WHERE istbuchung_id IN (${platzhalter(stueck.length)}) ORDER BY istbuchung_id, kategorie_id`,
        [...stueck],
      ),
    );
    return zeilen.map(zuZuordnung);
  },

  async setzen(z: Ruecklagenzuordnung) {
    const db = await getDb();
    // REPLACE und kein `ON CONFLICT(...) DO UPDATE`: der eindeutige Schlüssel ist ein
    // Ausdruck (`IFNULL(kategorie_id, '')`), und REPLACE greift bei jedem eindeutigen
    // Index, ohne ihn nennen zu müssen. Ersetzt wird dabei genau die eine Zeile desselben
    // Anteils — mehr kann es nach dem Index nicht geben.
    await db.execute(
      "INSERT OR REPLACE INTO ruecklage_zuordnung (istbuchung_id, kategorie_id, ruecklage_id) VALUES ($1,$2,$3)",
      [z.istbuchungId, z.kategorieId ?? null, z.ruecklageId ?? null],
    );
  },

  async entfernen(istbuchungId: string, kategorieId?: string) {
    const db = await getDb();
    // Über denselben Ausdruck wie der Index: `kategorie_id = NULL` träfe nie etwas.
    await db.execute(
      "DELETE FROM ruecklage_zuordnung WHERE istbuchung_id = $1 AND IFNULL(kategorie_id, '') = $2",
      [istbuchungId, kategorieId ?? ""],
    );
  },
};
