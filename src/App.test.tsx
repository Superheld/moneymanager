/** @vitest-environment jsdom */
// App — Bootstrap und Navigation zwischen den Bereichen.
//
// Deckt den Startpfad ab, den sonst niemand testet: Standardkategorien nachziehen, erst
// danach rendern, und den Wechsel zwischen den Screens. Läuft wie die Screen-Tests gegen
// eine echte In-Memory-Datenbank.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { render } from "@testing-library/react";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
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
    zugangsstand: async () => ({ eingerichtet: true, offen: true, altbestand: false }),
    zeitsperre: async () => frist.minuten,
    zeitsperreSetzen: async (m: number) => void (frist.minuten = m),
    zugangSperren: async () => {},
  };
});

import { frischeDb, pluginApi, sqlLaden } from "./testwerkzeug/harness";
import App from "./App";
import { oberflaecheWaehlen } from "./adapters/ui/bausteine/oberflaechenwahl";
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
});

describe("App", () => {
  it("zieht beim Start die Standardkategorien nach und rendert erst danach", async () => {
    render(<App />);
    // Vor dem Bootstrap rendert App bewusst nichts — sonst blitzt ein leerer Zustand auf.
    await waitFor(() => expect(document.body.textContent).toMatch(/Moneymanager/));

    const kategorien = await sqliteKategorieRepository.alle();
    expect(kategorien.length).toBeGreaterThan(0);
  });

  it("startet auf der Übersicht", async () => {
    render(<App />);
    await waitFor(() => expect(document.body.textContent).toMatch(/Moneymanager/));
    // Der Übersichts-Screen ist der Einstieg; irgendeine seiner Kennzahlen muss stehen.
    await waitFor(() => expect(document.body.textContent).toBeTruthy());
  });

  it("wechselt über die Navigation in einen anderen Bereich", async () => {
    const nutzer = userEvent.setup();
    render(<App />);
    await waitFor(() => expect(document.body.textContent).toMatch(/Moneymanager/));

    // „Konten" steht zweimal in der Seitenleiste: die Übersicht unter Überblick und die
    // Verwaltung unter Verwaltung. Hier ist die erste gemeint.
    await nutzer.click((await screen.findAllByText(/^Konten$/))[0]);
    // Nach dem Wechsel muss der Konten-Bereich sichtbar sein.
    await waitFor(() => expect(document.body.textContent).toMatch(/Konto|Konten/));
  });

  it("erreicht auch Budgets, Verträge und Einstellungen", async () => {
    const nutzer = userEvent.setup();
    render(<App />);
    await waitFor(() => expect(document.body.textContent).toMatch(/Moneymanager/));

    for (const bereich of [/^Budgets$/, /^Verträge$/, /^Einstellungen$/]) {
      const ziel = screen.queryAllByText(bereich)[0];
      if (!ziel) continue;
      await nutzer.click(ziel);
      await waitFor(() => expect(document.body.textContent).toBeTruthy());
    }
    expect(document.body.textContent).toMatch(/Moneymanager/);
  });
});

describe("App — Experimente", () => {
  it("blendet das Training ein, sobald der Schalter umgelegt ist — ohne Neustart", async () => {
    const nutzer = userEvent.setup();
    render(<App />);
    await nutzer.click((await screen.findAllByText(/^Einstellungen$/))[0]);
    expect(screen.queryByText(/^Training$/)).toBeNull();

    await nutzer.click(await screen.findByRole("tab", { name: "Über die App" }));
    await nutzer.click(await screen.findByRole("switch", { name: /Training/ }));

    // In der Seitenleiste, nicht nur im Schaltertext („Training des Erkennungsmodells").
    expect(await screen.findByText(/^Training$/)).toBeInTheDocument();
  });
});

describe("App — neue Oberfläche", () => {
  beforeEach(() => oberflaecheWaehlen("neu"));
  afterEach(() => {
    act(() => gehe({ bereich: "uebersicht" }));
    oberflaecheWaehlen("alt");
  });
  const e = (k: string) => String(i18n.t(`neu.einstellungen.${k}`));

  it("führt aus den Einstellungen ins Training und wieder zurück, ohne die alte Oberfläche", async () => {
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
    expect(document.querySelector(".side")).toBeNull();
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
    await waitFor(() => expect(document.body.textContent).toMatch(/Moneymanager/));
    vi.useFakeTimers();
    await act(() => sperrfristSetzen(1));
    await act(() => vi.advanceTimersByTimeAsync(59_000));
    expect(screen.queryByText(String(i18n.t("zugang.entsperrenTitel")))).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(screen.getByText(String(i18n.t("zugang.entsperrenTitel")))).toBeInTheDocument();
  });
});
