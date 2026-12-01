// Das Budget mit Übertrag: Stand, Kosten und Fortschreibung an festen Beispielen — und die
// Äquivalenz gegen die Regel des aufbauenden Budgets von vor Migration 81, aus dem es über
// die Migrationen 81 und 90 geworden ist. Reine Funktionen, keine Uhr; alle Werte erfunden.

import { describe, expect, it } from "vitest";
import type { Budget } from "./budget";
import {
  ersterUebertragsmonat,
  traegtAm,
  uebertragAnsprueche,
  uebertragFortschreibung,
  uebertragKosten,
  uebertragStand,
  uebertragZufuehrungIm,
  uebertragZugefuehrtBis,
  type Budgetentnahme,
} from "./uebertrag";
import { addMonate, parseIso, toIso } from "../basis/datum";
import type { IstBuchung } from "../buchung/istbuchung";
import { ergebnisbasis, monatsErgebnis, type ErgebnisEingabe } from "../ergebnis";
import type { Kategorie } from "../kategorien/kategorie";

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

/** Ein aufbauendes Budget, wie es vor Migration 81 aussah — nur, was seine Regel braucht. */
interface AltesBudget {
  readonly id: string;
  readonly kategorieId: string;
  readonly start: string;
  readonly betraege: readonly { abMonat: string; betrag: number }[];
}

/**
 * Die Regel des aufbauenden Budgets, wie sie bis Paket 3 in `ergebnis.ts` stand — als
 * Abschrift festgehalten, damit die Äquivalenz unten gegen die Rechnung VON DAVOR prüft.
 * Der Rahmen wie damals `budgetRahmen`: aufsummiert ab dem späteren von Start und erster
 * Betragsversion. Nicht ändern: sie ist der Massstab, nicht die Rechnung.
 */
function topfKostenVorher(budget: AltesBudget, entnahmen: readonly Budgetentnahme[], monat: string): number {
  const naechster = (m: string) => toIso(addMonate(parseIso(`${m}-01`), 1)).slice(0, 7);
  const betragIm = (m: string) => {
    let treffer = 0;
    for (const v of budget.betraege) {
      if (v.abMonat > m) break;
      treffer = v.betrag;
    }
    return treffer;
  };
  const erster = budget.start.slice(0, 7) > budget.betraege[0].abMonat ? budget.start.slice(0, 7) : budget.betraege[0].abMonat;
  const rahmen = (bis: string) => {
    let s = 0;
    for (let m = erster; m <= bis; m = naechster(m)) s += betragIm(m);
    return s;
  };
  const monatsende = `${naechster(monat)}-01`;
  const monatsanfang = `${monat}-01`;
  const vormonat = toIso(addMonate(parseIso(monatsanfang), -1)).slice(0, 7);
  const ausgabenBis = (bis: string) =>
    -entnahmen.filter((x) => x.datum >= budget.start && x.datum < bis).reduce((s, x) => s + x.betrag, 0);
  const kostenBis = (m: string, bis: string) => Math.max(rahmen(m), ausgabenBis(bis));
  return kostenBis(monat, monatsende) - kostenBis(vormonat, monatsanfang);
}


/**
 * Die Äquivalenz gegen die Rechnung VON DAVOR: das Budget mit Übertrag ist das frühere
 * aufbauende Budget (bis Migration 81), dazwischen war es eine Rücklage, die weiterlief
 * (81 bis 90). Seine Kosten müssen Monat für Monat nach der Regel von damals aufgehen —
 * gegen die Abschrift `topfKostenVorher`, über die Einordnung und über die
 * Ergebnisrechnung selbst. Bis Migration 90 stand dieser Block in
 * `../ruecklagen/topf.test.ts`; die Probe über ganze Bestände ist
 * `src/umstellungsprobe.test.ts`.
 */
describe("Äquivalenz: Budgets mit Übertrag gegen das topfKosten von davor", () => {
  const kategorien: Kategorie[] = [
    { id: "reise", name: "Reise", defaultCharakter: "Aufwand" },
    { id: "flug", name: "Flug", elternId: "reise", defaultCharakter: "Aufwand" },
    { id: "werkstatt", name: "Werkstatt", defaultCharakter: "Aufwand" },
    { id: "markt", name: "Markt", defaultCharakter: "Aufwand" },
  ];
  /** So standen sie vor Migration 81 da. */
  const vorher: AltesBudget[] = [
    // Ein Dach mit eingebettetem monatlichem Budget und einer Betragsänderung.
    { id: "b-reise", kategorieId: "reise", start: "2025-03-01",
      betraege: [{ abMonat: "2025-03", betrag: 10000 }, { abMonat: "2025-09", betrag: 15000 }] },
    // Startet mitten im Monat und mit einer Betragsversion, die vor dem Start liegt.
    { id: "b-werkstatt", kategorieId: "werkstatt", start: "2025-05-17", betraege: [{ abMonat: "2025-02", betrag: 4000 }] },
  ];
  /** Wie die Migrationen 81 und 90 sie hinterlassen: dieselbe Id, ohne Tragebeginn. */
  const alsBudget = (b: AltesBudget): Budget => ({ id: b.id, kategorieId: b.kategorieId, kontoId: "tg", art: "uebertrag", start: b.start, betraege: b.betraege });
  const budgets: Budget[] = [
    { id: "b-flug", kategorieId: "flug", kontoId: "giro", art: "monatlich", start: "2025-01-01", betraege: [{ abMonat: "2025-01", betrag: 5000 }] },
    ...vorher.map(alsBudget),
  ];
  let nr = 0;
  const buchung = (datum: string, betrag: number, over: Partial<IstBuchung> = {}): IstBuchung =>
    ({ id: `t${++nr}`, datum, betrag, kontoId: "giro", charakter: "Aufwand", quelle: "manuell", ...over });
  const ist: IstBuchung[] = [
    buchung("2025-02-20", -9000, { kategorieId: "reise" }), // vor dem Start: Entnahme, kostet nichts
    buchung("2025-05-03", -25000, { kategorieId: "reise" }),
    buchung("2025-06-11", -70000, { kategorieId: "reise" }), // überzieht
    buchung("2025-07-01", 12000, { kategorieId: "reise" }), // Erstattung im Minus
    buchung("2025-07-15", -8000, { kategorieId: "flug" }), // gehört dem Unterbudget
    buchung("2025-11-30", -30000, { kategorieId: "reise" }),
    buchung("2025-05-17", -3000, { kategorieId: "werkstatt" }), // am Starttag
    buchung("2025-05-16", -1000, { kategorieId: "werkstatt" }), // einen Tag davor
    buchung("2025-08-09", -20000, { kategorieId: "werkstatt" }),
    buchung("2025-08-10", -5000, { kategorieId: "werkstatt", budgetrelevant: false }), // aus den Budgets genommen
    buchung("2025-09-01", -4000, { kategorieId: "markt" }),
  ];
  const eingabe: ErgebnisEingabe = {
    regeln: [], budgets, ruecklagen: [], ausbuchungen: [], ruecklagenzuordnungen: [], ist, kategorien, konten: [],
    vertragJeBuchung: new Map(),
    // Weit in der Zukunft: jeder geprüfte Monat ist vergangen und hat ein Ist.
    heute: "2031-01-01",
  };
  const basis = ergebnisbasis(eingabe);
  const entnahmenVon = (id: string): readonly Budgetentnahme[] => basis.uebertragEntnahmen.get(id) ?? [];
  const monate = (von: string, anzahl: number): string[] => {
    const [j, m] = von.split("-").map(Number);
    return Array.from({ length: anzahl }, (_, i) => {
      const n = j * 12 + (m - 1) + i;
      return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
    });
  };

  for (const b of vorher) {
    it(`kostet für ${b.id} jeden Monat dasselbe`, () => {
      for (const m of monate("2025-01", 18)) {
        const damals = topfKostenVorher(b, entnahmenVon(b.id), m);
        expect(uebertragKosten(alsBudget(b), entnahmenVon(b.id), m), m).toBe(damals);
        // Und über die Ergebnisrechnung selbst: der Posten steht in der Zeile der Budgets.
        const zeile = monatsErgebnis(basis, `${m}-01`).zeilen.find((z) => z.id === "laufend");
        const posten = zeile?.posten.find((p) => p.budgetId === b.id);
        expect(-(posten?.ist ?? 0) || 0, m).toBe(damals);
      }
    });
  }

  it("ordnet wie vorher: das Unterbudget trägt seine Kategorie, nicht budgetrelevant ist ungeplant", () => {
    const art = (id: string) => basis.einordnungen.filter((x) => x.buchung.id === id).map((x) => (x.art === "uebertrag" || x.art === "laufend" ? `${x.art}:${x.budgetId}` : x.art));
    expect(art(ist[0].id)).toEqual(["uebertrag:b-reise"]);
    expect(art(ist[4].id)).toEqual(["laufend:b-flug"]);
    expect(art(ist[9].id)).toEqual(["ungeplant"]);
    expect(art(ist[10].id)).toEqual(["ungeplant"]);
  });

  it("zählt ohne `start` ab dem ersten Betragsmonat — wie Migration 81 es überführt hat", () => {
    // Ein aufbauendes Budget ohne `start` (nur in einer von Hand geänderten Datei) bekam
    // von Migration 81 den ersten Betragsmonat als Beginn. Vor der Umstellung kosteten
    // seine Ausgaben nie etwas; seither zählen sie ab dort — die eine benannte Abweichung
    // (Teil B des Entwurfs zu ADR-0006, Abschnitt 5).
    const b: Budget = { id: "b-ohne", kategorieId: "k-o", art: "uebertrag", start: "2025-03-01", betraege: [{ abMonat: "2025-03", betrag: 5000 }] };
    const entnahmen = [{ datum: "2025-04-10", betrag: -20000 }];
    expect(uebertragKosten(b, entnahmen, "2025-03")).toBe(5000);
    expect(uebertragKosten(b, entnahmen, "2025-04")).toBe(15000);
  });
});

describe("Budget mit Übertrag — wann es trägt und was es beansprucht", () => {
  it("trägt ohne Tragebeginn zu jedem Datum, mit einem erst ab dort", () => {
    expect(traegtAm(budget(), "1999-01-01")).toBe(true);
    expect(traegtAm(budget({ traegtAb: "2026-03-01" }), "2026-02-28")).toBe(false);
    expect(traegtAm(budget({ traegtAb: "2026-03-01" }), "2026-03-01")).toBe(true);
  });

  it("beansprucht seinen Stand über null auf seinem Konto — ohne Konto und im Minus nichts", () => {
    const a = budget({ id: "a" });
    const minus = budget({ id: "m" });
    const ohne = budget({ id: "o", kontoId: undefined });
    const monatlich = budget({ id: "x", art: "monatlich" });
    const entnahmen = new Map([["a", [aus("2026-02-10", 50)]], ["m", [aus("2026-02-10", 900)]]]);
    expect(uebertragAnsprueche([a, minus, ohne, monatlich], entnahmen, "2026-03-15")).toEqual([
      { id: "a", kontoId: "k", betrag: 25000 },
      { id: "m", kontoId: "k", betrag: 0 },
    ]);
  });
});
