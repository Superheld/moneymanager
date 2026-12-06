// Die Verwaltung im Ganzen: echtes SQLCipher, der erfundene Spielstand, ein echter
// `node:http`-Server auf Port 0 (App-Lauscher UND MCP-Lauscher), echte `fetch`-Aufrufe.
// Nichts ist ersetzt. Das Server-Passwort ist mit leichten scrypt-Parametern gesetzt, damit
// die Tests nicht Sekunden mit Hashen verbringen; ein eigener Test prüft die echten.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KOPF_LEITUNG, LEITUNG_VERSION } from "../src/adapters/leitung/version";
import type { VerwaltungAgent, VerwaltungIch, VerwaltungZugang } from "../src/adapters/leitung/verwaltungsform";
import { geraeteBefehl, passwortBefehl } from "./befehle";
import { agentAnlegen, auflisten, freigeben, GeraeteFehler, rechteGepruefft } from "./geraete";
import { geheimnisLesen } from "./geheimnisse";
import { GEHEIMNIS_PASSWORT, passwortHash, passwortSetzen, passwortStimmt, SCRYPT_STANDARD } from "./passwort";
import { codeAusSchluessel } from "./schluessel";
import { MAX_FEHLVERSUCHE, Sperre, SPERRZEIT_MS } from "./sperre";
import { starten, type Konfiguration, type LaufenderServer } from "./start";

const TESTCODE = codeAusSchluessel(new Uint8Array(32).fill(0x5e));
const PASSWORT = "ein-langes-server-passwort"; // privacy-ok
const LEICHT = { N: 1024, r: 8, p: 1 };

const ordner = mkdtempSync(join(tmpdir(), "mm-verwaltung-"));
afterAll(() => rmSync(ordner, { recursive: true, force: true }));

let zaehler = 0;
let uhr = new Date("2026-12-06T12:00:00.000Z");
let laufend: LaufenderServer;
const protokoll: string[] = [];
const clients: Client[] = [];

beforeEach(async () => {
  uhr = new Date("2026-12-06T12:00:00.000Z");
  protokoll.length = 0;
  for (const art of ["log", "error", "warn"] as const) {
    vi.spyOn(console, art).mockImplementation((...a: unknown[]) => void protokoll.push(a.map(String).join(" ")));
  }
  const nr = zaehler++;
  const schluesselDatei = join(ordner, `code${nr}`);
  writeFileSync(schluesselDatei, `${TESTCODE}\n`);
  const konfig: Konfiguration = {
    datei: join(ordner, `db${nr}.db`),
    schluesselDatei,
    spielstand: true,
    port: 0,
    host: "127.0.0.1",
    mcpPort: 0,
    mcpHost: "127.0.0.1",
    herkuenfte: [],
    leitung: { jetzt: () => uhr },
  };
  laufend = await starten(konfig);
});
afterEach(async () => {
  for (const c of clients.splice(0)) await c.close().catch(() => undefined);
  await laufend.herunterfahren();
  vi.restoreAllMocks();
});

const url = (pfad: string) => `http://127.0.0.1:${laufend.port}${pfad}`;

interface Anfrage {
  token?: string | null;
  version?: string | null;
  typ?: string | null;
  koerper?: unknown;
  roh?: string;
  method?: string;
}

function post(aktion: string, a: Anfrage = {}): Promise<Response> {
  const kopf: Record<string, string> = {};
  if (a.token) kopf.authorization = `Bearer ${a.token}`;
  if (a.version !== null) kopf[KOPF_LEITUNG] = a.version ?? String(LEITUNG_VERSION);
  if (a.typ !== null) kopf["content-type"] = a.typ ?? "application/json";
  const method = a.method ?? "POST";
  return fetch(url(`/api/verwaltung/${aktion}`), {
    method,
    headers: kopf,
    body: method === "GET" ? undefined : (a.roh ?? JSON.stringify(a.koerper ?? {})),
  });
}

/** Ein Gerät, über HTTP angemeldet und am Server freigegeben (wie `geraete freigeben`). */
async function geraet(name: string, verwalter = false): Promise<{ token: string; id: string }> {
  const antwort = await fetch(url("/api/anmelden"), {
    method: "POST",
    headers: { "content-type": "application/json", [KOPF_LEITUNG]: String(LEITUNG_VERSION) },
    body: JSON.stringify({ geraetename: name }),
  });
  const { token, freigabecode } = (await antwort.json()) as { token: string; freigabecode: string };
  const g = await freigeben(laufend.db, freigabecode, uhr, verwalter ? ["verwalten"] : []);
  return { token, id: g.id };
}

/** Ein WARTENDES Gerät; der Code steht nur hier, nie in der Verwaltung. */
async function wartendes(name: string): Promise<{ token: string; code: string }> {
  const antwort = await fetch(url("/api/anmelden"), {
    method: "POST",
    headers: { "content-type": "application/json", [KOPF_LEITUNG]: String(LEITUNG_VERSION) },
    body: JSON.stringify({ geraetename: name }),
  });
  const { token, freigabecode } = (await antwort.json()) as { token: string; freigabecode: string };
  return { token, code: freigabecode };
}

const passwortGesetzt = () => passwortSetzen(laufend.db, PASSWORT, uhr, LEICHT);
const json = async <T>(a: Response) => (await a.json()) as T;

describe("Rechte je Art", () => {
  it("ein Agent kennt lesen, ein Gerät verwalten — das jeweils andere bricht ab", () => {
    expect(rechteGepruefft(["lesen"], "agent")).toEqual(["lesen"]);
    expect(rechteGepruefft(["verwalten"], "geraet")).toEqual(["verwalten"]);
    expect(rechteGepruefft([], "geraet")).toEqual([]);
    expect(() => rechteGepruefft([], "agent")).toThrow(GeraeteFehler);
    expect(() => rechteGepruefft(["verwalten"], "agent")).toThrow(/nur für Geräte/);
    expect(() => rechteGepruefft(["lesen"], "geraet")).toThrow(/nur für Agenten/);
    expect(() => rechteGepruefft(["tippfehler"], "geraet")).toThrow(/Unbekanntes Recht/);
  });

  it("ein Agent bekommt verwalten nie, auch nicht über die Kommandozeile", async () => {
    await expect(agentAnlegen(laufend.db, "Agent", ["lesen", "verwalten"], uhr)).rejects.toThrow(/nur für Geräte/);
    const a = await agentAnlegen(laufend.db, "Agent", ["lesen"], uhr);
    // Selbst wenn jemand es in die Spalte schreibt, erlaubt es dort nichts: es fällt beim Lesen weg.
    await laufend.db.execute("UPDATE geraet SET rechte = '[\"lesen\",\"verwalten\"]' WHERE id = $1", [a.id]);
    const zeilen = await auflisten(laufend.db, uhr);
    expect(zeilen.find((z) => z.id === a.id)!.rechte).toEqual(["lesen"]);
    // Und das Token eines Agenten ist an der Verwaltung ein unbekanntes Token.
    expect((await post("ich", { token: a.token })).status).toBe(401);
  });
});

describe("Das erste Verwaltungsgerät kommt nur per Befehl", () => {
  const befehl = (...argumente: string[]) => {
    const ausgabe: string[] = [];
    // Der Befehl öffnet die Datei als zweiter Prozess; hier derselbe Prozess, andere Verbindung.
    return geraeteBefehl(argumente, {
      umgebung: { MM_SCHLUESSELDATEI: join(ordner, `code${zaehler - 1}`), MM_DATEI: join(ordner, `db${zaehler - 1}.db`) },
      ausgabe: (z) => ausgabe.push(z),
      jetzt: () => uhr,
    }).then((code) => ({ code, text: ausgabe.join("\n") }));
  };

  it("freigeben --verwalter macht das Gerät zum Verwalter, freigeben allein nicht", async () => {
    const a = await wartendes("Küchen-Tablet");
    const b = await wartendes("Handy");
    expect((await befehl("freigeben", a.code, "--verwalter")).code).toBe(0);
    expect((await befehl("freigeben", b.code)).code).toBe(0);
    expect((await json<VerwaltungIch>(await post("ich", { token: a.token }))).rechte).toEqual(["verwalten"]);
    expect((await json<VerwaltungIch>(await post("ich", { token: b.token }))).rechte).toEqual([]);
    expect((await befehl("liste")).text).toMatch(/gerät\[verwalten\]\s+Küchen-Tablet/);
  });

  it("rechte <kennung> verwalten ernennt ein schon freigegebenes Gerät, keine nimmt es zurück", async () => {
    const g = await geraet("Tablet");
    expect((await befehl("rechte", g.id.slice(0, 8), "verwalten")).code).toBe(0);
    expect((await json<VerwaltungIch>(await post("ich", { token: g.token }))).rechte).toEqual(["verwalten"]);
    expect((await befehl("rechte", g.id.slice(0, 8), "keine")).code).toBe(0);
    expect((await json<VerwaltungIch>(await post("ich", { token: g.token }))).rechte).toEqual([]);
    // Ein Agent-Recht an einem Gerät ist ein Fehler.
    const falsch = await befehl("rechte", g.id.slice(0, 8), "lesen");
    expect(falsch.code).toBe(1);
    expect(falsch.text).toContain("nur für Agenten");
  });

  it("kein Gerät kann sich selbst erheben", async () => {
    const g = await geraet("Dreist");
    const r = await post("rechte", { token: g.token, koerper: { kennung: g.id, rechte: ["verwalten"], passwort: PASSWORT } });
    expect(r.status).toBe(403);
    expect((await json<{ fehler: string }>(r)).fehler).toBe("keinRecht");
    expect((await json<VerwaltungIch>(await post("ich", { token: g.token }))).rechte).toEqual([]);
  });
});

describe("Anmeldung und Recht an jeder Aktion", () => {
  const AKTIONEN: [string, unknown][] = [
    ["geraete", {}],
    ["freigeben", { code: "ABC-DEF" }],
    ["widerrufen", { kennung: "abcd" }],
    ["rechte", { kennung: "abcd", rechte: [], passwort: "x" }], // privacy-ok
    ["agent-anlegen", { name: "A", rechte: ["lesen"], passwort: "x" }], // privacy-ok
  ];

  it("ohne Token, mit falschem, wartendem, widerrufenem Token und mit Agent-Token: dieselbe 401", async () => {
    const wartend = await wartendes("Wartet");
    const agent = await agentAnlegen(laufend.db, "Agent", ["lesen"], uhr);
    const g = await geraet("Weg", true);
    await laufend.db.execute("UPDATE geraet SET widerrufen_am = $1 WHERE id = $2", [uhr.toISOString(), g.id]);
    const antworten: string[] = [];
    for (const token of [null, "F".repeat(43), wartend.token, agent.token, g.token]) {
      for (const [aktion, koerper] of [["ich", {}], ...AKTIONEN] as [string, unknown][]) {
        const r = await post(aktion, { token, koerper });
        expect(r.status, `${aktion} ${token?.slice(0, 4)}`).toBe(401);
        antworten.push(await r.text());
      }
    }
    expect(new Set(antworten).size).toBe(1);
  });

  it("ein Gerät ohne verwalten bekommt 403, ausser bei ich", async () => {
    const g = await geraet("Handy");
    for (const [aktion, koerper] of AKTIONEN) {
      const r = await post(aktion, { token: g.token, koerper });
      expect(r.status, aktion).toBe(403);
      expect((await json<{ fehler: string }>(r)).fehler).toBe("keinRecht");
    }
    const ich = await json<VerwaltungIch>(await post("ich", { token: g.token }));
    expect(ich).toEqual({ kennung: g.id, rechte: [], passwortGesetzt: false });
  });

  it("ich sagt einem Verwalter, ob das Server-Passwort gesetzt ist, und nur ihm", async () => {
    const v = await geraet("Verwalter", true);
    const n = await geraet("Normal");
    expect((await json<VerwaltungIch>(await post("ich", { token: v.token }))).passwortGesetzt).toBe(false);
    await passwortGesetzt();
    expect((await json<VerwaltungIch>(await post("ich", { token: v.token }))).passwortGesetzt).toBe(true);
    expect((await json<VerwaltungIch>(await post("ich", { token: n.token }))).passwortGesetzt).toBe(false);
  });

  it("hat die Härte der Leitung: nur POST, Version, Inhaltstyp, Körpergrösse, JSON, unbekannte Aktion", async () => {
    const v = await geraet("Verwalter", true);
    expect((await post("geraete", { token: v.token, method: "GET" })).status).toBe(405);
    expect((await post("geraete", { token: v.token, version: null })).status).toBe(426);
    expect((await post("geraete", { token: v.token, version: "999" })).status).toBe(426);
    expect((await post("geraete", { token: v.token, typ: "text/plain" })).status).toBe(415);
    expect((await post("geraete", { token: v.token, roh: "x".repeat(5000) })).status).toBe(413);
    expect((await post("geraete", { token: v.token, roh: "{kaputt" })).status).toBe(400);
    expect((await post("geraete", { token: v.token, roh: "[1]" })).status).toBe(400);
    expect((await post("gibtesnicht", { token: v.token })).status).toBe(404);
    // Wer nicht angemeldet ist, erfährt nicht einmal, welche Aktionen es gibt.
    expect((await post("gibtesnicht")).status).toBe(401);
  });

  it("CORS nur wie an der Leitung: die Vorabfrage der Tauri-App wird beantwortet, eine fremde Herkunft bekommt keine Köpfe", async () => {
    const vorab = (herkunft: string) =>
      fetch(url("/api/verwaltung/geraete"), {
        method: "OPTIONS",
        headers: { origin: herkunft, "access-control-request-method": "POST" },
      });
    const tauri = await vorab("tauri://localhost");
    expect(tauri.status).toBe(204);
    expect(tauri.headers.get("access-control-allow-origin")).toBe("tauri://localhost");
    const fremd = await vorab("https://boese.example");
    expect(fremd.status).toBe(204);
    expect(fremd.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("Die Liste", () => {
  it("zeigt Zugänge mit Kennung, Name, Art, Rechten, Zustand — nie Token, Hash oder Freigabecode", async () => {
    const v = await geraet("Verwalter", true);
    const w = await wartendes("Neues Handy");
    const a = await agentAnlegen(laufend.db, "Agent", ["lesen"], uhr);
    const r = await post("geraete", { token: v.token });
    expect(r.status).toBe(200);
    const text = await r.clone().text();
    const { geraete } = await json<{ geraete: VerwaltungZugang[] }>(r);
    const ich = geraete.find((z) => z.kennung === v.id)!;
    expect(ich).toMatchObject({ name: "Verwalter", art: "geraet", rechte: ["verwalten"], zustand: "freigegeben", dies: true });
    expect(geraete.find((z) => z.name === "Neues Handy")).toMatchObject({ zustand: "wartend", rechte: [], dies: false });
    expect(geraete.find((z) => z.kennung === a.id)).toMatchObject({ art: "agent", rechte: ["lesen"] });
    const roh = await laufend.db.select<{ token_hash: string; freigabecode: string | null }[]>("SELECT token_hash, freigabecode FROM geraet");
    for (const z of roh) {
      expect(text).not.toContain(z.token_hash);
      if (z.freigabecode) expect(text).not.toContain(z.freigabecode);
    }
    for (const geheim of [v.token, w.token, a.token, w.code, w.code.replace("-", "")]) expect(text).not.toContain(geheim);
    expect(Object.keys(geraete[0]!).sort()).toEqual(["angelegtAm", "art", "dies", "kennung", "name", "passkey", "rechte", "zuletztAm", "zustand"]);
  });
});

describe("Freigeben mit Code", () => {
  it("gibt das wartende Gerät frei, dessen Code getippt wird; das Token tut danach, was vorher nichts tat", async () => {
    const v = await geraet("Verwalter", true);
    const w = await wartendes("Neues Handy");
    expect((await post("ich", { token: w.token })).status).toBe(401);
    // Strich und Kleinschreibung sind gleichgültig, wie am Server.
    const r = await post("freigeben", { token: v.token, koerper: { code: w.code.toLowerCase() } });
    expect(r.status).toBe(200);
    expect(await json<{ name: string }>(r)).toMatchObject({ name: "Neues Handy" });
    expect((await post("ich", { token: w.token })).status).toBe(200);
    // Der Code ist verbraucht.
    expect((await post("freigeben", { token: v.token, koerper: { code: w.code } })).status).toBe(404);
  });

  it("ein falscher Code ist 404; nach fünf Fehlversuchen ist das Gerät gesperrt, auch für den richtigen Code, bis die Sperre abläuft", async () => {
    const v = await geraet("Verwalter", true);
    const w = await wartendes("Neues Handy");
    for (let i = 0; i < MAX_FEHLVERSUCHE - 1; i++) {
      expect((await post("freigeben", { token: v.token, koerper: { code: "ZZZ-ZZZ" } })).status).toBe(404);
    }
    const letzter = await post("freigeben", { token: v.token, koerper: { code: "ZZZ-ZZZ" } });
    expect(letzter.status).toBe(429);
    expect(Number(letzter.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await post("freigeben", { token: v.token, koerper: { code: w.code } })).status).toBe(429);
    expect((await post("ich", { token: w.token })).status).toBe(401);
    uhr = new Date(uhr.getTime() + SPERRZEIT_MS + 1000);
    expect((await post("freigeben", { token: v.token, koerper: { code: w.code } })).status).toBe(200);
  });

  it("verlangt einen Code als Text", async () => {
    const v = await geraet("Verwalter", true);
    for (const code of [undefined, 5, "", "x".repeat(30), null]) {
      expect((await post("freigeben", { token: v.token, koerper: { code } })).status).toBe(400);
    }
  });
});

describe("Widerrufen", () => {
  it("widerruft ein Gerät und einen Agenten ohne Passwort; das Token gilt danach nicht mehr", async () => {
    const v = await geraet("Verwalter", true);
    const g = await geraet("Altes Handy");
    const a = await agentAnlegen(laufend.db, "Agent", ["lesen"], uhr);
    expect((await post("widerrufen", { token: v.token, koerper: { kennung: g.id } })).status).toBe(200);
    expect((await post("widerrufen", { token: v.token, koerper: { kennung: a.id.slice(0, 8) } })).status).toBe(200);
    expect((await post("ich", { token: g.token })).status).toBe(401);
    expect((await post("widerrufen", { token: v.token, koerper: { kennung: g.id } })).status).toBe(404);
    expect((await post("widerrufen", { token: v.token, koerper: { kennung: "zz" } })).status).toBe(400);
  });

  it("das letzte Verwaltungsgerät kann sich nicht selbst widerrufen — mit oder ohne Passwort", async () => {
    await passwortGesetzt();
    const v = await geraet("Letzter", true);
    const ohne = await post("widerrufen", { token: v.token, koerper: { kennung: v.id } });
    // Ein Verwalter als Ziel verlangt das Passwort; ohne kommt es nicht einmal bis zur Sperre.
    expect(ohne.status).toBe(403);
    const mit = await post("widerrufen", { token: v.token, koerper: { kennung: v.id, passwort: PASSWORT } });
    expect(mit.status).toBe(409);
    expect((await json<{ fehler: string }>(mit)).fehler).toBe("letzterVerwalter");
    expect((await post("ich", { token: v.token })).status).toBe(200);
  });

  it("einen anderen Verwalter zu widerrufen verlangt das Passwort; danach darf sich der Verbliebene nicht mehr selbst", async () => {
    await passwortGesetzt();
    const a = await geraet("Erster", true);
    const b = await geraet("Zweiter", true);
    expect((await post("widerrufen", { token: a.token, koerper: { kennung: b.id } })).status).toBe(403);
    expect((await post("widerrufen", { token: a.token, koerper: { kennung: b.id, passwort: PASSWORT } })).status).toBe(200);
    expect((await post("widerrufen", { token: a.token, koerper: { kennung: a.id, passwort: PASSWORT } })).status).toBe(409);
  });

  it("am Server (Befehl) gilt die Sperre nicht: dort sitzt der Betreiber", async () => {
    const v = await geraet("Letzter", true);
    const ausgabe: string[] = [];
    const code = await geraeteBefehl(["widerrufen", v.id.slice(0, 8)], {
      umgebung: { MM_SCHLUESSELDATEI: join(ordner, `code${zaehler - 1}`), MM_DATEI: join(ordner, `db${zaehler - 1}.db`) },
      ausgabe: (z) => ausgabe.push(z),
      jetzt: () => uhr,
    });
    expect(code).toBe(0);
  });
});

describe("Rechte ändern: immer mit Passwort", () => {
  it("ohne gesetztes Server-Passwort ist es gesperrt, mit dem Hinweis, wie man es setzt", async () => {
    const v = await geraet("Verwalter", true);
    const g = await geraet("Handy");
    const r = await post("rechte", { token: v.token, koerper: { kennung: g.id, rechte: ["verwalten"], passwort: "irgendwas-langes" } }); // privacy-ok
    expect(r.status).toBe(403);
    const k = await json<{ fehler: string; meldung: string }>(r);
    expect(k.fehler).toBe("passwortNichtGesetzt");
    expect(k.meldung).toContain("moneymanager-passwort");
    expect((await json<VerwaltungIch>(await post("ich", { token: g.token }))).rechte).toEqual([]);
  });

  it("ohne Passwort 403 passwortNoetig, mit falschem passwortFalsch, mit richtigem geht es", async () => {
    await passwortGesetzt();
    const v = await geraet("Verwalter", true);
    const g = await geraet("Handy");
    const ziel = { kennung: g.id, rechte: ["verwalten"] };
    const ohne = await post("rechte", { token: v.token, koerper: ziel });
    expect([ohne.status, (await json<{ fehler: string }>(ohne)).fehler]).toEqual([403, "passwortNoetig"]);
    const falsch = await post("rechte", { token: v.token, koerper: { ...ziel, passwort: "falsches-passwort" } }); // privacy-ok
    expect([falsch.status, (await json<{ fehler: string }>(falsch)).fehler]).toEqual([403, "passwortFalsch"]);
    const leer = await post("rechte", { token: v.token, koerper: { ...ziel, passwort: "" } });
    expect((await json<{ fehler: string }>(leer)).fehler).toBe("passwortNoetig");
    const ok = await post("rechte", { token: v.token, koerper: { ...ziel, passwort: PASSWORT } });
    expect(ok.status).toBe(200);
    expect((await json<VerwaltungIch>(await post("ich", { token: g.token }))).rechte).toEqual(["verwalten"]);
  });

  it("nach fünf falschen Passwörtern ist das Gerät gesperrt, auch für das richtige, bis die Zeit um ist", async () => {
    await passwortGesetzt();
    const v = await geraet("Verwalter", true);
    const g = await geraet("Handy");
    const versuch = (passwort: string) =>
      post("rechte", { token: v.token, koerper: { kennung: g.id, rechte: ["verwalten"], passwort } });
    for (let i = 0; i < MAX_FEHLVERSUCHE - 1; i++) expect((await versuch("falsch-falsch-falsch")).status).toBe(403);
    expect((await versuch("falsch-falsch-falsch")).status).toBe(429);
    const gesperrt = await versuch(PASSWORT);
    expect(gesperrt.status).toBe(429);
    expect((await json<{ wartenSekunden: number }>(gesperrt)).wartenSekunden).toBeGreaterThan(0);
    // Die Sperre trifft das Gerät, nicht den Server: ein anderer Verwalter kommt durch.
    const w = await geraet("Zweiter Verwalter", true);
    expect((await post("rechte", { token: w.token, koerper: { kennung: g.id, rechte: ["verwalten"], passwort: PASSWORT } })).status).toBe(200);
    uhr = new Date(uhr.getTime() + SPERRZEIT_MS + 1000);
    expect((await versuch(PASSWORT)).status).toBe(200);
  });

  it("ein Erfolg setzt die Fehlversuche zurück", async () => {
    await passwortGesetzt();
    const v = await geraet("Verwalter", true);
    const g = await geraet("Handy");
    const versuch = (passwort: string) => post("rechte", { token: v.token, koerper: { kennung: g.id, rechte: [], passwort } });
    for (let i = 0; i < MAX_FEHLVERSUCHE - 1; i++) await versuch("falsch-falsch-falsch");
    expect((await versuch(PASSWORT)).status).toBe(200);
    for (let i = 0; i < MAX_FEHLVERSUCHE - 1; i++) expect((await versuch("falsch-falsch-falsch")).status).toBe(403);
  });

  it("das letzte Verwaltungsgerät kann sich verwalten nicht entziehen (409), ein weiteres schon", async () => {
    await passwortGesetzt();
    const a = await geraet("Erster", true);
    const entziehen = (token: string, kennung: string) =>
      post("rechte", { token, koerper: { kennung, rechte: [], passwort: PASSWORT } });
    const r = await entziehen(a.token, a.id);
    expect(r.status).toBe(409);
    expect((await json<VerwaltungIch>(await post("ich", { token: a.token }))).rechte).toEqual(["verwalten"]);
    const b = await geraet("Zweiter", true);
    expect((await entziehen(a.token, a.id)).status).toBe(200);
    expect((await entziehen(b.token, b.id)).status).toBe(409);
  });

  it("nimmt für ein Gerät nur Geräterechte, für einen Agenten nur Agentenrechte", async () => {
    await passwortGesetzt();
    const v = await geraet("Verwalter", true);
    const g = await geraet("Handy");
    const a = await agentAnlegen(laufend.db, "Agent", ["lesen"], uhr);
    const mit = (kennung: string, rechte: unknown) => post("rechte", { token: v.token, koerper: { kennung, rechte, passwort: PASSWORT } });
    expect((await mit(g.id, ["lesen"])).status).toBe(400);
    expect((await mit(a.id, ["verwalten"])).status).toBe(400);
    expect((await mit(a.id, [])).status).toBe(400);
    expect((await mit(a.id, "lesen")).status).toBe(400);
    expect((await mit("zzzz", ["lesen"])).status).toBe(400);
    expect((await mit("abcdef01", ["lesen"])).status).toBe(404);
  });
});

describe("Agent anlegen", () => {
  it("braucht das Passwort, gibt das Token genau einmal heraus, und es öffnet /mcp", async () => {
    await passwortGesetzt();
    const v = await geraet("Verwalter", true);
    const koerper = { name: "Mein Agent", rechte: ["lesen"] };
    const ohne = await post("agent-anlegen", { token: v.token, koerper });
    expect(ohne.status).toBe(403);
    expect((await laufend.db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM geraet WHERE art = 'agent'"))[0]!.n).toBe(0);

    const r = await post("agent-anlegen", { token: v.token, koerper: { ...koerper, passwort: PASSWORT } });
    expect(r.status).toBe(200);
    const agent = await json<VerwaltungAgent>(r);
    expect(agent).toMatchObject({ name: "Mein Agent", rechte: ["lesen"] });
    expect(agent.token.length).toBeGreaterThanOrEqual(40);

    // Gespeichert ist nur der Hash; die Liste kennt das Token nicht mehr.
    const zeile = (await laufend.db.select<{ token_hash: string }[]>("SELECT token_hash FROM geraet WHERE id = $1", [agent.kennung]))[0]!;
    expect(zeile.token_hash).not.toContain(agent.token);
    expect(await (await post("geraete", { token: v.token })).text()).not.toContain(agent.token);

    // Es funktioniert: am MCP-Lauscher, mit dem Client des SDK.
    const client = new Client({ name: "test", version: "0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${laufend.mcpPort}/mcp`), {
        requestInit: { headers: { authorization: `Bearer ${agent.token}` } },
      }),
    );
    clients.push(client);
    expect((await client.listTools()).tools.length).toBeGreaterThan(0);
    // Und es gilt an der Verwaltung nicht.
    expect((await post("ich", { token: agent.token })).status).toBe(401);
  });

  it("legt mit verwalten, ohne Recht, mit leerem oder ungültigem Namen keinen Agenten an", async () => {
    await passwortGesetzt();
    const v = await geraet("Verwalter", true);
    const mit = (koerper: Record<string, unknown>) => post("agent-anlegen", { token: v.token, koerper: { passwort: PASSWORT, ...koerper } });
    expect((await mit({ name: "A", rechte: ["lesen", "verwalten"] })).status).toBe(400);
    expect((await mit({ name: "A", rechte: [] })).status).toBe(400);
    expect((await mit({ name: "", rechte: ["lesen"] })).status).toBe(400);
    expect((await mit({ name: "Bö\u001bse", rechte: ["lesen"] })).status).toBe(400);
    expect((await mit({ name: "A" })).status).toBe(400);
    expect((await laufend.db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM geraet WHERE art = 'agent'"))[0]!.n).toBe(0);
  });
});

describe("Nichts Geheimes im Protokoll", () => {
  it("weder Token noch Passwort noch Code stehen im Log — auch nicht bei Fehlern", async () => {
    await passwortGesetzt();
    const v = await geraet("Verwalter", true);
    const w = await wartendes("Neues Handy");
    const g = await geraet("Handy");
    await post("freigeben", { token: v.token, koerper: { code: w.code } });
    await post("freigeben", { token: v.token, koerper: { code: "ZZZ-ZZZ" } });
    await post("rechte", { token: v.token, koerper: { kennung: g.id, rechte: ["verwalten"], passwort: "geheim-falsches-passwort" } }); // privacy-ok
    const r = await post("agent-anlegen", { token: v.token, koerper: { name: "Agent", rechte: ["lesen"], passwort: PASSWORT } });
    const agent = await json<VerwaltungAgent>(r);
    await post("rechte", { token: v.token, koerper: { kennung: g.id, rechte: ["verwalten"], passwort: "geheim-falsches-passwort" } }); // privacy-ok
    const log = protokoll.join("\n");
    for (const geheim of [v.token, w.token, g.token, agent.token, PASSWORT, "geheim-falsches-passwort", w.code, w.code.replace("-", ""), "ZZZ-ZZZ"]) {
      expect(log).not.toContain(geheim);
    }
    // Namen dürfen darin stehen: wer hat wen freigegeben.
    expect(log).toContain('Gerät "Verwalter" hat "Neues Handy" freigegeben');
  });
});

describe("Das Server-Passwort", () => {
  const befehlsUmgebung = (ausgabe: string[], passwortLesen: () => Promise<string>) => ({
    umgebung: { MM_SCHLUESSELDATEI: join(ordner, `code${zaehler - 1}`), MM_DATEI: join(ordner, `db${zaehler - 1}.db`) },
    ausgabe: (z: string) => void ausgabe.push(z),
    jetzt: () => uhr,
    passwortLesen,
  });

  it("passwort-setzen speichert einen scrypt-Hash mit den Parametern, nie das Passwort", async () => {
    const ausgabe: string[] = [];
    expect(await passwortBefehl([], befehlsUmgebung(ausgabe, async () => PASSWORT))).toBe(0);
    const gespeichert = (await geheimnisLesen(laufend.db, GEHEIMNIS_PASSWORT))!;
    expect(gespeichert).toMatch(/^scrypt\$65536\$8\$2\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    expect(gespeichert).not.toContain(PASSWORT);
    expect(ausgabe.join("\n")).not.toContain(PASSWORT);
    expect(await passwortStimmt(gespeichert, PASSWORT)).toBe(true);
    expect(await passwortStimmt(gespeichert, `${PASSWORT}x`)).toBe(false);
    expect(SCRYPT_STANDARD).toEqual({ N: 65536, r: 8, p: 2 });
    // Und die Verwaltung nimmt es an.
    const v = await geraet("Verwalter", true);
    const g = await geraet("Handy");
    const r = await post("rechte", { token: v.token, koerper: { kennung: g.id, rechte: ["verwalten"], passwort: PASSWORT } });
    expect(r.status).toBe(200);
  });

  it("ersetzt ein früheres Passwort; das alte gilt dann nicht mehr", async () => {
    const ausgabe: string[] = [];
    await passwortBefehl([], befehlsUmgebung(ausgabe, async () => PASSWORT));
    await passwortBefehl([], befehlsUmgebung(ausgabe, async () => "ein-ganz-anderes-passwort"));
    const gespeichert = (await geheimnisLesen(laufend.db, GEHEIMNIS_PASSWORT))!;
    expect(await passwortStimmt(gespeichert, PASSWORT)).toBe(false);
    expect(await passwortStimmt(gespeichert, "ein-ganz-anderes-passwort")).toBe(true);
  });

  it("meldet „ersetzt“ nur, wenn es wirklich ein früheres gab", async () => {
    const erst: string[] = [];
    await passwortBefehl([], befehlsUmgebung(erst, async () => PASSWORT));
    expect(erst.join("\n")).not.toContain("ersetzt");
    const zweit: string[] = [];
    await passwortBefehl([], befehlsUmgebung(zweit, async () => "ein-ganz-anderes-passwort"));
    expect(zweit.join("\n")).toContain("ersetzt");
  });

  it("lehnt ein zu kurzes Passwort und ein Argument ab", async () => {
    const ausgabe: string[] = [];
    expect(await passwortBefehl([], befehlsUmgebung(ausgabe, async () => "kurz"))).toBe(1);
    expect(await geheimnisLesen(laufend.db, GEHEIMNIS_PASSWORT)).toBeNull();
    const mitArgument = await passwortBefehl(["mein-geheimes-passwort"], befehlsUmgebung(ausgabe, async () => PASSWORT));
    expect(mitArgument).toBe(2);
    expect(ausgabe.join("\n")).not.toContain("mein-geheimes-passwort");
  });

  it("ein unlesbarer oder überzogener Wert gilt als falsch, nicht als Fehler", async () => {
    for (const wert of ["", "scrypt$1$2", "bcrypt$1$1$1$aa$bb", `scrypt$${2 ** 30}$8$1$c2Fs$${Buffer.alloc(32).toString("base64")}`, "scrypt$3$8$1$c2Fs$AAAA"]) {
      expect(await passwortStimmt(wert, PASSWORT), wert).toBe(false);
    }
    expect(await passwortStimmt(await passwortHash(PASSWORT, LEICHT), PASSWORT)).toBe(true);
    // Dieselbe Schreibweise nach Unicode-Normalisierung ist dasselbe Passwort.
    const h = await passwortHash("Pässwort-mit-Umlaut", LEICHT);
    expect(await passwortStimmt(h, "Pässwort-mit-Umlaut")).toBe(true);
  });
});

describe("Die Sperre", () => {
  it("zählt je Schlüssel, räumt Abgelaufenes und beginnt nach dem Fenster von vorn", () => {
    const s = new Sperre();
    const t0 = new Date("2026-12-06T12:00:00.000Z");
    for (let i = 0; i < MAX_FEHLVERSUCHE - 1; i++) expect(s.fehlschlag("a", t0)).toBe(false);
    expect(s.verbleibend("a", t0)).toBe(0);
    expect(s.verbleibend("b", t0)).toBe(0);
    // Das Fenster läuft ab, ohne dass gesperrt wurde: der Zähler beginnt neu.
    const spaeter = new Date(t0.getTime() + SPERRZEIT_MS + 1);
    expect(s.fehlschlag("a", spaeter)).toBe(false);
    expect(s.fehlschlag("b", t0)).toBe(false);
    for (let i = 0; i < MAX_FEHLVERSUCHE - 2; i++) s.fehlschlag("a", spaeter);
    expect(s.fehlschlag("a", spaeter)).toBe(true);
    expect(s.verbleibend("a", spaeter)).toBe(SPERRZEIT_MS);
    expect(s.verbleibend("a", new Date(spaeter.getTime() + SPERRZEIT_MS))).toBe(0);
  });
});
