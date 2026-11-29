/** @vitest-environment jsdom */
// Die Kontenauswahl eines Bereichs: sie schreibt die Kontoklasse und sagt vorher, was
// sich dadurch ändert.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";
import i18n from "../../../i18n/i18n";
import { frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { sqliteZahlungskontoRepository } from "../../persistence/sqliteStammdatenRepositories";
import { KontenAuswahl } from "./KontenAuswahl";


const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));

let db: Database;
beforeAll(sqlLaden);
beforeEach(async () => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  await sqliteZahlungskontoRepository.speichern({ id: "a", bezeichnung: "Konto Ellwang", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0 });
  await sqliteZahlungskontoRepository.speichern({ id: "b", bezeichnung: "Konto Morbach", typ: "Tagesgeld", klasse: "ruecklage", inhaberIds: [], saldo: 0 });
});

describe("KontenAuswahl", () => {
  it("zeigt, wozu ein Konto bisher gehört, und schreibt beim Speichern die Klasse", async () => {
    const geaendert = vi.fn();
    rendere(<KontenAuswahl bereich="ruecklage" onGeaendert={geaendert} />);
    await userEvent.click(await screen.findByRole("button", { name: i18n.t("kontenauswahl.knopf.ruecklage") }));

    const ellwang = await screen.findByRole("checkbox", { name: /Konto Ellwang/ });
    expect(ellwang).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Konto Morbach/ })).toBeChecked();

    // Der Haken sagt sofort, was er bewirkt: das Konto verlässt die Liquidität.
    await userEvent.click(ellwang);
    expect(document.body.textContent).toContain(i18n.t("kontenauswahl.danach", { klasse: i18n.t("einstellungen.konto.klasse.ruecklage") }));

    await userEvent.click(screen.getByRole("button", { name: i18n.t("kontenauswahl.speichern") }));
    await waitFor(() => expect(geaendert).toHaveBeenCalled());
    const konten = await sqliteZahlungskontoRepository.alle();
    expect(konten.find((k) => k.id === "a")?.klasse).toBe("ruecklage");
    expect(konten.find((k) => k.id === "b")?.klasse).toBe("ruecklage");
  });

  it("ändert nichts, wenn man abbricht", async () => {
    rendere(<KontenAuswahl bereich="ruecklage" onGeaendert={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: i18n.t("kontenauswahl.knopf.ruecklage") }));
    await userEvent.click(await screen.findByRole("checkbox", { name: /Konto Morbach/ }));
    await userEvent.click(screen.getByRole("button", { name: i18n.t("kontenauswahl.abbrechen") }));
    expect((await sqliteZahlungskontoRepository.alle()).find((k) => k.id === "b")?.klasse).toBe("ruecklage");
  });
});
