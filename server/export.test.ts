// Die beiden Exporte über die Verwaltung: echtes SQLCipher, der erfundene Spielstand, ein echter
// `node:http`-Server auf Port 0, echte `fetch`-Aufrufe. Nichts ist ersetzt ausser dem, was die
// App zum Schreiben der Datei benutzt (das Tauri-Kommando): damit lässt sich zeigen, dass der
// Server DENSELBEN Inhalt liefert, den die App lokal erzeugt.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Das, was die App an Rust übergibt: Name und Inhalt der Datei.
const geschrieben = vi.hoisted(() => ({ liste: [] as { name: string; inhalt: string }[] }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (_kommando: string, args: { name: string; inhalt: string }) => {
    geschrieben.liste.push({ name: args.name, inhalt: args.inhalt });
    return `/irgendwo/${args.name}`;
  },
}));

import * as dienste from "../src/adapters/dienste";
import { KOPF_LEITUNG, LEITUNG_VERSION } from "../src/adapters/leitung/version";
import type { VerwaltungExport } from "../src/adapters/leitung/verwaltungsform";
import { agentAnlegen, freigeben } from "./geraete";
import { passwortSetzen } from "./passwort";
import { codeAusSchluessel } from "./schluessel";
import { MAX_FEHLVERSUCHE } from "./sperre";
import { starten, type Konfiguration, type LaufenderServer } from "./start";

const TESTCODE = codeAusSchluessel(new Uint8Array(32).fill(0x5e));
const PASSWORT = "ein-langes-server-passwort"; // privacy-ok
const LEICHT = { N: 1024, r: 8, p: 1 };
const JETZT = new Date("2026-12-06T12:00:00.000Z");

const ordner = mkdtempSync(join(tmpdir(), "mm-export-"));
afterAll(() => rmSync(ordner, { recursive: true, force: true }));

let zaehler = 0;
let laufend: LaufenderServer;
const protokoll: string[] = [];

beforeEach(async () => {
  protokoll.length = 0;
  geschrieben.liste.length = 0;
  for (const art of ["log", "error", "warn"] as const) {
    vi.spyOn(console, art).mockImplementation((...a: unknown[]) => void protokoll.push(a.map(String).join(" ")));
  }
  const nr = zaehler++;
  const schluesselDatei = join(ordner, `code${nr}`);
  writeFileSync(schluesselDatei, `${TESTCODE}\n`);
  const konfig: Konfiguration = {
    datei: join(ordner, `haushalt${nr}.db`),
    schluesselDatei,
    spielstand: true,
    port: 0,
    host: "127.0.0.1",
    mcpPort: 0,
    mcpHost: "127.0.0.1",
    herkuenfte: [],
    leitung: { jetzt: () => JETZT },
  };
  laufend = await starten(konfig);
  await passwortSetzen(laufend.db, PASSWORT, JETZT, LEICHT);
});
afterEach(async () => {
  await laufend.herunterfahren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const url = (pfad: string) => `http://127.0.0.1:${laufend.port}${pfad}`;

function exportHolen(art: "konfiguration" | "bestand", token: string | null, koerper: unknown = { passwort: PASSWORT }, kopf: Record<string, string> = {}) {
  return fetch(url(`/api/verwaltung/export-${art}`), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      [KOPF_LEITUNG]: String(LEITUNG_VERSION),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...kopf,
    },
    body: JSON.stringify(koerper),
  });
}

async function geraet(name: string, verwalter: boolean): Promise<{ token: string; id: string }> {
  const antwort = await fetch(url("/api/anmelden"), {
    method: "POST",
    headers: { "content-type": "application/json", [KOPF_LEITUNG]: String(LEITUNG_VERSION) },
    body: JSON.stringify({ geraetename: name }),
  });
  const { token, freigabecode } = (await antwort.json()) as { token: string; freigabecode: string };
  const g = await freigeben(laufend.db, freigabecode, JETZT, verwalter ? ["verwalten"] : []);
  return { token, id: g.id };
}

const ARTEN = ["konfiguration", "bestand"] as const;

describe("Der Export über die Verwaltung wird abgelehnt", () => {
  it.each(ARTEN)("%s: ohne Token (401), mit Agent-Token (401), ohne verwalten (403)", async (art) => {
    expect((await exportHolen(art, null)).status).toBe(401);
    const agent = await agentAnlegen(laufend.db, "Agent", ["lesen"], JETZT);
    // Dieselbe Antwort wie für ein unbekanntes Token: ein Agent erfährt nicht einmal, dass es den Weg gibt.
    const unbekannt = await exportHolen(art, "x".repeat(43));
    const alsAgent = await exportHolen(art, agent.token);
    expect(alsAgent.status).toBe(401);
    expect(await alsAgent.text()).toBe(await unbekannt.text());
    const ohneRecht = await geraet("Handy", false);
    const r = await exportHolen(art, ohneRecht.token);
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ fehler: "keinRecht" });
  });

  it.each(ARTEN)("%s: ohne Passwort (403 passwortNoetig), mit falschem (403 passwortFalsch), ohne gesetztes Server-Passwort (403)", async (art) => {
    const v = await geraet("Verwalter", true);
    const ohne = await exportHolen(art, v.token, {});
    expect(ohne.status).toBe(403);
    expect(await ohne.json()).toMatchObject({ fehler: "passwortNoetig" });
    const falsch = await exportHolen(art, v.token, { passwort: "ein-ganz-anderes-passwort" }); // privacy-ok
    expect(falsch.status).toBe(403);
    expect(await falsch.json()).toMatchObject({ fehler: "passwortFalsch" });

    await laufend.db.execute("DELETE FROM server_geheimnis WHERE name = 'passwort'");
    const ungesetzt = await exportHolen(art, v.token);
    expect(ungesetzt.status).toBe(403);
    expect(await ungesetzt.json()).toMatchObject({ fehler: "passwortNichtGesetzt" });
  });

  it("ein Fenster ohne entsperrte Sitzung bekommt appGesperrt, auch mit dem richtigen Passwort", async () => {
    const antwort = await fetch(url("/api/anmelden"), {
      method: "POST",
      headers: { "content-type": "application/json", [KOPF_LEITUNG]: String(LEITUNG_VERSION) },
      body: JSON.stringify({ geraetename: "Fenster", cookie: true }),
    });
    const cookie = /mm_geraet=([^;]+)/.exec(antwort.headers.get("set-cookie") ?? "")![1]!;
    const { freigabecode } = (await antwort.json()) as { freigabecode: string };
    await freigeben(laufend.db, freigabecode, JETZT, ["verwalten"]);
    for (const art of ARTEN) {
      const r = await exportHolen(art, null, { passwort: PASSWORT }, { cookie: `mm_geraet=${cookie}` });
      expect(r.status).toBe(401);
      expect(await r.json()).toMatchObject({ fehler: "appGesperrt" });
    }
    expect(geschrieben.liste).toEqual([]);
  });

  it("nach Fehlversuchen greift die Sperre — für beide Exporte zusammen, auch beim richtigen Passwort", async () => {
    const v = await geraet("Verwalter", true);
    for (let i = 0; i < MAX_FEHLVERSUCHE - 1; i++) {
      expect((await exportHolen("bestand", v.token, { passwort: "falsch-falsch-falsch" })).status).toBe(403); // privacy-ok
    }
    // Der letzte Fehlversuch sperrt; die Sperre ist dieselbe wie bei `agent-anlegen`.
    expect((await exportHolen("bestand", v.token, { passwort: "falsch-falsch-falsch" })).status).toBe(429); // privacy-ok
    const gesperrt = await exportHolen("konfiguration", v.token);
    expect(gesperrt.status).toBe(429);
    expect(await gesperrt.json()).toMatchObject({ fehler: "gesperrt" });
    const agentAnlage = await fetch(url("/api/verwaltung/agent-anlegen"), {
      method: "POST",
      headers: { "content-type": "application/json", [KOPF_LEITUNG]: String(LEITUNG_VERSION), authorization: `Bearer ${v.token}` },
      body: JSON.stringify({ name: "A", rechte: ["lesen"], passwort: PASSWORT }),
    });
    expect(agentAnlage.status).toBe(429);
  });
});

describe("Der Export über die Verwaltung liefert", () => {
  it.each(ARTEN)("%s: denselben Inhalt wie die App lokal, mit dem Namen der Art", async (art) => {
    const v = await geraet("Verwalter", true);
    // Die App erzeugt dieselbe Datei lokal (gleicher Code, gleicher Spielstand, gleiche Uhr) ...
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(JETZT);
    await (art === "bestand" ? dienste.bestandExport() : dienste.konfigurationExport());
    vi.useRealTimers();
    expect(geschrieben.liste).toHaveLength(1);
    const lokal = geschrieben.liste[0]!;

    // ... und der Server liefert sie, ohne irgendwo etwas zu schreiben.
    const r = await exportHolen(art, v.token);
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const datei = (await r.json()) as VerwaltungExport;
    expect(datei.inhalt).toBe(lokal.inhalt);
    expect(datei.typ).toBe("application/json");
    // Die Kennung ist der Dateiname des Servers, nicht der der App: so lassen sich Exporte zweier Bestände unterscheiden.
    expect(datei.name).toBe(`${art}-haushalt${zaehler - 1}-2026-12-06.json`);
    expect(geschrieben.liste).toHaveLength(1);
    // Es ist wirklich der Bestand: der Spielstand hat Buchungen.
    const inhalt = JSON.parse(datei.inhalt) as Record<string, unknown>;
    if (art === "bestand") expect((inhalt.buchungen as unknown[]).length).toBeGreaterThan(0);
    else expect((inhalt.kategorien as unknown[]).length).toBeGreaterThan(0);
  });

  it.each(ARTEN)("%s: keine Geräte, Passkeys, Tokens oder Geheimnisse", async (art) => {
    const v = await geraet("Verwalter", true);
    const agent = await agentAnlegen(laufend.db, "Mein Agent", ["lesen"], JETZT);
    await laufend.db.execute("INSERT INTO server_geheimnis (name, wert, gesetzt_am) VALUES ($1, $2, $3)", ["produktnummer", "PRODUKT-GEHEIM-123", JETZT.toISOString()]).catch(() => undefined);
    const r = await exportHolen(art, v.token);
    const text = ((await r.json()) as VerwaltungExport).inhalt;
    for (const geheim of [v.token, agent.token, "Mein Agent", "Verwalter", "PRODUKT-GEHEIM-123", PASSWORT, "token_hash", "passkey", "server_geheimnis", "freigabecode"]) {
      expect(text, geheim).not.toContain(geheim);
    }
    expect(Object.keys(JSON.parse(text) as object)).not.toContain("geraete");
  });

  it.each(ARTEN)("%s: im Protokoll stehen nur Gerät, Art und Zeit — nie Inhalt, Passwort oder Token", async (art) => {
    const v = await geraet("Verwalter", true);
    const r = await exportHolen(art, v.token);
    const inhalt = ((await r.json()) as VerwaltungExport).inhalt;
    await exportHolen(art, v.token, { passwort: "geheim-falsches-passwort" }); // privacy-ok
    const log = protokoll.join("\n");
    expect(log).toContain(`Gerät "Verwalter" hat den Export ${art} geholt (2026-12-06T12:00:00.000Z)`);
    for (const geheim of [PASSWORT, "geheim-falsches-passwort", v.token, inhalt.slice(0, 200), inhalt.slice(-200)]) {
      expect(log).not.toContain(geheim);
    }
    // Auch der Name der Datei steht nicht darin: er trägt die Kennung des Bestands.
    expect(log).not.toContain(".json");
  });
});
