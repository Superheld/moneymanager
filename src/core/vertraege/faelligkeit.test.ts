// Welche Fälligkeit eine Zahlung begleicht, vor allem nach einem Wechsel des Turnus.
// Alle Werte erfunden.

import { describe, expect, it } from "vitest";
import { addTage, parseIso, toIso } from "../basis/datum";
import type { Zahlungsregel } from "../basis/zahlungsregel";
import { gebuchteFaelligkeiten, naechstgelegeneFaelligkeit } from "./faelligkeit";
import { offeneZahlungen } from "./offeneFaelligkeiten";
import { ersteZahlungFuer } from "./vertragskosten";

const regel = (over: Partial<Zahlungsregel> = {}): Zahlungsregel => ({
  id: "v1",
  vertragId: "v1",
  bezeichnung: "Vertrag",
  betrag: -12000,
  rhythmus: "jaehrlich",
  startdatum: "2026-03-01",
  charakter: "Aufwand",
  kontoId: "k1",
  ...over,
});

const am = (datum: string, betrag = -12000) => ({ datum, betrag });
const erledigt = (r: Zahlungsregel, datum: string) => [...gebuchteFaelligkeiten(r, [am(datum, r.betrag)])];

describe("Nach einem Wechsel des Turnus", () => {
  const naechste = (r: Zahlungsregel, zahlungen: { datum: string; betrag: number }[], heute: string) =>
    offeneZahlungen({
      konten: [{ id: "k1", bezeichnung: "Alltag", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0 }],
      regeln: [r],
      buchungen: zahlungen.map((z, i) => ({ id: `z${i}`, ...z })),
      vertragJeBuchung: new Map(zahlungen.map((_, i) => [`z${i}`, "v1"])),
      heute,
    }).naechste.get("v1")?.datum;

  it("monatlich auf jährlich: die letzte Monatsrate begleicht nicht die nächste Jahresrate", () => {
    const jaehrlich = regel({ startdatum: ersteZahlungFuer("2027-03-01", "jaehrlich", "2025-01-01") });
    const raten = ["2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01"].map((d) => am(d, -1000));
    expect(naechste(jaehrlich, raten, "2026-11-10")).toBe("2027-03-01");
  });

  it("jährlich auf monatlich: die Jahresrate begleicht nur ihren eigenen Monat", () => {
    const monatlich = regel({ betrag: -1000, rhythmus: "monatlich", startdatum: ersteZahlungFuer("2026-07-01", "monatlich", "2025-03-01") });
    expect(naechste(monatlich, [am("2026-06-01")], "2026-06-10")).toBe("2026-07-01");
  });
});

describe("gebuchteFaelligkeiten", () => {
  it("eine Jahresrate darf einige Wochen früher kommen", () => {
    expect(erledigt(regel(), "2027-02-24")).toEqual(["2027-03-01"]);
    expect(erledigt(regel(), "2027-01-20")).toEqual(["2027-03-01"]);
  });

  it("weiter voraus begleicht sie nichts, auch nicht im halbjährlichen Takt", () => {
    expect(erledigt(regel(), "2026-12-20")).toEqual([]);
    expect(erledigt(regel({ rhythmus: "halbjaehrlich" }), "2026-06-20")).toEqual([]);
  });

  it("eine verspätete Jahresrate begleicht weiter die Fälligkeit davor", () => {
    expect(erledigt(regel(), "2026-07-15")).toEqual(["2026-03-01"]);
  });

  it("monatlich und vierteljährlich begleicht jede Zahlung die nächstgelegene Fälligkeit", () => {
    for (const rhythmus of ["monatlich", "quartalsweise"] as const) {
      // Der 1. und der 31.: beide Längen eines Vierteljahrs und die gekürzten Monate.
      for (const startdatum of ["2026-01-01", "2026-01-31"]) {
        const r = regel({ rhythmus, startdatum });
        for (let i = 0; i < 800; i++) {
          const tag = toIso(addTage(parseIso("2025-06-01"), i));
          expect(erledigt(r, tag)).toEqual([naechstgelegeneFaelligkeit(r, tag, true).faelligkeit]);
        }
      }
    }
  });
});
