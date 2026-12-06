import { describe, expect, it } from "vitest";
import type { Abrufadapter, Abrufsitzung, Bankkonto, Bankprofil, Bankzugang } from "./abrufPort";
import type { BankzugangRepository } from "./bankzugangPort";
import { bankzugangPruefen } from "./bankzugangPruefen";

const zugang: Bankzugang = { id: "z1", bezeichnung: "Probe", art: "fints", url: "https://x.invalid/f", blz: "99999900", benutzer: "u" };
const profil: Bankprofil = { standAm: "2026-12-06", tanVerfahren: [], vorfaelle: [], kontoVorfaelle: {} };
const konto = (schluessel: string): Bankkonto => ({
  nummer: schluessel, schluessel, bezeichnung: `Konto ${schluessel}`, kannSaldo: true, kannUmsaetze: true, kannDepot: false,
});

function adapterMit(sitzung: Partial<Abrufsitzung>, beiAnmelden?: (pin: string) => void): Abrufadapter {
  return {
    id: "fake",
    name: "Fake",
    async anmelden(_z, pin) {
      beiAnmelden?.(pin);
      return {
        konten: [],
        bankparameter: () => "{\"bpd\":1}",
        hinweise: ["0020 ok"],
        bankNachrichten: ["Hallo"],
        tanVerfahren: "Probe-TAN",
        profil,
        saldo: async () => null,
        umsaetze: async () => { throw new Error("nicht gebraucht"); },
        depot: async () => null,
        ...sitzung,
      } as Abrufsitzung;
    },
  };
}

function ablage() {
  const gespeichert: Bankzugang[] = [];
  const repo: BankzugangRepository = { alle: async () => gespeichert, speichern: async (z) => void gespeichert.push(z), loeschen: async () => undefined };
  return { repo, gespeichert };
}

describe("bankzugangPruefen", () => {
  it("meldet an, speichert Bankparameter und Profil und liefert Konten, Salden und Hinweise", async () => {
    const { repo, gespeichert } = ablage();
    let pinGesehen = "";
    const adapter = adapterMit(
      { konten: [konto("a"), konto("b")], saldo: async (k) => (k.schluessel === "a" ? { betrag: 1234, datum: "2026-12-06", waehrung: "EUR" } : null) },
      (p) => (pinGesehen = p),
    );
    const erg = await bankzugangPruefen(zugang, "4711", async () => undefined, { adapter, zugangRepo: repo });
    expect(pinGesehen).toBe("4711");
    expect(gespeichert).toHaveLength(1);
    expect(gespeichert[0]!.bankparameter).toBe("{\"bpd\":1}");
    expect(JSON.parse(gespeichert[0]!.profil!)).toEqual(profil);
    expect(erg.konten.map((k) => k.schluessel)).toEqual(["a", "b"]);
    expect(erg.salden).toEqual({ a: 1234 });
    expect(erg.hinweise).toEqual(["0020 ok"]);
    expect(erg.bankNachrichten).toEqual(["Hallo"]);
    expect(erg.tanVerfahren).toBe("Probe-TAN");
  });

  it("ein abgelehnter Saldo kippt die Prüfung nicht", async () => {
    const { repo } = ablage();
    const adapter = adapterMit({ konten: [konto("a"), konto("b")], saldo: async (k) => { if (k.schluessel === "a") throw new Error("abgelehnt"); return { betrag: 5, datum: "2026-12-06", waehrung: "EUR" }; } });
    const erg = await bankzugangPruefen(zugang, "1", async () => undefined, { adapter, zugangRepo: repo });
    expect(erg.salden).toEqual({ b: 5 });
  });

  it("die Antwort trägt weder die PIN noch den Zugang", async () => {
    const { repo } = ablage();
    const erg = await bankzugangPruefen({ ...zugang, token: "geheim-ausweis" }, "pin-geheim", async () => undefined, { adapter: adapterMit({}), zugangRepo: repo });
    const text = JSON.stringify(erg);
    expect(text).not.toContain("pin-geheim");
    expect(text).not.toContain("geheim-ausweis");
  });

  it("ein Fehler der Anmeldung geht weiter, und nichts wird gespeichert", async () => {
    const { repo, gespeichert } = ablage();
    const adapter: Abrufadapter = { id: "x", name: "x", anmelden: async () => { throw new Error("9931 PIN falsch"); } };
    await expect(bankzugangPruefen(zugang, "0", async () => undefined, { adapter, zugangRepo: repo })).rejects.toThrow("9931");
    expect(gespeichert).toEqual([]);
  });
});
