/** @vitest-environment jsdom */
// Das Budget mit Übertrag im Bereich Budgets: seine Zeile in der Liste, sein Verlauf und
// der Dialog — gespeichert als Budget der Art `uebertrag` (seit Migration 90). Von der
// Oberfläche bis ins Schema; alle Werte erfunden.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";
import i18n from "../../../i18n/i18n";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));

import { auswahlWaehlen, frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { BudgetsScreen } from "./BudgetsScreen";
import { sqliteBudgetRepository } from "../../persistence/sqliteBudgetRepository";
import { sqliteLedgerRepository } from "../../persistence/sqliteLedgerRepository";
import { sqliteKategorieRepository, sqliteZahlungskontoRepository } from "../../persistence/sqliteStammdatenRepositories";

let db: Database;
beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
});

/** Der Monat (`YYYY-MM`), `n` Monate von heute versetzt — der Screen liest die Uhr selbst. */
function monatVersetzt(n: number): string {
  const d = new Date();
  const m = new Date(d.getFullYear(), d.getMonth() + n, 1);
  return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * „Tellwick" (ein eigener Name aus der Zeit als Rücklage): 100,00 im Monat seit zwei
 * Monaten, an der Kategorie „Werkstatt"; im Vormonat
 * hat es eine Buchung über 30,00 getragen → heute 270,00 (3 × 100,00 − 30,00), davon
 * 170,00 Übertrag aus dem Vormonat.
 */
async function bestand() {
  await sqliteZahlungskontoRepository.speichern({ id: "tg", bezeichnung: "Tagesgeld", typ: "Tagesgeld", klasse: "ruecklage", inhaberIds: [], saldo: 500000 });
  await sqliteKategorieRepository.speichern({ id: "kat-t", name: "Werkstatt", defaultCharakter: "Aufwand" });
  await sqliteBudgetRepository.speichern({
    id: "r-t", bezeichnung: "Tellwick", kategorieId: "kat-t", kontoId: "tg", art: "uebertrag",
    start: `${monatVersetzt(-2)}-01`, betraege: [{ abMonat: monatVersetzt(-2), betrag: 10000 }],
  });
  await sqliteLedgerRepository.speichern({
    id: "i1", datum: `${monatVersetzt(-1)}-05`, betrag: -3000, kontoId: "tg",
    charakter: "Aufwand", quelle: "manuell", kategorieId: "kat-t", notiz: "Quelvin Ersatzteil",
  });
}

/** Die Zeile der Kategorie in der Liste. */
async function zeile(kategorie: string): Promise<HTMLElement> {
  return (await screen.findByText(kategorie)).closest("[role=row]") as HTMLElement;
}

describe("Budgets — die Zeile eines Budgets mit Übertrag", () => {
  it("heisst Budget, trägt seinen Namen und die Marke und rechnet mit dem Übertrag", async () => {
    await bestand();
    rendere(<BudgetsScreen />);
    const z = await zeile("Werkstatt");
    // Der Name weicht von der Kategorie ab und steht deshalb dabei.
    expect(z.textContent).toContain(i18n.t("budgets.liste.budgetNamens", { name: "Tellwick" }));
    expect(z.textContent).toContain(i18n.t("budgets.liste.uebertragMarke"));
    // Übrig 270,00: 170,00 aus dem Vormonat und 100,00 in diesem.
    await waitFor(() => expect(z.textContent).toMatch(/270,00/));
    expect(z.textContent).toMatch(/170,00/);
    expect(z.textContent).toMatch(/100,00/);
  });

  it("zeigt ein überzogenes als drüber, statt es auf null zu klemmen", async () => {
    await bestand();
    await sqliteLedgerRepository.speichern({
      id: "i2", datum: `${monatVersetzt(0)}-01`, betrag: -50000, kontoId: "tg",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat-t",
    });
    rendere(<BudgetsScreen />);
    const z = await zeile("Werkstatt");
    // 270,00 − 500,00: 230,00 drüber. Zwischen Zahl und Währung steht ein geschütztes Leerzeichen.
    await waitFor(() => expect(z.textContent).toContain(i18n.t("budgets.liste.drueberUebertrag", { betrag: "230,00\u00a0€", uebertrag: "170,00\u00a0€", rate: "100,00\u00a0€" })));
  });

  it("lässt sich über den Filter allein zeigen", async () => {
    await bestand();
    await sqliteKategorieRepository.speichern({ id: "kat-x", name: "Ohlert", defaultCharakter: "Aufwand" });
    const nutzer = userEvent.setup();
    rendere(<BudgetsScreen />);
    await zeile("Ohlert");
    await nutzer.click(screen.getByRole("button", { name: i18n.t("budgets.liste.filterUebertrag") }));
    await waitFor(() => expect(screen.queryByText("Ohlert")).toBeNull());
    expect(screen.getByText("Werkstatt")).toBeInTheDocument();
  });
});

describe("Budgets — Verlauf und Dialog eines Budgets mit Übertrag", () => {
  it("öffnet über die Zeile den Verlauf mit den Buchungen des Monats", async () => {
    await bestand();
    const nutzer = userEvent.setup();
    rendere(<BudgetsScreen />);
    await nutzer.click(await zeile("Werkstatt"));
    expect(await screen.findByText(i18n.t("budgets.verlaufTitel", { name: "Tellwick" }))).toBeInTheDocument();
    // Der Vormonat zeigt die Buchung, die es getragen hat.
    await auswahlWaehlen(nutzer, i18n.t("budgets.verlaufMonatWaehlen"), monatVersetzt(-1));
    expect(await screen.findByText(/Quelvin Ersatzteil/)).toBeInTheDocument();
  });

  it("zeigt die Sorte beim Bearbeiten nicht zur Wahl und führt die Beträge als Reihe", async () => {
    await bestand();
    const nutzer = userEvent.setup();
    rendere(<BudgetsScreen />);
    const z = await zeile("Werkstatt");
    await nutzer.click(within(z).getByRole("button", { name: i18n.t("budgets.bearbeiten") }));
    await screen.findByText(i18n.t("budgets.modalBearbeitenUebertrag"));
    // Die Sorte steht fest: ein Wechsel liesse den Übertrag verfallen oder erfände einen.
    expect(screen.queryByRole("combobox", { name: i18n.t("budgets.art.frage") })).toBeNull();
    expect(screen.getByText(i18n.t("budgets.versionAb", { monat: monatVersetzt(-2) }))).toBeInTheDocument();

    // Ein geänderter Betrag gilt ab dem laufenden Monat; die Monate davor behalten ihren.
    const betrag = screen.getByDisplayValue("100");
    await nutzer.clear(betrag);
    await nutzer.type(betrag, "150");
    await nutzer.click(screen.getByRole("button", { name: i18n.t("budgets.speichern") }));
    await waitFor(async () => {
      const b = (await sqliteBudgetRepository.alle()).find((x) => x.id === "r-t");
      expect(b?.betraege).toEqual([
        { abMonat: monatVersetzt(-2), betrag: 10000 },
        { abMonat: monatVersetzt(0), betrag: 15000 },
      ]);
      // Name, Art, Konto und Start bleiben, wie sie waren.
      expect(b).toMatchObject({ bezeichnung: "Tellwick", art: "uebertrag", kontoId: "tg", start: `${monatVersetzt(-2)}-01` });
    });
  });

  it("legt über den Dialog eines an — ohne eigenen Namen, ohne Konto erlaubt, trägt ab seinem Start", async () => {
    await sqliteKategorieRepository.speichern({ id: "kat-v", name: "Vibora", defaultCharakter: "Aufwand" });
    await sqliteKategorieRepository.speichern({ id: "kat-w", name: "Kesselmann", defaultCharakter: "Aufwand" });
    await sqliteBudgetRepository.speichern({ id: "r-w", kategorieId: "kat-w", art: "uebertrag", start: `${monatVersetzt(0)}-01`, betraege: [{ abMonat: monatVersetzt(0), betrag: 2000 }] });
    const nutzer = userEvent.setup();
    rendere(<BudgetsScreen />);
    const z = await zeile("Vibora");
    await nutzer.click(within(z).getByRole("button", { name: i18n.t("budgets.liste.anlegenHier", { name: "Vibora" }) }));
    await auswahlWaehlen(nutzer, i18n.t("budgets.art.frage"), i18n.t("budgets.art.uebertrag"));
    await nutzer.type(screen.getByPlaceholderText("0,00"), "60");
    await nutzer.click(screen.getByRole("button", { name: i18n.t("budgets.speichern") }));
    await waitFor(async () => {
      const b = (await sqliteBudgetRepository.alle()).find((x) => x.kategorieId === "kat-v");
      expect(b).toMatchObject({ art: "uebertrag", start: `${monatVersetzt(0)}-01`, traegtAb: `${monatVersetzt(0)}-01` });
      expect(b?.bezeichnung).toBeUndefined();
      expect(b?.kontoId).toBeUndefined();
      expect(b?.betraege.map((x) => x.betrag)).toEqual([6000]);
    });
    // In der Liste heisst es wie seine Kategorie.
    expect((await zeile("Vibora")).textContent).toContain(i18n.t("budgets.liste.uebertragMarke"));
  });
});
