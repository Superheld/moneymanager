// Die Listen der Leitung gegen die Wirklichkeit: jeder Export von `dienste.ts` steht in
// genau einer von beiden. Das ist der Wächter dafür, dass ein neuer Use-Case nie still über
// die Leitung erreichbar wird.

import { describe, expect, it } from "vitest";
import * as dienste from "../dienste";
import { AUSGESCHLOSSEN, ERLAUBT, istAusgeschlossen, istErlaubt } from "./aufrufe";
import { angenommeneVersionen, LEITUNG_VERSION } from "./version";

const EXPORTE = Object.keys(dienste);

describe("Aufrufe der Leitung", () => {
  it("sieht überhaupt etwas — dienste.ts trägt Exporte, und es sind Funktionen", () => {
    expect(EXPORTE.length).toBeGreaterThan(50);
    expect(Object.values(dienste).every((w) => typeof w === "function")).toBe(true);
  });

  it("jeder Export steht in ERLAUBT oder in AUSGESCHLOSSEN", () => {
    const frei = EXPORTE.filter((n) => !ERLAUBT.includes(n) && !(n in AUSGESCHLOSSEN));
    expect(frei, "diese Aufrufe sind weder erlaubt noch mit Grund ausgeschlossen").toEqual([]);
  });

  it("kein Export steht in beiden", () => {
    expect(ERLAUBT.filter((n) => n in AUSGESCHLOSSEN)).toEqual([]);
  });

  it("jeder Eintrag zeigt auf einen Export", () => {
    expect(ERLAUBT.filter((n) => !EXPORTE.includes(n))).toEqual([]);
    expect(Object.keys(AUSGESCHLOSSEN).filter((n) => !EXPORTE.includes(n))).toEqual([]);
  });

  it("keine Doppelten in ERLAUBT", () => {
    expect(new Set(ERLAUBT).size).toBe(ERLAUBT.length);
  });

  it("jeder Ausschluss nennt einen Grund", () => {
    for (const [name, grund] of Object.entries(AUSGESCHLOSSEN)) {
      expect(grund.length, name).toBeGreaterThan(20);
    }
  });

  it("die Fragen istErlaubt und istAusgeschlossen kennen keine Namen aus dem Prototyp", () => {
    for (const name of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
      expect(istErlaubt(name), name).toBe(false);
      expect(istAusgeschlossen(name), name).toBe(false);
    }
  });

  it("was gebraucht wird, um zu lesen und zu schreiben, ist erlaubt; was an Tauri hängt, nicht", () => {
    for (const n of ["uebersichtsstand", "budgetsstand", "kontostand", "ruecklagenseite", "vertragsstand", "buchungErfassen"]) {
      expect(istErlaubt(n), n).toBe(true);
    }
    for (const n of ["bankAbrufen", "zugangCodeZeigen", "konfigurationExport", "aktualisierungInstallieren"]) {
      expect(istAusgeschlossen(n), n).toBe(true);
    }
  });
});

describe("Version der Leitung", () => {
  it("ist eine ganze Zahl ab 1, und der Server versteht seine eigene und die vorige", () => {
    expect(Number.isInteger(LEITUNG_VERSION) && LEITUNG_VERSION >= 1).toBe(true);
    expect(angenommeneVersionen(12)).toEqual([12, 11]);
    expect(angenommeneVersionen(13)).toEqual([13, 12]);
    // Die erste Version hat keine vorige.
    expect(angenommeneVersionen(1)).toEqual([1]);
  });

  it("Version 2 bis 11 und 14 nehmen die vorige NICHT an — die Ausnahmen, je mit Grund in version.ts", () => {
    expect(angenommeneVersionen(2)).toEqual([2]);
    expect(angenommeneVersionen(3)).toEqual([3]);
    expect(angenommeneVersionen(4)).toEqual([4]);
    expect(angenommeneVersionen(5)).toEqual([5]);
    expect(angenommeneVersionen(6)).toEqual([6]);
    expect(angenommeneVersionen(7)).toEqual([7]);
    expect(angenommeneVersionen(8)).toEqual([8]);
    expect(angenommeneVersionen(9)).toEqual([9]);
    expect(angenommeneVersionen(10)).toEqual([10]);
    expect(angenommeneVersionen(11)).toEqual([11]);
    expect(angenommeneVersionen(14)).toEqual([14]);
    // Eine Ausnahme gilt nur für sich: die nächste versteht wieder ihre vorige (oben, mit 12).
    expect(angenommeneVersionen(15)).toEqual([15, 14]);
  });
});
