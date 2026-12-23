// Welche Konten in die Wochen eingehen und dass sie dieselbe Rechnung zeigen wie „Reicht
// das Geld?". Die Wochen selbst sind im Kern geprüft (`core/geldJeWoche.test.ts`).
// Alle Werte erfunden.

import { describe, expect, it } from "vitest";
import { analyseLiquiditaet, type Analysebasis } from "./analysesichten";
import { analyseGeldJeWoche, kontoausblickAus } from "./geldwochensicht";

// Ein Mittwoch.
const HEUTE = "2026-06-03";

const basis = (extra: Partial<Analysebasis> = {}): Analysebasis => ({
  buchungen: [],
  konten: [
    { id: "giro", bezeichnung: "Giro", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 100000 },
    { id: "zweit", bezeichnung: "Zweitkonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 20000 },
    { id: "alt", bezeichnung: "Altes Giro", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 5000, aktiv: false },
    { id: "topf", bezeichnung: "Tagesgeld", typ: "Tagesgeld", klasse: "ruecklage", inhaberIds: [], saldo: 300000 },
  ],
  kategorien: [],
  kontoNamen: new Map([["giro", "Giro"], ["zweit", "Zweitkonto"], ["alt", "Altes Giro"], ["topf", "Tagesgeld"]]),
  umsatzZuBuchung: new Map(),
  vertragsnamen: new Map(),
  vertragZuBuchung: new Map(),
  budgets: [],
  vertraege: [],
  regeln: [
    { id: "r1", bezeichnung: "Brunsing", betrag: -70000, rhythmus: "monatlich", startdatum: "2026-06-10", charakter: "Aufwand", kontoId: "giro" },
    { id: "r2", bezeichnung: "Umbuchung innen", betrag: -10000, rhythmus: "monatlich", startdatum: "2026-06-11", charakter: "Umschichtung", kontoId: "giro", gegenkontoId: "zweit" },
    { id: "r3", bezeichnung: "Umbuchung hinaus", betrag: -5000, rhythmus: "monatlich", startdatum: "2026-06-12", charakter: "Umschichtung", kontoId: "giro", gegenkontoId: "topf" },
  ],
  ruecklagen: [],
  ausbuchungsdaten: [],
  ausbuchungen: [],
  beendete: [],
  ruecklagenzuordnungen: [],
  vertragJeBuchung: new Map(),
  vormerkungen: [],
  ...extra,
});

describe("analyseGeldJeWoche", () => {
  it("zeigt je liquidem, aktivem Konto seine Wochen und daneben die Summe", () => {
    const sicht = analyseGeldJeWoche(basis(), HEUTE);
    expect(sicht.konten.map((k) => [k.kontoId, k.name, k.start])).toEqual([
      ["giro", "Giro", 100000],
      ["zweit", "Zweitkonto", 20000],
    ]);
    expect(sicht.summe.start).toBe(120000);
    expect(sicht.konten[0].wochen[1].stand.fest).toBe(15000);
    expect(sicht.konten[1].wochen[1].stand.fest).toBe(30000);
    expect(sicht.summe.wochen[1].stand.fest).toBe(45000);
  });

  it("laesst in der Summe nur die Umbuchung zwischen den gezeigten Konten weg", () => {
    const { summe, konten } = analyseGeldJeWoche(basis(), HEUTE);
    expect(summe.wochen[1].posten.map((p) => p.bezeichnung)).toEqual(["Brunsing", "Umbuchung hinaus"]);
    expect(konten[1].wochen[1].posten).toEqual([{ datum: "2026-06-11", bezeichnung: "Umbuchung innen", betrag: 10000 }]);
  });

  it("reicht ohne weitere Angabe ueber mindestens fuenf volle Wochen", () => {
    const volle = analyseGeldJeWoche(basis(), HEUTE).summe.wochen.filter((w) => w.tage.length === 7);
    expect(volle.length).toBeGreaterThanOrEqual(5);
  });

  it("zeigt dieselben Tage und denselben Tiefstand wie die Liquiditaetsvorschau", () => {
    const { summe, konten } = analyseGeldJeWoche(basis(), HEUTE);
    const liquiditaet = analyseLiquiditaet(basis(), HEUTE);
    expect(summe.wochen.flatMap((w) => w.tage.map((t) => [t.datum, t.fest, t.erwartet]))).toEqual(
      liquiditaet.kurve.map((t) => [t.datum, t.fest, t.erwartet]),
    );
    expect(Math.min(...konten[0].wochen.map((w) => w.fest.tiefstand))).toBe(liquiditaet.zeilen[0].fest.tiefstand);
    expect(summe.wochen[summe.wochen.length - 1].bis).toBe(liquiditaet.bis);
  });

  it("kommt ohne liquides Konto ohne Wochen zurueck", () => {
    expect(analyseGeldJeWoche(basis({ konten: [] }), HEUTE)).toEqual({ summe: { start: 0, wochen: [] }, konten: [] });
  });
});

describe("kontoausblickAus", () => {
  it("zeigt für ein liquides Konto dieselben ersten fünf Wochen wie die Sicht über alle", () => {
    const alle = analyseGeldJeWoche(basis(), HEUTE);
    for (const k of alle.konten) {
      const einzeln = kontoausblickAus(basis(), k.kontoId, HEUTE)!;
      expect(einzeln.start).toBe(k.start);
      expect(einzeln.wochen).toEqual(k.wochen.slice(0, 5).map(({ tage: _, ...w }) => w));
      expect(einzeln.wochen).toHaveLength(5);
    }
  });

  it("rechnet ein Konto, das nicht liquide ist, samt der Umbuchung dorthin", () => {
    const topf = kontoausblickAus(basis(), "topf", HEUTE)!;
    expect(topf.start).toBe(300000);
    expect(topf.wochen[1].posten).toEqual([{ datum: "2026-06-12", bezeichnung: "Umbuchung hinaus", betrag: 5000 }]);
  });

  it("hat für ein stillgelegtes oder unbekanntes Konto keine Wochen", () => {
    expect(kontoausblickAus(basis(), "alt", HEUTE)).toBeNull();
    expect(kontoausblickAus(basis(), "nirgends", HEUTE)).toBeNull();
  });
});
