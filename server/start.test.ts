// Der Start im Ganzen: Datei öffnen, Migrationen, Spielstand, /health — gegen echte Dateien
// und einen echten Port (0, das Betriebssystem sucht einen freien).

import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APP_VERSION } from "../src/version";
import { LEITUNG_VERSION } from "../src/adapters/leitung/version";
import { ERWARTETE_MIGRATION } from "./anfragen";
import { codeAusSchluessel } from "./schluessel";
import { konfigurationLesen, starten, type Konfiguration, type LaufenderServer } from "./start";

// Ein offensichtlicher Testschlüssel, nirgends sonst benutzt.
const TESTSCHLUESSEL = new Uint8Array(32).fill(0x5a);
const TESTCODE = codeAusSchluessel(TESTSCHLUESSEL);
const FALSCHER_CODE = codeAusSchluessel(new Uint8Array(32).fill(0x6b));

const ordner = mkdtempSync(join(tmpdir(), "mm-start-"));
afterAll(() => rmSync(ordner, { recursive: true, force: true }));

let zaehler = 0;
function konfig(ueberschreibe: Partial<Konfiguration> = {}, code = TESTCODE): Konfiguration {
  const nr = zaehler++;
  const schluesselDatei = join(ordner, `code${nr}`);
  writeFileSync(schluesselDatei, `${code}\n`);
  return { datei: join(ordner, `db${nr}.db`), schluesselDatei, spielstand: false, port: 0, host: "127.0.0.1", ...ueberschreibe };
}

let laufend: LaufenderServer | null = null;
const protokoll: string[] = [];

beforeEach(() => {
  protokoll.length = 0;
  for (const art of ["log", "error", "warn"] as const) {
    vi.spyOn(console, art).mockImplementation((...a: unknown[]) => void protokoll.push(a.map(String).join(" ")));
  }
});
afterEach(async () => {
  await laufend?.herunterfahren();
  laufend = null;
  vi.restoreAllMocks();
});

const abrufen = (port: number, pfad: string, method = "GET") => fetch(`http://127.0.0.1:${port}${pfad}`, { method });

describe("konfigurationLesen", () => {
  it("verlangt die Schlüsseldatei", () => {
    expect(() => konfigurationLesen({})).toThrow("MM_SCHLUESSELDATEI");
  });

  it("hat sichere Voreinstellungen: nur diese Maschine, Port 3000, kein Spielstand", () => {
    expect(konfigurationLesen({ MM_SCHLUESSELDATEI: "/run/secrets/code" })).toEqual({
      datei: "./daten/moneymanager-server.db",
      schluesselDatei: "/run/secrets/code",
      spielstand: false,
      port: 3000,
      host: "127.0.0.1",
      herkuenfte: [],
    });
  });

  it("weist den Schlüssel als Wert in der Umgebung ab, statt ihn zu übergehen", () => {
    expect(() => konfigurationLesen({ MM_SCHLUESSELDATEI: "x", MM_CODE: TESTCODE })).toThrow("MM_CODE wird nicht gelesen");
    // Und die Meldung wiederholt den Wert nicht.
    try {
      konfigurationLesen({ MM_SCHLUESSELDATEI: "x", MM_CODE: TESTCODE });
    } catch (fehler) {
      expect((fehler as Error).message).not.toContain(TESTCODE.slice(0, 9));
    }
  });

  it("kennt ohne MM_MCP_PORT keinen MCP-Lauscher", () => {
    const k = konfigurationLesen({ MM_SCHLUESSELDATEI: "x" });
    expect(k.mcpPort).toBeUndefined();
    expect(k.mcpHost).toBeUndefined();
    // Ein Host allein schaltet nichts ein.
    expect(konfigurationLesen({ MM_SCHLUESSELDATEI: "x", MM_MCP_HOST: "0.0.0.0" }).mcpPort).toBeUndefined();
  });

  it("liest den MCP-Port, mit Voreinstellung nur diese Maschine", () => {
    expect(konfigurationLesen({ MM_SCHLUESSELDATEI: "x", MM_MCP_PORT: "3001" })).toMatchObject({ mcpPort: 3001, mcpHost: "127.0.0.1" });
    expect(konfigurationLesen({ MM_SCHLUESSELDATEI: "x", MM_MCP_PORT: "3001", MM_MCP_HOST: "0.0.0.0" })).toMatchObject({
      mcpPort: 3001,
      mcpHost: "0.0.0.0",
    });
  });

  it("weist einen unsinnigen MCP-Port und einen, der dem App-Port gleicht, ab", () => {
    expect(() => konfigurationLesen({ MM_SCHLUESSELDATEI: "x", MM_MCP_PORT: "abc" })).toThrow("MM_MCP_PORT");
    expect(() => konfigurationLesen({ MM_SCHLUESSELDATEI: "x", MM_MCP_PORT: "70000" })).toThrow("MM_MCP_PORT");
    expect(() => konfigurationLesen({ MM_SCHLUESSELDATEI: "x", MM_MCP_PORT: "3000" })).toThrow("gleich");
    expect(() => konfigurationLesen({ MM_SCHLUESSELDATEI: "x", MM_PORT: "4000", MM_MCP_PORT: "4000" })).toThrow("gleich");
  });

  it("weist einen unsinnigen Port ab", () => {
    expect(() => konfigurationLesen({ MM_SCHLUESSELDATEI: "x", MM_PORT: "abc" })).toThrow("MM_PORT");
    expect(() => konfigurationLesen({ MM_SCHLUESSELDATEI: "x", MM_PORT: "70000" })).toThrow("MM_PORT");
  });
});

describe("starten", () => {
  it("legt eine neue Datei an, migriert und meldet sich über /health", async () => {
    laufend = await starten(konfig());
    const antwort = await abrufen(laufend.port, "/health");
    expect(antwort.status).toBe(200);
    expect(antwort.headers.get("cache-control")).toBe("no-store");
    expect(await antwort.json()).toEqual({ ok: true, version: APP_VERSION, leitung: LEITUNG_VERSION, migration: ERWARTETE_MIGRATION, erwartet: ERWARTETE_MIGRATION });
  });

  it("ohne MCP-Port gibt es keinen zweiten Lauscher, und der Start gelingt", async () => {
    laufend = await starten(konfig());
    expect(laufend.mcpServer).toBeUndefined();
    expect(laufend.mcpPort).toBeUndefined();
    expect((await abrufen(laufend.port, "/health")).status).toBe(200);
  });

  it("spielt auf Verlangen den Spielstand in eine NEUE Datei ein — und liest ihn danach", async () => {
    laufend = await starten(konfig({ spielstand: true }));
    const [{ n }] = await laufend.db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM zahlungskonto");
    expect(n).toBeGreaterThan(0);
    // Der Spielstand trägt Buchungen, und die Fremdschlüssel sind nach dem Start wieder an.
    const [{ n: buchungen }] = await laufend.db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM ist_buchung");
    expect(buchungen).toBeGreaterThan(0);
    expect(await laufend.db.select("PRAGMA foreign_key_check")).toEqual([]);
    expect(await laufend.db.select("PRAGMA foreign_keys")).toEqual([{ foreign_keys: 1 }]);
  });

  it("fasst eine vorhandene Datei nicht mit einem Spielstand an", async () => {
    const k = konfig();
    laufend = await starten(k);
    await laufend.herunterfahren();
    laufend = null;
    await expect(starten({ ...k, spielstand: true })).rejects.toThrow("gibt es schon");
  });

  it("öffnet eine vorhandene Datei wieder, ohne neu zu migrieren, und behält ihren Inhalt", async () => {
    const k = konfig({ spielstand: true });
    laufend = await starten(k);
    const vorher = await laufend.db.select("SELECT id FROM zahlungskonto ORDER BY id");
    await laufend.herunterfahren();

    laufend = await starten({ ...k, spielstand: false });
    expect(await laufend.db.select("SELECT id FROM zahlungskonto ORDER BY id")).toEqual(vorher);
  });

  it("scheitert mit falschem Schlüssel, ohne etwas zu verändern, und lässt sich danach richtig starten", async () => {
    const k = konfig();
    laufend = await starten(k);
    await laufend.herunterfahren();
    laufend = null;

    const falsch = konfig({ datei: k.datei }, FALSCHER_CODE);
    await expect(starten(falsch)).rejects.toThrow("mit diesem Schlüssel nicht öffnen");

    laufend = await starten(k);
    expect((await abrufen(laufend.port, "/health")).status).toBe(200);
  });

  it("legt die Datei nur für den Benutzer lesbar an", async () => {
    const k = konfig();
    laufend = await starten(k);
    expect(statSync(k.datei).mode & 0o077).toBe(0);
  });

  it("schreibt den Schlüssel in keine Zeile des Protokolls", async () => {
    const k = konfig({ spielstand: true });
    laufend = await starten(k);
    await abrufen(laufend.port, "/health");
    const hex = "5a".repeat(32);
    const alles = protokoll.join("\n");
    expect(alles).toContain("Datenbank offen");
    for (const geheim of [TESTCODE, TESTCODE.replaceAll("-", ""), hex]) expect(alles).not.toContain(geheim);
  });
});

describe("Anfragen", () => {
  it("kennt nur /health", async () => {
    laufend = await starten(konfig());
    expect((await abrufen(laufend.port, "/")).status).toBe(404);
    expect((await abrufen(laufend.port, "/api/uebersicht")).status).toBe(404);
    const post = await abrufen(laufend.port, "/health", "POST");
    expect(post.status).toBe(405);
    expect(post.headers.get("allow")).toBe("GET, HEAD");
  });

  it("meldet 503, wenn die Datenbank hinter dem Stand dieses Codes zurückliegt", async () => {
    laufend = await starten(konfig());
    await laufend.db.execute("DELETE FROM _migration WHERE version = (SELECT MAX(version) FROM _migration)");
    const antwort = await abrufen(laufend.port, "/health");
    expect(antwort.status).toBe(503);
    expect(await antwort.json()).toMatchObject({ ok: false, migration: ERWARTETE_MIGRATION - 1 });
  });

  it("meldet 503 ohne Einzelheiten, wenn die Datenbank nicht antwortet", async () => {
    laufend = await starten(konfig());
    await laufend.db.execute("DROP TABLE _migration");
    const antwort = await abrufen(laufend.port, "/health");
    expect(antwort.status).toBe(503);
    expect(await antwort.json()).toEqual({ ok: false, fehler: "Datenbank nicht erreichbar" });
  });
});
