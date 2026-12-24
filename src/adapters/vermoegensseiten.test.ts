// Die Aufrufe des Vermögens gegen den erfundenen Spielstand: die Listen gehen auf die Summen
// auf, die Summen sind die der Rechnung über den ganzen Bestand, und jedes Schreiben ändert genau, was genannt ist.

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
import { nettovermoegen, tilgungIm } from "../core";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

const HEUTE = "2026-06-15";
const FAHRZEUG = "gegenstand-fahrzeug";
const POLICE = "gegenstand-versicherung";
const KREDIT = "schuld-ratenkredit";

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

const zeile = (sql: string) => db.exec(sql)[0]?.values[0];
const gegenstand = (id: string) => zeile(`SELECT bezeichnung, art, aktiv, vorsorgeziel_id FROM vermoegensgegenstand WHERE id = '${id}'`);
const schuld = (id: string) => zeile(`SELECT bezeichnung, art, vertrag_id, gegenstand_id, aktiv FROM verbindlichkeit WHERE id = '${id}'`);
const depot = (id: string) => zeile(`SELECT zugang_id, schluessel, bezeichnung, verrechnungskonto_id, vorsorgeziel_id FROM depot WHERE id = '${id}'`);
const konto = (id: string) => zeile(`SELECT bezeichnung, typ, iban, inhaber_ids, kontostand, klasse, aktiv FROM zahlungskonto WHERE id = '${id}'`);
const anzahl = (tabelle: string) => Number(zeile(`SELECT COUNT(*) FROM ${tabelle}`)![0]);
const summe = (liste: readonly { readonly betrag?: number }[]) => liste.reduce((n, p) => n + (p.betrag ?? 0), 0);
const angelegt = async () => (await dienste.vorsorgeueberblick(HEUTE))!.angelegt;

/** Woraus gerechnet wird, geladen ohne einen der geprüften Aufrufe. */
const vermoegensbestand = () =>
  vermoegensbestandLaden({
    vermoegenRepo: sqliteVermoegenRepository,
    kontoRepo: sqliteZahlungskontoRepository,
    ledger: sqliteLedgerRepository,
    depotRepo: sqliteDepotRepository,
    kontozuordnungen: () => sqliteKontozuordnungRepository.alle(),
  });

describe("Der Stand", () => {
  it("jede Liste geht auf ihre Summe auf, und die Summen sind die über den ganzen Bestand", async () => {
    const [neu, alt] = [await dienste.vermoegensstand(HEUTE), nettovermoegen(await vermoegensbestand(), HEUTE)];
    expect([neu.netto, neu.schulden, neu.besitz]).toEqual([alt.netto, alt.schulden, alt.netto + alt.schulden]);
    expect(summe(neu.konten)).toBe(alt.konten);
    expect(summe(neu.depots)).toBe(alt.depots);
    expect(summe(neu.vermoegenswerte)).toBe(alt.vermoegenswerte);
    expect(summe(neu.offen)).toBe(alt.schulden);
    expect(neu).toMatchObject({ beendet: [], mitVorsorge: true });
  });

  it("Verkauftes zählt nach seinem letzten Wert nicht mehr und steht getrennt; am selben Tag noch mit", async () => {
    await dienste.vermoegenswertFuehren(FAHRZEUG, false);
    const weg = await dienste.vermoegensstand(HEUTE);
    expect(weg.vermoegenswerte.map((p) => p.id)).not.toContain(FAHRZEUG);
    expect(weg.beendet).toMatchObject([{ id: FAHRZEUG, art: "vermoegenswert", beendet: true }]);
    expect(summe(weg.konten) + summe(weg.depots) + summe(weg.vermoegenswerte)).toBe(weg.besitz);
    await dienste.wertEintragen(FAHRZEUG, { stichtag: HEUTE, betrag: 1500000 }, HEUTE);
    const nochHeute = await dienste.vermoegensstand(HEUTE);
    expect(nochHeute.vermoegenswerte.find((p) => p.id === FAHRZEUG)).toMatchObject({ betrag: 1500000, beendet: true });
    expect(summe(nochHeute.konten) + summe(nochHeute.depots) + summe(nochHeute.vermoegenswerte)).toBe(nochHeute.besitz);
  });

  it("ein stillgelegtes Konto steht da, solange etwas darauf ist", async () => {
    db.run("UPDATE zahlungskonto SET aktiv = 0 WHERE id = 'konto-vorsorge'");
    const s = await dienste.vermoegensstand(HEUTE);
    expect(s.konten.map((k) => k.id)).toContain("konto-vorsorge");
    expect(summe(s.konten) + summe(s.depots) + summe(s.vermoegenswerte)).toBe(s.besitz);
  });
});

describe("Details und Blätter", () => {
  it("die letzte Säule ist die Zahl im Stand, die davor der Stand am Monatsende", async () => {
    const v = await dienste.vermoegensverlauf("6", HEUTE);
    expect(v.map((m) => m.id)).toEqual(["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"]);
    expect(v[5].netto).toBe((await dienste.vermoegensstand(HEUTE)).netto);
    expect(v[4].netto).toBe(nettovermoegen(await vermoegensbestand(), "2026-05-31").netto);
    expect(await dienste.vermoegensverlauf("12", HEUTE)).toHaveLength(12);
  });

  it("über die Jahre: jedes Jahr bis zum ersten Tag, zu dem es etwas gibt, das laufende mit heute", async () => {
    const [jahre, monate] = [await dienste.vermoegensverlauf("jahre", HEUTE), await dienste.vermoegensverlauf("12", HEUTE)];
    // Die älteste Beobachtung des Spielstands ist von 2022, älter als jede Buchung.
    expect(jahre.map((j) => j.id)).toEqual(["2022", "2023", "2024", "2025", "2026"]);
    expect(jahre[4]).toEqual({ ...monate[11], id: "2026" });
    expect(jahre[3]).toEqual({ ...monate[5], id: "2025" });
    for (const j of jahre) expect(j.konten + j.depots + j.vermoegenswerte - j.schulden).toBe(j.netto);
    await expect(dienste.vermoegensverlauf("alles" as "6", HEUTE)).rejects.toThrow();
  });

  it("die Papiere tragen, was die Bank meldet, das wertvollste zuerst; ohne Kaufkurs steht kein Ergebnis da", async () => {
    db.run("UPDATE depotposition SET einstand_kurs = 80, stueck = 10, wert = 85000, kurs = 85, isin = 'XX0000000001' WHERE kennung = 'P2'");
    const [mit, ohne] = (await dienste.vermoegensdetails()).depots.map((d) => d.papiere);
    expect(mit.map((p) => p.name)).toEqual(["Sammelanlage Breit", "Sammelanlage Schmal"]);
    expect(mit[0].seitKauf).toBeUndefined();
    expect(mit[1]).toMatchObject({ wert: 85000, stueck: 10, seitKauf: 5000, seitKaufAnteil: 0.0625, kurs: 85, isin: "XX0000000001" });
    expect(ohne).toEqual([]);
    expect((await dienste.depotblatt("depot-1", HEUTE))!.papiere).toEqual(mit);
  });

  it("das Blatt eines Depots nennt Konto, Vorsorge und nur Monate, zu denen es einen Wert gibt", async () => {
    const [eins, zwei] = [(await dienste.depotblatt("depot-1", HEUTE))!, (await dienste.depotblatt("depot-fall-2", HEUTE))!];
    expect(eins).toMatchObject({ vorsorge: true, verrechnungskonto: { id: "konto-fall-verrechnung", zaehlt: true } });
    const verlauf = await dienste.depotverlauf("depot-1", "6", HEUTE);
    expect(verlauf).toHaveLength(6);
    expect(verlauf[5]).toEqual({ id: "2026-06", wert: eins.wert });
    expect(zwei).toMatchObject({ vorsorge: false, wert: 318500 });
    expect(zwei.verrechnungskonto).toBeUndefined();
    expect((await dienste.depotverlauf("depot-fall-2", "6", HEUTE)).map((m) => m.wert)).toEqual([310000, 310000, 324000, 324000, 318500]);
  });

  it("der Verlauf eines Depots geht über Monate und Jahre und endet immer mit dem Wert von heute", async () => {
    const wert = (await dienste.depotblatt("depot-1", HEUTE))!.wert;
    db.run("INSERT INTO depotwert (depot_id, stichtag, gesamtwert, erfasst_am) VALUES ('depot-1', '2023-11-30', 111100, '2023-11-30T00:00:00Z')");
    const [zwoelf, jahre] = [await dienste.depotverlauf("depot-1", "12", HEUTE), await dienste.depotverlauf("depot-1", "jahre", HEUTE)];
    expect(zwoelf).toHaveLength(12);
    expect(zwoelf.slice(6)).toEqual(await dienste.depotverlauf("depot-1", "6", HEUTE));
    expect(jahre.map((j) => j.id)).toEqual(["2023", "2024", "2025", "2026"]);
    expect(jahre[0].wert).toBe(111100);
    expect(jahre[2].wert).toBe(zwoelf.find((m) => m.id === "2025-12")!.wert);
    expect([jahre[3].wert, zwoelf[11].wert]).toEqual([wert, wert]);
    expect(await dienste.depotverlauf("gibt-es-nicht", "jahre", HEUTE)).toEqual([]);
    await expect(dienste.depotverlauf("depot-1", "alles" as "6", HEUTE)).rejects.toThrow();
  });

  it("die Schuld nennt Vertrag, Tilgung und was damit bezahlt wurde; Beendetes bleibt an ihr wählbar", async () => {
    const vertragId = String(zeile("SELECT id FROM vertrag WHERE id = 'vertrag-miete'")![0]);
    await dienste.schuldAngabenAendern(KREDIT, { vertragId });
    const b = (await dienste.vermoegensblatt("schuld", KREDIT, HEUTE))!;
    expect(b).toMatchObject({ eintrag: "schuld", vertrag: { id: vertragId }, wofuer: { id: FAHRZEUG, name: "Fahrzeug" } });
    expect(b.eintrag === "schuld" && b.tilgungImMonat).toBe(tilgungIm((await vermoegensbestand()).staende.filter((s) => s.verbindlichkeitId === KREDIT), true, HEUTE.slice(0, 7)));
    expect(b.reihe.map((r) => r.betrag)).toEqual([650000, 1110000, 1560000, 2000000]);
    await dienste.vermoegenswertFuehren(FAHRZEUG, false);
    expect((await dienste.vermoegenswahl(KREDIT, HEUTE)).vermoegenswerte.map((g) => g.id)).toContain(FAHRZEUG);
    expect((await dienste.vermoegenswahl(null, HEUTE)).vermoegenswerte.map((g) => g.id)).not.toContain(FAHRZEUG);
  });

  it("was es nicht mehr gibt, ist null", async () => {
    expect(await dienste.vermoegensblatt("vermoegenswert", "weg", HEUTE)).toBeNull();
    expect(await dienste.vermoegensblatt("schuld", "weg", HEUTE)).toBeNull();
    expect(await dienste.depotblatt("weg", HEUTE)).toBeNull();
  });
});

describe("Anlegen", () => {
  it("mit dem ersten Wert in einem Zug, auch eine Lebensversicherung für die Vorsorge", async () => {
    const vorher = await angelegt();
    const id = await dienste.vermoegenswertErstellen({ name: " Lebensversicherung ", art: "versicherung", stichtag: "2026-06-01", betrag: 1200000, vorsorge: true }, HEUTE);
    expect(gegenstand(id)).toEqual(["Lebensversicherung", "versicherung", 1, "vorsorge-1"]);
    expect((await dienste.vermoegensblatt("vermoegenswert", id, HEUTE))!.reihe).toEqual([{ stichtag: "2026-06-01", betrag: 1200000 }]);
    expect(await angelegt()).toBe(vorher + 1200000);
    const s = await dienste.schuldErstellen({ name: "Darlehen", art: "privat", stichtag: HEUTE, betrag: 50000, gegenstandId: id }, HEUTE);
    expect(schuld(s)).toEqual(["Darlehen", "privat", null, id, 1]);
  });

  it.each<[string, Partial<{ name: string; stichtag: string; betrag: number }>, string]>([
    ["ohne Namen", { name: " " }, "bezeichnung.fehlt"],
    ["ein Tag, der noch kommt", { stichtag: "2026-06-16" }, "vermoegen.stichtagZukunft"],
    ["ein negativer Betrag", { betrag: -1 }, "Ungueltig"],
    ["kein Betrag", { betrag: Number.NaN }, "Ungueltig"],
  ])("%s legt gar nichts an", async (_fall, falsch, code) => {
    const tabellen = ["vermoegensgegenstand", "vermoegenswert", "verbindlichkeit", "verbindlichkeit_stand"];
    const vorher = tabellen.map(anzahl);
    const gut = { name: "Werkhof", stichtag: HEUTE, betrag: 100 };
    await expect(dienste.vermoegenswertErstellen({ ...gut, art: "immobilie", ...falsch }, HEUTE)).rejects.toThrow(code);
    await expect(dienste.schuldErstellen({ ...gut, art: "privat", ...falsch }, HEUTE)).rejects.toThrow(code);
    expect(tabellen.map(anzahl)).toEqual(vorher);
  });
});

describe("Ändern", () => {
  it("am Vermögenswert nur das Genannte; Vorsorge und „verkauft“ bleiben", async () => {
    await dienste.vermoegenswertFuehren(POLICE, false);
    await dienste.vermoegenswertAngabenAendern(POLICE, { name: "Police" });
    expect(gegenstand(POLICE)).toEqual(["Police", "versicherung", 0, "vorsorge-1"]);
    await dienste.vermoegenswertAngabenAendern(POLICE, { vorsorge: false });
    expect(gegenstand(POLICE)).toEqual(["Police", "versicherung", 0, null]);
  });

  it("an der Schuld nur das Genannte; null löst einen Verweis", async () => {
    await dienste.schuldAngabenAendern(KREDIT, { art: "privat" });
    expect(schuld(KREDIT)).toEqual(["Ratenkredit", "privat", null, FAHRZEUG, 1]);
    await dienste.schuldAngabenAendern(KREDIT, { gegenstandId: null });
    expect(schuld(KREDIT)).toEqual(["Ratenkredit", "privat", null, null, 1]);
    await expect(dienste.schuldAngabenAendern(KREDIT, { vertragId: "weg" })).rejects.toThrow("vermoegen.verweisUnbekannt");
  });

  it("am Depot nur das Genannte, und nichts, was die Bank meldet", async () => {
    const [zugang, schluessel, name] = depot("depot-1")!;
    await dienste.depotAngabenAendern("depot-1", { vorsorge: false });
    expect(depot("depot-1")).toEqual([zugang, schluessel, name, "konto-fall-verrechnung", null]);
    await dienste.depotAngabenAendern("depot-1", { verrechnungskontoId: null });
    expect(depot("depot-1")).toEqual([zugang, schluessel, name, null, null]);
    await expect(dienste.depotAngabenAendern("depot-1", { verrechnungskontoId: "weg" })).rejects.toThrow("vermoegen.verrechnungskontoUnbekannt");
  });
});

describe("Was zur Vorsorge zählt", () => {
  it("die Auswahl geht auf das auf, was die Vorsorge als angelegt nennt", async () => {
    const wahl = (await dienste.vorsorgewahl(HEUTE))!;
    expect(summe(wahl.filter((p) => p.zaehlt))).toBe(await angelegt());
    expect(new Set(wahl.map((p) => p.art))).toEqual(new Set(["depot", "konto", "vermoegenswert"]));
  });

  it("jede Art lässt sich herausnehmen und dazunehmen, und die Vorsorge zieht nach", async () => {
    for (const { art, id } of (await dienste.vorsorgewahl(HEUTE))!) {
      const von = (await dienste.vorsorgewahl(HEUTE))!.find((p) => p.art === art && p.id === id)!;
      const vorher = await angelegt();
      await dienste.vorsorgeZaehlt({ art, id }, !von.zaehlt);
      expect(await angelegt(), id).toBe(vorher + (von.zaehlt ? -1 : 1) * (von.betrag ?? 0));
      await dienste.vorsorgeZaehlt({ art, id }, von.zaehlt);
      expect(await angelegt(), id).toBe(vorher);
    }
  });

  it("am Konto ändert sich nur die Klasse; Inhaber und Stand bleiben, und was schon zählt, wird nicht umbenannt", async () => {
    const vorher = konto("konto-giro")!;
    await dienste.vorsorgeZaehlt({ art: "konto", id: "konto-giro" }, true);
    expect(konto("konto-giro")).toEqual(vorher.map((w, i) => (i === 5 ? "vorsorge" : w)));
    await dienste.vorsorgeZaehlt({ art: "konto", id: "konto-fall-verrechnung" }, true);
    expect(konto("konto-fall-verrechnung")![5]).toBe("investment");
    await expect(dienste.vorsorgeZaehlt({ art: "konto", id: "weg" }, true)).rejects.toThrow("konto.fehlt");
  });

  it("ohne Ziel gibt es nichts, wozu etwas zählen könnte", async () => {
    await dienste.vorsorgezielLoeschen();
    expect(await dienste.vorsorgewahl(HEUTE)).toBeNull();
    expect((await dienste.vermoegensstand(HEUTE)).mitVorsorge).toBe(false);
    expect(await dienste.vermoegensblatt("vermoegenswert", POLICE, HEUTE)).not.toHaveProperty("vorsorge");
    await expect(dienste.vorsorgeZaehlt({ art: "depot", id: "depot-1" }, true)).rejects.toThrow("vorsorge.unbekannt");
  });
});

it.each<[string, () => Promise<unknown>]>([
  ["vermoegensstand", () => dienste.vermoegensstand(HEUTE)],
  ["vermoegensverlauf", () => dienste.vermoegensverlauf("jahre", HEUTE)],
  ["depotblatt", () => dienste.depotblatt("depot-1", HEUTE)],
  ["vorsorgewahl", () => dienste.vorsorgewahl(HEUTE)],
])("%s liest die Buchungen einmal und keinen Beleg", async (_name, aufruf) => {
  await aufruf();
  const ganz = (tabelle: string) => abfragen.filter((s) => new RegExp(`FROM ${tabelle}\\b`).test(s)).length;
  expect([ganz("ist_buchung"), ganz("umsatz_roh")]).toEqual([1, 0]);
});
