// Die Art eines Budgets wechselt ab einem Monat, und ein Budget mit Übertrag bringt Angespartes
// mit: was ein Monat kostet, was angespart ist, und dass die Monate davor bleiben, wie sie waren.
// Gerechnet durch die Ergebnisrechnung, mit ihrer Probe gegen die Buchungen. Alle Werte erfunden.

import { describe, expect, it } from "vitest";
import { artIm, mitArtAb, monatlichZwischen, type Budget } from "./budget";
import { budgetFortschreibung, verlaufBeiderArten } from "./budgetverlauf";
import { sammeltSchon, traegtAm, uebertragAnsprueche, uebertragFortschreibung, uebertragStand } from "./uebertrag";
import type { IstBuchung } from "../buchung/istbuchung";
import { ergebnisbasis, monatsErgebnis, type ErgebnisEingabe } from "../ergebnis";
import type { Kategorie } from "../kategorien/kategorie";
import { liquiditaetsvorschau } from "../liquiditaet";
import { monatsAusblick } from "../monatsausblick";
import { uebertragEntnahmenAus, zustaendigkeit, type Zustaendigkeitssicht } from "../zustaendigkeit";

const KATEGORIEN: Kategorie[] = [
  { id: "dach", name: "Brakholm", defaultCharakter: "Aufwand" },
  { id: "kat", name: "Tellwick", elternId: "dach", defaultCharakter: "Aufwand" },
];
const KONTO = { id: "k", bezeichnung: "Konto", inhaberIds: [], typ: "Giro" as const, klasse: "liquide" as const, anfangsbestand: 100000, saldo: 100000 };
const MONATE = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`);

const budget = (teil: Partial<Budget> = {}): Budget => ({
  id: "b", kategorieId: "kat", kontoId: "k", art: "monatlich", start: "2026-01-01",
  betraege: [{ abMonat: "2026-01", betrag: 5000 }],
  ...teil,
});
const sammelnd = (teil: Partial<Budget> = {}) => budget({ art: "uebertrag", traegtAb: teil.start ?? "2026-01-01", ...teil });
let nr = 0;
const aus = (datum: string, euro: number, kategorieId = "kat"): IstBuchung => ({
  id: `i${nr++}`, datum, betrag: -euro * 100, kontoId: "k", kategorieId, charakter: "Aufwand", quelle: "manuell",
});

const sicht = (budgets: Budget[], buchungen: IstBuchung[]): Zustaendigkeitssicht => ({ buchungen, kategorien: KATEGORIEN, budgets, vertragsBuchungen: new Set() });
const eingabe = (budgets: Budget[], ist: IstBuchung[]): ErgebnisEingabe => ({
  regeln: [], budgets, ruecklagen: [], ausbuchungen: [], ruecklagenzuordnungen: [], ist, kategorien: KATEGORIEN,
  konten: [KONTO], vertragJeBuchung: new Map(), heute: "2026-12-31",
});
/** Was jeder Monat kostet, positiv — und die Überleitung geht in jedem auf die Buchungen auf. */
function kosten(budgets: Budget[], ist: IstBuchung[]): number[] {
  const basis = ergebnisbasis(eingabe(budgets, ist));
  return MONATE.map((m) => {
    const r = monatsErgebnis(basis, `${m}-01`);
    expect(r.ueberleitung!.kontoaenderung, m).toBe(ist.filter((b) => b.datum.startsWith(m)).reduce((s, b) => s + b.betrag, 0));
    return -r.ergebnis.ist! / 100 || 0;
  });
}
const stand = (b: Budget, ist: IstBuchung[], am: string) => uebertragStand(b, uebertragEntnahmenAus(sicht([b], ist)).get(b.id) ?? [], am) / 100;

describe("Welche Art gilt", () => {
  it("bis zum Wechsel die alte, ab seinem Monat die neue", () => {
    const b = mitArtAb(budget(), "2026-04", "uebertrag");
    expect(["2026-03", "2026-04", "2026-12"].map((m) => artIm(b, m))).toEqual(["monatlich", "uebertrag", "uebertrag"]);
    expect(b.art).toBe("monatlich");
    expect([monatlichZwischen(b, "2026-01", "2026-04"), monatlichZwischen(b, "2026-04", "2026-12")]).toEqual([true, false]);
    expect(monatlichZwischen(mitArtAb(b, "2026-09", "monatlich"), "2026-05", "2026-09")).toBe(true);
  });

  it("ein früherer Wechsel nimmt die späteren weg, und keiner steht da, der nichts ändert", () => {
    const b = mitArtAb(mitArtAb(budget(), "2026-04", "uebertrag"), "2026-08", "monatlich");
    expect(b.artwechsel).toHaveLength(2);
    expect(mitArtAb(b, "2026-06", "monatlich").artwechsel).toEqual([{ abMonat: "2026-04", art: "uebertrag" }, { abMonat: "2026-06", art: "monatlich" }]);
    expect(mitArtAb(b, "2026-02", "monatlich")).toEqual(budget());
    expect(mitArtAb(b, "2026-09", "monatlich")).toBe(b);
  });
});

describe("Jeden Monat neu → sammelt sich an", () => {
  const ist = [aus("2026-02-10", 80), aus("2026-04-10", 20), aus("2026-06-10", 200)];
  const b = mitArtAb(budget(), "2026-04", "uebertrag");

  it("davor kostet, was ausgegeben wurde; ab dem Wechsel der Betrag und nur das Ungedeckte dazu", () => {
    // April bis Juni kommen 150 dazu und gehen 220 ab: der Juni kostet 50 und die 70, die fehlen.
    // Der Juli füllt nur das Loch, das schon Kosten war, der August noch 20 davon.
    expect(kosten([b], ist)).toEqual([0, 80, 0, 50, 50, 120, 0, 30, 50, 50, 50, 50]);
  });

  it("sammelt ab null: was davor übrig oder zu viel war, zählt nicht mit", () => {
    expect(["2026-03-20", "2026-04-20", "2026-05-20", "2026-06-20"].map((am) => stand(b, ist, am))).toEqual([0, 30, 80, -70]);
    expect([sammeltSchon(b, "2026-03"), sammeltSchon(b, "2026-04")]).toEqual([false, true]);
  });

  it("der Verlauf zeigt jeden Monat nach seiner Art, keinen doppelt", () => {
    const v = verlaufBeiderArten(sicht([b], ist), b, "2026-01", "2026-06");
    expect(v.map((m) => [m.monat.slice(5), m.uebertrag / 100, m.verbraucht / 100, m.rest / 100])).toEqual([
      ["01", 0, 0, 50], ["02", 0, 80, -30], ["03", 0, 0, 50], ["04", 0, 20, 30], ["05", 30, 0, 80], ["06", 80, 200, -70],
    ]);
  });
});

describe("Sammelt sich an → jeden Monat neu", () => {
  const ist = [aus("2026-02-10", 30), aus("2026-05-10", 80), aus("2026-07-10", 20)];
  const b = mitArtAb(sammelnd(), "2026-05", "monatlich");

  it("bis zum Wechsel der Betrag, danach was ausgegeben wird; das Angesparte steht in keinem Monat", () => {
    // Bis April sind 200 zurückgelegt und 30 ausgegeben. Die 170 sind ab Mai frei, und die 80
    // im Mai kosten den Mai: sie werden nicht mehr daraus bezahlt.
    expect(kosten([b], ist)).toEqual([50, 50, 50, 50, 80, 0, 20, 0, 0, 0, 0, 0]);
  });

  it("beansprucht ab dem Wechsel nichts mehr auf dem Konto, davor wie zuvor", () => {
    const e = uebertragEntnahmenAus(sicht([b], ist));
    expect(uebertragAnsprueche([b], e, "2026-04-30")).toEqual([{ id: "b", kontoId: "k", betrag: 17000 }]);
    expect(uebertragAnsprueche([b], e, "2026-05-01")).toEqual([]);
    expect(stand(b, ist, "2026-05-31")).toBe(0);
  });

  it("ein Minus hat seinen Monat schon gekostet und kostet nach dem Wechsel nicht noch einmal", () => {
    expect(kosten([b], [aus("2026-03-10", 400)])).toEqual([50, 50, 300, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it("und wieder zurück: gesammelt wird neu, ohne das Freigewordene", () => {
    const hin = mitArtAb(b, "2026-09", "uebertrag");
    expect(stand(hin, ist, "2026-10-15")).toBe(100);
    expect(uebertragFortschreibung(hin, [], "2026-01", "2026-12").map((m) => m.monat.slice(5))).toEqual(["01", "02", "03", "04", "09", "10", "11", "12"]);
    expect(kosten([hin], ist)).toEqual([50, 50, 50, 50, 80, 0, 20, 0, 50, 50, 50, 50]);
  });
});

describe("Kein Wechsel ändert die Monate davor", () => {
  const ist = [aus("2026-01-20", 120), aus("2026-03-05", 10), aus("2026-03-25", -5), aus("2026-06-02", 260), aus("2026-08-08", 45), aus("2026-11-11", 90), aus("2026-04-04", 33, "dach")];
  const dach = budget({ id: "dach", kategorieId: "dach", betraege: [{ abMonat: "2026-01", betrag: 3000 }] });
  it.each<[string, Budget]>([
    ["monatlich", budget()],
    ["mit Übertrag ab März, mit Angespartem", sammelnd({ start: "2026-03-01", betraege: [{ abMonat: "2026-03", betrag: 5000 }, { abMonat: "2026-07", betrag: 7000 }], anfangsbestand: 30000 })],
    ["mit Übertrag, ohne Tragebeginn", sammelnd({ traegtAb: undefined, start: "2026-02-01" })],
  ])("%s", (_name, b) => {
    const vorher = kosten([b, dach], ist);
    const zeilen = (x: Budget, vor: string) => verlaufBeiderArten(sicht([x, dach], ist), x, "2026-01", "2026-12").filter((m) => m.monat < vor);
    for (const [i, ab] of MONATE.entries()) {
      if (i < 3) continue;
      const neu = mitArtAb(b, ab, b.art === "monatlich" ? "uebertrag" : "monatlich");
      expect(kosten([neu, dach], ist).slice(0, i), ab).toEqual(vorher.slice(0, i));
      expect(zeilen(neu, ab), ab).toEqual(zeilen(b, ab));
    }
  });
});

describe("Schon Angespartes", () => {
  // Läuft seit März mit 50 im Monat, und beim Start lagen schon 300.
  const b = sammelnd({ start: "2026-03-01", betraege: [{ abMonat: "2026-03", betrag: 5000 }], anfangsbestand: 30000 });

  it("zählt im Stand ab dem Start und davor nicht", () => {
    expect(["2026-02-28", "2026-03-01", "2026-06-15"].map((am) => stand(b, [], am))).toEqual([0, 350, 500]);
    expect(uebertragFortschreibung(b, [], "2026-01", "2026-03")).toEqual([expect.objectContaining({ monat: "2026-03", uebertrag: 30000, zufuehrung: 5000, rest: 35000 })]);
  });

  it("kostet keinen Monat, auch nicht, wenn daraus bezahlt wird — nur was darüber hinausgeht", () => {
    expect(kosten([b], []).slice(0, 5)).toEqual([0, 0, 50, 50, 50]);
    expect(kosten([b], [aus("2026-04-10", 380)]).slice(0, 5)).toEqual([0, 0, 50, 50, 50]);
    // 460 gegen 300 + 100: der April kostet seine 50 und die 60, die fehlen.
    expect(kosten([b], [aus("2026-04-10", 460)]).slice(0, 5)).toEqual([0, 0, 50, 110, 0]);
  });

  it("wird das Budget schon ab seinem ersten Monat monatlich, zählt es nirgends", () => {
    const nie = mitArtAb(b, "2026-03", "monatlich");
    const ist = [aus("2026-04-10", 60)];
    expect(kosten([nie], ist).slice(0, 5)).toEqual([0, 0, 0, 60, 0]);
    expect(stand(nie, ist, "2026-06-15")).toBe(0);
    expect(mitArtAb(nie, "2026-03", "uebertrag")).toEqual(b);
  });
});

describe("Wer sonst nach der Art fragt", () => {
  const b = mitArtAb(budget(), "2026-04", "uebertrag");

  it("die Zuständigkeit nach dem Tag der Buchung", () => {
    const frage = zustaendigkeit(KATEGORIEN, [b], [], [], []);
    const art = (datum: string) => frage({ istbuchungId: "x", kategorieId: "kat", datum }).art;
    expect([art("2025-12-31"), art("2026-03-31"), art("2026-04-01")]).toEqual(["laufend", "laufend", "uebertrag"]);
  });

  it("ein Wechsel hebt den alten Tragebeginn auf, aber nur ab seinem Monat", () => {
    const x = mitArtAb(sammelnd({ traegtAb: "2026-05-01" }), "2026-03", "monatlich");
    expect(["2026-02-10", "2026-03-10"].map((d) => traegtAm(x, d))).toEqual([false, true]);
  });

  it("die Fortschreibung des monatlichen lässt aus, wo gesammelt wird", () => {
    expect(budgetFortschreibung(sicht([b], []), b, "2026-01", "2026-12").map((m) => m.monat)).toEqual(["2026-01", "2026-02", "2026-03"]);
  });

  it("die Vorschau eines Kontos rechnet nur mit monatlichen Monaten", () => {
    const amEnde = (x: Budget) => {
      const [k] = liquiditaetsvorschau({ konten: [KONTO], buchungen: [], regeln: [], budgetsicht: sicht([x], []), heute: "2026-03-31", tage: 30 });
      return k!.tage[k!.tage.length - 1]!.erwartet;
    };
    // Ab April sammelt es: von da an fliesst nichts mehr ab, und beide unterscheidet genau das.
    expect(amEnde(b)).toBeGreaterThan(amEnde(budget()));
    expect(100000 - amEnde(b)).toBeLessThanOrEqual(5000);
  });

  it("der Monatsausblick stellt es in die Zeile der Art, die im Monat gilt", () => {
    const zeilen = (monat: string) =>
      monatsAusblick({ regeln: [], budgets: [b], ist: [], kategorien: KATEGORIEN, vertragsBuchungen: new Set(), monatAb: `${monat}-01`, heute: "2026-03-31" })
        .zeilen.filter((z) => z.id.startsWith("budgets") && z.plan !== 0).map((z) => z.id);
    expect([zeilen("2026-03"), zeilen("2026-04")]).toEqual([["budgets"], ["budgetsAufbauend"]]);
  });
});
