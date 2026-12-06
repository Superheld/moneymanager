/** @vitest-environment jsdom */
// Die App im Server-Betrieb: sie liest den Schalter aus dem lokalen Bestand, ruft über die
// Leitung, blendet aus, was es mit dem Server nicht gibt, zeigt, womit sie arbeitet — und
// bei einem Server, der nicht antwortet, einen klaren Zustand statt leerer Screens.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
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
import { frischeDb, pluginApi, registerWaehlen, rendere, sqlLaden } from "./testwerkzeug/harness";
import { EinstellungenScreen } from "./adapters/ui/einstellungen/EinstellungenScreen";
import { KontenVerwaltungScreen } from "./adapters/ui/kontenverwaltung/KontenVerwaltungScreen";
import { leitungsattrappe } from "./testwerkzeug/leitungsattrappe";
import App from "./App";
import { AppShell } from "./adapters/ui/bausteine/AppShell";
import i18n from "./i18n/i18n";

let db: Database;

beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  neuladen.aufgerufen.mockClear();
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

describe("Seitenleiste", () => {
  it("lokal steht dort „Lokal · keine Cloud“, mit dem Server „Server“ mit der Adresse als title", () => {
    const { unmount } = render(
      <AppShell current="uebersicht" onNavigate={() => {}}>
        <div />
      </AppShell>,
    );
    expect(screen.getAllByText(i18n.t("shell.footLokal")).length).toBeGreaterThan(0);
    expect(screen.queryByText(i18n.t("server.seitenleiste"))).toBeNull();
    unmount();

    betriebSetzen({ art: "server", adresse: ADRESSE, token: "S".repeat(43) });
    render(
      <AppShell current="uebersicht" onNavigate={() => {}}>
        <div />
      </AppShell>,
    );
    const hinweis = screen.getByText(i18n.t("server.seitenleiste")).closest(".serverhinweis")!;
    expect(hinweis).toHaveAttribute("title", i18n.t("server.seitenleisteTitel", { adresse: ADRESSE }));
    expect(screen.queryByText(i18n.t("shell.footLokal"))).toBeNull();
  });
});

describe("App im Server-Betrieb", () => {
  it("liest den Schalter beim Start und ruft über die Leitung, nicht lokal", async () => {
    await serverEingeschaltet();
    const netz = leitungsattrappe(dienste as unknown as Record<string, unknown>);
    render(<App />);
    await waitFor(() => expect(screen.getByText(i18n.t("server.seitenleiste"))).toBeInTheDocument());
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
    await waitFor(() => expect(screen.getByText(i18n.t("shell.footLokal"))).toBeInTheDocument());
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
    expect(screen.queryByText(i18n.t("shell.footLokal"))).toBeNull();
    const aufrufeVorher = netz.mock.calls.length;

    // „Erneut versuchen“ mit erholtem Server: die Screens kommen.
    netz.mockRestore();
    leitungsattrappe(dienste as unknown as Record<string, unknown>);
    const nutzer = userEvent.setup();
    await nutzer.click(screen.getByRole("button", { name: i18n.t("server.stoerung.erneut") }));
    await waitFor(() => expect(screen.getByText(i18n.t("server.seitenleiste"))).toBeInTheDocument());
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

describe("Was es mit dem Server nicht gibt, ist ausgeblendet", () => {
  async function imServerbetrieb() {
    await serverEingeschaltet();
    await sqliteEinstellungenRepository.schreiben("experiment.export", "an");
    betriebSetzen({ art: "server", adresse: ADRESSE, token: "S".repeat(43) });
    return leitungsattrappe(dienste as unknown as Record<string, unknown>);
  }

  it("der Export zeigt die Karten weiter: der Inhalt kommt dann vom Server (Verwaltung), nicht vom lokalen Bestand", async () => {
    await sqliteEinstellungenRepository.schreiben("experiment.export", "an");
    // Lokal steht der Export da (Gegenprobe) …
    const lokal = rendere(<EinstellungenScreen />);
    const nutzer = userEvent.setup();
    await registerWaehlen(nutzer, i18n.t("einstellungen.export.titel"));
    expect(await screen.findByText(i18n.t("einstellungen.export.konfiguration.titel"))).toBeInTheDocument();
    expect(screen.queryByText(i18n.t("server.nichtVerfuegbar"))).toBeNull();
    lokal.unmount();

    // … und mit dem Server auch; der lokale Aufruf wird dort nie gerufen (Weiche: „nicht da“),
    // der Weg geht über die Verwaltung (`serverExport.test.tsx`).
    await imServerbetrieb();
    rendere(<EinstellungenScreen />);
    await registerWaehlen(nutzer, i18n.t("einstellungen.export.titel"));
    expect(await screen.findByText(i18n.t("einstellungen.export.konfiguration.titel"))).toBeInTheDocument();
    expect(screen.queryByText(i18n.t("server.nichtVerfuegbar"))).toBeNull();
  });

  it("die Bankzugänge der Kontenverwaltung kommen vom Server, und es steht kein Hinweis mehr da, dass der Abruf dort noch kommt", async () => {
    const netz = await imServerbetrieb();
    const nutzer = userEvent.setup();
    rendere(<KontenVerwaltungScreen />);
    await registerWaehlen(nutzer, i18n.t("konten.registerZugaenge"));
    await waitFor(() => expect(netz.mock.calls.some(([u]) => String(u).includes("/api/aufruf/kontozuordnungen"))).toBe(true));
    const namen = netz.mock.calls.map(([u]) => String(u).split("/api/aufruf/")[1]);
    expect(namen).toContain("stammdaten");
    // Gelesen wird beim Server, nie lokal; die Leitung kennt sie seit 3b.
    expect(namen).toContain("bankzugaenge");
    expect(namen).toContain("kontozuordnungen");
    expect(namen).not.toContain("bankAbrufen");
  });
});
