/** @vitest-environment jsdom */
// Der Wertverlust neben einer Rücklage (Migration 82): eintragen im Dialog, anzeigen in der
// Liste und als zweite Linie im Verlauf. Nur Anzeige — der Stand bleibt, was er ist.
//
// Gesucht über i18n-Schlüssel und selbst angelegte Namen; alle Werte erfunden.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));

import { frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import i18n from "../../../i18n/i18n";
import { RuecklagenScreen } from "./RuecklagenScreen";
import { sqliteRuecklagenRepository } from "../../persistence/sqliteRuecklagenRepository";
import { sqliteKategorieRepository } from "../../persistence/sqliteStammdatenRepositories";

let db: Database;
beforeAll(sqlLaden);
beforeEach(async () => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  await sqliteKategorieRepository.speichern({ id: "kat-hasloh", name: "Hasloh", defaultCharakter: "Aufwand" });
});

/** Der Teil eines Textes vor seinem Platzhalter — die Zahl daneben hängt an Tag und Sprache. */
const vor = (schluessel: string) => i18n.t(schluessel, { betrag: "§" }).split("§")[0];

async function mitRuecklage(kauf?: { datum: string; preis: number; nutzungsdauerMonate: number }) {
  await sqliteRuecklagenRepository.speichern({
    id: "rue-ostmann", bezeichnung: "Ostmann", beginn: "2024-03-01", ziel: 60000, fristMonate: 120,
    kategorieId: "kat-hasloh", art: "abschliessend", findetAb: "2024-03-01", kauf,
    // Die Art ist gewählt, nicht aus den Kaufangaben abgeleitet (Migration 87).
    gruppe: kauf ? "wertverlust" : "sparrate",
  });
  rendere(<RuecklagenScreen />);
  await waitFor(() => expect(document.body.textContent).toMatch("Ostmann"));
}

describe("Wertverlust neben einer Rücklage", () => {
  it("steht klein neben dem Stand, mit dem, was fehlt — der Stand bleibt die Zahl der Zeile", async () => {
    // Lange vor dem Beginn gekauft und längst abgeschrieben: der Wertverlust ist der ganze
    // Kaufpreis, gleich an welchem Tag der Test läuft.
    await mitRuecklage({ datum: "2015-01-10", preis: 120000, nutzungsdauerMonate: 60 });
    const text = document.body.textContent ?? "";
    expect(text).toContain(`${vor("ruecklagen.wertverlust.bisHeute")}1.200,00`);
    expect(text).toContain(vor("ruecklagen.wertverlust.fehlt"));
    expect(screen.getByTitle(i18n.t("ruecklagen.standHeute"))).toBeInTheDocument();
  });

  it("steht ohne Kauf und Nutzungsdauer nicht da", async () => {
    await mitRuecklage();
    expect(document.body.textContent).not.toContain(vor("ruecklagen.wertverlust.bisHeute"));
  });

  /** Die Karte einer Gruppe — der Titel sitzt drei Ebenen unter ihrer Fläche. */
  const gruppe = (g: string) => screen.getByText(i18n.t(`ruecklagen.gruppe.${g}.titel`)).parentElement!.parentElement!.parentElement as HTMLElement;

  it("steht mit Kaufangaben unter den Wertverlusten, mit dem Balken gegen den Kaufpreis und dem, was ein Verkauf bringen müsste", async () => {
    await mitRuecklage({ datum: "2015-01-10", preis: 120000, nutzungsdauerMonate: 60 });
    const karte = gruppe("wertverlust");
    expect(karte.textContent).toContain("Ostmann");
    expect(gruppe("sparrate").textContent).not.toContain("Ostmann");
    // Der Balken misst am Kaufpreis, nicht am Ziel der Rücklage.
    expect(within(karte).getByRole("meter", { name: i18n.t("ruecklagen.wertverlust.balken") })).toBeInTheDocument();
    expect(karte.textContent).toContain(i18n.t("ruecklagen.wertverlust.vonKaufpreis", { betrag: "1.200,00\u00a0€" }));
    expect(karte.textContent).toContain(vor("ruecklagen.wertverlust.verkaufNoetig"));
    // Die Sorte sagt hier nichts — ein Wertverlust wird immer abgeschlossen.
    expect(within(karte).queryByText(i18n.t("ruecklagen.sorte.abschliessend"))).toBeNull();
  });

  it("steht ohne Kaufangaben unter den Sparraten, mit dem Stand der letzten Monate als Linie", async () => {
    await mitRuecklage();
    const karte = gruppe("sparrate");
    expect(karte.textContent).toContain("Ostmann");
    expect(within(karte).getByRole("img", { name: /\d+/ })).toBeInTheDocument();
    expect(gruppe("wertverlust").textContent).toContain(i18n.t("ruecklagen.gruppe.wertverlust.leer"));
  });

  it("zeichnet im Verlauf eine zweite Linie mit eigenem Namen in der Legende", async () => {
    const nutzer = userEvent.setup();
    await mitRuecklage({ datum: "2015-01-10", preis: 120000, nutzungsdauerMonate: 60 });
    await nutzer.click(screen.getByRole("button", { name: i18n.t("ruecklagen.verlaufAuf", { name: "Ostmann" }) }));
    await screen.findByText(i18n.t("ruecklagen.wertverlust.legende"));
    expect(document.querySelector("[data-zweite-linie]")).not.toBeNull();
  });

  it("legt einen Wertverlust neu an: Ziel und Frist folgen Kaufpreis und Nutzungsdauer", async () => {
    const nutzer = userEvent.setup();
    rendere(<RuecklagenScreen />);
    // Der Knopf steht im Seitenkopf und im leeren Zustand — der erste genügt.
    await nutzer.click((await screen.findAllByRole("button", { name: /^\+?Rücklage$/i }))[0]);
    const dialog = within(await screen.findByRole("dialog"));
    // Ohne Wahl eine Sparrate: die Kauffelder stehen nicht da.
    expect(dialog.queryByRole("textbox", { name: i18n.t("ruecklagen.wertverlust.feldNutzungsdauer") })).toBeNull();
    await nutzer.click(dialog.getByRole("radio", { name: new RegExp(`^${i18n.t("ruecklagen.art.wertverlust.titel")}`) }));
    // Die Sorte steht bei einem Wertverlust nicht zur Wahl — er wird abgeschlossen.
    expect(dialog.queryByText(i18n.t("ruecklagen.feldSorte"))).toBeNull();

    await nutzer.type(dialog.getByLabelText(new RegExp(`^${i18n.t("ruecklagen.feldBezeichnung")}`)), "Vossberg");
    await nutzer.click(dialog.getByRole("button", { name: new RegExp(i18n.t("ruecklagen.kategorieWaehlen")) }));
    await nutzer.click(await screen.findByRole("button", { name: /Hasloh/ }));
    await nutzer.type(dialog.getByRole("textbox", { name: new RegExp(`^${i18n.t("ruecklagen.wertverlust.feldKaufpreis")}`) }), "900");
    await nutzer.type(dialog.getByRole("textbox", { name: i18n.t("ruecklagen.wertverlust.feldKaufdatum") }), "2025-02-01{Enter}");
    await nutzer.type(dialog.getByRole("textbox", { name: i18n.t("ruecklagen.wertverlust.feldNutzungsdauer") }), "72");
    await nutzer.click(dialog.getByRole("button", { name: i18n.t("ruecklagen.speichern") }));

    await waitFor(async () => {
      const [r] = await sqliteRuecklagenRepository.alle();
      expect(r).toMatchObject({
        bezeichnung: "Vossberg", gruppe: "wertverlust", art: "abschliessend", ziel: 90000, fristMonate: 72,
        kauf: { datum: "2025-02-01", preis: 90000, nutzungsdauerMonate: 72 },
      });
    });
  });

  it("wird im Dialog eingetragen und landet im Schema", async () => {
    const nutzer = userEvent.setup();
    await mitRuecklage();
    await nutzer.click(screen.getByRole("button", { name: i18n.t("ruecklagen.bearbeiten") }));
    const dialog = within(await screen.findByRole("dialog"));
    // Die Art wählen — erst dann stehen die Kauffelder da.
    await nutzer.click(dialog.getByRole("radio", { name: new RegExp(`^${i18n.t("ruecklagen.art.wertverlust.titel")}`) }));
    const datum = dialog.getByRole("textbox", { name: i18n.t("ruecklagen.wertverlust.feldKaufdatum") });
    await nutzer.type(datum, "2024-03-15{Enter}");
    await nutzer.type(dialog.getByRole("textbox", { name: new RegExp(`^${i18n.t("ruecklagen.wertverlust.feldKaufpreis")}`) }), "1200");
    await nutzer.type(dialog.getByRole("textbox", { name: i18n.t("ruecklagen.wertverlust.feldNutzungsdauer") }), "60");
    await nutzer.click(dialog.getByRole("button", { name: i18n.t("ruecklagen.speichern") }));
    await waitFor(async () => {
      const [r] = await sqliteRuecklagenRepository.alle();
      expect(r.kauf).toEqual({ datum: "2024-03-15", preis: 120000, nutzungsdauerMonate: 60 });
      expect(r.gruppe).toBe("wertverlust");
      // Ziel und Beginn bleiben, wie sie waren.
      expect(r).toMatchObject({ ziel: 60000, fristMonate: 120, beginn: "2024-03-01" });
    });
  });
});
