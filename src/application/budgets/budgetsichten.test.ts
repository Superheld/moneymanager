// Was aus einem Budget herausgerechnet ist (`herausgerechnet` der Zuständigkeit), und die
// Liste „alle Kategorien, und wer sie trägt" — mit beiden Arten von Budgets und Rücklagen.

import { describe, expect, it } from "vitest";
import type { Budget, Zustaendigkeitssicht, Kategorie, Ruecklage } from "../../core";
import { budgetstaende, kategoriezeilen, uebertragstaende, uebertragVerlauf } from "./budgetsichten";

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
  bezeichnung: over.id, beginn: "2026-01-01", findetAb: "2026-01-01", raten: [{ abMonat: "2026-01", betrag: 5000 }], ...over,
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
    const spaeter = ruecklage({ id: "Ombrast", kategorieId: "urlaub", findetAb: "2026-06-01" });
    const ohne = ruecklage({ id: "Quelvin", kategorieId: "kino", findetAb: undefined });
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

describe("das Budget mit Übertrag — ein eigener Stand, kein monatlicher", () => {
  const mitUebertrag = (id: string, kategorieId: string, over: Partial<Budget> = {}): Budget => ({
    id, kategorieId, art: "uebertrag", start: "2026-01-01", betraege: [{ abMonat: "2026-01", betrag: 5000 }], ...over,
  });
  const ausgabe = (id: string, datum: string, betrag: number, kategorieId: string) =>
    ({ id, datum, betrag, kontoId: "giro", kategorieId, charakter: "Aufwand" as const, quelle: "manuell" as const });
  const mit = (budgets: Budget[], buchungen = [ausgabe("a", "2026-02-10", -3000, "urlaub")]): Zustaendigkeitssicht => ({ ...sicht(budgets, []), buchungen });

  it("rechnet Übertrag + Betrag − Ausgaben = Rest und heisst wie seine Kategorie", () => {
    const [u] = uebertragstaende(mit([mitUebertrag("b-urlaub", "urlaub")]), "2026-03-15");
    // Januar und Februar je 50, im Februar 30 ausgegeben: 70 gehen mit in den März.
    expect(u.monat).toMatchObject({ uebertrag: 7000, zufuehrung: 5000, verfuegbar: 12000, verbraucht: 0, rest: 12000 });
    expect(u).toMatchObject({ name: "Urlaub", kategorieName: "Urlaub", proMonat: 5000, rest: 12000 });
  });

  it("zeigt einen eigenen Namen aus der Zeit als Rücklage, und steht vor seinem Start mit Nullen da", () => {
    const [u] = uebertragstaende(mit([mitUebertrag("b-urlaub", "urlaub", { bezeichnung: "Sommerhaus", start: "2026-06-01", betraege: [{ abMonat: "2026-06", betrag: 5000 }] })], []), "2026-03-15");
    expect(u.name).toBe("Sommerhaus");
    expect(u).toMatchObject({ proMonat: 0, rest: 0 });
    expect(u.monat).toMatchObject({ uebertrag: 0, verfuegbar: 0 });
  });

  it("steht nicht unter den monatlichen Ständen, nimmt dem Dach aber seine Kategorie ab", () => {
    const s = mit([budget("b-freizeit", "freizeit"), mitUebertrag("b-urlaub", "urlaub")], [ausgabe("a", "2026-03-10", -3000, "urlaub"), ausgabe("b", "2026-03-11", -1000, "kino")]);
    const staende = budgetstaende(s, "2026-03-15");
    expect(staende.map((x) => x.budget.id)).toEqual(["b-freizeit"]);
    expect(staende[0].verbraucht).toBe(1000);
    const z = kategoriezeilen(s, staende, "2026-03-15", uebertragstaende(s, "2026-03-15"));
    expect(z.find((x) => x.name === "Urlaub")).toMatchObject({ traeger: { art: "uebertrag", budgetId: "b-urlaub", name: "Urlaub", eigen: true }, getragen: 3000 });
    expect(z.find((x) => x.name === "Urlaub")?.uebertrag?.budget.id).toBe("b-urlaub");
    expect(z.find((x) => x.name === "Freizeit")?.ohne).toEqual(["Urlaub"]);
  });

  it("schreibt den Verlauf Monat für Monat fort", () => {
    const b = mitUebertrag("b-urlaub", "urlaub");
    const reihe = uebertragVerlauf(mit([b]), b, "2026-03-15", 3);
    expect(reihe.map((m) => [m.monat, m.uebertrag, m.verbraucht, m.rest])).toEqual([
      ["2026-01", 0, 0, 5000],
      ["2026-02", 5000, 3000, 7000],
      ["2026-03", 7000, 0, 12000],
    ]);
  });
});
