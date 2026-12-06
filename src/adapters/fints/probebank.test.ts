import { describe, expect, it } from "vitest";
import { ibanGueltig } from "../../core";
import type { Bankzugang, TanHerausforderung } from "../../application/fints/abrufPort";
import { PROBEBANK_BLZ, PROBEBANK_URL, PROBE_TAN, probeIban, probebank } from "./probebank";

const zugang: Bankzugang = { id: "z", bezeichnung: "Probe", art: "fints", url: PROBEBANK_URL, blz: PROBEBANK_BLZ, benutzer: "probe" };

describe("Probebank", () => {
  it("die IBANs sind gültig und tragen eine Bankleitzahl, die es nicht gibt", async () => {
    const sitzung = await probebank({ decoupledMs: 1 }).anmelden(zugang, "1", async () => undefined);
    expect(sitzung.konten).toHaveLength(2);
    for (const k of sitzung.konten) {
      expect(ibanGueltig(k.iban!), k.iban).toBe(true);
      expect(k.iban!.slice(4, 10)).toBe("999999");
    }
    expect(probeIban("99999900", "1000001")).toBe(sitzung.konten[0]!.iban);
  });

  it("fragt beim Anmelden decoupled und zieht die Anzeige danach zurück", async () => {
    const fragen: { h: TanHerausforderung; zurueck: AbortSignal | undefined }[] = [];
    await probebank({ decoupledMs: 5 }).anmelden(zugang, "1", async (h, z) => {
      fragen.push({ h, zurueck: z });
      return undefined;
    });
    expect(fragen).toHaveLength(1);
    expect(fragen[0]!.h.decoupled).toBe(true);
    expect(fragen[0]!.zurueck?.aborted).toBe(true);
  });

  it("verlangt beim Umsatzabruf EINMAL die TAN, die in der Frage steht", async () => {
    let gefragt = 0;
    const sitzung = await probebank({ decoupledMs: 1 }).anmelden(zugang, "1", async (h) => {
      if (h.decoupled) return undefined;
      gefragt++;
      expect(h.text).toContain(PROBE_TAN);
      return PROBE_TAN;
    });
    const a = await sitzung.umsaetze(sitzung.konten[0]!, "2026-11-01", "2026-12-06");
    await sitzung.umsaetze(sitzung.konten[1]!, "2026-11-01", "2026-12-06");
    expect(gefragt).toBe(1);
    expect(a.ergebnis.umsaetze.length).toBeGreaterThan(5);
    expect(a.ergebnis.umsaetze.every((u) => u.kontoIban === sitzung.konten[0]!.iban)).toBe(true);
  });

  it("dieselbe Zeit ergibt dieselben Zeilen (der Rückgriff liefert Dubletten, keine neuen)", async () => {
    const sitzung = await probebank({ decoupledMs: 1 }).anmelden(zugang, "1", async (h) => (h.decoupled ? undefined : PROBE_TAN));
    const eng = await sitzung.umsaetze(sitzung.konten[0]!, "2026-11-10", "2026-11-30");
    const weit = await sitzung.umsaetze(sitzung.konten[0]!, "2026-11-01", "2026-11-30");
    for (const u of eng.ergebnis.umsaetze) expect(weit.ergebnis.umsaetze.map((x) => x.nativeId)).toContain(u.nativeId);
  });

  it("eine falsche TAN und ein Abbruch sind Fehler", async () => {
    const falsch = await probebank({ decoupledMs: 1 }).anmelden(zugang, "1", async (h) => (h.decoupled ? undefined : "000000"));
    await expect(falsch.umsaetze(falsch.konten[0]!, "2026-12-01", "2026-12-06")).rejects.toThrow(/falsche TAN/);
    const abbruch = await probebank({ decoupledMs: 1 }).anmelden(zugang, "1", async () => undefined);
    await expect(abbruch.umsaetze(abbruch.konten[0]!, "2026-12-01", "2026-12-06")).rejects.toThrow(/Abgebrochen/);
  });

  it("ohne PIN meldet sie sich nicht an", async () => {
    await expect(probebank({ decoupledMs: 1 }).anmelden(zugang, "", async () => undefined)).rejects.toThrow();
  });
});
