// Das Budget mit Übertrag: Stand, Kosten und Fortschreibung an festen Beispielen — und die
// Probe, dass es Monat für Monat dasselbe rechnet wie die Rücklage, die weiterläuft, aus
// der es überführt wird. Reine Funktionen, keine Uhr; alle Werte erfunden.

import { describe, expect, it } from "vitest";
import type { Budget } from "./budget";
import {
  ersterUebertragsmonat,
  uebertragFortschreibung,
  uebertragKosten,
  uebertragStand,
  uebertragZufuehrungIm,
  uebertragZugefuehrtBis,
  type Budgetentnahme,
} from "./uebertrag";
import type { Ruecklage } from "../ruecklagen/ruecklage";
import { ruecklagenFortschreibung, ruecklagenstand, zyklen, zyklusKosten } from "../ruecklagen/topf";

const budget = (teil: Partial<Budget> = {}): Budget => ({
  id: "b", kategorieId: "kat", kontoId: "k", art: "uebertrag", start: "2026-01-01",
  betraege: [{ abMonat: "2026-01", betrag: 10000 }],
  ...teil,
});
const aus = (datum: string, euro: number): Budgetentnahme => ({ datum, betrag: -euro * 100 });

describe("Budget mit Übertrag — was dazukommt", () => {
  it("summiert die Reihe, statt den letzten Betrag zu vervielfachen", () => {
    const b = budget({ betraege: [{ abMonat: "2026-01", betrag: 10000 }, { abMonat: "2026-06", betrag: 15000 }] });
    expect(uebertragZugefuehrtBis(b, "2026-05")).toBe(50000);
    expect(uebertragZugefuehrtBis(b, "2026-07")).toBe(80000);
    expect(uebertragZufuehrungIm(b, "2026-06")).toBe(15000);
  });

  it("zählt eine Betragsversion vor dem Start erst ab dem Start", () => {
    const b = budget({ start: "2026-03-10", betraege: [{ abMonat: "2026-01", betrag: 10000 }] });
    expect(ersterUebertragsmonat(b)).toBe("2026-03");
    expect(uebertragZufuehrungIm(b, "2026-02")).toBe(0);
    expect(uebertragZugefuehrtBis(b, "2026-04")).toBe(20000);
  });

  it("und einen Start vor der ersten Version erst ab der Version", () => {
    const b = budget({ start: "2026-01-01", betraege: [{ abMonat: "2026-03", betrag: 10000 }] });
    expect(uebertragZugefuehrtBis(b, "2026-02")).toBe(0);
    expect(uebertragZugefuehrtBis(b, "2026-04")).toBe(20000);
  });
});

describe("Budget mit Übertrag — Stand und Kosten", () => {
  const entnahmen = [aus("2026-05-12", 250), aus("2026-07-03", 400)];

  it("der Stand zählt den Betrag des laufenden Monats mit und die Ausgaben bis zu dessen Ende", () => {
    expect(uebertragStand(budget(), entnahmen, "2026-07-20")).toBe(5000); // 700 − 650
    expect(uebertragStand(budget(), entnahmen, "2026-07-01")).toBe(5000); // der 3.7. zählt schon
  });

  it("ein Monat kostet seinen Betrag, solange es reicht", () => {
    expect(uebertragKosten(budget(), entnahmen, "2026-05")).toBe(10000);
    expect(uebertragKosten(budget(), entnahmen, "2026-07")).toBe(10000); // max(700, 650) − max(600, 250)
  });

  it("überzogen kostet der Monat den Betrag und das Ungedeckte — danach nichts, bis das Loch gefüllt ist", () => {
    const viel = [aus("2026-02-10", 500)];
    expect(uebertragKosten(budget(), viel, "2026-01")).toBe(10000);
    expect(uebertragKosten(budget(), viel, "2026-02")).toBe(40000); // max(200, 500) − 100
    expect(uebertragKosten(budget(), viel, "2026-03")).toBe(0);
    expect(uebertragKosten(budget(), viel, "2026-05")).toBe(0); // 500 erreicht, nicht überschritten
    expect(uebertragKosten(budget(), viel, "2026-06")).toBe(10000);
    expect(uebertragStand(budget(), viel, "2026-03-15")).toBe(-20000);
  });

  it("eine Erstattung gleicht aus, statt als Ausgabe zu zählen", () => {
    const mitRueck = [aus("2026-02-10", 150), { datum: "2026-02-20", betrag: 5000 }];
    expect(uebertragStand(budget(), mitRueck, "2026-02-28")).toBe(10000); // 200 − 100
  });

  it("was vor dem Tag des Starts lag, hat es nicht getragen", () => {
    const b = budget({ start: "2026-03-10", betraege: [{ abMonat: "2026-03", betrag: 10000 }] });
    expect(uebertragStand(b, [aus("2026-03-05", 80), aus("2026-03-12", 30)], "2026-03-31")).toBe(7000);
  });

  it("vor dem ersten Monat kostet es nichts und hat nichts", () => {
    expect(uebertragKosten(budget({ start: "2026-04-01", betraege: [{ abMonat: "2026-04", betrag: 10000 }] }), [], "2026-03")).toBe(0);
    expect(uebertragStand(budget({ start: "2026-04-01", betraege: [{ abMonat: "2026-04", betrag: 10000 }] }), [], "2026-03-31")).toBe(0);
  });
});

describe("Budget mit Übertrag — Fortschreibung", () => {
  it("jeder Monat geht auf, und der Rest ist der Übertrag des nächsten", () => {
    const monate = uebertragFortschreibung(budget(), [aus("2026-02-10", 30)], "2026-01", "2026-03");
    expect(monate.map((m) => [m.uebertrag, m.zufuehrung, m.verbraucht, m.rest])).toEqual([
      [0, 10000, 0, 10000],
      [10000, 10000, 3000, 17000],
      [17000, 10000, 0, 27000],
    ]);
    for (const m of monate) expect(m.verfuegbar - m.verbraucht).toBe(m.rest);
  });

  it("beginnt mit dem Monat des Starts und nennt dort seinen Tag als Anfang des Fensters", () => {
    const b = budget({ start: "2026-03-10", betraege: [{ abMonat: "2026-03", betrag: 10000 }] });
    const monate = uebertragFortschreibung(b, [], "2026-01", "2026-04");
    expect(monate.map((m) => m.monat)).toEqual(["2026-03", "2026-04"]);
    expect(monate[0].von).toBe("2026-03-10");
    expect(monate[1].von).toBe("2026-04-01");
  });

  it("nennt einen geänderten Betrag mit dem davor — aber nicht im ersten Monat", () => {
    const b = budget({ betraege: [{ abMonat: "2026-01", betrag: 10000 }, { abMonat: "2026-03", betrag: 15000 }] });
    const monate = uebertragFortschreibung(b, [], "2026-01", "2026-03");
    expect(monate.map((m) => m.zufuehrungVorher)).toEqual([undefined, undefined, 10000]);
  });
});

/**
 * Die Probe für die Überführung: ein Budget mit Übertrag, gebaut aus einer Rücklage, die
 * weiterläuft (Start = Beginn, Beträge = Raten), ergibt in jedem Monat dieselbe Zahl —
 * Stand, Kosten und Fortschreibung. Sie fällt weg, sobald es die Sorte nicht mehr gibt.
 */
describe("Budget mit Übertrag — rechnet wie die Rücklage, aus der es überführt wird", () => {
  const faelle: { name: string; beginn: string; raten: { abMonat: string; betrag: number }[]; entnahmen: Budgetentnahme[] }[] = [
    { name: "gleichmässig, zwei Ausgaben", beginn: "2026-01-01", raten: [{ abMonat: "2026-01", betrag: 10000 }], entnahmen: [aus("2026-05-12", 250), aus("2026-07-03", 400)] },
    { name: "überzogen und wieder gefüllt", beginn: "2026-01-15", raten: [{ abMonat: "2026-01", betrag: 5000 }], entnahmen: [aus("2026-02-02", 420), aus("2026-09-30", 10)] },
    { name: "geänderter Betrag, Erstattung", beginn: "2026-02-20", raten: [{ abMonat: "2026-02", betrag: 4000 }, { abMonat: "2026-06", betrag: 9000 }], entnahmen: [aus("2026-03-01", 75), { datum: "2026-03-09", betrag: 2500 }, aus("2026-08-31", 300)] },
    { name: "Ausgaben vor dem Beginn", beginn: "2026-04-10", raten: [{ abMonat: "2026-04", betrag: 6000 }], entnahmen: [aus("2026-03-20", 90), aus("2026-04-05", 40), aus("2026-04-10", 15)] },
    { name: "Rate gilt erst nach dem Beginn", beginn: "2026-01-01", raten: [{ abMonat: "2026-03", betrag: 7000 }], entnahmen: [aus("2026-02-11", 60)] },
  ];
  const monate = ["2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"];

  for (const f of faelle) {
    it(f.name, () => {
      const r: Ruecklage = { id: "x", bezeichnung: "x", art: "fortlaufend", kategorieId: "kat", beginn: f.beginn, raten: f.raten };
      const b = budget({ start: f.beginn, betraege: f.raten });
      const zyklus = zyklen(r, [])[0];
      for (const m of monate) {
        expect(uebertragKosten(b, f.entnahmen, m), `Kosten ${m}`).toBe(zyklusKosten(zyklus, f.entnahmen, m));
        expect(uebertragStand(b, f.entnahmen, `${m}-15`), `Stand ${m}`).toBe(ruecklagenstand(r, [], f.entnahmen, `${m}-15`).stand);
      }
      expect(uebertragFortschreibung(b, f.entnahmen, "2025-12", "2026-10")).toEqual(ruecklagenFortschreibung(r, [], f.entnahmen, "2025-12", "2026-10"));
    });
  }
});
