// Die Vorschau nach Wochen. Alle Werte erfunden.

import { describe, expect, it } from "vitest";
import { geldJeWoche } from "./geldJeWoche";
import { liquiditaetskurve, liquiditaetsvorschau, type LiquiditaetsEingabe } from "./liquiditaet";
import type { Zahlungskonto } from "./konten/konto";
import type { Zahlungsregel } from "./basis/zahlungsregel";

const konto = (over: Partial<Zahlungskonto> = {}): Zahlungskonto => ({
  id: "giro", bezeichnung: "Giro", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 100000, ...over,
});

const regel = (over: Partial<Zahlungsregel> = {}): Zahlungsregel => ({
  id: "r1", bezeichnung: "Farnholt", betrag: -80000, rhythmus: "monatlich", startdatum: "2026-06-10",
  charakter: "Aufwand", kontoId: "giro", ...over,
});

const vorschau = (over: Partial<LiquiditaetsEingabe> & Pick<LiquiditaetsEingabe, "heute" | "tage">) =>
  liquiditaetsvorschau({ konten: [konto()], buchungen: [], regeln: [], ...over });

const grenzen = (heute: string, tage: number) =>
  geldJeWoche(vorschau({ heute, tage })).map((w) => [w.von, w.bis]);

describe("geldJeWoche — die Grenzen", () => {
  it("beginnt heute, geht von Montag bis Sonntag und endet mit dem Fenster", () => {
    // Der 3. Juni 2026 ist ein Mittwoch.
    expect(grenzen("2026-06-03", 13)).toEqual([
      ["2026-06-03", "2026-06-07"],
      ["2026-06-08", "2026-06-14"],
      ["2026-06-15", "2026-06-16"],
    ]);
  });

  it("hat am Sonntag eine erste Woche aus einem einzigen Tag", () => {
    expect(grenzen("2026-06-07", 7)).toEqual([
      ["2026-06-07", "2026-06-07"],
      ["2026-06-08", "2026-06-14"],
    ]);
  });

  it("hat am Montag eine volle erste Woche", () => {
    expect(grenzen("2026-06-08", 7)).toEqual([
      ["2026-06-08", "2026-06-14"],
      ["2026-06-15", "2026-06-15"],
    ]);
  });

  it("laeuft ueber den Monatswechsel und den Jahreswechsel, ohne die Woche zu teilen", () => {
    expect(grenzen("2026-06-29", 6)).toEqual([["2026-06-29", "2026-07-05"]]);
    expect(grenzen("2026-12-28", 13)).toEqual([
      ["2026-12-28", "2027-01-03"],
      ["2027-01-04", "2027-01-10"],
    ]);
  });

  it("laesst keinen Tag der Reihe aus und nimmt keinen doppelt", () => {
    const v = vorschau({ heute: "2026-12-03", tage: 90, regeln: [regel()] });
    expect(geldJeWoche(v).flatMap((w) => w.tage)).toEqual(v[0].tage);
  });

  it("kennt ohne Konto keine Woche", () => {
    expect(geldJeWoche([])).toEqual([]);
  });
});

describe("geldJeWoche — was in der Woche steht", () => {
  const eingang = regel({
    id: "r2", bezeichnung: "Tessmar", betrag: 200000, charakter: "Ertrag", startdatum: "2026-06-12",
  });

  it("zeigt ein Minus, das nur mitten in der Woche besteht", () => {
    const [w] = geldJeWoche(vorschau({
      heute: "2026-06-08", tage: 6, konten: [konto({ saldo: 50000 })], regeln: [regel(), eingang],
    }));
    expect(w.stand.fest).toBe(170000);
    expect(w.fest).toEqual({ tiefstand: -30000, tiefstandAm: "2026-06-10", minusAb: "2026-06-10" });
    expect(w.posten).toEqual([
      { datum: "2026-06-10", bezeichnung: "Farnholt", betrag: -80000 },
      { datum: "2026-06-12", bezeichnung: "Tessmar", betrag: 200000 },
    ]);
  });

  it("misst den tiefsten Stand je Woche, nicht ueber das ganze Fenster", () => {
    const [erste, zweite] = geldJeWoche(vorschau({
      heute: "2026-06-08", tage: 13, konten: [konto({ saldo: 50000 })], regeln: [regel(), eingang],
    }));
    expect(erste.fest.minusAb).toBe("2026-06-10");
    // Eine Woche ohne Posten: der Stand bleibt, und der erste ihrer gleichen Tage gilt.
    expect(zweite.posten).toEqual([]);
    expect(zweite.stand.fest).toBe(170000);
    expect(zweite.fest).toEqual({ tiefstand: 170000, tiefstandAm: "2026-06-15", minusAb: undefined });
  });

  it("fuehrt einen ueberfaelligen Posten in der ersten Woche, unter heute", () => {
    const [w] = geldJeWoche(vorschau({
      heute: "2026-06-12", tage: 20, regeln: [regel({ startdatum: "2026-01-10" })],
    }));
    expect(w.posten).toEqual([
      { datum: "2026-06-12", bezeichnung: "Farnholt", betrag: -80000, ueberfaelligSeit: "2026-06-10" },
    ]);
  });

  it("zaehlt den Budgetanteil der ersten Woche erst ab heute", () => {
    // Nichts ausgegeben: am Donnerstag, dem 11., liegt der ganze Monatsbetrag auf den
    // 20 Tagen bis Monatsende.
    const [erste, zweite] = geldJeWoche(vorschau({
      heute: "2026-06-11", tage: 10,
      budgetsicht: {
        buchungen: [],
        kategorien: [{ id: "leben", name: "Lebenshaltung", defaultCharakter: "Aufwand" }],
        budgets: [{
          id: "b1", kategorieId: "leben", kontoId: "giro", art: "monatlich", start: "2026-01-01",
          betraege: [{ abMonat: "2026-01", betrag: 30000 }],
        }],
        vertragsBuchungen: new Set(),
      },
    }));
    expect(erste.budgetanteil).toBe(4 * 1500);
    expect(erste.stand).toEqual({ fest: 100000, erwartet: 94000 });
    expect(zweite.budgetanteil).toBe(7 * 1500);
    expect(zweite.erwartet.tiefstandAm).toBe("2026-06-21");
    // Der Abstand der Linien ist die Summe der Anteile bis dahin.
    expect(zweite.stand.fest - zweite.stand.erwartet).toBe(erste.budgetanteil + zweite.budgetanteil);
  });
});

describe("geldJeWoche — Umbuchungen", () => {
  const vorschauen = vorschau({
    heute: "2026-06-08", tage: 6,
    konten: [konto(), konto({ id: "zweit", bezeichnung: "Zweitkonto", saldo: 20000 })],
    regeln: [regel({ id: "um", bezeichnung: "Quendt", betrag: -10000, charakter: "Umschichtung", gegenkontoId: "zweit" })],
  });

  it("zeigt sie auf jedem Konto einzeln und in der Summe nicht", () => {
    const [ab, zu] = vorschauen.map((v) => geldJeWoche([v])[0]);
    expect(ab.posten.map((p) => p.betrag)).toEqual([-10000]);
    expect(zu.posten.map((p) => p.betrag)).toEqual([10000]);
    const [summe] = geldJeWoche(vorschauen);
    expect(summe.posten).toEqual([]);
    expect(summe.stand.fest).toBe(120000);
    // Dieselben Punkte wie die Kurve: eine Rechnung, nicht zwei.
    expect(summe.tage.map((t) => t.fest)).toEqual(liquiditaetskurve(vorschauen).map((t) => t.fest));
  });
});
