// Der Auftragsclient und die Weiche gegen den echten Server: im Server-Betrieb ruft
// `bankAbrufen` bzw. `bankzugangPruefen` das ÖRTLICHE `frageTan` des Aufrufers, schickt die
// getippte TAN zurück, zieht bei decoupled die Anzeige zurück (AbortSignal) und macht aus
// `undefined` einen Abbruch. Der Adapter des Servers ist ein Test-Adapter; es geht nichts hinaus.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as dienste from "../src/adapters/dienste";
import { FachlicherFehler } from "../src/application/index";
import type { Abrufadapter, Bankzugang, TanFrager, TanHerausforderung } from "../src/application/index";
import { anmelden } from "../src/adapters/leitung/client";
import { weicheBauen, type Betrieb } from "../src/adapters/leitung/weiche";
import { freigeben } from "./geraete";
import { pinSetzen, produktnummerSetzen } from "./bankgeheimnisse";
import { codeAusSchluessel } from "./schluessel";
import { starten, type LaufenderServer } from "./start";

const ordner = mkdtempSync(join(tmpdir(), "mm-abrufclient-"));
afterAll(() => rmSync(ordner, { recursive: true, force: true }));

const BANK_URL = "https://bank.example/fints";
const jetzt = new Date("2026-12-06T12:00:00.000Z");
let zaehler = 0;
let laufend: LaufenderServer;
type Skript = (k: { pin: string; frageTan: TanFrager }) => Promise<void>;
let skript: Skript = async () => undefined;

type Sitzung = Awaited<ReturnType<Abrufadapter["anmelden"]>>;
const sitzung = (): Sitzung => ({
  konten: [{ nummer: "1", schluessel: "1|", bezeichnung: "Probe", kannSaldo: true, kannUmsaetze: true, kannDepot: false }],
  bankparameter: () => "{}",
  hinweise: [],
  bankNachrichten: [],
  tanVerfahren: "Test",
  profil: { standAm: "2026-12-06", tanVerfahren: [], vorfaelle: [], kontoVorfaelle: {} },
  saldo: async () => ({ betrag: 99, datum: "2026-12-06", waehrung: "EUR" }),
  umsaetze: async () => {
    throw new Error("nicht gebraucht");
  },
  depot: async () => null,
});

const zugang: Bankzugang = { id: "z1", bezeichnung: "Probezugang", art: "fints", url: BANK_URL, blz: "99999900", benutzer: "u" };

beforeEach(async () => {
  for (const art of ["log", "error", "warn"] as const) vi.spyOn(console, art).mockImplementation(() => {});
  skript = async () => undefined;
  const nr = zaehler++;
  const schluesselDatei = join(ordner, `code${nr}`);
  writeFileSync(schluesselDatei, `${codeAusSchluessel(new Uint8Array(32).fill(0x5b))}\n`);
  laufend = await starten({
    datei: join(ordner, `db${nr}.db`),
    schluesselDatei,
    spielstand: true,
    port: 0,
    host: "127.0.0.1",
    leitung: { jetzt: () => jetzt },
    abruf: {
      bankenliste: [{ url: BANK_URL }],
      adapterBauen: ({ endpunktFreigeben }) => ({
        id: "test",
        name: "Test",
        anmelden: async (z, pin, frageTan) => {
          endpunktFreigeben(z.url);
          await skript({ pin, frageTan });
          return sitzung();
        },
      }),
    },
  });
  await produktnummerSetzen(laufend.db, "P".repeat(25), jetzt);
});
afterEach(async () => {
  await laufend.herunterfahren().catch(() => {});
  vi.restoreAllMocks();
});

async function weiche(betrieb?: Partial<{ token: string }>) {
  const a = await anmelden({ adresse: `http://127.0.0.1:${laufend.port}` }, "Schreibtisch");
  await freigeben(laufend.db, a.freigabecode, jetzt);
  const b: Betrieb = { art: "server", adresse: `http://127.0.0.1:${laufend.port}`, token: betrieb?.token ?? a.token! };
  const w = weicheBauen(() => dienste, { betrieb: () => b, auftrag: { intervallMs: 10 } });
  return { abruf: w("bankAbrufen"), pruefen: w("bankzugangPruefen") };
}

describe("bankAbrufen im Server-Betrieb", () => {
  it("abtippen: das örtliche frageTan bekommt die Frage samt Bild, die TAN geht zum Server", async () => {
    await dienste.bankzugangSpeichern(zugang);
    const { abruf } = await weiche();
    let gesehen: string | undefined;
    skript = async ({ frageTan }) => {
      gesehen = await frageTan({ text: "TAN bitte", bild: { mimeType: "image/png", daten: Uint8Array.from([9, 8, 7]) }, decoupled: false });
    };
    const frage = vi.fn(async (_h: TanHerausforderung) => "314159" as string | undefined);
    const ergebnis = await abruf(zugang, "1234", frage as TanFrager, "2026-12-06");
    expect(ergebnis).toEqual({ konten: [], depots: [] });
    expect(frage).toHaveBeenCalledTimes(1);
    const h = frage.mock.calls[0]![0];
    expect(h).toMatchObject({ text: "TAN bitte", decoupled: false, bild: { mimeType: "image/png" } });
    expect(Array.from(h.bild!.daten)).toEqual([9, 8, 7]);
    expect(gesehen).toBe("314159");
  });

  it("decoupled: die Frage wird angezeigt, und das AbortSignal feuert, sobald der Server sie als erledigt meldet", async () => {
    await dienste.bankzugangSpeichern(zugang);
    const { abruf } = await weiche();
    skript = async ({ frageTan }) => {
      const zurueck = new AbortController();
      void frageTan({ text: "In der App freigeben", decoupled: true }, zurueck.signal);
      await new Promise((r) => setTimeout(r, 200));
      zurueck.abort();
    };
    let signal: AbortSignal | undefined;
    let beiAnzeige: boolean | undefined;
    const frage: TanFrager = (h, z) => {
      expect(h.decoupled).toBe(true);
      signal = z;
      beiAnzeige = z?.aborted;
      // Der Dialog beantwortet decoupled nichts; hier erst, wenn das Signal kommt.
      return new Promise((fertig) => z?.addEventListener("abort", () => fertig(undefined)));
    };
    await abruf(zugang, "1234", frage, "2026-12-06");
    expect(beiAnzeige).toBe(false);
    expect(signal?.aborted).toBe(true);
  });

  it("undefined (Dialog geschlossen) wird zu einem Abbruch, und der Zugang ist danach wieder frei", async () => {
    await dienste.bankzugangSpeichern(zugang);
    const { abruf } = await weiche();
    skript = async ({ frageTan }) => {
      if ((await frageTan({ decoupled: false })) === undefined) throw new Error("Abgebrochen: keine TAN eingegeben.");
    };
    const wirft = abruf(zugang, "1234", async () => undefined, "2026-12-06");
    await expect(wirft).rejects.toMatchObject({ code: "server.abruf.abgebrochen" });
    await expect(wirft).rejects.toBeInstanceOf(FachlicherFehler);
    skript = async () => undefined;
    await expect(abruf(zugang, "1234", async () => undefined, "2026-12-06")).resolves.toEqual({ konten: [], depots: [] });
  });

  it("ein Fehler des Servers kommt als FachlicherFehler mit seinem Schlüssel an (hier: keine PIN)", async () => {
    await dienste.bankzugangSpeichern(zugang);
    const { abruf } = await weiche();
    await expect(abruf(zugang, "", async () => undefined, "2026-12-06")).rejects.toMatchObject({ name: "FachlicherFehler", code: "server.abruf.pinFehlt" });
  });

  it("mit hinterlegter PIN genügt ein leeres Feld", async () => {
    await dienste.bankzugangSpeichern(zugang);
    await pinSetzen(laufend.db, "z1", "hinterlegt", jetzt);
    const { abruf } = await weiche();
    let pin = "";
    skript = async (k) => void (pin = k.pin);
    await abruf(zugang, "", async () => undefined, "2026-12-06");
    expect(pin).toBe("hinterlegt");
  });

  it("ein Fehler der Bank kommt nie als roher Text an", async () => {
    await dienste.bankzugangSpeichern(zugang);
    await pinSetzen(laufend.db, "z1", "1", jetzt);
    const { abruf } = await weiche();
    skript = async () => {
      throw new Error("9931 Kunde 4711 gesperrt");
    };
    const e = await abruf(zugang, "", async () => undefined, "2026-12-06").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(FachlicherFehler);
    expect((e as FachlicherFehler).code).toBe("server.abruf.fehlgeschlagen");
    expect((e as Error).message).not.toContain("4711");
  });
});

describe("bankzugangPruefen im Server-Betrieb", () => {
  it("legt einen unbekannten Zugang zuerst an, prüft und liefert Konten und Salden", async () => {
    const { pruefen } = await weiche();
    // Der Zugang gibt es auf dem Server noch nicht: die Weiche legt ihn an.
    expect((await dienste.bankzugaenge()).map((z) => z.id)).not.toContain("z1");
    const p = (await pruefen(zugang, "1111", async () => undefined)) as Awaited<ReturnType<typeof dienste.bankzugangPruefen>>;
    expect(p.konten.map((k) => k.schluessel)).toEqual(["1|"]);
    expect(p.salden).toEqual({ "1|": 99 });
    expect((await dienste.bankzugaenge()).find((z) => z.id === "z1")?.bankparameter).toBe("{}");
  });

  it("überschreibt einen bekannten Zugang nicht mit der älteren Kopie des Geräts", async () => {
    await dienste.bankzugangSpeichern({ ...zugang, bezeichnung: "So steht er auf dem Server" });
    const { pruefen } = await weiche();
    // Die Kopie des Geräts heisst anders (sie ist älter). Geprüft und gespeichert wird, was der
    // Server hält — nie, was das Gerät mitbringt.
    await pruefen(zugang, "1111", async () => undefined);
    expect((await dienste.bankzugaenge()).find((z) => z.id === "z1")?.bezeichnung).toBe("So steht er auf dem Server");
  });
});
