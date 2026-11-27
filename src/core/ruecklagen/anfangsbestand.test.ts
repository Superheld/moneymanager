// Der Anfangsbestand einer Rücklage (Migration 88) und der Plan eines Wertverlusts.
//
// Die Zusage, die hier geprüft wird: was eine Sache VOR dem Beginn ihrer Rücklage an Wert
// verloren hat, steht als Stand da — und kein Monat kostet es, auch kein vergangener.

import { describe, expect, it } from "vitest";
import type { Kaufangabe, Ruecklage } from "./ruecklage";
import { anspruchAm } from "./ruecklage";
import { abschliessen, ratenBis, rateIm, ruecklagenFortschreibung, ruecklagenKostenIm, ruecklagenstand, zyklen } from "./topf";
import { wertverlustAm, wertverlustplan } from "./wertverlust";

/** Wert 1.200,00 am 15.03.2024, hält 60 Monate — verliert 20,00 im Monat. */
const kauf: Kaufangabe = { datum: "2024-03-15", preis: 120000, nutzungsdauerMonate: 60 };

describe("wertverlustplan — vom Wert zurück", () => {
  it("teilt den Wert am Beginn der Rücklage in schon Verlorenes und was noch kommt", () => {
    // 20.11.2026: 32 volle Monate nach dem Stichtag.
    expect(wertverlustplan(kauf, "2026-11-20")).toEqual({ anfangsbestand: 64000, ziel: 56000, fristMonate: 28 });
  });

  it("lässt die Rate, wie sie von Anfang an war", () => {
    const p = wertverlustplan(kauf, "2026-11-20");
    expect(p.ziel / p.fristMonate).toBe(kauf.preis / kauf.nutzungsdauerMonate);
  });

  it("beginnt bei null, wenn der Stichtag am oder nach dem Beginn liegt", () => {
    expect(wertverlustplan(kauf, "2024-03-15")).toEqual({ anfangsbestand: 0, ziel: 120000, fristMonate: 60 });
    expect(wertverlustplan(kauf, "2023-01-01")).toEqual({ anfangsbestand: 0, ziel: 120000, fristMonate: 60 });
  });

  it("legt nichts mehr zurück, wenn die Sache schon nichts mehr wert ist", () => {
    expect(wertverlustplan(kauf, "2031-01-01")).toEqual({ anfangsbestand: 120000, ziel: 0, fristMonate: 0 });
  });
});

/** Der Wertverlust von oben als Rücklage, angelegt am 20.11.2026. */
const beginn = "2026-11-20";
const plan = wertverlustplan(kauf, beginn);
const r: Ruecklage = {
  id: "r-w", bezeichnung: "Halvorsen", beginn, art: "abschliessend", gruppe: "wertverlust", kauf,
  ziel: plan.ziel, fristMonate: plan.fristMonate, anfangsbestand: plan.anfangsbestand, kontoId: "tg",
};
const ohne: Ruecklage = { ...r, anfangsbestand: undefined };

describe("Anfangsbestand — im Stand, aber in keinem Monat Kosten", () => {
  it("steht vom ersten Tag an im Stand und im Anspruch auf das Konto", () => {
    expect(ruecklagenstand(r, [], [], beginn).stand).toBe(64000);
    expect(anspruchAm(r, beginn)).toBe(64000);
    // Im Folgemonat ist die erste Rate dazugekommen.
    expect(ruecklagenstand(r, [], [], "2026-12-20").stand).toBe(66000);
  });

  it("entspricht dem Wertverlust der Sache — der Stand folgt ihm Monat für Monat", () => {
    // Am Ende der Haltbarkeit ist der ganze Wert beisammen.
    expect(ruecklagenstand(r, [], [], "2029-04-20").stand).toBe(kauf.preis);
    expect(wertverlustAm(kauf, "2029-04-20")).toBe(kauf.preis);
  });

  it("ändert die Rate keines Monats: jeder kostet, was er ohne Anfangsbestand kostete", () => {
    const [z] = zyklen(r, []);
    const [zOhne] = zyklen(ohne, []);
    for (const m of ["2026-09", "2026-10", "2026-11", "2026-12", "2027-06", "2029-03", "2029-04"]) {
      expect(rateIm(z, m)).toBe(rateIm(zOhne, m));
      expect(ruecklagenKostenIm(r, [], [], m)).toEqual(ruecklagenKostenIm(ohne, [], [], m));
    }
    // Vor dem Beginn kostet nichts — auch nicht die Monate seit dem Stichtag.
    expect(ruecklagenKostenIm(r, [], [], "2025-05")).toEqual({ rate: 0, kosten: 0 });
    // Und doch steht er vor dem Beginn schon in dem, was „bis dahin da ist".
    expect(ratenBis(z, "2026-10")).toBe(64000);
  });

  it("wird von einer Entnahme zuerst aufgezehrt: erst darüber kostet sie", () => {
    // 500,00 im Januar 2027: der Stand trägt sie (640,00 + 2 Raten), der Monat kostet nur seine Rate.
    const gedeckt = [{ datum: "2027-01-10", betrag: -50000 }];
    expect(ruecklagenKostenIm(r, [], gedeckt, "2027-01").kosten).toBe(2000);
    // Ohne Anfangsbestand wäre dieselbe Entnahme fast ganz ungedeckt.
    expect(ruecklagenKostenIm(ohne, [], gedeckt, "2027-01").kosten).toBe(46000);
    // 900,00: was über Anfangsbestand und Raten hinausgeht, kostet im Monat der Entnahme.
    // Bis Ende Januar da: 640,00 + 3 × 20,00 = 700,00 → max(700, 900) − 680 = 220,00.
    const zuViel = [{ datum: "2027-01-10", betrag: -90000 }];
    expect(ruecklagenKostenIm(r, [], zuViel, "2027-01").kosten).toBe(22000);
  });

  it("steht im Verlauf als Übertrag des ersten Monats, nicht als Zuführung", () => {
    const [erster, zweiter] = ruecklagenFortschreibung(r, [], [], "2026-11", "2026-12");
    expect(erster).toMatchObject({ monat: "2026-11", uebertrag: 64000, zufuehrung: 0, rest: 64000 });
    expect(zweiter).toMatchObject({ monat: "2026-12", uebertrag: 64000, zufuehrung: 2000, rest: 66000 });
  });
});

describe("Anfangsbestand — beim Abschliessen", () => {
  it("wird am Abschluss festgehalten, und der neue Zyklus beginnt ohne ihn", () => {
    const a = abschliessen(r, [], [], "2027-03-10", "neu");
    expect(a.abschluss.zyklusAnfang).toBe(64000);
    expect(a.ruecklage.anfangsbestand).toBeUndefined();
    // Angespart waren der Anfangsbestand und die Raten bis Februar.
    expect(a.raten).toBe(64000 + 4 * 2000);
  });

  it("rechnet den abgeschlossenen Zyklus danach weiter mit ihm: kein Monat davor kostet anders", () => {
    const entnahmen = [{ datum: "2027-01-10", betrag: -50000 }];
    const vorher = ["2026-11", "2026-12", "2027-01", "2027-02"].map((m) => ruecklagenKostenIm(r, [], entnahmen, m));
    const a = abschliessen(r, [], entnahmen, "2027-03-10", "neu");
    const abschluesse = [{ ...a.abschluss, id: "a-1" }];
    const nachher = ["2026-11", "2026-12", "2027-01", "2027-02"].map((m) => ruecklagenKostenIm(a.ruecklage, abschluesse, entnahmen, m));
    expect(nachher).toEqual(vorher);
  });
});
