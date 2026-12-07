// Der Client der App gegen den echten Server: echtes SQLCipher, der erfundene Spielstand,
// ein `node:http`-Server auf Port 0, echtes `fetch`. Die Weiche ist dieselbe wie in der
// Tür der App (`adapters/dienstzugang.ts`), nur mit den Aufrufen dieses Prozesses als
// „lokal" — der Beweis ist, dass ein Aufruf über die Weiche im Server-Betrieb dasselbe
// liefert wie derselbe Aufruf direkt, und dass jeder Fehlerweg seinen eigenen Fehler hat.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as dienste from "../src/adapters/dienste";
import { FachlicherFehler } from "../src/application/index";
import { anmelden, aufrufen, LeitungFehler } from "../src/adapters/leitung/client";
import { NichtImServerbetrieb } from "../src/adapters/leitung/serverbetrieb";
import { weicheBauen, type Betrieb } from "../src/adapters/leitung/weiche";
import { KOPF_LEITUNG } from "../src/adapters/leitung/version";
import { auflisten, freigeben, widerrufen } from "./geraete";
import { codeAusSchluessel } from "./schluessel";
import { starten, type LaufenderServer } from "./start";

const ordner = mkdtempSync(join(tmpdir(), "mm-client-"));
afterAll(() => rmSync(ordner, { recursive: true, force: true }));

let zaehler = 0;
const jetzt = new Date("2026-12-06T12:00:00.000Z");
let laufend: LaufenderServer;

beforeEach(async () => {
  for (const art of ["log", "error", "warn"] as const) vi.spyOn(console, art).mockImplementation(() => {});
  const nr = zaehler++;
  const schluesselDatei = join(ordner, `code${nr}`);
  writeFileSync(schluesselDatei, `${codeAusSchluessel(new Uint8Array(32).fill(0x5a))}\n`);
  laufend = await starten({
    datei: join(ordner, `db${nr}.db`),
    schluesselDatei,
    spielstand: true,
    port: 0,
    host: "127.0.0.1",
    leitung: { jetzt: () => jetzt },
  });
});
afterEach(async () => {
  await laufend.herunterfahren().catch(() => {});
  vi.restoreAllMocks();
});

const adresse = () => `http://127.0.0.1:${laufend.port}`;

/** Meldet ein Gerät über den Client an und gibt es am Server frei. */
async function freigegebenesGeraet(): Promise<string> {
  const a = await anmelden({ adresse: adresse() }, "Schreibtisch");
  await freigeben(laufend.db, a.freigabecode, jetzt);
  return a.token!;
}

function serverWeiche(betrieb: Betrieb, fetchen?: typeof fetch) {
  const stoerungen: LeitungFehler[] = [];
  const weiche = weicheBauen(() => dienste, { betrieb: () => betrieb, fetch: fetchen, beiStoerung: (f) => stoerungen.push(f) });
  return { weiche, stoerungen };
}

describe("Anmelden und Freigeben", () => {
  it("ein wartendes Gerät ist nichtAngemeldet, ein freigegebenes kommt durch, ein widerrufenes nicht mehr", async () => {
    const a = await anmelden({ adresse: adresse() }, "Schreibtisch");
    expect(a.token).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(a.freigabecode).toMatch(/^[A-Z2-9]{3}-[A-Z2-9]{3}$/);

    const verbindung = { adresse: adresse(), token: a.token! };
    // Wartend: dieselbe 401 wie bei einem falschen Token.
    await expect(aufrufen(verbindung, "letztesKonto", [])).rejects.toMatchObject({ art: "nichtAngemeldet", status: 401 });

    await freigeben(laufend.db, a.freigabecode, jetzt);
    await expect(aufrufen(verbindung, "letztesKonto", [])).resolves.toBeDefined();

    const [zeile] = await auflisten(laufend.db, jetzt);
    await widerrufen(laufend.db, zeile!.id, jetzt);
    await expect(aufrufen(verbindung, "letztesKonto", [])).rejects.toMatchObject({ art: "nichtAngemeldet" });
  });

  it("ein leerer Name wird abgelehnt", async () => {
    await expect(anmelden({ adresse: adresse() }, "   ")).rejects.toMatchObject({ art: "abgelehnt", status: 400 });
  });
});

describe("Aufrufe über die Weiche im Server-Betrieb", () => {
  const heute = "2026-12-06";

  it.each([
    ["uebersicht", [heute]],
    ["budgetbereich", [heute]],
    ["konten", []],
    ["stammdaten", []],
    ["einstellungen", []],
    ["inbox", [{ kontoId: "alle", status: "alle", suche: "" }, { ab: 0, anzahl: 100 }]],
  ] as [string, unknown[]][])("%s liefert dasselbe wie direkt", async (name, argumente) => {
    const token = await freigegebenesGeraet();
    const { weiche } = serverWeiche({ art: "server", adresse: adresse(), token });
    const ueberLeitung = await Reflect.apply(weiche(name as keyof typeof dienste) as never, undefined, argumente);
    const direkt = await Reflect.apply(Reflect.get(dienste, name), undefined, argumente);
    expect(ueberLeitung).toEqual(direkt);
    // Der Vergleich zweier leerer Ergebnisse bewiese nichts.
    expect(JSON.stringify(direkt, (_k, w) => (w instanceof Map ? [...w] : typeof w === "bigint" ? String(w) : w)).length).toBeGreaterThan(50);
  });

  it("ein Schreibaufruf wirkt im Bestand des Servers", async () => {
    const token = await freigegebenesGeraet();
    const { weiche } = serverWeiche({ art: "server", adresse: adresse(), token });
    await weiche("personAnlegen")({ name: "Ohlertine Brandt" }, "person-ueber-client");
    expect((await dienste.stammdaten()).personen.map((p) => p.id)).toContain("person-ueber-client");
  });

  it("ein FachlicherFehler kommt als FachlicherFehler an, mit Code, und ohne Störung", async () => {
    const token = await freigegebenesGeraet();
    const { weiche, stoerungen } = serverWeiche({ art: "server", adresse: adresse(), token });
    const fern = await weiche("personAnlegen")({ name: "   " }).catch((e: unknown) => e);
    const direkt = await dienste.personAnlegen({ name: "   " }).catch((e: unknown) => e);
    expect(fern).toBeInstanceOf(FachlicherFehler);
    expect((fern as FachlicherFehler).code).toBe((direkt as FachlicherFehler).code);
    expect((fern as FachlicherFehler).werte).toEqual((direkt as FachlicherFehler).werte);
    expect(stoerungen).toEqual([]);
  });

  it("was nicht auf den Server darf, geht auch nicht lokal: ein Adapter als Argument ist nicht da (der Abruf selbst läuft seit 3c als Auftrag, `abrufclient.test.ts`)", async () => {
    const token = await freigegebenesGeraet();
    const { weiche } = serverWeiche({ art: "server", adresse: adresse(), token });
    await expect(weiche("abrufAdapterFuer")("fints")).rejects.toBeInstanceOf(NichtImServerbetrieb);
    await expect((weiche("bankAbrufenMit") as unknown as () => Promise<unknown>)()).rejects.toBeInstanceOf(NichtImServerbetrieb);
    await expect((weiche("bankzugangPruefenMit") as unknown as () => Promise<unknown>)()).rejects.toBeInstanceOf(NichtImServerbetrieb);
    // Die Bankzugänge gehen zum Server, ohne Ausweis.
    expect(await weiche("bankzugaenge")()).toEqual(expect.any(Array));
  });

  it("falsches Token: nichtAngemeldet, gemeldet", async () => {
    await freigegebenesGeraet();
    const { weiche, stoerungen } = serverWeiche({ art: "server", adresse: adresse(), token: "x".repeat(43) });
    await expect(weiche("konten")()).rejects.toMatchObject({ art: "nichtAngemeldet" });
    expect(stoerungen.map((s) => s.art)).toEqual(["nichtAngemeldet"]);
  });

  it("Version, die der Server nicht versteht: 426, und der Client sagt, dass der Server zu alt ist", async () => {
    const token = await freigegebenesGeraet();
    // Eine App, die einer neueren Leitung angehört, als der Server kennt.
    const neuere: typeof fetch = (u, init) =>
      fetch(u, { ...init, headers: { ...(init?.headers as Record<string, string>), [KOPF_LEITUNG]: "99" } });
    const { weiche } = serverWeiche({ art: "server", adresse: adresse(), token }, neuere);
    await expect(weiche("konten")()).rejects.toMatchObject({ art: "serverZuAlt", status: 426 });
  });

  it("Server nicht erreichbar: netz, gemeldet, kein Rückfall auf den Bestand dieses Prozesses", async () => {
    const token = await freigegebenesGeraet();
    const verbindung: Betrieb = { art: "server", adresse: adresse(), token };
    const { weiche, stoerungen } = serverWeiche(verbindung);
    await laufend.herunterfahren();
    const e = await weiche("konten")().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(LeitungFehler);
    expect(e).toMatchObject({ art: "netz" });
    expect(stoerungen.map((s) => s.art)).toEqual(["netz"]);
  });

  it("der Token steht in keiner Fehlermeldung", async () => {
    const token = await freigegebenesGeraet();
    const { weiche } = serverWeiche({ art: "server", adresse: "http://127.0.0.1:1", token });
    const e = (await weiche("konten")().catch((x: unknown) => x)) as Error;
    expect(`${e.message} ${e.stack ?? ""}`).not.toContain(token);
  });
});
