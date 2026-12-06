import { describe, expect, it } from "vitest";
import { FachlicherFehler } from "../../application";
import { ALLGEMEINER_FEHLER, dekodieren, fehlerKodieren, kodieren, KodierungsFehler } from "./kodierung";

/** Hin und zurück, durch Text — so wie es über das Netz geht. */
const rundreise = <T>(wert: T): unknown => dekodieren(kodieren(wert));

describe("Kodierung: Rundreise", () => {
  it("lässt gewöhnliches JSON, wie es ist", () => {
    const wert = { a: 1, b: "text", c: [true, false, null], d: { e: -2.5 }, leer: {}, liste: [] };
    expect(kodieren(wert)).toBe(JSON.stringify(wert));
    expect(rundreise(wert)).toStrictEqual(wert);
  });

  it("trägt Map, Set und Date", () => {
    const wert = {
      karte: new Map<string, number>([["a", 1], ["b", 2]]),
      menge: new Set(["x", "y"]),
      tag: new Date("2026-12-06T10:20:30.000Z"),
    };
    const zurueck = rundreise(wert) as typeof wert;
    expect(zurueck).toStrictEqual(wert);
    expect(zurueck.karte).toBeInstanceOf(Map);
    expect(zurueck.menge).toBeInstanceOf(Set);
    expect(zurueck.tag).toBeInstanceOf(Date);
  });

  it("trägt ein ungültiges Datum als ungültiges Datum", () => {
    const zurueck = rundreise(new Date(NaN)) as Date;
    expect(zurueck).toBeInstanceOf(Date);
    expect(Number.isNaN(zurueck.getTime())).toBe(true);
  });

  it("trägt undefined — in Listen, in Objekten, als Wert allein", () => {
    expect(rundreise(undefined)).toBeUndefined();
    // `toStrictEqual` unterscheidet „Schlüssel mit undefined" von „kein Schlüssel".
    expect(rundreise({ a: undefined, b: 1 })).toStrictEqual({ a: undefined, b: 1 });
    expect(rundreise([1, undefined, 3])).toStrictEqual([1, undefined, 3]);
    expect(rundreise([undefined])).toStrictEqual([undefined]);
    // Die Argumentliste eines Aufrufs mit weggelassenem zweiten Argument.
    expect(rundreise(["id", undefined])).toStrictEqual(["id", undefined]);
  });

  it("trägt, was JSON verliert: NaN, Unendlich, minus null, BigInt", () => {
    expect(rundreise(NaN)).toBeNaN();
    expect(rundreise(Infinity)).toBe(Infinity);
    expect(rundreise(-Infinity)).toBe(-Infinity);
    expect(Object.is(rundreise(-0), -0)).toBe(true);
    expect(rundreise(12345678901234567890n)).toBe(12345678901234567890n);
    expect(rundreise(-5n)).toBe(-5n);
  });

  it("trägt Map in Set in Liste, mit Date und undefined darin", () => {
    const innen = new Map<unknown, unknown>([
      ["datum", new Date("2026-01-31T00:00:00.000Z")],
      [new Set([1, 2]), undefined],
      [{ schluessel: 1 }, [new Map([["tief", 1n]])]],
    ]);
    const wert = [1, new Set([innen, "zwei"]), undefined];
    expect(rundreise(wert)).toStrictEqual(wert);
  });

  it("hält die Reihenfolge von Map und Set", () => {
    const karte = new Map([["z", 1], ["a", 2], ["m", 3]]);
    expect([...(rundreise(karte) as Map<string, number>).keys()]).toEqual(["z", "a", "m"]);
  });

  it("nimmt ein Objekt mit dem Tag-Schlüssel ernst, ohne es mit einem Tag zu verwechseln", () => {
    for (const wert of [
      { $mm: "map", e: [["a", 1]] },
      { $mm: "u" },
      { $mm: "unbekannt" },
      { $mm: "objekt", w: { $mm: "map" } },
      { name: "Empfänger", nested: { $mm: "set", e: [] } },
      [{ $mm: 5 }],
    ]) {
      const zurueck = rundreise(wert);
      expect(zurueck, JSON.stringify(wert)).toStrictEqual(wert);
      expect(zurueck).not.toBeInstanceOf(Map);
    }
  });

  it("macht aus einem Schlüssel __proto__ aus dem Netz keinen Prototyp", () => {
    const zurueck = dekodieren('{"__proto__":{"eingeschmuggelt":true},"a":1}') as Record<string, unknown>;
    expect(Object.getPrototypeOf(zurueck)).toBe(Object.prototype);
    expect((zurueck as { eingeschmuggelt?: boolean }).eingeschmuggelt).toBeUndefined();
    expect(Object.keys(zurueck)).toEqual(["__proto__", "a"]);
    expect(({} as { eingeschmuggelt?: boolean }).eingeschmuggelt).toBeUndefined();
  });
});

describe("Kodierung: Grenzen", () => {
  it("weist Funktionen und Symbole ab, statt sie still wegzulassen", () => {
    expect(() => kodieren({ f: () => 1 })).toThrow(KodierungsFehler);
    expect(() => kodieren(Symbol("x"))).toThrow(KodierungsFehler);
  });

  it("weist Objekte mit eigenem Typ ab", () => {
    class Eigen {
      x = 1;
    }
    expect(() => kodieren(new Eigen())).toThrow(KodierungsFehler);
  });

  it("weist unbekannte und kaputte Tags ab", () => {
    for (const text of [
      '{"$mm":"gibtEsNicht"}',
      '{"$mm":"map","e":[[1]]}',
      '{"$mm":"map","e":5}',
      '{"$mm":"set"}',
      '{"$mm":"datum","w":5}',
      '{"$mm":"gross","w":"1e5"}',
      '{"$mm":"zahl","w":"x"}',
      '{"$mm":"objekt","w":[1]}',
      "kein json",
    ]) {
      expect(() => dekodieren(text), text).toThrow(KodierungsFehler);
    }
  });

  it("schützt vor zu tiefer Verschachtelung auf beiden Seiten", () => {
    let tief: unknown = 1;
    for (let i = 0; i < 100; i++) tief = [tief];
    expect(() => kodieren(tief)).toThrow(KodierungsFehler);
    expect(() => dekodieren(`${"[".repeat(100)}1${"]".repeat(100)}`)).toThrow(KodierungsFehler);
  });
});

describe("Kodierung: Fehler", () => {
  it("lässt einen FachlicherFehler als FachlicherFehler ankommen, mit Code und Werten", () => {
    const zurueck = rundreise(new FachlicherFehler("beispiel.code", { n: 3, text: "a" })) as FachlicherFehler;
    expect(zurueck).toBeInstanceOf(FachlicherFehler);
    expect(zurueck.code).toBe("beispiel.code");
    expect(zurueck.werte).toEqual({ n: 3, text: "a" });
    expect(zurueck.message).toBe("beispiel.code");
  });

  it("trägt einen FachlicherFehler ohne Werte", () => {
    const zurueck = dekodieren(fehlerKodieren(new FachlicherFehler("nur.code"))) as FachlicherFehler;
    expect(zurueck).toBeInstanceOf(FachlicherFehler);
    expect(zurueck.werte).toBeUndefined();
  });

  it("macht aus jedem anderen Fehler einen allgemeinen — ohne Text, ohne Stacktrace", () => {
    const geheim = new Error("UNIQUE constraint failed: Kesselmann 42,00");
    const text = fehlerKodieren(geheim);
    expect(text).not.toContain("Kesselmann");
    expect(text).not.toContain("stack");
    const zurueck = dekodieren(text) as Error;
    expect(zurueck).toBeInstanceOf(Error);
    expect(zurueck).not.toBeInstanceOf(FachlicherFehler);
    expect(zurueck.message).toBe(ALLGEMEINER_FEHLER);
    // Auch etwas, das gar kein Fehler ist, verlässt die Leitung nicht mit seinem Inhalt.
    expect(fehlerKodieren("geheimer text")).not.toContain("geheimer");
  });
});
