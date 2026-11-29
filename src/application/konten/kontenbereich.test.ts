// Die Konten eines Bereichs — ein zweiter Ort, die Kontoklasse zu setzen, kein zweites Feld.

import { describe, expect, it } from "vitest";
import type { Zahlungskonto } from "../../core";
import type { ZahlungskontoRepository } from "../ports";
import { bereichskonten, bereichskontenSetzen } from "./kontenbereich";

const konto = (id: string, klasse: Zahlungskonto["klasse"], over: Partial<Zahlungskonto> = {}): Zahlungskonto => ({
  id, bezeichnung: id, typ: "Giro", klasse, saldo: 0, inhaberId: "p1", ...over,
} as Zahlungskonto);

function speicher(anfang: Zahlungskonto[]): ZahlungskontoRepository & { stand: () => Zahlungskonto[] } {
  let konten = [...anfang];
  return {
    alle: async () => konten,
    speichern: async (k) => { konten = konten.map((x) => (x.id === k.id ? k : x)); },
    aktivSetzen: async () => {},
    loeschen: async () => {},
    stand: () => konten,
  };
}

describe("bereichskonten", () => {
  it("sagt je Konto, ob der Bereich es benutzt — mit denselben Grenzen wie die Rechnung", () => {
    const k = [konto("Alltag", "liquide"), konto("Polster", "ruecklage"), konto("Alter", "vorsorge"), konto("Fonds", "investment")];
    expect(bereichskonten(k, "ruecklage").filter((x) => x.gehoertDazu).map((x) => x.id)).toEqual(["Polster"]);
    // Vorsorge und Investment sind für die Vorsorge dasselbe (`istVorsorgekonto`).
    expect(bereichskonten(k, "vorsorge").filter((x) => x.gehoertDazu).map((x) => x.id)).toEqual(["Alter", "Fonds"]);
  });

  it("lässt ein stillgelegtes Konto weg", () => {
    expect(bereichskonten([konto("Alt", "ruecklage", { aktiv: false })], "ruecklage")).toEqual([]);
  });
});

describe("bereichskontenSetzen", () => {
  it("gibt einem dazugenommenen Konto die Klasse des Bereichs und nimmt es damit aus der alten", async () => {
    const repo = speicher([konto("Alltag", "liquide"), konto("Polster", "ruecklage")]);
    await bereichskontenSetzen(repo, "ruecklage", ["Alltag", "Polster"]);
    expect(repo.stand().map((k) => k.klasse)).toEqual(["ruecklage", "ruecklage"]);
  });

  it("lässt ein weggenommenes Konto auf liquide fallen", async () => {
    const repo = speicher([konto("Polster", "ruecklage"), konto("Fonds", "investment")]);
    await bereichskontenSetzen(repo, "ruecklage", []);
    expect(repo.stand().map((k) => k.klasse)).toEqual(["liquide", "investment"]);
    // Auch ein Investmentkonto: mit seinem Vorschlag fiele es gleich wieder in die Vorsorge.
    await bereichskontenSetzen(repo, "vorsorge", []);
    expect(repo.stand().map((k) => k.klasse)).toEqual(["liquide", "liquide"]);
  });

  it("benennt ein Investmentkonto nicht um, das in der Vorsorge bleibt", async () => {
    const repo = speicher([konto("Fonds", "investment")]);
    await bereichskontenSetzen(repo, "vorsorge", ["Fonds"]);
    expect(repo.stand()[0].klasse).toBe("investment");
  });

  it("fasst ein stillgelegtes Konto nicht an und weist ein unbekanntes ab", async () => {
    const repo = speicher([konto("Alt", "ruecklage", { aktiv: false })]);
    await bereichskontenSetzen(repo, "ruecklage", []);
    expect(repo.stand()[0].klasse).toBe("ruecklage");
    await expect(bereichskontenSetzen(repo, "ruecklage", ["gibtsnicht"])).rejects.toThrow("konto.fehlt");
  });
});
