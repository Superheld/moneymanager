// Die Abrufaufträge im Ganzen: echtes SQLCipher, der erfundene Spielstand, ein echter
// `node:http`-Server auf Port 0, echte `fetch`-Aufrufe. Der Adapter ist ein eingespeister
// Test-Adapter (oder die Probebank); die Bankenliste ist eine eigene, kleine. Es geht in
// keinem Test etwas hinaus — der Server selbst ruft kein `fetch`, und die Adapter hier auch nicht.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as dienste from "../src/adapters/dienste";
import { sqliteKontozuordnungRepository } from "../src/adapters/persistence/sqliteBankzugangRepositories";
import { dekodieren } from "../src/adapters/leitung/kodierung";
import type { AuftragStand } from "../src/adapters/leitung/abrufform";
import { KOPF_LEITUNG, LEITUNG_VERSION } from "../src/adapters/leitung/version";
import { PROBE_TAN, PROBEBANK_BLZ, PROBEBANK_URL } from "../src/adapters/fints/probebank";
import type { Abrufadapter, TanFrager } from "../src/application/index";
import { FachlicherFehler } from "../src/application/index";
import { agentAnlegen, freigeben } from "./geraete";
import { pinLesen, pinSetzen, produktnummerSetzen } from "./bankgeheimnisse";
import { codeAusSchluessel } from "./schluessel";
import { starten, type Konfiguration, type LaufenderServer } from "./start";

const TESTCODE = codeAusSchluessel(new Uint8Array(32).fill(0x5e));
const BANK_URL = "https://bank.example/fints";
const PRODUKTNUMMER = "P".repeat(25);

const ordner = mkdtempSync(join(tmpdir(), "mm-abruf-"));
afterAll(() => rmSync(ordner, { recursive: true, force: true }));

let zaehler = 0;
const uhr = new Date("2026-12-06T12:00:00.000Z");
let laufend: LaufenderServer;
const protokoll: string[] = [];
/** Alles, was der Server in diesem Test geantwortet hat. */
const antworten: string[] = [];

/** Was der Test-Adapter beim Anmelden tut. */
type Skript = (kontext: { zugang: { url: string }; pin: string; frageTan: TanFrager }) => Promise<void>;
let skript: Skript = async () => undefined;
const gesehenePins: string[] = [];
let angemeldet = 0;

type Abrufsitzung = Awaited<ReturnType<Abrufadapter["anmelden"]>>;

function testSitzung(): Abrufsitzung {
  return {
    konten: [],
    bankparameter: () => "{}",
    hinweise: ["0020 ok"],
    bankNachrichten: [],
    tanVerfahren: "Test",
    profil: { standAm: "2026-12-06", tanVerfahren: [], vorfaelle: [], kontoVorfaelle: {} },
    saldo: async () => null,
    umsaetze: async () => {
      throw new Error("nicht gebraucht");
    },
    depot: async () => null,
  };
}

const testAdapter: Abrufadapter = {
  id: "test",
  name: "Test",
  anmelden: async () => {
    throw new Error("wird ersetzt");
  },
};

type Voraussetzung = { produktnummer?: boolean; pin?: boolean; zugang?: boolean };

async function aufbauen(konfig: Partial<Konfiguration> = {}, v: Voraussetzung = {}) {
  const nr = zaehler++;
  const schluesselDatei = join(ordner, `code${nr}`);
  writeFileSync(schluesselDatei, `${TESTCODE}\n`);
  const k: Konfiguration = {
    datei: join(ordner, `db${nr}.db`),
    schluesselDatei,
    spielstand: true,
    port: 0,
    host: "127.0.0.1",
    herkuenfte: [],
    leitung: { jetzt: () => uhr },
    abruf: {
      bankenliste: [{ url: BANK_URL }],
      frageFristMs: 5000,
      adapterBauen: ({ endpunktFreigeben }): Abrufadapter => ({
        ...testAdapter,
        anmelden: async (zugang, pin, frageTan) => {
          endpunktFreigeben(zugang.url);
          angemeldet++;
          gesehenePins.push(pin);
          await skript({ zugang, pin, frageTan });
          return testSitzung();
        },
      }),
    },
    ...konfig,
  };
  laufend = await starten(k);
  if (v.produktnummer !== false) await produktnummerSetzen(laufend.db, PRODUKTNUMMER, uhr);
  if (v.zugang !== false) await zugangAnlegen("z1", BANK_URL);
  if (v.pin !== false) await pinSetzen(laufend.db, "z1", "4711", uhr);
}

async function zugangAnlegen(id: string, url: string, art: "fints" | "hanseatic" = "fints") {
  await dienste.bankzugangSpeichern({ id, bezeichnung: `Zugang ${id}`, art, url, blz: PROBEBANK_BLZ, benutzer: "benutzer" });
}

beforeEach(() => {
  protokoll.length = 0;
  antworten.length = 0;
  gesehenePins.length = 0;
  angemeldet = 0;
  skript = async () => undefined;
  for (const art of ["log", "error", "warn"] as const) {
    vi.spyOn(console, art).mockImplementation((...a: unknown[]) => void protokoll.push(a.map(String).join(" ")));
  }
});
afterEach(async () => {
  await laufend?.herunterfahren();
  vi.restoreAllMocks();
});

const url = (pfad: string) => `http://127.0.0.1:${laufend.port}${pfad}`;

async function geraet(name: string): Promise<{ token: string; id: string }> {
  const antwort = await fetch(url("/api/anmelden"), {
    method: "POST",
    headers: { "content-type": "application/json", [KOPF_LEITUNG]: String(LEITUNG_VERSION) },
    body: JSON.stringify({ geraetename: name }),
  });
  const { token, freigabecode } = (await antwort.json()) as { token: string; freigabecode: string };
  const g = await freigeben(laufend.db, freigabecode, uhr, []);
  return { token, id: g.id };
}

interface Ergebnis<T = unknown> {
  status: number;
  inhalt: T;
}

/** Ein Aufruf einer Aktion mit Token; die Antwort in der Kodierung der Leitung gelesen. */
async function aktion<T = unknown>(name: string, koerper: unknown, token: string | null, extra: { kopf?: Record<string, string>; roh?: string } = {}): Promise<Ergebnis<T>> {
  const antwort = await fetch(url(`/api/abruf/${name}`), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      [KOPF_LEITUNG]: String(LEITUNG_VERSION),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...extra.kopf,
    },
    body: extra.roh ?? JSON.stringify(koerper ?? {}),
  });
  const text = await antwort.text();
  antworten.push(text);
  let inhalt: unknown = text;
  try {
    inhalt = dekodieren(text);
  } catch {
    // Kein kodierter Körper (zum Beispiel 401): der Text bleibt.
  }
  return { status: antwort.status, inhalt: inhalt as T };
}

const fehlerCode = (e: Ergebnis): string => ((e.inhalt as { fehler: FachlicherFehler }).fehler as FachlicherFehler).code;

async function los(token: string, extra: Record<string, unknown> = {}): Promise<string> {
  const e = await aktion<{ auftrag: string }>("starten", { art: "abruf", zugangId: "z1", heute: "2026-12-06", ...extra }, token);
  expect(e.status, JSON.stringify(e.inhalt)).toBe(200);
  return e.inhalt.auftrag;
}

const stand = async (token: string, auftrag: string) => (await aktion<AuftragStand>("stand", { auftrag }, token)).inhalt;

async function warteAuf(token: string, auftrag: string, ziel: AuftragStand["zustand"]): Promise<AuftragStand> {
  const ende = Date.now() + 5000;
  for (;;) {
    const s = await stand(token, auftrag);
    if (s.zustand === ziel) return s;
    if (Date.now() > ende) throw new Error(`Zustand ${ziel} nicht erreicht, zuletzt ${s.zustand}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe("decoupled", () => {
  it("läuft von der Frage bis fertig: die Anzeige verschwindet, wenn der Adapter die Freigabe erkannt hat", async () => {
    await aufbauen();
    const g = await geraet("Handy");
    skript = async ({ frageTan }) => {
      const zurueck = new AbortController();
      void frageTan({ text: "Bitte in der App freigeben.", decoupled: true }, zurueck.signal);
      await new Promise((r) => setTimeout(r, 150));
      zurueck.abort();
    };
    const auftrag = await los(g.token);
    const s = await warteAuf(g.token, auftrag, "tanNoetig");
    expect(s.frage).toMatchObject({ text: "Bitte in der App freigeben.", decoupled: true });
    expect(s.frage?.id).toMatch(/\S/);
    expect(s.gestartetVon).toBe("Handy");
    const ende = await warteAuf(g.token, auftrag, "fertig");
    expect(ende.frage).toBeUndefined();
    expect(ende.art).toBe("abruf");
    expect(ende.ergebnis).toEqual({ konten: [], depots: [] });
  });

  it("für decoupled gibt es keine TAN zu schicken", async () => {
    await aufbauen();
    const g = await geraet("Handy");
    skript = async ({ frageTan }) => {
      const zurueck = new AbortController();
      void frageTan({ decoupled: true }, zurueck.signal);
      await new Promise((r) => setTimeout(r, 200));
      zurueck.abort();
    };
    const auftrag = await los(g.token);
    const s = await warteAuf(g.token, auftrag, "tanNoetig");
    const e = await aktion("tan", { auftrag, frage: s.frage!.id, tan: "123456" }, g.token);
    expect(e.status).toBe(422);
    expect(fehlerCode(e)).toBe("server.abruf.frageUnbekannt");
    await warteAuf(g.token, auftrag, "fertig");
  });
});

describe("abtippen", () => {
  it("mit richtiger TAN fertig; das Bild der photoTAN geht als Base64 mit", async () => {
    await aufbauen();
    const g = await geraet("Laptop");
    let erhalten: string | undefined;
    skript = async ({ frageTan }) => {
      erhalten = await frageTan({ text: "Gib die TAN ein.", bild: { mimeType: "image/png", daten: Uint8Array.from([1, 2, 3, 250]) }, decoupled: false });
      if (erhalten !== "246810") throw new Error("falsch");
    };
    const auftrag = await los(g.token);
    const s = await warteAuf(g.token, auftrag, "tanNoetig");
    expect(s.frage).toMatchObject({ decoupled: false, text: "Gib die TAN ein.", bild: { mimeType: "image/png", base64: Buffer.from([1, 2, 3, 250]).toString("base64") } });
    const e = await aktion("tan", { auftrag, frage: s.frage!.id, tan: "246810" }, g.token);
    expect(e.status).toBe(200);
    await warteAuf(g.token, auftrag, "fertig");
    expect(erhalten).toBe("246810");
  });

  it("mit falscher TAN ein Fehler als Schlüssel — und weder PIN noch TAN stehen in einer Antwort oder im Log", async () => {
    await aufbauen();
    const g = await geraet("Laptop");
    skript = async ({ frageTan, pin }) => {
      const tan = await frageTan({ decoupled: false });
      // Eine Bank, die in ihrer Meldung wiederholt, was man ihr schickte.
      throw new Error(`9942 TAN ${tan} zur PIN ${pin} ungültig`);
    };
    const auftrag = await los(g.token);
    const s = await warteAuf(g.token, auftrag, "tanNoetig");
    await aktion("tan", { auftrag, frage: s.frage!.id, tan: "998877" }, g.token);
    const ende = await warteAuf(g.token, auftrag, "fehler");
    expect(ende.fehler).toEqual({ code: "server.abruf.fehlgeschlagen" });
    const alles = antworten.join("\n");
    expect(alles).not.toContain("998877");
    expect(alles).not.toContain("4711");
    const log = protokoll.join("\n");
    expect(log).toContain("gescheitert");
    expect(log).not.toContain("998877");
    expect(log).not.toContain("4711");
  });

  it("eine Antwort auf eine unbekannte Frage zählt nicht", async () => {
    await aufbauen();
    const g = await geraet("Laptop");
    skript = async ({ frageTan }) => void (await frageTan({ decoupled: false }));
    const auftrag = await los(g.token);
    await warteAuf(g.token, auftrag, "tanNoetig");
    const e = await aktion("tan", { auftrag, frage: "falsche-frage", tan: "1" }, g.token);
    expect(fehlerCode(e)).toBe("server.abruf.frageUnbekannt");
    await aktion("abbrechen", { auftrag }, g.token);
  });
});

describe("abbrechen und Ablauf", () => {
  it("abbrechen beendet den Auftrag, die Rückfrage bekommt keine Antwort, und der Zugang wird wieder frei", async () => {
    await aufbauen();
    const g = await geraet("Laptop");
    let antwort: string | undefined = "nicht gesetzt";
    skript = async ({ frageTan }) => {
      antwort = await frageTan({ decoupled: false });
      throw new Error("Abgebrochen: keine TAN eingegeben.");
    };
    const auftrag = await los(g.token);
    await warteAuf(g.token, auftrag, "tanNoetig");
    expect((await aktion("abbrechen", { auftrag }, g.token)).status).toBe(200);
    const s = await stand(g.token, auftrag);
    expect(s.zustand).toBe("abgebrochen");
    expect(s.frage).toBeUndefined();
    // Der Lauf endet; erst dann ist der Zugang frei.
    const ende = Date.now() + 3000;
    let neu: Ergebnis<{ auftrag: string }>;
    do {
      neu = await aktion("starten", { art: "abruf", zugangId: "z1", heute: "2026-12-06" }, g.token);
      if (neu.status !== 200) await new Promise((r) => setTimeout(r, 10));
    } while (neu.status !== 200 && Date.now() < ende);
    expect(neu.status).toBe(200);
    expect(antwort).toBeUndefined();
  });

  it("eine offene Frage läuft nach der Frist ab, und der Auftrag endet sauber", async () => {
    await aufbauen({
      abruf: {
        bankenliste: [{ url: BANK_URL }],
        frageFristMs: 80,
        adapterBauen: ({ endpunktFreigeben }) => ({
          ...testAdapter,
          anmelden: async (zugang, pin, frageTan) => {
            endpunktFreigeben(zugang.url);
            await skript({ zugang, pin, frageTan });
            return testSitzung();
          },
        }),
      },
    });
    const g = await geraet("Laptop");
    skript = async ({ frageTan }) => {
      const tan = await frageTan({ decoupled: false });
      if (tan === undefined) throw new Error("Abgebrochen: keine TAN eingegeben.");
    };
    const auftrag = await los(g.token);
    const ende = await warteAuf(g.token, auftrag, "fehler");
    expect(ende.fehler).toEqual({ code: "server.abruf.frageAbgelaufen" });
    expect(ende.frage).toBeUndefined();
  });

  it("ein beendeter Auftrag bleibt eine Weile abholbar und geht dann", async () => {
    await aufbauen({
      abruf: {
        bankenliste: [{ url: BANK_URL }],
        aufbewahrungMs: 60,
        adapterBauen: () => ({ ...testAdapter, anmelden: async () => testSitzung() }),
      },
    });
    const g = await geraet("Laptop");
    const auftrag = await los(g.token);
    await warteAuf(g.token, auftrag, "fertig");
    expect((await aktion("stand", { auftrag }, g.token)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 120));
    const weg = await aktion("stand", { auftrag }, g.token);
    expect(weg.status).toBe(422);
    expect(fehlerCode(weg)).toBe("server.abruf.auftragUnbekannt");
  });
});

describe("Voraussetzungen des Starts", () => {
  it("ein zweiter Auftrag für denselben Zugang: laeuftSchon", async () => {
    await aufbauen();
    const g = await geraet("Laptop");
    skript = async ({ frageTan }) => void (await frageTan({ decoupled: false }));
    const auftrag = await los(g.token);
    await warteAuf(g.token, auftrag, "tanNoetig");
    const zweiter = await aktion("starten", { art: "pruefen", zugangId: "z1" }, g.token);
    expect(zweiter.status).toBe(422);
    expect(fehlerCode(zweiter)).toBe("server.abruf.laeuftSchon");
    await aktion("abbrechen", { auftrag }, g.token);
  });

  it("ohne PIN im Auftrag und ohne hinterlegte: pinFehlt", async () => {
    await aufbauen({}, { pin: false });
    const g = await geraet("Laptop");
    const e = await aktion("starten", { art: "abruf", zugangId: "z1", heute: "2026-12-06" }, g.token);
    expect(e.status).toBe(422);
    expect(fehlerCode(e)).toBe("server.abruf.pinFehlt");
    expect(angemeldet).toBe(0);
  });

  it("ohne Produktnummer in der Verwaltung: produktnummerFehlt — und nichts geht an die Bank", async () => {
    await aufbauen({}, { produktnummer: false });
    const g = await geraet("Laptop");
    const e = await aktion("starten", { art: "abruf", zugangId: "z1", heute: "2026-12-06" }, g.token);
    expect(fehlerCode(e)).toBe("server.abruf.produktnummerFehlt");
    expect(angemeldet).toBe(0);
  });

  it("eine PIN im Auftrag gilt für diesen einen und wird nicht gespeichert; sonst gilt die hinterlegte", async () => {
    await aufbauen({}, { pin: false });
    const g = await geraet("Laptop");
    const a1 = await los(g.token, { pin: "55555" }); // privacy-ok
    await warteAuf(g.token, a1, "fertig");
    expect(gesehenePins).toEqual(["55555"]);
    expect(await pinLesen(laufend.db, "z1")).toBeNull();
    const zeilen = await laufend.db.select<{ name: string; wert: string }[]>("SELECT name, wert FROM server_geheimnis");
    expect(JSON.stringify(zeilen)).not.toContain("55555");

    await pinSetzen(laufend.db, "z1", "hinterlegt-1", uhr);
    const a2 = await los(g.token);
    await warteAuf(g.token, a2, "fertig");
    expect(gesehenePins).toEqual(["55555", "hinterlegt-1"]);
    // Eine im Auftrag genannte PIN schlägt die hinterlegte.
    const a3 = await los(g.token, { pin: "55555" }); // privacy-ok
    await warteAuf(g.token, a3, "fertig");
    expect(gesehenePins.at(-1)).toBe("55555");
    expect(await pinLesen(laufend.db, "z1")).toBe("hinterlegt-1");
    expect(antworten.join("\n")).not.toContain("55555");
    expect(antworten.join("\n")).not.toContain("hinterlegt-1");
    expect(protokoll.join("\n")).not.toContain("55555");
    expect(protokoll.join("\n")).not.toContain("hinterlegt-1");
  });

  it("ein Zugang der Art hanseatic wird mit eigenem Fehler abgewiesen", async () => {
    await aufbauen();
    await zugangAnlegen("h1", "https://hanseatic.example/", "hanseatic");
    const g = await geraet("Laptop");
    const e = await aktion("starten", { art: "abruf", zugangId: "h1", heute: "2026-12-06", pin: "1" }, g.token);
    expect(fehlerCode(e)).toBe("server.abruf.nurFints");
    expect(angemeldet).toBe(0);
  });

  it("ein unbekannter Zugang: zugangUnbekannt", async () => {
    await aufbauen();
    const g = await geraet("Laptop");
    const e = await aktion("starten", { art: "abruf", zugangId: "gibt-es-nicht", heute: "2026-12-06", pin: "1" }, g.token);
    expect(fehlerCode(e)).toBe("server.abruf.zugangUnbekannt");
  });

  it("ein Endpunkt ausserhalb der DK-Liste wird abgewiesen, bevor etwas an die Bank geht", async () => {
    await aufbauen();
    await zugangAnlegen("fremd", "https://nicht-in-der-liste.example/fints");
    const g = await geraet("Laptop");
    const auftrag = (await aktion<{ auftrag: string }>("starten", { art: "abruf", zugangId: "fremd", heute: "2026-12-06", pin: "1" }, g.token)).inhalt.auftrag;
    const s = await warteAuf(g.token, auftrag, "fehler");
    expect(s.fehler).toEqual({ code: "server.abruf.endpunktUnbekannt" });
    expect(angemeldet).toBe(0);
  });

  it("ein Endpunkt in der Liste geht durch, auch mit anderem Pfad (verglichen wird der Host)", async () => {
    await aufbauen();
    await zugangAnlegen("pfad", "https://bank.example/anderer/pfad");
    const g = await geraet("Laptop");
    const auftrag = (await aktion<{ auftrag: string }>("starten", { art: "abruf", zugangId: "pfad", heute: "2026-12-06", pin: "1" }, g.token)).inhalt.auftrag;
    await warteAuf(g.token, auftrag, "fertig");
    expect(angemeldet).toBe(1);
  });

  it("die Eingabe wird geprüft: Art, Datum, Zeitraum", async () => {
    await aufbauen();
    const g = await geraet("Laptop");
    for (const k of [
      { art: "anderes", zugangId: "z1", heute: "2026-12-06" },
      { art: "abruf", zugangId: "z1" },
      { art: "abruf", zugangId: "z1", heute: "2026-02-30" },
      { art: "abruf", zugangId: "z1", heute: "2026-12-06", rueckgriffTage: 0 },
      { art: "abruf", zugangId: "z1", heute: "2026-12-06", rueckgriffTage: 1.5 },
      { art: "abruf", zugangId: "", heute: "2026-12-06" },
      { art: "abruf", zugangId: "z1", heute: "2026-12-06", pin: 12 },
    ]) {
      expect((await aktion("starten", k, g.token)).status, JSON.stringify(k)).toBe(400);
    }
    expect(angemeldet).toBe(0);
  });
});

describe("Prüfen", () => {
  it("liefert Konten, Salden und Hinweise, ohne den Zugang und ohne die PIN", async () => {
    await aufbauen({
      abruf: {
        bankenliste: [{ url: BANK_URL }],
        adapterBauen: () => ({
          ...testAdapter,
          anmelden: async () => ({
            ...testSitzung(),
            konten: [{ nummer: "1", schluessel: "1|", bezeichnung: "Probe", kannSaldo: true, kannUmsaetze: true, kannDepot: false }],
            saldo: async () => ({ betrag: 4242, datum: "2026-12-06", waehrung: "EUR" }),
          }),
        }),
      },
    });
    const g = await geraet("Laptop");
    const auftrag = (await aktion<{ auftrag: string }>("starten", { art: "pruefen", zugangId: "z1" }, g.token)).inhalt.auftrag;
    const s = await warteAuf(g.token, auftrag, "fertig");
    expect(s.art).toBe("pruefen");
    expect(s.ergebnis).toMatchObject({ konten: [{ schluessel: "1|" }], salden: { "1|": 4242 }, hinweise: ["0020 ok"] });
    expect(JSON.stringify(s.ergebnis)).not.toContain("4711");
    // Die Bankparameter liegen jetzt am Zugang auf dem Server.
    const zugang = (await dienste.bankzugaenge()).find((z) => z.id === "z1");
    expect(zugang?.bankparameter).toBe("{}");
  });
});

describe("Wer darf", () => {
  it("ohne Anmeldung und mit unbekanntem Token: 401, dieselbe Antwort", async () => {
    await aufbauen();
    const a = await aktion("starten", { art: "abruf", zugangId: "z1", heute: "2026-12-06" }, null);
    const b = await aktion("starten", { art: "abruf", zugangId: "z1", heute: "2026-12-06" }, "x".repeat(43));
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(JSON.stringify(a.inhalt)).toBe(JSON.stringify(b.inhalt));
    expect(angemeldet).toBe(0);
  });

  it("ein wartendes Gerät kommt nicht durch", async () => {
    await aufbauen();
    const antwort = await fetch(url("/api/anmelden"), {
      method: "POST",
      headers: { "content-type": "application/json", [KOPF_LEITUNG]: String(LEITUNG_VERSION) },
      body: JSON.stringify({ geraetename: "Wartend" }),
    });
    const { token } = (await antwort.json()) as { token: string };
    expect((await aktion("stand", { auftrag: "x" }, token)).status).toBe(401);
  });

  it("ein Agent-Token startet nichts und beantwortet nichts: dieselbe 401 wie ein unbekanntes Token", async () => {
    await aufbauen();
    const agent = await agentAnlegen(laufend.db, "Agent", ["lesen"], uhr);
    const unbekannt = await aktion("starten", { art: "abruf", zugangId: "z1", heute: "2026-12-06" }, "y".repeat(43));
    for (const [name, k] of [["starten", { art: "abruf", zugangId: "z1", heute: "2026-12-06", pin: "1" }], ["stand", { auftrag: "a" }], ["tan", { auftrag: "a", frage: "f", tan: "1" }], ["abbrechen", { auftrag: "a" }]] as const) {
      const e = await aktion(name, k, agent.token);
      expect(e.status, name).toBe(401);
      expect(JSON.stringify(e.inhalt), name).toBe(JSON.stringify(unbekannt.inhalt));
    }
    expect(angemeldet).toBe(0);
  });

  it("ein Fenster ohne entsperrte Sitzung wird abgewiesen: appGesperrt", async () => {
    await aufbauen();
    const antwort = await fetch(url("/api/anmelden"), {
      method: "POST",
      headers: { "content-type": "application/json", [KOPF_LEITUNG]: String(LEITUNG_VERSION) },
      body: JSON.stringify({ geraetename: "Fenster", cookie: true }),
    });
    const cookie = /mm_geraet=([^;]+)/.exec(antwort.headers.get("set-cookie") ?? "")![1]!;
    const { freigabecode } = (await antwort.json()) as { freigabecode: string };
    await freigeben(laufend.db, freigabecode, uhr, []);
    const e = await aktion("starten", { art: "abruf", zugangId: "z1", heute: "2026-12-06", pin: "1" }, null, { kopf: { cookie: `mm_geraet=${cookie}` } });
    expect(e.status).toBe(401);
    expect(e.inhalt).toMatchObject({ fehler: "appGesperrt" });
    expect(angemeldet).toBe(0);
  });

  it("ein zweites entsperrtes Gerät sieht den Auftrag und beantwortet die Frage", async () => {
    await aufbauen();
    const a = await geraet("Handy");
    const b = await geraet("Laptop");
    let erhalten: string | undefined;
    skript = async ({ frageTan }) => {
      erhalten = await frageTan({ decoupled: false });
    };
    const auftrag = await los(a.token);
    const s = await warteAuf(b.token, auftrag, "tanNoetig");
    expect(s.gestartetVon).toBe("Handy");
    expect((await aktion("tan", { auftrag, frage: s.frage!.id, tan: "135790" }, b.token)).status).toBe(200);
    const ende = await warteAuf(a.token, auftrag, "fertig");
    expect(ende.gestartetVon).toBe("Handy");
    expect(erhalten).toBe("135790");
  });

  it("Methode, Version, Inhaltstyp, Aktion und Grösse werden geprüft", async () => {
    await aufbauen();
    const g = await geraet("Laptop");
    const get = await fetch(url("/api/abruf/stand"), { method: "GET", headers: { authorization: `Bearer ${g.token}` } });
    expect(get.status).toBe(405);
    const alt = await fetch(url("/api/abruf/stand"), { method: "POST", headers: { authorization: `Bearer ${g.token}`, "content-type": "application/json", [KOPF_LEITUNG]: "999" }, body: "{}" });
    expect(alt.status).toBe(426);
    const typ = await fetch(url("/api/abruf/stand"), { method: "POST", headers: { authorization: `Bearer ${g.token}`, "content-type": "text/plain", [KOPF_LEITUNG]: String(LEITUNG_VERSION) }, body: "{}" });
    expect(typ.status).toBe(415);
    expect((await aktion("gibtsnicht", {}, g.token)).status).toBe(404);
    expect((await aktion("stand", { auftrag: "x" }, g.token, { roh: "x".repeat(20000) })).status).toBe(413);
    expect((await aktion("stand", {}, g.token, { roh: "{kaputt" })).status).toBe(400);
  });
});

describe("Die Probebank", () => {
  async function probe(konfig: Partial<Konfiguration> = {}) {
    await aufbauen({ probebank: true, abruf: { probebankDecoupledMs: 120 }, ...konfig }, { produktnummer: false, pin: false, zugang: false });
    await zugangAnlegen("pb", PROBEBANK_URL);
  }

  it("der ganze Weg: decoupled beim Anmelden, abtippen beim Umsatzabruf, Buchungen im Bestand", async () => {
    await probe();
    const g = await geraet("Handy");
    const konto = (await laufend.db.select<{ id: string }[]>("SELECT id FROM zahlungskonto WHERE aktiv = 1 ORDER BY id LIMIT 1"))[0]!.id;
    await sqliteKontozuordnungRepository.speichern({ zugangId: "pb", schluessel: "1000001|", zahlungskontoId: konto });
    const vorher = (await laufend.db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM ist_buchung"))[0]!.n;

    const auftrag = (await aktion<{ auftrag: string }>("starten", { art: "abruf", zugangId: "pb", heute: "2026-12-06", pin: "1", rueckgriffTage: 60 }, g.token)).inhalt.auftrag;
    const frage1 = await warteAuf(g.token, auftrag, "tanNoetig");
    expect(frage1.frage?.decoupled).toBe(true);
    // Die Freigabe kommt von selbst; danach fragt die Probebank per abtippen.
    let frage2: AuftragStand;
    const ende = Date.now() + 5000;
    for (;;) {
      frage2 = await stand(g.token, auftrag);
      if (frage2.zustand === "tanNoetig" && frage2.frage && !frage2.frage.decoupled) break;
      if (Date.now() > ende) throw new Error(`keine Frage zum Abtippen: ${JSON.stringify(frage2)} ${protokoll.join("|")}`);
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(frage2.frage?.text).toContain(PROBE_TAN);
    await aktion("tan", { auftrag, frage: frage2.frage!.id, tan: PROBE_TAN }, g.token);
    const fertig = await warteAuf(g.token, auftrag, "fertig");
    const ergebnis = fertig.ergebnis as { konten: { neu?: number; ergebnis?: { neu: number }; fehler?: string }[] };
    expect(ergebnis.konten[0]?.fehler).toBeUndefined();
    expect(ergebnis.konten[0]?.ergebnis?.neu).toBeGreaterThan(0);
    const nachher = (await laufend.db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM ist_buchung"))[0]!.n;
    expect(nachher).toBeGreaterThan(vorher);
  });

  it("eine falsche TAN der Probebank ist ein Fehler, nicht ein Abruf", async () => {
    await probe();
    const g = await geraet("Handy");
    const konto = (await laufend.db.select<{ id: string }[]>("SELECT id FROM zahlungskonto WHERE aktiv = 1 ORDER BY id LIMIT 1"))[0]!.id;
    await sqliteKontozuordnungRepository.speichern({ zugangId: "pb", schluessel: "1000001|", zahlungskontoId: konto });
    const auftrag = (await aktion<{ auftrag: string }>("starten", { art: "abruf", zugangId: "pb", heute: "2026-12-06", pin: "1" }, g.token)).inhalt.auftrag;
    await warteAuf(g.token, auftrag, "tanNoetig"); // decoupled
    for (;;) {
      const s = await stand(g.token, auftrag);
      if (s.zustand === "tanNoetig" && s.frage && !s.frage.decoupled) {
        await aktion("tan", { auftrag, frage: s.frage.id, tan: "000000" }, g.token);
        break;
      }
      await new Promise((r) => setTimeout(r, 10));
    }
    const fertig = await warteAuf(g.token, auftrag, "fertig");
    // abrufAusfuehren meldet ein Konto, das scheitert, als Befund und kippt nicht den ganzen Lauf.
    const k = (fertig.ergebnis as { konten: { fehler?: string }[] }).konten[0]!;
    expect(k.fehler).toMatch(/falsche TAN/);
    expect(JSON.stringify(antworten)).not.toContain("000000\"");
  });

  it("ein Zugang, der nicht auf die Probebank zeigt, geht nie an eine echte Bank", async () => {
    await probe();
    await zugangAnlegen("echt", BANK_URL);
    const g = await geraet("Handy");
    const e = await aktion("starten", { art: "abruf", zugangId: "echt", heute: "2026-12-06", pin: "1" }, g.token);
    expect(fehlerCode(e)).toBe("server.abruf.nurProbebank");
    expect(angemeldet).toBe(0);
  });

  it("ohne die Probebank ist ihr Zugang nicht in der DK-Liste und wird abgewiesen", async () => {
    await aufbauen({}, { zugang: false });
    await zugangAnlegen("pb", PROBEBANK_URL);
    await pinSetzen(laufend.db, "pb", "1", uhr);
    const g = await geraet("Handy");
    const auftrag = (await aktion<{ auftrag: string }>("starten", { art: "pruefen", zugangId: "pb" }, g.token)).inhalt.auftrag;
    expect((await warteAuf(g.token, auftrag, "fehler")).fehler?.code).toBe("server.abruf.endpunktUnbekannt");
  });
});

describe("Probebank und Spielstand-Merker", () => {
  const konfig = (nr: number, extra: Partial<Konfiguration>): Konfiguration => {
    const schluesselDatei = join(ordner, `merker-code${nr}`);
    writeFileSync(schluesselDatei, `${TESTCODE}\n`);
    return { datei: join(ordner, `merker${nr}.db`), schluesselDatei, spielstand: false, port: 0, host: "127.0.0.1", herkuenfte: [], leitung: { jetzt: () => uhr }, ...extra };
  };

  it("MM_PROBEBANK ohne Spielstand-Merker: der Start bricht ab, mit klarer Meldung", async () => {
    // Ein Bestand, der NICHT als Spielstand angelegt wurde (so sähe ein echter aus).
    const echt = await starten(konfig(1, {}));
    await echt.herunterfahren();
    await expect(starten(konfig(1, { probebank: true }))).rejects.toThrow(/nicht als Spielstand angelegt/);
    // Und er hat nichts offen gelassen: derselbe Bestand startet ohne Probebank wieder.
    const wieder = await starten(konfig(1, {}));
    await wieder.herunterfahren();
  });

  it("mit dem Merker (Spielstand beim Anlegen) startet er, und der Merker bleibt für den nächsten Start", async () => {
    const erst = await starten(konfig(2, { spielstand: true, probebank: true }));
    await erst.herunterfahren();
    const zweit = await starten(konfig(2, { probebank: true }));
    await zweit.herunterfahren();
  });

  it("MM_PROBEBANK wird aus der Umgebung gelesen, nur als „1“", async () => {
    const { konfigurationLesen } = await import("./start");
    const basis = { MM_SCHLUESSELDATEI: "/x" };
    expect(konfigurationLesen({ ...basis, MM_PROBEBANK: "1" }).probebank).toBe(true);
    expect(konfigurationLesen({ ...basis, MM_PROBEBANK: "0" }).probebank).toBe(false);
    expect(konfigurationLesen({ ...basis, MM_PROBEBANK: "ja" }).probebank).toBe(false);
    expect(konfigurationLesen(basis).probebank).toBe(false);
  });
});
