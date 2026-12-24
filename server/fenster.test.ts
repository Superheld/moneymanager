// Das Fenster fürs Handy (Stufe 2b-2), von der Seite des Servers: die Anmeldung per Cookie
// und die Auslieferung der Oberfläche. Echter Server auf Port 0, echtes SQLCipher, echte
// Dateien in einem Verzeichnis der Testumgebung — nichts ist ersetzt.

import { request } from "node:http";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KOPF_LEITUNG, LEITUNG_VERSION } from "../src/adapters/leitung/version";
import { freigeben } from "./geraete";
import { COOKIE_GERAET } from "./leitung";
import { FENSTER_CSP, oberflaecheOeffnen } from "./oberflaeche";
import { ursprungLesen } from "./passkey";
import { SoftwareAuthenticator } from "./softwareAuthenticator";
import { COOKIE_SITZUNG } from "./sitzung";
import { koepfeMit } from "./testSitzung";
import { codeAusSchluessel } from "./schluessel";
import { konfigurationLesen, starten, type Konfiguration, type LaufenderServer } from "./start";

const TESTCODE = codeAusSchluessel(new Uint8Array(32).fill(0x4d));

const ordner = mkdtempSync(join(tmpdir(), "mm-fenster-"));
afterAll(() => rmSync(ordner, { recursive: true, force: true }));

// --- Eine Oberfläche in Miniatur, mit allem, woran ein Ausbruch scheitern soll --------------
const WURZEL = join(ordner, "oberflaeche");
const AUSSEN = join(ordner, "aussen");
const GEHEIM = "AUSSERHALB-GEHEIM-4711";
mkdirSync(join(WURZEL, "assets"), { recursive: true });
mkdirSync(AUSSEN, { recursive: true });
writeFileSync(join(WURZEL, "index.html"), "<!doctype html><title>Moneymanager</title>");
writeFileSync(join(WURZEL, "assets", "index-AbCdEf12.js"), "console.log('app');");
writeFileSync(join(WURZEL, "manifest.webmanifest"), '{"name":"Moneymanager"}');
writeFileSync(join(WURZEL, "logo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
writeFileSync(join(WURZEL, ".env"), "VITE_FINTS_PRODUKT_ID=GEHEIM-IM-BUILD");
// Neben der Wurzel, nicht darunter: erreichbar nur über `..`.
writeFileSync(join(ordner, "geheim.txt"), GEHEIM);
writeFileSync(join(AUSSEN, "geheim.txt"), GEHEIM);
// Ein Symlink INNERHALB der Wurzel, der hinausführt.
symlinkSync(AUSSEN, join(WURZEL, "verweis"));
symlinkSync(join(AUSSEN, "geheim.txt"), join(WURZEL, "datei-verweis.txt"));

const URSPRUNG = "https://pi.beispiel.ts.net:8443";

let zaehler = 0;
let uhr = new Date("2026-12-06T12:00:00.000Z");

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
    // Das Fenster entsperrt sich mit einem Passkey; die Tests des Cookies brauchen den Namen des Servers (`passkey.test.ts` prüft die Sperre selbst).
    ursprung: ursprungLesen(URSPRUNG),
    leitung: { jetzt: () => uhr },
    ...ueberschreibe,
  };
}

let laufend: LaufenderServer;
const protokoll: string[] = [];

async function startenMit(ueberschreibe: Partial<Konfiguration> = {}): Promise<void> {
  if (laufend) await laufend.herunterfahren();
  laufend = await starten(konfig(ueberschreibe));
}

beforeEach(async () => {
  uhr = new Date("2026-12-06T12:00:00.000Z");
  protokoll.length = 0;
  for (const art of ["log", "error", "warn"] as const) {
    vi.spyOn(console, art).mockImplementation((...a: unknown[]) => void protokoll.push(a.map(String).join(" ")));
  }
  laufend = undefined as unknown as LaufenderServer;
  await startenMit({ oberflaeche: WURZEL });
});
afterEach(async () => {
  await laufend.herunterfahren();
  vi.restoreAllMocks();
});

const url = (pfad: string) => `http://127.0.0.1:${laufend.port}${pfad}`;

interface Roh {
  status: number;
  koepfe: Record<string, string | string[] | undefined>;
  text: string;
}

/**
 * Eine Anfrage mit dem Pfad, wie er hier steht. `fetch` würde `..` und `%2e%2e` vorher
 * auflösen (WHATWG-URL) und den Ausbruchsversuch gar nicht erst abschicken; ein Angreifer
 * hat diese Rücksicht nicht.
 */
function roh(pfad: string, method = "GET", koepfe: Record<string, string> = {}): Promise<Roh> {
  return new Promise((erfuellt, abgelehnt) => {
    const a = request({ host: "127.0.0.1", port: laufend.port, path: pfad, method, headers: koepfe }, (antwort) => {
      const stuecke: Buffer[] = [];
      antwort.on("data", (s: Buffer) => stuecke.push(s));
      antwort.on("end", () =>
        erfuellt({ status: antwort.statusCode ?? 0, koepfe: antwort.headers, text: Buffer.concat(stuecke).toString("utf8") }),
      );
    });
    a.on("error", abgelehnt);
    a.end();
  });
}

describe("Die Oberfläche wird ausgeliefert", () => {
  it("GET / liefert index.html — mit den Köpfen der App, aber connect-src 'self'", async () => {
    const a = await roh("/");
    expect(a.status).toBe(200);
    expect(a.text).toContain("<title>Moneymanager</title>");
    expect(a.koepfe["content-type"]).toBe("text/html; charset=utf-8");
    expect(a.koepfe["cache-control"]).toBe("no-store");
    expect(a.koepfe["content-security-policy"]).toBe(FENSTER_CSP);
    expect(a.koepfe["x-content-type-options"]).toBe("nosniff");
    expect(a.koepfe["referrer-policy"]).toBe("no-referrer");
    expect(a.koepfe["x-frame-options"]).toBe("DENY");
    expect(FENSTER_CSP).toContain("connect-src 'self';");
    expect(FENSTER_CSP).toContain("frame-ancestors 'none'");
    expect(a.koepfe["content-length"]).toBe(String(Buffer.byteLength(a.text)));
    // /index.html und / sind dieselbe Datei und gleich geschützt.
    expect((await roh("/index.html")).koepfe["cache-control"]).toBe("no-store");
  });

  it("ein gehashtes Asset ist lange zwischenzuspeichern, alles andere nur mit Rückfrage", async () => {
    const js = await roh("/assets/index-AbCdEf12.js");
    expect(js.status).toBe(200);
    expect(js.koepfe["content-type"]).toBe("text/javascript; charset=utf-8");
    expect(js.koepfe["cache-control"]).toBe("public, max-age=31536000, immutable");
    expect(js.koepfe["content-security-policy"]).toBe(FENSTER_CSP);
    expect(js.koepfe["x-content-type-options"]).toBe("nosniff");

    const manifest = await roh("/manifest.webmanifest");
    expect(manifest.koepfe["content-type"]).toBe("application/manifest+json; charset=utf-8");
    expect(manifest.koepfe["cache-control"]).toBe("no-cache");
    expect((await roh("/logo.png")).koepfe["content-type"]).toBe("image/png");
  });

  it("HEAD sendet die Köpfe ohne Körper; andere Methoden sind 405", async () => {
    const kopf = await roh("/", "HEAD");
    expect(kopf.status).toBe(200);
    expect(kopf.text).toBe("");
    expect(Number(kopf.koepfe["content-length"])).toBeGreaterThan(0);
    for (const m of ["POST", "PUT", "DELETE"]) {
      const a = await roh("/", m);
      expect(a.status, m).toBe(405);
      expect(a.koepfe.allow).toBe("GET, HEAD");
    }
  });

  it("unbekannte Pfade sind 404 — auch ohne Dateiendung; die App hat kein Routing, also keinen Rückfall", async () => {
    for (const pfad of ["/gibt-es-nicht", "/assets/", "/assets", "/assets/fehlt-AbCdEf12.js", "/uebersicht"]) {
      const a = await roh(pfad);
      expect(a.status, pfad).toBe(404);
      expect(a.text, pfad).not.toContain("<title>");
    }
  });

  it("/health und /api/ gehören weiter dem Server, nicht den Dateien", async () => {
    const health = await fetch(url("/health"));
    expect(health.status).toBe(200);
    expect(health.headers.get("content-type")).toContain("application/json");
    const api = await roh("/api/unbekannt");
    expect(api.status).toBe(404);
    expect(api.koepfe["content-type"]).toContain("application/json");
    // Ein GET auf einen Aufruf bleibt 405 der Leitung und wird nicht zu einer Datei.
    expect((await roh("/api/aufruf/uebersichtsstand")).status).toBe(405);
  });
});

describe("Ein Pfad kommt nicht aus der Wurzel heraus", () => {
  const VERSUCHE = [
    "/../geheim.txt",
    "/%2e%2e/geheim.txt",
    "/%2E%2E/geheim.txt",
    "/%2e%2e%2fgeheim.txt",
    "/..%2fgeheim.txt",
    "/assets/../../geheim.txt",
    "/assets/%2e%2e/%2e%2e/geheim.txt",
    "/..%5cgeheim.txt",
    "/%5c..%5cgeheim.txt",
    "/....//geheim.txt",
    "//geheim.txt",
    "/verweis/geheim.txt",
    "/datei-verweis.txt",
    "/index.html%00.png",
    "/%00",
    "/%",
    "/%zz",
    "/.env",
    "/%2eenv",
    "/assets/.%2e/.env",
  ];

  it.each(VERSUCHE)("%s: nie 200, nie der Inhalt von aussen", async (pfad) => {
    const a = await roh(pfad);
    expect(a.status, pfad).not.toBe(200);
    expect(a.text, pfad).not.toContain(GEHEIM);
    expect(a.text, pfad).not.toContain("GEHEIM-IM-BUILD");
  });

  it("eine Punktdatei im Verzeichnis wird nie ausgeliefert", async () => {
    expect((await roh("/.env")).status).toBe(404);
  });

  it("die Abfrage gehört nicht zum Pfad", async () => {
    expect((await roh("/index.html?x=/../geheim.txt")).status).toBe(200);
    expect((await roh("/assets/index-AbCdEf12.js#frag")).status).toBe(200);
  });
});

describe("Ohne MM_OBERFLAECHE liefert der Server nichts aus", () => {
  it("/ und /index.html sind 404, wie bisher", async () => {
    await startenMit({ oberflaeche: undefined });
    for (const pfad of ["/", "/index.html", "/assets/index-AbCdEf12.js"]) {
      const a = await roh(pfad);
      expect(a.status, pfad).toBe(404);
      expect(a.koepfe["content-type"]).toContain("application/json");
    }
    expect((await fetch(url("/health"))).status).toBe(200);
  });

  it("wird aus der Umgebung gelesen, und leer heisst nicht gesetzt", () => {
    expect(konfigurationLesen({ MM_SCHLUESSELDATEI: "x", MM_OBERFLAECHE: "/app/oberflaeche" }).oberflaeche).toBe("/app/oberflaeche");
    expect(konfigurationLesen({ MM_SCHLUESSELDATEI: "x", MM_OBERFLAECHE: "" }).oberflaeche).toBeUndefined();
    expect(konfigurationLesen({ MM_SCHLUESSELDATEI: "x" }).oberflaeche).toBeUndefined();
  });

  it("ein Verzeichnis ohne index.html oder ein falscher Pfad bricht den Start ab, bevor etwas geöffnet wird", async () => {
    const leer = join(ordner, "leer");
    mkdirSync(leer, { recursive: true });
    expect(() => oberflaecheOeffnen(leer)).toThrow("MM_OBERFLAECHE");
    expect(() => oberflaecheOeffnen(join(ordner, "gibt-es-nicht"))).toThrow("MM_OBERFLAECHE");
    expect(() => oberflaecheOeffnen(join(WURZEL, "index.html"))).toThrow("MM_OBERFLAECHE");
    const k = konfig({ oberflaeche: leer });
    await expect(starten(k)).rejects.toThrow("MM_OBERFLAECHE");
    // Nichts angelegt: der Tippfehler wird bemerkt, bevor Migrationen an einer Datei liefen.
    expect(() => readFileSync(k.datei)).toThrow();
    // Und die Meldung nennt den Pfad nicht.
    try {
      oberflaecheOeffnen(leer);
    } catch (fehler) {
      expect((fehler as Error).message).not.toContain(leer);
    }
  });
});

describe("Die CSP des Fensters ist die der App, bis auf connect-src", () => {
  it("unterscheidet sich von der Tauri-CSP nur in dieser einen Direktive", () => {
    const tauri = JSON.parse(readFileSync(join(import.meta.dirname, "..", "src-tauri", "tauri.conf.json"), "utf8")).app.security.csp as string;
    const ohneConnect = (csp: string) =>
      csp
        .split(";")
        .map((t) => t.trim())
        .filter((t) => !t.startsWith("connect-src"));
    expect(ohneConnect(FENSTER_CSP)).toEqual(ohneConnect(tauri));
    // Im Fenster nur der eigene Server: keine fremde Adresse, kein Tauri-IPC.
    const connect = FENSTER_CSP.split(";").map((t) => t.trim()).find((t) => t.startsWith("connect-src"));
    expect(connect).toBe("connect-src 'self'");
    expect(tauri).toContain("https://*.ts.net");
  });
});

// --- Die Anmeldung per Cookie --------------------------------------------------------------

interface Anmeldung {
  status: number;
  koerper: { token?: string; freigabecode?: string; wartezeitMinuten?: number };
  cookie: string | null;
  alleKoepfe: Headers;
}

async function anmelden(koerper: Record<string, unknown>, koepfe: Record<string, string> = {}): Promise<Anmeldung> {
  const a = await fetch(url("/api/anmelden"), {
    method: "POST",
    headers: { "content-type": "application/json", [KOPF_LEITUNG]: String(LEITUNG_VERSION), ...koepfe },
    body: JSON.stringify(koerper),
  });
  return { status: a.status, koerper: (await a.json()) as Anmeldung["koerper"], cookie: a.headers.get("set-cookie"), alleKoepfe: a.headers };
}

/** Den Wert des Cookies aus `set-cookie`, wie ihn der Browser zurückschickt. */
const cookieWert = (setCookie: string) => setCookie.split(";")[0]!;
const tokenAusCookie = (setCookie: string) => cookieWert(setCookie).split("=")[1]!;

async function aufrufMitCookie(cookie: string, koepfe: Record<string, string> = {}): Promise<Response> {
  return fetch(url("/api/aufruf/einstellungen"), {
    method: "POST",
    headers: { ...koepfeMit(cookie), "content-type": "application/json", [KOPF_LEITUNG]: String(LEITUNG_VERSION), ...koepfe },
    body: "[]",
  });
}

/**
 * Richtet für das Cookie einen Passkey ein und liefert die Kopfzeile mit der Sitzung dazu:
 * so sieht ein entsperrtes Fenster aus (`server/tor.ts`). Das Gerät muss freigegeben sein.
 */
async function entsperrt(cookie: string): Promise<string> {
  const auth = await SoftwareAuthenticator.neu(URSPRUNG, "pi.beispiel.ts.net");
  const kopf = { cookie, "content-type": "application/json", [KOPF_LEITUNG]: String(LEITUNG_VERSION) };
  const start = await fetch(url("/api/passkey/einrichten-start"), { method: "POST", headers: kopf, body: "{}" });
  const optionen = (await start.json()) as { challenge: string };
  const ende = await fetch(url("/api/passkey/einrichten-ende"), {
    method: "POST",
    headers: kopf,
    body: JSON.stringify({ antwort: await auth.registrieren(optionen) }),
  });
  expect(ende.status).toBe(200);
  const { sitzung } = (await ende.json()) as { sitzung: string };
  return `${cookie}; sitzung=${sitzung}`;
}

describe("Anmelden aus dem Browser: das Token kommt als Cookie, nicht im Körper", () => {
  it("setzt das Cookie mit allen Attributen; der Körper trägt den Code, aber kein Token", async () => {
    const a = await anmelden({ geraetename: "Handy", cookie: true });
    expect(a.status).toBe(201);
    expect(a.cookie).not.toBeNull();
    const teile = a.cookie!.split(";").map((t) => t.trim());
    expect(teile[0]).toMatch(new RegExp(`^${COOKIE_GERAET}=[A-Za-z0-9_-]{43}$`));
    expect(teile).toContain("HttpOnly");
    expect(teile).toContain("Secure");
    expect(teile).toContain("SameSite=Strict");
    expect(teile).toContain("Path=/api");
    expect(teile.find((t) => t.startsWith("Max-Age="))).toBe(`Max-Age=${365 * 24 * 60 * 60}`);
    // Kein `Domain`: das Cookie gehört genau diesem Host, nicht seinen Nachbarn.
    expect(teile.some((t) => /^domain=/i.test(t))).toBe(false);
    expect(a.koerper.freigabecode).toMatch(/^[A-Z2-9]{3}-[A-Z2-9]{3}$/);
    expect(a.koerper).not.toHaveProperty("token");
    expect(JSON.stringify(a.koerper)).not.toContain(tokenAusCookie(a.cookie!));
    expect(a.alleKoepfe.get("cache-control")).toBe("no-store");
  });

  it("die Desktop-App bekommt weiter das Token im Körper und kein Cookie", async () => {
    const a = await anmelden({ geraetename: "Desktop" });
    expect(a.status).toBe(201);
    expect(a.cookie).toBeNull();
    expect(a.koerper.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // Nur ein ausdrückliches `true` verlangt das Cookie.
    expect((await anmelden({ geraetename: "X", cookie: "ja" })).cookie).toBeNull();
  });

  it("ein abgewiesener Name setzt kein Cookie", async () => {
    const a = await anmelden({ geraetename: "", cookie: true });
    expect(a.status).toBe(400);
    expect(a.cookie).toBeNull();
  });

  it("das Cookie öffnet erst nach der Freigabe; bis dahin dieselbe 401 wie ohne", async () => {
    const a = await anmelden({ geraetename: "Handy", cookie: true });
    const cookie = cookieWert(a.cookie!);
    const wartend = await aufrufMitCookie(cookie);
    expect(wartend.status).toBe(401);
    const ohne = await fetch(url("/api/aufruf/einstellungen"), {
      method: "POST",
      headers: { "content-type": "application/json", [KOPF_LEITUNG]: String(LEITUNG_VERSION) },
      body: "[]",
    });
    expect(await wartend.text()).toBe(await ohne.text());

    await freigeben(laufend.db, a.koerper.freigabecode!, uhr);
    // Freigegeben, aber noch ohne Passkey: das Cookie allein öffnet nichts (`tor.ts`).
    const gesperrt = await aufrufMitCookie(cookie);
    expect(gesperrt.status).toBe(401);
    expect(await gesperrt.json()).toEqual({ fehler: "appGesperrt", passkey: "fehlt" });
    const frei = await aufrufMitCookie(await entsperrt(cookie));
    expect(frei.status).toBe(200);
  });

  it("Cookie plus Kopf: geht. Cookie ohne den Kopf der Leitung: abgewiesen, und es läuft nichts", async () => {
    const a = await anmelden({ geraetename: "Handy", cookie: true });
    await freigeben(laufend.db, a.koerper.freigabecode!, uhr);
    const cookie = await entsperrt(cookieWert(a.cookie!));
    expect((await aufrufMitCookie(cookie)).status).toBe(200);

    // Ohne `x-mm-leitung`: das Formular einer fremden Seite könnte es nicht setzen, und ein
    // Skript von dort löste dafür eine Vorabfrage aus, die der Server nicht freigibt.
    const ohneKopf = await fetch(url("/api/aufruf/buchungenAbhaken"), {
      method: "POST",
      headers: { ...koepfeMit(cookie), "content-type": "application/json" },
      body: "[[]]",
    });
    expect(ohneKopf.status).toBe(426);
    // Ein Formular kann den Inhaltstyp nicht auf JSON stellen.
    for (const typ of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x"]) {
      const f = await fetch(url("/api/aufruf/einstellungen"), {
        method: "POST",
        headers: { ...koepfeMit(cookie), "content-type": typ, [KOPF_LEITUNG]: String(LEITUNG_VERSION) },
        body: "[]",
      });
      expect(f.status, typ).toBe(415);
    }
    // Und ein GET mit Cookie (ein Bild, ein Link) ist kein Aufruf.
    const get = await fetch(url("/api/aufruf/einstellungen"), { headers: koepfeMit(cookie) });
    expect(get.status).toBe(405);
  });

  it("eine fremde Herkunft bekommt keine CORS-Freigabe, auch nicht für Anmeldedaten; die Vorabfrage bleibt leer", async () => {
    const a = await anmelden({ geraetename: "Handy", cookie: true });
    await freigeben(laufend.db, a.koerper.freigabecode!, uhr);
    const cookie = cookieWert(a.cookie!);
    const fremd = await aufrufMitCookie(cookie, { origin: "https://boese.example" });
    for (const [name] of fremd.headers) expect(name).not.toMatch(/^access-control-/);
    const vorab = await fetch(url("/api/aufruf/einstellungen"), {
      method: "OPTIONS",
      headers: {
        origin: "https://boese.example",
        "access-control-request-method": "POST",
        "access-control-request-headers": `content-type, ${KOPF_LEITUNG}`,
      },
    });
    expect(vorab.status).toBe(204);
    for (const [name] of vorab.headers) expect(name).not.toMatch(/^access-control-/);
    // Auch die Herkunft der Tauri-App bekommt nie `allow-credentials`: das Cookie gehört dem Fenster.
    const tauri = await aufrufMitCookie(cookie, { origin: "tauri://localhost" });
    expect(tauri.headers.get("access-control-allow-credentials")).toBeNull();
  });

  it("ein Cookie, das kein Token ist, bekommt 401; Bearer und Cookie nebeneinander: der Kopf gilt", async () => {
    for (const wert of ["", "zu-kurz", `${"a".repeat(129)}`, "a b c d e f g h i j k l m n o p"]) {
      expect((await aufrufMitCookie(`${COOKIE_GERAET}=${wert}`)).status, wert).toBe(401);
    }
    const a = await anmelden({ geraetename: "Handy", cookie: true });
    await freigeben(laufend.db, a.koerper.freigabecode!, uhr);
    const richtig = cookieWert(a.cookie!);
    const sitzung = (await entsperrt(richtig)).split("; ")[1]!;
    // Mehrere Cookies in einer Kopfzeile: das richtige wird gefunden.
    expect((await aufrufMitCookie(`andere=1; ${richtig}; noch=2; ${sitzung}`)).status).toBe(200);
    // Ein anderes Cookie gleichen Namensendes zählt nicht.
    expect((await aufrufMitCookie(`x${richtig}`)).status).toBe(401);
  });

  it("das Token steht in keinem Protokoll", async () => {
    const a = await anmelden({ geraetename: "Protokollprobe", cookie: true });
    await freigeben(laufend.db, a.koerper.freigabecode!, uhr);
    const token = tokenAusCookie(a.cookie!);
    await aufrufMitCookie(cookieWert(a.cookie!));
    await aufrufMitCookie(`${COOKIE_GERAET}=${"z".repeat(43)}`);
    await fetch(url("/api/abmelden"), {
      method: "POST",
      headers: { cookie: cookieWert(a.cookie!), "content-type": "application/json", [KOPF_LEITUNG]: String(LEITUNG_VERSION) },
      body: "{}",
    });
    const alles = protokoll.join("\n");
    expect(alles).not.toContain(token);
    expect(alles).not.toContain(a.koerper.freigabecode!);
    expect(alles).toContain("Protokollprobe");
  });
});

describe("Abmelden löscht das Cookie, nicht das Gerät", () => {
  const abmelden = (cookie?: string, koepfe: Record<string, string> = {}) =>
    fetch(url("/api/abmelden"), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [KOPF_LEITUNG]: String(LEITUNG_VERSION),
        ...(cookie ? koepfeMit(cookie) : {}),
        ...koepfe,
      },
      body: "{}",
    });

  it("setzt dasselbe Cookie mit Max-Age=0 und denselben Attributen (sonst löscht der Browser ein anderes)", async () => {
    const a = await abmelden();
    expect(a.status).toBe(200);
    const teile = a.headers.getSetCookie().find((c) => c.startsWith(`${COOKIE_GERAET}=`))!.split(";").map((t) => t.trim());
    expect(teile[0]).toBe(`${COOKIE_GERAET}=`);
    expect(teile).toEqual(expect.arrayContaining(["HttpOnly", "Secure", "SameSite=Strict", "Path=/api", "Max-Age=0"]));
    // Dazu geht die Sitzung (Path=/), mit denselben Attributen wie beim Setzen.
    const sitzung = a.headers.getSetCookie().find((c) => c.startsWith(`${COOKIE_SITZUNG}=;`))!;
    expect(sitzung.split(";").map((t) => t.trim())).toEqual(
      expect.arrayContaining(["HttpOnly", "Secure", "SameSite=Strict", "Path=/", "Max-Age=0"]),
    );
    expect(a.headers.get("cache-control")).toBe("no-store");
  });

  it("widerruft das Gerät nicht: das Token gilt weiter, bis der Betreiber es widerruft", async () => {
    const a = await anmelden({ geraetename: "Handy", cookie: true });
    await freigeben(laufend.db, a.koerper.freigabecode!, uhr);
    const cookie = await entsperrt(cookieWert(a.cookie!));
    expect((await abmelden(cookie)).status).toBe(200);
    const [{ n }] = await laufend.db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM geraet WHERE widerrufen_am IS NULL AND freigegeben_am IS NOT NULL");
    expect(n).toBe(1);
    // Das Gerät bleibt freigegeben; die Sitzung aber ist mit dem Abmelden zu Ende.
    expect((await aufrufMitCookie(cookie)).status).toBe(401);
    expect((await aufrufMitCookie(cookie.split("; ")[0]!)).status).toBe(401);
  });

  it("verlangt wie jeder Weg die Version und JSON; nur POST", async () => {
    expect((await abmelden(undefined, { [KOPF_LEITUNG]: "99" })).status).toBe(426);
    expect((await abmelden(undefined, { "content-type": "text/plain" })).status).toBe(415);
    expect((await fetch(url("/api/abmelden"))).status).toBe(405);
  });
});
