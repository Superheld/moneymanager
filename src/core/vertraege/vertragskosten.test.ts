// Was die Verträge kosten: was abging, was noch abgeht, und dass nichts doppelt steht.
// Alle Werte erfunden.

import { describe, expect, it } from "vitest";
import type { Zahlungsregel } from "../basis/zahlungsregel";
import type { Zahlungskonto } from "../konten/konto";
import { ersteZahlungFuer, naechsterTermin, vertragskosten, type Kosteneingabe } from "./vertragskosten";

const HEUTE = "2026-06-13";
const KONTO: Zahlungskonto = { id: "k1", bezeichnung: "Alltag", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0 };
const regel = (over: Partial<Zahlungsregel> = {}): Zahlungsregel => ({
  id: "v1", vertragId: "v1", bezeichnung: "Ohlert", betrag: -70000, rhythmus: "monatlich", startdatum: "2026-01-15", charakter: "Aufwand", kontoId: "k1", ...over,
});
type Buchung = Kosteneingabe["buchungen"][number];
const buchung = (id: string, datum: string, betrag: number, charakter: Buchung["charakter"] = "Aufwand"): Buchung => ({ id, datum, betrag, charakter });

/** `zuordnung`: Buchung → Vertrag. */
const kosten = (over: Partial<Kosteneingabe>, zuordnung: Record<string, string> = {}, von = "2026-06-01", bis = "2026-06-30") =>
  vertragskosten({ konten: [KONTO], regeln: [regel()], buchungen: [], vertragJeBuchung: new Map(Object.entries(zuordnung)), heute: HEUTE, ...over }, von, bis);

describe("vertragskosten", () => {
  it("eine Rate, auf morgen gebucht, geht heute noch ab und ist morgen abgegangen, nie beides", () => {
    const am = (heute: string) => kosten({ heute, buchungen: [buchung("b", "2026-06-14", -70000)] }, { b: "v1" });
    expect(am("2026-06-13")).toEqual([{ id: "b", vertragId: "v1", datum: "2026-06-14", kosten: 70000, offen: true }]);
    expect(am("2026-06-14")).toEqual([{ id: "b", vertragId: "v1", datum: "2026-06-14", kosten: 70000, offen: false }]);
  });

  it("nennt die überfällige heute und die nächste an ihrem Tag, beide mit eigener Kennung", () => {
    const zeilen = kosten({ regeln: [regel({ startdatum: "2026-01-31" })], heute: "2026-06-02" });
    expect(zeilen.map((z) => [z.datum, z.ueberfaelligSeit, z.offen])).toEqual([["2026-06-02", "2026-05-31", true], ["2026-06-30", undefined, true]]);
    expect(new Set(zeilen.map((z) => z.id)).size).toBe(2);
  });

  it("eine Erstattung senkt die Summe, erledigt aber keine Rate", () => {
    expect(kosten({ buchungen: [buchung("z", "2026-06-10", 500)] }, { z: "v1" }).map((z) => z.kosten)).toEqual([-500, 70000]);
  });

  it("zählt keine Einnahme, keine Umbuchung und keine Buchung ohne Vertrag", () => {
    const regeln = [regel({ betrag: 300000, charakter: "Ertrag" }), regel({ id: "u", vertragId: "u", charakter: "Umschichtung", gegenkontoId: "k2" })];
    const buchungen = [buchung("g", "2026-06-02", 300000, "Ertrag"), buchung("t", "2026-06-02", -100, "Umschichtung"), buchung("x", "2026-06-02", -100)];
    expect(kosten({ regeln, buchungen }, { g: "v1", t: "u" })).toEqual([]);
  });

  it("zurück zählt, was gebucht ist, nicht der Plan; ein Jahresbeitrag steht ganz in seinem Monat", () => {
    const e = { regeln: [regel(), regel({ id: "j", vertragId: "j", betrag: -24000, rhythmus: "jaehrlich", startdatum: "2025-09-20" })], buchungen: [buchung("b", "2026-03-15", -65000)] };
    expect(kosten(e, { b: "v1" }, "2026-01-01", "2026-05-31").map((z) => z.kosten)).toEqual([65000]);
    expect(kosten(e, { b: "v1" }, "2026-09-01", "2026-09-30").map((z) => z.kosten)).toEqual([70000, 24000]);
  });

  it("ein Vertrag ohne Betrag zählt mit dem, was für ihn gebucht ist", () => {
    expect(kosten({ regeln: [], buchungen: [buchung("b", "2026-06-02", -900), buchung("g", "2026-06-02", 900, "Ertrag")] }, { b: "alt", g: "alt" }).map((z) => z.id)).toEqual(["b"]);
  });
});

describe("Der nächste Termin im Takt", () => {
  it("überspringt, was schon bezahlt ist, auch wenn es früh kam", () => {
    expect(naechsterTermin(regel(), [], HEUTE)).toBe("2026-06-15");
    expect(naechsterTermin(regel(), [{ datum: "2026-06-12", betrag: -70000 }], HEUTE)).toBe("2026-07-15");
    expect(naechsterTermin(regel({ vertragsende: "2026-06-14" }), [], HEUTE)).toBeNull();
  });

  it("verschiebt den Tag, ohne dem Vertrag seine Vergangenheit zu nehmen", () => {
    expect(ersteZahlungFuer("2026-07-20", "monatlich", "2024-01-15")).toBe("2024-01-20");
    expect(ersteZahlungFuer("2026-09-20", "jaehrlich", "2024-01-15")).toBe("2024-09-20");
    // Vom 28. Februar aus träfe der Takt den 31. nie: der Beginn rückt auf einen Monat, der ihn hat.
    expect(ersteZahlungFuer("2026-07-31", "monatlich", "2026-02-10")).toBe("2026-03-31");
    // Ein Vertrag, der erst später begonnen hätte, beginnt am neuen Tag.
    expect(ersteZahlungFuer("2026-07-20", "monatlich", "2026-12-01")).toBe("2026-07-20");
  });
});
