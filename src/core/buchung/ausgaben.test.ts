import { describe, expect, it } from "vitest";
import type { Kategorie } from "../kategorien/kategorie";
import { ausgabenposten, ausgabenreihen } from "./ausgaben";
import type { IstBuchung } from "./istbuchung";

const kat = (id: string, elternId?: string): Kategorie => ({ id, name: id, elternId, defaultCharakter: "Aufwand" });
// Drei Ebenen: haus > technik > funk.
const BAUM = [kat("haus"), kat("technik", "haus"), kat("funk", "technik"), kat("garten", "haus"), kat("weg")];
const MONATE = ["2026-04", "2026-05"];

let n = 0;
const b = (datum: string, betrag: number, kategorieId?: string, mehr: Partial<IstBuchung> = {}): IstBuchung =>
  ({ id: `b${n++}`, datum, betrag, kontoId: "k", kategorieId, charakter: "Aufwand", quelle: "manuell", ...mehr }) as IstBuchung;
const reihen = (buchungen: IstBuchung[], unter?: string | null) => Object.fromEntries(ausgabenreihen(buchungen, BAUM, MONATE, unter).map((r) => [String(r.kategorieId), r.monate]));

describe("ausgabenreihen", () => {
  const BESTAND = [
    b("2026-04-30", -100, "funk"),
    b("2026-05-01", -200, "technik"),
    b("2026-05-02", -400, "garten"),
    b("2026-05-03", -800, "haus"),
    b("2026-05-04", -1600),
    b("2026-06-01", -9999, "weg"),
  ];

  it("bündelt bis zur Wurzel, und jede Ebene ergibt die Zeile darüber", () => {
    expect(reihen(BESTAND)).toEqual({ haus: [100, 1400], null: [0, 1600] });
    expect(reihen(BESTAND, "haus")).toEqual({ technik: [100, 200], garten: [0, 400], haus: [0, 800] });
    expect(reihen(BESTAND, "technik")).toEqual({ funk: [100, 0], technik: [0, 200] });
    expect(reihen(BESTAND, "funk")).toEqual({ funk: [100, 0] });
    expect(reihen(BESTAND, null)).toEqual({ null: [0, 1600] });
  });

  it("zählt nur Ausgaben: keine Einnahme, keine Umbuchung; eine Erstattung zieht ab", () => {
    expect(
      reihen([
        b("2026-05-01", 5000, undefined, { charakter: "Ertrag" }),
        b("2026-05-01", -5000, "haus", { charakter: "Umschichtung", transferId: "t" }),
        b("2026-05-01", -300, "garten"),
        b("2026-05-09", 450, "garten"),
      ]),
    ).toEqual({ haus: [0, -150] });
  });

  it("teilt eine aufgeteilte Buchung, und eine gelöschte Kategorie ist keine", () => {
    const geteilt = b("2026-05-01", -1000, undefined, { aufteilungen: [{ id: "a", kategorieId: "funk", betrag: -300 }, { id: "b", kategorieId: "garten", betrag: -700 }] as unknown as IstBuchung["aufteilungen"] });
    expect(reihen([geteilt, b("2026-05-01", -50, "gibt-es-nicht")], "haus")).toEqual({ technik: [0, 300], garten: [0, 700] });
    expect(reihen([b("2026-05-01", -50, "gibt-es-nicht")])).toEqual({ null: [0, 50] });
    expect(ausgabenposten([geteilt], BAUM, "2026-05", "technik").map((p) => p.betrag)).toEqual([300]);
    expect(ausgabenposten([geteilt], BAUM, "2026-05", "haus").map((p) => p.betrag)).toEqual([1000]);
    expect(ausgabenposten([geteilt], BAUM, "2026-05", null)).toEqual([]);
  });

  it("bleibt bei einem Kreis im Baum nicht hängen", () => {
    const kreis = [kat("a", "b"), kat("b", "a")];
    expect(ausgabenreihen([b("2026-05-01", -10, "a")], kreis, MONATE)).toEqual([]);
  });
});
