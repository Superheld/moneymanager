// Womit der laufende Monat endet. Geprüft werden vor allem die Fälle, in denen der Plan des
// Kalendermonats und das, was wirklich noch offen ist, auseinandergehen. Alle Werte erfunden.

import { describe, expect, it } from "vitest";
import type { Zahlungsregel } from "./basis/zahlungsregel";
import type { IstBuchung } from "./buchung/istbuchung";
import type { Budget } from "./budgets/budget";
import { ergebnisbasis, monatsErgebnis, type ErgebnisEingabe } from "./ergebnis";
import type { Kategorie } from "./kategorien/kategorie";
import type { Zahlungskonto } from "./konten/konto";
import type { Vormerkung } from "./konten/vormerkung";
import { monatsplanung, PLANUNGSZEILEN, type Planungsart } from "./monatsplanung";
import { offeneZahlungen } from "./vertraege/offeneFaelligkeiten";

const HEUTE = "2026-09-10";
const konto = (id: string, klasse: Zahlungskonto["klasse"] = "liquide"): Zahlungskonto => ({ id, bezeichnung: id, typ: "Giro", klasse, inhaberIds: [], saldo: 0 });
const KONTEN = [konto("giro"), konto("spar", "sparen"), konto("depot", "investment")];
const KATEGORIEN: Kategorie[] = [{ id: "a", name: "A", defaultCharakter: "Aufwand" }];
const regel = (over: Partial<Zahlungsregel> = {}): Zahlungsregel => ({
  id: "v1", vertragId: "v1", bezeichnung: "Ahlhorn", betrag: -70000, rhythmus: "monatlich", startdatum: "2026-01-20", charakter: "Aufwand", kontoId: "giro", ...over,
});
const buchung = (id: string, datum: string, betrag: number, over: Partial<IstBuchung> = {}): IstBuchung => ({
  id, datum, betrag, kontoId: "giro", charakter: betrag < 0 ? "Aufwand" : "Ertrag", quelle: "import", ...over,
});
const vormerkung = (betrag: number, over: Partial<Vormerkung> = {}): Vormerkung => ({
  id: `vm${betrag}`, zahlungskontoId: "giro", betrag, waehrung: "EUR", gegenpartei: "Brokdorf", verwendungszweck: "", erfasstAm: HEUTE, ...over,
});
const budget: Budget = { id: "b", kategorieId: "a", kontoId: "giro", art: "monatlich", start: "2026-01-01", betraege: [{ abMonat: "2026-01", betrag: 30000 }] };

/** `zuordnung`: Buchung → Vertrag. */
function plane(over: Partial<ErgebnisEingabe>, zuordnung: Record<string, string> = {}, vormerkungen: Vormerkung[] = [], heute = HEUTE) {
  const e: ErgebnisEingabe = {
    regeln: [], budgets: [], ruecklagen: [], ausbuchungen: [], ruecklagenzuordnungen: [], ist: [], kategorien: KATEGORIEN, konten: KONTEN,
    vertragJeBuchung: new Map(Object.entries(zuordnung)), heute, ...over,
  };
  const basis = ergebnisbasis(e);
  const p = monatsplanung(basis, { vormerkungen, erkennungen: [] });
  for (const z of p.zeilen) expect(z.ende).toBe(z.gebucht + z.erwartet);
  expect(p.zeilen.map((z) => z.art)).toEqual(PLANUNGSZEILEN);
  expect(p.uebrig.ende).toBe(p.zeilen.reduce((s, z) => s + z.ende, 0));
  const bisHeute = ergebnisbasis({ ...e, ist: e.ist.filter((b) => b.datum <= heute) });
  expect(p.uebrig.gebucht).toBe(monatsErgebnis(bisHeute, `${heute.slice(0, 7)}-01`, { nachFaelligkeit: true }).ergebnis.ist);
  // „Verträge offen" am Konto und in der Vertragsliste meint dieselben Raten; eine vorausdatiert
  // gebuchte gilt dort als bezahlt.
  const offen = offeneZahlungen({ konten: e.konten, regeln: e.regeln, buchungen: e.ist, vertragJeBuchung: e.vertragJeBuchung, vormerkungen, erkennungen: [], heute }).bisMonatsende;
  const zeile = (art: Planungsart) => p.zeilen.find((z) => z.art === art)!;
  const vorausdatiert = e.ist.filter((b) => b.datum > heute && b.datum <= p.bis && zuordnung[b.id] && b.charakter === "Aufwand");
  expect(zeile("vertraege").erwartet).toBe(offen + vorausdatiert.reduce((s, b) => s + b.betrag, 0));
  return { ...p, zeile };
}

describe("Der laufende Monat bis zu seinem Ende", () => {
  it("Gehalt und Rate stehen noch aus, das Budget ist halb verbraucht", () => {
    const p = plane({
      regeln: [regel(), regel({ id: "g", vertragId: "g", betrag: 300000, charakter: "Ertrag", startdatum: "2026-09-28" })],
      budgets: [budget],
      ist: [buchung("x", "2026-09-04", -10000, { kategorieId: "a" }), buchung("y", "2026-09-05", -5000)],
    });
    expect(p.bis).toBe("2026-09-30");
    expect(p.zeile("einnahmen")).toMatchObject({ gebucht: 0, erwartet: 300000 });
    expect(p.zeile("vertraege")).toMatchObject({ gebucht: 0, erwartet: -70000 });
    expect(p.zeile("budgets")).toMatchObject({ gebucht: -10000, erwartet: -20000 });
    expect(p.zeile("ungeplant")).toMatchObject({ gebucht: -5000, erwartet: 0 });
    expect(p.uebrig).toEqual({ gebucht: -15000, erwartet: 210000, ende: 195000 });
  });

  it("ein überzogenes Budget lässt nichts mehr erwarten, auch nichts zurück", () => {
    const p = plane({ budgets: [budget], ist: [buchung("x", "2026-09-04", -35000, { kategorieId: "a" })] });
    expect(p.zeile("budgets")).toMatchObject({ gebucht: -35000, erwartet: 0 });
  });

  it("ein Jahresvertrag zählt ganz, sobald er im Monat fällig ist, und sonst gar nicht", () => {
    const jahr = (startdatum: string) => plane({ regeln: [regel({ rhythmus: "jaehrlich", startdatum })] }).zeile("vertraege").erwartet;
    expect(jahr("2025-09-20")).toBe(-70000);
    expect(jahr("2025-11-20")).toBe(0);
  });

  it("eine überfällige Rate vom Vormonat zählt mit, obwohl sie im Plan dieses Monats nicht steht", () => {
    const p = plane({ regeln: [regel({ startdatum: "2026-01-30" })] }, {}, [], "2026-09-02");
    // Die vom 30. August geht heute noch ab, die vom 30. September am Monatsende.
    expect(p.zeile("vertraege").erwartet).toBe(-140000);
  });

  it("ein Gehalt, das schon am letzten Tag des Vormonats kam, wird nicht noch einmal erwartet", () => {
    const p = plane(
      { regeln: [regel({ betrag: 300000, charakter: "Ertrag", startdatum: "2026-01-01" })], ist: [buchung("g", "2026-08-31", 300000)] },
      { g: "v1" },
    );
    expect(p.zeile("einnahmen")).toMatchObject({ gebucht: 0, erwartet: 0 });
  });

  it("Vorgemerktes ohne Vertrag zählt als ungeplant oder als Einnahme, eine Umbuchung gar nicht", () => {
    const konten = [KONTEN[0], { ...KONTEN[1], iban: "DE00SPAR" }];
    const p = plane({ konten }, {}, [vormerkung(-4000), vormerkung(1500), vormerkung(-9000, { gegenparteiIban: "DE00SPAR" })]);
    expect(p.zeile("ungeplant").erwartet).toBe(-4000);
    expect(p.zeile("einnahmen").erwartet).toBe(1500);
    expect(p.uebrig.erwartet).toBe(-2500);
  });

  it("eine geplante Umbuchung zählt nur als Vorsorge, wenn sie auf ein Vorsorgekonto geht", () => {
    const nach = (gegenkontoId: string) => plane({ regeln: [regel({ charakter: "Umschichtung", gegenkontoId })] });
    expect(nach("depot").zeile("vorsorge").erwartet).toBe(-70000);
    expect(nach("spar").uebrig.erwartet).toBe(0);
  });

  it("am Monatsletzten zählt, was heute noch fällig ist, und nichts vom nächsten Monat", () => {
    const p = plane({ regeln: [regel({ startdatum: "2026-01-30" }), regel({ id: "v2", vertragId: "v2", startdatum: "2026-02-01" })], ist: [buchung("b", "2026-09-01", -70000)] }, { b: "v2" }, [], "2026-09-30");
    expect(p.zeile("vertraege")).toMatchObject({ gebucht: -70000, erwartet: -70000 });
  });

  it("eine Quartalszahlung steht im Monat ihrer Buchung ganz da, in den beiden anderen nicht", () => {
    const vertraege = (heute: string) =>
      plane({ regeln: [regel({ betrag: -9000, rhythmus: "quartalsweise", startdatum: "2026-07-05" })], ist: [buchung("q", "2026-07-05", -9000)] }, { q: "v1" }, [], heute).zeile("vertraege");
    expect(vertraege("2026-07-10")).toMatchObject({ gebucht: -9000, erwartet: 0 });
    expect(vertraege("2026-08-10")).toMatchObject({ gebucht: 0, erwartet: 0 });
    expect(vertraege("2026-09-10")).toMatchObject({ gebucht: 0, erwartet: 0 });
  });

  it("eine vorausdatierte Buchung wird erwartet, bis ihr Tag da ist, und das Ende bleibt gleich", () => {
    const am = (heute: string) =>
      plane(
        {
          regeln: [regel({ startdatum: "2026-01-02" }), regel({ id: "g", vertragId: "g", betrag: 300000, charakter: "Ertrag", startdatum: "2026-01-02" })],
          ist: [buchung("r", "2026-09-02", -70000), buchung("g1", "2026-09-02", 300000), buchung("u", "2026-09-02", -500), buchung("ok", "2026-10-02", -70000)],
        },
        { r: "v1", g1: "g", ok: "v1" }, [], heute,
      );
    const erster = am("2026-09-01");
    expect(erster.zeile("vertraege")).toMatchObject({ gebucht: 0, erwartet: -70000 });
    expect(erster.zeile("einnahmen")).toMatchObject({ gebucht: 0, erwartet: 300000 });
    expect(erster.zeile("ungeplant")).toMatchObject({ gebucht: 0, erwartet: -500 });
    expect(erster.uebrig).toEqual({ gebucht: 0, erwartet: 229500, ende: 229500 });
    expect(am("2026-09-02").uebrig).toEqual({ gebucht: 229500, erwartet: 0, ende: 229500 });
  });

  it("am Monatsersten zählt, was heute gebucht ist", () => {
    const p = plane({ regeln: [regel({ startdatum: "2026-01-01" })], ist: [buchung("r", "2026-09-01", -70000)] }, { r: "v1" }, [], "2026-09-01");
    expect(p.zeile("vertraege")).toMatchObject({ gebucht: -70000, erwartet: 0 });
  });

  it("vorausdatiert auf ein Budget: im Rest enthalten, solange er reicht, darüber hinaus dazu", () => {
    const mit = (spaeter: number) => plane({ budgets: [budget], ist: [buchung("x", "2026-09-04", -10000, { kategorieId: "a" }), buchung("y", "2026-09-20", spaeter, { kategorieId: "a" })] }).zeile("budgets");
    expect(mit(-5000)).toMatchObject({ gebucht: -10000, erwartet: -20000, ende: -30000 });
    expect(mit(-25000)).toMatchObject({ gebucht: -10000, erwartet: -25000, ende: -35000 });
  });

  it("vorausdatiert auf ein Vorsorgekonto: erwartet und nicht doppelt", () => {
    const p = plane(
      { regeln: [regel({ charakter: "Umschichtung", gegenkontoId: "depot" })], ist: [buchung("d", "2026-09-20", -70000, { charakter: "Umschichtung", gegenkontoId: "depot" })] },
      { d: "v1" },
    );
    expect(p.zeile("vorsorge")).toMatchObject({ gebucht: 0, erwartet: -70000 });
  });
});
