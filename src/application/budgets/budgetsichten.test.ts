// Was aus einem Budget herausgerechnet ist — seit Migration 81 über die Zuständigkeit
// (`herausgerechnet`), nicht mehr über die zweite Art eines Budgets. Bis dahin trennte
// `nachArtGetrennt` die Stände in monatliche und aufbauende und las daraus, was ein Dach
// verliert; das aufbauende ist inzwischen eine Rücklage und steht in keinem Budgetbaum.

import { describe, expect, it } from "vitest";
import type { Budget, Zustaendigkeitssicht, Kategorie, Ruecklage } from "../../core";
import { budgetstaende, kategoriezeilen } from "./budgetsichten";

const kategorien: Kategorie[] = [
  { id: "freizeit", name: "Freizeit", defaultCharakter: "Aufwand" },
  { id: "urlaub", name: "Urlaub", elternId: "freizeit", defaultCharakter: "Aufwand" },
  { id: "kino", name: "Kino", elternId: "freizeit", defaultCharakter: "Aufwand" },
  { id: "essen", name: "Essen", defaultCharakter: "Aufwand" },
];

const budget = (id: string, kategorieId: string): Budget => ({
  id, kategorieId, kontoId: "giro", art: "monatlich", start: "2026-01-01", betraege: [{ abMonat: "2026-01", betrag: 10000 }],
});

const ruecklage = (over: Partial<Ruecklage> & { id: string; kategorieId: string }): Ruecklage => ({
  bezeichnung: over.id, beginn: "2026-01-01", art: "fortlaufend", raten: [{ abMonat: "2026-01", betrag: 5000 }], ...over,
});

const sicht = (budgets: Budget[], ruecklagen: Ruecklage[]): Zustaendigkeitssicht => ({
  buchungen: [], kategorien, budgets, vertragsBuchungen: new Set(), ruecklagen,
});

describe("budgetstaende — was eine Rücklage darunter dem Budget abnimmt", () => {
  it("nennt am Dach die Rücklage, die unter ihm hängt", () => {
    const s = budgetstaende(sicht([budget("b-freizeit", "freizeit"), budget("b-essen", "essen")], [ruecklage({ id: "Tellwick", kategorieId: "urlaub" })]), "2026-03-15");
    expect(s.find((z) => z.budget.id === "b-freizeit")?.abgezogen).toEqual(["Tellwick"]);
    expect(s.find((z) => z.budget.id === "b-essen")?.abgezogen).toBeUndefined();
  });

  it("nennt eine Rücklage erst, wenn ihr Fundfenster den Tag enthält", () => {
    const spaeter = ruecklage({ id: "Ombrast", kategorieId: "urlaub", art: "abschliessend", findetAb: "2026-06-01" });
    const ohne = ruecklage({ id: "Quelvin", kategorieId: "kino", art: "abschliessend" });
    const b = [budget("b-freizeit", "freizeit")];
    expect(budgetstaende(sicht(b, [spaeter, ohne]), "2026-03-15")[0].abgezogen).toBeUndefined();
    expect(budgetstaende(sicht(b, [spaeter, ohne]), "2026-07-15")[0].abgezogen).toEqual(["Ombrast"]);
  });

  it("nennt nichts, wenn das Budget am selben Knoten hängt — dort gewinnt es", () => {
    const s = budgetstaende(sicht([budget("b-urlaub", "urlaub")], [ruecklage({ id: "Tellwick", kategorieId: "urlaub" })]), "2026-03-15");
    expect(s[0].abgezogen).toBeUndefined();
  });

  it("bindet die Rücklage an das NÄCHSTE Budget darüber", () => {
    const s = budgetstaende(
      sicht([budget("b-freizeit", "freizeit"), budget("b-kino", "kino")], [ruecklage({ id: "Tellwick", kategorieId: "urlaub" })]),
      "2026-03-15",
    );
    expect(s.find((z) => z.budget.id === "b-freizeit")?.abgezogen).toEqual(["Tellwick"]);
    expect(s.find((z) => z.budget.id === "b-kino")?.abgezogen).toBeUndefined();
  });
});

describe("kategoriezeilen — alle Kategorien, und wer sie trägt", () => {
  const zeilen = (budgets: Budget[], ruecklagen: Ruecklage[]) => {
    const s = sicht(budgets, ruecklagen);
    return kategoriezeilen(s, budgetstaende(s, "2026-03-15"), "2026-03-15");
  };

  it("führt jede Ausgabenkategorie in Baumordnung, auch die ohne Träger", () => {
    const z = zeilen([budget("b-freizeit", "freizeit")], []);
    expect(z.map((x) => [x.name, x.tiefe])).toEqual([["Essen", 0], ["Freizeit", 0], ["Kino", 1], ["Urlaub", 1]]);
    expect(z[0].traeger).toEqual({ art: "niemand" });
  });

  it("unterscheidet das Budget an der Kategorie von dem, zu dem sie nur gehört", () => {
    const z = zeilen([budget("b-freizeit", "freizeit")], []);
    expect(z.find((x) => x.name === "Freizeit")).toMatchObject({ traeger: { art: "budget", budgetId: "b-freizeit", eigen: true }, budgetRahmen: 10000 });
    expect(z.find((x) => x.name === "Freizeit")?.stand?.budget.id).toBe("b-freizeit");
    const kino = z.find((x) => x.name === "Kino");
    expect(kino).toMatchObject({ traeger: { art: "budget", name: "Freizeit", eigen: false }, budgetRahmen: 10000 });
    expect(kino?.stand).toBeUndefined();
  });

  it("nennt am Dach, was darunter jemand anders trägt — Unterbudget wie Rücklage", () => {
    const z = zeilen([budget("b-freizeit", "freizeit"), budget("b-kino", "kino")], [ruecklage({ id: "Tellwick", kategorieId: "urlaub" })]);
    expect(z.find((x) => x.name === "Freizeit")?.ohne).toEqual(["Kino", "Urlaub"]);
    expect(z.find((x) => x.name === "Urlaub")?.traeger).toEqual({ art: "ruecklage", ruecklageIds: ["Tellwick"], namen: ["Tellwick"], eigen: true });
    expect(z.find((x) => x.name === "Kino")?.ohne).toBeUndefined();
  });

  it("lässt eine Einnahmenkategorie weg, solange nichts an ihr hängt", () => {
    const s: Zustaendigkeitssicht = { ...sicht([], []), kategorien: [...kategorien, { id: "lohn", name: "Lohn", defaultCharakter: "Ertrag" }] };
    expect(kategoriezeilen(s, [], "2026-03-15").some((x) => x.name === "Lohn")).toBe(false);
  });
});
