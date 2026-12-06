/** @vitest-environment jsdom */
// Die App-Sperre im Fenster, von der Oberfläche aus: Sperrbildschirm „Entsperren“, die
// Einrichtung des Passkeys, die Rückkehr aus dem Hintergrund und ein Aufruf, den der Server
// mit `appGesperrt` beantwortet.
//
// Es gibt hier weder einen Server noch ein Handy. `fetch` ist eine Attrappe des Servers (der
// echte Weg mit echten WebAuthn-Antworten steht in `server/passkey.test.ts`) und
// `navigator.credentials` ein Authenticator, der festhält, womit man ihn ruft und dem Server
// eine Antwort mit bekannten Bytes liefert.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./adapters/persistence/db", () => ({ getDb: async () => halter.lesen() }));

import * as dienste from "./adapters/dienste";
import { betriebSetzen, fensterSperren, letztesKonto as letztesKontoStatisch } from "./adapters/dienstzugang";
import { frischeDb, pluginApi, sqlLaden } from "./testwerkzeug/harness";
import { leitungsattrappe } from "./testwerkzeug/leitungsattrappe";
import App from "./App";
import i18n from "./i18n/i18n";

let db: Database;
beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  betriebSetzen({ art: "fenster", adresse: "http://localhost:3999" });
});
afterEach(() => {
  betriebSetzen({ art: "lokal" });
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "credentials");
});

const ECHT = dienste as unknown as Record<string, unknown>;
const bytes = (...b: number[]) => new Uint8Array(b).buffer;
/** base64url von 0x01 0x02 0x03 */
const DREI = "AQID";

type Stand = "nichtAngemeldet" | "einrichten" | "gesperrt" | "entsperrt" | "nichtKonfiguriert";

/** Der Server, soweit das Fenster ihn sieht: ein Zustand, die Passkey-Endpunkte und die Leitung dahinter. */
function server(anfang: Stand) {
  const netz = leitungsattrappe(ECHT);
  const leitung = netz.getMockImplementation()!;
  const s: {
    stand: Stand;
    gepostet: Record<string, unknown>;
    verweigern?: number;
    verweigernKoerper?: unknown;
    /** Wie der echte Server: „entsperrt“ gilt nur mit der Sitzung im Kopf, die er beim Entsperren herausgab. */
    sitzungPruefen: boolean;
    ausgegeben: string | null;
    /** Der Kopf `x-mm-sitzung` je Anfrage, nach Pfad. */
    koepfe: { pfad: string; sitzung: string | null }[];
  } = { stand: anfang, gepostet: {}, sitzungPruefen: false, ausgegeben: null, koepfe: [] };
  netz.mockImplementation(async (eingabe, init) => {
    const pfad = new URL(String(eingabe)).pathname;
    const antwort = (status: number, koerper: unknown) => new Response(JSON.stringify(koerper), { status });
    const kopf = new Headers(init?.headers).get("x-mm-sitzung");
    s.koepfe.push({ pfad, sitzung: kopf });
    const gueltig = !s.sitzungPruefen || (s.ausgegeben !== null && kopf === s.ausgegeben);
    if (pfad.startsWith("/api/passkey/")) {
      const aktion = pfad.slice("/api/passkey/".length);
      if (s.stand === "nichtAngemeldet") return antwort(401, { fehler: "nicht angemeldet" });
      s.gepostet[aktion] = JSON.parse(String(init?.body ?? "{}"));
      if (aktion === "status") return antwort(200, { zustand: s.stand === "entsperrt" && !gueltig ? "gesperrt" : s.stand });
      if (aktion === "einrichten-start") {
        return antwort(200, {
          challenge: DREI,
          rp: { name: "Moneymanager", id: "pi.beispiel.ts.net" },
          user: { id: DREI, name: "iPhone", displayName: "iPhone" },
          pubKeyCredParams: [{ type: "public-key", alg: -7 }],
          excludeCredentials: [{ id: DREI, type: "public-key" }],
          authenticatorSelection: { userVerification: "required" },
        });
      }
      if (aktion === "entsperren-start") {
        return antwort(200, { challenge: DREI, rpId: "pi.beispiel.ts.net", allowCredentials: [{ id: DREI, type: "public-key" }], userVerification: "required" });
      }
      if (aktion === "einrichten-ende" || aktion === "entsperren-ende") {
        if (s.verweigern) return antwort(s.verweigern, s.verweigernKoerper);
        s.stand = "entsperrt";
        s.ausgegeben = `sitzung-${"x".repeat(30)}`;
        return antwort(200, { zustand: "entsperrt", sitzung: s.ausgegeben });
      }
      if (aktion === "sperren") {
        s.stand = "gesperrt";
        return antwort(200, { zustand: "gesperrt" });
      }
    }
    if (pfad === "/api/abmelden") return antwort(200, {});
    if (s.stand === "nichtAngemeldet") return antwort(401, { fehler: "nicht angemeldet" });
    if (s.stand === "entsperrt" && !gueltig) return antwort(401, { fehler: "appGesperrt", passkey: "vorhanden" });
    if (s.stand !== "entsperrt") return antwort(401, { fehler: "appGesperrt", passkey: s.stand === "einrichten" ? "fehlt" : "vorhanden" });
    return leitung(eingabe, init);
  });
  return Object.assign(s, { netz });
}

const posts = (netz: ReturnType<typeof leitungsattrappe>) => netz.mock.calls.map(([u]) => new URL(String(u)).pathname.replace("/api/", ""));

function credentials(ersatz: Partial<{ create: unknown; get: unknown }> = {}) {
  const create = vi.fn(async (_o: unknown) => ({
    id: DREI,
    rawId: bytes(1, 2, 3),
    type: "public-key",
    authenticatorAttachment: "platform",
    getClientExtensionResults: () => ({}),
    response: { clientDataJSON: bytes(4, 5, 6), attestationObject: bytes(7, 8, 9), getTransports: () => ["internal"] },
  }));
  const get = vi.fn(async (_o: unknown) => ({
    id: DREI,
    rawId: bytes(1, 2, 3),
    type: "public-key",
    authenticatorAttachment: "platform",
    getClientExtensionResults: () => ({}),
    response: { clientDataJSON: bytes(4, 5, 6), authenticatorData: bytes(10, 11, 12), signature: bytes(13, 14, 15), userHandle: null },
  }));
  const c = { create, get, ...ersatz };
  Object.defineProperty(navigator, "credentials", { value: c, configurable: true });
  return c as { create: typeof create; get: typeof get };
}

const inDerApp = () => waitFor(() => expect(screen.getAllByText(i18n.t("shell.gruppeUeberblick")).length).toBeGreaterThan(0));

describe("Einrichten: „Face ID für dieses Gerät einrichten“", () => {
  it("zeigt die Einrichtung samt Erklärung, ruft den Browser mit Bytes und entsperrt danach", async () => {
    const s = server("einrichten");
    const c = credentials();
    const nutzer = userEvent.setup();
    render(<App />);

    expect(await screen.findByText(i18n.t("fenster.sperre.einrichtenTitel"))).toBeInTheDocument();
    // Was ein Passkey ist, steht einmal da, und es heisst allgemein „Face ID, Touch ID oder Gerätecode“.
    expect(screen.getByText(i18n.t("fenster.sperre.passkeyErklaerung"))).toBeInTheDocument();
    expect(i18n.t("fenster.sperre.einrichtenText")).toMatch(/Face ID, Touch ID oder Gerätecode/);
    // Nichts geschieht von selbst: ohne Druck gab es keine Abfrage.
    expect(c.create).not.toHaveBeenCalled();
    expect(screen.queryByText(i18n.t("shell.gruppeUeberblick"))).toBeNull();

    await nutzer.click(screen.getByRole("button", { name: i18n.t("fenster.sperre.einrichten") }));
    await inDerApp();

    // Der Browser bekam Puffer, keinen Text.
    const optionen = (c.create.mock.calls[0]![0] as { publicKey: { challenge: ArrayBuffer; user: { id: ArrayBuffer }; excludeCredentials: { id: ArrayBuffer }[] } }).publicKey;
    expect([...new Uint8Array(optionen.challenge)]).toEqual([1, 2, 3]);
    expect([...new Uint8Array(optionen.user.id)]).toEqual([1, 2, 3]);
    expect([...new Uint8Array(optionen.excludeCredentials[0]!.id)]).toEqual([1, 2, 3]);
    // Und der Server bekam Text zurück, wie ihn die Bibliothek erwartet.
    expect(s.gepostet["einrichten-ende"]).toEqual({
      antwort: {
        id: DREI,
        rawId: DREI,
        type: "public-key",
        authenticatorAttachment: "platform",
        clientExtensionResults: {},
        response: { clientDataJSON: "BAUG", attestationObject: "BwgJ", transports: ["internal"] },
      },
    });
  });

  it("ein Abbruch (Face ID nicht bestanden) ist eine Auskunft, kein Absturz: der Knopf bleibt", async () => {
    server("einrichten");
    credentials({ create: vi.fn(async () => Promise.reject(Object.assign(new Error("x"), { name: "NotAllowedError" }))) });
    const nutzer = userEvent.setup();
    render(<App />);
    await nutzer.click(await screen.findByRole("button", { name: i18n.t("fenster.sperre.einrichten") }));
    expect(await screen.findByRole("alert")).toHaveTextContent(i18n.t("fenster.sperre.fehler.abgebrochen"));
    expect(screen.queryByText(i18n.t("shell.gruppeUeberblick"))).toBeNull();
    expect(screen.getByRole("button", { name: i18n.t("fenster.sperre.einrichten") })).toBeEnabled();
  });

  it("ein Browser ohne Passkeys sagt es, statt still zu bleiben", async () => {
    server("einrichten");
    const nutzer = userEvent.setup();
    render(<App />);
    await nutzer.click(await screen.findByRole("button", { name: i18n.t("fenster.sperre.einrichten") }));
    expect(await screen.findByRole("alert")).toHaveTextContent(i18n.t("fenster.sperre.fehler.nichtUnterstuetzt"));
  });
});

describe("Entsperren", () => {
  it("zeigt „Entsperren“, fragt auf Druck mit der erlaubten Passkey-Liste und öffnet die App", async () => {
    const s = server("gesperrt");
    const c = credentials();
    const nutzer = userEvent.setup();
    render(<App />);

    expect(await screen.findByRole("button", { name: i18n.t("fenster.sperre.entsperren") })).toBeInTheDocument();
    // Die App selbst ist nicht gezeichnet, und der Server hat keine Daten geliefert.
    expect(screen.queryByText(i18n.t("shell.gruppeUeberblick"))).toBeNull();
    expect(c.get).not.toHaveBeenCalled();

    await nutzer.click(screen.getByRole("button", { name: i18n.t("fenster.sperre.entsperren") }));
    await inDerApp();
    const optionen = (c.get.mock.calls[0]![0] as { publicKey: { challenge: ArrayBuffer; allowCredentials: { id: ArrayBuffer }[] } }).publicKey;
    expect([...new Uint8Array(optionen.challenge)]).toEqual([1, 2, 3]);
    expect([...new Uint8Array(optionen.allowCredentials[0]!.id)]).toEqual([1, 2, 3]);
    expect(s.gepostet["entsperren-ende"]).toEqual({
      antwort: {
        id: DREI,
        rawId: DREI,
        type: "public-key",
        authenticatorAttachment: "platform",
        clientExtensionResults: {},
        response: { clientDataJSON: "BAUG", authenticatorData: "CgsM", signature: "DQ4P" },
      },
    });
  });

  it("der Server lehnt ab: die Meldung steht da, die App bleibt zu", async () => {
    const s = server("gesperrt");
    s.verweigern = 400;
    s.verweigernKoerper = { fehler: "abgelehnt" };
    credentials();
    const nutzer = userEvent.setup();
    render(<App />);
    await nutzer.click(await screen.findByRole("button", { name: i18n.t("fenster.sperre.entsperren") }));
    expect(await screen.findByRole("alert")).toHaveTextContent(i18n.t("fenster.sperre.fehler.abgelehnt"));
    expect(screen.queryByText(i18n.t("shell.gruppeUeberblick"))).toBeNull();
  });

  it("nach zu vielen Fehlversuchen sagt der Bildschirm, wie lange noch", async () => {
    const s = server("gesperrt");
    s.verweigern = 429;
    s.verweigernKoerper = { fehler: "zuVieleVersuche", wartenSekunden: 600 };
    credentials();
    const nutzer = userEvent.setup();
    render(<App />);
    await nutzer.click(await screen.findByRole("button", { name: i18n.t("fenster.sperre.entsperren") }));
    expect(await screen.findByRole("alert")).toHaveTextContent(i18n.t("fenster.sperre.fehler.zuVieleVersuche", { minuten: 10 }));
  });
});

describe("Ohne Namen am Server bleibt das Fenster zu", () => {
  it("zeigt, woran es liegt, und fragt auf Wunsch erneut", async () => {
    const s = server("nichtKonfiguriert");
    const nutzer = userEvent.setup();
    render(<App />);
    expect(await screen.findByText(i18n.t("fenster.sperre.nichtKonfiguriertTitel"))).toBeInTheDocument();
    s.stand = "gesperrt";
    await nutzer.click(screen.getByRole("button", { name: i18n.t("fenster.sperre.erneut") }));
    expect(await screen.findByRole("button", { name: i18n.t("fenster.sperre.entsperren") })).toBeInTheDocument();
  });
});

describe("Wieder gesperrt", () => {
  it("antwortet der Server mitten in der Arbeit `appGesperrt`, steht der Sperrbildschirm da und die Daten sind weg", async () => {
    const s = server("entsperrt");
    credentials();
    render(<App />);
    await inDerApp();

    s.stand = "gesperrt"; // die Sitzung ist abgelaufen
    const { letztesKonto } = await import("./adapters/dienstzugang");
    await letztesKonto().catch(() => {});
    expect(await screen.findByRole("button", { name: i18n.t("fenster.sperre.entsperren") })).toBeInTheDocument();
    expect(screen.queryByText(i18n.t("shell.gruppeUeberblick"))).toBeNull();
    // Kein „Server nicht erreichbar“: der Server ist da, er will nur die Bestätigung.
    expect(screen.queryByText(i18n.t("server.stoerung.titel"))).toBeNull();
  });

  it("nach einem Zurücksetzen der Passkeys heisst es wieder „einrichten“", async () => {
    const s = server("entsperrt");
    render(<App />);
    await inDerApp();
    s.stand = "einrichten";
    const { letztesKonto } = await import("./adapters/dienstzugang");
    await letztesKonto().catch(() => {});
    expect(await screen.findByText(i18n.t("fenster.sperre.einrichtenTitel"))).toBeInTheDocument();
  });

  function hintergrund(sichtbar: boolean) {
    Object.defineProperty(document, "visibilityState", { value: sichtbar ? "visible" : "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }
  afterEach(() => Reflect.deleteProperty(document, "visibilityState"));

  it("kehrt die App nach mehr als drei Minuten aus dem Hintergrund zurück, ist sie gesperrt — der Server erfährt es", async () => {
    const s = server("entsperrt");
    render(<App />);
    await inDerApp();

    const jetzt = Date.now();
    const uhr = vi.spyOn(Date, "now").mockReturnValue(jetzt);
    hintergrund(false);
    uhr.mockReturnValue(jetzt + 3 * 60 * 1000 + 1000);
    hintergrund(true);

    expect(await screen.findByRole("button", { name: i18n.t("fenster.sperre.entsperren") })).toBeInTheDocument();
    expect(screen.queryByText(i18n.t("shell.gruppeUeberblick"))).toBeNull();
    await waitFor(() => expect(posts(s.netz)).toContain("passkey/sperren"));
  });

  it("kurz weg (unter drei Minuten) sperrt nicht", async () => {
    const s = server("entsperrt");
    render(<App />);
    await inDerApp();
    const jetzt = Date.now();
    const uhr = vi.spyOn(Date, "now").mockReturnValue(jetzt);
    hintergrund(false);
    uhr.mockReturnValue(jetzt + 60 * 1000);
    hintergrund(true);
    expect(screen.queryByRole("button", { name: i18n.t("fenster.sperre.entsperren") })).toBeNull();
    expect(screen.getAllByText(i18n.t("shell.gruppeUeberblick")).length).toBeGreaterThan(0);
    expect(posts(s.netz)).not.toContain("passkey/sperren");
  });
});

describe("Der Server kennt das Gerät nicht", () => {
  it("ein nicht angemeldetes oder wartendes Gerät sieht das Startbild, nicht den Sperrbildschirm", async () => {
    server("nichtAngemeldet");
    render(<App />);
    expect(await screen.findByText(i18n.t("fenster.titel"))).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: i18n.t("fenster.sperre.entsperren") })).toBeNull();
  });
});

describe("Jeder Start fragt nach dem Passkey: die Sitzung lebt nur im Speicher", () => {
  const pruefend = (anfang: Stand) => Object.assign(server(anfang), { sitzungPruefen: true });

  it("nach dem Entsperren gehen die Aufrufe mit dem Kopf hinaus — der Passkey-Weg selbst noch ohne", async () => {
    const s = pruefend("gesperrt");
    credentials();
    const nutzer = userEvent.setup();
    render(<App />);
    await nutzer.click(await screen.findByRole("button", { name: i18n.t("fenster.sperre.entsperren") }));
    await inDerApp();

    const entsperrt = s.koepfe.findIndex((k) => k.pfad === "/api/passkey/entsperren-ende");
    expect(s.koepfe[entsperrt]!.sitzung).toBeNull();
    const danach = s.koepfe.slice(entsperrt + 1).filter((k) => k.pfad.startsWith("/api/aufruf/"));
    expect(danach.length).toBeGreaterThan(0);
    for (const k of danach) expect(k.sitzung, k.pfad).toBe(s.ausgegeben);
  });

  it("nichts landet in localStorage, sessionStorage oder einem Cookie", async () => {
    const s = pruefend("gesperrt");
    credentials();
    const nutzer = userEvent.setup();
    render(<App />);
    await nutzer.click(await screen.findByRole("button", { name: i18n.t("fenster.sperre.entsperren") }));
    await inDerApp();

    expect(s.ausgegeben).not.toBeNull();
    for (const speicher of [localStorage, sessionStorage]) {
      expect(speicher.length).toBe(0);
      expect(JSON.stringify({ ...speicher })).not.toContain(s.ausgegeben!);
    }
    expect(document.cookie).not.toContain(s.ausgegeben!);
    expect(document.cookie).toBe("");
  });

  it("ein Neustart (Modul neu, Komponente neu gemountet) zeigt den Sperrbildschirm, obwohl der Server entsperrt wäre", async () => {
    const s = pruefend("gesperrt");
    credentials();
    const nutzer = userEvent.setup();
    const erste = render(<App />);
    await nutzer.click(await screen.findByRole("button", { name: i18n.t("fenster.sperre.entsperren") }));
    await inDerApp();
    erste.unmount();

    // Die App wird beendet und neu geöffnet: die Seite lädt neu, ihre Module mit ihr.
    vi.resetModules();
    const neu = await import("./App");
    const { betriebSetzen: setzen } = await import("./adapters/dienstzugang");
    setzen({ art: "fenster", adresse: "http://localhost:3999" });
    const Neu = neu.default;
    render(<Neu />);

    // Der Server hält die Sitzung noch, aber diese Seite kennt ihr Token nicht mehr.
    expect(s.stand).toBe("entsperrt");
    expect(await screen.findByRole("button", { name: i18n.t("fenster.sperre.entsperren") })).toBeInTheDocument();
    expect(screen.queryByText(i18n.t("shell.gruppeUeberblick"))).toBeNull();
    setzen({ art: "lokal" });
  });

  it("Sperren verwirft das Token im Speicher: der nächste Aufruf geht ohne Kopf hinaus", async () => {
    const s = pruefend("gesperrt");
    credentials();
    const nutzer = userEvent.setup();
    render(<App />);
    await nutzer.click(await screen.findByRole("button", { name: i18n.t("fenster.sperre.entsperren") }));
    await inDerApp();

    await fensterSperren();
    s.koepfe.length = 0;
    await letztesKontoStatisch().catch(() => {});
    const aufrufe = s.koepfe.filter((k) => k.pfad.startsWith("/api/aufruf/"));
    expect(aufrufe.length).toBeGreaterThan(0);
    expect(aufrufe[aufrufe.length - 1]!.sitzung).toBeNull();
  });
});
