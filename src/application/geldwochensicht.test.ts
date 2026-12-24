// Welche Konten in die Wochen eingehen und was die Vorschau hineinreicht: was schon gebucht oder
// vorgemerkt ist, was überfällig ist, die Budgets. Die Wochen selbst sind im Kern geprüft (`core/geldJeWoche.test.ts`).
// Alle Werte erfunden.

import { describe, expect, it } from "vitest";
import type { Analysebasis } from "./analysesichten";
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
  budgets: [],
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

  it("kommt ohne liquides Konto ohne Wochen zurueck", () => {
    expect(analyseGeldJeWoche(basis({ konten: [] }), HEUTE)).toEqual({ summe: { start: 0, wochen: [] }, konten: [] });
  });
});

describe("Was in die Vorschau eingeht", () => {
  const rate = { id: "v1", vertragId: "v1", bezeichnung: "Ravensbeck", betrag: -80000, rhythmus: "monatlich", startdatum: "2026-01-05", charakter: "Aufwand", kontoId: "giro" } as const;
  const giro = (extra: Partial<Analysebasis>) => analyseGeldJeWoche(basis({ regeln: [], ...extra }), HEUTE).konten[0];
  const tief = (k: ReturnType<typeof giro>) => Math.min(...k.wochen.slice(0, 3).map((w) => w.fest.tiefstand));

  it("trennt die feste von der erwarteten Linie: ein Budget steht nur in der erwarteten", () => {
    const k = giro({ budgets: [{ id: "b1", kategorieId: "alltag", kontoId: "giro", art: "monatlich", start: "2026-01-01", betraege: [{ abMonat: "2026-01", betrag: 60000 }] }], kategorien: [{ id: "alltag", name: "Alltag", defaultCharakter: "Aufwand" }] });
    expect(k.wochen[1].stand.fest).toBe(100000);
    expect(k.wochen[1].stand.erwartet).toBeLessThan(100000);
  });

  it("beginnt mit dem Stand abzüglich dessen, was die Bank schon vorgemerkt hat", () => {
    expect(giro({ vormerkungen: [{ id: "v1", zahlungskontoId: "giro", betrag: -25000, waehrung: "EUR", gegenpartei: "Ohlert", verwendungszweck: "", erfasstAm: "2026-06-02" }] }).start).toBe(75000);
  });

  it("zieht eine Rate, die dem Vertrag schon zugeordnet gebucht ist, nicht noch einmal ab", () => {
    const k = giro({
      regeln: [rate],
      buchungen: [{ id: "z1", datum: "2026-06-03", betrag: -80000, kontoId: "giro", charakter: "Aufwand", quelle: "import" }],
      vertragJeBuchung: new Map([["z1", "v1"]]),
    });
    expect([k.start, tief(k)]).toEqual([20000, 20000]);
  });

  it("zieht eine Rate, die als Vormerkung schon im Stand steckt, nicht noch einmal ab", () => {
    const k = giro({
      regeln: [rate],
      vormerkungen: [{ id: "vm1", zahlungskontoId: "giro", betrag: -80000, waehrung: "EUR", gegenpartei: "Ravensbeck Verwaltung", verwendungszweck: "", erfasstAm: HEUTE }],
      // Dieselben Merkmale, an denen der Vertrag seine Buchungen erkennt.
      erkennungen: [{ vertragId: "v1", merkmale: [{ art: "empfaenger", muster: "Ravensbeck*" }] }],
    });
    expect([k.start, tief(k)]).toEqual([20000, 20000]);
  });

  it("behält eine Rate, die vor heute fällig war und nicht gebucht ist, als heute fällig", () => {
    const k = giro({ regeln: [{ ...rate, startdatum: "2026-01-01" }] });
    expect(k.wochen[0].posten).toEqual([{ datum: HEUTE, bezeichnung: "Ravensbeck", betrag: -80000, ueberfaelligSeit: "2026-06-01" }]);
    expect(tief(k)).toBe(20000);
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
