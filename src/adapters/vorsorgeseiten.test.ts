// Die Aufrufe der Vorsorge gegen den erfundenen Spielstand: dieselben Zahlen wie die Rechnung über
// den ganzen Bestand, was als laufende Rate zählt, und dass jedes Schreiben genau das ändert, was genannt ist.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import { sqliteVermoegenRepository } from "./persistence/sqliteVermoegenRepository";
import { sqliteZahlungskontoRepository } from "./persistence/sqliteStammdatenRepositories";
import { sqliteLedgerRepository } from "./persistence/sqliteLedgerRepository";
import { sqliteDepotRepository } from "./persistence/sqliteDepotRepository";
import { sqliteKontozuordnungRepository } from "./persistence/sqliteBankzugangRepositories";
import { vermoegensbestandLaden } from "../application/vermoegen/vermoegensichten";
import { sqliteVorsorgeRepository } from "./persistence/sqliteVorsorgeRepository";
import { vorsorgeAus } from "../application/vorsorge/vorsorge";
import type { Vorsorgeaenderung } from "../application";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

const HEUTE = "2026-06-15";
const ZIEL = "vorsorge-1";

let SQL: SqlJsStatic;
let db: Database;
let abfragen: string[];

beforeAll(async () => {
  const require = createRequire(import.meta.url);
  SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
});

beforeEach(() => {
  db = new SQL.Database();
  for (const m of MIGRATIONS) for (const sql of m.sql) db.run(sql);
  seedEinspielen(db, new Date(2026, 5, 15));
  db.run("PRAGMA foreign_keys = ON");
  abfragen = [];
  const api = pluginApi(db);
  halter.setzen({
    ...api,
    select: (sql: string, werte?: unknown[]) => {
      abfragen.push(sql);
      return api.select(sql, werte);
    },
  });
});

const reihe = () => db.exec("SELECT ab_monat, ziel_monat, wunsch_monatlich, rente_monatlich, entnahme_monate, rendite_bp FROM vorsorgeziel_annahme ORDER BY ab_monat")[0]?.values ?? [];
const stand = async () => (await dienste.vorsorgeueberblick(HEUTE))!;
const sparplan = (name: string, betrag: number, nachKontoId: string, rhythmus: "monatlich" | "jaehrlich" = "monatlich", kontoId = "konto-giro") =>
  dienste.vertragErstellen({ name, art: "umbuchung", betrag, rhythmus, naechste: "2026-06-28", kontoId, nachKontoId }, HEUTE);
const vertragId = (name: string) => String(db.exec(`SELECT id FROM vertrag WHERE anbieter = '${name}'`)[0].values[0][0]);

/** Woraus gerechnet wird, geladen ohne einen der geprüften Aufrufe. */
const vermoegensbestand = () =>
  vermoegensbestandLaden({
    vermoegenRepo: sqliteVermoegenRepository,
    kontoRepo: sqliteZahlungskontoRepository,
    ledger: sqliteLedgerRepository,
    depotRepo: sqliteDepotRepository,
    kontozuordnungen: () => sqliteKontozuordnungRepository.alle(),
  });
const gerechnet = async (tag: string) => vorsorgeAus(await sqliteVorsorgeRepository.ziele(), await sqliteVorsorgeRepository.annahmen(), await vermoegensbestand(), tag)!;

describe("Dieselbe Zahl wie überall", () => {
  it("ohne laufende Rate ist es die Rechnung aus den Annahmen allein", async () => {
    const [neu, alt, vermoegen] = [await stand(), await gerechnet(HEUTE), await dienste.vorsorgedetails(HEUTE)];
    expect(neu).toMatchObject({ zielId: ZIEL, angelegt: alt.vermoegen.netto, jeMonat: 0 });
    expect(neu.stand).toEqual({ luecke: alt.stand.luecke, kapitalbedarf: alt.stand.kapitalbedarf, hochgerechnet: alt.stand.hochgerechnet });
    expect(alt.stand.sparrate).toBeGreaterThan(0);
    expect(neu.aussicht).toMatchObject({ ausSparen: 0, mehr: alt.stand.sparrate, uebrig: -alt.stand.fehlbetrag, prozent: Math.floor(alt.stand.deckung * 100), monatlich: alt.ohneSparenMonatlich });
    expect(vermoegen!.posten).toEqual(alt.posten);
  });

  it("die Posten und die letzte Säule ergeben, was im Stand steht", async () => {
    const [s, d] = [await stand(), (await dienste.vorsorgedetails(HEUTE))!];
    const zaehlt = d.posten.reduce((n, p) => n + p.betrag + (p.verrechnungskonto?.zaehlt ? p.verrechnungskonto.betrag : 0), 0);
    expect(zaehlt).toBe(s.angelegt);
    expect(d.verlauf.map((m) => m.monat)).toEqual(["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"]);
    expect(d.verlauf[5].angelegt).toBe(s.angelegt);
    expect(d.verlauf[4].angelegt).toBe((await gerechnet("2026-05-31")).vermoegen.netto);
  });
});

describe("Was je Monat dazukommt", () => {
  it("steht in den Verträgen, die auf ein Konto der Vorsorge überweisen, auf den Monat verteilt", async () => {
    await sparplan("Ohlert", 20000, "konto-vorsorge");
    await sparplan("Vibora", 120000, "konto-fall-verrechnung", "jaehrlich");
    // Von einem Konto der Vorsorge auf ein anderes kommt nichts dazu, aufs Sparkonto auch nicht.
    await sparplan("Kesselmann", 5000, "konto-depot", "monatlich", "konto-vorsorge");
    await sparplan("Dorrach", 7000, "konto-sparen");
    const [s, d] = [await stand(), (await dienste.vorsorgedetails(HEUTE))!];
    expect(d.raten.map((r) => [r.name, r.jeMonat])).toEqual([["Ohlert", 20000], ["Vibora", 10000]]);
    expect(s.jeMonat).toBe(30000);
    expect(s.aussicht.ausSparen).toBeGreaterThan(30000 * 12 * 20);
    expect(s.aussicht.zusammen - s.stand.kapitalbedarf).toBe(s.aussicht.uebrig);
  });

  it("die nötige Rate als Vertrag macht genau, dass es reicht", async () => {
    const { mehr } = (await stand()).aussicht;
    await sparplan("Ohlert", mehr! - 1, "konto-vorsorge");
    expect((await stand()).aussicht).toMatchObject({ mehr: 1, prozent: 99 });
    db.run("UPDATE vertrag SET betrag = betrag - 1 WHERE anbieter = 'Ohlert'");
    const s = (await stand()).aussicht;
    expect(s).toMatchObject({ mehr: 0, prozent: 100 });
    expect(s.uebrig).toBeGreaterThanOrEqual(0);
  });

  it("zählt einen gekündigten nur bis zu seinem Ende, einen beendeten und die Rate einer Schuld nicht", async () => {
    await sparplan("Ohlert", 20000, "konto-vorsorge");
    const ganz = (await stand()).aussicht.ausSparen;
    db.run("UPDATE vertrag SET ende = '2027-06-30' WHERE anbieter = 'Ohlert'");
    const kurz = await stand();
    expect(kurz.jeMonat).toBe(20000);
    expect(kurz.aussicht.ausSparen).toBeGreaterThan(12 * 20000);
    expect(kurz.aussicht.ausSparen).toBeLessThan(ganz / 5);
    db.run("UPDATE vertrag SET ende = '2026-05-31' WHERE anbieter = 'Ohlert'");
    expect((await stand()).jeMonat).toBe(0);
    db.run("UPDATE vertrag SET ende = NULL WHERE anbieter = 'Ohlert'");
    db.run("UPDATE verbindlichkeit SET vertrag_id = ? WHERE id = 'schuld-ratenkredit'", [vertragId("Ohlert")]);
    expect((await stand()).jeMonat).toBe(0);
  });
});

describe("Ändern", () => {
  it("nur das Genannte, ab dem genannten Monat; davor und danach bleibt alles", async () => {
    const vorher = reihe();
    expect(vorher).toHaveLength(2);
    await dienste.vorsorgeAendern(ZIEL, { abMonat: "2026-06", wunschMonatlich: 260000 });
    const [alt, frueher, neu] = reihe();
    expect([alt, frueher]).toEqual(vorher);
    expect(neu).toEqual(["2026-06", vorher[1][1], 260000, ...vorher[1].slice(3)]);
    // Ein früherer Monat erbt, was damals galt, und endet am nächsten Eintrag.
    await dienste.vorsorgeAendern(ZIEL, { abMonat: "2026-01", entnahmeJahre: 20 });
    expect(reihe()).toHaveLength(4);
    expect(reihe()[1]).toEqual(["2026-01", vorher[0][1], vorher[0][2], vorher[0][3], 240, vorher[0][5]]);
    expect((await stand()).annahme.entnahmeMonate).toBe(300);
  });

  it("schreibt im selben Monat über und ohne Unterschied gar nicht", async () => {
    const vorher = reihe();
    await dienste.vorsorgeAendern(ZIEL, { abMonat: "2026-06", renditeBp: Number(vorher[1][5]) });
    expect(reihe()).toEqual(vorher);
    await dienste.vorsorgeAendern(ZIEL, { abMonat: "2026-03", renditeBp: 0, renteMonatlich: 0 });
    expect(reihe()).toHaveLength(2);
    expect(reihe()[1].slice(2)).toEqual([240000, 0, 300, 0]);
  });

  it.each<[string, string, Vorsorgeaenderung, string]>([
    ["vor dem ersten Eintrag gab es das Ziel nicht", ZIEL, { abMonat: "2020-01", renditeBp: 100 }, "vorsorge.vorBeginn"],
    ["kein Monat", ZIEL, { abMonat: "2026-13", renditeBp: 100 }, "startdatum.ungueltig"],
    ["kein Wunsch", ZIEL, { abMonat: "2026-06", wunschMonatlich: 0 }, "vorsorge.wunschUngueltig"],
    ["ein Bruchteil eines Cents", ZIEL, { abMonat: "2026-06", renteMonatlich: 0.5 }, "vorsorge.renteUngueltig"],
    ["unlesbare Rendite", ZIEL, { abMonat: "2026-06", renditeBp: Number.NaN }, "vorsorge.renditeUngueltig"],
    ["über die Leitung wird daraus null", ZIEL, { abMonat: "2026-06", entnahmeJahre: null } as unknown as Vorsorgeaenderung, "vorsorge.entnahmeUngueltig"],
    ["das Ziel gibt es nicht mehr", "weg", { abMonat: "2026-06", renditeBp: 100 }, "vorsorge.unbekannt"],
  ])("%s", async (_fall, id, aenderung, code) => {
    const vorher = reihe();
    await expect(dienste.vorsorgeAendern(id, aenderung)).rejects.toThrow(code);
    expect(reihe()).toEqual(vorher);
  });

  it("nimmt einen Eintrag zurück, aber nicht den letzten, der heute gilt", async () => {
    const vorher = reihe();
    await dienste.vorsorgeAendern(ZIEL, { abMonat: "2026-08", renditeBp: 100 });
    await dienste.vorsorgeAnnahmeLoeschen(ZIEL, "2026-03", HEUTE);
    expect((await stand()).annahmen.map((a) => [a.abMonat, a.bleibt])).toEqual([[vorher[0][0], true], ["2026-08", undefined]]);
    await expect(dienste.vorsorgeAnnahmeLoeschen(ZIEL, String(vorher[0][0]), HEUTE)).rejects.toThrow("vorsorge.letzteAnnahme");
    expect(reihe()).toHaveLength(2);
  });
});

it("ohne Ziel gibt es keine Zahlen", async () => {
  await dienste.vorsorgezielLoeschen();
  expect(await dienste.vorsorgeueberblick(HEUTE)).toBeNull();
  expect(await dienste.vorsorgedetails(HEUTE)).toBeNull();
});

it.each<[string, () => Promise<unknown>]>([
  ["vorsorgeueberblick", () => dienste.vorsorgeueberblick(HEUTE)],
  ["vorsorgedetails", () => dienste.vorsorgedetails(HEUTE)],
])("%s liest die Buchungen einmal und keinen Beleg", async (_name, aufruf) => {
  await aufruf();
  const ganz = (tabelle: string) => abfragen.filter((s) => new RegExp(`FROM ${tabelle}\\b`).test(s)).length;
  expect([ganz("ist_buchung"), ganz("umsatz_roh")]).toEqual([1, 0]);
});
