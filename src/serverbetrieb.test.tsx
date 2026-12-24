/** @vitest-environment jsdom */
// Die App im Server-Betrieb: sie liest den Schalter aus dem lokalen Bestand, ruft über die
// Leitung — und zeigt bei einem Server, der nicht antwortet, einen klaren Zustand statt leerer
// Seiten.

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
// Das Tor vor der App redet mit Rust; im Test steht es auf „eingerichtet und offen“.
vi.mock("./adapters/dienste", async () => {
  const echt = await vi.importActual<typeof import("./adapters/dienste")>("./adapters/dienste");
  return {
    ...echt,
    zugangsstand: async () => ({ eingerichtet: true, offen: true, altbestand: false }),
    zeitsperre: async () => 0,
    zugangSperren: async () => {},
  };
});

import * as dienste from "./adapters/dienste";
import { betriebSetzen } from "./adapters/dienstzugang";
import { serveranschlussSpeichern, serverFreigabeVermerken, serverBetriebSchalten } from "./application/serveranschluss";
import { sqliteEinstellungenRepository } from "./adapters/persistence/sqliteEinstellungenRepository";
import { frischeDb, pluginApi, sqlLaden } from "./testwerkzeug/harness";
import { gehe } from "./adapters/ui/neu/bausteine/verlauf";
import { leitungsattrappe } from "./testwerkzeug/leitungsattrappe";
import App from "./App";
import i18n from "./i18n/i18n";

let db: Database;

beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  neuladen.aufgerufen.mockClear();
  act(() => gehe({ bereich: "uebersicht" }));
});
afterEach(() => {
  betriebSetzen({ art: "lokal" });
  vi.restoreAllMocks();
});

const ADRESSE = "http://127.0.0.1:3999";

/** Der lokale Bestand sagt: angemeldet, freigegeben, eingeschaltet. */
async function serverEingeschaltet() {
  await serveranschlussSpeichern(sqliteEinstellungenRepository, {
    adresse: ADRESSE,
    geraetename: "Testgerät",
    token: "S".repeat(43),
    freigabecode: "ABC-DEF",
  });
  await serverFreigabeVermerken(sqliteEinstellungenRepository);
  await serverBetriebSchalten(sqliteEinstellungenRepository, true);
}

describe("App im Server-Betrieb", () => {
  it("liest den Schalter beim Start und ruft über die Leitung, nicht lokal", async () => {
    await serverEingeschaltet();
    const netz = leitungsattrappe(dienste as unknown as Record<string, unknown>);
    render(<App />);
    await screen.findByRole("navigation", { name: i18n.t("neu.bereiche") });
    // Etwas über die Leitung wurde gerufen, und zwar nicht der lokale Teil (Tor, Sperre).
    const namen = netz.mock.calls.map(([u]) => String(u).split("/api/aufruf/")[1]);
    expect(namen).toContain("appStarten");
    expect(namen).not.toContain("zugangsstand");
    expect(namen).not.toContain("zeitsperre");
    for (const [u, init] of netz.mock.calls) {
      expect(String(u).startsWith(`${ADRESSE}/api/aufruf/`)).toBe(true);
      expect((init?.headers as Record<string, string>).authorization).toBe(`Bearer ${"S".repeat(43)}`);
    }
  });

  it("ohne den Schalter bleibt alles lokal: kein einziger Netzaufruf", async () => {
    const netz = leitungsattrappe(dienste as unknown as Record<string, unknown>);
    render(<App />);
    await screen.findByRole("navigation", { name: i18n.t("neu.bereiche") });
    expect(netz).not.toHaveBeenCalled();
  });

  it("Server nicht erreichbar: der Zustand statt leerer Screens, und er hält, bis der Nutzer entscheidet", async () => {
    await serverEingeschaltet();
    const netz = vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("kein Netz"));
    render(<App />);
    const zustand = await screen.findByRole("alert");
    expect(zustand).toHaveTextContent(i18n.t("server.stoerung.titel"));
    expect(zustand).toHaveTextContent(i18n.t("server.fehler.netz"));
    expect(zustand).toHaveTextContent(ADRESSE);
    // Kein Screen dahinter, und nichts vom lokalen Bestand an seiner Stelle.
    expect(screen.queryByRole("navigation")).toBeNull();
    const aufrufeVorher = netz.mock.calls.length;

    // „Erneut versuchen“ mit erholtem Server: die Screens kommen.
    netz.mockRestore();
    leitungsattrappe(dienste as unknown as Record<string, unknown>);
    const nutzer = userEvent.setup();
    await nutzer.click(screen.getByRole("button", { name: i18n.t("server.stoerung.erneut") }));
    await screen.findByRole("navigation", { name: i18n.t("neu.bereiche") });
    expect(screen.queryByText(i18n.t("server.stoerung.titel"))).toBeNull();
    expect(aufrufeVorher).toBeGreaterThan(0);
  });

  it("„Mit dem Bestand auf diesem Rechner arbeiten“ schaltet den Server aus und lädt neu", async () => {
    await serverEingeschaltet();
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("kein Netz"));
    render(<App />);
    await screen.findByRole("alert");
    const nutzer = userEvent.setup();
    await nutzer.click(screen.getByRole("button", { name: i18n.t("server.stoerung.lokal") }));
    await waitFor(() => expect(neuladen.aufgerufen).toHaveBeenCalledTimes(1));
    expect((await sqliteEinstellungenRepository.lesen())["server.betrieb"]).toBe("");
    // Die Anmeldung bleibt: ein Wiedereinschalten braucht keine neue Freigabe.
    expect((await sqliteEinstellungenRepository.lesen())["server.token"]).toBe("S".repeat(43));
  });
});

describe("Was auf dem Server liegt, kommt vom Server", () => {
  it("die Bankzugänge in den Einstellungen: gelesen über die Leitung, nie lokal, und ohne einen Abruf", async () => {
    await serverEingeschaltet();
    const netz = leitungsattrappe(dienste as unknown as Record<string, unknown>);
    const nutzer = userEvent.setup();
    render(<App />);
    await screen.findByRole("navigation", { name: i18n.t("neu.bereiche") });
    act(() => gehe({ bereich: "einstellungen" }));
    await nutzer.click(await screen.findByRole("tab", { name: i18n.t("neu.seite.daten") }));
    await waitFor(() => expect(netz.mock.calls.some(([u]) => String(u).endsWith("/api/aufruf/bankzugangsseite"))).toBe(true));
    // Und es steht da, dass hier mit dem Server gearbeitet wird.
    expect(await screen.findByText(i18n.t("neu.einstellungen.serverText"))).toBeInTheDocument();
    const namen = netz.mock.calls.map(([u]) => String(u).split("/api/aufruf/")[1]);
    expect(namen).not.toContain("bankAbrufen");
  });
});
