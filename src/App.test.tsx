/** @vitest-environment jsdom */
// App — Bootstrap und Navigation zwischen den Bereichen.
//
// Deckt den Startpfad ab, den sonst niemand testet: Standardkategorien nachziehen, erst
// danach rendern, und den Wechsel zwischen den Screens. Läuft wie die Screen-Tests gegen
// eine echte In-Memory-Datenbank.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { render } from "@testing-library/react";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell, offen: true };
});
vi.mock("./adapters/persistence/db", () => ({ getDb: async () => halter.lesen() }));

// Das Tor vor der App redet mit Rust. Im Test gibt es kein Rust — hier steht es auf
// „eingerichtet und offen", damit die Navigationstests das prüfen, worum es ihnen geht.
// Der Sperrbildschirm selbst hat eigene Tests.
const frist = vi.hoisted(() => ({ minuten: 0 }));
vi.mock("./adapters/dienste", async () => {
  const echt = await vi.importActual<typeof import("./adapters/dienste")>("./adapters/dienste");
  return {
    ...echt,
    zugangsstand: async () => ({ eingerichtet: true, offen: halter.offen, altbestand: false }),
    zeitsperre: async () => frist.minuten,
    zeitsperreSetzen: async (m: number) => void (frist.minuten = m),
    zugangSperren: async () => {},
  };
});

import { frischeDb, pluginApi, sqlLaden } from "./testwerkzeug/harness";
import App from "./App";
import { sperrfristSetzen } from "./adapters/ui/bausteine/sperrfrist";
import { gehe } from "./adapters/ui/neu/bausteine/verlauf";
import i18n from "./i18n/i18n";
import { sqliteKategorieRepository } from "./adapters/persistence/sqliteStammdatenRepositories";

let db: Database;

beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  halter.offen = true;
  // Der Ort lebt in der History und damit über die Tests hinweg.
  act(() => gehe({ bereich: "uebersicht" }));
});

const t = (k: string) => String(i18n.t(k));
const bereit = () => screen.findByRole("navigation", { name: t("neu.bereiche") });
const ueberschrift = (name: string) => screen.getByRole("heading", { level: 1, name });

describe("App", () => {
  it("zieht beim Start die Standardkategorien nach und rendert erst danach", async () => {
    render(<App />);
    // Vor dem Bootstrap rendert App bewusst nichts — sonst blitzt ein leerer Zustand auf.
    await bereit();

    const kategorien = await sqliteKategorieRepository.alle();
    expect(kategorien.length).toBeGreaterThan(0);
  });

  it("startet auf der Übersicht und wechselt über die Navigation", async () => {
    const nutzer = userEvent.setup();
    render(<App />);
    const nav = within(await bereit());
    expect(ueberschrift(t("neu.bereich.uebersicht"))).toBeInTheDocument();
    for (const b of ["vertraege", "budgets"]) {
      await nutzer.click(nav.getByRole("button", { name: t(`neu.bereich.${b}`) }));
      expect(ueberschrift(t(`neu.bereich.${b}`))).toBeInTheDocument();
    }
  });

  it("zeigt gesperrt nichts dahinter", async () => {
    halter.offen = false;
    render(<App />);
    await waitFor(() => expect(document.querySelector("input[type=password]")).not.toBeNull());
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  // Bis 2026-12-24 stand hier, welche der beiden Oberflächen ein Gerät zeigt.
  it.each(["neu", "alt"])("startet auch, wenn der gemerkte Wert „%s“ von früher noch dasteht, und lässt ihn liegen", async (wert) => {
    localStorage.setItem("moneymanager.oberflaeche", wert);
    render(<App />);
    await bereit();
    expect(localStorage.getItem("moneymanager.oberflaeche")).toBe(wert);
    localStorage.clear();
  });
});

describe("App — Training", () => {
  const e = (k: string) => String(i18n.t(`neu.einstellungen.${k}`));

  it("führt aus den Einstellungen ins Training und wieder zurück", async () => {
    const nutzer = userEvent.setup();
    render(<App />);
    await screen.findByRole("navigation");
    act(() => gehe({ bereich: "einstellungen" }));
    await nutzer.click(await screen.findByRole("button", { name: new RegExp(String(i18n.t("neu.selten"))) }));
    await nutzer.click(await screen.findByRole("button", { name: new RegExp(`^${e("unfertiges")}`) }));
    await nutzer.click(await screen.findByRole("switch", { name: e("experiment.training") }));
    await nutzer.click(await screen.findByRole("button", { name: new RegExp(`^${e("trainingOeffnen")}`) }));

    const zurueck = await screen.findByRole("button", { name: new RegExp(e("trainingZurueck")) });
    expect(await screen.findAllByRole("tab")).not.toHaveLength(0);
    await nutzer.click(zurueck);
    expect(await screen.findByRole("heading", { level: 1, name: String(i18n.t("neu.bereich.einstellungen")) })).toBeInTheDocument();
  });

  it("ist der Schalter fürs Training aus, führt kein Weg hinein", async () => {
    render(<App />);
    await screen.findByRole("navigation");
    act(() => gehe({ bereich: "einstellungen", training: true }));
    expect(await screen.findByRole("heading", { level: 1, name: String(i18n.t("neu.bereich.einstellungen")) })).toBeInTheDocument();
  });
});

describe("App — Zeitsperre", () => {
  afterEach(() => {
    vi.useRealTimers();
    frist.minuten = 0;
  });

  it("eine geänderte Frist gilt sofort, nicht erst nach dem nächsten Entsperren", async () => {
    render(<App />);
    await bereit();
    vi.useFakeTimers();
    await act(() => sperrfristSetzen(1));
    await act(() => vi.advanceTimersByTimeAsync(59_000));
    expect(screen.queryByText(String(i18n.t("zugang.entsperrenTitel")))).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(screen.getByText(String(i18n.t("zugang.entsperrenTitel")))).toBeInTheDocument();
  });
});
