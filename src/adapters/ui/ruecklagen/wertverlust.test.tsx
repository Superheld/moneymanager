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
    kategorieId: "kat-hasloh", findetAb: "2024-03-01", kauf,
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
    // Zweimal: in der Legende und in der Wertzeile des vorgewählten Monats.
    await screen.findAllByText(i18n.t("ruecklagen.wertverlust.legende"));
    expect(document.querySelector("[data-zweite-linie]")).not.toBeNull();
  });

  it("legt einen Wertverlust aus drei Angaben an: Wert, Stichtag, Haltbarkeit — ohne Ziel, Frist und Beginn zu fragen", async () => {
    const nutzer = userEvent.setup();
    rendere(<RuecklagenScreen />);
    // Der Knopf steht im Seitenkopf und im leeren Zustand — der erste genügt.
    await nutzer.click((await screen.findAllByRole("button", { name: /^\+?Rücklage$/i }))[0]);
    const dialog = within(await screen.findByRole("dialog"));
    // Ohne Wahl eine Sparrate: die Kauffelder stehen nicht da.
    expect(dialog.queryByRole("textbox", { name: i18n.t("ruecklagen.wertverlust.feldNutzungsdauer") })).toBeNull();
    await nutzer.click(dialog.getByRole("radio", { name: new RegExp(`^${i18n.t("ruecklagen.art.wertverlust.titel")}`) }));

    await nutzer.type(dialog.getByLabelText(new RegExp(`^${i18n.t("ruecklagen.feldBezeichnung")}`)), "Vossberg");
    // Eine Kategorie fragt ein Wertverlust nicht (Migration 89): er steht für eine Sache.
    expect(dialog.queryByRole("button", { name: new RegExp(i18n.t("ruecklagen.kategorieWaehlen")) })).toBeNull();
    await nutzer.type(dialog.getByRole("textbox", { name: new RegExp(`^${i18n.t("ruecklagen.wertverlust.feldKaufpreis")}`) }), "900");
    // Ziel, Frist, Rate und Beginn fragt ein Wertverlust nicht — sie folgen aus den dreien.
    expect(dialog.queryByLabelText(new RegExp(`^${i18n.t("ruecklagen.feldZiel")}`))).toBeNull();
    expect(dialog.queryByText(i18n.t("ruecklagen.feldBeginn"))).toBeNull();
    // Stichtag heute: nichts ist vorher verloren, die Rücklage beginnt bei null.
    const n = new Date();
    const heute = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
    await nutzer.type(dialog.getByRole("textbox", { name: i18n.t("ruecklagen.wertverlust.feldKaufdatum") }), `${heute}{Tab}`);
    await nutzer.type(dialog.getByRole("textbox", { name: i18n.t("ruecklagen.wertverlust.feldNutzungsdauer") }), "72");
    // Vorgerechnet, bevor gespeichert ist: 900,00 über 72 Monate sind 12,50 im Monat.
    expect(dialog.getByText(/12,50/)).toBeInTheDocument();
    await nutzer.click(dialog.getByRole("button", { name: i18n.t("ruecklagen.speichern") }));

    await waitFor(async () => {
      const [r] = await sqliteRuecklagenRepository.alle();
      expect(r).toMatchObject({
        bezeichnung: "Vossberg", gruppe: "wertverlust", beginn: heute, ziel: 90000, fristMonate: 72,
        kauf: { datum: heute, preis: 90000, nutzungsdauerMonate: 72 },
      });
      expect(r.anfangsbestand).toBeUndefined();
      expect(r.kategorieId).toBeUndefined();
    });
  });

  it("sucht die Buchung des Kaufs im Dialog: sie füllt Wert und Tag und gehört danach dem Wertverlust", async () => {
    const { sqliteLedgerRepository } = await import("../../persistence/sqliteLedgerRepository");
    const { sqliteZahlungskontoRepository } = await import("../../persistence/sqliteStammdatenRepositories");
    await sqliteZahlungskontoRepository.speichern({ id: "giro", bezeichnung: "Girokonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 100000 });
    await sqliteLedgerRepository.speichern({
      id: "b-uhlen", datum: "2025-08-14", betrag: -48000, kontoId: "giro", charakter: "Aufwand", quelle: "manuell", kategorieId: "kat-hasloh",
    });
    await sqliteLedgerRepository.speichern({
      id: "b-sonst", datum: "2025-08-20", betrag: -1900, kontoId: "giro", charakter: "Aufwand", quelle: "manuell", kategorieId: "kat-hasloh",
    });
    const nutzer = userEvent.setup();
    rendere(<RuecklagenScreen />);
    await nutzer.click((await screen.findAllByRole("button", { name: /^\+?Rücklage$/i }))[0]);
    const dialog = within(await screen.findByRole("dialog"));
    await nutzer.click(dialog.getByRole("radio", { name: new RegExp(`^${i18n.t("ruecklagen.art.wertverlust.titel")}`) }));
    await nutzer.type(dialog.getByLabelText(new RegExp(`^${i18n.t("ruecklagen.feldBezeichnung")}`)), "Uhlenbrook");

    // Gesucht über den Betrag; die andere Ausgabe trifft nicht. Die Suche fragt nach einer
    // Tipppause (seit 2026-12-06 am Ort der Daten), der Treffer kommt also erst danach.
    await nutzer.type(dialog.getByRole("textbox", { name: i18n.t("ruecklagen.wertverlust.feldKaufbuchung") }), "480");
    const treffer = await dialog.findByRole("button", { name: /2025-08-14/ });
    expect(dialog.queryByRole("button", { name: /2025-08-20/ })).toBeNull();
    await nutzer.click(treffer);
    // Wert und Tag kommen aus der Buchung.
    expect(dialog.getByRole("textbox", { name: new RegExp(`^${i18n.t("ruecklagen.wertverlust.feldKaufpreis")}`) })).toHaveValue("480");
    expect(dialog.getByRole("button", { name: i18n.t("ruecklagen.wertverlust.kaufbuchungLoesen") })).toBeInTheDocument();
    await nutzer.type(dialog.getByRole("textbox", { name: i18n.t("ruecklagen.wertverlust.feldNutzungsdauer") }), "48");
    await nutzer.click(dialog.getByRole("button", { name: i18n.t("ruecklagen.speichern") }));

    await waitFor(async () => {
      const [r] = await sqliteRuecklagenRepository.alle();
      expect(r).toMatchObject({
        bezeichnung: "Uhlenbrook", gruppe: "wertverlust",
        kauf: { datum: "2025-08-14", preis: 48000, nutzungsdauerMonate: 48, buchungId: "b-uhlen" },
      });
      expect(r.kategorieId).toBeUndefined();
    });
  });

  it("lässt die Kategorie eines Wertverlusts von vorher stehen, bis jemand sie löst", async () => {
    const nutzer = userEvent.setup();
    await mitRuecklage({ datum: "2024-03-15", preis: 120000, nutzungsdauerMonate: 60 });
    await nutzer.click(screen.getByRole("button", { name: i18n.t("ruecklagen.bearbeiten") }));
    const dialog = within(await screen.findByRole("dialog"));
    // Kein Kategoriefeld, aber die Auskunft, dass sie noch dranhängt.
    expect(dialog.queryByRole("button", { name: new RegExp(i18n.t("ruecklagen.kategorieWaehlen")) })).toBeNull();
    expect(dialog.getByText(new RegExp("Hasloh"))).toBeInTheDocument();
    await nutzer.click(dialog.getByRole("button", { name: i18n.t("ruecklagen.speichern") }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await sqliteRuecklagenRepository.alle())[0].kategorieId).toBe("kat-hasloh");

    await nutzer.click(await screen.findByRole("button", { name: i18n.t("ruecklagen.bearbeiten") }));
    const wieder = within(await screen.findByRole("dialog"));
    await nutzer.click(wieder.getByRole("button", { name: i18n.t("ruecklagen.wertverlust.kategorieLoesen") }));
    await nutzer.click(wieder.getByRole("button", { name: i18n.t("ruecklagen.speichern") }));
    await waitFor(async () => expect((await sqliteRuecklagenRepository.alle())[0].kategorieId).toBeUndefined());
  });

  it("wird im Dialog eingetragen und landet im Schema", async () => {
    const nutzer = userEvent.setup();
    await mitRuecklage();
    await nutzer.click(screen.getByRole("button", { name: i18n.t("ruecklagen.bearbeiten") }));
    const dialog = within(await screen.findByRole("dialog"));
    // Die Art wählen — erst dann stehen die Kauffelder da.
    await nutzer.click(dialog.getByRole("radio", { name: new RegExp(`^${i18n.t("ruecklagen.art.wertverlust.titel")}`) }));
    const datum = dialog.getByRole("textbox", { name: i18n.t("ruecklagen.wertverlust.feldKaufdatum") });
    // Mit Tab verlassen: Enter übernähme auch, löste im Dialog aber schon das Speichern
    // aus — und das Formular ist hier noch nicht fertig.
    await nutzer.type(datum, "2024-03-15{Tab}");
    await nutzer.type(dialog.getByRole("textbox", { name: new RegExp(`^${i18n.t("ruecklagen.wertverlust.feldKaufpreis")}`) }), "1200");
    await nutzer.type(dialog.getByRole("textbox", { name: i18n.t("ruecklagen.wertverlust.feldNutzungsdauer") }), "60");
    await nutzer.click(dialog.getByRole("button", { name: i18n.t("ruecklagen.speichern") }));
    await waitFor(async () => {
      const [r] = await sqliteRuecklagenRepository.alle();
      expect(r.kauf).toEqual({ datum: "2024-03-15", preis: 120000, nutzungsdauerMonate: 60 });
      expect(r.gruppe).toBe("wertverlust");
      // Der Beginn bleibt; Ziel und Frist folgen jetzt dem Wert und der Haltbarkeit. Der
      // Stichtag liegt nach dem Beginn: vorher ist nichts verloren, kein Anfangsbestand.
      expect(r).toMatchObject({ ziel: 120000, fristMonate: 60, beginn: "2024-03-01" });
      expect(r.anfangsbestand).toBeUndefined();
    });
  });
});
