/** @vitest-environment jsdom */
// Der Kontoauszug kommt seitenweise (seit 2026-12-07): die neuesten Buchungen zuerst,
// „Weitere laden" hängt die nächste Seite an, und Suche und Filter laufen über ALLE
// Buchungen des Kontos, nicht über das Geladene.
//
// Ein Konto mit mehr Buchungen als eine Seite fasst, damit es eine zweite gibt. Die Namen
// tragen ihre Nummer, die älteste ist 000.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));

import { frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import i18n from "../../../i18n/i18n";
import { KontenScreen } from "./KontenScreen";
import { SEITE } from "../bausteine/useSeitenweise";
import { sqliteZahlungskontoRepository as kontoRepo } from "../../persistence/sqliteStammdatenRepositories";
import { sqliteLedgerRepository } from "../../persistence/sqliteLedgerRepository";

let db: Database;
beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
});

/** Eine Seite und dreissig Buchungen mehr, je Tag eine, alle in der Vergangenheit. */
const ANZAHL = SEITE + 30;

const name = (i: number) => `Kesselmann ${String(i).padStart(3, "0")}`;

async function vieleBuchungen() {
  await kontoRepo.speichern({ id: "k1", bezeichnung: "Alltagskonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0 });
  for (let i = 0; i < ANZAHL; i++) {
    const tag = new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10);
    await sqliteLedgerRepository.speichern({
      id: `b${String(i).padStart(3, "0")}`, datum: tag, betrag: -100 - i, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", notiz: name(i),
    });
  }
}

describe("Der Kontoauszug in Seiten", () => {
  it("zeigt die neuesten zuerst, und der Knopf darunter hängt die nächste Seite an", async () => {
    await vieleBuchungen();
    const nutzer = userEvent.setup();
    rendere(<KontenScreen onNavigate={() => {}} />);

    // Die erste Seite: die jüngste Buchung ist da, die älteste noch nicht.
    await screen.findByText(name(ANZAHL - 1));
    expect(screen.getByText(name(ANZAHL - SEITE))).toBeInTheDocument();
    expect(screen.queryByText(name(ANZAHL - SEITE - 1))).toBeNull();
    expect(screen.queryByText(name(0))).toBeNull();
    // Die Zahl der Treffer gilt für das ganze Konto, nicht für das Geladene.
    expect(screen.getByText(i18n.t("konten.buchungenAnzahl", { n: ANZAHL }))).toBeInTheDocument();
    expect(screen.getByText(i18n.t("weitereLaden.stand", { geladen: SEITE, gesamt: ANZAHL }))).toBeInTheDocument();

    await nutzer.click(screen.getByRole("button", { name: i18n.t("weitereLaden.knopf") }));

    // Angehängt, nicht ersetzt: die jüngste steht weiter da, die älteste ist dazugekommen.
    await screen.findByText(name(0));
    expect(screen.getByText(name(ANZAHL - 1))).toBeInTheDocument();
    // Alles geladen: kein Knopf mehr, der nichts holen könnte.
    expect(screen.queryByRole("button", { name: i18n.t("weitereLaden.knopf") })).toBeNull();
  });

  it("findet mit der Suche auch, was noch nicht geladen ist", async () => {
    await vieleBuchungen();
    const nutzer = userEvent.setup();
    rendere(<KontenScreen onNavigate={() => {}} />);
    await screen.findByText(name(ANZAHL - 1));
    expect(screen.queryByText(name(5))).toBeNull();

    await nutzer.type(screen.getByPlaceholderText(/suche/i), name(5));

    // Die Suche fragt erst eine Viertelsekunde nach dem letzten Tastendruck, und getippt wird
    // ein ganzer Name: mit der Vorgabe von einer Sekunde blieb unter Last kein Spielraum.
    await screen.findByText(name(5), undefined, { timeout: 5000 });
    await waitFor(() => expect(screen.queryByText(name(ANZAHL - 1))).toBeNull());
    expect(screen.getByText(i18n.t("konten.buchungenAnzahl", { n: 1 }))).toBeInTheDocument();
  });

  it("sagt bei der Sammelauswahl, dass sie nur das Geladene umfasst", async () => {
    await vieleBuchungen();
    const nutzer = userEvent.setup();
    rendere(<KontenScreen onNavigate={() => {}} />);
    await screen.findByText(name(ANZAHL - 1));

    await nutzer.click(screen.getByRole("checkbox", { name: /mehrere bearbeiten/i }));
    await nutzer.click(await screen.findByRole("checkbox", { name: i18n.t("konten.sammel.alleWaehlen") }));

    expect(screen.getByText(i18n.t("konten.sammel.gewaehlt", { n: SEITE }))).toBeInTheDocument();
    expect(screen.getByText(i18n.t("konten.sammel.nurGeladene", { geladen: SEITE, gesamt: ANZAHL }))).toBeInTheDocument();
  });
});
