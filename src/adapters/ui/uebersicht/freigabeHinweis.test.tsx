/** @vitest-environment jsdom */
// „Freigabe nötig“ in der Übersicht: der Server hat nachts abgerufen, die Bank verlangte eine
// Freigabe (Tabelle `server_zeitplan_zugang`, vom Server geschrieben). Die Übersicht liest sie
// über den Abrufstand und bietet „Jetzt abrufen“ an, das den normalen Abruf öffnet.
// Gegen die echte In-Memory-SQLite; Namen erfunden.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));

import i18n from "../../../i18n/i18n";
import { frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { sqliteBankzugangRepository, sqliteKontozuordnungRepository } from "../../persistence/sqliteBankzugangRepositories";
import { sqliteZahlungskontoRepository } from "../../persistence/sqliteStammdatenRepositories";
import { UebersichtScreen } from "./UebersichtScreen";

let db: Database;
beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
});

async function zugangMitKonto() {
  await sqliteZahlungskontoRepository.speichern({ id: "k-1", bezeichnung: "Tessin Giro", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0 });
  await sqliteBankzugangRepository.speichern({ id: "z-1", bezeichnung: "Marwede Bank", art: "fints", url: "https://bank.example/fints", blz: "99999900", benutzer: "u" });
  await sqliteKontozuordnungRepository.speichern({ zugangId: "z-1", schluessel: "1|", zahlungskontoId: "k-1" });
}

describe("Übersicht — Freigabe nötig", () => {
  it("zeigt den Bankzugang mit „Jetzt abrufen“, und der Knopf öffnet den Abruf", async () => {
    await zugangMitKonto();
    db.run("INSERT INTO server_zeitplan_zugang (zugang_id, lauf_am, ergebnis, freigabe_seit) VALUES ('z-1', '2026-12-07T05:00:00.000Z', 'freigabeNoetig', '2026-12-07T05:00:00.000Z')");
    const nutzer = userEvent.setup();
    rendere(<UebersichtScreen />);
    const hinweis = within(await screen.findByTestId("freigabe-hinweis"));
    expect(hinweis.getByText(i18n.t("taeglicherAbruf.freigabeNoetig"))).toBeInTheDocument();
    expect(hinweis.getByText(/Marwede Bank/)).toBeInTheDocument();
    await nutzer.click(hinweis.getByRole("button", { name: i18n.t("taeglicherAbruf.jetztAbrufen") }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("zeigt nichts, wenn keine Freigabe fehlt", async () => {
    await zugangMitKonto();
    db.run("INSERT INTO server_zeitplan_zugang (zugang_id, lauf_am, ergebnis) VALUES ('z-1', '2026-12-07T05:00:00.000Z', 'ok')");
    rendere(<UebersichtScreen />);
    // Der Abruf-Knopf steht da (es gibt einen Zugang); erst danach ist der Stand geladen.
    await screen.findByRole("button", { name: i18n.t("konten.abrufen") });
    expect(screen.queryByTestId("freigabe-hinweis")).toBeNull();
  });
});
