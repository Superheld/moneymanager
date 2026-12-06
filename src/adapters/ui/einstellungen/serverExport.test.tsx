/** @vitest-environment jsdom */
// Die beiden Export-Karten im Server-Betrieb: der Inhalt kommt vom Server (Recht `verwalten`,
// Server-Passwort), geschrieben wird auf diesem Gerät — in der Desktop-App über dasselbe
// Tauri-Kommando wie lokal, im Fenster als Download.
//
// `fetch` ist gefälscht (der echte Weg gegen einen echten Server steht in `server/export.test.ts`);
// hier zählt, was die Oberfläche schickt, fragt und zeigt. Texte über i18n-Schlüssel.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));
vi.mock("../bausteine/neuladen", () => ({ oberflaecheNeuLaden: vi.fn() }));

// Das Tauri-Kommando, das die Datei schreibt.
const geschrieben = vi.hoisted(() => ({ liste: [] as { name: string; inhalt: string }[] }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (_k: string, args: { name: string; inhalt: string }) => {
    geschrieben.liste.push({ name: args.name, inhalt: args.inhalt });
    return `/irgendwo/${args.name}`;
  },
}));

import { frischeDb, pluginApi, registerWaehlen, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { STANDARD_EINSTELLUNGEN } from "../../../application";
import { betriebSetzen } from "../../dienstzugang";
import { kodieren } from "../../leitung/kodierung";
import { sqliteEinstellungenRepository } from "../../persistence/sqliteEinstellungenRepository";
import i18n from "../../../i18n/i18n";
import { EinstellungenScreen } from "./EinstellungenScreen";

let db: Database;
beforeAll(sqlLaden);
beforeEach(async () => {
  vi.stubEnv("DEV", false);
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  geschrieben.liste.length = 0;
  await sqliteEinstellungenRepository.schreiben("experiment.export", "an");
  betriebSetzen({ art: "server", adresse: "https://pi.beispiel.ts.net", token: "T".repeat(43) });
});
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 30));
  vi.unstubAllEnvs();
  betriebSetzen({ art: "lokal" });
  vi.restoreAllMocks();
});

const PASSWORT = "ein-langes-server-passwort"; // privacy-ok
const DATEI = { name: "bestand-server-2026-12-06.json", typ: "application/json", inhalt: '{"fassung":6}\n' };

/** Gerät mit oder ohne `verwalten`; die Aufrufe der Verwaltung werden mitgeschrieben. */
function server(rechte: string[], export_: (k: Record<string, unknown>) => Response) {
  const aufrufe: { aktion: string; koerper: Record<string, unknown> }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (eingabe, init) => {
    const aktion = String(eingabe).split("/api/verwaltung/")[1] ?? "";
    if (aktion === "") {
      // Die Leitung: im Server-Betrieb kommen Experimente und Stammdaten vom Server.
      const name = String(eingabe).split("/api/aufruf/")[1];
      if (name === "experimente") return new Response(kodieren({ export: true }), { status: 200 });
      if (name === "stammdaten") return new Response(kodieren({ personen: [], konten: [], kategorien: [], kontostaende: [] }), { status: 200 });
      return new Response(kodieren(STANDARD_EINSTELLUNGEN), { status: 200 });
    }
    const koerper = JSON.parse(String((init as RequestInit).body ?? "{}")) as Record<string, unknown>;
    aufrufe.push({ aktion, koerper });
    if (aktion === "ich") return new Response(JSON.stringify({ kennung: "g1", rechte, passwortGesetzt: true }), { status: 200 });
    if (aktion.startsWith("export-")) return export_(koerper);
    if (aktion === "geraete") return new Response(JSON.stringify({ geraete: [] }), { status: 200 });
    return new Response("{}", { status: 200 });
  });
  return aufrufe;
}

async function exportRegister() {
  const nutzer = userEvent.setup();
  rendere(<EinstellungenScreen />);
  await registerWaehlen(nutzer, i18n.t("einstellungen.export.titel"));
  return nutzer;
}

const knopf = (schluessel: string) => screen.findByRole("button", { name: i18n.t(schluessel) });

async function passwortEingeben(nutzer: ReturnType<typeof userEvent.setup>, passwort: string) {
  const feld = await screen.findByLabelText(i18n.t("verwaltung.passwort"));
  await nutzer.type(feld, passwort);
  await nutzer.click(screen.getByRole("button", { name: i18n.t("verwaltung.bestaetigen") }));
}

describe("Exporte im Server-Betrieb", () => {
  it("ohne das Recht verwalten sind beide Knöpfe gesperrt, mit Hinweis — und nichts wird gefragt", async () => {
    const aufrufe = server([], () => new Response("{}", { status: 500 }));
    await exportRegister();
    await waitFor(() => expect(screen.getAllByTestId("export-kein-recht")).toHaveLength(2));
    for (const k of ["einstellungen.export.konfiguration.knopf", "einstellungen.export.bestand.knopf"]) {
      expect(await knopf(k)).toHaveAttribute("aria-disabled", "true");
    }
    expect(aufrufe.filter((a) => a.aktion.startsWith("export-"))).toEqual([]);
  });

  it("mit dem Recht fragt der Knopf das Passwort ab, holt die Datei vom Server und schreibt sie über das Tauri-Kommando", async () => {
    const aufrufe = server(["verwalten"], () => new Response(JSON.stringify(DATEI), { status: 200 }));
    const nutzer = await exportRegister();
    await nutzer.click(await knopf("einstellungen.export.bestand.knopf"));
    // Erst der Dialog, noch kein Export.
    await screen.findByText(i18n.t("einstellungen.export.server.passwortText"));
    expect(aufrufe.filter((a) => a.aktion === "export-bestand")).toEqual([]);
    await passwortEingeben(nutzer, PASSWORT);

    await waitFor(() => expect(geschrieben.liste).toHaveLength(1));
    expect(aufrufe.find((a) => a.aktion === "export-bestand")!.koerper).toEqual({ passwort: PASSWORT });
    // Der Inhalt des Servers, unverändert, unter dem Namen des Servers.
    expect(geschrieben.liste[0]).toEqual({ name: DATEI.name, inhalt: DATEI.inhalt });
    expect(await screen.findByText(`/irgendwo/${DATEI.name}`)).toBeInTheDocument();
    // Das Passwort bleibt nicht im Dokument liegen: der Dialog ist zu.
    expect(screen.queryByLabelText(i18n.t("verwaltung.passwort"))).toBeNull();
  });

  it("die Konfiguration geht über dieselbe Abfrage, mit eigener Aktion", async () => {
    const aufrufe = server(["verwalten"], () => new Response(JSON.stringify({ ...DATEI, name: "konfiguration-server-2026-12-06.json" }), { status: 200 }));
    const nutzer = await exportRegister();
    await nutzer.click(await knopf("einstellungen.export.konfiguration.knopf"));
    await passwortEingeben(nutzer, PASSWORT);
    await waitFor(() => expect(geschrieben.liste).toHaveLength(1));
    expect(aufrufe.some((a) => a.aktion === "export-konfiguration")).toBe(true);
    expect(geschrieben.liste[0]!.name).toMatch(/^konfiguration-/);
  });

  it("ein falsches Passwort bleibt im Dialog stehen und schreibt nichts", async () => {
    server(["verwalten"], () => new Response(JSON.stringify({ fehler: "passwortFalsch", meldung: "x" }), { status: 403 }));
    const nutzer = await exportRegister();
    await nutzer.click(await knopf("einstellungen.export.bestand.knopf"));
    await passwortEingeben(nutzer, "falsch-falsch-falsch");
    expect(await screen.findByText(i18n.t("verwaltung.fehler.passwortFalsch", { sekunden: 0, minuten: 0 }))).toBeInTheDocument();
    expect(screen.getByLabelText(i18n.t("verwaltung.passwort"))).toBeInTheDocument();
    expect(geschrieben.liste).toEqual([]);
  });

  it("im Fenster wird die Datei als Download angeboten (Blob und Link mit download), nicht über Tauri geschrieben", async () => {
    betriebSetzen({ art: "fenster", adresse: "http://localhost:3000" });
    server(["verwalten"], () => new Response(JSON.stringify(DATEI), { status: 200 }));
    const erzeugt = vi.fn((_blob: Blob) => "blob:test");
    const widerrufen = vi.fn();
    Object.assign(URL, { createObjectURL: erzeugt, revokeObjectURL: widerrufen });
    const geklickt: { download: string; href: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      geklickt.push({ download: this.download, href: this.href });
    });

    const nutzer = await exportRegister();
    await nutzer.click(await knopf("einstellungen.export.bestand.knopf"));
    await passwortEingeben(nutzer, PASSWORT);

    await waitFor(() => expect(geklickt).toHaveLength(1));
    expect(geklickt[0]).toEqual({ download: DATEI.name, href: "blob:test" });
    const blob = erzeugt.mock.calls[0]![0];
    expect(blob.type).toBe("application/json");
    expect(await blob.text()).toBe(DATEI.inhalt);
    expect(widerrufen).toHaveBeenCalledWith("blob:test");
    expect(geschrieben.liste).toEqual([]);
    expect(await screen.findByText(DATEI.name)).toBeInTheDocument();
  });
});
