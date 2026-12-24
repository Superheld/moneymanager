// Die eine Form einer Buchung in einer Liste — und die eine Regel für ihren Namen.

import { describe, expect, it } from "vitest";
import type { Umsatz } from "../import/umsatz";
import { buchungsname } from "./buchungszeile";

const beleg = (felder: Partial<Umsatz>) => ({ gegenpartei: "", verwendungszweck: "", ...felder }) as Umsatz;

describe("buchungsname", () => {
  it("nimmt die eigene Notiz vor dem Empfänger", () => {
    expect(buchungsname("Wocheneinkauf", beleg({ gegenpartei: "Talmer Markt" }))).toBe("Wocheneinkauf");
  });

  it("fällt ohne Notiz auf den Empfänger zurück", () => {
    expect(buchungsname(undefined, beleg({ gegenpartei: "Talmer Markt" }))).toBe("Talmer Markt");
  });

  it("nimmt den Verwendungszweck, wenn die Bank keinen Empfänger liefert", () => {
    expect(buchungsname("", beleg({ verwendungszweck: "Beleg 4711" }))).toBe("Beleg 4711");
  });

  it("bleibt leer, wenn nichts da ist — die Kategorie ist kein Name", () => {
    expect(buchungsname(undefined, undefined)).toBe("");
  });
});

