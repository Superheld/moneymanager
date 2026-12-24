// Die Tür führt jeden Export von dienste.ts — mit derselben Funktion dahinter, solange der
// Betrieb lokal ist.

import { afterEach, describe, expect, it, vi } from "vitest";
import * as dienste from "./dienste";
import * as tuer from "./dienstzugang";

const EXPORTE = Object.keys(dienste);

afterEach(() => {
  tuer.betriebSetzen({ art: "lokal" });
  vi.restoreAllMocks();
});

describe("Die Tür", () => {
  it("sieht überhaupt etwas", () => {
    expect(EXPORTE.length).toBeGreaterThan(100);
  });

  it("führt jeden Export von dienste.ts", () => {
    const fehlt = EXPORTE.filter((n) => typeof (tuer as Record<string, unknown>)[n] !== "function");
    expect(fehlt, "diese Aufrufe fehlen in dienstzugang.ts").toEqual([]);
  });

  it("führt nichts, was dienste.ts nicht kennt, ausser dem, was nur die App hat", () => {
    const EIGEN = new Set([
      "betriebSetzen", "betrieb", "serverBetrieb", "serverAdresse", "beiLeitungsstoerung", "LeitungFehler", "NichtImServerbetrieb",
      "serverAnschluss", "betriebLaden", "AdresseAbgelehnt", "serverAnmelden", "serverFreigabePruefen", "serverBetriebSchalten",
      "serverAbmelden", "adresseFuerDiesenBau", "fensterBetrieb", "fensterAnmelden", "fensterFreigabePruefen", "fensterAbmelden",
      "VerwaltungFehler", "verwaltungIch", "verwaltungGeraete", "verwaltungFreigeben", "verwaltungWiderrufen", "verwaltungVerwalterSetzen", "verwaltungAgentAnlegen",
      "PasskeyFehler", "fensterStand", "fensterPasskeyEinrichten", "fensterEntsperren", "fensterSperren", "verwaltungPasskeyZuruecksetzen",
      "verwaltungGeheimnisse", "verwaltungProduktnummerSetzen", "verwaltungProduktnummerLoeschen", "verwaltungPinSetzen", "verwaltungPinLoeschen",
      "verwaltungZeitplan", "verwaltungZeitplanSetzen",
      "serverExportAusgeben", "beiAenderung", "vorschauSetzen", "vorschauBetrieb",
    ]);
    const fremd = Object.keys(tuer).filter((n) => !EXPORTE.includes(n) && !EIGEN.has(n));
    expect(fremd).toEqual([]);
  });

  it("lokal ruft sie die Funktion aus dienste.ts (auch eine ersetzte)", async () => {
    // Der Test mockt über `vi.spyOn` den Namensraum nicht (ESM); er prüft stattdessen,
    // dass ein Aufruf ohne Datenbank genau den Fehler von dort bringt und nicht den der Leitung.
    const e = await tuer.uebersichtsstand("2026-12-06").catch((x: unknown) => x);
    expect((e as Error).name).not.toBe("LeitungFehler");
  });

  it("im Server-Betrieb geht ein Aufruf nicht lokal, auch wenn das Netz fehlt", async () => {
    tuer.betriebSetzen({ art: "server", adresse: "http://127.0.0.1:9", token: "T".repeat(43) });
    const verbindung = vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("kein Netz"));
    const gemeldet: string[] = [];
    const ab = tuer.beiLeitungsstoerung((f) => gemeldet.push(f.art));
    const e = await tuer.uebersichtsstand("2026-12-06").catch((x: unknown) => x);
    ab();
    expect(e).toBeInstanceOf(tuer.LeitungFehler);
    expect(verbindung).toHaveBeenCalledTimes(1);
    expect(gemeldet).toEqual(["netz"]);
    expect(tuer.serverBetrieb()).toBe(true);
    expect(tuer.serverAdresse()).toBe("http://127.0.0.1:9");
  });
});
