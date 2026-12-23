// „Zuletzt gebucht" und „Kommt noch": was wohin gehört, und dass nichts doppelt steht.
// Alle Werte erfunden.

import { describe, expect, it } from "vitest";
import type { IstBuchung, Vormerkung, Zahlungskonto, Zahlungsregel } from "../core";
import { kommtNochAus, zuletztGebucht, type Kommtbestand } from "./kommtNoch";

const HEUTE = "2026-09-10";
const konto = (id: string, bezeichnung: string, over: Partial<Zahlungskonto> = {}): Zahlungskonto => ({
  id, bezeichnung, typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0, ...over,
});
const KONTEN = [konto("giro", "Alltag"), konto("spar", "Polster", { klasse: "sparen", iban: "DE00SPAR" })];
const buchung = (id: string, datum: string, betrag: number, over: Partial<IstBuchung> = {}): IstBuchung => ({
  id, datum, betrag, kontoId: "giro", charakter: "Aufwand", quelle: "import", notiz: `Name ${id}`, ...over,
});
const regel = (over: Partial<Zahlungsregel> = {}): Zahlungsregel => ({
  id: "v1", vertragId: "v1", bezeichnung: "Ahlhorn", betrag: -7000, rhythmus: "monatlich", startdatum: "2026-01-20", charakter: "Aufwand", kontoId: "giro", ...over,
});
const vormerkung = (betrag: number, over: Partial<Vormerkung> = {}): Vormerkung => ({
  id: `vm${betrag}`, zahlungskontoId: "giro", datum: "2026-09-11", betrag, waehrung: "EUR", gegenpartei: "Brokdorf", verwendungszweck: "", erfasstAm: HEUTE, ...over,
});
const bestand = (over: Partial<Kommtbestand> = {}): Kommtbestand => ({ konten: KONTEN, buchungen: [], regeln: [], ...over });
const kommt = (over: Partial<Kommtbestand>, heute = HEUTE) => kommtNochAus(bestand(over), new Map(), heute);

const beine = (datum: string): IstBuchung[] => [
  buchung("ab", datum, -30000, { charakter: "Umschichtung", transferId: "t", gegenkontoId: "spar" }),
  buchung("an", datum, 30000, { charakter: "Umschichtung", transferId: "t", gegenkontoId: "giro", kontoId: "spar" }),
];

describe("Zuletzt gebucht", () => {
  const zuletzt = (buchungen: IstBuchung[]) => zuletztGebucht(bestand({ buchungen }), new Map(), HEUTE);

  it("die jüngsten fünf über alle Konten, neueste zuerst; was nach heute liegt, fehlt", () => {
    const buchungen = [1, 2, 3, 4, 5, 6, 10, 11].map((t) => buchung(`t${t}`, `2026-09-${String(t).padStart(2, "0")}`, -100 * t, t === 6 ? { kontoId: "spar" } : {}));
    const zeilen = zuletzt([...buchungen, buchung("spaeter-gebucht", HEUTE, -1)]);
    expect(zeilen.map((z) => z.id)).toEqual(["spaeter-gebucht", "t10", "t6", "t5", "t4"]);
    expect(zeilen[2]).toEqual({ id: "t6", datum: "2026-09-06", name: "Name t6", kontoName: "Polster", betrag: -600 });
  });

  it("eine Umbuchung ist eine Zeile ohne Vorzeichen, auch wenn nur das ankommende Bein erfasst ist", () => {
    const erwartet = { datum: "2026-09-08", kontoName: "Alltag", nach: "Polster", betrag: 30000 };
    expect(zuletzt(beine("2026-09-08"))).toEqual([{ ...erwartet, id: "ab", name: "Name ab" }]);
    expect(zuletzt([beine("2026-09-08")[1]])).toEqual([{ ...erwartet, id: "an", name: "Name an" }]);
  });
});

describe("Kommt noch", () => {
  it("nach Tag, das Überfällige zuerst; Abgänge und Eingänge getrennt, je Monat", () => {
    const k = kommt({
      regeln: [
        regel(),
        regel({ id: "heute", vertragId: "heute", bezeichnung: "Aalborn", betrag: -100, startdatum: "2026-01-10" }),
        regel({ id: "alt", vertragId: "alt", bezeichnung: "Zellwick", betrag: -500, startdatum: "2026-01-05" }),
        regel({ id: "g", vertragId: "g", bezeichnung: "Varnholt", betrag: 90000, startdatum: "2026-09-28", charakter: "Ertrag" }),
      ],
      buchungen: [],
    });
    expect(k.zeilen.slice(0, 4).map((z) => [z.name, z.datum, z.ueberfaelligSeit])).toEqual([
      ["Zellwick", HEUTE, "2026-09-05"],
      ["Aalborn", HEUTE, undefined],
      ["Ahlhorn", "2026-09-20", undefined],
      ["Varnholt", "2026-09-28", undefined],
    ]);
    expect(k.monate).toEqual([
      { bis: "2026-09-30", anzahl: 4, abgaenge: -7600, eingaenge: 90000, umbuchungen: 0 },
      { bis: "2026-10-31", anzahl: 4, abgaenge: -7600, eingaenge: 90000, umbuchungen: 0 },
    ]);
    expect(new Set(k.zeilen.map((z) => z.id)).size).toBe(8);
  });

  it("eine vorausdatierte Buchung steht einmal da: nicht noch einmal als Rate ihres Vertrags", () => {
    const k = kommt({ regeln: [regel()], buchungen: [buchung("b", "2026-09-20", -7100)], vertragJeBuchung: new Map([["b", "v1"]]) });
    expect(k.zeilen.slice(0, k.monate[0].anzahl)).toEqual([{ id: "b", buchungId: "b", datum: "2026-09-20", name: "Name b", kontoName: "Alltag", betrag: -7100 }]);
    expect(k.monate[0].abgaenge).toBe(-7100);
  });

  it("Vorgemerktes trägt Tag und Betrag der Bank; zwei namenlose bleiben zwei Zeilen", () => {
    const k = kommt({ vormerkungen: [vormerkung(-400), vormerkung(-500), vormerkung(250), vormerkung(-9, { buchungsstand: "INFO" })] });
    expect(k.zeilen).toHaveLength(3);
    expect(new Set(k.zeilen.map((z) => z.id)).size).toBe(3);
    expect(k.zeilen.every((z) => z.vorgemerkt && z.datum === "2026-09-11" && z.name === "Brokdorf")).toBe(true);
    expect(k.monate[0]).toMatchObject({ abgaenge: -900, eingaenge: 250 });
  });

  it("Umbuchungen stehen einmal da und zählen in keine Summe: geplant, vorgemerkt an beiden Enden, vorausdatiert", () => {
    const geplant = kommt({ regeln: [regel({ charakter: "Umschichtung", gegenkontoId: "spar" })] });
    expect(geplant.zeilen[0]).toMatchObject({ kontoName: "Alltag", nach: "Polster", betrag: 7000 });
    const giroMitIban = [{ ...KONTEN[0], iban: "DE00GIRO" }, KONTEN[1]];
    const vorgemerkt = kommt({
      konten: giroMitIban,
      vormerkungen: [vormerkung(-800, { gegenparteiIban: "DE00SPAR" }), vormerkung(800, { zahlungskontoId: "spar", gegenparteiIban: "DE00GIRO" })],
    });
    expect(vorgemerkt.zeilen).toHaveLength(1);
    const voraus = kommt({ buchungen: beine("2026-09-15") });
    expect(voraus.zeilen).toMatchObject([{ buchungId: "ab", nach: "Polster", betrag: 30000 }]);
    for (const k of [geplant, vorgemerkt, voraus]) expect(k.monate[0]).toMatchObject({ anzahl: 1, abgaenge: 0, eingaenge: 0, umbuchungen: 1 });
  });

  it("am Monatsletzten gehört nur noch heute zum Monat, und der nächste ist ganz da", () => {
    const k = kommt({ regeln: [regel({ startdatum: "2025-01-31" })] }, "2026-01-31");
    expect(k.monate.map((m) => [m.bis, m.anzahl])).toEqual([["2026-01-31", 1], ["2026-02-28", 1]]);
    expect(k.zeilen.map((z) => z.datum)).toEqual(["2026-01-31", "2026-02-28"]);
  });
});
