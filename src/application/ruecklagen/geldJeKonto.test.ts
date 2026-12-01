// Wo das Geld liegt — die Sicht über alle Konten. Alle Werte erfunden.

import { describe, expect, it } from "vitest";
import { geldJeKontoLaden } from "./geldJeKonto";
import type { KontobelegungDeps } from "../kontobelegung";
import type { Budget, Kategorie, Ruecklage, Zahlungskonto } from "../../core";

const HEUTE = "2026-07-15";

const konto = (id: string, klasse: Zahlungskonto["klasse"], saldo: number): Zahlungskonto => ({
  id, bezeichnung: `Konto ${id}`, typ: "Tagesgeld", klasse, inhaberIds: [], saldo,
});

const KONTEN = [konto("giro", "liquide", 50000), konto("tg", "ruecklage", 90000), konto("spar", "sparen", 20000)];

const KATEGORIEN: Kategorie[] = [
  { id: "rubrik-a", name: "Rubrik A", defaultCharakter: "Aufwand" },
  { id: "rubrik-b", name: "Rubrik B", defaultCharakter: "Aufwand" },
  { id: "rubrik-c", name: "Rubrik C", defaultCharakter: "Aufwand" },
  { id: "rubrik-m", name: "Rubrik M", defaultCharakter: "Aufwand" },
];

const RUECKLAGEN: Ruecklage[] = [
  // Mit Ziel auf dem Tagesgeld: 1.200,00 in 12 Monaten seit Januar → Soll heute 600,00.
  { id: "r-tessin", bezeichnung: "Tessin", ziel: 120000, fristMonate: 12, beginn: "2026-01-01", kontoId: "tg" },
  // Frei auf dem Sparkonto: 50,00 seit März → 200,00.
  { id: "r-ohlert", bezeichnung: "Ohlert", rate: 5000, beginn: "2026-03-01", kontoId: "spar" },
  // Ohne Konto — reine Rechnung: 30,00 seit Mai → 60,00.
  { id: "r-penzberg", bezeichnung: "Penzberg", rate: 3000, beginn: "2026-05-01" },
];

/** Ein Budget mit Übertrag — es beansprucht, was sich angesammelt hat, und heisst wie seine Kategorie. */
const uebertrag = (id: string, kategorieId: string, kontoId: string): Budget => ({
  id, kategorieId, kontoId, art: "uebertrag", start: "2026-06-01", betraege: [{ abMonat: "2026-06", betrag: 15000 }],
});

const BUDGETS: Budget[] = [
  // Auf demselben Sparkonto wie eine Rücklage: dort reicht der Stand dann nicht.
  uebertrag("b-a", "rubrik-a", "spar"),
  // Auf einem Konto, das es nicht mehr gibt, und eines allein auf dem Giro.
  uebertrag("b-b", "rubrik-b", "geloescht"),
  uebertrag("b-c", "rubrik-c", "giro"),
  // Ein monatliches beansprucht nichts und fällt nirgends auf.
  { id: "b-m", kategorieId: "rubrik-m", kontoId: "giro", art: "monatlich", start: "2026-06-01", betraege: [{ abMonat: "2026-06", betrag: 15000 }] },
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

describe("geldJeKontoLaden", () => {
  it("führt nur Konten, auf denen eine Rücklage etwas beansprucht, in der Reihenfolge der Kontenliste", async () => {
    // Das Giro trägt nur ein Budget mit Übertrag: es steht im Bereich Budgets, nicht hier.
    const s = await geldJeKontoLaden(DEPS, HEUTE);
    expect(s.konten.map((k) => k.kontoId)).toEqual(["tg", "spar"]);
    expect(s.konten[0].konto).toBe("Konto tg");
  });

  it("zeigt je Konto Stand, alle Ansprüche darauf, Gedecktes und was frei bleibt", async () => {
    const s = await geldJeKontoLaden(DEPS, HEUTE);
    const tg = s.konten[0].belegung;
    expect(tg).toMatchObject({ stand: 90000, gebunden: 60000, frei: 30000, anteil: 1 });
    expect(tg.posten).toEqual([expect.objectContaining({ id: "r-tessin", betrag: 60000, gedeckt: 60000 })]);

    const spar = s.konten[1].belegung;
    // Das Geld des Kontos teilen sich Rücklage und Budget mit Übertrag: beide stehen da,
    // grösster Anspruch zuerst — sonst ginge „frei" nicht auf.
    expect(spar.posten.map((p) => p.id)).toEqual(["b-a", "r-ohlert"]);
    expect(s.namen.get("b-a")).toBe("Rubrik A");
    expect(s.namen.get("r-ohlert")).toBe("Ohlert");
  });

  it("verteilt bei einer Unterdeckung anteilig und sagt, was fehlt", async () => {
    const s = await geldJeKontoLaden(DEPS, HEUTE);
    const spar = s.konten[1].belegung;
    expect(spar.stand).toBe(20000);
    expect(spar.gebunden).toBeGreaterThan(spar.stand);
    expect(spar.anteil).toBeLessThan(1);
    expect(spar.frei).toBe(spar.stand - spar.gebunden);
    // Was da ist, ist ganz verteilt — mehr als den Stand deckt niemand.
    expect(spar.posten.reduce((x, p) => x + p.gedeckt, 0)).toBe(spar.stand);
  });

  // Der Bereich Rücklagen wertet das nicht aus — er reicht es der Tabelle durch. Hier
  // steht, dass es ankommt: was jeder Anspruch ist, und wo geteilt wird.
  it("gibt mit, mit wem sich die Rücklagen ein Konto teilen", async () => {
    const s = await geldJeKontoLaden(DEPS, HEUTE);
    expect(s.arten.get("r-ohlert")).toBe("ruecklage");
    expect(s.arten.get("b-a")).toBe("budget");
    // Sparkonto: 200,00 für die Rücklage, 300,00 für das Budget (150,00 im Juni und Juli).
    expect(s.hinweise.get("spar")).toEqual({ geteilt: { ruecklagen: 20000, budgets: 30000 }, tagesstand: false });
    // Auf dem Tagesgeld liegt nur eine Rücklage: nichts dazuzusagen.
    expect(s.hinweise.has("tg")).toBe(false);
  });

  it("nennt die Rücklagen ohne Konto mit ihrem Anspruch", async () => {
    const s = await geldJeKontoLaden(DEPS, HEUTE);
    expect(s.ohneKonto).toEqual([{ id: "r-penzberg", name: "Penzberg", anspruch: 6000 }]);
    // Ein Konto, das es nicht gibt, steht nicht als Konto da.
    expect(s.konten.some((k) => k.kontoId === "geloescht")).toBe(false);
  });
});
