// Die Weiche gegen einen gefälschten `fetch`: lokal heisst lokal, Server heisst Server,
// und es gibt nie einen stillen Rückfall.

import { describe, expect, it, vi } from "vitest";
import { FachlicherFehler, KEINE_AENDERUNG, type Aenderungsmeldung } from "../../application";
import { aufrufen, LeitungFehler } from "./client";
import { dekodieren, fehlerKodieren, kodieren } from "./kodierung";
import { NichtImServerbetrieb } from "./serverbetrieb";
import { weicheBauen, type Betrieb } from "./weiche";
import { KOPF_LEITUNG, LEITUNG_VERSION } from "./version";

const TOKEN = "T".repeat(43);
const SERVER: Betrieb = { art: "server", adresse: "http://127.0.0.1:9", token: TOKEN };

function antwort(status: number, text: string): Response {
  return new Response(text, { status });
}

/** Die Antwort eines Aufrufs über die Leitung, im Umschlag (seit Leitung 11). */
function imUmschlag(ergebnis: unknown, aenderung: Aenderungsmeldung | null = null): Response {
  return antwort(200, kodieren({ ergebnis, aenderung }));
}

function bauen(betrieb: Betrieb, fetchen: typeof fetch, meldung?: (name: string, versprechen: unknown) => Promise<Aenderungsmeldung> | null) {
  const lokal = {
    budgetuebersicht: vi.fn(async (am: string) => `lokal:${am}`),
    zugangsstand: vi.fn(async () => "lokal-zugang"),
    bankzugaenge: vi.fn(async () => ["lokal-bank"]),
    bankAbrufen: vi.fn(async () => "lokal-abruf"),
    bankzugangPruefen: vi.fn(async () => "lokal-pruefung"),
    abrufAdapterFuer: vi.fn(() => "lokaler-adapter"),
  };
  const stoerungen: LeitungFehler[] = [];
  const gehoert: Aenderungsmeldung[] = [];
  const weiche = weicheBauen(() => lokal, {
    betrieb: () => betrieb,
    fetch: fetchen,
    beiStoerung: (f) => stoerungen.push(f),
    auftrag: { intervallMs: 1 },
    meldung,
    beiAenderung: (m) => gehoert.push(m),
  });
  return { lokal, weiche, stoerungen, gehoert };
}

describe("Weiche", () => {
  it("lokal: ruft die Funktion, berührt das Netz nicht", async () => {
    const netz = vi.fn();
    const { weiche, lokal } = bauen({ art: "lokal" }, netz as unknown as typeof fetch);
    expect(await weiche("budgetuebersicht")("2026-12")).toBe("lokal:2026-12");
    expect(await weiche("bankzugaenge")()).toEqual(["lokal-bank"]);
    expect(lokal.budgetuebersicht).toHaveBeenCalledWith("2026-12");
    expect(netz).not.toHaveBeenCalled();
  });

  it("Server: schickt Name, Token, Version und kodierte Argumente und gibt das dekodierte Ergebnis zurück", async () => {
    const fetchen = vi.fn(async () => imUmschlag({ summe: 5, monate: new Map([["2026-12", 1n]]) }));
    const { weiche, lokal } = bauen(SERVER, fetchen as unknown as typeof fetch);
    const ergebnis = await weiche("budgetuebersicht")("2026-12");
    expect(ergebnis).toEqual({ summe: 5, monate: new Map([["2026-12", 1n]]) });
    expect(lokal.budgetuebersicht).not.toHaveBeenCalled();
    const [url, init] = fetchen.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:9/api/aufruf/budgetuebersicht");
    const kopf = init.headers as Record<string, string>;
    expect(kopf.authorization).toBe(`Bearer ${TOKEN}`);
    expect(kopf[KOPF_LEITUNG]).toBe(String(LEITUNG_VERSION));
    expect(init.body).toBe(kodieren(["2026-12"]));
    expect(init.credentials).toBe("omit");
  });

  it("Server: was der App gehört (Passphrase) bleibt lokal", async () => {
    const netz = vi.fn();
    const { weiche } = bauen(SERVER, netz as unknown as typeof fetch);
    expect(await weiche("zugangsstand")()).toBe("lokal-zugang");
    expect(netz).not.toHaveBeenCalled();
  });

  it("Server: der Bankabruf läuft als Auftrag — kein lokaler Rückfall, und das örtliche frageTan stellt die Fragen", async () => {
    const zustaende = [
      { zustand: "laeuft" },
      { zustand: "tanNoetig", frage: { id: "f1", text: "TAN?", decoupled: false } },
      { zustand: "tanNoetig", frage: { id: "f1", text: "TAN?", decoupled: false } },
      { zustand: "fertig", ergebnis: { konten: [], depots: [] } },
    ];
    const aufrufe: string[] = [];
    const netz = vi.fn(async (u: string, init: RequestInit) => {
      const aktion = u.split("/api/abruf/")[1]!;
      aufrufe.push(aktion);
      if (aktion === "starten") return antwort(200, kodieren({ auftrag: "a1" }));
      if (aktion === "stand") return antwort(200, kodieren({ art: "abruf", zugangId: "z", gestartetVon: "x", ...zustaende.shift()! }));
      expect(aktion).toBe("tan");
      expect(dekodieren(init.body as string)).toEqual({ auftrag: "a1", frage: "f1", tan: "246810" });
      return antwort(200, kodieren({}));
    });
    const { weiche, lokal } = bauen(SERVER, netz as unknown as typeof fetch);
    const frageTan = vi.fn(async () => "246810");
    const zugang = { id: "z", bezeichnung: "B", art: "fints", url: "https://x.invalid", blz: "99999900", benutzer: "u" };
    const ergebnis = await (weiche("bankAbrufen") as unknown as (...a: unknown[]) => Promise<unknown>)(zugang, "1234", frageTan, "2026-12-06"); // privacy-ok
    expect(ergebnis).toEqual({ konten: [], depots: [] });
    expect(frageTan).toHaveBeenCalledTimes(1);
    expect(aufrufe).toContain("tan");
    expect(lokal.bankAbrufen).not.toHaveBeenCalled();
    // Der Start trägt die PIN dieses einen Auftrags und die Kennung des Zugangs, nicht den Zugang.
    const start = netz.mock.calls.find(([u]) => u.endsWith("/starten"))![1];
    expect(dekodieren(start.body as string)).toEqual({ art: "abruf", zugangId: "z", pin: "1234", heute: "2026-12-06" }); // privacy-ok
  });

  it("Server: ein Adapter als Argument ist nicht da; die Bankzugänge gehen zum Server", async () => {
    const netz = vi.fn(async () => imUmschlag(["fern-bank"]));
    const { weiche, lokal } = bauen(SERVER, netz as unknown as typeof fetch);
    await expect((weiche("abrufAdapterFuer") as unknown as (a: string) => unknown)("fints")).rejects.toBeInstanceOf(NichtImServerbetrieb);
    expect(lokal.abrufAdapterFuer).not.toHaveBeenCalled();
    expect(netz).not.toHaveBeenCalled();
    expect(await weiche("bankzugaenge")()).toEqual(["fern-bank"]);
    expect(lokal.bankzugaenge).not.toHaveBeenCalled();
    expect(netz).toHaveBeenCalledTimes(1);
  });

  it("422 kommt als FachlicherFehler mit Code und Werten an und löst keine Störung aus", async () => {
    const fehler = new FachlicherFehler("betrag.groesserNull", { max: 3 });
    const { weiche, stoerungen } = bauen(SERVER, (async () => antwort(422, `{"fehler":${fehlerKodieren(fehler)}}`)) as unknown as typeof fetch);
    const geworfen = await weiche("budgetuebersicht")("x").catch((e: unknown) => e);
    expect(geworfen).toBeInstanceOf(FachlicherFehler);
    expect(geworfen).toMatchObject({ code: "betrag.groesserNull", werte: { max: 3 } });
    expect(stoerungen).toEqual([]);
  });

  it("Netz weg: eigener Fehler, gemeldet, nie lokal", async () => {
    const { weiche, stoerungen, lokal } = bauen(SERVER, (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch);
    const geworfen = await weiche("budgetuebersicht")("x").catch((e: unknown) => e);
    expect(geworfen).toBeInstanceOf(LeitungFehler);
    expect(geworfen).toMatchObject({ art: "netz" });
    expect(stoerungen.map((s) => s.art)).toEqual(["netz"]);
    expect(lokal.budgetuebersicht).not.toHaveBeenCalled();
  });

  it("401 ist nichtAngemeldet; 426 sagt, wer zu alt ist", async () => {
    const mit = (status: number, text: string) => bauen(SERVER, (async () => antwort(status, text)) as unknown as typeof fetch).weiche;
    expect(await mit(401, '{"fehler":"nicht angemeldet"}')("budgetuebersicht")("x").catch((e: unknown) => e)).toMatchObject({
      art: "nichtAngemeldet",
    });
    const zuAlt = JSON.stringify({ leitung: LEITUNG_VERSION + 2, angenommen: [LEITUNG_VERSION + 2, LEITUNG_VERSION + 1], erhalten: LEITUNG_VERSION });
    expect(await mit(426, zuAlt)("budgetuebersicht")("x").catch((e: unknown) => e)).toMatchObject({ art: "appZuAlt" });
    const serverAlt = JSON.stringify({ leitung: LEITUNG_VERSION - 1, angenommen: [LEITUNG_VERSION - 1], erhalten: LEITUNG_VERSION });
    expect(await mit(426, serverAlt)("budgetuebersicht")("x").catch((e: unknown) => e)).toMatchObject({ art: "serverZuAlt" });
  });

  it("500 und unlesbare Antworten tragen nichts aus der Antwort in den Fehler", async () => {
    const geheim = "Zeile mit Wert 12345";
    const mit = (status: number) => bauen(SERVER, (async () => antwort(status, geheim)) as unknown as typeof fetch).weiche;
    const e500 = (await mit(500)("budgetuebersicht")("x").catch((e: unknown) => e)) as Error;
    expect(e500).toMatchObject({ art: "server" });
    expect(e500.message).not.toContain("12345");
    expect(await mit(200)("budgetuebersicht")("x").catch((e: unknown) => e)).toMatchObject({ art: "antwort" });
  });

  it("eine Antwort ohne Umschlag ist unlesbar — sie kommt nicht von dieser Leitung", async () => {
    const mit = (text: string) => bauen(SERVER, (async () => antwort(200, text)) as unknown as typeof fetch).weiche;
    expect(await mit(kodieren("nackt"))("budgetuebersicht")("x").catch((e: unknown) => e)).toMatchObject({ art: "antwort" });
    expect(await mit(kodieren({ ergebnis: 1 }))("budgetuebersicht")("x").catch((e: unknown) => e)).toMatchObject({ art: "antwort" });
    expect(await mit(kodieren({ ergebnis: 1, aenderung: "alles" }))("budgetuebersicht")("x").catch((e: unknown) => e)).toMatchObject({ art: "antwort" });
  });

  it("ein Zeitlimit zählt als Netz", async () => {
    const haengt = ((_u: string, init: RequestInit) =>
      new Promise((_ok, nein) => init.signal?.addEventListener("abort", () => nein(new Error("abgebrochen"))))) as unknown as typeof fetch;
    const e = await aufrufen({ adresse: "http://127.0.0.1:9", token: TOKEN, fetch: haengt, zeitlimitMs: 10 }, "x", []).catch((x: unknown) => x);
    expect(e).toMatchObject({ art: "netz" });
  });

  it("ohne Token wird nichts gesendet", async () => {
    const netz = vi.fn();
    const e = await aufrufen({ adresse: "http://127.0.0.1:9", fetch: netz as unknown as typeof fetch }, "x", []).catch((x: unknown) => x);
    expect(e).toMatchObject({ art: "nichtAngemeldet" });
    expect(netz).not.toHaveBeenCalled();
  });
});

describe("Weiche im Fenster", () => {
  const FENSTER: Betrieb = { art: "fenster", adresse: "http://127.0.0.1:9" };

  it("schickt das Cookie des eigenen Ursprungs und kein Token; nie lokal", async () => {
    const fetchen = vi.fn(async () => imUmschlag("vom-server"));
    const { weiche, lokal } = bauen(FENSTER, fetchen as unknown as typeof fetch);
    expect(await weiche("budgetuebersicht")("2026-12")).toBe("vom-server");
    expect(lokal.budgetuebersicht).not.toHaveBeenCalled();
    const [url, init] = fetchen.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:9/api/aufruf/budgetuebersicht");
    const kopf = init.headers as Record<string, string>;
    expect(kopf).not.toHaveProperty("authorization");
    expect(kopf[KOPF_LEITUNG]).toBe(String(LEITUNG_VERSION));
    expect(kopf["content-type"]).toBe("application/json");
    expect(init.credentials).toBe("same-origin");
  });

  it("was nur die Desktop-App hat, gibt es nicht — und das Netz wird nicht berührt", async () => {
    const netz = vi.fn();
    const { weiche, lokal } = bauen(FENSTER, netz as unknown as typeof fetch);
    await expect(weiche("zugangsstand")()).rejects.toBeInstanceOf(NichtImServerbetrieb);
    await expect((weiche("abrufAdapterFuer") as unknown as (a: string) => unknown)("fints")).rejects.toBeInstanceOf(NichtImServerbetrieb);
    expect(lokal.zugangsstand).not.toHaveBeenCalled();
    expect(netz).not.toHaveBeenCalled();
  });

  it("ein 401 wird gemeldet (der Anlass, sich neu anzumelden)", async () => {
    const { weiche, stoerungen } = bauen(FENSTER, (async () => antwort(401, "{}")) as unknown as typeof fetch);
    await expect(weiche("budgetuebersicht")("x")).rejects.toMatchObject({ art: "nichtAngemeldet" });
    expect(stoerungen.map((f) => f.art)).toEqual(["nichtAngemeldet"]);
  });
});

describe("Client: Anmelden und Abmelden mit Cookie", () => {
  it("bittet um das Cookie, nimmt nur den Code entgegen und übernimmt kein Token", async () => {
    const { anmelden } = await import("./client");
    const fetchen = vi.fn(async () => antwort(201, JSON.stringify({ freigabecode: "ABC-DEF", wartezeitMinuten: 60, token: "T".repeat(43) })));
    const a = await anmelden({ adresse: "http://127.0.0.1:9", cookie: true, fetch: fetchen as unknown as typeof fetch }, "Handy");
    expect(a).toEqual({ token: null, freigabecode: "ABC-DEF", wartezeitMinuten: 60 });
    const [, init] = fetchen.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ geraetename: "Handy", cookie: true });
    expect(init.credentials).toBe("same-origin");
  });

  it("die Desktop-App bittet nicht um das Cookie und verlangt das Token", async () => {
    const { anmelden } = await import("./client");
    const ohneToken = vi.fn(async () => antwort(201, JSON.stringify({ freigabecode: "ABC-DEF" })));
    await expect(anmelden({ adresse: "http://127.0.0.1:9", fetch: ohneToken as unknown as typeof fetch }, "Desktop")).rejects.toMatchObject({ art: "antwort" });
    const [, init] = ohneToken.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ geraetename: "Desktop" });
    expect(init.credentials).toBe("omit");
  });

  it("abmelden ruft den Weg und meldet Fehler", async () => {
    const { abmelden } = await import("./client");
    const gut = vi.fn(async () => antwort(200, "{}"));
    await abmelden({ adresse: "http://127.0.0.1:9", cookie: true, fetch: gut as unknown as typeof fetch });
    expect((gut.mock.calls[0] as unknown as [string])[0]).toBe("http://127.0.0.1:9/api/abmelden");
    await expect(abmelden({ adresse: "http://127.0.0.1:9", cookie: true, fetch: (async () => antwort(500, "{}")) as unknown as typeof fetch })).rejects.toMatchObject({ art: "server" });
  });
});

/**
 * Die Änderungsmeldung (seit Leitung 11): lokal hängt sie am Versprechen des Aufrufs
 * (`meldung`), über die Leitung kommt sie im Umschlag — beide Male verteilt die Weiche sie,
 * BEVOR der Aufrufer das Ergebnis bekommt, und das Ergebnis selbst bleibt, wie es war.
 */
describe("Weiche: die Änderungsmeldung", () => {
  const meldungFuer = (id: string): Aenderungsmeldung => ({ buchungen: [id], konten: ["k"], reichweite: "zeile", bereiche: [] });

  it("Server: verteilt die Meldung aus dem Umschlag vor dem Ergebnis; ein Lesen bringt keine", async () => {
    const m = meldungFuer("b1");
    const antworten = [imUmschlag("geschrieben", m), imUmschlag("gelesen", null)];
    const { weiche, gehoert } = bauen(SERVER, (async () => antworten.shift()!) as unknown as typeof fetch);
    const ergebnis = await weiche("budgetuebersicht")("x");
    expect(ergebnis).toBe("geschrieben");
    expect(gehoert).toEqual([m]);
    expect(await weiche("budgetuebersicht")("y")).toBe("gelesen");
    expect(gehoert).toEqual([m]);
  });

  it("lokal: zwei Aufrufe zugleich, jeder bekommt seine eigene Meldung — auch wenn der spätere zuerst fertig ist", async () => {
    const vermerkt = new WeakMap<object, Promise<Aenderungsmeldung>>();
    const { weiche, lokal, gehoert } = bauen({ art: "lokal" }, vi.fn() as unknown as typeof fetch, (_name, p) => (p && typeof p === "object" ? vermerkt.get(p) ?? null : null));
    let fertigA!: () => void;
    lokal.budgetuebersicht.mockImplementationOnce((am: string) => {
      const p = new Promise<string>((r) => (fertigA = () => r(`lokal:${am}`)));
      vermerkt.set(p, Promise.resolve(meldungFuer(am)));
      return p;
    });
    lokal.budgetuebersicht.mockImplementationOnce((am: string) => {
      const p = Promise.resolve(`lokal:${am}`);
      vermerkt.set(p, Promise.resolve(meldungFuer(am)));
      return p;
    });
    const a = weiche("budgetuebersicht")("a");
    const b = weiche("budgetuebersicht")("b");
    expect(await b).toBe("lokal:b");
    expect(gehoert).toEqual([meldungFuer("b")]);
    fertigA();
    expect(await a).toBe("lokal:a");
    expect(gehoert).toEqual([meldungFuer("b"), meldungFuer("a")]);
  });

  it("lokal: ein gescheiterter Aufruf meldet nichts; ein Hörer, der wirft, nimmt das Ergebnis nicht weg", async () => {
    const vermerkt = new WeakMap<object, Promise<Aenderungsmeldung>>();
    const gehoert: Aenderungsmeldung[] = [];
    const lokal = {
      schreiben: vi.fn((gelingt: boolean) => {
        const p = gelingt ? Promise.resolve("ok") : Promise.reject(new Error("nein"));
        vermerkt.set(p, Promise.resolve(meldungFuer("x")));
        return p;
      }),
    };
    const weiche = weicheBauen(() => lokal, {
      betrieb: () => ({ art: "lokal" }),
      meldung: (_n, p) => (p && typeof p === "object" ? vermerkt.get(p) ?? null : null),
      beiAenderung: (m) => {
        gehoert.push(m);
        throw new Error("Hörer kaputt");
      },
    });
    await expect(weiche("schreiben")(false)).rejects.toThrow("nein");
    expect(gehoert).toEqual([]);
    expect(await weiche("schreiben")(true)).toBe("ok");
    expect(gehoert).toEqual([meldungFuer("x")]);
  });

  it("Server: ein Abrufauftrag bringt keinen Umschlag — es gilt, was der Weg je Name meldet", async () => {
    const netz = vi.fn(async (u: string) => {
      const aktion = u.split("/api/abruf/")[1]!;
      if (aktion === "starten") return antwort(200, kodieren({ auftrag: "a1" }));
      return antwort(200, kodieren({ art: "abruf", zugangId: "z", gestartetVon: "x", zustand: "fertig", ergebnis: { konten: [], depots: [] } }));
    });
    const gefragt: unknown[][] = [];
    const { weiche, gehoert } = bauen(SERVER, netz as unknown as typeof fetch, (name, p) => {
      gefragt.push([name, p]);
      return Promise.resolve(KEINE_AENDERUNG);
    });
    const zugang = { id: "z", bezeichnung: "B", art: "fints", url: "https://x.invalid", blz: "99999900", benutzer: "u" };
    await (weiche("bankAbrufen") as unknown as (...a: unknown[]) => Promise<unknown>)(zugang, "", vi.fn(), "2026-12-06");
    expect(gefragt).toEqual([["bankAbrufen", undefined]]);
    expect(gehoert).toEqual([KEINE_AENDERUNG]);
  });
});
