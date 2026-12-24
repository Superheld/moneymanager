// Die Gegenseiten einer Umbuchung (`paarungskandidaten`): was als andere Seite infrage kommt, die
// nächste zuerst und mit einer Obergrenze — gegen dieselbe Regel über den ganzen Bestand.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import { sqliteLedgerRepository } from "./persistence/sqliteLedgerRepository";
import { sqliteUmsatzRepository } from "./persistence/sqliteImportRepositories";
import { paarungsKandidaten } from "../application/buchung/umbuchungAusBuchung";
import { belegZuBuchung } from "../application/buchung/belegZuBuchung";
import { MAX_GEGENBEINKANDIDATEN } from "../application/buchung/gegenbeinkandidaten";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

/** Fester Stichtag, wie im Wächter über den Spielstand (`seed.test.ts`). */
const STICHTAG = new Date(2026, 5, 15);

let SQL: SqlJsStatic;
let db: Database;
beforeAll(async () => {
  const require = createRequire(import.meta.url);
  SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
});
beforeEach(() => {
  db = new SQL.Database();
  for (const m of MIGRATIONS) for (const sql of m.sql) db.run(sql);
  seedEinspielen(db, STICHTAG);
  halter.setzen(pluginApi(db));
});

/** Freie Beine mit Gegenbetrag, eines ausserhalb der Tage — der Spielstand paart alles. */
function kandidatenAnlegen() {
  const buchung = (id: string, datum: string, betrag: number, konto: string) =>
    db.run(
      "INSERT INTO ist_buchung (id, datum, betrag, konto_id, kategorie_id, charakter, quelle, kategorie_herkunft, zu_pruefen, notiz) VALUES (?, ?, ?, ?, NULL, 'Umschichtung', 'manuell', 'manuell', 0, ?)",
      [id, datum, betrag, konto, `Vibora ${id}`],
    );
  buchung("kand-ab", "2026-06-08", -47110, "konto-giro");
  buchung("kand-zu-nah", "2026-06-09", 47110, "konto-tagesgeld");
  buchung("kand-zu-fern", "2026-06-01", 47110, "konto-kk");
  buchung("kand-zu-ausserhalb", "2026-05-01", 47110, "konto-tagesgeld");
}

describe("Die Gegenseiten einer Umbuchung", () => {
  it("paarungskandidaten: dieselben Gegenbuchungen wie über den ganzen Bestand, nach Nähe, mit dem Empfänger", async () => {
    kandidatenAnlegen();
    const [buchungen, belege] = [await sqliteLedgerRepository.alle(), belegZuBuchung(await sqliteUmsatzRepository.alle())];
    for (const b of buchungen.filter((x, i) => x.id.startsWith("kand-") || i % 11 === 0)) {
      const erwartet = paarungsKandidaten(buchungen, b).slice(0, MAX_GEGENBEINKANDIDATEN);
      const jetzt = await dienste.paarungskandidaten(b.id);
      expect(jetzt.map((k) => k.buchung), b.id).toEqual(erwartet);
      expect(jetzt.map((k) => k.bezeichnung)).toEqual(erwartet.map((k) => belege.get(k.id)?.gegenpartei || k.notiz || ""));
    }
    expect((await dienste.paarungskandidaten("kand-ab")).map((k) => k.buchung.id)).toEqual(["kand-zu-nah", "kand-zu-fern"]);
  });

  it("bleibt unter der Obergrenze, auch wenn viele passen", async () => {
    for (let i = 0; i < MAX_GEGENBEINKANDIDATEN + 5; i++) {
      db.run(
        "INSERT INTO ist_buchung (id, datum, betrag, konto_id, kategorie_id, charakter, quelle, kategorie_herkunft, zu_pruefen) VALUES (?, '2026-06-09', 31337, 'konto-tagesgeld', NULL, 'Umschichtung', 'manuell', 'manuell', 0)",
        [`viele-${String(i).padStart(2, "0")}`],
      );
    }
    db.run(
      "INSERT INTO ist_buchung (id, datum, betrag, konto_id, kategorie_id, charakter, quelle, kategorie_herkunft, zu_pruefen) VALUES ('viele-ab', '2026-06-09', -31337, 'konto-giro', NULL, 'Umschichtung', 'manuell', 'manuell', 0)",
    );
    expect(await dienste.paarungskandidaten("viele-ab")).toHaveLength(MAX_GEGENBEINKANDIDATEN);
  });
});
