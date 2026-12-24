// Der tägliche Abruf (Stufe 3d): echtes SQLCipher, der erfundene Spielstand, ein eingespeister
// Adapter, die Uhr von aussen. Der Zeitgeber wird mit `zeitplan.pruefen()` selbst getaktet;
// der Takt im Prozess ist auf eine Stunde gestellt und kommt in keinem Test vor.

import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as dienste from "../src/adapters/dienste";
import { sqliteKontozuordnungRepository } from "../src/adapters/persistence/sqliteBankzugangRepositories";
import { dekodieren, kodieren } from "../src/adapters/leitung/kodierung";
import { KOPF_LEITUNG, LEITUNG_VERSION } from "../src/adapters/leitung/version";
import type { Abrufadapter, TanFrager } from "../src/application/index";
import { agentAnlegen, freigeben } from "./geraete";
import { pinSetzen, produktnummerSetzen } from "./bankgeheimnisse";
import { codeAusSchluessel } from "./schluessel";
import { sicherungsname, sicherungsordner } from "./sicherung";
import { starten, type Konfiguration, type LaufenderServer } from "./start";
import { zeitplanStarten } from "./zeitplan";
import { einstellungLesen, einstellungSetzen, freigabenOffen, laeufeLesen, taeglichSetzen } from "./zeitplanzustand";

const TESTCODE = codeAusSchluessel(new Uint8Array(32).fill(0x5e));
const BANK_URL = "https://bank.example/fints";
const PRODUKTNUMMER = "P".repeat(25);
const PIN = "4711"; // privacy-ok
const TAN = "987654";

const ordner = mkdtempSync(join(tmpdir(), "mm-zeitplan-"));
afterAll(() => rmSync(ordner, { recursive: true, force: true }));

/** 06:00 in Berlin ist im Winter 05:00 UTC. */
const VOR_DER_ZEIT = "2026-12-06T04:30:00.000Z";
const ZUR_ZEIT = "2026-12-06T05:00:00.000Z";
const SPAETER = "2026-12-06T11:00:00.000Z";
const NAECHSTER_TAG = "2026-12-07T05:30:00.000Z";

let uhr = new Date(VOR_DER_ZEIT);
const setzeUhr = (iso: string) => void (uhr = new Date(iso));
let zaehler = 0;
let laufend: LaufenderServer;
let konfig: Konfiguration;
const protokoll: string[] = [];
const antworten: string[] = [];

type Skript = (kontext: { zugang: { id?: string; url: string }; pin: string; frageTan: TanFrager }) => Promise<void>;
let skript: Skript = async () => undefined;
let angemeldet = 0;
const reihenfolge: string[] = [];

type Sitzung = Awaited<ReturnType<Abrufadapter["anmelden"]>>;
const testSitzung = (): Sitzung => ({
  konten: [],
  bankparameter: () => "{}",
  hinweise: [],
  bankNachrichten: [],
  tanVerfahren: "Test",
  profil: { standAm: "2026-12-06", tanVerfahren: [], vorfaelle: [], kontoVorfaelle: {} },
  saldo: async () => null,
  umsaetze: async () => {
    throw new Error("nicht gebraucht");
  },
  depot: async () => null,
});

type Voraussetzung = { produktnummer?: boolean; pin?: boolean; schalter?: boolean };

async function zugangAnlegen(id: string, bezeichnung: string, schalter: boolean, pin: boolean) {
  await dienste.bankzugangSpeichern({ id, bezeichnung, art: "fints", url: BANK_URL, blz: "99999900", benutzer: "benutzer", taeglicherAbruf: schalter });
  const konto = (await laufend.db.select<{ id: string }[]>("SELECT id FROM zahlungskonto WHERE aktiv = 1 ORDER BY id LIMIT 1"))[0]!.id;
  await sqliteKontozuordnungRepository.speichern({ zugangId: id, schluessel: `${id}|`, zahlungskontoId: konto });
  if (pin) await pinSetzen(laufend.db, id, PIN, uhr);
}

async function aufbauen(v: Voraussetzung = {}, extra: Partial<Konfiguration> = {}) {
  const nr = zaehler++;
  const schluesselDatei = join(ordner, `code${nr}`);
  writeFileSync(schluesselDatei, `${TESTCODE}\n`);
  konfig = {
    datei: join(ordner, `db${nr}.db`),
    schluesselDatei,
    spielstand: true,
    port: 0,
    host: "127.0.0.1",
    herkuenfte: [],
    leitung: { jetzt: () => uhr },
    zeitplanIntervallMs: 3_600_000,
    sicherungsintervallMs: 3_600_000,
    abruf: {
      bankenliste: [{ url: BANK_URL }],
      frageFristMs: 5000,
      adapterBauen: ({ endpunktFreigeben }): Abrufadapter => ({
        id: "test",
        name: "Test",
        anmelden: async (zugang, pin, frageTan) => {
          endpunktFreigeben(zugang.url);
          angemeldet++;
          reihenfolge.push(existsSync(join(sicherungsordner(konfig.datei), sicherungsname(konfig.datei, "2026-12-06"))) ? "mit-sicherung" : "ohne-sicherung");
          await skript({ zugang, pin, frageTan });
          return testSitzung();
        },
      }),
    },
    ...extra,
  };
  laufend = await starten(konfig);
  if (v.produktnummer !== false) await produktnummerSetzen(laufend.db, PRODUKTNUMMER, uhr);
  await zugangAnlegen("z1", "Zugang eins", v.schalter !== false, v.pin !== false);
}

beforeEach(() => {
  protokoll.length = 0;
  antworten.length = 0;
  reihenfolge.length = 0;
  angemeldet = 0;
  skript = async () => undefined;
  setzeUhr(VOR_DER_ZEIT);
  for (const art of ["log", "error", "warn"] as const) {
    vi.spyOn(console, art).mockImplementation((...a: unknown[]) => void protokoll.push(a.map(String).join(" ")));
  }
});
afterEach(async () => {
  await laufend?.herunterfahren();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const url = (pfad: string) => `http://127.0.0.1:${laufend.port}${pfad}`;
const kopf = { "content-type": "application/json", [KOPF_LEITUNG]: String(LEITUNG_VERSION) };

async function geraet(name: string, rechte: readonly "verwalten"[] = []): Promise<string> {
  const a = await fetch(url("/api/anmelden"), { method: "POST", headers: kopf, body: JSON.stringify({ geraetename: name }) });
  const { token, freigabecode } = (await a.json()) as { token: string; freigabecode: string };
  await freigeben(laufend.db, freigabecode, uhr, rechte);
  return token;
}

async function post(pfad: string, koerper: unknown, token: string | null, extra: Record<string, string> = {}) {
  const a = await fetch(url(pfad), { method: "POST", headers: { ...kopf, ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra }, body: JSON.stringify(koerper) });
  const text = await a.text();
  antworten.push(text);
  let inhalt: unknown = text;
  try {
    inhalt = dekodieren(text);
  } catch {
    // kein kodierter Körper
  }
  return { status: a.status, inhalt: inhalt as Record<string, unknown> };
}

const lauf = async (id = "z1") => (await laeufeLesen(laufend.db)).find((z) => z.zugangId === id)!;

/** Ein Skript, das so tut, als verlange die Bank eine TAN, und bei „abgebrochen“ scheitert wie der echte Adapter. */
const tanVerlangt: Skript = async ({ frageTan }) => {
  const tan = await frageTan({ text: "Bitte TAN eingeben.", decoupled: false });
  if (tan === undefined) throw new Error("Abgebrochen: keine TAN eingegeben.");
};

describe("Wann der Zeitplan läuft", () => {
  it("startet vor der Uhrzeit nicht, zur Uhrzeit genau einmal je Tag", async () => {
    await aufbauen();
    await laufend.zeitplan.pruefen();
    expect(angemeldet).toBe(0);
    setzeUhr(ZUR_ZEIT);
    await laufend.zeitplan.pruefen();
    expect(angemeldet).toBe(1);
    expect((await lauf()).ergebnis).toBe("ok");
    await laufend.zeitplan.pruefen();
    setzeUhr(SPAETER);
    await laufend.zeitplan.pruefen();
    expect(angemeldet).toBe(1);
    setzeUhr(NAECHSTER_TAG);
    await laufend.zeitplan.pruefen();
    expect(angemeldet).toBe(2);
  });

  it("holt am selben Tag nach, wenn der Server zur Uhrzeit aus war", async () => {
    await aufbauen();
    setzeUhr(SPAETER);
    await laufend.zeitplan.pruefen();
    expect(angemeldet).toBe(1);
  });

  it("aus heisst aus", async () => {
    await aufbauen();
    await einstellungSetzen(laufend.db, { an: false });
    setzeUhr(SPAETER);
    await laufend.zeitplan.pruefen();
    expect(angemeldet).toBe(0);
    expect(await lauf()).toMatchObject({ ergebnis: null });
  });

  it("die Uhrzeit lässt sich wechseln", async () => {
    await aufbauen();
    await einstellungSetzen(laufend.db, { uhrzeit: "07:30" });
    setzeUhr(ZUR_ZEIT);
    await laufend.zeitplan.pruefen();
    expect(angemeldet).toBe(0);
    await einstellungSetzen(laufend.db, { uhrzeit: "06:00" });
    await laufend.zeitplan.pruefen();
    expect(angemeldet).toBe(1);
  });

  it("die Sicherung des Tages liegt vor dem Abruf da", async () => {
    await aufbauen();
    setzeUhr(ZUR_ZEIT);
    await laufend.zeitplan.pruefen();
    expect(reihenfolge).toEqual(["mit-sicherung"]);
  });
});

describe("Wer abgerufen wird", () => {
  it("ein Zugang mit ausgeschaltetem Schalter wird nie abgerufen, auch mit PIN, und bekommt kein „Freigabe nötig“", async () => {
    await aufbauen({ schalter: false });
    skript = tanVerlangt;
    setzeUhr(ZUR_ZEIT);
    await laufend.zeitplan.pruefen();
    expect(angemeldet).toBe(0);
    expect(await lauf()).toMatchObject({ taeglich: false, ergebnis: null, freigabeSeit: null });
    expect(await freigabenOffen(laufend.db)).toEqual([]);
  });

  it("ein Zugang ohne PIN wird übersprungen und steht als „pinFehlt“ da", async () => {
    await aufbauen({ pin: false });
    setzeUhr(ZUR_ZEIT);
    await laufend.zeitplan.pruefen();
    expect(angemeldet).toBe(0);
    expect((await lauf()).ergebnis).toBe("pinFehlt");
  });

  it("ohne Produktnummer läuft nichts, und der Zustand sagt es", async () => {
    await aufbauen({ produktnummer: false });
    setzeUhr(ZUR_ZEIT);
    await laufend.zeitplan.pruefen();
    expect(angemeldet).toBe(0);
    expect(await lauf()).toMatchObject({ ergebnis: "fehler", fehler: "server.abruf.produktnummerFehlt" });
  });

  it("zwei Zugänge laufen nacheinander, einer mit Schalter aus bleibt aussen vor", async () => {
    await aufbauen();
    await zugangAnlegen("z2", "Zugang zwei", true, true);
    await zugangAnlegen("z3", "Zugang drei", false, true);
    let gleichzeitig = 0;
    let hoechstens = 0;
    skript = async () => {
      gleichzeitig++;
      hoechstens = Math.max(hoechstens, gleichzeitig);
      await new Promise((r) => setTimeout(r, 20));
      gleichzeitig--;
    };
    setzeUhr(ZUR_ZEIT);
    await laufend.zeitplan.pruefen();
    expect(angemeldet).toBe(2);
    expect(hoechstens).toBe(1);
  });

  it("läuft für einen Zugang schon ein Auftrag, wird er für den Tag übersprungen, mit Vermerk", async () => {
    await aufbauen();
    const token = await geraet("Handy");
    let frei!: () => void;
    skript = () => new Promise<void>((r) => void (frei = r));
    const start = await post("/api/abruf/starten", { art: "abruf", zugangId: "z1", heute: "2026-12-06" }, token);
    expect(start.status).toBe(200);
    setzeUhr(ZUR_ZEIT);
    await laufend.zeitplan.pruefen();
    expect(await lauf()).toMatchObject({ ergebnis: "uebersprungen", fehler: "server.abruf.laeuftSchon" });
    frei();
  });
});

describe("Freigabe nötig", () => {
  it("eine TAN-Forderung ergibt „Freigabe nötig“; der Auftrag ist beendet und der Zugang frei", async () => {
    await aufbauen();
    skript = tanVerlangt;
    setzeUhr(ZUR_ZEIT);
    await laufend.zeitplan.pruefen();
    const z = await lauf();
    expect(z.ergebnis).toBe("freigabeNoetig");
    expect(z.freigabeSeit).toBe(ZUR_ZEIT);
    expect(await freigabenOffen(laufend.db)).toEqual([{ zugangId: "z1", seit: ZUR_ZEIT }]);
    // Frei: ein Abruf von Hand bekommt kein `laeuftSchon`.
    skript = async () => undefined;
    const token = await geraet("Handy");
    const e = await post("/api/abruf/starten", { art: "abruf", zugangId: "z1", heute: "2026-12-06" }, token);
    expect(e.status).toBe(200);
  });

  it("„seit“ bleibt der erste Zeitpunkt, auch wenn die nächste Nacht wieder scheitert", async () => {
    await aufbauen();
    skript = tanVerlangt;
    setzeUhr(ZUR_ZEIT);
    await laufend.zeitplan.pruefen();
    setzeUhr(NAECHSTER_TAG);
    await laufend.zeitplan.pruefen();
    expect((await lauf()).freigabeSeit).toBe(ZUR_ZEIT);
  });

  it("ein späterer erfolgreicher Abruf von Hand nimmt es weg", async () => {
    await aufbauen();
    skript = tanVerlangt;
    setzeUhr(ZUR_ZEIT);
    await laufend.zeitplan.pruefen();
    const token = await geraet("Handy");
    expect((await post("/api/abruf/freigaben", {}, token)).inhalt).toEqual({ freigaben: [{ zugangId: "z1", seit: ZUR_ZEIT }] });
    skript = async ({ frageTan }) => void (await frageTan({ text: "TAN", decoupled: false }));
    const start = await post("/api/abruf/starten", { art: "abruf", zugangId: "z1", heute: "2026-12-06" }, token);
    const auftrag = start.inhalt.auftrag as string;
    // Das Gerät tippt die TAN: der Lauf geht durch.
    for (let i = 0; i < 200; i++) {
      const s = await post("/api/abruf/stand", { auftrag }, token);
      const frage = (s.inhalt as { frage?: { id: string } }).frage;
      if (frage) await post("/api/abruf/tan", { auftrag, frage: frage.id, tan: TAN }, token);
      if (s.inhalt.zustand === "fertig") break;
      await new Promise((r) => setTimeout(r, 10));
    }
    expect((await post("/api/abruf/freigaben", {}, token)).inhalt).toEqual({ freigaben: [] });
  });

  it("der Schalter auf aus nimmt eine offene Freigabe mit", async () => {
    await aufbauen();
    skript = tanVerlangt;
    setzeUhr(ZUR_ZEIT);
    await laufend.zeitplan.pruefen();
    expect(await taeglichSetzen(laufend.db, "z1", false)).toBe(true);
    expect(await freigabenOffen(laufend.db)).toEqual([]);
    expect(await taeglichSetzen(laufend.db, "gibtsnicht", true)).toBe(false);
  });

  it("auch über die Leitung (`bankzugangAendern`), für jedes Gerät; der übrige Zugang bleibt", async () => {
    await aufbauen();
    skript = tanVerlangt;
    setzeUhr(ZUR_ZEIT);
    await laufend.zeitplan.pruefen();
    const token = await geraet("Handy");
    const aendern = (...argumente: unknown[]) =>
      fetch(url("/api/aufruf/bankzugangAendern"), { method: "POST", headers: { ...kopf, authorization: `Bearer ${token}` }, body: kodieren(argumente) });
    const zeile = () => laufend.db.select<Record<string, unknown>[]>("SELECT * FROM bankzugang WHERE id = 'z1'").then((z) => z[0]);
    const vorher = await zeile();
    expect((await aendern("z1", { taeglicherAbruf: false })).status).toBe(200);
    expect(await freigabenOffen(laufend.db)).toEqual([]);
    expect(await zeile()).toEqual({ ...vorher, taeglicher_abruf: 0 });
    expect((await aendern("z1", null)).status).toBe(422);
  });

  it("decoupled: wird sie nicht erteilt und endet der Lauf, steht „Freigabe nötig“ da; erteilt, läuft er durch", async () => {
    await aufbauen();
    skript = async ({ frageTan }) => {
      void frageTan({ text: "In der Banking-App freigeben.", decoupled: true });
      throw new Error("Die Freigabe in der Banking-App kam nicht rechtzeitig.");
    };
    setzeUhr(ZUR_ZEIT);
    await laufend.zeitplan.pruefen();
    expect((await lauf()).ergebnis).toBe("freigabeNoetig");
    // Wird sie in der Wartezeit der Bank erteilt, ist der Lauf ein Erfolg und die Freigabe weg.
    skript = async ({ frageTan }) => {
      void frageTan({ text: "In der Banking-App freigeben.", decoupled: true });
      await new Promise((r) => setTimeout(r, 10));
    };
    setzeUhr(NAECHSTER_TAG);
    await laufend.zeitplan.pruefen();
    expect(await lauf()).toMatchObject({ ergebnis: "ok", freigabeSeit: null });
  });
});

describe("Zustand und Betrieb", () => {
  it("der Zustand und der Tag des Starts überleben einen Neustart: nicht zweimal am Tag", async () => {
    await aufbauen();
    skript = tanVerlangt;
    setzeUhr(ZUR_ZEIT);
    await laufend.zeitplan.pruefen();
    await laufend.herunterfahren();
    laufend = await starten({ ...konfig, spielstand: false });
    expect(await lauf()).toMatchObject({ ergebnis: "freigabeNoetig", freigabeSeit: ZUR_ZEIT });
    await laufend.zeitplan.pruefen();
    expect(angemeldet).toBe(1);
    expect(await einstellungLesen(laufend.db)).toEqual({ an: true, uhrzeit: "06:00" });
  });

  it("beim Herunterfahren bleibt kein Zeitgeber offen", async () => {
    vi.useFakeTimers();
    const db = { select: async () => [{ an: 0, uhrzeit: "06:00" }], execute: async () => undefined } as never;
    const z = zeitplanStarten({ db, abruf: {} as never, jetzt: () => new Date(), sichern: async () => undefined });
    expect(vi.getTimerCount()).toBe(1);
    await z.beenden();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("im Protokoll stehen weder PIN noch TAN", async () => {
    await aufbauen();
    skript = async ({ frageTan, pin }) => {
      await frageTan({ text: "TAN", decoupled: false });
      throw new Error(`Bank wiederholt ${pin}`);
    };
    setzeUhr(ZUR_ZEIT);
    await laufend.zeitplan.pruefen();
    const alles = protokoll.join("\n") + antworten.join("\n");
    expect(alles).not.toContain(PIN);
    expect(alles).not.toContain(TAN);
    expect(protokoll.some((z) => z.includes("Zeitplan"))).toBe(true);
  });
});

describe("Wer die Freigaben sieht und die Einstellung ändert", () => {
  it("ein Agent und ein gesperrtes Fenster bekommen 401 und sehen nichts", async () => {
    await aufbauen();
    skript = tanVerlangt;
    setzeUhr(ZUR_ZEIT);
    await laufend.zeitplan.pruefen();
    const agent = await agentAnlegen(laufend.db, "Agent", ["lesen"], uhr);
    const unbekannt = await post("/api/abruf/freigaben", {}, "x".repeat(43));
    const a = await post("/api/abruf/freigaben", {}, agent.token);
    expect(a.status).toBe(401);
    expect(JSON.stringify(a.inhalt)).toBe(JSON.stringify(unbekannt.inhalt));
    const antwort = await fetch(url("/api/anmelden"), { method: "POST", headers: kopf, body: JSON.stringify({ geraetename: "Fenster", cookie: true }) });
    const cookie = /mm_geraet=([^;]+)/.exec(antwort.headers.get("set-cookie") ?? "")![1]!;
    const { freigabecode } = (await antwort.json()) as { freigabecode: string };
    await freigeben(laufend.db, freigabecode, uhr, []);
    const f = await post("/api/abruf/freigaben", {}, null, { cookie: `mm_geraet=${cookie}` });
    expect(f.status).toBe(401);
    expect(f.inhalt).toMatchObject({ fehler: "appGesperrt" });
    expect(antworten.join("")).not.toContain(PIN);
  });

  it("Einstellung und letzter Lauf sehen nur Verwalter; sie prüfen ihre Eingabe", async () => {
    await aufbauen();
    const gewoehnlich = await geraet("Handy");
    const verwalter = await geraet("Laptop", ["verwalten"]);
    expect((await post("/api/verwaltung/zeitplan", {}, gewoehnlich)).status).toBe(403);
    expect((await post("/api/verwaltung/zeitplan-setzen", { an: false }, gewoehnlich)).status).toBe(403);
    const ok = await post("/api/verwaltung/zeitplan-setzen", { uhrzeit: "07:15", an: true }, verwalter);
    expect(ok.status).toBe(200);
    expect(ok.inhalt).toMatchObject({ an: true, uhrzeit: "07:15", produktnummerFehlt: false, });
    expect((ok.inhalt as { zugaenge: { zugangId: string; taeglich: boolean }[] }).zugaenge.filter((z) => z.taeglich).map((z) => z.zugangId)).toEqual(["z1"]);
    // Die Zugänge des Spielstands sind nicht eingeschaltet: die Vorgabe ist aus.
    for (const schlecht of [{ uhrzeit: "7:15" }, { uhrzeit: "24:00" }, { an: "ja" }, {}, { zugang: "z1" }]) {
      expect((await post("/api/verwaltung/zeitplan-setzen", schlecht, verwalter)).status, JSON.stringify(schlecht)).toBe(400);
    }
    const aus = await post("/api/verwaltung/zeitplan-setzen", { zugang: "z1", taeglich: false }, verwalter);
    expect((aus.inhalt as { zugaenge: { taeglich: boolean }[] }).zugaenge.some((z) => z.taeglich)).toBe(false);
    expect((await post("/api/verwaltung/zeitplan-setzen", { zugang: "nix", taeglich: true }, verwalter)).status).toBe(404);
  });
});
