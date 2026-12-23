// Ein geändertes Ziel gilt ab einem Monat: was davor zurückgelegt ist, bleibt, und nur der Rest
// verteilt sich. Und ohne Änderung rechnet jede Rücklage auf den Cent wie vor Migration 102.

import { describe, expect, it } from "vitest";
import { anspruchAm, hatZiel, monatsRuecklageIm, sollRuecklage, zielGesamt, zielmonat, type Ruecklage, type Ruecklagenzyklus } from "./ruecklage";
import { abschliessen, planrateIm, ratenBis, rateIm, ruecklagenFortschreibung, ruecklagenKostenIm, ruecklagenstand, zielErreichtVor, zurueckgelegtVor, zyklen, type Ruecklagenentnahme } from "./topf";
import { mitZielAb, monatPlus, monatsabstand, zielIm } from "./zielplan";

/** Seit Januar 1.200 in 12 Monaten, also 100 im Monat. */
const jahr = (x: Partial<Ruecklage> = {}): Ruecklage => ({ id: "r", bezeichnung: "Tellwick", beginn: "2026-01-01", ziel: 120000, fristMonate: 12, kontoId: "k", findetAb: "2026-01-01", ...x });
const monate = (von: string, n: number) => Array.from({ length: n }, (_, i) => monatPlus(von, i));
const kosten = (r: Ruecklage, abschluesse: readonly Ruecklagenzyklus[] = [], entnahmen: readonly Ruecklagenentnahme[] = []) =>
  monate("2026-01", 14).map((m) => ruecklagenKostenIm(r, abschluesse, entnahmen, m).kosten);
const am = (r: Ruecklage, tag: string) => ruecklagenstand(r, [], [], tag).stand;

describe("Das Ziel wird ab Juli höher", () => {
  const r = mitZielAb(jahr(), "2026-07", { ziel: 180000, bis: "2027-01" });

  it("600 bleiben, ab Juli sind es 200 im Monat, und die Monate davor kosten weiter 100", () => {
    expect(am(r, "2026-07-15")).toBe(60000);
    expect(kosten(r)).toEqual([...Array(6).fill(10000), ...Array(6).fill(20000), 0, 0]);
    expect(monate("2026-01", 13).map((m) => monatsRuecklageIm(r, m))).toEqual([...Array(6).fill(10000), ...Array(6).fill(20000), 0]);
    expect(am(r, "2027-01-01")).toBe(180000);
    expect([zielGesamt(r), zielmonat(r)]).toEqual([180000, "2027-01"]);
  });

  it("jede Stelle sagt dasselbe: Soll, Anspruch, Planrate, Verlauf", () => {
    const verlauf = new Map(ruecklagenFortschreibung(r, [], [], "2026-01", "2027-03").map((m) => [m.monat, m]));
    for (const m of monate("2026-01", 15)) {
      const tag = `${m}-10`;
      expect(sollRuecklage(r, tag), m).toBe(am(r, tag));
      expect(anspruchAm(r, tag), m).toBe(am(r, tag));
      expect(verlauf.get(m)!.rest, m).toBe(am(r, tag));
      expect(planrateIm(r, m), m).toBe(monatsRuecklageIm(r, m));
    }
  });

  it("am Stammsatz bleibt, womit sie begonnen hat", () => {
    expect(r).toMatchObject({ ziel: 120000, fristMonate: 12, zielaenderungen: [{ abMonat: "2026-07", ziel: 180000, bis: "2027-01" }] });
    expect([zielIm(r, "2026-06").ziel, zielIm(r, "2026-07").ziel]).toEqual([120000, 180000]);
  });
});

describe("Randfälle", () => {
  it("ein Ziel unter dem schon Zurückgelegten: sie ist fertig, und nichts wird negativ", () => {
    const r = mitZielAb(jahr(), "2026-07", { ziel: 50000, bis: "2026-06" });
    expect(kosten(r)).toEqual([...Array(6).fill(10000), ...Array(8).fill(0)]);
    expect(am(r, "2027-06-01")).toBe(60000);
    expect(monatsRuecklageIm(r, "2026-07")).toBe(0);
    expect(zielErreichtVor(zyklen(r, [])[0]!, "2026-07")).toBe(true);
    // Und wieder höher: der Rest zählt ab dem, was da ist.
    const hoeher = mitZielAb(r, "2026-09", { ziel: 100000, bis: "2027-01" });
    expect(kosten(hoeher).slice(5, 13)).toEqual([10000, 0, 0, 10000, 10000, 10000, 10000, 0]);
  });

  it("die Frist endet mit dem laufenden Monat: er trägt den ganzen Rest", () => {
    const r = mitZielAb(jahr(), "2026-07", { ziel: 120000, bis: "2026-08" });
    expect(kosten(r)).toEqual([...Array(6).fill(10000), 60000, ...Array(7).fill(0)]);
    expect(am(r, "2026-08-01")).toBe(120000);
  });

  it("schon Angespartes zählt im Ziel mit und kostet keinen Monat", () => {
    const r = mitZielAb(jahr({ anfangsbestand: 30000 }), "2026-07", { ziel: 210000, bis: "2027-01" });
    expect(zurueckgelegtVor(r, "2026-07")).toBe(90000);
    expect(kosten(r)).toEqual([...Array(6).fill(10000), ...Array(6).fill(20000), 0, 0]);
    expect(am(r, "2027-01-01")).toBe(210000);
    // Weniger als das Angesparte: alles bleibt, nichts kommt dazu.
    expect(am(mitZielAb(r, "2026-03", { ziel: 10000, bis: "2027-01" }), "2027-01-01")).toBe(50000);
  });

  it("Ausgegebenes ändert die Beträge nicht: was fehlt, misst sich am Zurückgelegten", () => {
    const r = mitZielAb(jahr(), "2026-07", { ziel: 180000, bis: "2027-01" });
    const aus = [{ datum: "2026-05-04", betrag: -25000 }];
    expect(ruecklagenstand(r, [], aus, "2026-07-15")).toEqual({ raten: 60000, entnahmen: 25000, stand: 35000 });
    expect(kosten(r, [], aus)).toEqual(kosten(r));
  });

  it("mehrere Änderungen, auf den Cent: am Ende steht das Ziel", () => {
    let r = jahr({ ziel: 100001, fristMonate: 7 });
    r = mitZielAb(r, "2026-03", { ziel: 77777, bis: "2026-12" });
    r = mitZielAb(r, "2026-06", { ziel: 123457, bis: "2027-02" });
    expect(r.zielaenderungen).toHaveLength(2);
    expect(am(r, "2027-02-01")).toBe(123457);
    expect(kosten(r).reduce((s, x) => s + x, 0)).toBe(123457);
    expect(Math.min(...kosten(r))).toBeGreaterThanOrEqual(0);
  });

  it("eine frühere Änderung nimmt die späteren weg; das alte Ziel stellt den Anfang wieder her", () => {
    const r = mitZielAb(mitZielAb(jahr(), "2026-05", { ziel: 150000, bis: "2027-01" }), "2026-08", { ziel: 180000, bis: "2027-01" });
    expect(mitZielAb(r, "2026-04", { ziel: 130000, bis: "2027-01" }).zielaenderungen).toEqual([{ abMonat: "2026-04", ziel: 130000, bis: "2027-01" }]);
    expect(mitZielAb(r, "2026-05", { ziel: 120000, bis: "2027-01" }).zielaenderungen).toEqual([]);
    expect(mitZielAb(r, "2026-09", { ziel: 180000, bis: "2027-01" })).toBe(r);
  });

  it("ab dem Beginn gibt es kein Davor: es ist das Ziel, mit dem sie begonnen hat", () => {
    const r = mitZielAb(mitZielAb(jahr({ anfangsbestand: 30000 }), "2026-08", { ziel: 180000, bis: "2027-01" }), "2026-01", { ziel: 270000, bis: "2027-01" });
    expect(r).toMatchObject({ ziel: 240000, fristMonate: 12, zielaenderungen: [] });
    expect(mitZielAb(jahr(), "2026-01", { ziel: 120000, bis: "2027-01" }).zielaenderungen).toBeUndefined();
  });
});

describe("Nach dem Abschliessen", () => {
  const r = mitZielAb(mitZielAb(jahr(), "2026-04", { ziel: 210000, bis: "2027-01" }), "2026-11", { ziel: 300000, bis: "2027-03" });
  const zu = (folge: "neu" | "ende", ziel?: number) => {
    const a = abschliessen(r, [], [], "2026-08-20", folge, ziel);
    return { nachher: a.ruecklage, abschluss: [{ ...a.abschluss, id: "a" }], a };
  };

  it("kosten die Monate davor, was sie kosteten, und die Änderung wirkt nicht im neuen Zyklus", () => {
    const { nachher, abschluss, a } = zu("neu", 150000);
    expect(a.raten).toBe(am(r, "2026-08-20"));
    expect(kosten(nachher, abschluss).slice(0, 7)).toEqual(kosten(r).slice(0, 7));
    // Die Änderung ab November galt der alten Sache.
    expect(nachher).toMatchObject({ beginn: "2026-08-20", ziel: 150000, fristMonate: 14 });
    expect(kosten(nachher, abschluss).slice(7, 10)).toEqual([10714, 10715, 10714]);
    expect(kosten(zu("ende").nachher, abschluss).slice(0, 9)).toEqual([...kosten(r).slice(0, 7), 0, 0]);
  });

  it("eine neue Änderung lässt den abgeschlossenen Zyklus stehen", () => {
    const { nachher, abschluss } = zu("neu", 150000);
    const geaendert = mitZielAb(nachher, "2026-10", { ziel: 30000, bis: "2026-12" });
    expect(kosten(geaendert, abschluss).slice(0, 9)).toEqual(kosten(nachher, abschluss).slice(0, 9));
    expect(kosten(mitZielAb(geaendert, "2026-08", { ziel: 60000, bis: "2027-08" }), abschluss).slice(0, 8)).toEqual([...kosten(r).slice(0, 7), 5000]);
  });
});

describe("Ohne Änderung rechnet jede Rücklage wie vorher", () => {
  // Abschrift der Rechnung von vor Migration 102: `ratenBis`, `sollRuecklage`,
  // `monatsRuecklageIm`, `zielmonat` und `zielErreichtVor`, wie sie dort standen.
  const altRaten = (r: Ruecklage, m: string) => {
    const n = Math.max(0, monatsabstand(r.beginn.slice(0, 7), m) + 1);
    return Math.min(Math.round((r.ziel! * n) / r.fristMonate!), r.ziel!);
  };
  it("jede Kombination aus Ziel, Frist, Beginn und Angespartem, in jedem Monat", () => {
    let geprueft = 0;
    for (const ziel of [1, 2, 99, 1000, 33333, 100001, 145000])
      for (const fristMonate of [1, 2, 3, 7, 12, 28, 60])
        for (const beginn of ["2025-11-30", "2026-01-01", "2026-02-17"])
          for (const anfangsbestand of [undefined, 64000]) {
            const r = jahr({ ziel, fristMonate, beginn, anfangsbestand });
            expect(hatZiel(r)).toBe(true);
            const [z] = zyklen(r, []);
            const erster = beginn.slice(0, 7);
            expect(zielmonat(r)).toBe(monatPlus(erster, fristMonate));
            expect(zielGesamt(r)).toBe((anfangsbestand ?? 0) + ziel);
            for (const m of monate(monatPlus(erster, -2), fristMonate + 5)) {
              const davor = monatPlus(m, -1);
              const alt = altRaten(r, m);
              const wo = `${ziel}/${fristMonate}/${beginn}/${m}`;
              if (ratenBis(z!, m) !== (anfangsbestand ?? 0) + alt) expect.fail(wo);
              if (rateIm(z!, m) !== alt - altRaten(r, davor)) expect.fail(wo);
              if (sollRuecklage(r, `${m}-28`) !== altRaten(r, davor)) expect.fail(wo);
              if (monatsRuecklageIm(r, m) !== (m < erster || altRaten(r, davor) >= ziel ? 0 : Math.round(ziel / fristMonate))) expect.fail(wo);
              if (zielErreichtVor(z!, m) !== altRaten(r, davor) >= ziel) expect.fail(wo);
              geprueft++;
            }
          }
    expect(geprueft).toBeGreaterThan(5000);
  });
});
