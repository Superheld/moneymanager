// Die Aufrufe der Rücklagen gegen den erfundenen Spielstand: dieselben Zahlen wie überall sonst,
// die Vorschau des Formulars, und dass jedes Schreiben genau das ändert, was genannt ist.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import { ruecklageAktualisieren } from "../application/ruecklagen/ruecklagenPflege";
import { sqliteRuecklagenRepository } from "./persistence/sqliteRuecklagenRepository";
import { sqliteBudgetRepository } from "./persistence/sqliteBudgetRepository";
import { sqliteLedgerRepository } from "./persistence/sqliteLedgerRepository";
import { ruecklagenplan, zielaenderungsplan, zielfelder, type NeueRuecklage, type Ruecklagenaenderung } from "../application";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

const HEUTE = "2026-06-15";
const SEITE = { ab: 0, anzahl: 12 };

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
  // Wie in der App: ohne sie fiele eine Kategorie, die es nicht gibt, nicht auf.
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

const summe = <T,>(liste: readonly T[], wert: (x: T) => number): number => liste.reduce((s, x) => s + wert(x), 0);
const zeilen = (sql: string) => db.exec(sql)[0]?.values ?? [];
const bestand = () => JSON.stringify([zeilen("SELECT * FROM ruecklage ORDER BY id"), zeilen("SELECT * FROM ruecklage_rate ORDER BY ruecklage_id, ab_monat"), zeilen("SELECT * FROM ruecklage_ausbuchung ORDER BY id"), zeilen("SELECT * FROM ruecklage_zielaenderung ORDER BY 1, 2")]);
const zielaenderungen = (id: string) => zeilen(`SELECT ab_monat, ziel, bis_monat FROM ruecklage_zielaenderung WHERE ruecklage_id = '${id}' ORDER BY ab_monat`);
const blatt = async (id: string) => (await dienste.ruecklageblatt(id, SEITE, HEUTE))!;
const zeile = (id: string) => zeilen(`SELECT * FROM ruecklage WHERE id = '${id}'`);
const reihe = (id: string) => zeilen(`SELECT ab_monat, betrag FROM ruecklage_rate WHERE ruecklage_id = '${id}' ORDER BY ab_monat`);
function buche(id: string, datum: string, betrag: number, kategorie: string, ansehen = 0) {
  db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, kategorie_id, charakter, quelle, notiz, zu_pruefen) VALUES (?, ?, ?, 'konto-giro', ?, 'Aufwand', 'manuell', ?, ?)", [id, datum, betrag, kategorie, `Name ${id}`, ansehen]);
}
/** Was jeder Monat des Jahres bis Mai übrig liess. */
async function ergebnisse(): Promise<number[]> {
  const { monate } = await dienste.analysekosten("jahr", HEUTE);
  return monate.filter((m) => m.monat >= "2026-01" && m.monat <= "2026-05").map((m) => m.ergebnis);
}
const neu = (x: Partial<NeueRuecklage> = {}): NeueRuecklage => ({ name: "Ohlert", form: { jeMonat: 5000 }, seit: "2026-06", kontoId: "konto-tagesgeld", ...x });

describe("Dieselbe Zahl wie überall", () => {
  it("Stand, Betrag je Monat und was wartet: wie im alten Bereich", async () => {
    const [s, alt] = [await dienste.ruecklagenseite(HEUTE), await dienste.ruecklagen(HEUTE)];
    expect(s.ruecklagen.map((r) => [r.id, r.stand - r.imMinus, r.jeMonat])).toEqual(alt.zeilen.map((z) => [z.ruecklage.id, z.stand, z.rate]));
    expect(s.ruecklagen.some((r) => r.imMinus > 0)).toBe(true);
    expect(s.zurueckgelegt).toBe(alt.deckung.soll);
    expect(s.jeMonat).toBe(alt.proMonat);
    expect(s.wartend.treffer).toBe(alt.wartend.length);
    expect(s.wartend.zeilen).toEqual(alt.wartend.slice(0, s.wartend.zeilen.length));
    expect(s.wartend.zeilen.length).toBeGreaterThan(0);
  });

  it("die letzte Säule ist die Summe der Listen, und jede Rücklage steht in genau einer Art", async () => {
    const [s, d] = [await dienste.ruecklagenseite(HEUTE), await dienste.ruecklagendetails(HEUTE)];
    const alle = d.gruppen.flatMap((g) => g.ruecklagen);
    expect(alle.map((r) => r.id).sort()).toEqual(s.ruecklagen.map((r) => r.id).sort());
    expect(d.gruppen.map((g) => g.art)).toEqual(["ziel", "frei", "wertverlust", "ausbuchen"]);
    expect(d.gruppen[2]!.ruecklagen.map((r) => r.name)).toEqual(["Fernseher"]);
    expect(d.gruppen[3]!.ruecklagen.map((r) => r.name)).toEqual(["Kuechenmaschine"]);
    expect(d.zusammen).toHaveLength(6);
    expect(d.zusammen[5]).toEqual({ monat: "2026-06", stand: s.zurueckgelegt });
    expect(d.monat.vorgesehen).toBe(s.jeMonat);
  });

  it("die inzwischen beendete zählt in den Monaten, in denen es sie gab", async () => {
    const vorher = (await dienste.ruecklagendetails(HEUTE)).zusammen;
    db.run("DELETE FROM ruecklage WHERE id = 'rue-fall-fest'");
    const nachher = (await dienste.ruecklagendetails(HEUTE)).zusammen;
    expect(vorher[0]!.stand).toBeGreaterThan(nachher[0]!.stand);
    expect(nachher.slice(2)).toEqual(vorher.slice(2));
  });

  it("jedes Blatt: Stand, Verlauf und Buchungen gehen miteinander auf", async () => {
    const s = await dienste.ruecklagenseite(HEUTE);
    let mitBuchungen = 0;
    for (const r of s.ruecklagen) {
      const b = await blatt(r.id);
      expect(b, r.name).toMatchObject(r);
      expect(b.verlauf[b.verlauf.length - 1]!.danach, r.name).toBe(r.stand - r.imMinus);
      expect(r.zurueckgelegt - r.ausgegeben, r.name).toBe(r.stand - r.imMinus);
      expect(b.uebrige.treffer, r.name).toBeLessThanOrEqual(SEITE.anzahl);
      expect(-summe([...b.ansehen.zeilen, ...b.uebrige.zeilen], (z) => z.betrag) || 0, r.name).toBe(r.ausgegeben);
      if (b.uebrige.treffer > 0) mitBuchungen++;
      for (let i = 1; i < b.verlauf.length; i++) {
        const m = b.verlauf[i]!;
        expect(m.danach, `${r.name} ${m.monat}`).toBe(b.verlauf[i - 1]!.danach + m.dazu - m.ausgegeben - (m.abgeschlossen ?? 0));
      }
      if (r.ziel) expect(r.ziel.fehlt, r.name).toBe(r.ziel.betrag - r.zurueckgelegt);
    }
    expect(mitBuchungen).toBeGreaterThan(3);
    expect(await dienste.ruecklageblatt("rue-fall-fest", SEITE, HEUTE)).toBeNull();
  });

  it("im Monat, der als geschafft gilt, ist das Ziel da, und davor noch nicht", async () => {
    const reise = (await dienste.ruecklagenseite(HEUTE)).ruecklagen.find((r) => r.id === "rue-fall-reise")!;
    expect(reise.ziel!.erreichtIm).toBe("2026-08");
    const am = async (tag: string) => (await dienste.ruecklagenseite(tag)).ruecklagen.find((r) => r.id === reise.id)!;
    expect((await am("2026-07-31")).ziel!.fehlt).toBeGreaterThan(0);
    const da = await am("2026-08-01");
    expect(da.ziel).toEqual({ betrag: 240000, fehlt: 0 });
    expect(da.jeMonat).toBe(0);
  });
});

describe("Das Blatt einer Rücklage", () => {
  it("nennt, was wartet, nur bei denen, die zur Wahl stehen; zugeordnet steht es dort als Buchung", async () => {
    const vorher = await blatt("rue-fall-lager");
    expect(vorher.wartend.treffer).toBe(3);
    expect((await blatt("rue-fall-reise")).wartend.treffer).toBe(0);
    const eine = vorher.wartend.zeilen[0]!;
    await dienste.ruecklageZuordnen({ istbuchungId: eine.buchungId, kategorieId: eine.kategorieId, ruecklageId: "rue-fall-lager" });
    const nachher = await blatt("rue-fall-lager");
    expect(nachher.wartend.treffer).toBe(2);
    expect(nachher.uebrige.zeilen.map((z) => z.id)).toContain(eine.buchungId);
    expect(nachher.ausgegeben).toBe(vorher.ausgegeben - eine.betrag);
  });

  it("trennt, was anzusehen ist, und zählt eine Buchung nach heute noch nicht", async () => {
    const vorher = await blatt("rue-fall-reise");
    buche("frisch", "2026-06-14", -1500, "kat-reisen-urlaub", 1);
    buche("morgen", "2026-06-20", -900, "kat-reisen-urlaub");
    const b = await blatt("rue-fall-reise");
    expect(b.ansehen.zeilen.map((z) => z.id)).toEqual(["frisch"]);
    expect(b.uebrige.treffer).toBe(vorher.uebrige.treffer);
    expect(b.stand).toBe(vorher.stand - 1500);
    expect(b.verlauf[b.verlauf.length - 1]!.danach).toBe(b.stand);
  });

  it("sagt, wenn auf dem Konto weniger liegt, und was eine Sache an Wert verloren hat", async () => {
    const alt = (await dienste.ruecklagen(HEUTE)).zeilen;
    for (const z of alt) {
      const b = await blatt(z.ruecklage.id);
      expect(b.nurDa, z.ruecklage.bezeichnung).toBe(z.tatsaechlich !== null && z.tatsaechlich < z.soll ? z.tatsaechlich : undefined);
      expect(b.wertverlust && { bisHeute: b.wertverlust.bisHeute, verkauf: b.wertverlust.verkauf }, z.ruecklage.bezeichnung).toEqual(
        z.wertverlust && { bisHeute: z.wertverlust.bisHeute, verkauf: z.wertverlust.verkaufNoetig },
      );
    }
    expect((await blatt("rue-fall-reise")).nurDa).toBeGreaterThan(0);
  });
});

describe("Was das Formular anbietet", () => {
  it("das Konto, auf dem die meisten liegen, und keine Kategorie, an der schon etwas anderes hängt", async () => {
    const f = await dienste.ruecklagenformular();
    expect(f.kontoId).toBe("konto-tagesgeld");
    expect(f.konten.map((k) => k.id)).not.toContain("konto-alt");
    const ids = f.kategorien.map((k) => k.id);
    expect(ids).not.toContain("kat-lebensmittel");
    expect(ids).not.toContain(String(zeilen("SELECT id FROM kategorie WHERE default_charakter = 'Ertrag' LIMIT 1")[0]![0]));
    expect(f.kategorien.find((k) => k.id === "kat-sport")!.schon).toEqual(["Rennrad", "Trainingslager"]);
    expect(f.kategorien.find((k) => k.id === "kat-steuern")).not.toHaveProperty("schon");
  });
});

describe("Anlegen", () => {
  it("auf ein Ziel hin: vergangen begonnen, mit Angespartem, und die Vorschau sagte dasselbe", async () => {
    const vorher = await ergebnisse();
    const form = { ziel: 240000, bis: "2026-12" };
    const plan = ruecklagenplan({ form, seit: "2026-03", angespart: 60000 }, HEUTE)!;
    const id = await dienste.ruecklageErstellen(neu({ form, seit: "2026-03", angespart: 60000 }));
    // Neun Monate für die 1800, die noch fehlen; drei davon sind vorbei.
    expect(plan).toEqual({ jeMonat: 20000, heute: 120000 });
    const b = await blatt(id);
    expect(b).toMatchObject({ art: "ziel", stand: 120000, jeMonat: 20000, beginn: "2026-03", angespart: 60000, bis: "2026-12", konto: "Ruecklage", ziel: { betrag: 240000, fehlt: 120000, erreichtIm: "2026-12" } });
    expect(b.verlauf.map((m) => [m.monat, m.danach, m.schonDa])).toEqual([["2026-03", 60000, 60000], ["2026-04", 80000, undefined], ["2026-05", 100000, undefined], ["2026-06", 120000, undefined]]);
    // Das Angesparte kostet keinen Monat, die Beträge seither jeden.
    expect((await ergebnisse()).map((e, i) => e - vorher[i]!)).toEqual([0, 0, -20000, -20000, -20000]);
    const dez = (await dienste.ruecklagenseite("2026-12-01")).ruecklagen.find((r) => r.id === id)!;
    expect(dez).toMatchObject({ stand: 240000, ziel: { betrag: 240000, fehlt: 0 } });
  });

  it("ein fester Betrag, mit Kategorie: die Ausgaben dort trägt sie seit dem Beginn", async () => {
    buche("kurs", "2026-05-10", -2000, "kat-steuern");
    const id = await dienste.ruecklageErstellen(neu({ seit: "2026-04", kategorieId: "kat-steuern", kontoId: undefined }));
    expect(reihe(id)).toEqual([["2026-04", 5000]]);
    const b = await blatt(id);
    expect(b).toMatchObject({ art: "frei", stand: 8000, zurueckgelegt: 10000, ausgegeben: 2000, kategorie: "Steuern" });
    expect(b.kontoId).toBeUndefined();
    expect(b.uebrige.zeilen.map((z) => z.id)).toEqual(["kurs"]);
  });

  it("eine, die erst beginnt, zählt noch nirgends", async () => {
    const vorher = await dienste.ruecklagenseite(HEUTE);
    const id = await dienste.ruecklageErstellen(neu({ seit: "2026-08", angespart: 1000 }));
    const nachher = await dienste.ruecklagenseite(HEUTE);
    expect([nachher.zurueckgelegt, nachher.jeMonat]).toEqual([vorher.zurueckgelegt, vorher.jeMonat]);
    expect(nachher.ruecklagen.find((r) => r.id === id)).toMatchObject({ beginnt: "2026-08", stand: 0, jeMonat: 5000 });
    expect((await dienste.ruecklagendetails(HEUTE)).monat.vorgesehen).toBe(vorher.jeMonat);
    expect((await blatt(id)).verlauf).toEqual([]);
  });

  it.each<[string, Partial<NeueRuecklage>, string]>([
    ["kein Name", { name: "  " }, "bezeichnung.fehlt"],
    ["kein Betrag", { form: { jeMonat: 0 } }, "rahmen.groesserNull"],
    ["ein halber Cent", { form: { jeMonat: 10.5 } }, "rahmen.groesserNull"],
    ["kein Ziel", { form: { ziel: 0, bis: "2026-12" } }, "ziel.groesserNull"],
    ["das Ziel im ersten Monat", { form: { ziel: 100, bis: "2026-06" } }, "ruecklage.bisVorBeginn"],
    ["so viel ist schon da", { form: { ziel: 100, bis: "2026-12" }, angespart: 100 }, "ruecklage.zielSchonDa"],
    ["Angespartes unter null", { angespart: -1 }, "ruecklage.angespartUngueltig"],
    ["ein Monat, den es nicht gibt", { seit: "2026-13" }, "beginn.ungueltig"],
    ["ein stillgelegtes Konto", { kontoId: "konto-alt" }, "konto.waehlen"],
    ["an der Kategorie hängt schon etwas, das vorgeht", { kategorieId: "kat-lebensmittel" }, "ruecklage.kategorieHatBudget"],
    ["eine Kategorie, die es nicht gibt", { kategorieId: "weg" }, "kategorie.waehlen"],
  ])("geht nicht, und nichts ist geschrieben: %s", async (_fall, x, code) => {
    const vorher = bestand();
    await expect(dienste.ruecklageErstellen(neu(x))).rejects.toThrow(code);
    expect(bestand()).toBe(vorher);
  });
});

describe("Ändern", () => {
  it("der feste Betrag gilt ab dem Monat, davor bleibt jeder Monat und alles andere", async () => {
    const [vorher, monate, stand] = [zeile("rue-fall-lager"), await ergebnisse(), (await blatt("rue-fall-lager")).stand];
    await dienste.ruecklageAendern("rue-fall-lager", { jeMonat: { cent: 8000, abMonat: "2026-06" } });
    expect(reihe("rue-fall-lager")).toEqual([["2026-04", 3000], ["2026-06", 8000]]);
    expect(zeile("rue-fall-lager")).toEqual(vorher);
    expect(await ergebnisse()).toEqual(monate);
    expect(await blatt("rue-fall-lager")).toMatchObject({ stand, jeMonat: 8000 });
    // Derselbe Betrag schreibt keine Zeile dazu.
    await dienste.ruecklageAendern("rue-fall-lager", { jeMonat: { cent: 8000, abMonat: "2026-07" } });
    expect(reihe("rue-fall-lager")).toHaveLength(2);
  });

  it("ein Betrag, der erst später gilt, steht heute noch nirgends", async () => {
    const vorher = await dienste.ruecklagenseite(HEUTE);
    await dienste.ruecklageAendern("rue-fall-lager", { jeMonat: { cent: 8000, abMonat: "2026-08" } });
    expect(await dienste.ruecklagenseite(HEUTE)).toEqual(vorher);
    expect((await dienste.ruecklagen(HEUTE)).proMonat).toBe(vorher.jeMonat);
    expect((await dienste.ruecklagenseite("2026-08-02")).ruecklagen.find((r) => r.id === "rue-fall-lager")!.jeMonat).toBe(8000);
  });

  it("ein Betrag aus der Zeit vor der Reihe bleibt für die Monate davor", async () => {
    const monate = await ergebnisse();
    const stand = (await blatt("rue-4")).stand;
    await dienste.ruecklageAendern("rue-4", { jeMonat: { cent: 20000, abMonat: "2026-06" } });
    expect(reihe("rue-4").map((x) => x[1])).toEqual([15000, 20000]);
    expect(await ergebnisse()).toEqual(monate);
    expect((await blatt("rue-4")).stand).toBe(stand);
  });

  // Seit Januar 1.200 in 12 Monaten; heute ist Juni, 500 sind da.
  const jahr = () => dienste.ruecklageErstellen(neu({ form: { ziel: 120000, bis: "2027-01" }, seit: "2026-01" }));

  it("das Ziel ab Juli: was da ist, bleibt, die Monate davor kosten dasselbe, und die Vorschau sagte es", async () => {
    const id = await jahr();
    const [monate, satz] = [await ergebnisse(), zeile(id)];
    const vorgabe = { ziel: 180000, bis: "2027-01" };
    const plan = zielaenderungsplan(await blatt(id), "2026-07", vorgabe, "2026-07-10")!;
    expect(plan).toEqual({ bleibt: 60000, jeMonat: 20000, heute: 60000 });
    await dienste.ruecklageAendern(id, { ziel: { cent: vorgabe.ziel, bis: vorgabe.bis, abMonat: "2026-07" } });
    expect(zeile(id)).toEqual(satz);
    expect(zielaenderungen(id)).toEqual([["2026-07", 180000, "2027-01"]]);
    expect(await ergebnisse()).toEqual(monate);
    const am = async (tag: string) => (await dienste.ruecklageblatt(id, SEITE, tag))!;
    expect(await am("2026-07-10")).toMatchObject({ stand: 60000, jeMonat: 20000, ziel: { betrag: 180000, fehlt: 120000, erreichtIm: "2027-01" }, bis: "2027-01" });
    expect((await am("2026-07-10")).ziele).toEqual([{ abMonat: "2026-01", ziel: 120000, bis: "2027-01" }, { abMonat: "2026-07", ...vorgabe }]);
    expect(await am("2027-01-01")).toMatchObject({ stand: 180000, jeMonat: 0, ziel: { betrag: 180000, fehlt: 0 } });
    // Der alte Bereich sagt dasselbe; sein Soll ist der Anspruch auf dem Konto.
    const alt = (await dienste.ruecklagen("2026-07-10")).zeilen.find((z) => z.ruecklage.id === id)!;
    expect([alt.stand, alt.soll, alt.rate]).toEqual([60000, 60000, 20000]);
  });

  it("ab einem vergangenen Monat: nur die Monate ab dann ändern sich", async () => {
    const id = await jahr();
    const monate = await ergebnisse();
    const plan = zielaenderungsplan(await blatt(id), "2026-04", { ziel: 210000, bis: "2027-01" }, HEUTE)!;
    await dienste.ruecklageAendern(id, { ziel: { cent: 210000, bis: "2027-01", abMonat: "2026-04" } });
    expect(plan).toEqual({ bleibt: 30000, jeMonat: 20000, heute: 70000 });
    expect((await blatt(id)).stand).toBe(plan.heute);
    expect((await ergebnisse()).map((e, i) => e - monate[i]!)).toEqual([0, 0, 0, -10000, -10000]);
  });

  it("weniger, als schon da ist: fertig, und der Endmonat ist gleich", async () => {
    const id = await jahr();
    await dienste.ruecklageAendern(id, { ziel: { cent: 40000, bis: "2026-06", abMonat: "2026-06" } });
    const b = await blatt(id);
    expect(b).toMatchObject({ stand: 50000, jeMonat: 0, ziel: { betrag: 40000, fehlt: 0 } });
    expect(b.ziel!.erreichtIm).toBeUndefined();
  });

  it("nach einer Änderung: Name und Konto lassen die Reihe stehen, Entfernen nimmt sie mit", async () => {
    const id = await jahr();
    await dienste.ruecklageAendern(id, { ziel: { cent: 180000, bis: "2027-01", abMonat: "2026-06" } });
    const vorher = zielaenderungen(id);
    await dienste.ruecklageAendern(id, { name: "Vibora", kontoId: null });
    expect(zielaenderungen(id)).toEqual(vorher);
    db.run("PRAGMA foreign_keys = OFF");
    await dienste.ruecklageLoeschen(id);
    expect(zielaenderungen(id)).toEqual([]);
  });

  it("abgeschlossen: kein vergangener Monat ändert sich, und das neue Ziel beginnt ohne die alte Änderung", async () => {
    const id = await jahr();
    await dienste.ruecklageAendern(id, { ziel: { cent: 210000, bis: "2027-01", abMonat: "2026-04" } });
    await dienste.ruecklageAendern(id, { ziel: { cent: 300000, bis: "2027-01", abMonat: "2026-07" } });
    const monate = await ergebnisse();
    await dienste.ruecklageAbschliessen(id, { datum: HEUTE, folge: "neu", ziel: 90000 }, HEUTE);
    expect(await ergebnisse()).toEqual(monate);
    expect(zielaenderungen(id)).toEqual([["2026-04", 210000, "2027-01"]]);
    expect(await blatt(id)).toMatchObject({ stand: 0, jeMonat: 7500, ziel: { betrag: 90000, fehlt: 90000 }, ziele: [{ abMonat: "2026-06", ziel: 90000 }] });
    expect((await dienste.ruecklagen(HEUTE)).geschichte.find((a) => a.ruecklageId === id)).toMatchObject({ frei: 70000 });
  });

  /** Alle Angaben auf einmal speichern: der Weg unter „Umstellen“ (`ruecklageUmstellen.ts`). */
  const alleAngaben = async (id: string, x: Partial<Parameters<typeof ruecklageAktualisieren>[2]> = {}) => {
    const r = (await dienste.ruecklagen(HEUTE)).ruecklagen.find((y) => y.id === id)!;
    return ruecklageAktualisieren(sqliteRuecklagenRepository, id, { bezeichnung: r.bezeichnung, ziel: r.ziel, fristMonate: r.fristMonate, beginn: r.beginn, kontoId: r.kontoId, gruppe: "sparrate", ...x }, HEUTE, sqliteBudgetRepository, sqliteLedgerRepository);
  };

  it("alle Angaben auf einmal: ein anderes Ziel gilt auch dort ab dem Monat, und wer es nicht anfasst, ändert nichts", async () => {
    const id = await jahr();
    await alleAngaben(id, { ziel: 180000, zielAb: "2026-06" });
    expect(zielaenderungen(id)).toEqual([["2026-06", 180000, "2027-01"]]);
    expect(await blatt(id)).toMatchObject({ stand: 50000, jeMonat: 18571 });
    const r = (await dienste.ruecklagen(HEUTE)).ruecklagen.find((y) => y.id === id)!;
    expect([zielfelder(r, "2026-05"), zielfelder(r)]).toEqual([{ ziel: 120000, fristMonate: 12 }, { ziel: 180000, fristMonate: 12 }]);
    const vorher = bestand();
    await alleAngaben(id);
    await alleAngaben(id, { ziel: 180000, zielAb: "2026-06" });
    expect(bestand()).toBe(vorher);
    // Zurück auf das Ziel vom Beginn ist auch eine Änderung.
    await alleAngaben(id, { ziel: 120000, zielAb: "2026-07" });
    expect(zielaenderungen(id)).toEqual([["2026-06", 180000, "2027-01"], ["2026-07", 120000, "2027-01"]]);
  });

  it("und schreibt die Monate davor nicht um, sobald es eine Änderung gibt", async () => {
    const id = await jahr();
    await dienste.ruecklageAendern(id, { ziel: { cent: 180000, bis: "2027-01", abMonat: "2026-04" } });
    const vorher = bestand();
    const wertverlust = { gruppe: "wertverlust", kaufDatum: "2025-01-01", kaufPreis: 60000, nutzungsdauerMonate: 60 } as const;
    for (const x of [{ ziel: 200000 }, { beginn: "2026-02-01" }, { ziel: undefined, fristMonate: undefined, rate: 5000 }, wertverlust]) {
      await expect(alleAngaben(id, x), JSON.stringify(x)).rejects.toThrow("ruecklage.zielGeaendert");
    }
    // Ebenso ein Gerät, das den Monat noch nicht kennt.
    await expect(dienste.ruecklageAendern(id, { ziel: { cent: 200000, bis: "2027-01" } })).rejects.toThrow("ruecklage.zielGeaendert");
    expect(bestand()).toBe(vorher);
  });

  it("ohne den Monat (Leitung 12) gilt das Ziel seit dem Beginn, wie die Vorschau dort es sagt, und das Angesparte bleibt", async () => {
    const id = await dienste.ruecklageErstellen(neu({ form: { ziel: 240000, bis: "2026-12" }, seit: "2026-03", angespart: 60000 }));
    const plan = ruecklagenplan({ form: { ziel: 330000, bis: "2026-12" }, seit: "2026-03", angespart: 60000 }, HEUTE)!;
    await dienste.ruecklageAendern(id, { ziel: { cent: 330000, bis: "2026-12" } });
    expect(plan).toEqual({ jeMonat: 30000, heute: 150000 });
    expect(await blatt(id)).toMatchObject({ stand: 150000, jeMonat: 30000, angespart: 60000, ziel: { betrag: 330000 } });
  });

  it("nur Name oder Konto, ohne etwas zu verlieren, auch bei einem Wertverlust", async () => {
    const spalten = zeilen("PRAGMA table_info(ruecklage)").map((s) => String(s[1]));
    const satz = (id: string) => Object.fromEntries(spalten.map((s, i) => [s, zeile(id)[0]![i]]));
    for (const id of ["rue-fall-fernseher", "rue-fall-kueche", "rue-fall-geschenke"]) {
      const vorher = satz(id);
      await dienste.ruecklageAendern(id, { name: " Umbenannt " });
      await dienste.ruecklageAendern(id, { kontoId: "konto-giro" });
      expect(satz(id)).toEqual({ ...vorher, bezeichnung: "Umbenannt", konto_id: "konto-giro" });
      await dienste.ruecklageAendern(id, { kontoId: null });
      expect((await blatt(id)).kontoId).toBeUndefined();
    }
  });

  it("abschliessen: der Rest wird frei, und von vorn beginnt sie bei null mit dem neuen Ziel", async () => {
    const id = await dienste.ruecklageErstellen(neu({ form: { ziel: 240000, bis: "2026-12" }, seit: "2026-03", angespart: 60000 }));
    const monate = await ergebnisse();
    expect((await dienste.abschlussvorschau(id, HEUTE))!.frei).toBe(120000);
    await dienste.ruecklageAbschliessen(id, { datum: HEUTE, folge: "neu", ziel: 90000 }, HEUTE);
    const b = await blatt(id);
    expect(b).toMatchObject({ stand: 0, zurueckgelegt: 0, ziel: { betrag: 90000, fehlt: 90000 } });
    expect(b.angespart).toBeUndefined();
    expect(b.verlauf[b.verlauf.length - 1]).toMatchObject({ abgeschlossen: 120000, danach: 0 });
    expect(await ergebnisse()).toEqual(monate);
  });

  it.each<[string, string, unknown, string]>([
    ["kein Name", "rue-fall-lager", { name: " " }, "name.fehlt"],
    ["ein stillgelegtes Konto", "rue-fall-lager", { kontoId: "konto-alt" }, "konto.waehlen"],
    ["vor dem Beginn", "rue-fall-lager", { jeMonat: { cent: 100, abMonat: "2026-01" } }, "ruecklage.rateVorBeginn"],
    ["ein Monat, den es nicht gibt", "rue-fall-lager", { jeMonat: { cent: 100, abMonat: "2026-13" } }, "ruecklage.rateAbUngueltig"],
    ["null ist kein Betrag", "rue-fall-lager", { jeMonat: { cent: 0, abMonat: "2026-06" } }, "rahmen.groesserNull"],
    ["ein fester Betrag, wo es ein Ziel gibt", "rue-fall-reise", { jeMonat: { cent: 100, abMonat: "2026-06" } }, "keinen festen Betrag"],
    ["ein Ziel, wo es einen festen Betrag gibt", "rue-fall-lager", { ziel: { cent: 100, bis: "2027-06" } }, "kein Ziel"],
    ["ein Ziel vor dem Beginn", "rue-fall-reise", { ziel: { cent: 300000, bis: "2027-06", abMonat: "2025-07" } }, "ruecklage.rateVorBeginn"],
    ["ein Endmonat, an dem nichts mehr dazukommen kann", "rue-fall-reise", { ziel: { cent: 300000, bis: "2026-06", abMonat: "2026-06" } }, "ruecklage.bisVorGiltAb"],
    ["ein Endmonat, den es nicht gibt", "rue-fall-reise", { ziel: { cent: 300000, bis: "2026-13", abMonat: "2026-06" } }, "ruecklage.rateAbUngueltig"],
    ["ein Ziel von null", "rue-fall-reise", { ziel: { cent: 0, bis: "2026-12", abMonat: "2026-06" } }, "ziel.groesserNull"],
    ["ein Ziel ab einem Monat, wo noch ausgebucht wird", "rue-fall-kueche", { ziel: { cent: 100000, bis: "2027-06", abMonat: "2026-06" } }, "seit ihrem Beginn"],
    ["das Ziel eines Wertverlusts", "rue-fall-fernseher", { ziel: { cent: 100, bis: "2027-06" } }, "kein Ziel"],
    ["es gibt sie nicht mehr", "weg", { name: "Ohlert" }, "ruecklage.unbekannt"],
  ])("geht nicht, und nichts ist geschrieben: %s", async (_fall, id, aenderung, code) => {
    const vorher = bestand();
    await expect(dienste.ruecklageAendern(id, aenderung as Ruecklagenaenderung)).rejects.toThrow(code);
    expect(bestand()).toBe(vorher);
  });
});

describe("Was seltener wechselt", () => {
  const alles = () => zeilen("SELECT * FROM ruecklage WHERE id NOT IN ('rue-fall-lager', 'rue-fall-fernseher', 'rue-fall-kueche') ORDER BY id");

  it("ein Ersatz trägt Wert, Tag und Dauer, und seine Buchung ihren Namen", async () => {
    buche("kauf", "2025-06-10", -60000, "kat-haushalt");
    const id = await dienste.ersatzErstellen({ name: "Werkbank", kontoId: "konto-tagesgeld", sache: { wert: 60000, am: "2025-06-10", haelt: 60, buchungId: "kauf" } }, HEUTE);
    expect(await blatt(id)).toMatchObject({ art: "wertverlust", stand: 12000, wertverlust: { wert: 60000, am: "2025-06-10", haelt: 60, buchung: { id: "kauf", name: "Name kauf" } } });
    await expect(dienste.ersatzErstellen({ name: "Zwei", sache: { wert: 1, am: "2025-06-10", haelt: 60, buchungId: "kauf" } }, HEUTE)).rejects.toThrow("ruecklage.kaufbuchungVergeben");
  });

  it.each<[string, () => Promise<unknown>, string]>([
    ["ohne Dauer", () => dienste.ersatzErstellen({ name: "X", sache: { wert: 100, am: "2025-01-01", haelt: 0 } }, HEUTE), "ruecklage.kaufUnvollstaendig"],
    ["ohne Namen", () => dienste.ersatzErstellen({ name: " ", sache: { wert: 100, am: "2025-01-01", haelt: 5 } }, HEUTE), "bezeichnung.fehlt"],
    ["auf ein stillgelegtes Konto", () => dienste.ersatzErstellen({ name: "X", kontoId: "konto-alt", sache: { wert: 100, am: "2025-01-01", haelt: 5 } }, HEUTE), "konto.waehlen"],
    ["Kategorie mit Budget", () => dienste.ruecklageKategorieAendern("rue-fall-lager", "kat-lebensmittel", HEUTE), "ruecklage.kategorieHatBudget"],
    ["Kategorie an einem Ersatz", () => dienste.ruecklageKategorieAendern("rue-fall-fernseher", "kat-sport", HEUTE), "kategorie.waehlen"],
    ["ausbuchen, was abgeschlossen wird", () => dienste.altruecklageAusbuchen("rue-fall-lager", { datum: HEUTE, betrag: 100 }), "ruecklage.abschliessenStattAusbuchen"],
    ["kein Altbestand", () => dienste.ruecklageAlsSparziel("rue-fall-lager", HEUTE), "ruecklage.keinAltbestand"],
  ])("weist ab: %s", async (_name, tun, code) => {
    const vorher = bestand();
    await expect(tun()).rejects.toThrow(code);
    expect(bestand()).toBe(vorher);
  });

  it("die Kategorie lösen lässt Betrag, Name und Konto, wie sie sind; nachgetragen gilt sie ab heute", async () => {
    const [vorher, davor] = [await blatt("rue-fall-lager"), alles()];
    await dienste.ruecklageKategorieAendern("rue-fall-lager", null, HEUTE);
    expect(await blatt("rue-fall-lager")).toMatchObject({ name: vorher.name, kontoId: vorher.kontoId, betraege: vorher.betraege, jeMonat: vorher.jeMonat });
    expect((await blatt("rue-fall-lager")).kategorie).toBeUndefined();
    await dienste.ruecklageKategorieAendern("rue-fall-lager", "kat-elektronik", HEUTE);
    expect(zeilen("SELECT kategorie_id, findet_ab FROM ruecklage WHERE id = 'rue-fall-lager'")).toEqual([["kat-elektronik", HEUTE]]);
    expect(alles()).toEqual(davor);
  });

  it("Ziel und fester Betrag wechseln seit dem Beginn, das Angesparte bleibt; mit geändertem Ziel geht es nicht mehr", async () => {
    const id = await dienste.ruecklageErstellen(neu({ seit: "2026-01", angespart: 10000 }));
    expect((await blatt(id)).umstellbar).toBe(true);
    const form = { ziel: 70000, bis: "2027-01" };
    await dienste.ruecklageFormAendern(id, form, HEUTE);
    expect(await blatt(id)).toMatchObject({ art: "ziel", bis: "2027-01", ziel: { betrag: 70000 }, stand: ruecklagenplan({ form, seit: "2026-01", angespart: 10000 }, HEUTE)!.heute });
    // Die festen Beträge von vorher ruhen; zurück gälten sie wieder, deshalb bietet es niemand an.
    expect((await blatt(id)).umstellbar).toBeUndefined();
    const reise = await dienste.ruecklageErstellen(neu({ form, seit: "2026-01" }));
    await dienste.ruecklageAendern(reise, { ziel: { cent: 80000, bis: "2027-01", abMonat: "2026-06" } });
    expect((await blatt(reise)).umstellbar).toBeUndefined();
    await expect(dienste.ruecklageFormAendern(reise, { jeMonat: 100 }, HEUTE)).rejects.toThrow("ruecklage.zielGeaendert");
  });

  it("vom Ziel zum festen Betrag gilt er seit dem Beginn", async () => {
    const id = await dienste.ruecklageErstellen(neu({ form: { ziel: 120000, bis: "2027-01" }, seit: "2026-01" }));
    await dienste.ruecklageFormAendern(id, { jeMonat: 5000 }, HEUTE);
    expect(await blatt(id)).toMatchObject({ art: "frei", jeMonat: 5000, stand: 25000 });
    expect(reihe(id)).toEqual([["2026-01", 5000]]);
  });

  it("wie jede andere geführt behält die von früher ihren Stand", async () => {
    const vorher = await blatt("rue-fall-kueche");
    await dienste.ruecklageAlsSparziel("rue-fall-kueche", HEUTE);
    expect(await blatt("rue-fall-kueche")).toMatchObject({ art: "ziel", stand: vorher.stand, jeMonat: vorher.jeMonat });
  });

  it("zur Wahl steht nur, was sich zuordnen lässt; zugeordnet steht es bei ihr und nicht mehr zur Wahl", async () => {
    buche("ohne", "2026-06-10", -100, "kat-sport");
    db.run("UPDATE ist_buchung SET kategorie_id = NULL WHERE id = 'ohne'");
    buche("alt", "2020-01-01", -100, "kat-sport");
    buche("neu", "2026-06-10", -12345, "kat-sport");
    const wahl = (suche: string) => dienste.zuordenbareBuchungen("rue-fall-teleskop", suche);
    expect(await wahl("ohne")).toEqual([]);
    expect(await wahl("alt 2020")).toEqual([]);
    expect(await wahl("name 123,45")).toMatchObject([{ buchungId: "neu", kategorieId: "kat-sport", betrag: -12345 }]);
    expect(await wahl("")).toHaveLength(8);
    await dienste.ruecklageZuordnen({ istbuchungId: "neu", kategorieId: "kat-sport", ruecklageId: "rue-fall-teleskop" });
    expect(await wahl("name 123,45")).toEqual([]);
    expect((await blatt("rue-fall-teleskop")).uebrige.zeilen.map((z) => z.id)).toContain("neu");
    expect(await dienste.zuordenbareBuchungen("rue-fall-kueche", "")).toEqual([]);
  });

  it("die Geschichte ist die aus `ruecklagen`, und die Details zählen sie", async () => {
    const [jetzt, alt] = [await dienste.ruecklagengeschichte(), (await dienste.ruecklagen(HEUTE)).geschichte];
    expect(jetzt.map((e) => [e.id, e.name, e.ausgegeben, e.angespart ?? null, e.ungedeckt ?? 0, e.frei ?? 0, !!e.beendet, e.buchung?.name ?? ""]))
      .toEqual(alt.map((z) => [z.id, z.bezeichnung, z.ausgabe, z.angespart, z.ungedeckt ?? 0, z.frei ?? 0, z.beendet, z.buchungsname]));
    expect(jetzt.length).toBeGreaterThan(2);
    expect((await dienste.ruecklagendetails(HEUTE)).geschichte).toBe(jetzt.length);
  });
});

describe("Ein Jahr und seine Monate", () => {
  const monate = (jahr: number) => Array.from({ length: 12 }, (_, i) => `${jahr}-${String(i + 1).padStart(2, "0")}`);

  it("der laufende Monat ist der Stand, und die sechs Säulen von früher stehen im Jahr", async () => {
    const [s, d, j] = [await dienste.ruecklagenseite(HEUTE), await dienste.ruecklagendetails(HEUTE), await dienste.ruecklagenjahr(2026, HEUTE)];
    expect(j).toMatchObject({ leer: false, jahr: 2026, danach: true, bisHeute: true });
    expect(j.monate.map((m) => m.monat)).toEqual(monate(2026));
    expect(j.monate[5]).toEqual({ monat: "2026-06", stand: s.zurueckgelegt });
    expect(j.monate.slice(0, 6)).toEqual(d.zusammen);
    expect(j.monate.map((m) => !!m.kommt)).toEqual(monate(2026).map((m) => m > "2026-06"));
    const m = await dienste.ruecklagenmonat("2026-06", HEUTE);
    expect(m.ruecklagen.map((r) => [r.id, r.stand, r.imMinus])).toEqual(s.ruecklagen.map((r) => [r.id, r.stand, r.imMinus]));
    expect(m.fluss).toEqual({ ...d.monat, offen: Math.max(0, d.monat.vorgesehen - d.monat.eingegangen) });
  });

  it("jede Säule ist die Summe ihrer Zeilen, jede Zeile geht auf, und ihre Buchungen sind das Ausgegebene", async () => {
    const vorher = new Map<string, number>();
    let [mitBuchungen, abgeschlossen] = [0, 0];
    for (const jahr of [2024, 2025, 2026, 2027]) {
      const j = await dienste.ruecklagenjahr(jahr, HEUTE);
      const dazu: number[] = [];
      for (const { monat, stand } of j.monate) {
        const { ruecklagen, fluss } = await dienste.ruecklagenmonat(monat, HEUTE);
        expect(summe(ruecklagen, (r) => r.stand), monat).toBe(stand);
        expect(!!fluss, monat).toBe(monat === "2026-06");
        dazu.push(summe(ruecklagen, (r) => r.dazu));
        for (const r of ruecklagen) {
          const danach = r.stand - r.imMinus;
          expect((vorher.get(r.id) ?? r.schonDa ?? 0) + r.dazu - r.ausgegeben - (r.abgeschlossen ?? 0), `${r.name} ${monat}`).toBe(danach);
          expect(-summe(r.buchungen, (z) => z.betrag) || 0, `${r.name} ${monat}`).toBe(r.ausgegeben);
          vorher.set(r.id, danach);
          if (r.buchungen.length > 0) mitBuchungen++;
          if (r.abgeschlossen) abgeschlossen++;
        }
      }
      const gezaehlt = jahr === 2026 ? dazu.slice(0, 6) : dazu;
      expect(j.zurueckgelegt, String(jahr)).toBe(summe(gezaehlt, (x) => x));
      if (j.davor) expect(j.schnitt).toBe(Math.round(j.zurueckgelegt / gezaehlt.length));
    }
    expect(mitBuchungen).toBeGreaterThan(5);
    expect(abgeschlossen).toBeGreaterThan(0);
  });

  it("ein kommender Monat ist, was der Stand an seinem letzten Tag sagen wird", async () => {
    const j = await dienste.ruecklagenjahr(2026, HEUTE);
    expect(j.monate[8]!.stand).toBeGreaterThan(j.monate[5]!.stand);
    expect((await dienste.ruecklagenseite("2026-09-30")).zurueckgelegt).toBe(j.monate[8]!.stand);
    expect((await dienste.ruecklagenseite("2027-03-31")).zurueckgelegt).toBe((await dienste.ruecklagenjahr(2027, HEUTE)).monate[2]!.stand);
  });

  it("eine beendete steht in ihren Monaten mit dem, was frei wurde, und danach nicht mehr", async () => {
    const ende = String(zeilen("SELECT beendet_am FROM ruecklage WHERE id = 'rue-fall-fest'")[0]![0]).slice(0, 7);
    const im = async (monat: string) => (await dienste.ruecklagenmonat(monat, HEUTE)).ruecklagen.find((r) => r.id === "rue-fall-fest");
    expect(await im(ende)).toMatchObject({ beendet: true, stand: 0 });
    expect(await im("2026-06")).toBeUndefined();
  });

  it("wer im Lauf des Jahres beginnt: der Schnitt ist der Betrag je Monat, der Beginn drückt ihn nicht", async () => {
    db.run("DELETE FROM ruecklage");
    expect(await dienste.ruecklagenjahr(2026, HEUTE)).toMatchObject({ leer: true, davor: false, zurueckgelegt: 0, schnitt: 0 });
    await dienste.ruecklageErstellen(neu({ seit: "2026-02" }));
    expect(await dienste.ruecklagenjahr(2026, HEUTE)).toMatchObject({ leer: false, davor: false, zurueckgelegt: 20000, schnitt: 5000 });
    expect(await dienste.ruecklagenjahr(2027, HEUTE)).toMatchObject({ davor: true, danach: false, zurueckgelegt: 60000, schnitt: 5000 });
  });

  it("was erst nach heute gebucht ist, zählt noch nicht", async () => {
    await dienste.ruecklageErstellen(neu({ seit: "2026-04", kategorieId: "kat-steuern" }));
    const alles = async () => [await dienste.ruecklagenjahr(2026, HEUTE), await dienste.ruecklagenmonat("2026-06", HEUTE), await dienste.ruecklagenmonat("2026-07", HEUTE)];
    const vorher = await alles();
    buche("spaeter", "2026-06-20", -7000, "kat-steuern");
    buche("nochspaeter", "2026-07-20", -7000, "kat-steuern");
    expect(await alles()).toEqual(vorher);
    // Die Gegenprobe: dieselbe Buchung mit dem Tag von heute zählt.
    buche("heute", HEUTE, -7000, "kat-steuern");
    expect(await alles()).not.toEqual(vorher);
  });

  it("ein Jahr oder ein Monat, den es nicht gibt, wird abgewiesen", async () => {
    for (const jahr of [2028, 1.5, Number.NaN]) await expect(dienste.ruecklagenjahr(jahr, HEUTE)).rejects.toThrow();
    for (const monat of ["2026-13", "2028-01", "Juni"]) await expect(dienste.ruecklagenmonat(monat, HEUTE)).rejects.toThrow();
  });
});

describe("Jeder Aufruf liest jede grosse Tabelle höchstens einmal ganz", () => {
  const ganz = (tabelle: string) => abfragen.filter((s) => new RegExp(`FROM ${tabelle}\\b`).test(s) && !/\bWHERE\b/.test(s)).length;
  it.each<[string, () => Promise<unknown>, number]>([
    ["ruecklagenseite", () => dienste.ruecklagenseite(HEUTE), 1],
    ["ruecklagenjahr", () => dienste.ruecklagenjahr(2026, HEUTE), 1],
    ["ruecklagenmonat", () => dienste.ruecklagenmonat("2026-06", HEUTE), 1],
    ["ruecklagendetails", () => dienste.ruecklagendetails(HEUTE), 1],
    ["ruecklageblatt", () => blatt("rue-fall-lager"), 1],
    ["ruecklagenformular", () => dienste.ruecklagenformular(), 0],
    ["ruecklagengeschichte", () => dienste.ruecklagengeschichte(), 1],
  ])("%s", async (_name, aufruf, buchungen) => {
    await aufruf();
    expect([ganz("ist_buchung"), ganz("umsatz_roh")]).toEqual([buchungen, 0]);
  });
});
