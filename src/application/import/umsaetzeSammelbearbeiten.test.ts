// Der Sammelweg über den Entwurfs-Stapel.

import { describe, expect, it } from "vitest";
import type { UmsatzRepository } from "../ports";
import type { Umsatz } from "./umsatz";
import { umsaetzeVerwerfen } from "./umsaetzeSammelbearbeiten";

function umsatz(over: Partial<Umsatz> = {}): Umsatz {
  return {
    id: "u1",
    laufId: "l1",
    zahlungskontoId: "k1",
    buchungstag: "2026-01-05",
    betrag: -655,
    waehrung: "EUR",
    gegenpartei: "Kesselmann",
    verwendungszweck: "Kartenzahlung",
    rohHash: "h1",
    status: "neu",
    ...over,
  };
}

/** Ein Repository, das nur mitschreibt — geprüft wird, WAS gespeichert wurde. */
function repo(): UmsatzRepository & { gespeichert: Umsatz[] } {
  const gespeichert: Umsatz[] = [];
  return {
    gespeichert,
    speichern: async (u) => { gespeichert.push(u); },
    anlegenViele: async () => {},
    anlegen: async () => {},
    belegAnhaengen: async () => {},
    alle: async () => [],
    nachLauf: async () => [],
    offene: async () => [],
    loeschen: async () => {},
  };
}

describe("umsaetzeVerwerfen", () => {
  it("legt alle markierten Zeilen weg, ohne sie zu löschen", async () => {
    const r = repo();
    expect(await umsaetzeVerwerfen(r, [umsatz({ id: "a" }), umsatz({ id: "b" })])).toBe(2);
    expect(r.gespeichert.map((u) => u.status)).toEqual(["verworfen", "verworfen"]);
  });
});
