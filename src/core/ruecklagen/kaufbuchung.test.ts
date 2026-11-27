// Die Buchung des Kaufs an einem Wertverlust (Migration 89).
//
// Die Zusage: die gewählte Buchung gehört dem Wertverlust, ohne eine Entnahme zu sein —
// kein Budget zählt sie, ihr Monat kostet sie nicht, der Stand der Rücklage sinkt nicht
// um sie, und die Überleitung geht trotzdem auf. Die Sache kostet über die Raten.
//
// Alle Beträge erfunden, die Namen gelten je Testfall.

import { describe, expect, it } from "vitest";
import type { IstBuchung } from "../buchung/istbuchung";
import { budgetBuchungen, type Budget } from "../budgets/budget";
import { einordnen } from "../einordnung";
import { einordnungskontext, ergebnisbasis, monatsErgebnis, type ErgebnisEingabe } from "../ergebnis";
import type { Kategorie } from "../kategorien/kategorie";
import { ruecklagenAnteile, ruecklagenEntnahmenAus, zustaendigkeit, type Zustaendigkeitssicht } from "../zustaendigkeit";
import type { Ruecklage, Ruecklagenzyklus } from "./ruecklage";
import { abschliessen, ruecklagenstand } from "./topf";

const kategorien: Kategorie[] = [
  { id: "k-konsum", name: "Konsum", defaultCharakter: "Aufwand" },
  { id: "k-geraete", name: "Geräte", elternId: "k-konsum", defaultCharakter: "Aufwand" },
];
const geraete: Budget = { id: "b-geraete", kategorieId: "k-geraete", kontoId: "giro", art: "monatlich", start: "2026-01-01", betraege: [{ abMonat: "2026-01", betrag: 10000 }] };

const kaufbuchung: IstBuchung = { id: "b-kauf", datum: "2026-05-10", betrag: -120000, kontoId: "giro", charakter: "Aufwand", quelle: "manuell", kategorieId: "k-geraete" };
const anderes: IstBuchung = { id: "b-anderes", datum: "2026-05-12", betrag: -3000, kontoId: "giro", charakter: "Aufwand", quelle: "manuell", kategorieId: "k-geraete" };

/** Ein Wertverlust OHNE Kategorie: 1.200,00 am 10.05.2026, hält 60 Monate, angelegt am Kauftag. */
const wv: Ruecklage = {
  id: "r-wv", bezeichnung: "Tönnhusen", beginn: "2026-05-10", art: "abschliessend", gruppe: "wertverlust",
  ziel: 120000, fristMonate: 60, findetAb: "2026-05-10",
  kauf: { datum: "2026-05-10", preis: 120000, nutzungsdauerMonate: 60, buchungId: "b-kauf" },
};

function eingabe(teil: Partial<ErgebnisEingabe>): ErgebnisEingabe {
  return {
    regeln: [], budgets: [geraete], ruecklagen: [wv], ausbuchungen: [], ruecklagenzuordnungen: [],
    ist: [kaufbuchung, anderes], kategorien, konten: [], vertragJeBuchung: new Map(), heute: "2031-01-01", ...teil,
  };
}
const sicht = (ruecklagen: Ruecklage[], ausbuchungen: Ruecklagenzyklus[] = []): Zustaendigkeitssicht => ({
  buchungen: [kaufbuchung, anderes], kategorien, budgets: [geraete], vertragsBuchungen: new Set(), ruecklagen, ruecklagenzuordnungen: [], ausbuchungen,
});
const zeile = (e: ErgebnisEingabe, monat: string, id: string) => monatsErgebnis(ergebnisbasis(e), `${monat}-01`).zeilen.find((z) => z.id === id);

describe("die Buchung des Kaufs gehört dem Wertverlust", () => {
  it("vor Kategorie und Budget: die Zuständigkeit nennt sie Kauf, die andere Buchung bleibt beim Budget", () => {
    const t = zustaendigkeit(kategorien, [geraete], [wv], [], []);
    expect(t({ istbuchungId: "b-kauf", kategorieId: "k-geraete", datum: "2026-05-10" })).toEqual({ art: "kauf", ruecklageId: "r-wv" });
    expect(t({ istbuchungId: "b-anderes", kategorieId: "k-geraete", datum: "2026-05-12" })).toEqual({ art: "laufend", budgetId: "b-geraete" });
  });

  it("kein Budget zählt sie, und eine Entnahme der Rücklage ist sie nicht", () => {
    const s = sicht([wv]);
    expect(budgetBuchungen(s, geraete, "2026-05-01", "2026-06-01").map((p) => p.buchung.id)).toEqual(["b-anderes"]);
    expect(ruecklagenEntnahmenAus(s).get("r-wv")).toBeUndefined();
    // Für einen Vorschlag gilt sie als schon getragen.
    expect(ruecklagenAnteile(s).has("b-kauf#0")).toBe(true);
  });

  it("der Stand sinkt nicht um den Kaufpreis — er misst, was die Sache verloren hat", () => {
    const e = eingabe({});
    const entnahmen = ergebnisbasis(e).entnahmen.get("r-wv") ?? [];
    expect(entnahmen).toEqual([]);
    expect(ruecklagenstand(wv, [], entnahmen, "2026-08-20").stand).toBe(6000);
  });

  it("ihr Monat kostet die Rate, nicht den Kauf — und die Überleitung geht auf", () => {
    const e = eingabe({});
    const x = einordnen(e.ist, einordnungskontext(e)).find((y) => y.buchung.id === "b-kauf");
    expect(x).toMatchObject({ art: "ruecklage", ruecklageId: "r-wv", kauf: true });
    const posten = zeile(e, "2026-05", "abschreibungen")!.posten.find((p) => p.ruecklageId === "r-wv")!;
    expect(posten).toMatchObject({ plan: -2000, ist: -2000 });
    expect(zeile(e, "2026-05", "laufend")!.posten.find((p) => p.budgetId === "b-geraete")!.ist).toBe(-3000);
    expect(zeile(e, "2026-05", "ungeplant")?.posten ?? []).toEqual([]);
    const m = monatsErgebnis(ergebnisbasis(e), "2026-05-01");
    expect(m.ueberleitung?.kontoaenderung).toBe(-123000);
  });

  it("ohne die Wahl kostet dieselbe Buchung ihren Monat im Budget", () => {
    const ohne: Ruecklage = { ...wv, kauf: { datum: "2026-05-10", preis: 120000, nutzungsdauerMonate: 60 } };
    const e = eingabe({ ruecklagen: [ohne] });
    expect(zeile(e, "2026-05", "laufend")!.posten.find((p) => p.budgetId === "b-geraete")!.ist).toBe(-123000);
  });

  it("an einer Sparrate ruht sie mit den Kaufangaben und wirkt nicht", () => {
    const t = zustaendigkeit(kategorien, [geraete], [{ ...wv, gruppe: "sparrate" }], [], []);
    expect(t({ istbuchungId: "b-kauf", kategorieId: "k-geraete", datum: "2026-05-10" })).toEqual({ art: "laufend", budgetId: "b-geraete" });
  });
});

describe("Abschliessen hält die Buchung des Kaufs fest", () => {
  const a = abschliessen(wv, [], [], "2027-03-15", "neu");
  const abschluss: Ruecklagenzyklus = { ...a.abschluss, id: "a-1" };

  it("am Abschluss steht sie, an der neu begonnenen Rücklage nicht mehr", () => {
    expect(abschluss.zyklusKaufBuchungId).toBe("b-kauf");
    expect(a.ruecklage.kauf).toEqual({ datum: "2026-05-10", preis: 120000, nutzungsdauerMonate: 60, buchungId: undefined });
    expect(a.ruecklage.beginn).toBe("2027-03-15");
  });

  it("der alte Kauf bleibt, was er war — sein Monat kostet nach dem Abschluss dasselbe", () => {
    const vorher = eingabe({});
    const nachher = eingabe({ ruecklagen: [a.ruecklage], ausbuchungen: [abschluss] });
    expect(zeile(nachher, "2026-05", "laufend")).toEqual(zeile(vorher, "2026-05", "laufend"));
    expect(zeile(nachher, "2026-05", "ungeplant")).toEqual(zeile(vorher, "2026-05", "ungeplant"));
    const t = zustaendigkeit(kategorien, [geraete], [a.ruecklage], [], [abschluss]);
    expect(t({ istbuchungId: "b-kauf", kategorieId: "k-geraete", datum: "2026-05-10" })).toEqual({ art: "kauf", ruecklageId: "r-wv" });
  });
});
