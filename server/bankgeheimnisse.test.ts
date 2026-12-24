// Die Geheimnisse des Bankabrufs (Stufe 3b): Produktnummer und PIN gehen über die Verwaltung
// hinein und über KEINEN Weg wieder heraus. Echtes SQLCipher, echter Server, echte Aufrufe;
// nichts ist ersetzt. Die Testwerte sind erfunden, auffällig und folgen nicht der Form einer
// echten Produktnummer.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dekodieren, kodieren } from "../src/adapters/leitung/kodierung";
import { KOPF_LEITUNG, LEITUNG_VERSION } from "../src/adapters/leitung/version";
import type { VerwaltungGeheimnisse } from "../src/adapters/leitung/verwaltungsform";
import { agentAnlegen, freigeben } from "./geraete";
import { GEHEIMNIS_PRODUKTNUMMER, pinLesen, pinName, produktnummerLesen } from "./bankgeheimnisse";
import { geheimnisLesen } from "./geheimnisse";
import { passwortSetzen } from "./passwort";
import { codeAusSchluessel } from "./schluessel";
import { MAX_FEHLVERSUCHE } from "./sperre";
import { starten, type Konfiguration, type LaufenderServer } from "./start";

const TESTCODE = codeAusSchluessel(new Uint8Array(32).fill(0x6a));
const PASSWORT = "ein-langes-server-passwort"; // privacy-ok
const LEICHT = { N: 1024, r: 8, p: 1 };
/** Auffällig, damit eine Suche in allen Antworten nichts übersieht; keine Form einer echten Nummer. */
const NUMMER = "Quatschnummer-Zebra-4711";
const PIN = "Pin-Giraffe-0815"; // privacy-ok
const AUSWEIS = "Ausweis-Nashorn-2342";

const ordner = mkdtempSync(join(tmpdir(), "mm-geheimnisse-"));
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
  await passwortSetzen(laufend.db, PASSWORT, uhr, LEICHT);
});
afterEach(async () => {
  for (const c of clients.splice(0)) await c.close().catch(() => undefined);
  await laufend.herunterfahren();
  vi.restoreAllMocks();
});

const url = (pfad: string) => `http://127.0.0.1:${laufend.port}${pfad}`;
const json = async <T>(a: Response) => (await a.json()) as T;

function post(aktion: string, token: string | null, koerper: unknown = {}): Promise<Response> {
  return fetch(url(`/api/verwaltung/${aktion}`), {
    method: "POST",
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      [KOPF_LEITUNG]: String(LEITUNG_VERSION),
      "content-type": "application/json",
    },
    body: JSON.stringify(koerper),
  });
}

function aufruf(name: string, token: string, ...argumente: unknown[]): Promise<Response> {
  return fetch(url(`/api/aufruf/${name}`), {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, [KOPF_LEITUNG]: String(LEITUNG_VERSION), "content-type": "application/json" },
    body: kodieren(argumente),
  });
}

async function geraet(name: string, verwalter: boolean): Promise<{ token: string; id: string }> {
  const antwort = await fetch(url("/api/anmelden"), {
    method: "POST",
    headers: { "content-type": "application/json", [KOPF_LEITUNG]: String(LEITUNG_VERSION) },
    body: JSON.stringify({ geraetename: name }),
  });
  const { token, freigabecode } = (await antwort.json()) as { token: string; freigabecode: string };
  const g = await freigeben(laufend.db, freigabecode, uhr, verwalter ? ["verwalten"] : []);
  return { token, id: g.id };
}

/** Ein Bankzugang, wie ihn der Abruf anlegt; die Kennung ist je Test eigen. */
async function zugangAnlegen(id: string, extra: { token?: string } = {}): Promise<void> {
  await laufend.db.execute(
    `INSERT INTO bankzugang (id, bezeichnung, art, token, url, blz, benutzer, angelegt_am)
     VALUES ($1, $2, 'fints', $3, 'https://bank.beispiel.invalid/fints', '99999999', 'benutzer-1', $4)`,
    [id, `Testbank ${id}`, extra.token ?? null, uhr.toISOString()],
  );
}

const nummerSetzen = (token: string, passwort: string | null = PASSWORT, produktnummer: unknown = NUMMER) =>
  post("produktnummer-setzen", token, { produktnummer, ...(passwort ? { passwort } : {}) });
const pinSetzen = (token: string, zugang: string, pin: unknown = PIN, passwort: string | null = PASSWORT) =>
  post("pin-setzen", token, { zugang, pin, ...(passwort ? { passwort } : {}) });

describe("Wer Geheimnisse setzen und löschen darf", () => {
  it("ohne Anmeldung, mit Agent-Token und ohne Recht verwalten: abgelehnt, und nichts steht in der Datenbank", async () => {
    await zugangAnlegen("zg-recht");
    const ohneRecht = await geraet("Handy ohne Recht", false);
    const agent = await agentAnlegen(laufend.db, "Agent", ["lesen"], uhr);
    const aktionen: [string, Record<string, unknown>][] = [
      ["geheimnisse", {}],
      ["produktnummer-setzen", { produktnummer: NUMMER, passwort: PASSWORT }],
      ["produktnummer-loeschen", { passwort: PASSWORT }],
      ["pin-setzen", { zugang: "zg-recht", pin: PIN, passwort: PASSWORT }],
      ["pin-loeschen", { zugang: "zg-recht", passwort: PASSWORT }],
    ];
    for (const [aktion, koerper] of aktionen) {
      expect((await post(aktion, null, koerper)).status, `${aktion} ohne Token`).toBe(401);
      expect((await post(aktion, agent.token, koerper)).status, `${aktion} mit Agent-Token`).toBe(401);
      expect((await post(aktion, ohneRecht.token, koerper)).status, `${aktion} ohne Recht`).toBe(403);
    }
    expect(await geheimnisLesen(laufend.db, GEHEIMNIS_PRODUKTNUMMER)).toBeNull();
    expect(await pinLesen(laufend.db, "zg-recht")).toBeNull();
  });

  it("verlangt das Server-Passwort bei jeder der vier Aktionen: ohne 403, falsch 403, richtig geht", async () => {
    await zugangAnlegen("zg-pw");
    const v = await geraet("Verwalter", true);
    // Erst etwas hinterlegen, damit auch das Löschen etwas zu verteidigen hat.
    expect((await nummerSetzen(v.token)).status).toBe(200);
    expect((await pinSetzen(v.token, "zg-pw")).status).toBe(200);

    const ohne = [
      await nummerSetzen(v.token, null, "Andere-Nummer-1"),
      await post("produktnummer-loeschen", v.token, {}),
      await pinSetzen(v.token, "zg-pw", "Andere-Pin-1", null),
      await post("pin-loeschen", v.token, { zugang: "zg-pw" }),
    ];
    for (const r of ohne) {
      expect(r.status).toBe(403);
      expect((await json<{ fehler: string }>(r)).fehler).toBe("passwortNoetig");
    }
    const falsch = await post("pin-loeschen", v.token, { zugang: "zg-pw", passwort: "falsches-passwort-123" }); // privacy-ok
    expect((await json<{ fehler: string }>(falsch)).fehler).toBe("passwortFalsch");
    // Nichts davon hat etwas verändert.
    expect(await produktnummerLesen(laufend.db)).toBe(NUMMER);
    expect(await pinLesen(laufend.db, "zg-pw")).toBe(PIN);

    expect((await post("pin-loeschen", v.token, { zugang: "zg-pw", passwort: PASSWORT })).status).toBe(200);
    expect((await post("produktnummer-loeschen", v.token, { passwort: PASSWORT })).status).toBe(200);
    expect(await produktnummerLesen(laufend.db)).toBeNull();
    expect(await pinLesen(laufend.db, "zg-pw")).toBeNull();
  });

  it("ohne gesetztes Server-Passwort ist es gesperrt, nicht offen", async () => {
    await laufend.db.execute("DELETE FROM server_geheimnis");
    const v = await geraet("Verwalter", true);
    const r = await nummerSetzen(v.token);
    expect(r.status).toBe(403);
    expect((await json<{ fehler: string }>(r)).fehler).toBe("passwortNichtGesetzt");
    expect(await produktnummerLesen(laufend.db)).toBeNull();
  });

  it("die Sperre greift: nach fünf falschen Passwörtern geht auch das richtige nicht, bis die Zeit um ist", async () => {
    const v = await geraet("Verwalter", true);
    for (let i = 0; i < MAX_FEHLVERSUCHE; i++) await nummerSetzen(v.token, "falsches-passwort-123"); // privacy-ok
    const r = await nummerSetzen(v.token, PASSWORT);
    expect(r.status).toBe(429);
    expect(await produktnummerLesen(laufend.db)).toBeNull();
    // Die Sperre ist je Gerät: ein anderer Verwalter ist nicht betroffen.
    const w = await geraet("Zweiter Verwalter", true);
    expect((await nummerSetzen(w.token, PASSWORT)).status).toBe(200);
  });
});

describe("Die Form der Eingabe", () => {
  it("lehnt eine leere, überlange, nicht-textliche Produktnummer und eine mit Steuerzeichen ab; kürzt Rand-Leerraum", async () => {
    const v = await geraet("Verwalter", true);
    for (const schlecht of ["", "   ", "x".repeat(101), 12345, null, "Zeile1\nZeile2", "Tab\there", "Esc\u001b"]) {
      expect((await nummerSetzen(v.token, PASSWORT, schlecht)).status, JSON.stringify(schlecht)).toBe(400);
    }
    expect(await produktnummerLesen(laufend.db)).toBeNull();
    expect((await nummerSetzen(v.token, PASSWORT, `  ${NUMMER}  `)).status).toBe(200);
    expect(await produktnummerLesen(laufend.db)).toBe(NUMMER);
  });

  it("lehnt eine leere, überlange oder steuerzeichenhaltige PIN ab und kürzt eine PIN nie", async () => {
    await zugangAnlegen("zg-form");
    const v = await geraet("Verwalter", true);
    for (const schlecht of ["", "p".repeat(256), 1234, "a\nb", "a\u0000b"]) {
      expect((await pinSetzen(v.token, "zg-form", schlecht)).status, JSON.stringify(schlecht)).toBe(400);
    }
    expect((await pinSetzen(v.token, "zg-form", " 1234 ")).status).toBe(200);
    expect(await pinLesen(laufend.db, "zg-form")).toBe(" 1234 ");
  });

  it("nimmt keine PIN für einen unbekannten Bankzugang an — schon vor der Frage nach dem Passwort", async () => {
    const v = await geraet("Verwalter", true);
    const r = await pinSetzen(v.token, "gibt-es-nicht", PIN, null);
    expect(r.status).toBe(404);
    expect((await json<{ fehler: string }>(r)).fehler).toBe("unbekannt");
    expect((await pinSetzen(v.token, "gibt-es-nicht")).status).toBe(404);
    expect(await pinLesen(laufend.db, "gibt-es-nicht")).toBeNull();
  });
});

describe("Die Auskunft sagt ob und seit wann, nie was", () => {
  it("nennt Produktnummer und PIN je Zugang mit dem Zeitpunkt; ein ersetzter Wert trägt den neuen", async () => {
    await zugangAnlegen("zg-a");
    await zugangAnlegen("zg-b");
    const v = await geraet("Verwalter", true);
    expect(await json<VerwaltungGeheimnisse>(await post("geheimnisse", v.token))).toEqual({ produktnummerSeit: null, pins: [] });

    await nummerSetzen(v.token);
    uhr = new Date("2026-12-07T08:00:00.000Z");
    await pinSetzen(v.token, "zg-b");
    const a = await json<VerwaltungGeheimnisse>(await post("geheimnisse", v.token));
    expect(a.produktnummerSeit).toBe("2026-12-06T12:00:00.000Z");
    expect(a.pins).toEqual([{ zugang: "zg-b", seit: "2026-12-07T08:00:00.000Z" }]);

    uhr = new Date("2026-12-08T09:00:00.000Z");
    await pinSetzen(v.token, "zg-b", "Neue-Pin-Giraffe-1");
    const b = await json<VerwaltungGeheimnisse>(await post("geheimnisse", v.token));
    expect(b.pins).toEqual([{ zugang: "zg-b", seit: "2026-12-08T09:00:00.000Z" }]);
    expect(await pinLesen(laufend.db, "zg-b")).toBe("Neue-Pin-Giraffe-1");
  });
});

describe("Kein Weg gibt ein Geheimnis zurück", () => {
  it("weder Verwaltung noch Leitung noch /mcp noch /health noch das Protokoll tragen Produktnummer, PIN oder Ausweis", async () => {
    await zugangAnlegen("zg-alles", { token: AUSWEIS });
    const v = await geraet("Verwalter", true);
    const agent = await agentAnlegen(laufend.db, "Lese-Agent", ["lesen"], uhr);
    const antworten: string[] = [];
    const merken = async (r: Response) => void antworten.push(await r.text());

    // Setzen (auch mit falschem Passwort und falscher Form: die Fehlermeldungen tragen nichts).
    await merken(await nummerSetzen(v.token));
    await merken(await pinSetzen(v.token, "zg-alles"));
    await merken(await nummerSetzen(v.token, "falsches-passwort-123", NUMMER)); // privacy-ok
    await merken(await nummerSetzen(v.token, PASSWORT, `${NUMMER}\n`));
    await merken(await pinSetzen(v.token, "unbekannt-xyz", PIN, null));
    await merken(await pinSetzen(v.token, "zg-alles", `${PIN}\n`));
    await merken(await pinSetzen(v.token, "zg-alles", PIN, null));

    // Alles, was die Verwaltung sonst sagt.
    for (const aktion of ["ich", "geraete", "geheimnisse"]) await merken(await post(aktion, v.token));
    await merken(await post("freigeben", v.token, { code: "ZZZ-ZZZ" }));

    // Die Leitung: jeder Aufruf, der Bankzugänge oder Zuordnungen berührt, und ein paar breite.
    await merken(await aufruf("bankzugaenge", v.token));
    await merken(await aufruf("bankzugangsseite", v.token, "2026-12-06"));
    await merken(await aufruf("bankkontenwahl", v.token, "zg-alles", []));
    await merken(await aufruf("abrufstand", v.token, "2026-12-06"));
    await merken(await aufruf("einstellungen", v.token));
    await merken(await aufruf("stammdaten", v.token));
    await merken(await aufruf("kontostand", v.token, null, "2026-12-06"));
    // Der Ausweis geht auch beim Speichern nicht herein, und die Antwort darauf trägt ihn nicht.
    await merken(await aufruf("bankzugangSpeichern", v.token, { id: "zg-alles", bezeichnung: "x", art: "fints", url: "u", blz: "b", benutzer: "u", token: AUSWEIS }));
    // Was nicht zur Leitung gehört, bleibt zu.
    await merken(await aufruf("bankAbrufen", v.token));
    await merken(await aufruf("abrufAdapterFuer", v.token, "fints"));
    await merken(await fetch(url("/health")));
    await merken(await fetch(`http://127.0.0.1:${laufend.mcpPort}/health`));

    // /mcp: jedes Werkzeug, mit leeren Argumenten (ein Fehler wegen fehlender Argumente trägt auch nichts).
    const client = new Client({ name: "test", version: "0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${laufend.mcpPort}/mcp`), {
        requestInit: { headers: { authorization: `Bearer ${agent.token}` } },
      }),
    );
    clients.push(client);
    const werkzeuge = (await client.listTools()).tools;
    antworten.push(JSON.stringify(werkzeuge));
    for (const w of werkzeuge) {
      try {
        antworten.push(JSON.stringify(await client.callTool({ name: w.name, arguments: {} })));
      } catch (e) {
        antworten.push(String(e));
      }
    }

    const alles = [...antworten, protokoll.join("\n")].join("\n");
    for (const geheim of [NUMMER, PIN, AUSWEIS, PASSWORT]) expect(alles, geheim).not.toContain(geheim);
    // Dass die Suche etwas finden KANN: die Werte liegen wirklich dort, wo sie hingehören.
    expect(await produktnummerLesen(laufend.db)).toBe(NUMMER);
    expect(await pinLesen(laufend.db, "zg-alles")).toBe(PIN);
    // Und im Protokoll steht, WAS geschah, nie der Wert.
    expect(protokoll.join("\n")).toContain('Gerät "Verwalter" hat die Produktnummer hinterlegt');
  });
});

describe("Bankzugänge über die Leitung", () => {
  const zugang = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    bezeichnung: `Bank ${id}`,
    art: "fints",
    url: "https://bank.beispiel.invalid/fints",
    blz: "99999999",
    benutzer: "benutzer-2",
    ...extra,
  });
  const lesen = async (token: string) => (dekodieren(await (await aufruf("bankzugaenge", token)).text()) as { ergebnis: unknown }).ergebnis as { id: string; bezeichnung: string; token?: string }[];

  it("legt einen Zugang an, liest ihn ohne Ausweis und löscht ihn", async () => {
    const v = await geraet("Gerät", false); // die Leitung kennt keine Abstufung
    expect((await aufruf("bankzugangSpeichern", v.token, zugang("zg-neu"))).status).toBe(200);
    const liste = await lesen(v.token);
    expect(liste.map((z) => z.id)).toContain("zg-neu");
    expect(liste.every((z) => z.token === undefined)).toBe(true);
    expect((await aufruf("bankzugangLoeschen", v.token, "zg-neu")).status).toBe(200);
    expect((await lesen(v.token)).map((z) => z.id)).not.toContain("zg-neu");
  });

  it("gibt den Ausweis nie heraus, nimmt keinen herein und behält den vorhandenen beim Zurückschreiben", async () => {
    await zugangAnlegen("zg-ausweis", { token: AUSWEIS });
    const v = await geraet("Gerät", false);
    const gelesen = (await lesen(v.token)).find((z) => z.id === "zg-ausweis")!;
    expect("token" in gelesen).toBe(false);

    // Ein mitgebrachter Ausweis wird abgewiesen (fachlicher Fehler, 422) und nichts geändert.
    const mit = await aufruf("bankzugangSpeichern", v.token, { ...gelesen, token: "Fremder-Ausweis-1" }); // privacy-ok
    expect(mit.status).toBe(422);
    const zeile = async () => (await laufend.db.select<{ token: string | null }[]>("SELECT token FROM bankzugang WHERE id = 'zg-ausweis'"))[0]!.token;
    expect(await zeile()).toBe(AUSWEIS);

    // Das Zurückschreiben des Gelesenen (ohne Ausweis) löscht den vorhandenen nicht.
    expect((await aufruf("bankzugangSpeichern", v.token, { ...gelesen, bezeichnung: "Umbenannt" })).status).toBe(200);
    expect(await zeile()).toBe(AUSWEIS);
    const nach = (await lesen(v.token)).find((z) => z.id === "zg-ausweis")!;
    expect(nach.bezeichnung).toBe("Umbenannt");
  });

  it("ein gelöschter Bankzugang nimmt seine PIN mit — auch über die Leitung —, die eines anderen bleibt", async () => {
    await zugangAnlegen("zg-weg");
    await zugangAnlegen("zg-bleibt");
    const v = await geraet("Verwalter", true);
    expect((await pinSetzen(v.token, "zg-weg")).status).toBe(200);
    expect((await pinSetzen(v.token, "zg-bleibt", "Andere-Pin-Okapi-9")).status).toBe(200);
    expect(await pinLesen(laufend.db, "zg-weg")).toBe(PIN);

    expect((await aufruf("bankzugangLoeschen", v.token, "zg-weg")).status).toBe(200);

    expect(await pinLesen(laufend.db, "zg-weg")).toBeNull();
    // Nicht nur über den Lesepfad: in der Tabelle steht nichts mehr unter diesem Namen.
    const zeilen = await laufend.db.select<{ name: string }[]>("SELECT name FROM server_geheimnis WHERE name = $1", [pinName("zg-weg")]);
    expect(zeilen).toEqual([]);
    expect(await pinLesen(laufend.db, "zg-bleibt")).toBe("Andere-Pin-Okapi-9");
    const a = await json<VerwaltungGeheimnisse>(await post("geheimnisse", v.token));
    expect(a.pins.map((p) => p.zugang)).toEqual(["zg-bleibt"]);
  });

  it("bankAbrufen und abrufAdapterFuer bleiben ausgeschlossen", async () => {
    const v = await geraet("Gerät", false);
    expect((await aufruf("bankAbrufen", v.token)).status).toBe(403);
    expect((await aufruf("abrufAdapterFuer", v.token, "fints")).status).toBe(403);
  });

  it("ein Zugang ohne Kennung wird mit einem fachlichen Fehler abgewiesen", async () => {
    const v = await geraet("Gerät", false);
    expect((await aufruf("bankzugangSpeichern", v.token, { bezeichnung: "ohne Kennung" })).status).toBe(422);
    expect((await aufruf("bankzugangLoeschen", v.token, 42)).status).toBe(422);
  });
});
