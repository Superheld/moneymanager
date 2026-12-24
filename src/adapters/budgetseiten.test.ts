// Die Aufrufe der Budgets gegen den erfundenen Spielstand: dieselben Zahlen wie überall sonst,
// was das Formular annimmt, und dass jedes Schreiben genau das ändert, was genannt ist.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import type { Budgetaenderung, NeuesBudget } from "../application";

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
const bestand = () => JSON.stringify([zeilen("SELECT * FROM budget ORDER BY id"), zeilen("SELECT * FROM budget_betrag ORDER BY budget_id, ab_monat"), zeilen("SELECT * FROM budget_artwechsel ORDER BY budget_id, ab_monat"), zeilen("SELECT * FROM kategorie ORDER BY id")]);
const blatt = async (id: string) => (await dienste.budgetblatt(id, SEITE, HEUTE))!;
const reihe = (id: string) => zeilen(`SELECT ab_monat, betrag FROM budget_betrag WHERE budget_id = '${id}' ORDER BY ab_monat`);
/** Eine Ausgabe von Hand. */
function buche(id: string, datum: string, betrag: number, kategorie: string, konto = "konto-giro", ansehen = 0) {
  db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, kategorie_id, charakter, quelle, notiz, zu_pruefen) VALUES (?, ?, ?, ?, ?, 'Aufwand', 'manuell', ?, ?)", [id, datum, betrag, konto, kategorie, `Name ${id}`, ansehen]);
}

/** Was jeder Monat des Jahres bis Mai gekostet hat. */
async function kosten(): Promise<Map<string, number>> {
  const { monate } = await dienste.analysekosten("jahr", HEUTE);
  return new Map(monate.filter((m) => m.monat >= "2026-01" && m.monat <= "2026-05").map((m) => [m.monat, m.ergebnis]));
}

describe("Dieselbe Zahl wie überall", () => {
  it("offen und verbraucht: Übersicht, Budgets, Details und Blatt", async () => {
    const [s, uebersicht, d] = [await dienste.budgetsstand(HEUTE), await dienste.uebersichtsstand(HEUTE), await dienste.budgetdetails("2026-06", HEUTE)];
    expect(s.monatlich.length).toBeGreaterThan(2);
    expect(s.monatlich).toEqual(uebersicht.budgets);
    expect(d.monatlich).toEqual(s.monatlich);
    expect(s.offen).toBe(summe(uebersicht.budgets, (b) => b.offen));
    for (const b of s.monatlich) expect(await blatt(b.id)).toMatchObject({ offen: b.offen, verbraucht: b.verbraucht, betrag: b.betrag, ueber: Math.max(0, b.verbraucht - b.betrag) });
  });

  it("angespart: Budgets, Details, Blatt, das Zurückgelegte am Konto und das Blatt einer Buchung", async () => {
    const s = await dienste.budgetsstand(HEUTE);
    expect(s.sammelnd.some((b) => b.imMinus > 0)).toBe(true);
    expect(s.sammelnd.some((b) => b.angespart > 0)).toBe(true);
    expect(s.angespart).toBe(summe(s.sammelnd, (b) => b.angespart));
    expect((await dienste.budgetdetails("2026-06", HEUTE)).sammelnd).toEqual(s.sammelnd);
    const zurueckgelegt = new Map<string, number>();
    for (const k of (await dienste.uebersichtsstand(HEUTE)).konten) {
      for (const g of (await dienste.kontostand(k.id, HEUTE)).konto!.gruppen) if (g.art === "zurueckgelegt") for (const p of g.posten) zurueckgelegt.set(p.id, p.betrag);
    }
    let anBuchung = 0;
    for (const b of s.sammelnd) {
      const x = await blatt(b.id);
      expect(x).toMatchObject({ offen: b.angespart, ueber: b.imMinus });
      expect(x.verlauf[x.verlauf.length - 1].danach).toBe(b.angespart - b.imMinus);
      if (x.kontoId) expect(zurueckgelegt.get(b.id) ?? 0, b.name).toBe(b.angespart);
      const eine = x.uebrige.zeilen[0];
      if (!eine) continue;
      anBuchung++;
      expect((await dienste.buchungsblatt(eine.id, HEUTE))!.budgets).toContainEqual(expect.objectContaining({ id: b.id, offen: b.angespart }));
    }
    expect(anBuchung).toBeGreaterThan(0);
  });

  it("die Buchungen auf dem Blatt ergeben den Verbrauch, auch bei einer Erstattung und einer aufgeteilten", async () => {
    buche("zurueck", "2026-06-12", 1500, "kat-lebensmittel");
    buche("geteilt", "2026-06-11", -5000, "kat-lebensmittel");
    db.run("UPDATE ist_buchung SET kategorie_id = NULL WHERE id = 'geteilt'");
    for (const [i, [kat, betrag]] of [["kat-lebensmittel", -1000], ["kat-lebensmittel", -700], ["kat-steuern", -3300]].entries()) {
      db.run("INSERT INTO ist_buchung_aufteilung (id, istbuchung_id, kategorie_id, betrag) VALUES (?, 'geteilt', ?, ?)", [`g${i}`, kat, betrag]);
    }
    const erste = await blatt("budget-lebensmittel");
    const alle = [...erste.uebrige.zeilen];
    while (alle.length < erste.uebrige.treffer) alle.push(...(await dienste.budgetblatt("budget-lebensmittel", { ab: alle.length, anzahl: 12 }, HEUTE))!.uebrige.zeilen);
    expect(alle.find((z) => z.id === "geteilt")!.betrag).toBe(-1700);
    expect(-summe([...alle, ...erste.ansehen.zeilen], (z) => z.betrag)).toBe(erste.verbraucht);
    expect(new Set(alle.map((z) => z.id)).size).toBe(alle.length);
  });
});

describe("Details: ein Monat", () => {
  it("ein früherer Monat zeigt seinen Betrag, und die letzte Säule ist die Summe der Liste", async () => {
    // Bis März galt ein kleinerer Betrag.
    const maerz = await dienste.budgetdetails("2026-03", HEUTE);
    expect(maerz.monatlich.find((b) => b.id === "budget-lebensmittel")!.betrag).toBe(45000);
    for (const d of [maerz, await dienste.budgetdetails("2026-06", HEUTE)]) {
      expect(d.zusammen).toHaveLength(6);
      const letzter = d.zusammen[5];
      expect(letzter).toEqual({ monat: d.monat, verbraucht: summe(d.monatlich, (b) => b.verbraucht), betrag: summe(d.monatlich, (b) => b.betrag) });
    }
    expect([maerz.davor, maerz.danach]).toEqual([true, true]);
  });

  it("blättert bis zum ersten Budget, und eines, das es noch nicht gab, fehlt", async () => {
    const erster = String(zeilen("SELECT min(ab_monat) FROM budget_betrag")[0][0]);
    const d = await dienste.budgetdetails(erster, HEUTE);
    expect(d.davor).toBe(false);
    expect(d.monatlich.map((b) => b.id)).not.toContain("budget-fall-gesundheit");
    expect(d.zusammen).toHaveLength(1);
    await expect(dienste.budgetdetails("2026-13", HEUTE)).rejects.toThrow();
  });
});

describe("Details: ein Jahr", () => {
  it("jeder Monat ist die Summe seiner Liste, und der laufende ist der Stand", async () => {
    const s = await dienste.budgetsstand(HEUTE);
    for (const jahr of [2025, 2026, 2027]) {
      const j = await dienste.budgetjahr(jahr, HEUTE);
      expect(j.monate).toHaveLength(12);
      expect(j.summe).toBe(summe(j.monate, (m) => m.summe));
      for (const m of j.monate) {
        const d = await dienste.budgetdetails(m.monat, HEUTE);
        const kommt = m.monat > "2026-06";
        expect(m, m.monat).toEqual({
          monat: m.monat,
          summe: m.dazu + m.verbraucht,
          dazu: summe(d.sammelnd, (b) => b.jeMonat),
          verbraucht: summe(d.monatlich, (b) => (kommt ? b.betrag : b.verbraucht)),
          betrag: summe(d.monatlich, (b) => b.betrag),
          ...(kommt ? { kommt: true } : {}),
        });
      }
    }
    const juni = (await dienste.budgetjahr(2026, HEUTE)).monate[5];
    expect(juni.dazu).toBeGreaterThan(0);
    expect([juni.verbraucht, juni.dazu]).toEqual([summe(s.monatlich, (b) => b.verbraucht), summe(s.sammelnd, (b) => b.jeMonat)]);
  });

  it("blättert vom nächsten Jahr bis zum ersten Budget, und dort zählt der Schnitt erst ab ihm", async () => {
    let j = await dienste.budgetjahr(2027, HEUTE);
    expect([j.davor, j.danach, j.schnitt]).toEqual([true, false, Math.round(j.summe / 12)]);
    while (j.davor) j = await dienste.budgetjahr(j.jahr - 1, HEUTE);
    const erster = j.monate.findIndex((m) => m.betrag + m.dazu > 0);
    expect(erster).toBeGreaterThan(0);
    expect(j.schnitt).toBe(Math.round(j.summe / (12 - erster)));
    for (const jahr of [2028, 1.5, Number.NaN]) await expect(dienste.budgetjahr(jahr, HEUTE)).rejects.toThrow();
  });

  it("eines, das erst beginnt oder die Art wechselt, zählt in jedem Monat, wie es dort gilt", async () => {
    const vorher = (await dienste.budgetjahr(2026, HEUTE)).monate;
    const id = await dienste.budgetErstellen({ wofuer: { neu: "Ohlert" }, art: "monatlich", betrag: 5000, kontoId: "konto-giro", abMonat: "2026-08" });
    await dienste.budgetAendern(id, { art: { art: "uebertrag", abMonat: "2026-10" } });
    const nachher = (await dienste.budgetjahr(2026, HEUTE)).monate;
    expect(nachher.map((m, i) => [m.verbraucht - vorher[i].verbraucht, m.dazu - vorher[i].dazu])).toEqual([
      ...Array(7).fill([0, 0]), [5000, 0], [5000, 0], [0, 5000], [0, 5000], [0, 5000],
    ]);
    db.run("DELETE FROM budget_artwechsel");
    db.run("DELETE FROM budget_betrag");
    db.run("DELETE FROM budget");
    expect(await dienste.budgetjahr(2026, HEUTE)).toMatchObject({ leer: true, summe: 0, schnitt: 0, davor: false });
  });
});

describe("Was auf den Konten sein muss", () => {
  it("ist je Konto, was `frei` dort für Budgets abzieht, und zusammen der Stand der Budgets", async () => {
    const [s, x] = [await dienste.budgetsstand(HEUTE), await dienste.budgetbedarf(HEUTE)];
    expect(x.konten.length).toBeGreaterThan(1);
    expect(summe(x.konten, (k) => k.summe) + x.ohneKonto).toBe(s.offen + s.angespart);
    for (const k of x.konten) {
      const konto = (await dienste.kontostand(k.kontoId, HEUTE)).konto!;
      const posten = konto.gruppen.flatMap((g) => g.posten);
      const von = (quelle: string) => summe(posten.filter((p) => p.quelle === quelle), (p) => p.betrag);
      expect(k).toMatchObject({ summe: von("budget"), ruecklagen: von("ruecklage"), stand: konto.stand, fehlt: Math.max(0, von("budget") + von("ruecklage") - konto.stand - k.kommtNoch) });
    }
  });

  it("ohne Konto steht es für sich, und was dem Konto fehlt, wird genannt", async () => {
    const angespart = (await blatt("budget-fall-beitraege")).offen;
    const vorher = await dienste.budgetbedarf(HEUTE);
    await dienste.budgetAendern("budget-fall-beitraege", { kontoId: null });
    expect((await dienste.budgetbedarf(HEUTE)).ohneKonto).toBe(vorher.ohneKonto + angespart);
    const giro = async () => (await dienste.budgetbedarf(HEUTE)).konten.find((k) => k.kontoId === "konto-giro")!;
    const k = await giro();
    expect(k.fehlt).toBe(0);
    // Eine Buchung ohne Kategorie leert das Konto bis auf einen Euro.
    db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle, zu_pruefen) VALUES ('leer', '2026-06-10', ?, 'konto-giro', 'Aufwand', 'manuell', 0)", [100 - k.stand]);
    expect(await giro()).toMatchObject({ summe: k.summe, stand: 100, fehlt: k.summe + k.ruecklagen - 100 - k.kommtNoch });
  });
});

describe("Alle", () => {
  it("trägt jedes Budget einmal, mit Betrag und Beginn wie auf seinem Blatt, auch ein kommendes", async () => {
    const id = await dienste.budgetErstellen({ wofuer: { neu: "Ohlert" }, art: "uebertrag", betrag: 5000, kontoId: "konto-giro", abMonat: "2026-08" });
    const l = await dienste.budgetliste(HEUTE);
    const alle = [...l.monatlich, ...l.sammelnd];
    expect(alle.map((b) => b.id).sort()).toEqual(zeilen("SELECT id FROM budget ORDER BY id").map((z) => z[0]));
    for (const b of alle) {
      const x = await blatt(b.id);
      expect([b.name, b.betrag, b.beginn, b.konto]).toEqual([x.name, x.betrag, x.beginn, x.konten.find((k) => k.id === x.kontoId)?.name]);
      expect(l.monatlich.includes(b)).toBe(x.art === "monatlich");
    }
    expect(alle.filter((b) => b.kommt).map((b) => b.id)).toEqual([id]);
  });
});

describe("Das Blatt eines Budgets", () => {
  it("trennt, was anzusehen ist; der Verlauf mit Übertrag geht Monat für Monat auf", async () => {
    for (let i = 0; i < 10; i++) buche(`neu-${i}`, "2026-06-13", -100, "kat-lebensmittel", "konto-giro", 1);
    const b = await blatt("budget-lebensmittel");
    expect(b.ansehen.treffer).toBeGreaterThanOrEqual(10);
    expect(b.ansehen.zeilen.length).toBeLessThan(b.ansehen.treffer);
    expect(b.ansehen.zeilen.every((z) => z.ansehen)).toBe(true);
    expect(b.uebrige.zeilen.some((z) => z.ansehen)).toBe(false);

    const v = (await blatt("budget-fall-instandhaltung")).verlauf;
    expect(v).toHaveLength(6);
    for (let i = 1; i < v.length; i++) expect(v[i].danach).toBe(v[i - 1].danach + v[i].dazu - v[i].ausgegeben);
    expect(await dienste.budgetblatt("gibt-es-nicht", SEITE, HEUTE)).toBeNull();
  });

  it("nennt, was darunter für sich zählt, und das Budget darüber", async () => {
    expect((await blatt("budget-fall-gesundheit")).ohne).toContain("Arzt & Apotheke");
    expect((await blatt("budget-fall-behandlung")).dach).toBe("Gesundheit");
  });

  it("ein Budget, das erst beginnt, misst noch nichts und wird nicht früher", async () => {
    const id = await dienste.budgetErstellen({ wofuer: { kategorieId: "kat-steuern" }, art: "monatlich", betrag: 5000, kontoId: "konto-giro", abMonat: "2026-08" });
    buche("vorher", "2026-06-10", -900, "kat-steuern");
    expect(await blatt(id)).toMatchObject({ betrag: 5000, beginn: "2026-08", aenderbarAb: "2026-08", offen: 0, ueber: 0 });
    expect((await dienste.budgetsstand(HEUTE)).monatlich.find((b) => b.id === id)).toMatchObject({ beginnt: "2026-08", offen: 0 });
  });
});

describe("Was die App für ein neues Budget annimmt", () => {
  it("für einen Vorschlag dieselbe Art und denselben Betrag, und er steht nicht zur Wahl, wo es nicht geht", async () => {
    const { ideen } = await dienste.budgetsstand(HEUTE);
    expect(ideen.map((i) => i.art).sort()).toEqual(["monatlich", "uebertrag"]);
    for (const i of ideen) expect((await dienste.budgetannahme(i.kategorieId, HEUTE)).schnitt).toEqual({ art: i.art, betrag: i.betrag });
    await dienste.budgetvorschlagVerwerfen(ideen.find((i) => i.art === "monatlich")!.kategorieId);
    expect((await dienste.budgetsstand(HEUTE)).ideen.map((i) => i.art)).toEqual(["uebertrag"]);
  });

  it("nimmt das Konto, von dem diese Kategorie zuletzt meist bezahlt wurde, nicht die grösste Zahlung", async () => {
    for (let i = 1; i <= 3; i++) buche(`oft-${i}`, `2026-0${i}-10`, -500, "kat-steuern", "konto-kk");
    expect(zeilen("SELECT count(*) FROM ist_buchung WHERE kategorie_id = 'kat-steuern' AND betrag < -50000 AND konto_id = 'konto-giro'")[0][0]).toBe(1);
    expect((await dienste.budgetannahme("kat-steuern", HEUTE)).kontoId).toBe("konto-kk");
    const wahl = await dienste.budgetwahl(HEUTE);
    expect(wahl.kontoId).toBe("konto-giro");
    expect(wahl.konten.map((k) => k.id)).not.toContain("konto-alt");
  });

  it("nennt das Budget darüber und rechnet, was unter ihm zählte", async () => {
    // „Schule" hat keines, „Familie & Kinder" bekommt eines; danach steht es über der Schule.
    const schule = await dienste.budgetannahme("kat-schule-lernen", HEUTE);
    const eltern = String(zeilen("SELECT eltern_id FROM kategorie WHERE id = 'kat-schule-lernen'")[0][0]);
    await dienste.budgetErstellen({ wofuer: { kategorieId: eltern }, art: "uebertrag", betrag: 5000, kontoId: "konto-giro", abMonat: "2025-06" });
    expect(await dienste.budgetannahme("kat-schule-lernen", HEUTE)).toEqual({ ...schule, dach: String(zeilen(`SELECT name FROM kategorie WHERE id = '${eltern}'`)[0][0]) });
  });

  it("sagt je Kategorie, warum es nicht geht, und hält Gleichnamige auseinander", async () => {
    db.run("INSERT INTO kategorie (id, name, eltern_id, default_charakter) VALUES ('zwilling', 'Steuern', 'kat-gesundheit', 'Aufwand')");
    const { kategorien } = await dienste.budgetwahl(HEUTE);
    const h = (id: string) => kategorien.find((k) => k.id === id)!.hindernis;
    expect(h("kat-lebensmittel")).toEqual({ art: "budget" });
    expect(h("kat-haushalt")).toMatchObject({ art: "ruecklage" });
    const ertrag = String(zeilen("SELECT id FROM kategorie WHERE default_charakter = 'Ertrag' LIMIT 1")[0][0]);
    expect(h(ertrag)).toEqual({ art: "keineAusgabe" });
    expect(h("kat-steuern")).toBeUndefined();
    expect(kategorien.find((k) => k.id === "zwilling")!.name).toBe("Steuern (Gesundheit)");
    expect(new Set(kategorien.map((k) => k.name.toLowerCase())).size).toBe(kategorien.length);
  });
});

describe("Anlegen", () => {
  const neu = (x: Partial<NeuesBudget> = {}): NeuesBudget => ({ wofuer: { neu: "Ohlert" }, art: "monatlich", betrag: 5000, kontoId: "konto-giro", abMonat: "2026-06", ...x });

  it("legt Kategorie und Budget zusammen an", async () => {
    const id = await dienste.budgetErstellen(neu());
    const [[kat]] = zeilen(`SELECT kategorie_id FROM budget WHERE id = '${id}'`);
    expect(zeilen(`SELECT name, eltern_id, default_charakter FROM kategorie WHERE id = '${kat}'`)).toEqual([["Ohlert", null, "Aufwand"]]);
    expect(reihe(id)).toEqual([["2026-06", 5000]]);
  });

  it("scheitert das Budget, bleibt keine Kategorie liegen", async () => {
    const vorher = bestand();
    db.run("CREATE TRIGGER nein BEFORE INSERT ON budget_betrag BEGIN SELECT RAISE(ABORT, 'voll'); END");
    await expect(dienste.budgetErstellen(neu())).rejects.toThrow("voll");
    expect(bestand()).toBe(vorher);
  });

  it("eines mit Übertrag trägt ab seinem Beginn", async () => {
    const id = await dienste.budgetErstellen(neu({ wofuer: { kategorieId: "kat-steuern" }, art: "uebertrag", abMonat: "2026-04" }));
    expect(zeilen(`SELECT start, traegt_ab, art FROM budget WHERE id = '${id}'`)).toEqual([["2026-04-01", "2026-04-01", "uebertrag"]]);
    expect((await blatt(id)).offen).toBe(15000);
  });

  it("darf vergangen beginnen und Angespartes mitbringen; das steht im Stand und kostet keinen Monat", async () => {
    const vorher = await kosten();
    const id = await dienste.budgetErstellen(neu({ wofuer: { neu: "Ohlert" }, art: "uebertrag", abMonat: "2026-03", angespart: 30000 }));
    expect(zeilen(`SELECT start, anfangsbestand FROM budget WHERE id = '${id}'`)).toEqual([["2026-03-01", 30000]]);
    const b = await blatt(id);
    expect(b).toMatchObject({ offen: 50000, beginn: "2026-03", nichtVor: "2026-03" });
    expect(b.verlauf.map((m) => [m.monat, m.danach, m.schonDa])).toEqual([["2026-03", 35000, 30000], ["2026-04", 40000, undefined], ["2026-05", 45000, undefined], ["2026-06", 50000, undefined]]);
    const nachher = await kosten();
    expect([...nachher].map(([m, k]) => [m, k - vorher.get(m)!])).toEqual([["2026-01", 0], ["2026-02", 0], ["2026-03", -5000], ["2026-04", -5000], ["2026-05", -5000]]);
  });

  it.each<[string, Partial<NeuesBudget>, string]>([
    ["Angespartes unter null", { art: "uebertrag", angespart: -1 }, "budget.angespartUngueltig"],
    ["Angespartes, wo nichts gesammelt wird", { angespart: 100 }, "bringt etwas mit"],
    ["es gibt schon eines", { wofuer: { kategorieId: "kat-lebensmittel" } }, "budget.existiert"],
    ["eine Rücklage hängt daran", { wofuer: { kategorieId: "kat-haushalt" } }, "budget.kategorieHatRuecklage"],
    ["der Name ist vergeben", { wofuer: { neu: " steuern " } }, "budget.kategorieGibtEs"],
    ["kein Name", { wofuer: { neu: "  " } }, "name.fehlt"],
    ["kein Betrag", { betrag: 0 }, "rahmen.groesserNull"],
    ["ein halber Cent", { betrag: 10.5 }, "rahmen.groesserNull"],
    ["ein stillgelegtes Konto", { kontoId: "konto-alt" }, "konto.waehlen"],
    ["ein Monat, den es nicht gibt", { abMonat: "2026-13" }, "startdatum.ungueltig"],
  ])("geht nicht, und nichts ist geschrieben: %s", async (_fall, x, code) => {
    const vorher = bestand();
    await expect(dienste.budgetErstellen(neu(x))).rejects.toThrow(code);
    expect(bestand()).toBe(vorher);
  });
});

describe("Ändern", () => {
  const zeile = (id: string) => zeilen(`SELECT * FROM budget WHERE id = '${id}'`);

  it("der Betrag gilt ab dem Monat, die früheren und alles andere bleiben", async () => {
    const vorher = { budget: zeile("budget-lebensmittel"), reihe: reihe("budget-lebensmittel") };
    const mai = (await dienste.budgetdetails("2026-05", HEUTE)).monatlich;
    await dienste.budgetAendern("budget-lebensmittel", { betrag: { cent: 60000, abMonat: "2026-06" } });
    expect(reihe("budget-lebensmittel")).toEqual([...vorher.reihe, ["2026-06", 60000]]);
    expect(zeile("budget-lebensmittel")).toEqual(vorher.budget);
    expect((await dienste.budgetdetails("2026-05", HEUTE)).monatlich).toEqual(mai);
    // Noch einmal im selben Monat ersetzt, und derselbe Betrag schreibt keine Zeile dazu.
    await dienste.budgetAendern("budget-lebensmittel", { betrag: { cent: 61000, abMonat: "2026-06" } });
    await dienste.budgetAendern("budget-lebensmittel", { betrag: { cent: 61000, abMonat: "2026-07" } });
    expect(reihe("budget-lebensmittel")).toEqual([...vorher.reihe, ["2026-06", 61000]]);
  });

  it("nur das Konto, ohne den eigenen Namen und den Beginn des Sammelns zu verlieren", async () => {
    const [vorher] = zeile("budget-fall-fahrzeug");
    await dienste.budgetAendern("budget-fall-fahrzeug", { kontoId: "konto-giro" });
    expect(zeile("budget-fall-fahrzeug")).toEqual([vorher.map((x) => (x === "konto-tagesgeld" ? "konto-giro" : x))]);
    await dienste.budgetAendern("budget-fall-fahrzeug", { kontoId: null });
    expect((await blatt("budget-fall-fahrzeug")).kontoId).toBeUndefined();
  });

  const wechsel = (id: string) => zeilen(`SELECT ab_monat, art FROM budget_artwechsel WHERE budget_id = '${id}' ORDER BY ab_monat`);
  const gehtAuf = async (id: string) => {
    // Ein Budget steht in genau einer der beiden Listen, und überall mit derselben Zahl.
    const [s, x] = [await dienste.budgetsstand(HEUTE), await blatt(id)];
    const [m, u] = [s.monatlich.filter((b) => b.id === id), s.sammelnd.filter((b) => b.id === id)];
    expect([m.length, u.length]).toEqual(x.art === "monatlich" ? [1, 0] : [0, 1]);
    expect(x.offen).toBe(m[0]?.offen ?? u[0]!.angespart);
    return x;
  };

  it("die Art ab einem vergangenen Monat: davor bleibt jeder Monat, ab da sammelt es", async () => {
    const vorher = { kosten: await kosten(), maerz: await dienste.budgetdetails("2026-03", HEUTE), zeile: zeile("budget-freizeit") };
    await dienste.budgetAendern("budget-freizeit", { art: { art: "uebertrag", abMonat: "2026-04" } });
    expect(wechsel("budget-freizeit")).toEqual([["2026-04", "uebertrag"]]);
    expect(zeile("budget-freizeit")).toEqual(vorher.zeile);
    expect(await dienste.budgetdetails("2026-03", HEUTE)).toEqual(vorher.maerz);
    const nachher = await kosten();
    for (const m of ["2026-01", "2026-02", "2026-03"]) expect(nachher.get(m), m).toBe(vorher.kosten.get(m));
    const b = await gehtAuf("budget-freizeit");
    expect(b.arten.map((a) => a.art)).toEqual(["monatlich", "uebertrag"]);
    const ab = b.verlauf.filter((m) => m.art === "uebertrag");
    expect(ab.map((m) => m.monat)).toEqual(["2026-04", "2026-05", "2026-06"]);
    expect(summe(ab, (m) => m.dazu - m.ausgegeben)).toBe(b.offen - b.ueber);
  });

  it("von „Sammelt sich an“ zu „Jeden Monat neu“: das Angesparte ist auf dem Konto wieder frei", async () => {
    const angespart = (await blatt("budget-fall-beitraege")).offen;
    expect(angespart).toBeGreaterThan(0);
    const konto = async () => (await dienste.kontostand((await blatt("budget-fall-beitraege")).kontoId!, HEUTE)).konto!;
    const zurueckgelegt = (k: Awaited<ReturnType<typeof konto>>) => k.gruppen.flatMap((g) => (g.art === "zurueckgelegt" ? g.posten : [])).filter((p) => p.id === "budget-fall-beitraege");
    expect(zurueckgelegt(await konto())).toEqual([expect.objectContaining({ betrag: angespart })]);
    await dienste.budgetAendern("budget-fall-beitraege", { art: { art: "monatlich", abMonat: "2026-06" } });
    expect(zurueckgelegt(await konto())).toEqual([]);
    expect((await gehtAuf("budget-fall-beitraege")).art).toBe("monatlich");
  });

  it("Betrag und Art zusammen, und eine spätere Änderung verliert nichts davon", async () => {
    const id = await dienste.budgetErstellen({ wofuer: { neu: "Ohlert" }, art: "uebertrag", betrag: 5000, kontoId: "konto-giro", abMonat: "2026-03", angespart: 30000 });
    await dienste.budgetAendern(id, { betrag: { cent: 8000, abMonat: "2026-05" }, art: { art: "monatlich", abMonat: "2026-05" } });
    await dienste.budgetAendern(id, { betrag: { cent: 9000, abMonat: "2026-06" }, kontoId: "konto-tagesgeld" });
    expect(zeilen(`SELECT start, anfangsbestand, art, traegt_ab, konto_id FROM budget WHERE id = '${id}'`)).toEqual([["2026-03-01", 30000, "uebertrag", "2026-03-01", "konto-tagesgeld"]]);
    expect(wechsel(id)).toEqual([["2026-05", "monatlich"]]);
    expect(reihe(id)).toEqual([["2026-03", 5000], ["2026-05", 8000], ["2026-06", 9000]]);
    await dienste.budgetLoeschen(id);
    expect(wechsel(id)).toEqual([]);
  });

  it.each([
    ["monatlich ohne Konto", "budget-fall-fahrzeug", { art: { art: "monatlich", abMonat: "2026-06" }, kontoId: null }, "konto.waehlen"],
    ["vor dem Beginn des Sammelns", "budget-fall-beitraege", { art: { art: "monatlich", abMonat: "2020-01" } }, "budget.vorBeginn"],
    ["ein Betrag vor dem Beginn des Sammelns", "budget-fall-beitraege", { betrag: { cent: 100, abMonat: "2020-01" } }, "budget.vorBeginn"],
    ["ein Monat, den es nicht gibt", "budget-freizeit", { art: { art: "uebertrag", abMonat: "2026-13" } }, "startdatum.ungueltig"],
    ["ein monatliches braucht ein Konto", "budget-freizeit", { kontoId: null }, "konto.waehlen"],
    ["null ist kein Betrag", "budget-freizeit", { betrag: { cent: 0, abMonat: "2026-06" } }, "rahmen.groesserNull"],
    ["es gibt es nicht mehr", "weg", { betrag: { cent: 100, abMonat: "2026-06" } }, "budget.unbekannt"],
  ])("%s", async (_fall, id, aenderung, code) => {
    const vorher = bestand();
    await expect(dienste.budgetAendern(id, aenderung as Budgetaenderung)).rejects.toThrow(code);
    expect(bestand()).toBe(vorher);
  });
});

describe("Jeder Aufruf liest jede grosse Tabelle höchstens einmal ganz", () => {
  const ganz = (tabelle: string) => abfragen.filter((s) => new RegExp(`FROM ${tabelle}\\b`).test(s) && !/\bWHERE\b/.test(s)).length;
  it.each<[string, () => Promise<unknown>, number]>([
    ["budgetsstand", () => dienste.budgetsstand(HEUTE), 1],
    ["budgetjahr", () => dienste.budgetjahr(2026, HEUTE), 0],
    ["budgetdetails", () => dienste.budgetdetails("2026-06", HEUTE), 0],
    ["budgetbedarf", () => dienste.budgetbedarf(HEUTE), 0],
    ["budgetliste", () => dienste.budgetliste(HEUTE), 0],
    ["budgetblatt", () => blatt("budget-lebensmittel"), 0],
    ["budgetwahl", () => dienste.budgetwahl(HEUTE), 0],
    ["budgetannahme", () => dienste.budgetannahme("kat-steuern", HEUTE), 1],
  ])("%s", async (_name, aufruf, belege) => {
    await aufruf();
    expect([ganz("ist_buchung"), ganz("umsatz_roh")]).toEqual([1, belege]);
  });
});
