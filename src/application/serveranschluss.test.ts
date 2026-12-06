import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FachlicherFehler } from "../core";
import type { EinstellungenRepository } from "./ports";
import {
  adresseTesten,
  SERVERSCHLUESSEL,
  serverAbmelden,
  serverBetriebSchalten,
  serverFreigabeVermerken,
  serveranschlussLaden,
  serveranschlussSpeichern,
} from "./serveranschluss";

function speicher(start: Record<string, string> = {}): EinstellungenRepository & { daten: Record<string, string> } {
  const daten = { ...start };
  return {
    daten,
    lesen: async () => ({ ...daten }),
    schreiben: async (s, w) => {
      daten[s] = w;
    },
  };
}

const ANGEMELDET = {
  adresse: "https://pi.beispiel.ts.net",
  geraetename: "Schreibtisch",
  token: "T".repeat(43),
  freigabecode: "ABC-DEF",
};

describe("adresseTesten", () => {
  it("nimmt Tailscale-Adressen mit Zertifikat und lokale Adressen", () => {
    expect(adresseTesten("https://pi.beispiel.ts.net")).toEqual({ ok: true, adresse: "https://pi.beispiel.ts.net" });
    expect(adresseTesten("  https://Pi.Beispiel.ts.net:8443/ ")).toEqual({
      ok: true,
      adresse: "https://pi.beispiel.ts.net:8443",
    });
    expect(adresseTesten("http://127.0.0.1:3000")).toEqual({ ok: true, adresse: "http://127.0.0.1:3000" });
    expect(adresseTesten("http://localhost:3000")).toEqual({ ok: true, adresse: "http://localhost:3000" });
  });

  it("nimmt im Entwicklungs-Build nur lokale Adressen, und sagt bei Tailnet-Adressen warum", () => {
    const entwicklung = { entwicklung: true };
    expect(adresseTesten("http://127.0.0.1:3000", entwicklung)).toEqual({ ok: true, adresse: "http://127.0.0.1:3000" });
    expect(adresseTesten("http://localhost:3000", entwicklung)).toEqual({ ok: true, adresse: "http://localhost:3000" });
    expect(adresseTesten("https://pi.beispiel.ts.net", entwicklung)).toEqual({ ok: false, grund: "entwicklung" });
    expect(adresseTesten("https://pi.beispiel.ts.net:8443", entwicklung)).toEqual({ ok: false, grund: "entwicklung" });
    // Was ohnehin nirgends erlaubt ist, behält seinen Grund.
    expect(adresseTesten("https://example.org", entwicklung)).toEqual({ ok: false, grund: "nichtErlaubt" });
    // Die ausgelieferte App bleibt, wie sie war.
    expect(adresseTesten("https://pi.beispiel.ts.net", { entwicklung: false }).ok).toBe(true);
  });

  it("lehnt jede andere Adresse ab, auch wenn sie ähnlich aussieht", () => {
    for (const eingabe of [
      "https://example.org",
      "http://pi.beispiel.ts.net", // ohne Zertifikat
      "https://pi.beispiel.ts.net.example.org", // der Rand täuscht
      "https://ts.net",
      "https://beispielts.net",
      "http://192.168.1.5:3000",
      "http://localhost.example.org",
      "ftp://127.0.0.1",
      "https://127.0.0.1",
    ]) {
      expect(adresseTesten(eingabe), eingabe).toEqual({ ok: false, grund: "nichtErlaubt" });
    }
  });

  it("lehnt Pfad, Abfrage und Benutzerangabe ab, statt sie abzuschneiden", () => {
    for (const eingabe of [
      "https://pi.beispiel.ts.net/api",
      "https://pi.beispiel.ts.net/?x=1",
      ["https://name:geheim", "pi.beispiel.ts.net"].join("@"), // Benutzerangabe
      "http://localhost:3000/#a",
    ]) {
      expect(adresseTesten(eingabe), eingabe).toEqual({ ok: false, grund: "pfad" });
    }
  });

  it("erkennt Unsinn als Formfehler", () => {
    expect(adresseTesten("")).toEqual({ ok: false, grund: "form" });
    expect(adresseTesten("pi.beispiel.ts.net")).toEqual({ ok: false, grund: "form" });
  });
});

describe("Serveranschluss", () => {
  it("ist ohne Anmeldung null", async () => {
    expect(await serveranschlussLaden(speicher())).toBeNull();
  });

  it("nach dem Anmelden: wartend, mit Code, Schalter aus", async () => {
    const repo = speicher();
    await serveranschlussSpeichern(repo, ANGEMELDET);
    expect(await serveranschlussLaden(repo)).toEqual({
      ...ANGEMELDET,
      freigabecode: "ABC-DEF",
      freigegeben: false,
      betrieb: false,
    });
  });

  it("der Schalter geht erst nach der Freigabe — und die Freigabe räumt den Code weg", async () => {
    const repo = speicher();
    await serveranschlussSpeichern(repo, ANGEMELDET);
    await expect(serverBetriebSchalten(repo, true)).rejects.toBeInstanceOf(FachlicherFehler);
    await serverFreigabeVermerken(repo);
    await serverBetriebSchalten(repo, true);
    const a = await serveranschlussLaden(repo);
    expect(a).toMatchObject({ freigegeben: true, betrieb: true, freigabecode: null });
    await serverBetriebSchalten(repo, false);
    expect((await serveranschlussLaden(repo))?.betrieb).toBe(false);
  });

  it("ein Schalter ohne Freigabe zählt nicht, was immer in der Tabelle steht", async () => {
    const repo = speicher();
    await serveranschlussSpeichern(repo, ANGEMELDET);
    repo.daten["server.betrieb"] = "an";
    expect((await serveranschlussLaden(repo))?.betrieb).toBe(false);
  });

  it("eine unzulässige gespeicherte Adresse gilt als nicht angemeldet", async () => {
    const repo = speicher();
    await serveranschlussSpeichern(repo, ANGEMELDET);
    repo.daten["server.adresse"] = "https://fremd.example.org";
    expect(await serveranschlussLaden(repo)).toBeNull();
  });

  it("eine neue Anmeldung setzt Freigabe und Schalter zurück", async () => {
    const repo = speicher();
    await serveranschlussSpeichern(repo, ANGEMELDET);
    await serverFreigabeVermerken(repo);
    await serverBetriebSchalten(repo, true);
    await serveranschlussSpeichern(repo, { ...ANGEMELDET, freigabecode: "XYZ-123" });
    expect(await serveranschlussLaden(repo)).toMatchObject({ freigegeben: false, betrieb: false, freigabecode: "XYZ-123" });
  });

  it("Abmelden vergisst alles, und nur das", async () => {
    const repo = speicher({ locale: "de-DE" });
    await serveranschlussSpeichern(repo, ANGEMELDET);
    await serverAbmelden(repo);
    expect(await serveranschlussLaden(repo)).toBeNull();
    expect(Object.entries(repo.daten).filter(([k, w]) => k.startsWith("server.") && w !== "")).toEqual([]);
    expect(repo.daten.locale).toBe("de-DE");
  });

  it("alle Schlüssel tragen den Präfix und stehen in der Liste", async () => {
    const repo = speicher();
    await serveranschlussSpeichern(repo, ANGEMELDET);
    await serverFreigabeVermerken(repo);
    await serverBetriebSchalten(repo, true);
    expect(Object.keys(repo.daten).sort()).toEqual([...SERVERSCHLUESSEL].sort());
  });
});

describe("Token und Adresse in keinem Export", () => {
  // Die beiden Exporte lesen die Tabelle `einstellung` gar nicht: ihre Eingänge sind
  // Repositories für Kategorien, Buchungen, Konten, Personen, Verträge. Dieser Test hält
  // fest, dass das so bleibt — wer dem Export eine Einstellung zuführt, muss hier die
  // Schlüssel des Anschlusses ausnehmen.
  const quelle = (pfad: string) => readFileSync(join(import.meta.dirname, pfad), "utf8");

  it("konfiguration.ts und bestandsexport.ts kennen weder die Einstellungen noch den Anschluss", () => {
    for (const datei of ["konfiguration.ts", "bestandsexport.ts", "export.ts"]) {
      const text = quelle(datei);
      expect(text, datei).not.toMatch(/EinstellungenRepository|serveranschluss|server\./);
    }
  });

  it("die Verdrahtung der beiden Exporte in dienste.ts reicht kein Einstellungs-Repository herein", () => {
    const text = readFileSync(join(import.meta.dirname, "..", "adapters", "dienste.ts"), "utf8");
    for (const name of ["konfigurationExport", "bestandExport"]) {
      const start = text.indexOf(`export function ${name}`);
      expect(start, name).toBeGreaterThan(-1);
      const ende = text.indexOf("\nexport ", start + 1);
      const rumpf = text.slice(start, ende);
      expect(rumpf, name).not.toMatch(/Einstellungen/);
    }
  });
});
