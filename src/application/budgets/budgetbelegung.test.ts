// Wo das Geld der Budgets liegt — die Sicht des Bereichs Budgets auf die Kontobelegung.
// Derselbe Bestand geht auch durch die Sicht des Bereichs Rücklagen: für ein Konto, das
// sich beide teilen, müssen beide dieselben Zahlen zeigen. Alle Werte erfunden.

import { describe, expect, it } from "vitest";
import { budgetbelegung } from "./budgetbelegung";
import { kontobelegungLaden, type KontobelegungDeps } from "../kontobelegung";
import { geldJeKontoLaden } from "../ruecklagen/geldJeKonto";
import type { Budget, Kategorie, Ruecklage, Zahlungskonto } from "../../core";

const HEUTE = "2026-09-10";

const konto = (id: string, klasse: Zahlungskonto["klasse"], saldo: number): Zahlungskonto => ({
  id, bezeichnung: `Konto ${id}`, typ: "Tagesgeld", klasse, inhaberIds: [], saldo,
});

const KONTEN = [konto("alltag", "liquide", 80000), konto("fest", "ruecklage", 40000), konto("leer", "sparen", 10000)];

const KATEGORIEN: Kategorie[] = ["d", "e", "f", "g", "h"].map((x) => ({ id: `rubrik-${x}`, name: `Rubrik ${x.toUpperCase()}`, defaultCharakter: "Aufwand" }));

const RUECKLAGEN: Ruecklage[] = [
  // Auf „fest": 100,00 seit Juni → Juni, Juli, August = 300,00.
  { id: "r-varnholt", bezeichnung: "Varnholt", rate: 10000, beginn: "2026-06-01", kontoId: "fest" },
  // Auf „leer", wo kein Budget liegt: dieses Konto gehört nicht in den Bereich Budgets.
  { id: "r-iserbek", bezeichnung: "Iserbek", rate: 2000, beginn: "2026-08-01", kontoId: "leer" },
];

const uebertrag = (id: string, kategorieId: string, kontoId: string | undefined, betrag: number): Budget => ({
  id, kategorieId, ...(kontoId ? { kontoId } : {}), art: "uebertrag", start: "2026-08-01", betraege: [{ abMonat: "2026-08", betrag }],
});

const BUDGETS: Budget[] = [
  // Auf „fest" neben der Rücklage: 250,00 im August und September → 500,00.
  uebertrag("b-d", "rubrik-d", "fest", 25000),
  // Allein auf dem Konto für den Alltag: 60,00 × 2 = 120,00.
  uebertrag("b-e", "rubrik-e", "alltag", 6000),
  // Ohne Konto, und eines auf einem Konto, das es nicht mehr gibt.
  uebertrag("b-g", "rubrik-g", undefined, 4000),
  uebertrag("b-f", "rubrik-f", "geloescht", 4000),
  // Ein monatliches bindet nichts — auch mit Konto nicht.
  { id: "b-h", kategorieId: "rubrik-h", kontoId: "leer", art: "monatlich", start: "2026-08-01", betraege: [{ abMonat: "2026-08", betrag: 9000 }] },
];

const alle = <T,>(xs: readonly T[]) => ({ alle: async () => [...xs] });

const DEPS = {
  kontoRepo: alle(KONTEN),
  ledger: alle([]),
  ruecklagenRepo: { ...alle(RUECKLAGEN), beendete: async () => [], ausbuchungen: async () => [] },
  ruecklagenzuordnungRepo: alle([]),
  kategorieRepo: alle(KATEGORIEN),
  budgetRepo: alle(BUDGETS),
  zuordnungRepo: alle([]),
} as unknown as KontobelegungDeps;

const sicht = async () => budgetbelegung(await kontobelegungLaden(DEPS, HEUTE), KONTEN, BUDGETS);

describe("budgetbelegung", () => {
  it("führt nur Konten, auf denen ein Budget mit Übertrag etwas beansprucht", async () => {
    const s = await sicht();
    // „leer" trägt eine Rücklage und ein monatliches Budget — kein Anspruch eines Budgets.
    expect(s.konten.map((k) => k.kontoId)).toEqual(["alltag", "fest"]);
    expect(s.konten[0].konto).toBe("Konto alltag");
  });

  it("zeigt das Konto mit seiner ganzen Belegung, die Rücklage eingeschlossen", async () => {
    const fest = (await sicht()).konten[1].belegung;
    // 400,00 da, 800,00 beansprucht: jeder Anspruch ist zur Hälfte gedeckt.
    expect(fest).toMatchObject({ stand: 40000, gebunden: 80000, frei: -40000, anteil: 0.5 });
    expect(fest.posten).toEqual([
      { id: "b-d", kontoId: "fest", betrag: 50000, gedeckt: 25000 },
      { id: "r-varnholt", kontoId: "fest", betrag: 30000, gedeckt: 15000 },
    ]);
  });

  it("sagt dazu, was jeder Anspruch ist und dass sich beide das Konto teilen", async () => {
    const s = await sicht();
    expect(s.namen.get("b-d")).toBe("Rubrik D");
    expect(s.arten.get("b-d")).toBe("budget");
    expect(s.arten.get("r-varnholt")).toBe("ruecklage");
    expect(s.hinweise.get("fest")).toEqual({ geteilt: { ruecklagen: 30000, budgets: 50000 }, tagesstand: false });
  });

  // Der Stand eines Budgets ist Rechnung, der eines Kontos für den Alltag schwankt mit
  // jeder Zahlung: das gehört an die Zahlen, aber nur dort.
  it("meldet ein Budget auf einem liquiden Konto — und nur dort", async () => {
    const s = await sicht();
    expect(s.hinweise.get("alltag")).toEqual({ tagesstand: true });
    expect(s.hinweise.get("fest")?.tagesstand).toBe(false);
    // Eine Rücklage allein auf einem Konto: kein Hinweis.
    expect(s.hinweise.has("leer")).toBe(false);
  });

  it("nennt die Budgets mit Übertrag ohne Konto beim Namen, das monatliche nicht", async () => {
    expect((await sicht()).ohneKonto).toEqual(["Rubrik F", "Rubrik G"]);
  });

  it("ist leer ohne ein Budget mit Übertrag", async () => {
    const monatlich = BUDGETS.filter((b) => b.art === "monatlich");
    const s = budgetbelegung(await kontobelegungLaden({ ...DEPS, budgetRepo: alle(monatlich) } as unknown as KontobelegungDeps, HEUTE), KONTEN, monatlich);
    expect(s.konten).toEqual([]);
    expect(s.ohneKonto).toEqual([]);
  });

  // Die Zusicherung, um die es geht: für das geteilte Konto zeigen beide Bereiche
  // dieselbe Belegung — gleiche Posten, gleiche Deckung, gleicher Hinweis.
  it("zeigt für ein geteiltes Konto dieselben Zahlen wie der Bereich Rücklagen", async () => {
    const budgets = await sicht();
    const ruecklagen = await geldJeKontoLaden(DEPS, HEUTE);
    const hier = budgets.konten.find((k) => k.kontoId === "fest");
    const dort = ruecklagen.konten.find((k) => k.kontoId === "fest");
    expect(hier?.belegung).toEqual(dort?.belegung);
    expect(budgets.hinweise.get("fest")).toEqual(ruecklagen.hinweise.get("fest"));
  });
});
