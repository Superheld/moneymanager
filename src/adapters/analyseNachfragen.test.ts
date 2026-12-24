// Was die Monate gekostet haben (`analysekosten`), gegen dieselbe Rechnung über den ganzen
// Bestand: geladen über dieselben Repositories, gerechnet mit denselben reinen Funktionen, für
// jeden Zeitraum. Über die Tür kommt nur das Ergebnis (`ui/CLAUDE.md`, „Die Oberfläche zeigt
// nur an").

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type SqlJsStatic } from "sql.js";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import { sqliteLedgerRepository } from "./persistence/sqliteLedgerRepository";
import { sqliteKategorieRepository, sqliteZahlungskontoRepository } from "./persistence/sqliteStammdatenRepositories";
import { sqliteVertragszuordnungRepository, sqliteVertragserkennungRepository } from "./persistence/sqliteVertragZuordnungRepositories";
import { sqliteVertragRepository } from "./persistence/sqliteVertragRepository";
import { sqliteBudgetRepository } from "./persistence/sqliteBudgetRepository";
import { sqliteZahlungsregelRepository } from "./persistence/sqliteZahlungsregelRepository";
import { sqliteRuecklagenRepository } from "./persistence/sqliteRuecklagenRepository";
import { sqliteRuecklagenzuordnungRepository } from "./persistence/sqliteRuecklagenzuordnungRepository";
import { sqliteVormerkungRepository } from "./persistence/sqliteVormerkungRepository";
import { sqliteDepotRepository } from "./persistence/sqliteDepotRepository";
import { sqliteVermoegenRepository } from "./persistence/sqliteVermoegenRepository";
import { sqliteVorsorgeRepository } from "./persistence/sqliteVorsorgeRepository";
import { sqliteKontozuordnungRepository } from "./persistence/sqliteBankzugangRepositories";
import { analyseFenster, analyseKostenverlauf, analyseLaden, type Analysebasis, type Zeitraum } from "../application/analysesichten";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

/** Fester Stichtag, wie im Wächter über den Spielstand (`seed.test.ts`). */
const STICHTAG = new Date(2026, 5, 15);
const HEUTE = "2026-06-15";
const ZEITRAEUME: readonly Zeitraum[] = ["12", "24", "jahr", "alles"];

/** Alles, woraus gerechnet wird, über dieselben Repositories wie in `dienste`. */
function ganzerBestand(): Promise<Analysebasis> {
  const vermoegensbestand = {
    vermoegenRepo: sqliteVermoegenRepository,
    vertragRepo: sqliteVertragRepository,
    kontoRepo: sqliteZahlungskontoRepository,
    ledger: sqliteLedgerRepository,
    depotRepo: sqliteDepotRepository,
    kontozuordnungen: () => sqliteKontozuordnungRepository.alle(),
  };
  return analyseLaden({
    ledger: sqliteLedgerRepository,
    kontoRepo: sqliteZahlungskontoRepository,
    kategorieRepo: sqliteKategorieRepository,
    zuordnungRepo: sqliteVertragszuordnungRepository,
    budgetRepo: sqliteBudgetRepository,
    regelRepo: sqliteZahlungsregelRepository,
    ruecklagenRepo: sqliteRuecklagenRepository,
    ruecklagenzuordnungRepo: sqliteRuecklagenzuordnungRepository,
    vormerkungRepo: sqliteVormerkungRepository,
    erkennungRepo: sqliteVertragserkennungRepository,
    vorsorge: { ...vermoegensbestand, vorsorgeRepo: sqliteVorsorgeRepository },
  });
}

let SQL: SqlJsStatic;
beforeAll(async () => {
  const require = createRequire(import.meta.url);
  SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
});
beforeEach(() => {
  const db = new SQL.Database();
  for (const m of MIGRATIONS) for (const sql of m.sql) db.run(sql);
  seedEinspielen(db, STICHTAG);
  halter.setzen(pluginApi(db));
});

describe("Was die Monate gekostet haben", () => {
  it.each(ZEITRAEUME)("über den Zeitraum %s dasselbe wie die Rechnung über den ganzen Bestand", async (zeitraum) => {
    const basis = await ganzerBestand();
    const { von, bis } = analyseFenster(basis, zeitraum, HEUTE);
    const kosten = analyseKostenverlauf(basis, von, bis, HEUTE);
    expect(kosten.monate.length).toBeGreaterThan(0);
    expect(await dienste.analysekosten(zeitraum, HEUTE)).toEqual({ von, bis, ...kosten });
  });

  it("lehnt einen Zeitraum ab, den es nicht gibt — er kommt im Server-Betrieb von aussen", async () => {
    await expect(dienste.analysekosten("13" as Zeitraum, HEUTE)).rejects.toThrow(/Zeitraum/);
  });
});
