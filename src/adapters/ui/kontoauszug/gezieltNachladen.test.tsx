/** @vitest-environment jsdom */
// Der Kontoauszug lädt nach einer Änderung nur, was sie betrifft (seit Leitung 9), und der
// Buchungsdialog schreibt je Handlung genau einmal.
//
// Gezählt wird an den Aufrufen der Tür: `dienstzugang` schlägt jeden Namen beim Aufruf in
// `dienste` nach, ein Spion dort sieht also jeden Aufruf des Bildschirms. Im Server-Betrieb
// ist jeder davon ein Weg über die Leitung — genau das, was hier nicht doppelt geschehen soll.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));

// Die echten Dienste, je Name mit einem Spion darum. `buchungBearbeiten` braucht etwas Zeit,
// wie über die Leitung: sonst wäre der Dialog zu, bevor der zweite Klick ankommt, und der
// Test bewiese nichts über die Sperre.
vi.mock("../../dienste", async (importOriginal) => {
  const echt = await importOriginal<typeof import("../../dienste")>();
  return {
    ...echt,
    konten: vi.fn(echt.konten),
    kontoauszug: vi.fn(echt.kontoauszug),
    kontoauszugzeilen: vi.fn(echt.kontoauszugzeilen),
    kontobelegung: vi.fn(echt.kontobelegung),
    buchungsdetail: vi.fn(echt.buchungsdetail),
    pruefmarkerSetzen: vi.fn(echt.pruefmarkerSetzen),
    buchungBearbeiten: vi.fn(async (...a: Parameters<typeof echt.buchungBearbeiten>) => {
      await new Promise((r) => setTimeout(r, 80));
      return echt.buchungBearbeiten(...a);
    }),
  };
});

import { frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import i18n from "../../../i18n/i18n";
import * as dienste from "../../dienste";
import { KontenScreen } from "./KontenScreen";
import { sqliteZahlungskontoRepository as kontoRepo } from "../../persistence/sqliteStammdatenRepositories";
import { sqliteLedgerRepository } from "../../persistence/sqliteLedgerRepository";

let db: Database;
beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  vi.clearAllMocks();
});

const gezaehlt = (f: unknown) => (f as ReturnType<typeof vi.fn>).mock.calls.length;

/** Ein Konto mit drei Buchungen; die mittlere ist zum Ansehen markiert. */
async function konto() {
  await kontoRepo.speichern({ id: "k1", bezeichnung: "Alltagskonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0 });
  const zeilen = [
    { id: "b1", datum: "2025-03-01", notiz: "Vibora", zuPruefen: undefined },
    { id: "b2", datum: "2025-03-02", notiz: "Ohlert", zuPruefen: true },
    { id: "b3", datum: "2025-03-03", notiz: "Brunnmeier", zuPruefen: undefined },
  ];
  for (const z of zeilen) {
    await sqliteLedgerRepository.speichern({
      id: z.id, datum: z.datum, betrag: -2500, kontoId: "k1", charakter: "Aufwand", quelle: "manuell",
      notiz: z.notiz, ...(z.zuPruefen ? { zuPruefen: true } : {}),
    });
  }
}

describe("Der Prüf-Marker ersetzt nur seine Zeile", () => {
  it("aus der Pille: weder Kontoliste noch Seite werden neu geholt", async () => {
    await konto();
    const nutzer = userEvent.setup();
    rendere(<KontenScreen onNavigate={() => {}} />);
    const pille = await screen.findByRole("button", { name: i18n.t("konten.pruefenWeg") });
    await waitFor(() => expect(gezaehlt(dienste.kontoauszug)).toBeGreaterThan(0));
    const vorher = { konten: gezaehlt(dienste.konten), auszug: gezaehlt(dienste.kontoauszug), belegung: gezaehlt(dienste.kontobelegung) };

    await nutzer.click(pille);

    // Die Pille ist weg, weil die Zeile ersetzt wurde — nicht, weil alles neu kam.
    await waitFor(() => expect(screen.queryByRole("button", { name: i18n.t("konten.pruefenWeg") })).toBeNull());
    expect(dienste.pruefmarkerSetzen).toHaveBeenCalledTimes(1);
    expect(dienste.kontoauszugzeilen).toHaveBeenCalledTimes(1);
    expect(dienste.kontoauszugzeilen).toHaveBeenCalledWith("k1", ["b2"], expect.any(String));
    expect(gezaehlt(dienste.konten)).toBe(vorher.konten);
    expect(gezaehlt(dienste.kontoauszug)).toBe(vorher.auszug);
    expect(gezaehlt(dienste.kontobelegung)).toBe(vorher.belegung);
    // Die übrigen Zeilen stehen weiter da.
    expect(screen.getByText("Vibora")).toBeInTheDocument();
    expect(screen.getByText("Brunnmeier")).toBeInTheDocument();
  });

  it("aus dem Dialog: ebenso, und der Dialog fragt seine Sicht nicht neu", async () => {
    await konto();
    const nutzer = userEvent.setup();
    rendere(<KontenScreen onNavigate={() => {}} />);
    await nutzer.click(await screen.findByText("Ohlert"));
    const dialog = await screen.findByRole("dialog");
    const kaestchen = await within(dialog).findByRole("checkbox", { name: i18n.t("konten.pillPruefen") });
    await waitFor(() => expect(kaestchen).toBeChecked());
    const vorher = { konten: gezaehlt(dienste.konten), auszug: gezaehlt(dienste.kontoauszug), detail: gezaehlt(dienste.buchungsdetail) };

    await nutzer.click(kaestchen);

    await waitFor(() => expect(kaestchen).not.toBeChecked());
    await waitFor(() => expect(dienste.kontoauszugzeilen).toHaveBeenCalledTimes(1));
    expect(gezaehlt(dienste.konten)).toBe(vorher.konten);
    expect(gezaehlt(dienste.kontoauszug)).toBe(vorher.auszug);
    expect(gezaehlt(dienste.buchungsdetail)).toBe(vorher.detail);
  });
});

describe("Der Buchungsdialog speichert einmal", () => {
  it("ein Doppelklick auf Speichern schreibt einmal und lädt den Bildschirm einmal", async () => {
    await konto();
    const nutzer = userEvent.setup();
    rendere(<KontenScreen onNavigate={() => {}} />);
    await nutzer.click(await screen.findByText("Vibora"));
    const dialog = await screen.findByRole("dialog");
    const speichern = within(dialog).getByRole("button", { name: i18n.t("konten.speichern") });
    await waitFor(() => expect(gezaehlt(dienste.buchungsdetail)).toBeGreaterThan(0));
    const vorher = { konten: gezaehlt(dienste.konten), auszug: gezaehlt(dienste.kontoauszug), detail: gezaehlt(dienste.buchungsdetail) };

    await nutzer.dblClick(speichern);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(dienste.buchungBearbeiten).toHaveBeenCalledTimes(1);
    // Danach EINMAL neu: die Notiz ist der Name der Zeile, die Suche liest ihn — voll neu.
    expect(gezaehlt(dienste.konten)).toBe(vorher.konten + 1);
    expect(gezaehlt(dienste.kontoauszug)).toBe(vorher.auszug + 1);
    // Der Dialog schliesst: seine eigene Sicht neu zu holen, sähe niemand mehr.
    expect(gezaehlt(dienste.buchungsdetail)).toBe(vorher.detail);
  });
});
