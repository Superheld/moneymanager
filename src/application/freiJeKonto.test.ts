// Was je Konto wirklich frei ist. Geprüft durch den Use-Case hindurch, damit auch das
// Zusammentragen (Namen, Rücklagen in der Budgetsicht, Zuordnungen) stimmt.
//
// Die meisten Kanten folgen EINER Probe: eine erwartete Zahlung zu buchen ändert `frei`
// nicht. Alle Werte erfunden.

import { describe, expect, it } from "vitest";
import {
  liquiditaetsvorschau,
  type Budget,
  type FreiJeKonto,
  type IstBuchung,
  type Kategorie,
  type Ruecklage,
  type Vertragserkennung,
  type Vormerkung,
  type Zahlungskonto,
  type Zahlungsregel,
} from "../core";
import { freiJeKontoLaden, type FreiJeKontoDeps } from "./freiJeKonto";

const HEUTE = "2026-09-10";

const konto = (over: Partial<Zahlungskonto> = {}): Zahlungskonto => ({
  id: "giro", bezeichnung: "Alltag", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 200000, ...over,
});
const regel = (over: Partial<Zahlungsregel> = {}): Zahlungsregel => ({
  id: "v1", vertragId: "v1", bezeichnung: "Ahlhorn", betrag: -70000, rhythmus: "monatlich",
  startdatum: "2026-09-20", charakter: "Aufwand", kontoId: "giro", ...over,
});
const budget = (over: Partial<Budget> = {}): Budget => ({
  id: "b1", kategorieId: "a", kontoId: "giro", art: "monatlich", start: "2026-09-01",
  betraege: [{ abMonat: "2026-09", betrag: 30000 }], ...over,
});
// 250,00 im Monat seit Juli: Juli und August → 500,00.
const ruecklage = (over: Partial<Ruecklage> = {}): Ruecklage => ({
  id: "r1", bezeichnung: "Tostrup", rate: 25000, beginn: "2026-07-01", kontoId: "giro", ...over,
});
const buchung = (over: Partial<IstBuchung> = {}): IstBuchung => ({
  id: "x1", datum: HEUTE, betrag: -10000, kontoId: "giro", kategorieId: "a", charakter: "Aufwand", quelle: "import", ...over,
});
const vormerkung = (over: Partial<Vormerkung> = {}): Vormerkung => ({
  id: "vm1", zahlungskontoId: "giro", betrag: -10000, waehrung: "EUR", gegenpartei: "Brokdorf", verwendungszweck: "", erfasstAm: HEUTE, ...over,
});

const KATEGORIEN: Kategorie[] = [
  { id: "a", name: "Rubrik A", defaultCharakter: "Aufwand" },
  { id: "a1", name: "Rubrik A1", defaultCharakter: "Aufwand", elternId: "a" },
  { id: "b", name: "Rubrik B", defaultCharakter: "Aufwand" },
];

interface Bestand {
  konten?: Zahlungskonto[];
  buchungen?: IstBuchung[];
  regeln?: Zahlungsregel[];
  budgets?: Budget[];
  ruecklagen?: Ruecklage[];
  vormerkungen?: Vormerkung[];
  erkennungen?: Vertragserkennung[];
  /** Buchung → Vertrag. */
  zuordnung?: Record<string, string>;
}

const alle = <T,>(xs: readonly T[] = []) => ({ alle: async () => [...xs] });

const laden = (b: Bestand, heute = HEUTE): Promise<FreiJeKonto> =>
  freiJeKontoLaden(
    {
      kontoRepo: alle(b.konten ?? [konto()]),
      ledger: alle(b.buchungen),
      ruecklagenRepo: { ...alle(b.ruecklagen), beendete: async () => [], ausbuchungen: async () => [] },
      ruecklagenzuordnungRepo: alle([]),
      kategorieRepo: alle(KATEGORIEN),
      budgetRepo: alle(b.budgets),
      zuordnungRepo: alle(Object.entries(b.zuordnung ?? {}).map(([istbuchungId, vertragId]) => ({ istbuchungId, vertragId, herkunft: "manuell" }))),
      regelRepo: alle(b.regeln),
      vormerkungRepo: alle(b.vormerkungen),
      erkennungRepo: alle(b.erkennungen),
    } as unknown as FreiJeKontoDeps,
    heute,
  );

const auf = (f: FreiJeKonto, id = "giro") => {
  const k = f.konten.find((x) => x.kontoId === id);
  if (!k) throw new Error(`Konto ${id} fehlt`);
  // Gilt immer, deshalb hier und nicht in einem eigenen Fall: die Posten erklären die Zahl.
  expect(k.frei).toBe(k.stand - k.gruppen.flatMap((g) => g.posten).reduce((s, p) => s + p.betrag, 0) + k.unterwegs);
  return k;
};

describe("freiJeKontoLaden", () => {
  it("rechnet das Beispiel des Eigentümers, mit jedem Posten", async () => {
    const f = await laden({ ruecklagen: [ruecklage()], regeln: [regel()], budgets: [budget()] });
    expect(f.bis).toBe("2026-09-30");
    expect(auf(f)).toEqual({
      kontoId: "giro", bezeichnung: "Alltag", liquide: true, stand: 200000, unterwegs: 0, frei: 50000, erwartet: [],
      gruppen: [
        { art: "zurueckgelegt", summe: 50000, posten: [{ quelle: "ruecklage", id: "r1", bezeichnung: "Tostrup", betrag: 50000 }] },
        { art: "vertraege", summe: 70000, posten: [{ quelle: "vertrag", id: "v1", bezeichnung: "Ahlhorn", betrag: 70000, datum: "2026-09-20" }] },
        { art: "budgets", summe: 30000, posten: [{ quelle: "budget", id: "b1", bezeichnung: "Rubrik A", betrag: 30000 }] },
      ],
    });
    expect(f.summe.frei).toBe(50000);
    expect(f.ohneKonto).toEqual([]);
  });

  it("darf negativ werden", async () => {
    expect(auf(await laden({ konten: [konto({ saldo: 10000 })], regeln: [regel()] })).frei).toBe(-60000);
  });

  it("zählt bis zum letzten Tag des Monats und nicht weiter", async () => {
    const f = await laden({ regeln: [regel({ startdatum: "2026-09-30" }), regel({ id: "v2", vertragId: "v2", startdatum: "2026-10-01" })] });
    expect(auf(f).frei).toBe(130000);
    // Am Monatsletzten im Januar: der Februar ist kürzer, der Tag selbst zählt trotzdem.
    expect(auf(await laden({ regeln: [regel({ startdatum: "2027-01-31" })] }, "2027-01-31")).frei).toBe(130000);
  });

  it("behält eine überfällige Rate, mit ihrem eigentlichen Termin", async () => {
    const f = await laden({ regeln: [regel({ startdatum: "2026-09-08" })] });
    expect(auf(f).gruppen[0].posten[0]).toMatchObject({ datum: HEUTE, ueberfaelligSeit: "2026-09-08" });
  });

  describe("Verträge und Budgets", () => {
    it("ändert sich nicht, wenn die Rate in der Budgetkategorie gebucht wird", async () => {
      const basis = { regeln: [regel({ kategorieId: "a", startdatum: HEUTE })], budgets: [budget()] };
      const vorher = auf(await laden(basis));
      const nachher = auf(await laden({ ...basis, buchungen: [buchung({ betrag: -70000 })], zuordnung: { x1: "v1" } }));
      expect(vorher.frei).toBe(100000);
      expect(nachher.frei).toBe(100000);
      expect(nachher.gruppen.map((g) => g.art)).toEqual(["budgets"]);
    });

    it("ändert sich ebenso wenig, wenn die Kategorie ein Budget mit Übertrag hat", async () => {
      const basis = { regeln: [regel({ kategorieId: "a", startdatum: HEUTE })], budgets: [budget({ art: "uebertrag" })] };
      const nachher = await laden({ ...basis, buchungen: [buchung({ betrag: -70000 })], zuordnung: { x1: "v1" } });
      expect(auf(await laden(basis)).frei).toBe(100000);
      expect(auf(nachher).frei).toBe(100000);
    });

    it("ändert sich nicht, wenn aus dem Budget etwas ausgegeben wird", async () => {
      const f = await laden({ budgets: [budget()], buchungen: [buchung()] });
      expect(auf(f)).toMatchObject({ stand: 190000, frei: 170000 });
    });

    it("zählt ein überzogenes Budget mit 0 offen", async () => {
      const k = auf(await laden({ budgets: [budget()], buchungen: [buchung({ betrag: -45000 })] }));
      expect(k.frei).toBe(155000);
      expect(k.gruppen).toEqual([]);
    });

    // Der Kauf senkt Stand und Anspruch der Rücklage. Sänke auch der Rest des Dachs, wäre
    // nach der Ausgabe mehr frei als davor.
    it("ändert sich nicht, wenn eine Rücklage unter dem Budget etwas trägt", async () => {
      const basis = { budgets: [budget()], ruecklagen: [ruecklage({ kategorieId: "a1", findetAb: "2026-07-01" })] };
      const f = await laden({ ...basis, buchungen: [buchung({ kategorieId: "a1" })] });
      expect(auf(await laden(basis)).frei).toBe(120000);
      expect(auf(f).frei).toBe(120000);
    });
  });

  describe("Vormerkungen", () => {
    it("zieht eine Vertragsrate einmal ab, gleich ob offen oder vorgemerkt", async () => {
      const f = await laden({
        regeln: [regel()],
        vormerkungen: [vormerkung({ betrag: -71000, datum: "2026-09-18", gegenpartei: "Ahlhorn KG" })],
        erkennungen: [{ vertragId: "v1", merkmale: [{ art: "empfaenger", muster: "Ahlhorn*" }] }],
      });
      expect(auf(f).frei).toBe(129000);
      expect(auf(f).gruppen).toEqual([
        { art: "vertraege", summe: 71000, posten: [{ quelle: "vertrag", id: "v1", bezeichnung: "Ahlhorn", betrag: 71000, datum: "2026-09-18", vorgemerkt: true }] },
      ]);
    });

    it("zieht eine andere für sich ab, INFO nicht, und eine Gutschrift steht nur daneben", async () => {
      const f = await laden({
        vormerkungen: [vormerkung(), vormerkung({ id: "vm2", buchungsstand: "INFO" }), vormerkung({ id: "vm3", betrag: 4000 })],
      });
      expect(auf(f).frei).toBe(190000);
      expect(auf(f).gruppen.map((g) => [g.art, g.summe])).toEqual([["vorgemerkt", 10000]]);
      expect(auf(f).erwartet.map((x) => [x.id, x.betrag, x.vorgemerkt])).toEqual([["vm3", 4000, true]]);
    });
  });

  it("zählt eine erwartete Einnahme nicht mit, nennt sie aber", async () => {
    const f = await laden({ regeln: [regel({ betrag: 150000, charakter: "Ertrag" })] });
    expect(auf(f).frei).toBe(200000);
    expect(auf(f).erwartet).toMatchObject([{ id: "v1", betrag: 150000, datum: "2026-09-20" }]);
    expect(f.summe).toMatchObject({ frei: 200000, erwarteteEinnahmen: 150000 });
  });

  describe("geplante Umbuchungen", () => {
    const ziel = (over: Partial<Zahlungskonto> = {}) => konto({ id: "tg", bezeichnung: "Vorrat", klasse: "ruecklage", saldo: 0, ...over });
    const umbuchung = regel({ bezeichnung: "Umlage", betrag: -20000, charakter: "Umschichtung", gegenkontoId: "tg" });

    it("sind beim abgebenden Konto ein Abzug und beim anderen nur erwartet", async () => {
      const f = await laden({ konten: [konto(), ziel()], regeln: [umbuchung] });
      expect(auf(f).gruppen).toMatchObject([{ art: "umbuchungen", posten: [{ betrag: 20000, gegenkontoId: "tg" }] }]);
      expect(auf(f, "tg")).toMatchObject({ frei: 0, erwartet: [{ betrag: 20000, vonKontoId: "giro" }] });
      expect(f.summe).toMatchObject({ frei: 180000, umbuchungenDazwischen: 0 });
    });

    it("heben sich in der Summe auf, wenn beide Konten darin sind", async () => {
      const f = await laden({ konten: [konto(), ziel({ klasse: "liquide" })], regeln: [umbuchung] });
      expect(f.summe).toMatchObject({ stand: 200000, umbuchungenDazwischen: 20000, frei: 200000, erwarteteEinnahmen: 0 });
    });

    // Das Budget beansprucht 50,00 ab dem Ersten, die Umbuchung dafür läuft erst am 20.
    it("ziehen die Rate auf ein Budget mit Übertrag nicht auf beiden Konten ab", async () => {
      const rate = regel({ betrag: -5000, charakter: "Umschichtung", gegenkontoId: "tg" });
      const topf = budget({ art: "uebertrag", kontoId: "tg", start: "2026-08-01", betraege: [{ abMonat: "2026-08", betrag: 5000 }] });
      const basis = { konten: [konto(), ziel({ klasse: "liquide", saldo: 5000 })], regeln: [rate], budgets: [topf] };
      const vorher = await laden(basis);
      const gebucht = await laden({
        ...basis,
        buchungen: [
          buchung({ id: "ab", betrag: -5000, charakter: "Umschichtung", kategorieId: undefined, datum: "2026-09-20", transferId: "t" }),
          buchung({ id: "an", betrag: 5000, charakter: "Umschichtung", kategorieId: undefined, datum: "2026-09-20", transferId: "t", kontoId: "tg" }),
        ],
        zuordnung: { ab: "v1" },
      }, "2026-09-20");
      expect(auf(vorher, "tg")).toMatchObject({ stand: 5000, unterwegs: 5000, frei: 0 });
      for (const f of [vorher, gebucht]) {
        expect([auf(f).frei, auf(f, "tg").frei, f.summe.frei]).toEqual([195000, 0, 195000]);
      }
    });

    it("rechnen auf ein Budget mit Übertrag höchstens den Betrag dieses Monats an", async () => {
      const topf = budget({ art: "uebertrag", kontoId: "tg", start: "2026-08-01", betraege: [{ abMonat: "2026-08", betrag: 5000 }] });
      // Auch der August fehlt auf dem Konto: das bleibt sichtbar.
      expect(auf(await laden({ konten: [konto(), ziel()], regeln: [umbuchung], budgets: [topf] }), "tg")).toMatchObject({ unterwegs: 5000, frei: -5000 });
    });
  });

  it("nennt, was kein geführtes Konto hat, statt es wegzulassen", async () => {
    const f = await laden({
      konten: [konto(), konto({ id: "alt", aktiv: false })],
      budgets: [budget({ kontoId: undefined }), budget({ id: "b2", kategorieId: "b", kontoId: undefined, art: "uebertrag" })],
      ruecklagen: [ruecklage({ kontoId: "alt" }), ruecklage({ id: "r2", bezeichnung: "Wremen", kontoId: undefined })],
      regeln: [regel({ kontoId: undefined })],
    });
    expect(f.konten.map((k) => k.kontoId)).toEqual(["giro"]);
    expect(auf(f).frei).toBe(200000);
    expect(f.ohneKonto.map((p) => [p.art, p.bezeichnung, p.betrag])).toEqual([
      ["budgets", "Rubrik A", 30000],
      ["zurueckgelegt", "Rubrik B", 30000],
      ["zurueckgelegt", "Tostrup", 50000],
      ["zurueckgelegt", "Wremen", 50000],
      ["vertraege", "Ahlhorn", 70000],
    ]);
  });

  it("summiert nur liquide, geführte Konten", async () => {
    const f = await laden({ konten: [konto(), konto({ id: "bar", saldo: 3000 }), konto({ id: "vs", klasse: "vorsorge" }), konto({ id: "alt", aktiv: false })] });
    expect(f.konten).toHaveLength(3);
    expect(f.summe).toMatchObject({ stand: 203000, frei: 203000 });
  });

  // Ohne Zurückgelegtes und ohne Eingänge fragen beide dasselbe: was am Monatsende da ist,
  // wenn alles Erwartete abgegangen ist.
  it("trifft den Stand der Liquiditätsvorschau am Monatsende", async () => {
    const b = {
      regeln: [regel(), regel({ id: "v2", vertragId: "v2", startdatum: "2026-09-07", betrag: -4000 })],
      budgets: [budget({ betraege: [{ abMonat: "2026-09", betrag: 31000 }] })],
      buchungen: [buchung()],
      vormerkungen: [vormerkung({ betrag: -2500 })],
    };
    const [v] = liquiditaetsvorschau({
      ...b,
      konten: [konto()],
      budgetsicht: { buchungen: b.buchungen, kategorien: KATEGORIEN, budgets: b.budgets, vertragsBuchungen: new Set() },
      heute: HEUTE,
      tage: 20,
    });
    const ende = v.tage[v.tage.length - 1];
    expect(ende.datum).toBe("2026-09-30");
    expect(auf(await laden(b)).frei).toBe(ende.erwartet);
  });
});

describe("Eine Vertragsrate, auf morgen gebucht", () => {
  it("steckt schon im Kontostand und wird kein zweites Mal abgezogen", async () => {
    const offen = await laden({ regeln: [regel()] });
    const gebucht = await laden({ regeln: [regel()], buchungen: [buchung({ id: "b", datum: "2026-09-11", betrag: -70000 })], zuordnung: { b: "v1" } });
    expect(offen.konten[0]).toMatchObject({ stand: 200000, frei: 130000 });
    expect(gebucht.konten[0]).toMatchObject({ stand: 130000, frei: 130000, gruppen: [] });
  });
});
