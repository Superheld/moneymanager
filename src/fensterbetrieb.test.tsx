/** @vitest-environment jsdom */
// Das Fenster im Browser: ohne Freigabe das Startbild „Dieses Gerät anmelden“ (Anmelden,
// Code, Prüfen), danach die normale App — und ohne alles, was nur die Desktop-App hat.
// Die Leitung ist die Attrappe aus `testwerkzeug/leitungsattrappe`; der echte Weg über HTTP
// samt Cookie steht in `server/fenster.test.ts`.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./adapters/persistence/db", () => ({ getDb: async () => halter.lesen() }));
const neuladen = vi.hoisted(() => ({ aufgerufen: vi.fn() }));
vi.mock("./adapters/ui/bausteine/neuladen", () => ({ oberflaecheNeuLaden: neuladen.aufgerufen }));

// Lokal fragt der Start das Tor der App; im Test gibt es kein Rust.
const zugang = vi.hoisted(() => ({ stand: null as null | { eingerichtet: boolean; offen: boolean; altbestand: boolean } }));
vi.mock("./adapters/dienste", async () => {
  const echt = await vi.importActual<typeof import("./adapters/dienste")>("./adapters/dienste");
  return { ...echt, zugangsstand: async () => zugang.stand ?? echt.zugangsstand(), zeitsperre: async () => 0, aktualisierungSuchen: async () => null };
});

import * as dienste from "./adapters/dienste";
import { betriebSetzen } from "./adapters/dienstzugang";
import { frischeDb, pluginApi, sqlLaden } from "./testwerkzeug/harness";
import { gehe } from "./adapters/ui/neu/bausteine/verlauf";
import { leitungsattrappe } from "./testwerkzeug/leitungsattrappe";
import { geraetenameVorschlag } from "./adapters/ui/zugang/FensterAnmeldung";
import App from "./App";
import i18n from "./i18n/i18n";

let db: Database;

beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  neuladen.aufgerufen.mockClear();
  zugang.stand = null;
  betriebSetzen({ art: "fenster", adresse: "http://localhost:3999" });
  // Der Ort lebt in der History und damit über die Tests hinweg.
  act(() => gehe({ bereich: "uebersicht" }));
});
afterEach(() => {
  betriebSetzen({ art: "lokal" });
  vi.restoreAllMocks();
});

const ECHT = dienste as unknown as Record<string, unknown>;
const aufrufNamen = (netz: ReturnType<typeof leitungsattrappe>) =>
  netz.mock.calls.map(([u]) => String(u)).filter((u) => u.includes("/api/aufruf/")).map((u) => u.split("/api/aufruf/")[1]);

/**
 * Ein Server, der dieses Gerät erst nach „Freigabe“ kennt: bis dahin 401 auf jeden Aufruf,
 * Anmelden liefert den Code (ohne Token), danach antwortet die Attrappe der Leitung.
 */
function serverMitFreigabe() {
  const netz = leitungsattrappe(ECHT);
  const echt = netz.getMockImplementation()!;
  const zustand = { freigegeben: false };
  netz.mockImplementation(async (eingabe, init) => {
    const pfad = new URL(String(eingabe)).pathname;
    if (pfad === "/api/anmelden") {
      return new Response(JSON.stringify({ freigabecode: "XYZ-234", wartezeitMinuten: 60 }), { status: 201 });
    }
    if (pfad === "/api/abmelden") return new Response("{}", { status: 200 });
    // Der Start fragt zuerst nach dem Zustand des Geräts (`/api/passkey/status`): erst die
    // Freigabe, dann (hier schon entsperrt) die App. Das Sperren selbst prüft `fensterSperre.test.tsx`.
    if (pfad === "/api/passkey/status") {
      return zustand.freigegeben
        ? new Response('{"zustand":"entsperrt"}', { status: 200 })
        : new Response('{"fehler":"nicht angemeldet"}', { status: 401 });
    }
    if (!zustand.freigegeben) return new Response('{"fehler":"nicht angemeldet"}', { status: 401 });
    return echt(eingabe, init);
  });
  return { netz, zustand };
}

describe("Startbild im Fenster", () => {
  it("ohne Freigabe: Anmelden, Code und Befehl, Prüfen — nichts von selbst, danach die App", async () => {
    const { netz, zustand } = serverMitFreigabe();
    const nutzer = userEvent.setup();
    render(<App />);

    // Das Startbild, nicht der Sperrbildschirm der Desktop-App.
    expect(await screen.findByText(i18n.t("fenster.titel"))).toBeInTheDocument();
    const feld = screen.getByLabelText(i18n.t("fenster.geraetename")) as HTMLInputElement;
    expect(feld.value).not.toBe("");
    await nutzer.clear(feld);
    await nutzer.type(feld, "Küchen-Handy");

    await nutzer.click(screen.getByRole("button", { name: i18n.t("server.anmelden") }));
    expect(await screen.findByTestId("freigabecode")).toHaveTextContent("XYZ-234");
    expect(screen.getByTestId("freigabebefehl")).toHaveTextContent("node server.mjs geraete freigeben XYZ-234");
    // Der Name ging mit, und das Cookie wurde verlangt.
    const anmeldung = netz.mock.calls.find(([u]) => String(u).endsWith("/api/anmelden"))!;
    expect(JSON.parse(String(anmeldung[1]?.body))).toEqual({ geraetename: "Küchen-Handy", cookie: true });

    // Kein automatisches Nachfragen: bis hierher gab es genau EINE Frage (die der Startprüfung).
    const vorPruefen = netz.mock.calls.map(([u]) => new URL(String(u)).pathname).filter((p) => p !== "/api/anmelden");
    expect(vorPruefen).toEqual(["/api/passkey/status"]);

    // „Freigabe prüfen“, noch nicht freigegeben.
    await nutzer.click(screen.getByRole("button", { name: i18n.t("server.pruefen") }));
    expect(await screen.findByText(i18n.t("server.nochNicht"))).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).toBeNull();

    // Der Betreiber gibt frei, „Freigabe prüfen“ führt in die App.
    zustand.freigegeben = true;
    await nutzer.click(screen.getByRole("button", { name: i18n.t("server.pruefen") }));
    await screen.findByRole("navigation", { name: i18n.t("neu.bereiche") });

    // Und nichts, was nur die Desktop-App hat, wurde je gerufen.
    const namen = aufrufNamen(netz);
    for (const verboten of ["zugangsstand", "zeitsperre", "aktualisierungSuchen", "bankzugaenge"]) {
      expect(namen, verboten).not.toContain(verboten);
    }
    expect(namen).toContain("appStarten");
  });

  it("ein freigegebenes Gerät sieht gleich die App, kein Startbild", async () => {
    const { zustand } = serverMitFreigabe();
    zustand.freigegeben = true;
    render(<App />);
    await screen.findByRole("navigation", { name: i18n.t("neu.bereiche") });
    expect(screen.queryByText(i18n.t("fenster.titel"))).toBeNull();
  });

  it("wird das Gerät widerrufen, steht wieder das Startbild da — nicht „Server nicht erreichbar“", async () => {
    const { zustand } = serverMitFreigabe();
    zustand.freigegeben = true;
    render(<App />);
    await screen.findByRole("navigation", { name: i18n.t("neu.bereiche") });
    zustand.freigegeben = false;
    // Ein Aufruf in der App scheitert mit 401 (hier: ein erneutes Laden über die Tür).
    const { experimente } = await import("./adapters/dienstzugang");
    await experimente().catch(() => {});
    expect(await screen.findByText(i18n.t("fenster.titel"))).toBeInTheDocument();
    expect(screen.queryByText(i18n.t("server.stoerung.titel"))).toBeNull();
  });

  it("der Server antwortet nicht: der Zustand dafür, ohne Weg auf einen lokalen Bestand", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("kein Netz"));
    render(<App />);
    const zustand = await screen.findByRole("alert");
    expect(zustand).toHaveTextContent(i18n.t("server.stoerung.titel"));
    expect(screen.queryByRole("button", { name: i18n.t("server.stoerung.lokal") })).toBeNull();
    expect(screen.getByRole("button", { name: i18n.t("server.stoerung.erneut") })).toBeInTheDocument();
  });

  it("der Gerätename wird grob aus dem User-Agent vorgeschlagen", () => {
    expect(geraetenameVorschlag("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", "Browser")).toBe("iPhone");
    expect(geraetenameVorschlag("Mozilla/5.0 (Linux; Android 15; Pixel)", "Browser")).toBe("Android");
    expect(geraetenameVorschlag("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "Browser")).toBe("Mac");
    expect(geraetenameVorschlag("etwas Unbekanntes", "Browser")).toBe("Browser");
  });
});

describe("Was es im Fenster nicht gibt", () => {
  // Je Betriebsart einzeln steht es in `ui/neu/einstellungen.test.tsx`; hier mit dem echten Betrieb.
  async function einstellungen() {
    const nutzer = userEvent.setup();
    render(<App />);
    await screen.findByRole("navigation");
    act(() => gehe({ bereich: "einstellungen" }));
    await screen.findByText(e("fassung"));
    return nutzer;
  }
  const e = (k: string) => String(i18n.t(`neu.einstellungen.${k}`));

  it("Einstellungen: weder Passphrase noch Zeitsperre noch Updater, dafür Abmelden", async () => {
    const { zustand } = serverMitFreigabe();
    zustand.freigegeben = true;
    const nutzer = await einstellungen();
    for (const k of ["passphrase", "sperrtNach", "beimStart", "suchen"]) expect(screen.queryByText(e(k)), k).toBeNull();

    await nutzer.click(screen.getByRole("button", { name: new RegExp(`^${e("abmelden")}`) }));
    await nutzer.click(await screen.findByRole("button", { name: e("abmeldenKnopf") }));
    await waitFor(() => expect(neuladen.aufgerufen).toHaveBeenCalledTimes(1));
  });

  it("lokal steht dagegen alles da (Gegenprobe)", async () => {
    betriebSetzen({ art: "lokal" });
    zugang.stand = { eingerichtet: true, offen: true, altbestand: false };
    await einstellungen();
    for (const k of ["passphrase", "sperrtNach", "beimStart", "suchen"]) expect(await screen.findByText(e(k)), k).toBeInTheDocument();
    expect(screen.queryByText(e("abmelden"))).toBeNull();
  });
});
