/** @vitest-environment jsdom */
// Der Schalter zwischen alter und neuer Oberfläche, an der ganzen App: hinter demselben Tor,
// je Gerät gemerkt, und ohne Speicher bleibt es bei der alten.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell, offen: true };
});
vi.mock("./adapters/persistence/db", () => ({ getDb: async () => halter.lesen() }));
vi.mock("./adapters/dienste", async () => {
  const echt = await vi.importActual<typeof import("./adapters/dienste")>("./adapters/dienste");
  return {
    ...echt,
    zugangsstand: async () => ({ eingerichtet: true, offen: halter.offen, altbestand: false }),
    zeitsperre: async () => 0,
    zugangSperren: async () => {},
  };
});

import { frischeDb, pluginApi, sqlLaden } from "./testwerkzeug/harness";
import i18n from "./i18n/i18n";
import App from "./App";
import { OBERFLAECHE_SCHLUESSEL, oberflaeche, oberflaecheWaehlen } from "./adapters/ui/bausteine/oberflaechenwahl";

const t = (k: string) => String(i18n.t(k));
let db: Database;

beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  halter.offen = true;
  oberflaecheWaehlen("alt");
});

const neueNavigation = () => screen.findByRole("navigation", { name: t("neu.bereiche") });
const alteDa = () => screen.findByText("Moneymanager");

describe("Schalter alt/neu", () => {
  it("startet mit der alten, wechselt aus ihren Einstellungen und aus „Mehr“ zurück", async () => {
    const u = userEvent.setup();
    render(<App />);
    await alteDa();
    await u.click((await screen.findAllByText(t("shell.navEinstellungen")))[0]);
    await u.click(await screen.findByRole("tab", { name: t("einstellungen.app.titel") }));
    await u.click(await screen.findByRole("button", { name: t("einstellungen.oberflaeche.knopf") }));

    await neueNavigation();
    expect(screen.queryByText("Moneymanager")).toBeNull();
    expect(localStorage.getItem(OBERFLAECHE_SCHLUESSEL)).toBe("neu");

    await u.click(within(await neueNavigation()).getByRole("button", { name: t("neu.bereich.vertraege") }));
    await u.click(screen.getByRole("button", { name: t("neu.mehr") }));
    await u.click(await screen.findByRole("button", { name: t("neu.zurAlten") }));
    await alteDa();
    // Derselbe Bereich, nicht der Anfang.
    expect(screen.getByRole("heading", { level: 1, name: t("vertraege.titel") })).toBeInTheDocument();
    expect(localStorage.getItem(OBERFLAECHE_SCHLUESSEL)).toBeNull();
    expect(document.documentElement.dataset.neu).toBeUndefined();
  });

  it("öffnet einen Bereich in der alten nur zu Besuch: die Wahl bleibt, der Weg zurück steht darüber", async () => {
    const u = userEvent.setup();
    oberflaecheWaehlen("neu");
    render(<App />);
    await neueNavigation();
    await u.click(screen.getByRole("button", { name: t("neu.mehr") }));
    await u.click(await screen.findByRole("button", { name: new RegExp(`^${t("neu.bereich.vermoegen")}`) }));
    // Was es hier noch nicht gibt: der lange Verlauf.
    await u.click(await screen.findByRole("tab", { name: t("neu.seite.details") }));
    await u.click(await screen.findByRole("button", { name: new RegExp(`^${t("neu.vermoegen.lang")}`) }));
    await alteDa();
    expect(screen.getByRole("heading", { level: 1, name: t("vermoegen.titel") })).toBeInTheDocument();
    expect(oberflaeche()).toBe("neu");
    await u.click(screen.getByRole("button", { name: new RegExp(t("neu.zurNeuen")) }));
    await neueNavigation();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(t("neu.bereich.vermoegen"));
  });

  it("steht hinter demselben Tor: gesperrt zeigt die neue nichts", async () => {
    oberflaecheWaehlen("neu");
    halter.offen = false;
    render(<App />);
    await waitFor(() => expect(document.querySelector("input[type=password]")).not.toBeNull());
    expect(screen.queryByRole("navigation", { name: t("neu.bereiche") })).toBeNull();
  });

  it("darf nicht speichern können: gilt bis zum nächsten Start, danach die alte", async () => {
    const speicher = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("gesperrt", "SecurityError");
    });
    render(<App />);
    await alteDa();
    act(() => oberflaecheWaehlen("neu"));
    await neueNavigation();
    speicher.mockRestore();
    cleanup();

    // Ein neuer Start liest frisch — und findet nichts, oder darf nicht einmal lesen.
    vi.resetModules();
    expect((await import("./adapters/ui/bausteine/oberflaechenwahl")).oberflaeche()).toBe("alt");
    vi.resetModules();
    const lesen = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("gesperrt", "SecurityError");
    });
    expect((await import("./adapters/ui/bausteine/oberflaechenwahl")).oberflaeche()).toBe("alt");
    lesen.mockRestore();
  });
});
