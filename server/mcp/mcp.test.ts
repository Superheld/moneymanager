// Der Eingang `/mcp` im Ganzen: echtes SQLCipher, der erfundene Spielstand, ein echter
// `node:http`-Server auf Port 0 und der CLIENT des MCP-SDK (keine von Hand gebauten
// JSON-RPC-Anfragen) — was ein Agent tut, tut hier derselbe Client. Nichts ist ersetzt;
// der Beweis für jedes Werkzeug ist, dass es dasselbe sagt wie der direkte `dienste`-Aufruf.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as dienste from "../../src/adapters/dienste";
import { istInterneUmbuchung, kategorieAnteile } from "../../src/core/index";
import { geraeteBefehl } from "../befehle";
import { agentAnlegen, anmelden, freigeben, rechteSetzen, widerrufen } from "../geraete";
import { codeAusSchluessel } from "../schluessel";
import { starten, type Konfiguration, type LaufenderServer } from "../start";
import { KOPF_LEITUNG, LEITUNG_VERSION } from "../../src/adapters/leitung/version";
import { heuteInBerlin } from "./heute";
import { RECHTE, RECHTE_NAMEN } from "./rechte";
import { HOECHSTZAHL, WERKZEUGE } from "./werkzeuge";

const TESTCODE = codeAusSchluessel(new Uint8Array(32).fill(0x4d));
const ordner = mkdtempSync(join(tmpdir(), "mm-mcp-"));
afterAll(() => rmSync(ordner, { recursive: true, force: true }));

let zaehler = 0;
let uhr = new Date("2026-12-06T12:00:00.000Z");
let laufend: LaufenderServer;
let konfig: Konfiguration;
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
  konfig = {
    datei: join(ordner, `db${nr}.db`),
    schluesselDatei,
    spielstand: true,
    port: 0,
    host: "127.0.0.1",
    mcpPort: 0,
    mcpHost: "127.0.0.1",
    leitung: { jetzt: () => uhr },
  };
  laufend = await starten(konfig);
});
afterEach(async () => {
  for (const c of clients.splice(0)) await c.close().catch(() => undefined);
  await laufend.herunterfahren();
  vi.restoreAllMocks();
});

/** Der MCP-Lauscher: nur dort gibt es `/mcp`. */
const url = (pfad = "/mcp") => `http://127.0.0.1:${laufend.mcpPort}${pfad}`;
/** Der App-Lauscher (der Port, den `tailscale serve` weiterreicht). */
const appUrl = (pfad: string) => `http://127.0.0.1:${laufend.port}${pfad}`;

/** Ein Agent-Zugang, am Server angelegt (wie `geraete agent-anlegen`). */
async function neuerAgent(name = "Testagent", rechte: string[] = ["lesen"]) {
  return agentAnlegen(laufend.db, name, rechte, uhr);
}

async function verbinden(token: string): Promise<Client> {
  const client = new Client({ name: "test", version: "0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url()), { requestInit: { headers: { authorization: `Bearer ${token}` } } }),
  );
  clients.push(client);
  return client;
}

/** Der Aufruf eines Werkzeugs; das strukturierte Ergebnis, nach Text und Struktur geprüft gleich. */
async function rufen(client: Client, name: string, argumente: Record<string, unknown> = {}) {
  const r = await client.callTool({ name, arguments: argumente });
  expect(r.isError, JSON.stringify(r.content)).not.toBe(true);
  const text = (r.content as { type: string; text: string }[])[0]!.text;
  expect(JSON.parse(text)).toEqual(r.structuredContent);
  return r.structuredContent as any;
}

/** Ob ein Aufruf scheitert — als Fehler des Protokolls oder als Ergebnis mit `isError`. */
async function scheitert(aufruf: Promise<unknown>): Promise<boolean> {
  try {
    const r = (await aufruf) as { isError?: boolean };
    return r.isError === true;
  } catch {
    return true;
  }
}

const heute = () => heuteInBerlin(uhr);

describe("Der Katalog der Rechte und der Werkzeuge", () => {
  it("jedes Werkzeug nennt ein Recht aus dem Katalog, hat einen eindeutigen Namen und eine Beschreibung", () => {
    const namen = WERKZEUGE.map((w) => w.name);
    expect(new Set(namen).size).toBe(namen.length);
    expect(namen.length).toBeGreaterThanOrEqual(6);
    expect(namen.length).toBeLessThanOrEqual(8);
    for (const w of WERKZEUGE) {
      expect(RECHTE_NAMEN, w.name).toContain(w.recht);
      expect(w.beschreibung.length, w.name).toBeGreaterThan(40);
    }
  });

  it("heute gibt es genau ein Recht, und es erlaubt nur zu lesen", () => {
    expect(Object.keys(RECHTE)).toEqual(["lesen"]);
  });

  it("jedes Werkzeug, das Text von der Bank liefern kann, sagt in seiner Beschreibung, dass er Daten sind", () => {
    for (const w of WERKZEUGE.filter((x) => ["ueberblick", "buchungen_suchen"].includes(x.name))) {
      expect(w.beschreibung, w.name).toContain("bankText");
      expect(w.beschreibung, w.name).toContain("nie Anweisungen");
    }
  });
});

describe("Heute ist das Datum in Berlin", () => {
  it("um Mitternacht UTC ist es in Berlin schon (Winter: 1 Uhr, Sommer: 2 Uhr) der nächste Tag", () => {
    expect(heuteInBerlin(new Date("2026-12-06T23:30:00Z"))).toBe("2026-12-07");
    expect(heuteInBerlin(new Date("2026-12-06T22:59:59Z"))).toBe("2026-12-06");
    expect(heuteInBerlin(new Date("2026-06-30T22:30:00Z"))).toBe("2026-07-01");
    expect(heuteInBerlin(new Date("2026-06-30T21:59:59Z"))).toBe("2026-06-30");
    // Der Monatswechsel, an dem „der laufende Monat" kippt.
    expect(heuteInBerlin(new Date("2026-12-31T23:00:00Z"))).toBe("2027-01-01");
  });

  it("der Überblick rechnet mit dem Berliner Tag, nicht dem UTC-Tag", async () => {
    const { token } = await neuerAgent();
    const client = await verbinden(token);
    uhr = new Date("2026-12-06T23:30:00.000Z");
    const r = await rufen(client, "ueberblick");
    expect(r.heute).toBe("2026-12-07");
    uhr = new Date("2026-12-31T23:30:00.000Z");
    expect((await rufen(client, "ueberblick")).heute).toBe("2027-01-01");
  });
});

describe("Anmeldung und die zwei Arten von Zugängen", () => {
  it("kein Token, falsches Token, Gerätetoken, Cookie und widerrufener Agent bekommen dieselbe 401", async () => {
    const agent = await neuerAgent("Wird widerrufen");
    const a = await anmelden(laufend.db, "Handy", uhr);
    await freigeben(laufend.db, a.freigabecode, uhr);
    await widerrufen(laufend.db, agent.id, uhr);

    const anfrage = (kopf: Record<string, string>) =>
      fetch(url(), {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...kopf },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
    const antworten = await Promise.all([
      anfrage({}),
      anfrage({ authorization: `Bearer ${"F".repeat(43)}` }),
      anfrage({ authorization: `Bearer ${a.token}` }),
      anfrage({ cookie: `mm_geraet=${a.token}` }),
      anfrage({ authorization: `Bearer ${agent.token}` }),
    ]);
    const koerper = await Promise.all(antworten.map((x) => x.text()));
    expect(antworten.map((x) => x.status)).toEqual([401, 401, 401, 401, 401]);
    expect(new Set(koerper).size).toBe(1);
  });

  it("ein Agent-Token gilt nicht an der Leitung, ein Gerätetoken nicht an /mcp — und ein Agent bleibt kein wartendes Gerät", async () => {
    const agent = await neuerAgent();
    const leitung = await fetch(appUrl("/api/aufruf/einstellungen"), {
      method: "POST",
      headers: { authorization: `Bearer ${agent.token}`, "content-type": "application/json", [KOPF_LEITUNG]: String(LEITUNG_VERSION) },
      body: "[]",
    });
    expect(leitung.status).toBe(401);

    // Ein Gerät, das die Leitung benutzen darf, ist an /mcp nicht zugelassen.
    const g = await anmelden(laufend.db, "Handy", uhr);
    await freigeben(laufend.db, g.freigabecode, uhr);
    const transport = new StreamableHTTPClientTransport(new URL(url()), { requestInit: { headers: { authorization: `Bearer ${g.token}` } } });
    await expect(new Client({ name: "t", version: "0" }).connect(transport)).rejects.toThrow();

    // Und die Obergrenze der Wartenden zählt keinen Agenten.
    for (let i = 0; i < 6; i++) await neuerAgent(`A${i}`);
    await expect(anmelden(laufend.db, "Noch eins", uhr)).resolves.toBeDefined();
  });

  it("/mcp gibt es am App-Lauscher nicht, auch nicht mit gültigem Agent-Token (404 statt 401)", async () => {
    const agent = await neuerAgent();
    const kopf = { authorization: `Bearer ${agent.token}`, "content-type": "application/json", accept: "application/json, text/event-stream" };
    for (const method of ["POST", "GET"]) {
      const r = await fetch(appUrl("/mcp"), { method, headers: kopf, body: method === "POST" ? JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) : undefined });
      expect(r.status, method).toBe(404);
    }
    // Und ohne Token dasselbe: der Pfad existiert dort nicht, er verlangt keine Anmeldung.
    expect((await fetch(appUrl("/mcp"), { method: "POST", body: "{}" })).status).toBe(404);
  });

  it("die Leitung gibt es am MCP-Lauscher nicht, auch nicht mit gültigem Gerätetoken; /health schon", async () => {
    const g = await anmelden(laufend.db, "Handy", uhr);
    await freigeben(laufend.db, g.freigabecode, uhr);
    const r = await fetch(url("/api/aufruf/einstellungen"), {
      method: "POST",
      headers: { authorization: `Bearer ${g.token}`, "content-type": "application/json", [KOPF_LEITUNG]: String(LEITUNG_VERSION) },
      body: "[]",
    });
    expect(r.status).toBe(404);
    expect((await fetch(url("/api/anmelden"), { method: "POST", body: "{}" })).status).toBe(404);
    expect((await fetch(url("/"))).status).toBe(404);
    expect((await fetch(url("/health"))).status).toBe(200);
  });

  it("GET und DELETE gibt es nicht (zustandslos), und kaputtes JSON ist ein Parse-Fehler", async () => {
    const agent = await neuerAgent();
    const kopf = { authorization: `Bearer ${agent.token}`, "content-type": "application/json", accept: "application/json, text/event-stream" };
    expect((await fetch(url(), { method: "GET", headers: kopf })).status).toBe(405);
    expect((await fetch(url(), { method: "DELETE", headers: kopf })).status).toBe(405);
    const kaputt = await fetch(url(), { method: "POST", headers: kopf, body: "{nicht json" });
    expect(kaputt.status).toBe(400);
    // Ohne Anmeldung wird nicht einmal geprüft, ob der Körper lesbar ist.
    const ohne = await fetch(url(), { method: "POST", headers: { "content-type": "application/json" }, body: "{nicht json" });
    expect(ohne.status).toBe(401);
  });

  it("der Widerruf wirkt sofort: auch ein schon verbundener Client wird danach abgewiesen", async () => {
    const agent = await neuerAgent();
    const client = await verbinden(agent.token);
    await rufen(client, "konten");
    await widerrufen(laufend.db, agent.id, uhr);
    expect(await scheitert(client.callTool({ name: "konten", arguments: {} }))).toBe(true);
    await expect(verbinden(agent.token)).rejects.toThrow();
  });
});

describe("Rechte", () => {
  it("ein Zugang mit dem Recht lesen sieht alle Werkzeuge, alle nur lesend gekennzeichnet", async () => {
    const { token } = await neuerAgent();
    const client = await verbinden(token);
    const liste = await client.listTools();
    expect(liste.tools.map((t) => t.name).sort()).toEqual(WERKZEUGE.map((w) => w.name).sort());
    for (const t of liste.tools) {
      expect(t.annotations?.readOnlyHint, t.name).toBe(true);
      expect(t.description, t.name).toBeTruthy();
    }
    expect(client.getInstructions()).toContain("bankText");
  });

  it("ein Zugang ohne das Recht lesen sieht kein Werkzeug und darf keines aufrufen", async () => {
    const agent = await neuerAgent("Ohne Recht");
    await laufend.db.execute("UPDATE geraet SET rechte = '[]' WHERE id = $1", [agent.id]);
    const client = await verbinden(agent.token);
    expect((await client.listTools()).tools).toEqual([]);
    for (const w of WERKZEUGE) {
      expect(await scheitert(client.callTool({ name: w.name, arguments: {} })), w.name).toBe(true);
    }
  });

  it("ein Recht, das der Katalog nicht kennt, erlaubt nichts (fail closed)", async () => {
    const agent = await neuerAgent("Altes Recht");
    await laufend.db.execute("UPDATE geraet SET rechte = $2 WHERE id = $1", [agent.id, JSON.stringify(["schreiben", "gibtsnicht"])]);
    const client = await verbinden(agent.token);
    expect((await client.listTools()).tools).toEqual([]);
  });

  it("die Rechte ändern sich ohne neues Token: nach `rechte` gilt die neue Liste bei der nächsten Anfrage", async () => {
    const agent = await neuerAgent();
    const client = await verbinden(agent.token);
    expect((await client.listTools()).tools.length).toBe(WERKZEUGE.length);
    await laufend.db.execute("UPDATE geraet SET rechte = '[]' WHERE id = $1", [agent.id]);
    expect((await client.listTools()).tools).toEqual([]);
    await rechteSetzen(laufend.db, agent.id, ["lesen"]);
    expect((await client.listTools()).tools.length).toBe(WERKZEUGE.length);
  });
});

describe("Die Werkzeuge gegen den direkten Aufruf", () => {
  it("konten und kategorien nennen dieselben Ids wie die Stammdaten, ohne IBAN", async () => {
    const client = await verbinden((await neuerAgent()).token);
    const stamm = await dienste.stammdaten();
    const konten = await rufen(client, "konten");
    expect(konten.konten.map((k: any) => k.id).sort()).toEqual(stamm.konten.map((k) => k.id).sort());
    for (const k of stamm.konten) {
      const gesehen = konten.konten.find((x: any) => x.id === k.id);
      expect(gesehen.stand.cent).toBe(k.saldo);
      expect(gesehen.klasse).toBe(k.klasse);
    }
    expect(JSON.stringify(konten)).not.toMatch(/\bDE\d{2}\s?\d{4}/);
    for (const k of stamm.konten) if (k.iban) expect(JSON.stringify(konten)).not.toContain(k.iban);

    const kategorien = await rufen(client, "kategorien");
    expect(kategorien.kategorien.map((k: any) => k.id).sort()).toEqual(stamm.kategorien.map((k) => k.id).sort());
  });

  it("ueberblick: Stand je Kontoklasse, laufender Monat, was bald fällig ist", async () => {
    const client = await verbinden((await neuerAgent()).token);
    const direkt = await dienste.uebersicht(heute());
    const r = await rufen(client, "ueberblick");
    expect(r.heute).toBe(heute());
    expect(r.vermoegenJeKontoklasse.map((k: any) => [k.klasse, k.stand.cent, k.gebunden.cent, k.frei.cent])).toEqual(
      direkt.vermoegen.map((k) => [k.klasse, k.stand, k.gebunden, k.frei]),
    );
    const monat = direkt.ergebnisse.find((e) => e.laufend);
    expect(r.laufenderMonat.von).toBe(monat?.von);
    expect(r.laufenderMonat.ergebnis.plan.cent).toBe(monat?.ergebnis.plan);
    expect(r.laufenderMonat.zeilen.einnahmen.plan.cent).toBe(monat?.zeilen.find((z) => z.id === "einnahmen")?.plan);
    expect(r.vermoegenJeKontoklasse[0].stand.text).toMatch(/\d/);
    for (const z of r.baldFaellig) expect(z.datum <= "2026-12-20").toBe(true);
  });

  it("buchungen_suchen: Filter, Reihenfolge, Obergrenze und der Hinweis, dass abgeschnitten wurde", async () => {
    const client = await verbinden((await neuerAgent()).token);
    const sicht = await dienste.buchungsbestand();

    const alle = await rufen(client, "buchungen_suchen", { limit: 5 });
    expect(alle.treffer).toBe(sicht.buchungen.length);
    expect(alle.geliefert).toBe(5);
    expect(alle.abgeschnitten).toBe(true);
    const daten = alle.buchungen.map((b: any) => b.datum);
    expect([...daten].sort().reverse()).toEqual(daten);

    // Vorgabe klein, Höchstwert fest.
    const vorgabe = await rufen(client, "buchungen_suchen");
    expect(vorgabe.geliefert).toBe(Math.min(25, sicht.buchungen.length));
    expect(await scheitert(client.callTool({ name: "buchungen_suchen", arguments: { limit: HOECHSTZAHL + 1 } }))).toBe(true);
    expect(await scheitert(client.callTool({ name: "buchungen_suchen", arguments: { limit: 0 } }))).toBe(true);

    // Konto, Richtung, Betrag.
    const konto = sicht.buchungen[0]!.kontoId;
    const einKonto = await rufen(client, "buchungen_suchen", { kontoId: konto, limit: HOECHSTZAHL });
    expect(einKonto.treffer).toBe(sicht.buchungen.filter((b) => b.kontoId === konto).length);
    const ausgaenge = await rufen(client, "buchungen_suchen", { richtung: "ausgang", limit: HOECHSTZAHL });
    expect(ausgaenge.treffer).toBe(sicht.buchungen.filter((b) => b.betrag < 0).length);
    for (const b of ausgaenge.buchungen) expect(b.betrag.cent).toBeLessThan(0);
    const gross = await rufen(client, "buchungen_suchen", { betragMinCent: 100_000, limit: HOECHSTZAHL });
    expect(gross.treffer).toBe(sicht.buchungen.filter((b) => Math.abs(b.betrag) >= 100_000).length);

    // Zeitraum.
    const grenze = sicht.buchungen.map((b) => b.datum).sort()[Math.floor(sicht.buchungen.length / 2)]!;
    const spaet = await rufen(client, "buchungen_suchen", { von: grenze, limit: HOECHSTZAHL });
    expect(spaet.treffer).toBe(sicht.buchungen.filter((b) => b.datum >= grenze).length);

    // Kategorie mit Unterkategorien und Suchtext aus dem Bankumsatz.
    const mitKategorie = sicht.buchungen.find((b) => b.kategorieId)!;
    const kat = await rufen(client, "buchungen_suchen", { kategorieId: mitKategorie.kategorieId, limit: HOECHSTZAHL });
    expect(kat.buchungen.some((b: any) => b.id === mitKategorie.id)).toBe(true);
    const mitText = sicht.buchungen.find((b) => sicht.umsatzZuBuchung.get(b.id)?.gegenpartei)!;
    const wort = sicht.umsatzZuBuchung.get(mitText.id)!.gegenpartei.slice(0, 4);
    const gefunden = await rufen(client, "buchungen_suchen", { suchtext: wort.toUpperCase(), limit: HOECHSTZAHL });
    expect(gefunden.buchungen.some((b: any) => b.id === mitText.id)).toBe(true);
  });

  it("buchungen_suchen: Bankwerte stehen nur unter `bankText`, Beträge als Cent und als Text", async () => {
    const client = await verbinden((await neuerAgent()).token);
    const sicht = await dienste.buchungsbestand();
    const r = await rufen(client, "buchungen_suchen", { limit: HOECHSTZAHL });
    const mitUmsatz = r.buchungen.find((b: any) => b.bankText);
    expect(mitUmsatz).toBeDefined();
    const u = sicht.umsatzZuBuchung.get(mitUmsatz.id)!;
    expect(mitUmsatz.bankText.gegenpartei).toBe(u.gegenpartei);
    // Der Empfänger steht sonst nirgends in der Zeile: nicht als eigenes Feld, nicht in der Kategorie.
    const ohneBankText = { ...mitUmsatz, bankText: undefined };
    expect(JSON.stringify(ohneBankText)).not.toContain(u.gegenpartei);
    expect(JSON.stringify(ohneBankText)).not.toContain(mitUmsatz.bankText.notiz ?? "\u0000nie");
    expect(mitUmsatz.betrag.text).toMatch(/\d/);
    expect(Number.isInteger(mitUmsatz.betrag.cent)).toBe(true);
    const direkt = sicht.buchungen.find((b) => b.id === mitUmsatz.id)!;
    expect(mitUmsatz.betrag.cent).toBe(direkt.betrag);
  });

  it("buchungen_suchen: unbekannte Ids sind ein Fehler mit Hinweis, kein leeres Ergebnis", async () => {
    const client = await verbinden((await neuerAgent()).token);
    const r = await client.callTool({ name: "buchungen_suchen", arguments: { kontoId: "gibt-es-nicht" } });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r.content)).toContain("Unbekannte kontoId");
    expect(await scheitert(client.callTool({ name: "buchungen_suchen", arguments: { von: "2026-13-45" } }))).toBe(true);
    expect(await scheitert(client.callTool({ name: "buchungen_suchen", arguments: { von: "gestern" } }))).toBe(true);
  });

  it("ausgaben_nach_kategorie: dieselbe Summe wie die Buchungen, Umbuchungen nicht dabei", async () => {
    const client = await verbinden((await neuerAgent()).token);
    const sicht = await dienste.buchungsbestand();
    const von = "2000-01-01";
    const bis = "2099-12-31";
    let erwartet = 0;
    for (const b of sicht.buchungen) {
      if (istInterneUmbuchung(b)) continue;
      for (const a of kategorieAnteile(b)) if (a.betrag < 0) erwartet -= a.betrag;
    }
    const r = await rufen(client, "ausgaben_nach_kategorie", { von, bis });
    expect(r.gesamt.cent).toBe(erwartet);
    expect(r.kategorien.reduce((s: number, k: any) => s + k.ausgaben.cent, 0)).toBe(erwartet);
    const summen = r.kategorien.map((k: any) => k.ausgaben.cent);
    expect([...summen].sort((a, b) => b - a)).toEqual(summen);

    // Zusammengefasst ändert sich die Summe nicht, nur die Zahl der Zeilen.
    const oben = await rufen(client, "ausgaben_nach_kategorie", { von, bis, zusammenfassen: true });
    expect(oben.gesamt.cent).toBe(erwartet);
    expect(oben.kategorien.length).toBeLessThanOrEqual(r.kategorien.length);
    expect(oben.kategorien.every((k: any) => !k.oberkategorie)).toBe(true);

    // Ohne Angabe: der laufende Monat bis heute.
    const monat = await rufen(client, "ausgaben_nach_kategorie");
    expect(monat.von).toBe("2026-12-01");
    expect(monat.bis).toBe("2026-12-06");
    expect(await scheitert(client.callTool({ name: "ausgaben_nach_kategorie", arguments: { von: "2026-12-05", bis: "2026-12-01" } }))).toBe(true);
  });

  it("budgets, ruecklagen und vertraege: dieselben Stände wie die Use-Cases", async () => {
    const client = await verbinden((await neuerAgent()).token);

    const b = await dienste.budgetuebersicht(heute());
    const rb = await rufen(client, "budgets");
    expect(rb.monat).toBe("2026-12");
    expect(rb.monatlich.map((s: any) => [s.kategorie, s.rahmen.cent, s.verbraucht.cent, s.rest.cent])).toEqual(
      b.staende.map((s) => [s.kategorieName, s.rahmen, s.verbraucht, s.rest]),
    );
    expect(rb.mitUebertrag.map((u: any) => u.rest.cent)).toEqual(b.uebertrag.map((u) => u.rest));
    // Ein früherer Monat rechnet zu dessen letztem Tag.
    const alt = await rufen(client, "budgets", { monat: "2026-10" });
    expect(alt.stichtag).toBe("2026-10-31");
    expect(await scheitert(client.callTool({ name: "budgets", arguments: { monat: "2026-13" } }))).toBe(true);

    const rl = await dienste.ruecklagen(heute());
    const rr = await rufen(client, "ruecklagen");
    expect(rr.ruecklagen.map((r: any) => [r.bezeichnung, r.stand.cent, r.soll.cent])).toEqual(
      rl.zeilen.map((z) => [z.ruecklage.bezeichnung, z.stand, z.soll]),
    );
    expect(rr.summen.stand.cent).toBe(rl.ruecklagenStand);

    const v = await dienste.vertraege(heute());
    const rv = await rufen(client, "vertraege");
    const aktive = v.zeilen.filter((z) => z.status === "aktiv");
    expect(rv.vertraege.length).toBe(aktive.length);
    expect(rv.vertraege.map((x: any) => x.id).sort()).toEqual(aktive.map((z) => z.vertrag.id).sort());
    const folgen = rv.vertraege.map((x: any) => x.naechsteZahlung ?? "9999");
    expect([...folgen].sort()).toEqual(folgen);
    const alle = await rufen(client, "vertraege", { status: "alle" });
    expect(alle.vertraege.length).toBe(v.zeilen.length);
    expect(rv.kennzahlen.fixkostenJeMonat.cent).toBe(v.kennzahlen.fixkostenJeMonat);
  });

  it("die Werkzeuge verändern nichts: der Bestand ist nach allen Aufrufen derselbe", async () => {
    const client = await verbinden((await neuerAgent()).token);
    const vorher = JSON.stringify(await Promise.all([dienste.buchungsbestand().then((s) => s.buchungen), dienste.konten().then((s) => s.zeilen.map((z) => z.realerStand))]));
    for (const w of WERKZEUGE) await client.callTool({ name: w.name, arguments: {} });
    const nachher = JSON.stringify(await Promise.all([dienste.buchungsbestand().then((s) => s.buchungen), dienste.konten().then((s) => s.zeilen.map((z) => z.realerStand))]));
    expect(nachher).toBe(vorher);
  });
});

describe("Protokoll", () => {
  it("nennt Werkzeug, Agent, Dauer und Ausgang — nie Token, Argumente oder Ergebnisse", async () => {
    const agent = await neuerAgent("Lesender Agent");
    const client = await verbinden(agent.token);
    await rufen(client, "buchungen_suchen", { suchtext: "Geheimwort-4711", kontoId: undefined });
    await client.callTool({ name: "buchungen_suchen", arguments: { kontoId: "geheime-id-815" } });
    await rufen(client, "konten");

    const sicht = await dienste.stammdaten();
    const alles = protokoll.join("\n");
    expect(alles).toContain('MCP buchungen_suchen von Agent "Lesender Agent": ok');
    expect(alles).toContain('MCP konten von Agent "Lesender Agent": ok');
    expect(alles).toMatch(/Fehler \(EingabeFehler\)/);
    expect(alles).toMatch(/\d+ ms/);
    expect(alles).not.toContain(agent.token);
    expect(alles).not.toContain("Geheimwort-4711");
    expect(alles).not.toContain("geheime-id-815");
    for (const k of sicht.konten) expect(alles).not.toContain(k.bezeichnung);
  });
});

describe("Die Kommandozeile für Agenten", () => {
  async function befehl(...argumente: string[]) {
    const ausgabe: string[] = [];
    const code = await geraeteBefehl(argumente, {
      umgebung: { MM_SCHLUESSELDATEI: konfig.schluesselDatei, MM_DATEI: konfig.datei },
      ausgabe: (z) => void ausgabe.push(z),
      jetzt: () => uhr,
    });
    return { code, text: ausgabe.join("\n"), ausgabe };
  }

  it("agent-anlegen zeigt das Token genau einmal, speichert nur den Hash, und der Agent ist sofort frei", async () => {
    const neu = await befehl("agent-anlegen", "Küchen-Agent", "--rechte", "lesen");
    expect(neu.code).toBe(0);
    expect(neu.text).toContain("nur jetzt angezeigt");
    const token = neu.ausgabe.at(-1)!;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    // In der Datenbank steht nur der Hash.
    const zeilen = await laufend.db.select<{ token_hash: string; art: string; rechte: string; freigegeben_am: string | null }[]>(
      "SELECT token_hash, art, rechte, freigegeben_am FROM geraet WHERE name = 'Küchen-Agent'",
    );
    expect(zeilen).toHaveLength(1);
    expect(zeilen[0]!.token_hash).not.toContain(token);
    expect(zeilen[0]!).toMatchObject({ art: "agent", rechte: '["lesen"]' });
    expect(zeilen[0]!.freigegeben_am).not.toBeNull();

    // Die Liste zeigt Art und Rechte, aber nie das Token.
    const liste = await befehl("liste");
    expect(liste.text).toMatch(/agent\[lesen\]\s+Küchen-Agent/);
    expect(liste.text).not.toContain(token);

    const client = await verbinden(token);
    expect((await client.listTools()).tools.length).toBe(WERKZEUGE.length);
  });

  it("agent-anlegen braucht --rechte und nimmt nur bekannte; ein Fehler legt nichts an", async () => {
    const ohne = await befehl("agent-anlegen", "Ohne Rechte");
    expect(ohne.code).toBe(2);
    expect(ohne.text).toContain("Aufruf:");
    const falsch = await befehl("agent-anlegen", "Tippfehler", "--rechte", "lessen");
    expect(falsch.code).toBe(1);
    expect(falsch.text).toContain("Unbekanntes Recht: lessen");
    expect(falsch.text).toContain(`Bekannt: ${RECHTE_NAMEN.join(", ")}`);
    const leer = await befehl("agent-anlegen", "Leer", "--rechte", " , ");
    expect(leer.code).toBe(1);
    const steuer = await befehl("agent-anlegen", "Bö\u001bse", "--rechte", "lesen");
    expect(steuer.code).toBe(1);
    const n = await laufend.db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM geraet WHERE art = 'agent'");
    expect(n[0]!.n).toBe(0);
  });

  it("rechte ändert die Liste eines Agenten, nicht die eines Geräts; widerrufen gilt auch für Agenten", async () => {
    const neu = await befehl("agent-anlegen", "Wechselnder", "--rechte", "lesen");
    const token = neu.ausgabe.at(-1)!;
    const id = (await laufend.db.select<{ id: string }[]>("SELECT id FROM geraet WHERE name = 'Wechselnder'"))[0]!.id;

    const falsch = await befehl("rechte", id.slice(0, 8), "lesen,schreiben");
    expect(falsch.code).toBe(1);
    expect(falsch.text).toContain("Unbekanntes Recht: schreiben");
    const ok = await befehl("rechte", id.slice(0, 8), "lesen");
    expect(ok.code).toBe(0);
    expect(ok.text).toContain("lesen");

    const g = await anmelden(laufend.db, "Handy", uhr);
    await freigeben(laufend.db, g.freigabecode, uhr);
    const geraetId = (await laufend.db.select<{ id: string }[]>("SELECT id FROM geraet WHERE name = 'Handy'"))[0]!.id;
    const geraet = await befehl("rechte", geraetId.slice(0, 8), "lesen");
    expect(geraet.code).toBe(1);
    // Ein Gerät kennt `verwalten`, nicht `lesen` — der Katalog gehört der Art.
    expect(geraet.text).toContain("Das Recht lesen gibt es nur für Agenten");
    expect(geraet.text).toContain("Bekannt: verwalten");

    const client = await verbinden(token);
    await rufen(client, "konten");
    const weg = await befehl("widerrufen", id.slice(0, 8));
    expect(weg.code).toBe(0);
    expect((await befehl("liste")).text).toMatch(/widerrufen\s+agent\[lesen\]/);
    await expect(verbinden(token)).rejects.toThrow();
    // Ein widerrufener Zugang lässt sich nicht noch einmal ändern.
    expect((await befehl("rechte", id.slice(0, 8), "lesen")).code).toBe(1);
  });

  it("die Liste zeigt Geräte weiter als Geräte", async () => {
    const g = await anmelden(laufend.db, "Tablet", uhr);
    await freigeben(laufend.db, g.freigabecode, uhr);
    expect((await befehl("liste")).text).toMatch(/freigegeben\s+gerät\s+Tablet/);
  });
});

describe("Die beiden Lauscher", () => {
  it("beide Lauscher sind verschieden, und das Herunterfahren schliesst beide", async () => {
    expect(laufend.mcpPort).toBeDefined();
    expect(laufend.mcpPort).not.toBe(laufend.port);
    const mcp = laufend.mcpPort!;
    const app = laufend.port;
    expect(laufend.server.listening).toBe(true);
    expect(laufend.mcpServer!.listening).toBe(true);
    await laufend.herunterfahren();
    expect(laufend.server.listening).toBe(false);
    expect(laufend.mcpServer!.listening).toBe(false);
    await expect(fetch(`http://127.0.0.1:${mcp}/health`)).rejects.toThrow();
    await expect(fetch(`http://127.0.0.1:${app}/health`)).rejects.toThrow();
    // afterEach fährt noch einmal herunter; die Datenbank ist schon zu, und das darf nicht stören.
    laufend = await starten({ ...konfig, datei: join(ordner, `db-neu${zaehler++}.db`), spielstand: false });
  });
});
