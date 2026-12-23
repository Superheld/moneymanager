// Welche Fälligkeit eine Zahlung begleicht, vor allem nach einem Wechsel des Turnus.
// Alle Werte erfunden.

import { describe, expect, it } from "vitest";
import { addTage, parseIso, toIso } from "../basis/datum";
import type { Zahlungsregel } from "../basis/zahlungsregel";
import { gebuchteFaelligkeiten, naechstgelegeneFaelligkeit } from "./faelligkeit";
import { offeneZahlungen } from "./offeneFaelligkeiten";
import { ersteZahlungFuer, turnusSeitFuer } from "./vertragskosten";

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

describe("Mit dem Tag des Wechsels", () => {
  /** Monatlich seit Januar 2026, an `heute` umgestellt auf `rhythmus` mit dieser nächsten Zahlung. */
  const umgestellt = (rhythmus: Zahlungsregel["rhythmus"], naechste: string, heute: string) =>
    regel({ rhythmus, startdatum: ersteZahlungFuer(naechste, rhythmus, "2026-01-01"), turnusSeit: turnusSeitFuer({ rhythmus: "monatlich" }, rhythmus, heute, naechste) });

  it("letzte Monatsrate am 01.12., erste Jahresrate am 01.01.: sie bleibt offen, auch am selben Tag umgestellt", () => {
    for (const heute of ["2026-12-01", "2026-12-10"]) {
      const r = umgestellt("jaehrlich", "2027-01-01", heute);
      expect(erledigt(r, "2026-12-01"), heute).toEqual([]);
      // Die Jahresrate selbst darf weiter ein paar Tage früher kommen.
      expect(erledigt(r, "2026-12-29"), heute).toEqual(["2027-01-01"]);
    }
  });

  it("dasselbe monatlich auf vierteljährlich", () => {
    const r = umgestellt("quartalsweise", "2027-01-01", "2026-12-05");
    expect(erledigt(r, "2026-12-01")).toEqual([]);
    expect(erledigt(r, "2026-12-29")).toEqual(["2027-01-01"]);
  });

  it("ohne den Tag gilt im Bestand, was vorher galt", () => {
    const r = umgestellt("jaehrlich", "2027-01-01", "2026-12-10");
    expect(erledigt({ ...r, turnusSeit: undefined }, "2026-12-01")).toEqual(["2027-01-01"]);
  });

  it("erst umgestellt, als die erste Jahresrate schon gebucht war: sie begleicht ihren Termin", () => {
    // Ob jemand den vergangenen Termin nennt, den nächsten oder gar keinen (die alte Maske).
    for (const naechste of ["2027-01-01", "2028-01-01"]) {
      expect(erledigt(umgestellt("jaehrlich", naechste, "2027-01-05"), "2027-01-01"), naechste).toEqual(["2027-01-01"]);
    }
    const alteMaske = regel({ startdatum: "2026-01-01", turnusSeit: turnusSeitFuer({ rhythmus: "monatlich" }, "jaehrlich", "2027-01-05") });
    expect(erledigt(alteMaske, "2027-01-01")).toEqual(["2027-01-01"]);
  });

  it("früh gebucht und übersprungen: die Jahresrate vom 10. gilt als bezahlt, wenn die nächste ein Jahr später eingetragen ist", () => {
    const r = umgestellt("jaehrlich", "2028-01-10", "2027-01-05");
    expect(r.turnusSeit).toBe("2027-01-10");
    expect(erledigt(r, "2027-01-03")).toEqual(["2027-01-10"]);
    // Nennt jemand den 10. selbst, ist er noch offen.
    expect(erledigt(umgestellt("jaehrlich", "2027-01-10", "2027-01-05"), "2027-01-03")).toEqual([]);
  });

  it("jährlich auf monatlich: die eben gebuchte Jahresrate bezahlt nicht den ersten Monat", () => {
    const r = regel({ rhythmus: "monatlich", startdatum: "2026-07-01", turnusSeit: turnusSeitFuer({ rhythmus: "jaehrlich" }, "monatlich", "2026-06-22", "2026-07-01") });
    expect(erledigt(r, "2026-06-20")).toEqual([]);
  });

  it("ohne anderen Turnus und ohne den heutigen Tag bleibt, was dastand", () => {
    const bisher = { rhythmus: "jaehrlich", turnusSeit: "2026-02-01" } as const;
    expect(turnusSeitFuer(bisher, "jaehrlich", "2026-06-10", "2026-08-01")).toBe("2026-02-01");
    expect(turnusSeitFuer(bisher, "monatlich", undefined)).toBe("2026-02-01");
    expect(turnusSeitFuer(undefined, "monatlich", "2026-06-10")).toBeUndefined();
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
