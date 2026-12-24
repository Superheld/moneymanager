// Die Aufrufe der Analyse gegen den erfundenen Spielstand: jede Liste ergibt ihre Summe, und was
// so heisst wie woanders, ist dieselbe Zahl.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import type { Kurzzeile, Verlaufsspanne } from "../application";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

const HEUTE = "2026-06-15";
const SEITE = { ab: 0, anzahl: 20 };

let SQL: SqlJsStatic;
let db: Database;

beforeAll(async () => {
  const require = createRequire(import.meta.url);
  SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
});
beforeEach(() => {
  db = new SQL.Database();
  for (const m of MIGRATIONS) for (const sql of m.sql) db.run(sql);
  halter.setzen(pluginApi(db));
});
const spielstand = () => seedEinspielen(db, new Date(2026, 5, 15));

const summe = <T,>(liste: readonly T[], wert: (x: T) => number): number => liste.reduce((s, x) => s + wert(x), 0);
const zahl = (sql: string) => Number(db.exec(sql)[0].values[0][0]);
const ausgabe = (id: string, datum: string, betrag: number, kategorie: string | null) =>
  db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, kategorie_id, charakter, quelle, notiz) VALUES (?, ?, ?, 'konto-giro', ?, 'Aufwand', 'manuell', ?)", [id, datum, betrag, kategorie, `Name ${id}`]);

async function alleZeilen(id: string | null, monat: string): Promise<Kurzzeile[]> {
  const raus: Kurzzeile[] = [];
  for (;;) {
    const b = (await dienste.ausgabenblatt(id, monat, { ab: raus.length, anzahl: 20 }, HEUTE))!;
    raus.push(...b.zeilen);
    if (b.zeilen.length === 0 || raus.length >= b.treffer) return raus;
  }
}

describe("Ausgaben", () => {
  it("die Zeilen ergeben den Monat, und der ist alles Ausgegebene des Bestands", async () => {
    spielstand();
    const m = await dienste.ausgabenmonat("2026-05", HEUTE);
    expect(m.zeilen.length).toBeGreaterThan(4);
    expect(summe(m.zeilen, (z) => z.betrag)).toBe(m.gesamt.betrag);
    expect(m.gesamt.betrag).toBe(-zahl("SELECT sum(betrag) FROM ist_buchung WHERE charakter = 'Aufwand' AND transfer_id IS NULL AND datum LIKE '2026-05-%'"));
    expect([m.laufend, m.davor, m.vergleich]).toEqual([false, true, 5]);
  });

  it("jedes Blatt trägt die Zahl seiner Zeile; Unterkategorien und Buchungen ergeben sie", async () => {
    spielstand();
    const m = await dienste.ausgabenmonat("2026-05", HEUTE);
    let geteilt = 0;
    for (const z of m.zeilen) {
      const b = (await dienste.ausgabenblatt(z.kategorieId, "2026-05", SEITE, HEUTE))!;
      expect(b, z.name).toMatchObject({ name: z.name, betrag: z.betrag, schnitt: z.schnitt });
      expect(b.verlauf.map((v) => v.monat)).toEqual(["2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05"]);
      expect(b.verlauf[5].betrag).toBe(z.betrag);
      expect(Math.round(summe(b.verlauf.slice(0, 5), (v) => v.betrag) / 5)).toBe(z.schnitt);
      expect(summe(await alleZeilen(z.kategorieId, "2026-05"), (x) => -x.betrag), z.name).toBe(z.betrag);
      if (b.unter.length === 0) continue;
      geteilt++;
      expect(summe(b.unter, (x) => x.betrag), z.name).toBe(z.betrag);
      const kind = b.unter.find((x) => !x.direkt)!;
      expect(await dienste.ausgabenblatt(kind.kategorieId, "2026-05", SEITE, HEUTE)).toMatchObject({ name: kind.name, betrag: kind.betrag, schnitt: kind.schnitt });
    }
    expect(geteilt).toBeGreaterThan(0);
  });

  it("der laufende Monat reicht bis heute: was erst kommt, ist nicht ausgegeben", async () => {
    spielstand();
    const vorher = await dienste.ausgabenmonat("2026-06", HEUTE);
    ausgabe("morgen", "2026-06-16", -7700, "kat-lebensmittel");
    const nachher = await dienste.ausgabenmonat("2026-06", HEUTE);
    expect(nachher.laufend).toBe(true);
    expect(nachher).toEqual(vorher);
    ausgabe("heute", HEUTE, -7700, "kat-lebensmittel");
    expect((await dienste.ausgabenmonat("2026-06", HEUTE)).gesamt.betrag).toBe(vorher.gesamt.betrag + 7700);
  });

  it("der Schnitt nimmt nur ganz erfasste Monate, und leere darunter zählen mit", async () => {
    spielstand();
    db.run("DELETE FROM ist_buchung_aufteilung");
    db.run("DELETE FROM umsatz_verarbeitung");
    db.run("DELETE FROM ist_buchung");
    ausgabe("a", "2026-02-10", -90000, "kat-lebensmittel");
    ausgabe("b", "2026-03-05", -3000, "kat-lebensmittel");
    ausgabe("c", "2026-05-05", -4000, "kat-lebensmittel");
    // Februar beginnt mitten im Monat; März mit 30,00 und April mit nichts ergeben den Schnitt.
    expect(await dienste.ausgabenmonat("2026-05", HEUTE)).toMatchObject({ davor: true, vergleich: 2, gesamt: { betrag: 4000, schnitt: 1500 } });
    expect(await dienste.ausgabenmonat("2026-02", HEUTE)).toMatchObject({ davor: false, vergleich: 0, gesamt: { betrag: 90000, schnitt: 0 } });
  });

  it("sagt, was es nicht gibt, und nimmt keine falsche Frage an", async () => {
    spielstand();
    expect(await dienste.ausgabenblatt("gibt-es-nicht", "2026-05", SEITE, HEUTE)).toBeNull();
    await expect(dienste.ausgabenmonat("2026-13", HEUTE)).rejects.toThrow();
    await expect(dienste.ausgabenblatt(null, "2026-05", { ab: 0, anzahl: 500 }, HEUTE)).rejects.toThrow();
    await expect(dienste.ausgabenverlauf("24" as Verlaufsspanne, HEUTE)).rejects.toThrow();
  });
});

describe("Verlauf", () => {
  it.each(["6", "12"] as const)("%s Monate: dieselben Zahlen wie „Übrig geblieben“ der Übersicht, ohne den laufenden", async (spanne) => {
    spielstand();
    const v = await dienste.ausgabenverlauf(spanne, HEUTE);
    // Woraus die Übersicht ihre Säulen zeichnet.
    const uebersicht = new Map((await dienste.analysekosten("24", HEUTE)).monate.map((m) => [m.monat, m]));
    expect(v.abschnitte).toHaveLength(Number(spanne));
    expect(v.abschnitte[v.abschnitte.length - 1].id).toBe("2026-05");
    for (const a of v.abschnitte) {
      const m = uebersicht.get(a.id)!;
      expect(a, a.id).toMatchObject({ eingenommen: m.einnahmen, gekostet: m.kostenGesamt, uebrig: m.ergebnis });
      expect(a.eingenommen - a.gekostet).toBe(a.uebrig);
      expect(summe(a.kosten, (k) => k.betrag)).toBe(a.gekostet);
    }
    expect(v.schnitt.eingenommen - v.schnitt.gekostet).toBe(v.schnitt.uebrig);
    expect(v.schnitt.gekostet).toBe(Math.round(summe(v.abschnitte, (a) => a.gekostet) / v.monate));
  });

  it("ein Jahr ist die Summe seiner Monate; das laufende endet mit dem Vormonat", async () => {
    spielstand();
    const v = await dienste.ausgabenverlauf("jahre", HEUTE);
    const dieses = v.abschnitte[v.abschnitte.length - 1];
    expect(dieses).toMatchObject({ id: "2026", von: "2026-01", bis: "2026-05" });
    const monate = (await dienste.ausgabenverlauf("12", HEUTE)).abschnitte.filter((a) => a.id >= "2026-01");
    expect(dieses.uebrig).toBe(summe(monate, (a) => a.uebrig));
    expect(dieses.gekostet).toBe(summe(monate, (a) => a.gekostet));
    const alle = (await dienste.analysekosten("alles", HEUTE)).monate;
    const ganze = v.abschnitte.filter((a) => a.von.endsWith("-01") && a.bis.endsWith("-12"));
    for (const j of ganze) expect(summe(alle.filter((m) => m.monat.startsWith(j.id)), (m) => m.ergebnis)).toBe(j.uebrig);
  });

  it("vor dem ersten ganzen Monat gibt es keinen", async () => {
    spielstand();
    expect(await dienste.ausgabenverlauf("6", "2020-01-10")).toMatchObject({ abschnitte: [], monate: 0 });
  });
});

describe("Ausblick", () => {
  it("jede Woche geht auf, schliesst an die vorige an, und ein Konto trägt die Zahlen seiner Seite", async () => {
    spielstand();
    const alle = await dienste.geldausblick(null, HEUTE);
    expect(alle.konten.length).toBeGreaterThan(1);
    expect(alle.kontoId).toBeNull();
    for (const a of [alle, ...(await Promise.all(alle.konten.map((k) => dienste.geldausblick(k.id, HEUTE))))]) {
      expect(a.wochen.length).toBeGreaterThan(12);
      a.wochen.forEach((w, i) => {
        expect(w.anfang + summe(w.posten, (p) => p.betrag) - w.budgets).toBe(w.ende);
        expect(w.tiefstand).toBeLessThanOrEqual(w.ende);
        if (i > 0) expect(w.anfang).toBe(a.wochen[i - 1].ende);
      });
      expect(!!a.minusAb).toBe(a.wochen.some((w) => w.tiefstand < 0));
      if (!a.kontoId) continue;
      const seite = (await dienste.kontowochen(a.kontoId, HEUTE))!;
      expect(seite.wochen.map((w) => [w.von, w.stand.erwartet])).toEqual(a.wochen.slice(0, seite.wochen.length).map((w, i) => [w.von, seite.wochen[i].bis === w.bis ? w.ende : NaN]));
    }
  });

  it("ein Konto, das es nicht mehr gibt, zeigt alle; ohne Alltagskonto gibt es keine Woche", async () => {
    spielstand();
    expect(await dienste.geldausblick("gibt-es-nicht", HEUTE)).toEqual(await dienste.geldausblick(null, HEUTE));
    db.run("UPDATE zahlungskonto SET klasse = 'sparen'");
    expect(await dienste.geldausblick(null, HEUTE)).toEqual({ konten: [], kontoId: null, wochen: [] });
  });
});

describe("Ohne Budget", () => {
  it("ist dieselbe Zahl wie „Ungeplant“ im Verlauf, und jedes Blatt ergibt seine Zeile", async () => {
    spielstand();
    const verlauf = await dienste.ausgabenverlauf("6", HEUTE);
    let gezaehlt = 0;
    for (const a of verlauf.abschnitte) {
      const o = await dienste.ohneBudget(a.id, HEUTE);
      expect(o.betrag, a.id).toBe(a.kosten.find((k) => k.art === "ungeplant")?.betrag ?? 0);
      expect(summe(o.zeilen, (z) => z.betrag)).toBe(o.betrag);
      for (const z of o.zeilen) {
        const b = (await dienste.ohneBudgetBlatt(z.kategorieId, a.id, SEITE, HEUTE))!;
        expect(b).toMatchObject(z.wartet ? { betrag: z.betrag, name: z.name, wartet: true } : { betrag: z.betrag, name: z.name });
        expect(b.treffer).toBe(b.zeilen.length);
        expect(summe(b.zeilen, (x) => -x.betrag)).toBe(z.betrag);
        gezaehlt++;
      }
    }
    expect(gezaehlt).toBeGreaterThan(3);
  });

  it("bietet ein Budget nur an, wo eines hängen kann, und danach steht die Kategorie nicht mehr da", async () => {
    spielstand();
    ausgabe("frei", "2026-06-02", -3300, "kat-steuern");
    ausgabe("ohne", "2026-06-02", -1100, null);
    ausgabe("morgen", "2026-06-16", -9900, "kat-steuern");
    const b = (await dienste.ohneBudgetBlatt("kat-steuern", "2026-06", SEITE, HEUTE))!;
    expect(b).toMatchObject({ budgetMoeglich: true });
    expect(b.zeilen.map((z) => z.id)).toContain("frei");
    expect(b.zeilen.map((z) => z.id)).not.toContain("morgen");
    expect((await dienste.ohneBudgetBlatt(null, "2026-06", SEITE, HEUTE))!.budgetMoeglich).toBe(false);
    const hindernisse = (await dienste.budgetwahl(HEUTE)).kategorien;
    for (const z of (await dienste.ohneBudget("2026-06", HEUTE)).zeilen) {
      if (!z.kategorieId) continue;
      expect((await dienste.ohneBudgetBlatt(z.kategorieId, "2026-06", SEITE, HEUTE))!.budgetMoeglich).toBe(!hindernisse.find((k) => k.id === z.kategorieId)!.hindernis);
    }
    await dienste.budgetErstellen({ wofuer: { kategorieId: "kat-steuern" }, art: "monatlich", betrag: 5000, kontoId: "konto-giro", abMonat: "2026-06" });
    expect((await dienste.ohneBudget("2026-06", HEUTE)).zeilen.map((z) => z.kategorieId)).not.toContain("kat-steuern");
    expect(await dienste.ohneBudgetBlatt("gibt-es-nicht", "2026-06", SEITE, HEUTE)).toBeNull();
    await expect(dienste.ohneBudget("2026-13", HEUTE)).rejects.toThrow();
  });
});
