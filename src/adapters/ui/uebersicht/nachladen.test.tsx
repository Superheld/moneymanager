/** @vitest-environment jsdom */
// Die Karte „Budgets" der Übersicht fragt nach (seit 2026-12-06): ein anderer Monat und die
// Buchungen eines aufgeklappten Budgets kommen über eigene Aufrufe, nicht mehr aus einer
// Sicht, die die Übersicht dafür mitschickte. Geprüft wird der Weg über die Oberfläche bis
// ins Schema; dass die Zahlen dieselben sind wie vorher, steht in
// `src/adapters/schlankeSichten.test.ts`.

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
import { UebersichtScreen } from "./UebersichtScreen";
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

/** Der Monat `versatz` Monate vor dem laufenden — die Übersicht rechnet mit der echten Uhr. */
function monat(versatz: number): string {
  const d = new Date();
  const m = new Date(d.getFullYear(), d.getMonth() - versatz, 1);
  return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`;
}

async function bestand() {
  await sqliteKategorieRepository.speichern({ id: "kat-ohlert", name: "Ohlert", defaultCharakter: "Aufwand" });
  await sqliteZahlungskontoRepository.speichern({ id: "giro", bezeichnung: "Giro", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 100000 });
  await sqliteBudgetRepository.speichern({
    id: "b-ohlert", kategorieId: "kat-ohlert", kontoId: "giro", art: "monatlich",
    betraege: [{ abMonat: monat(3), betrag: 43000 }], start: `${monat(3)}-01`,
  });
  // Im Vormonat 12,34, im laufenden 62,50 — so unterscheiden sich die beiden Reste.
  await sqliteLedgerRepository.speichern({ id: "i-vor", datum: `${monat(1)}-10`, betrag: -1234, kontoId: "giro", kategorieId: "kat-ohlert", charakter: "Aufwand", quelle: "manuell" });
  await sqliteLedgerRepository.speichern({ id: "i-jetzt", datum: `${monat(0)}-01`, betrag: -6250, kontoId: "giro", kategorieId: "kat-ohlert", charakter: "Aufwand", quelle: "manuell" });
}

/**
 * Die Karte „Budgets" — über ihren Untertitel (der Titel steht auch in den Monatskarten)
 * und die drei Ebenen der Card darüber.
 */
async function budgetkarte(): Promise<HTMLElement> {
  const kopf = await screen.findByText(i18n.t("uebersicht.budgetsLaufend"));
  const box = kopf.parentElement?.parentElement?.parentElement;
  if (!box) throw new Error("Karte Budgets nicht gefunden");
  return box;
}

describe("Übersicht — die Karte Budgets fragt nach", () => {
  it("ein anderer Monat kommt nachgefragt und zeigt dessen Rest", async () => {
    await bestand();
    const nutzer = userEvent.setup();
    rendere(<UebersichtScreen />);
    const karte = within(await budgetkarte());
    // Laufender Monat: 430,00 − 62,50.
    expect(await karte.findByText(/367,50/)).toBeInTheDocument();

    await auswahlWaehlen(nutzer, i18n.t("uebersicht.monatWaehlen"), monat(1));
    // Vormonat: 430,00 − 12,34, und der Untertitel sagt, dass es ein Rückblick ist.
    expect(await karte.findByText(/417,66/)).toBeInTheDocument();
    expect(karte.getByText(i18n.t("uebersicht.budgetsVergangen"))).toBeInTheDocument();
    expect(karte.queryByText(/367,50/)).toBeNull();
  });

  it("ein aufgeklapptes Budget holt seine Buchungen und zeigt sie", async () => {
    await bestand();
    const nutzer = userEvent.setup();
    rendere(<UebersichtScreen />);
    const box = await budgetkarte();
    const karte = within(box);
    await karte.findByText(/367,50/);
    const vorher = karte.queryAllByText(/62,50/).length;

    await nutzer.click(karte.getByLabelText(i18n.t("uebersicht.budgetAufklappen", { name: "Ohlert" })));
    // Die Buchung steht danach darunter; ein „lädt" bleibt nicht stehen.
    await waitFor(() => expect(karte.queryAllByText(/62,50/).length).toBeGreaterThan(vorher));
    expect(karte.queryByText(i18n.t("buchungsliste.laedt"))).toBeNull();
    expect(karte.queryByText(i18n.t("uebersicht.budgetOhneBuchungen"))).toBeNull();
  });
});
