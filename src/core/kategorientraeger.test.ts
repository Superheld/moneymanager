// Wer trägt welche Kategorie — die Gegenrichtung zu `getrageneBuchungen`, und die Rechnung
// hinter der Kategorienliste im Bereich Budgets.

import { describe, expect, it } from "vitest";
import { kategorientraeger, type Zustaendigkeitssicht } from "./zustaendigkeit";
import type { IstBuchung } from "./buchung/istbuchung";

const kategorien = [
  { id: "mob", name: "Mobilität", defaultCharakter: "Aufwand" as const },
  { id: "tank", name: "Tanken", elternId: "mob", defaultCharakter: "Aufwand" as const },
  { id: "bahn", name: "Bahn", elternId: "mob", defaultCharakter: "Aufwand" as const },
  { id: "werk", name: "Werkstatt", elternId: "mob", defaultCharakter: "Aufwand" as const },
  { id: "haus", name: "Haushalt", defaultCharakter: "Aufwand" as const },
  { id: "garten", name: "Garten", defaultCharakter: "Aufwand" as const },
];
const budget = (id: string, kategorieId: string) => ({
  id, kategorieId, kontoId: "k1", betraege: [{ abMonat: "2026-01", betrag: 10000 }], art: "monatlich" as const, start: "2026-01-01",
});
const ausgabe = (id: string, kategorieId: string, betrag: number, datum = "2026-03-10"): IstBuchung => ({
  id, datum, betrag, kontoId: "k1", charakter: "Aufwand", quelle: "manuell", kategorieId,
});

function sicht(buchungen: IstBuchung[], vertragsBuchungen: string[] = []): Zustaendigkeitssicht {
  return {
    buchungen,
    kategorien,
    budgets: [budget("bMob", "mob"), budget("bTank", "tank"), { ...budget("bWerk", "werk"), art: "uebertrag" }],
    vertragsBuchungen: new Set(vertragsBuchungen),
    ruecklagen: [{ id: "rHaus", bezeichnung: "Dachrinne", kategorieId: "garten", beginn: "2026-01-01", findetAb: "2026-01-01" }],
    ruecklagenzuordnungen: [],
    ausbuchungen: [],
  };
}

describe("kategorientraeger", () => {
  it("nennt je Kategorie den Träger: das nächste Budget, die Rücklage, oder niemand", () => {
    const t = kategorientraeger(sicht([]), "2026-03-15", "2026-03-01", "2026-04-01");
    expect(t.get("mob")?.traeger).toEqual({ art: "laufend", budgetId: "bMob" });
    expect(t.get("bahn")?.traeger).toEqual({ art: "laufend", budgetId: "bMob" });
    expect(t.get("tank")?.traeger).toEqual({ art: "laufend", budgetId: "bTank" });
    expect(t.get("werk")?.traeger).toEqual({ art: "uebertrag", budgetId: "bWerk" });
    expect(t.get("garten")?.traeger).toEqual({ art: "ruecklage", ruecklageId: "rHaus" });
    expect(t.get("haus")?.traeger).toEqual({ art: "ungeplant" });
  });

  it("zählt das Ausgegebene nach oben durch, das Getragene nur für den eigenen Träger", () => {
    const t = kategorientraeger(
      sicht([ausgabe("a", "tank", -11800), ausgabe("b", "bahn", -2900), ausgabe("c", "werk", -24000), ausgabe("d", "haus", -3800)]),
      "2026-03-15", "2026-03-01", "2026-04-01",
    );
    // Mobilität: alles darunter ist ausgegeben, getragen hat das Dach nur die Bahn.
    expect(t.get("mob")).toMatchObject({ ausgegeben: 38700, getragen: 2900 });
    expect(t.get("tank")).toMatchObject({ ausgegeben: 11800, getragen: 11800 });
    expect(t.get("werk")).toMatchObject({ ausgegeben: 24000, getragen: 24000 });
    expect(t.get("haus")).toMatchObject({ ausgegeben: 3800, getragen: 0 });
  });

  it("führt eine Vertragsrate als ausgegeben, aber von niemandem getragen", () => {
    const t = kategorientraeger(
      sicht([ausgabe("a", "bahn", -4900), ausgabe("v", "bahn", -5000)], ["v"]),
      "2026-03-15", "2026-03-01", "2026-04-01",
    );
    expect(t.get("bahn")).toMatchObject({ ausgegeben: 9900, getragen: 4900, vertraglich: 5000 });
    expect(t.get("mob")).toMatchObject({ ausgegeben: 9900, getragen: 4900, vertraglich: 5000 });
  });

  it("zählt nur das Fenster", () => {
    const t = kategorientraeger(sicht([ausgabe("a", "bahn", -2900, "2026-02-27")]), "2026-03-15", "2026-03-01", "2026-04-01");
    expect(t.get("bahn")?.ausgegeben).toBe(0);
  });
});
