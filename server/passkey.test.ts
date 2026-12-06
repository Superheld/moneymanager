// Die App-Sperre des Fensters im Ganzen: echtes SQLCipher, der erfundene Spielstand, ein
// echter `node:http`-Server auf Port 0, echte `fetch`-Aufrufe — und ein Authenticator in
// Software (`softwareAuthenticator.ts`), der echte WebAuthn-Antworten mit WebCrypto erzeugt.
// Nichts an der Prüfung ist ersetzt: die Bibliothek des Servers sieht, was ein iPhone sendet.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KOPF_LEITUNG, LEITUNG_VERSION } from "../src/adapters/leitung/version";
import type { VerwaltungZugang } from "../src/adapters/leitung/verwaltungsform";
import { geraeteBefehl } from "./befehle";
import { agentAnlegen, auflisten, freigeben } from "./geraete";
import { passwortSetzen } from "./passwort";
import { MAX_PASSKEYS, ursprungLesen } from "./passkey";
import { codeAusSchluessel } from "./schluessel";
import { COOKIE_SITZUNG, HOECHSTDAUER_MS, KOPF_SITZUNG, LEERLAUF_MS } from "./sitzung";
import { koepfeMit, sitzungAusAntwort } from "./testSitzung";
import { MAX_FEHLVERSUCHE } from "./sperre";
import { SoftwareAuthenticator, type Abweichung } from "./softwareAuthenticator";
import { konfigurationLesen, starten, type Konfiguration, type LaufenderServer } from "./start";

const TESTCODE = codeAusSchluessel(new Uint8Array(32).fill(0x6a));
const PASSWORT = "ein-langes-server-passwort"; // privacy-ok
const LEICHT = { N: 1024, r: 8, p: 1 };
/** Der Name dieses Servers, wie ihn der Betreiber einträgt (die Tests fragen unter 127.0.0.1; WebAuthn sieht nur diesen). */
const HERKUNFT = "https://pi.beispiel.ts.net:8443";
const RP_ID = "pi.beispiel.ts.net";

const ordner = mkdtempSync(join(tmpdir(), "mm-passkey-"));
afterAll(() => rmSync(ordner, { recursive: true, force: true }));

let zaehler = 0;
let uhr = new Date("2026-12-06T12:00:00.000Z");
let laufend: LaufenderServer;
let aktuell: Konfiguration;
const protokoll: string[] = [];
const clients: Client[] = [];

function konfig(ueberschreibe: Partial<Konfiguration> = {}): Konfiguration {
  const nr = zaehler++;
  const schluesselDatei = join(ordner, `code${nr}`);
  writeFileSync(schluesselDatei, `${TESTCODE}\n`);
  return {
    datei: join(ordner, `db${nr}.db`),
    schluesselDatei,
    spielstand: true,
    port: 0,
    host: "127.0.0.1",
    mcpPort: 0,
    mcpHost: "127.0.0.1",
    ursprung: ursprungLesen(HERKUNFT),
    leitung: { jetzt: () => uhr },
    ...ueberschreibe,
  };
}

async function neuStarten(ueberschreibe: Partial<Konfiguration> = {}): Promise<void> {
  await laufend.herunterfahren();
  aktuell = konfig(ueberschreibe);
  laufend = await starten(aktuell);
}

beforeEach(async () => {
  uhr = new Date("2026-12-06T12:00:00.000Z");
  protokoll.length = 0;
  for (const art of ["log", "error", "warn"] as const) {
    vi.spyOn(console, art).mockImplementation((...a: unknown[]) => void protokoll.push(a.map(String).join(" ")));
  }
  aktuell = konfig();
  laufend = await starten(aktuell);
});
afterEach(async () => {
  for (const c of clients.splice(0)) await c.close().catch(() => undefined);
  await laufend.herunterfahren();
  vi.restoreAllMocks();
});

const url = (pfad: string) => `http://127.0.0.1:${laufend.port}${pfad}`;
const KOPF = { "content-type": "application/json", [KOPF_LEITUNG]: String(LEITUNG_VERSION) };

function post(pfad: string, optionen: { cookie?: string; token?: string; koerper?: unknown } = {}): Promise<Response> {
  return fetch(url(pfad), {
    method: "POST",
    headers: {
      ...KOPF,
      ...(optionen.cookie ? koepfeMit(optionen.cookie) : {}),
      ...(optionen.token ? { authorization: `Bearer ${optionen.token}` } : {}),
    },
    body: JSON.stringify(optionen.koerper ?? {}),
  });
}

const aufruf = (cookie: string) => post("/api/aufruf/einstellungen", { cookie, koerper: [] });
const json = async <T = Record<string, unknown>>(a: Response) => (await a.json()) as T;

/** Das Cookie, wie es der Browser zurückschickt: der Teil vor dem ersten Semikolon. */
const cookieTeil = (a: Response, name: string): string | null => {
  const z = a.headers.getSetCookie().find((c) => c.startsWith(`${name}=`));
  return z ? z.split(";")[0]! : null;
};

interface Fenster {
  /** `mm_geraet=…` */
  readonly cookie: string;
  readonly token: string;
  readonly id: string;
}

/** Ein Gerät, das sich wie das Fenster anmeldet (Cookie) und am Server freigegeben wird. */
async function neuesFenster(name = "iPhone", rechte: string[] = []): Promise<Fenster> {
  const a = await fetch(url("/api/anmelden"), { method: "POST", headers: KOPF, body: JSON.stringify({ geraetename: name, cookie: true }) });
  expect(a.status).toBe(201);
  const cookie = cookieTeil(a, "mm_geraet")!;
  const { freigabecode } = await json<{ freigabecode: string }>(a);
  const g = await freigeben(laufend.db, freigabecode, uhr, rechte as never);
  return { cookie, token: cookie.split("=")[1]!, id: g.id };
}

/** Ein Gerät wie die Desktop-App: Token im Körper, Kopf `Authorization`. */
async function neueApp(name = "Desktop", verwalter = false): Promise<{ token: string; id: string }> {
  const a = await post("/api/anmelden", { koerper: { geraetename: name } });
  const { token, freigabecode } = await json<{ token: string; freigabecode: string }>(a);
  const g = await freigeben(laufend.db, freigabecode, uhr, verwalter ? ["verwalten"] : []);
  return { token, id: g.id };
}

async function neuerAuthenticator(): Promise<SoftwareAuthenticator> {
  return SoftwareAuthenticator.neu(HERKUNFT, RP_ID);
}

/** Richtet einen Passkey ein und liefert das Cookie der Sitzung. */
async function einrichten(f: Fenster, auth: SoftwareAuthenticator, abweichung: Abweichung = {}, vorhandeneSitzung?: string) {
  const cookie = vorhandeneSitzung ? `${f.cookie}; ${vorhandeneSitzung}` : f.cookie;
  const start = await post("/api/passkey/einrichten-start", { cookie });
  if (start.status !== 200) return { start, ende: undefined, sitzung: null };
  const optionen = await json<{ challenge: string }>(start);
  const ende = await post("/api/passkey/einrichten-ende", { cookie, koerper: { antwort: await auth.registrieren(optionen, abweichung) } });
  return { start, ende, sitzung: await sitzungAusAntwort(ende) };
}

async function entsperren(f: Fenster, auth: SoftwareAuthenticator, abweichung: Abweichung = {}) {
  const start = await post("/api/passkey/entsperren-start", { cookie: f.cookie });
  const optionen = await json<{ challenge: string }>(start);
  const antwort = await auth.bestaetigen(optionen, abweichung);
  const ende = await post("/api/passkey/entsperren-ende", { cookie: f.cookie, koerper: { antwort } });
  return { start, optionen, antwort, ende, sitzung: await sitzungAusAntwort(ende) };
}

/** Ein entsperrtes Fenster: Gerätecookie plus Sitzung in einer Kopfzeile. */
async function entsperrtesFenster(name = "iPhone", rechte: string[] = []) {
  const f = await neuesFenster(name, rechte);
  const auth = await neuerAuthenticator();
  const { sitzung } = await einrichten(f, auth);
  expect(sitzung).not.toBeNull();
  return { f, auth, cookie: `${f.cookie}; ${sitzung!}`, sitzung: sitzung! };
}

const minuten = (n: number) => n * 60 * 1000;

describe("Ein Fenster-Gerät ohne Sitzung bekommt keine Daten", () => {
  it("Leitung und Verwaltung antworten 401 appGesperrt — erst ohne Passkey „fehlt“, dann mit Passkey „vorhanden“", async () => {
    const f = await neuesFenster("iPhone", ["verwalten"]);
    for (const pfad of ["/api/aufruf/einstellungen", "/api/verwaltung/ich", "/api/verwaltung/geraete"]) {
      const a = await post(pfad, { cookie: f.cookie, koerper: pfad.includes("aufruf") ? [] : {} });
      expect(a.status, pfad).toBe(401);
      expect(await json(a), pfad).toEqual({ fehler: "appGesperrt", passkey: "fehlt" });
    }
    const auth = await neuerAuthenticator();
    await einrichten(f, auth);
    // Das Cookie allein, ohne die Sitzung, ist wieder gesperrt — jetzt mit „vorhanden“.
    const a = await aufruf(f.cookie);
    expect(a.status).toBe(401);
    expect(await json(a)).toEqual({ fehler: "appGesperrt", passkey: "vorhanden" });
  });

  it("mit der Sitzung kommen Leitung und Verwaltung durch", async () => {
    const { cookie } = await entsperrtesFenster("iPhone", ["verwalten"]);
    expect((await aufruf(cookie)).status).toBe(200);
    expect((await post("/api/verwaltung/ich", { cookie })).status).toBe(200);
  });

  it("die Sitzung allein, ohne das Geräte-Cookie, öffnet nichts", async () => {
    const { sitzung } = await entsperrtesFenster();
    expect((await aufruf(sitzung)).status).toBe(401);
  });

  it("eine Sitzung gilt nur für ihr Gerät: Cookie von B mit der Sitzung von A bleibt gesperrt", async () => {
    const a = await entsperrtesFenster("A");
    const b = await neuesFenster("B");
    await einrichten(b, await neuerAuthenticator());
    const gemischt = `${b.cookie}; ${a.sitzung}`;
    const antwort = await aufruf(gemischt);
    expect(antwort.status).toBe(401);
    expect(await json(antwort)).toMatchObject({ fehler: "appGesperrt" });
    // A selbst bleibt offen: der Fehlgriff hat seine Sitzung nicht verbraucht.
    expect((await aufruf(a.cookie)).status).toBe(200);
  });

  it("ein erfundenes Sitzungstoken öffnet nichts", async () => {
    const f = await neuesFenster();
    await einrichten(f, await neuerAuthenticator());
    expect((await aufruf(`${f.cookie}; sitzung=${"x".repeat(43)}`)).status).toBe(401);
  });

  it("ohne MM_URSPRUNG bleibt das Fenster gesperrt: kein stiller Rückfall auf „ohne Sperre“", async () => {
    await neuStarten({ ursprung: undefined });
    const f = await neuesFenster();
    const a = await aufruf(f.cookie);
    expect(a.status).toBe(401);
    expect(await json(a)).toEqual({ fehler: "appGesperrt", passkey: "nichtKonfiguriert" });
    // Einrichten geht ohne den Namen nicht, und es sagt, woran es liegt.
    expect((await post("/api/passkey/einrichten-start", { cookie: f.cookie })).status).toBe(409);
  });
});

describe("Die Sitzung läuft ab", () => {
  it("nach Untätigkeit — und jede Anfrage verlängert", async () => {
    const { cookie } = await entsperrtesFenster();
    // Zweimal knapp unter der Grenze: die Sitzung wird gleitend verlängert.
    uhr = new Date(uhr.getTime() + LEERLAUF_MS - 1000);
    expect((await aufruf(cookie)).status).toBe(200);
    uhr = new Date(uhr.getTime() + LEERLAUF_MS - 1000);
    expect((await aufruf(cookie)).status).toBe(200);
    // Dann länger als die Frist ohne Anfrage: vorbei, und sie kommt auch nicht wieder.
    uhr = new Date(uhr.getTime() + LEERLAUF_MS + 1000);
    const a = await aufruf(cookie);
    expect(a.status).toBe(401);
    expect(await json(a)).toEqual({ fehler: "appGesperrt", passkey: "vorhanden" });
    uhr = new Date(uhr.getTime() - minuten(10));
    expect((await aufruf(cookie)).status).toBe(401);
  });

  it("nach der Höchstdauer, auch wenn sie ständig benutzt wird", async () => {
    const { cookie } = await entsperrtesFenster();
    const ende = uhr.getTime() + HOECHSTDAUER_MS;
    // Alle zehn Minuten eine Anfrage, bis kurz vor der Höchstdauer.
    while (uhr.getTime() + minuten(10) < ende) {
      uhr = new Date(uhr.getTime() + minuten(10));
      expect((await aufruf(cookie)).status).toBe(200);
    }
    uhr = new Date(ende + 1000);
    expect((await aufruf(cookie)).status).toBe(401);
  });

  it("nach einem Neustart des Servers sind alle Sitzungen weg", async () => {
    const { cookie } = await entsperrtesFenster();
    expect((await aufruf(cookie)).status).toBe(200);
    // Derselbe Bestand, neuer Prozess: die Datei bleibt, der Speicher nicht.
    await laufend.herunterfahren();
    aktuell = { ...aktuell, spielstand: false };
    laufend = await starten(aktuell);
    expect((await aufruf(cookie)).status).toBe(401);
  });

  it("Abmelden und Sperren beenden die Sitzung sofort", async () => {
    const e = await entsperrtesFenster();
    const sperren = await post("/api/passkey/sperren", { cookie: e.cookie });
    expect(sperren.status).toBe(200);
    expect((await aufruf(e.cookie)).status).toBe(401);

    const zweites = await entsperrtesFenster("Zweites");
    expect((await post("/api/abmelden", { cookie: zweites.cookie })).status).toBe(200);
    expect((await aufruf(zweites.cookie)).status).toBe(401);
  });
});

describe("Die Sitzung lebt im Speicher der Seite, nicht im Cookie", () => {
  it("das Entsperren gibt das Token im Körper heraus und setzt kein Sitzungs-Cookie mit Wert", async () => {
    const f = await neuesFenster();
    const auth = await neuerAuthenticator();
    const r = await einrichten(f, auth);
    const k = await json<{ zustand: string; sitzung: string }>(r.ende!);
    expect(k.zustand).toBe("entsperrt");
    expect(k.sitzung).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const e = await entsperren(f, auth);
    for (const antwort of [r.ende!, e.ende]) {
      const mit = antwort.headers.getSetCookie().filter((c) => c.startsWith(`${COOKIE_SITZUNG}=`) && !c.startsWith(`${COOKIE_SITZUNG}=;`));
      expect(mit).toEqual([]);
    }
  });

  it("Sitzung im Kopf plus Geräte-Cookie kommt durch", async () => {
    const { cookie } = await entsperrtesFenster();
    expect((await aufruf(cookie)).status).toBe(200);
  });

  it("nur das Geräte-Cookie wird abgewiesen — auch mit einem alten mm_sitzung-Cookie, selbst mit dem echten Token darin", async () => {
    const e = await entsperrtesFenster();
    const token = e.sitzung.split("=")[1]!;
    expect((await aufruf(e.f.cookie)).status).toBe(401);
    expect((await aufruf(`${e.f.cookie}; ${COOKIE_SITZUNG}=${token}`)).status).toBe(401);
    // Mit dem Kopf geht dasselbe Token durch: es zählt der Weg, nicht der Wert.
    expect((await aufruf(e.cookie)).status).toBe(200);
  });

  it("eine Sitzung im Kopf mit dem Cookie eines anderen Geräts wird abgewiesen", async () => {
    const a = await entsperrtesFenster("A");
    const b = await entsperrtesFenster("B");
    expect((await aufruf(`${b.f.cookie}; ${a.sitzung}`)).status).toBe(401);
    expect((await aufruf(a.cookie)).status).toBe(200);
  });

  it("die Sitzung im Kopf ohne Geräte-Cookie öffnet nichts, und mit dem Token im Authorization-Kopf bleibt ein Fenster-Gerät draussen", async () => {
    const e = await entsperrtesFenster();
    expect((await aufruf(e.sitzung)).status).toBe(401);
    const a = await post("/api/aufruf/einstellungen", { token: e.f.token, cookie: e.sitzung, koerper: [] });
    expect(a.status).toBe(401);
  });

  it("räumt das alte Sitzungs-Cookie beim nächsten Kontakt ab (Path=/, wie es gesetzt wurde)", async () => {
    const f = await neuesFenster();
    const r = await post("/api/passkey/status", { cookie: `${f.cookie}; ${COOKIE_SITZUNG}=${"y".repeat(43)}` });
    const z = r.headers.getSetCookie().find((c) => c.startsWith(`${COOKIE_SITZUNG}=;`))!;
    expect(z).toBeDefined();
    expect(z.split(";").map((t) => t.trim())).toEqual(expect.arrayContaining(["HttpOnly", "Secure", "SameSite=Strict", "Path=/", "Max-Age=0"]));
    // Ohne altes Cookie kommt keines.
    const sauber = await post("/api/passkey/status", { cookie: f.cookie });
    expect(sauber.headers.getSetCookie().some((c) => c.startsWith(`${COOKIE_SITZUNG}=`))).toBe(false);
  });

  it("der Kopf trägt nur die Form eines Tokens: Müll öffnet nichts", async () => {
    const e = await entsperrtesFenster();
    const roh = (wert: string) =>
      fetch(url("/api/aufruf/einstellungen"), { method: "POST", headers: { ...KOPF, cookie: e.f.cookie, [KOPF_SITZUNG]: wert }, body: "[]" });
    for (const wert of ["", "kurz", "x y z", "a".repeat(200)]) expect((await roh(wert)).status, wert).toBe(401);
  });
});

describe("Herausforderungen sind einmalig und kurzlebig", () => {
  it("eine Bestätigung lässt sich nicht wiederholen, auch nicht mit derselben Antwort", async () => {
    const f = await neuesFenster();
    const auth = await neuerAuthenticator();
    await einrichten(f, auth);
    const e = await entsperren(f, auth);
    expect(e.ende.status).toBe(200);
    const nochmal = await post("/api/passkey/entsperren-ende", { cookie: f.cookie, koerper: { antwort: e.antwort } });
    expect(nochmal.status).toBe(400);
    expect(await json(nochmal)).toEqual({ fehler: "verfallen" });
  });

  it("eine neue Herausforderung macht die vorige ungültig", async () => {
    const f = await neuesFenster();
    const auth = await neuerAuthenticator();
    await einrichten(f, auth);
    const erste = await json<{ challenge: string }>(await post("/api/passkey/entsperren-start", { cookie: f.cookie }));
    const zweite = await json<{ challenge: string }>(await post("/api/passkey/entsperren-start", { cookie: f.cookie }));
    expect(zweite.challenge).not.toBe(erste.challenge);
    // Die Antwort auf die erste Herausforderung passt nicht zur zweiten, die jetzt gilt.
    const alt = await post("/api/passkey/entsperren-ende", { cookie: f.cookie, koerper: { antwort: await auth.bestaetigen(erste) } });
    expect(alt.status).toBe(400);
  });

  it("nach zwei Minuten ist sie verfallen", async () => {
    const f = await neuesFenster();
    const auth = await neuerAuthenticator();
    await einrichten(f, auth);
    const optionen = await json<{ challenge: string }>(await post("/api/passkey/entsperren-start", { cookie: f.cookie }));
    const antwort = await auth.bestaetigen(optionen);
    uhr = new Date(uhr.getTime() + minuten(2) + 1000);
    const ende = await post("/api/passkey/entsperren-ende", { cookie: f.cookie, koerper: { antwort } });
    expect(ende.status).toBe(400);
    expect(await json(ende)).toEqual({ fehler: "verfallen" });
  });

  it("die Herausforderung gehört zu einem Gerät: die eines anderen taugt nicht", async () => {
    const a = await neuesFenster("A");
    const b = await neuesFenster("B");
    const authA = await neuerAuthenticator();
    const authB = await neuerAuthenticator();
    await einrichten(a, authA);
    await einrichten(b, authB);
    const optionenA = await json<{ challenge: string }>(await post("/api/passkey/entsperren-start", { cookie: a.cookie }));
    // B holt keine eigene und schickt die Antwort von A auf A's Herausforderung.
    const ende = await post("/api/passkey/entsperren-ende", { cookie: b.cookie, koerper: { antwort: await authA.bestaetigen(optionenA) } });
    expect(ende.status).toBe(400);
  });

  it("beim Einrichten ebenso einmalig", async () => {
    const f = await neuesFenster();
    const auth = await neuerAuthenticator();
    const optionen = await json<{ challenge: string }>(await post("/api/passkey/einrichten-start", { cookie: f.cookie }));
    const antwort = await auth.registrieren(optionen);
    expect((await post("/api/passkey/einrichten-ende", { cookie: f.cookie, koerper: { antwort } })).status).toBe(200);
    // Ein zweites Mal mit derselben Antwort: keine Herausforderung mehr da. (Das Gerät hat jetzt
    // einen Passkey und bräuchte die Sitzung — die gilt, also kommt es bis zur Prüfung.)
    const sitzung = (await entsperren(f, auth)).sitzung!;
    const nochmal = await post("/api/passkey/einrichten-ende", { cookie: `${f.cookie}; ${sitzung}`, koerper: { antwort } });
    expect(nochmal.status).toBe(400);
  });
});

describe("Falsche Herkunft, falsche RP-ID, fehlende User Verification", () => {
  it("beim Einrichten abgelehnt — und nichts gespeichert", async () => {
    for (const abweichung of [
      { herkunft: "https://boese.example" },
      { herkunft: "https://pi.beispiel.ts.net" }, // derselbe Rechner, anderer Port
      { herkunft: "http://pi.beispiel.ts.net:8443" },
      { rpId: "boese.example" },
      { verifiziert: false },
    ] satisfies Abweichung[]) {
      const f = await neuesFenster();
      const r = await einrichten(f, await neuerAuthenticator(), abweichung);
      expect(r.ende!.status, JSON.stringify(abweichung)).toBe(400);
      expect(await json(r.ende!)).toEqual({ fehler: "abgelehnt" });
      expect(r.sitzung).toBeNull();
      expect((await aufruf(f.cookie)).status).toBe(401);
      const zeile = (await auflisten(laufend.db, uhr)).find((z) => z.id === f.id)!;
      expect(zeile.passkeys).toBe(0);
    }
  });

  it("beim Entsperren abgelehnt", async () => {
    const f = await neuesFenster();
    const auth = await neuerAuthenticator();
    await einrichten(f, auth);
    for (const abweichung of [
      { herkunft: "https://boese.example" },
      { rpId: "boese.example" },
      { verifiziert: false },
      { herausforderung: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" },
    ] satisfies Abweichung[]) {
      const e = await entsperren(f, auth, abweichung);
      expect(e.ende.status, JSON.stringify(abweichung)).toBe(400);
      expect(e.sitzung).toBeNull();
    }
    // Der Normalfall geht weiter: die Fehlversuche haben nichts verstellt.
    expect((await entsperren(f, auth)).ende.status).toBe(200);
  });

  it("ein Passkey eines anderen Geräts öffnet dieses nicht", async () => {
    const a = await neuesFenster("A");
    const b = await neuesFenster("B");
    const authA = await neuerAuthenticator();
    await einrichten(a, authA);
    await einrichten(b, await neuerAuthenticator());
    const e = await entsperren(b, authA);
    expect(e.ende.status).toBe(400);
    expect(e.sitzung).toBeNull();
  });

  it("ein anderer Schlüssel unter derselben Credential-ID wird an der Signatur erkannt", async () => {
    const f = await neuesFenster();
    const echt = await neuerAuthenticator();
    await einrichten(f, echt);
    const faelscher = await neuerAuthenticator();
    const e = await entsperren(f, faelscher, { credentialId: echt.id });
    expect(e.ende.status).toBe(400);
  });

  it("ohne User Verification verlangt schon die Optionen `required`", async () => {
    const f = await neuesFenster();
    const start = await json<{ authenticatorSelection: { userVerification: string; authenticatorAttachment: string }; rp: { id: string } }>(
      await post("/api/passkey/einrichten-start", { cookie: f.cookie }),
    );
    expect(start.authenticatorSelection.userVerification).toBe("required");
    expect(start.authenticatorSelection.authenticatorAttachment).toBe("platform");
    // RP-ID aus der Konfiguration, nicht aus der Anfrage.
    expect(start.rp.id).toBe(RP_ID);
    await einrichten(f, await neuerAuthenticator());
    const get = await json<{ userVerification: string; rpId: string; allowCredentials: unknown[] }>(
      await post("/api/passkey/entsperren-start", { cookie: f.cookie }),
    );
    expect(get.userVerification).toBe("required");
    expect(get.rpId).toBe(RP_ID);
    expect(get.allowCredentials).toHaveLength(1);
  });

  it("der Host-Kopf der Anfrage ändert nichts: RP-ID und Herkunft stammen aus der Konfiguration", async () => {
    const f = await neuesFenster();
    const r = await fetch(url("/api/passkey/einrichten-start"), {
      method: "POST",
      headers: { ...KOPF, cookie: f.cookie, host: "boese.example", "x-forwarded-host": "boese.example", origin: "https://boese.example" },
      body: "{}",
    });
    // `fetch` darf `host` nicht setzen; kommt er an, ändert er nichts, kommt er nicht an, auch nicht.
    expect(r.status).toBe(200);
    expect((await json<{ rp: { id: string } }>(r)).rp.id).toBe(RP_ID);
  });

  it("fünf Fehlversuche sperren das Entsperren — auch für den richtigen Versuch", async () => {
    const f = await neuesFenster();
    const auth = await neuerAuthenticator();
    await einrichten(f, auth);
    let letzte: Response | undefined;
    for (let i = 0; i < MAX_FEHLVERSUCHE; i++) letzte = (await entsperren(f, auth, { verifiziert: false })).ende;
    expect(letzte!.status).toBe(429);
    expect((await json<{ wartenSekunden: number }>(letzte!)).wartenSekunden).toBeGreaterThan(0);
    expect((await entsperren(f, auth)).ende.status).toBe(429);
    // Nach der Sperrzeit geht es wieder.
    uhr = new Date(uhr.getTime() + minuten(16));
    expect((await entsperren(f, auth)).ende.status).toBe(200);
  });
});

describe("Ein Gerät mit Passkey kann sich keinen zweiten ohne Sitzung dazulegen", () => {
  it("einrichten-start verlangt die Sitzung, sobald es einen Passkey gibt; mit ihr geht es bis zur Grenze", async () => {
    const e = await entsperrtesFenster();
    const ohne = await post("/api/passkey/einrichten-start", { cookie: e.f.cookie });
    expect(ohne.status).toBe(401);
    expect(await json(ohne)).toEqual({ fehler: "appGesperrt", passkey: "vorhanden" });
    for (let i = 1; i < MAX_PASSKEYS; i++) {
      const r = await einrichten(e.f, await neuerAuthenticator(), {}, e.sitzung);
      expect(r.ende!.status, `Passkey ${i + 1}`).toBe(200);
    }
    const zuViele = await post("/api/passkey/einrichten-start", { cookie: e.cookie });
    expect(zuViele.status).toBe(409);
    expect(await json(zuViele)).toEqual({ fehler: "zuVielePasskeys" });
  });

  it("eine Credential-ID lässt sich nicht zweimal einrichten", async () => {
    const e = await entsperrtesFenster();
    const doppelt = await einrichten(e.f, e.auth, {}, e.sitzung);
    // `excludeCredentials` hält sie schon im Browser fern; der Server lehnt sie trotzdem ab.
    expect(doppelt.ende!.status).toBe(400);
  });
});

describe("Der Umgehungsversuch: das Fenster setzt sein Token in den Kopf", () => {
  it("ein Fenster-Gerät mit Token im Kopf wird abgewiesen — mit derselben Antwort wie ein unbekanntes Token", async () => {
    const e = await entsperrtesFenster("iPhone", ["verwalten"]);
    const unbekannt = await post("/api/aufruf/einstellungen", { token: "U".repeat(43), koerper: [] });
    for (const [pfad, koerper] of [["/api/aufruf/einstellungen", []], ["/api/verwaltung/ich", {}], ["/api/verwaltung/geraete", {}]] as const) {
      // Selbst MIT gültiger Sitzung im Cookie daneben: der Kopf gilt, und für den gilt die Regel des Kopfes.
      const mitKopf = await post(pfad, { token: e.f.token, cookie: e.sitzung, koerper });
      const nurKopf = await post(pfad, { token: e.f.token, koerper });
      expect(mitKopf.status, pfad).toBe(401);
      expect(nurKopf.status, pfad).toBe(401);
      expect(await mitKopf.text(), pfad).toBe('{"fehler":"nicht angemeldet"}');
    }
    expect(await unbekannt.text()).toBe('{"fehler":"nicht angemeldet"}');
    expect(protokoll.join("\n")).toContain('Fenster-Gerät "iPhone" hat mit dem Token im Kopf gerufen');
  });

  it("auch vor dem Einrichten des Passkeys: das Token im Kopf öffnet ein Fenster nicht", async () => {
    const f = await neuesFenster();
    expect((await post("/api/aufruf/einstellungen", { token: f.token, koerper: [] })).status).toBe(401);
  });

  it("die Passkey-Endpunkte kennen das Token im Kopf nicht", async () => {
    const f = await neuesFenster();
    for (const aktion of ["status", "einrichten-start", "entsperren-start", "sperren"]) {
      const a = await post(`/api/passkey/${aktion}`, { token: f.token });
      expect(a.status, aktion).toBe(401);
    }
  });

  it("ein Gerät aus der Zeit vor Migration 95 (Eingang unbekannt) wird beim ersten Cookie-Aufruf zum Fenster", async () => {
    // Wie es sie heute gibt: freigegeben, ohne Eingang.
    const a = await post("/api/anmelden", { koerper: { geraetename: "Altes Handy" } });
    const { token, freigabecode } = await json<{ token: string; freigabecode: string }>(a);
    const g = await freigeben(laufend.db, freigabecode, uhr);
    await laufend.db.execute("UPDATE geraet SET eingang = NULL WHERE id = $1", [g.id]);
    // Mit dem Kopf geht es weiter, solange es sich nicht als Fenster zeigt (so sieht die Desktop-App aus).
    expect((await post("/api/aufruf/einstellungen", { token, koerper: [] })).status).toBe(200);
    // Das Cookie verlangt den Passkey …
    const cookie = `mm_geraet=${token}`;
    const gesperrt = await aufruf(cookie);
    expect(gesperrt.status).toBe(401);
    expect(await json(gesperrt)).toEqual({ fehler: "appGesperrt", passkey: "fehlt" });
    // … und ab da ist es ein Fenster: der Kopf gilt nicht mehr.
    expect((await post("/api/aufruf/einstellungen", { token, koerper: [] })).status).toBe(401);
    const zeile = (await auflisten(laufend.db, uhr)).find((z) => z.id === g.id)!;
    expect(zeile.eingang).toBe("fenster");
    // Es richtet seinen Passkey mit dem Cookie ein, wie es die Oberfläche tut.
    const neu = await einrichten({ cookie, token, id: g.id }, await neuerAuthenticator());
    expect(neu.ende!.status).toBe(200);
  });

  it("ein Gerät der Desktop-App kann mit einem Cookie nichts erreichen (es gibt keinen zweiten Weg für dieselbe Art)", async () => {
    const app = await neueApp();
    const a = await aufruf(`mm_geraet=${app.token}`);
    expect(a.status).toBe(401);
    expect(await a.text()).toBe('{"fehler":"nicht angemeldet"}');
    const zeile = (await auflisten(laufend.db, uhr)).find((z) => z.id === app.id)!;
    expect(zeile.eingang).toBe("app");
  });
});

describe("Die Desktop-App bleibt, wie sie war", () => {
  it("Token im Kopf: Leitung und Verwaltung gehen ohne Passkey und ohne Sitzung", async () => {
    const app = await neueApp("Desktop", true);
    expect((await post("/api/aufruf/einstellungen", { token: app.token, koerper: [] })).status).toBe(200);
    expect((await post("/api/verwaltung/ich", { token: app.token })).status).toBe(200);
    const liste = await json<{ geraete: VerwaltungZugang[] }>(await post("/api/verwaltung/geraete", { token: app.token }));
    expect(liste.geraete.find((g) => g.kennung === app.id)!.passkey).toBe("keiner");
  });

  it("sie geht auch mit gesperrten Fenstern daneben und ohne MM_URSPRUNG", async () => {
    await neuesFenster();
    await neuStarten({ ursprung: undefined });
    const app = await neueApp();
    expect((await post("/api/aufruf/einstellungen", { token: app.token, koerper: [] })).status).toBe(200);
  });
});

describe("Agenten und MCP bleiben unberührt", () => {
  it("ein Agent liest über /mcp, während Fenster gesperrt sind; sein Token gilt an der Leitung nicht; ein Cookie gilt an /mcp nicht", async () => {
    const f = await neuesFenster();
    await einrichten(f, await neuerAuthenticator());
    const agent = await agentAnlegen(laufend.db, "Agent", ["lesen"], uhr);
    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${laufend.mcpPort}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${agent.token}` } },
    });
    const client = new Client({ name: "t", version: "0" });
    clients.push(client);
    await client.connect(transport);
    expect((await client.listTools()).tools.length).toBeGreaterThan(0);

    expect((await post("/api/aufruf/einstellungen", { token: agent.token, koerper: [] })).status).toBe(401);
    const mitCookie = await fetch(`http://127.0.0.1:${laufend.mcpPort}/mcp`, {
      method: "POST",
      headers: { cookie: f.cookie, "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(mitCookie.status).toBe(401);
  });
});

describe("Zurücksetzen", () => {
  async function verwalterUndFenster() {
    await passwortSetzen(laufend.db, PASSWORT, uhr, LEICHT);
    const verwalter = await neueApp("Verwalter", true);
    const e = await entsperrtesFenster("Handy");
    return { verwalter, e };
  }
  const zuruecksetzen = (token: string, kennung: string, passwort?: string) =>
    post("/api/verwaltung/passkey-zuruecksetzen", { token, koerper: { kennung, ...(passwort ? { passwort } : {}) } });

  it("die Verwaltung zeigt je Fenster „eingerichtet“ oder „fehlt“", async () => {
    const { verwalter, e } = await verwalterUndFenster();
    const ohne = await neuesFenster("Ohne");
    const liste = (await json<{ geraete: VerwaltungZugang[] }>(await post("/api/verwaltung/geraete", { token: verwalter.token }))).geraete;
    expect(liste.find((g) => g.kennung === e.f.id)!.passkey).toBe("eingerichtet");
    expect(liste.find((g) => g.kennung === ohne.id)!.passkey).toBe("fehlt");
    expect(liste.find((g) => g.kennung === verwalter.id)!.passkey).toBe("keiner");
  });

  it("verlangt das Passwort; danach muss das Gerät neu einrichten — und kommt mit seinem Cookie dazu", async () => {
    const { verwalter, e } = await verwalterUndFenster();
    expect((await aufruf(e.cookie)).status).toBe(200);

    const ohnePasswort = await zuruecksetzen(verwalter.token, e.f.id);
    expect(ohnePasswort.status).toBe(403);
    expect((await json(ohnePasswort)).fehler).toBe("passwortNoetig");
    expect((await aufruf(e.cookie)).status).toBe(200); // nichts geschehen

    const falsch = await zuruecksetzen(verwalter.token, e.f.id, "falsch");
    expect(falsch.status).toBe(403);

    const ok = await zuruecksetzen(verwalter.token, e.f.id, PASSWORT);
    expect(ok.status).toBe(200);

    // Die laufende Sitzung gilt nicht mehr, und es heisst „Passkey fehlt“.
    const gesperrt = await aufruf(e.cookie);
    expect(gesperrt.status).toBe(401);
    expect(await json(gesperrt)).toEqual({ fehler: "appGesperrt", passkey: "fehlt" });
    // Der alte Passkey öffnet nichts mehr.
    expect((await entsperren(e.f, e.auth)).ende.status).toBe(401);
    // Neu einrichten: nur mit dem Geräte-Cookie.
    const neu = await einrichten(e.f, await neuerAuthenticator());
    expect(neu.ende!.status).toBe(200);
    expect((await aufruf(`${e.f.cookie}; ${neu.sitzung!}`)).status).toBe(200);
  });

  it("ein Fenster mit Verwalterrecht kann es ebenso, aber nur mit dem Passwort", async () => {
    await passwortSetzen(laufend.db, PASSWORT, uhr, LEICHT);
    const v = await entsperrtesFenster("Verwalter-Handy", ["verwalten"]);
    const ziel = await entsperrtesFenster("Ziel");
    const ohne = await post("/api/verwaltung/passkey-zuruecksetzen", { cookie: v.cookie, koerper: { kennung: ziel.f.id } });
    expect(ohne.status).toBe(403);
    const mit = await post("/api/verwaltung/passkey-zuruecksetzen", { cookie: v.cookie, koerper: { kennung: ziel.f.id, passwort: PASSWORT } });
    expect(mit.status).toBe(200);
    expect((await aufruf(ziel.cookie)).status).toBe(401);
    expect((await aufruf(v.cookie)).status).toBe(200);
  });

  it("ein Gerät ohne Verwalterrecht darf es nicht; ein Agent hat keine Passkeys; eine unbekannte Kennung ist 404", async () => {
    const { verwalter, e } = await verwalterUndFenster();
    const gewoehnlich = await neueApp("Gewöhnlich");
    expect((await zuruecksetzen(gewoehnlich.token, e.f.id, PASSWORT)).status).toBe(403);
    // Ein gesperrtes Fenster ohne Sitzung kommt gar nicht erst an die Verwaltung.
    const fremd = await neuesFenster("Gesperrt", ["verwalten"]);
    await einrichten(fremd, await neuerAuthenticator());
    expect((await post("/api/verwaltung/passkey-zuruecksetzen", { cookie: fremd.cookie, koerper: { kennung: e.f.id, passwort: PASSWORT } })).status).toBe(401);
    const agent = await agentAnlegen(laufend.db, "Agent", ["lesen"], uhr);
    expect((await zuruecksetzen(verwalter.token, agent.id, PASSWORT)).status).toBe(400);
    expect((await zuruecksetzen(verwalter.token, "ffffffff", PASSWORT)).status).toBe(404);
  });

  it("am Server per Befehl: geraete passkey-zuruecksetzen <kennung>", async () => {
    const e = await entsperrtesFenster("Handy");
    const zeilen: string[] = [];
    const umgebung = { MM_SCHLUESSELDATEI: aktuell.schluesselDatei, MM_DATEI: aktuell.datei };
    const liste: string[] = [];
    expect(await geraeteBefehl(["liste"], { umgebung, ausgabe: (z) => liste.push(z), jetzt: () => uhr })).toBe(0);
    expect(liste.join("\n")).toContain("Passkey");
    expect(await geraeteBefehl(["passkey-zuruecksetzen", e.f.id.slice(0, 8)], { umgebung, ausgabe: (z) => zeilen.push(z), jetzt: () => uhr })).toBe(0);
    expect(zeilen.join("\n")).toContain("zurückgesetzt");
    // Der Server ist ein anderer Prozess: seine Sitzung gilt trotzdem nicht mehr, er fragt bei jeder Anfrage.
    const a = await aufruf(e.cookie);
    expect(a.status).toBe(401);
    expect(await json(a)).toEqual({ fehler: "appGesperrt", passkey: "fehlt" });
    expect(await geraeteBefehl(["passkey-zuruecksetzen"], { umgebung, ausgabe: () => undefined })).toBe(2);
    const agent = await agentAnlegen(laufend.db, "Agent", ["lesen"], uhr);
    expect(await geraeteBefehl(["passkey-zuruecksetzen", agent.id.slice(0, 8)], { umgebung, ausgabe: (z) => zeilen.push(z), jetzt: () => uhr })).toBe(1);
  });

  it("Neu freigeben bleibt daneben möglich: ein neues Gerät richtet seinen eigenen Passkey ein", async () => {
    const { e } = await verwalterUndFenster();
    const neu = await neuesFenster("Neues Handy");
    expect((await einrichten(neu, await neuerAuthenticator())).ende!.status).toBe(200);
    expect((await aufruf(e.cookie)).status).toBe(200);
  });
});

describe("Der Zustand, den die Oberfläche fragt", () => {
  it("status: einrichten, gesperrt, entsperrt, nichtKonfiguriert", async () => {
    const f = await neuesFenster();
    const zustand = async (cookie = f.cookie) => (await json<{ zustand: string }>(await post("/api/passkey/status", { cookie }))).zustand;
    expect(await zustand()).toBe("einrichten");
    const auth = await neuerAuthenticator();
    const r = await einrichten(f, auth);
    expect(await zustand()).toBe("gesperrt");
    expect(await zustand(`${f.cookie}; ${r.sitzung!}`)).toBe("entsperrt");
    expect(await zustand(f.cookie)).toBe("gesperrt");
  });

  it("ohne Geräte-Cookie, mit falschem Cookie, für ein wartendes Gerät: 401 — wie überall", async () => {
    expect((await post("/api/passkey/status")).status).toBe(401);
    expect((await post("/api/passkey/status", { cookie: `mm_geraet=${"z".repeat(43)}` })).status).toBe(401);
    const a = await fetch(url("/api/anmelden"), { method: "POST", headers: KOPF, body: JSON.stringify({ geraetename: "Wartet", cookie: true }) });
    expect((await post("/api/passkey/status", { cookie: cookieTeil(a, "mm_geraet")! })).status).toBe(401);
  });

  it("verlangt wie die Leitung die Version, JSON und POST; kennt keine fremde Aktion", async () => {
    const f = await neuesFenster();
    const roh = (pfad: string, kopf: Record<string, string>, method = "POST") =>
      fetch(url(pfad), { method, headers: { cookie: f.cookie, ...kopf }, body: method === "POST" ? "{}" : undefined });
    expect((await roh("/api/passkey/status", { "content-type": "application/json" })).status).toBe(426);
    expect((await roh("/api/passkey/status", { [KOPF_LEITUNG]: String(LEITUNG_VERSION), "content-type": "text/plain" })).status).toBe(415);
    expect((await roh("/api/passkey/status", KOPF, "GET")).status).toBe(405);
    expect((await roh("/api/passkey/gibtsnicht", KOPF)).status).toBe(404);
  });
});

describe("Im Protokoll steht weder Token noch Sitzung noch Credential", () => {
  it("auch nach Erfolg, Fehlversuch, Sperre, Zurücksetzen und dem Umgehungsversuch", async () => {
    await passwortSetzen(laufend.db, PASSWORT, uhr, LEICHT);
    const verwalter = await neueApp("Verwalter", true);
    const e = await entsperrtesFenster("Protokollprobe");
    await entsperren(e.f, e.auth, { verifiziert: false });
    const ok = await entsperren(e.f, e.auth);
    await post("/api/aufruf/einstellungen", { token: e.f.token, koerper: [] });
    await post("/api/passkey/sperren", { cookie: e.cookie });
    await post("/api/verwaltung/passkey-zuruecksetzen", { token: verwalter.token, koerper: { kennung: e.f.id, passwort: PASSWORT } });
    const alles = protokoll.join("\n");
    for (const geheim of [
      e.f.token,
      e.sitzung.split("=")[1]!,
      ok.sitzung!.split("=")[1]!,
      e.auth.id,
      ok.optionen.challenge,
      verwalter.token,
      PASSWORT,
    ]) {
      expect(alles).not.toContain(geheim);
    }
    expect(alles).toContain("Protokollprobe");
    // Auch die Antworten der Passkey-Endpunkte tragen keinen Schlüssel: sie nennen den Zustand.
    expect(JSON.stringify(await json(await post("/api/passkey/status", { cookie: e.f.cookie })))).not.toContain(e.auth.id);
  });
});

describe("MM_URSPRUNG", () => {
  it("wird aus der Umgebung gelesen und leer heisst nicht gesetzt", () => {
    const basis = { MM_SCHLUESSELDATEI: "x" };
    expect(konfigurationLesen(basis).ursprung).toBeUndefined();
    expect(konfigurationLesen({ ...basis, MM_URSPRUNG: "" }).ursprung).toBeUndefined();
    expect(konfigurationLesen({ ...basis, MM_URSPRUNG: HERKUNFT }).ursprung).toEqual({ herkunft: HERKUNFT, rpId: RP_ID, sicher: true });
  });

  it("nimmt https mit Rechnernamen und http nur für localhost; alles andere bricht den Start ab", () => {
    expect(ursprungLesen("https://pi.beispiel.ts.net")).toEqual({ herkunft: "https://pi.beispiel.ts.net", rpId: RP_ID, sicher: true });
    expect(ursprungLesen("https://pi.beispiel.ts.net:8443/")).toMatchObject({ herkunft: HERKUNFT });
    expect(ursprungLesen("http://localhost:3417")).toEqual({ herkunft: "http://localhost:3417", rpId: "localhost", sicher: false });
    for (const schlecht of [
      "pi.beispiel.ts.net",
      "https://pi.beispiel.ts.net/pfad",
      "https://pi.beispiel.ts.net/?x=1",
      "https://nutzer@pi.beispiel.ts.net", // privacy-ok: eine Adresse mit Zugangsdaten, keine E-Mail
      "https://192.168.1.5",
      "http://127.0.0.1:3000",
      "http://pi.beispiel.ts.net",
      "ftp://pi.beispiel.ts.net",
      "https://[::1]",
    ]) {
      expect(() => ursprungLesen(schlecht), schlecht).toThrow(/MM_URSPRUNG/);
    }
  });

  it("ohne Ursprung, aber mit Oberfläche warnt der Start laut", async () => {
    const wurzel = join(ordner, "o");
    (await import("node:fs")).mkdirSync(wurzel, { recursive: true });
    writeFileSync(join(wurzel, "index.html"), "<title>x</title>");
    protokoll.length = 0;
    await neuStarten({ ursprung: undefined, oberflaeche: wurzel });
    expect(protokoll.join("\n")).toContain("MM_URSPRUNG fehlt");
    protokoll.length = 0;
    await neuStarten({ oberflaeche: wurzel });
    expect(protokoll.join("\n")).not.toContain("MM_URSPRUNG fehlt");
  });
});
