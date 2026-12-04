/** @vitest-environment jsdom */
// Budgets-Screen — Integrationstest von der Oberfläche bis ins Schema.
//
// `getDb` zeigt auf eine frische In-Memory-SQLite; alles dazwischen (Repositories,
// Use-Cases, Kern) läuft echt. Ein falsches Spalten-Mapping fällt hier deshalb genauso
// auf wie eine kaputte Anzeige.
//
// Seit Migration 81 ist ein Budget nur noch monatlich; das frühere aufbauende ist eine
// Rücklage, die weiterläuft, und ihre Tests stehen bei den Rücklagen.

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

import { klickbareZeile, auswahlWaehlen, frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { BudgetsScreen } from "./BudgetsScreen";
import { sqliteBudgetRepository } from "../../persistence/sqliteBudgetRepository";
import { sqliteLedgerRepository } from "../../persistence/sqliteLedgerRepository";
import { sqliteRuecklagenRepository } from "../../persistence/sqliteRuecklagenRepository";
import { sqliteVertragRepository } from "../../persistence/sqliteVertragRepository";
import { sqliteVertragszuordnungRepository } from "../../persistence/sqliteVertragZuordnungRepositories";
import { sqliteUmsatzRepository } from "../../persistence/sqliteImportRepositories";
import {
  sqliteKategorieRepository,
  sqliteZahlungskontoRepository,
} from "../../persistence/sqliteStammdatenRepositories";

let db: Database;

beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
});

async function stammdatenBasis() {
  await sqliteZahlungskontoRepository.speichern({
    id: "k1", bezeichnung: "Girokonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 250000,
  });
  await sqliteZahlungskontoRepository.speichern({
    id: "k2", bezeichnung: "Tagesgeldkonto", typ: "Tagesgeld", klasse: "liquide", inhaberIds: [], saldo: 500000,
  });
}


/**
 * Ein Monat relativ zum laufenden, als „YYYY-MM". Die Screens lesen die Uhr selbst; ein
 * fester Monat im Test wäre nach dem nächsten Monatswechsel eine andere Aussage.
 */
function monatVersetzt(n: number): string {
  const jetzt = new Date();
  const d = new Date(jetzt.getFullYear(), jetzt.getMonth() + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

describe("BudgetsScreen", () => {
  it("zeigt im Leerzustand keine leeren Kennzahlen", async () => {
    rendere(<BudgetsScreen />);
    expect((await screen.findAllByText("Budgets")).length).toBeGreaterThan(0);
    await waitFor(() => expect(document.body.textContent).toMatch(/Noch keine Budgets/));
    // Leere Kacheln (0,00 € überall) sähen aus wie ein Datenfehler.
    expect(document.body.textContent).not.toMatch(/Auslastung/);
  });

  /**
   * Seit 2026-11-30 steht, was weiterläuft, wieder hier — als Budget mit Übertrag.
   * Gespeichert bleibt es eine Rücklage (Sorte `fortlaufend`, Migration 81).
   */
  it("führt ein Budget mit Übertrag neben dem monatlichen", async () => {
    await stammdatenBasis();
    await sqliteKategorieRepository.speichern({ id: "kat1", name: "Lebensmittel", defaultCharakter: "Aufwand" });
    await sqliteKategorieRepository.speichern({ id: "kat2", name: "Urlaubskasse", defaultCharakter: "Aufwand" });
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "kat1", kontoId: "k1", betraege: [{ abMonat: "2026-01", betrag: 40000 }], art: "monatlich", start: "2026-01-01",
    });
    await sqliteBudgetRepository.speichern({
      id: "b2", kategorieId: "kat2", kontoId: "k2", betraege: [{ abMonat: "2026-01", betrag: 10000 }], art: "uebertrag", start: "2026-01-01",
    });

    rendere(<BudgetsScreen />);
    expect(await screen.findByText(/Lebensmittel/)).toBeInTheDocument();
    await waitFor(() => expect(document.body.textContent).toMatch(/400,00/));
    // Die Zeile heisst Budget, trägt die Marke und rechnet mit Übertrag statt Rahmen.
    // Der Name steht zweimal da: in der Liste und darunter in „Wo das Geld der Budgets
    // liegt". Die Liste kommt zuerst.
    const zeile = screen.getAllByText("Urlaubskasse")[0].closest("[role=row]")!;
    expect(zeile.textContent).toContain(i18n.t("budgets.liste.uebertragMarke"));
    expect(zeile.textContent).not.toContain(i18n.t("ruecklagen.ruecklage"));
    expect(zeile.textContent).not.toMatch(/Rahmen/);
    expect(zeile.textContent).toMatch(/100,00/);
    // Bearbeiten und Löschen gibt es an beiden Zeilen — es sind zwei Budgets.
    expect(screen.getAllByRole("button", { name: i18n.t("budgets.bearbeiten") })).toHaveLength(2);
    // Das alte Wort kommt nicht zurück.
    expect(document.body.textContent).not.toMatch(/aufbauend/i);
  });

  it("zieht ein eingebettetes Budget NICHT vom Dach ab — das Dach gilt für alles andere", async () => {
    await stammdatenBasis();
    await sqliteKategorieRepository.speichern({ id: "frei", name: "Freizeit", defaultCharakter: "Aufwand" });
    await sqliteKategorieRepository.speichern({ id: "urlaub", name: "Urlaub", elternId: "frei", defaultCharakter: "Aufwand" });
    await sqliteBudgetRepository.speichern({
      id: "dach", kategorieId: "frei", kontoId: "k1", betraege: [{ abMonat: "2026-01", betrag: 20000 }], art: "monatlich", start: "2026-01-01",
    });
    // Ein Budget mit Übertrag darunter.
    await sqliteBudgetRepository.speichern({
      id: "kind", kategorieId: "urlaub", kontoId: "k2", betraege: [{ abMonat: "2026-01", betrag: 8000 }], art: "uebertrag", start: "2026-01-01",
    });

    rendere(<BudgetsScreen />);
    await screen.findByText("Freizeit");
    // Das Dach behält seine 200,00 — die 80,00 des Kindes sind ein eigener Topf.
    await waitFor(() => expect(document.body.textContent).toMatch(/200,00/));
    expect(document.body.textContent).not.toMatch(/120,00/);
    // Das Dach sagt, was es NICHT trägt, und die Kategorie darunter, wer sie stattdessen
    // trägt. Ohne beides wäre der Verbrauch des Dachs kleiner als die Ausgaben seiner
    // Kategorie, und nichts sagte warum.
    const dach = screen.getByText("Freizeit").closest("[role=row]")!;
    expect(dach.textContent).toContain(i18n.t("budgets.liste.ohne", { namen: "Urlaub" }));
    // Die Liste zuerst — der Name steht auch in der Karte darunter, wo sein Geld liegt.
    const kind = screen.getAllByText("Urlaub")[0].closest("[role=row]")!;
    expect(kind.textContent).toContain(i18n.t("budgets.liste.uebertragMarke"));
  });

  it("zählt gebuchte Ausgaben als Verbrauch gegen das Budget", async () => {
    await stammdatenBasis();
    await sqliteKategorieRepository.speichern({ id: "kat1", name: "Lebensmittel", defaultCharakter: "Aufwand" });
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "kat1", kontoId: "k1", betraege: [{ abMonat: "2026-01", betrag: 40000 }], art: "monatlich", start: "2026-01-01",
    });
    const heute = new Date();
    const imMonat = `${heute.getFullYear()}-${String(heute.getMonth() + 1).padStart(2, "0")}-05`;
    await sqliteLedgerRepository.speichern({
      id: "i1", datum: imMonat, betrag: -15000, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1",
    });

    rendere(<BudgetsScreen />);
    await screen.findByText(/Lebensmittel/);
    // 400,00 Rahmen − 150,00 verbraucht = 250,00 Rest.
    await waitFor(() => expect(document.body.textContent).toMatch(/250,00/));
  });

  /**
   * Eine Erstattung senkt den Verbrauch in dem Monat, in dem sie ankam. Bis 2026-12-04
   * sah man davon nur den Nettowert: der Balken war kürzer, und kürzer heisst auch
   * „wenig ausgegeben".
   */
  it("zeigt an der Zeile, was im Monat zurückkam — als Stück im Balken und als Text", async () => {
    await stammdatenBasis();
    await sqliteKategorieRepository.speichern({ id: "kat1", name: "Lebensmittel", defaultCharakter: "Aufwand" });
    await sqliteKategorieRepository.speichern({ id: "kat2", name: "Drogerie", defaultCharakter: "Aufwand" });
    for (const [id, kategorieId] of [["b1", "kat1"], ["b2", "kat2"]] as const) {
      await sqliteBudgetRepository.speichern({
        id, kategorieId, kontoId: "k1", betraege: [{ abMonat: "2026-01", betrag: 40000 }], art: "monatlich", start: "2026-01-01",
      });
    }
    const tag = (t: string) => `${monatVersetzt(0)}-${t}`;
    await sqliteLedgerRepository.speichern({ id: "i1", datum: tag("03"), betrag: -15000, kontoId: "k1", charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1" });
    await sqliteLedgerRepository.speichern({ id: "i2", datum: tag("04"), betrag: 6000, kontoId: "k1", charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1" });
    await sqliteLedgerRepository.speichern({ id: "i3", datum: tag("05"), betrag: -2000, kontoId: "k1", charakter: "Aufwand", quelle: "manuell", kategorieId: "kat2" });

    rendere(<BudgetsScreen />);
    const mit = (await screen.findByText("Lebensmittel")).closest("[role=row]") as HTMLElement;
    const text = mit.querySelector("[data-zurueck-text]")!;
    expect(text.textContent).toContain(i18n.t("budgets.davonZurueck", { betrag: "" }).trim());
    expect(text.textContent).toContain("60,00");
    // Netto 90,00 von 400,00: der Rest zählt die Erstattung mit, und der Betrag steht ohne Vorzeichen.
    expect(mit.textContent).toMatch(/310,00/);
    expect(text.textContent).not.toMatch(/[−-]/);
    expect(mit.querySelector("[data-zurueck]")).not.toBeNull();

    // Ohne Erstattung bleibt die Zeile, wie sie war.
    const ohne = screen.getByText("Drogerie").closest("[role=row]") as HTMLElement;
    expect(ohne.querySelector("[data-zurueck-text]")).toBeNull();
    expect(ohne.querySelector("[data-zurueck]")).toBeNull();
  });

  it("wechselt bei negativem Verbrauch das Wort der Kennzahl und zeigt keine negative Auslastung", async () => {
    await stammdatenBasis();
    await sqliteKategorieRepository.speichern({ id: "kat1", name: "Lebensmittel", defaultCharakter: "Aufwand" });
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "kat1", kontoId: "k1", betraege: [{ abMonat: "2026-01", betrag: 40000 }], art: "monatlich", start: "2026-01-01",
    });
    // Nur die Erstattung liegt in diesem Monat — der Kauf war davor.
    await sqliteLedgerRepository.speichern({ id: "i1", datum: `${monatVersetzt(-1)}-20`, betrag: -7000, kontoId: "k1", charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1" });
    await sqliteLedgerRepository.speichern({ id: "i2", datum: `${monatVersetzt(0)}-02`, betrag: 7000, kontoId: "k1", charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1" });

    rendere(<BudgetsScreen />);
    const kennzahl = (await screen.findByText(i18n.t("budgets.kpiZurueck"))).parentElement as HTMLElement;
    expect(kennzahl.textContent).toContain("70,00");
    expect(kennzahl.textContent).not.toMatch(/[−-]/);
    expect(screen.queryByText(i18n.t("budgets.kpiVerbraucht"))).toBeNull();
    const auslastung = screen.getByText(i18n.t("budgets.kpiAuslastung")).parentElement as HTMLElement;
    expect(auslastung.textContent).toMatch(/0\s*%/);
    expect(auslastung.textContent).not.toMatch(/[−-]/);
    // Die Zeile: leere Füllung, nur das grüne Stück.
    const zeile = screen.getByText("Lebensmittel").closest("[role=row]") as HTMLElement;
    expect(zeile.querySelector("[data-zurueck]")).not.toBeNull();
    expect(zeile.querySelector("[data-zurueck-text]")!.textContent).toContain("70,00");
  });

  it("nennt die Erstattung auch in der Monatszeile des Verlaufs", async () => {
    await stammdatenBasis();
    await sqliteKategorieRepository.speichern({ id: "kat1", name: "Lebensmittel", defaultCharakter: "Aufwand" });
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "kat1", kontoId: "k1", betraege: [{ abMonat: "2026-01", betrag: 40000 }], art: "monatlich", start: "2026-01-01",
    });
    await sqliteLedgerRepository.speichern({ id: "i1", datum: `${monatVersetzt(0)}-03`, betrag: -12000, kontoId: "k1", charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1" });
    await sqliteLedgerRepository.speichern({ id: "i2", datum: `${monatVersetzt(0)}-04`, betrag: 4500, kontoId: "k1", charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1" });

    const nutzer = userEvent.setup();
    rendere(<BudgetsScreen />);
    await screen.findByText("Lebensmittel");
    // Vor dem Aufklappen steht der Text einmal da: an der Zeile der Liste.
    await waitFor(() => expect(document.querySelectorAll("[data-zurueck-text]")).toHaveLength(1));
    await nutzer.click(await klickbareZeile("Lebensmittel"));
    await screen.findByText(i18n.t("budgets.verlaufTitel", { name: "Lebensmittel" }));
    // Danach ein zweites Mal: in der Monatszeile des Verlaufs.
    await waitFor(() => expect(document.querySelectorAll("[data-zurueck-text]")).toHaveLength(2));
    for (const e of document.querySelectorAll("[data-zurueck-text]")) expect(e.textContent).toContain("45,00");
  });

  /**
   * Eine Budgetübersicht, keine Kategorienübersicht: an jeder Zeile steht nur, was gegen
   * ein Budget zählt oder zählen würde. Bis 2026-12-01 stand die ganze Ausgabe da, mit
   * „davon Vertrag" darunter und der Rücklage als Träger.
   */
  it("zeigt je Kategorie nur, was gegen ein Budget zählt — ohne Vertrag, ohne Rücklage", async () => {
    await stammdatenBasis();
    await sqliteKategorieRepository.speichern({ id: "frei", name: "Freizeit", defaultCharakter: "Aufwand" });
    await sqliteKategorieRepository.speichern({ id: "sport", name: "Sport", elternId: "frei", defaultCharakter: "Aufwand" });
    await sqliteKategorieRepository.speichern({ id: "reise", name: "Reisen", elternId: "frei", defaultCharakter: "Aufwand" });
    await sqliteKategorieRepository.speichern({ id: "haus", name: "Haushalt", defaultCharakter: "Aufwand" });
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "frei", kontoId: "k1", betraege: [{ abMonat: "2026-01", betrag: 30000 }], art: "monatlich", start: "2026-01-01",
    });
    await sqliteRuecklagenRepository.speichern({
      id: "r1", bezeichnung: "Velmarun", kategorieId: "reise", beginn: "2026-01-01", findetAb: "2026-01-01",
      raten: [{ abMonat: "2026-01", betrag: 5000 }],
    });
    await sqliteVertragRepository.speichern({
      id: "v1", anbieter: "Ohlert", beginn: "2026-01-01",
      verlaengerung: "automatisch", verlaengerungMonate: 1, mindestlaufzeitMonate: 1, kuendigungsfristMonate: 1,
    });
    const tag = (t: string) => `${monatVersetzt(0)}-${t}`;
    const ausgabe = (id: string, kategorieId: string, betrag: number) =>
      sqliteLedgerRepository.speichern({ id, datum: tag("03"), betrag, kontoId: "k1", charakter: "Aufwand", quelle: "manuell", kategorieId });
    await ausgabe("frei-1", "sport", -4700);
    await ausgabe("rate-1", "sport", -3100);
    await ausgabe("reise-1", "reise", -52300);
    await ausgabe("haus-1", "haus", -1900);
    await ausgabe("rate-2", "haus", -6600);
    await sqliteVertragszuordnungRepository.speichern({ istbuchungId: "rate-1", vertragId: "v1", herkunft: "manuell" });
    await sqliteVertragszuordnungRepository.speichern({ istbuchungId: "rate-2", vertragId: "v1", herkunft: "manuell" });

    rendere(<BudgetsScreen />);
    const zeile = async (name: string) => (await screen.findByText(name)).closest("[role=row]")!;
    const liste = (await zeile("Freizeit")).closest("[role=table]")!;

    // Mit Budget: die freie Ausgabe, sonst nichts — nicht die Rate, nicht die Reise.
    expect((await zeile("Sport")).textContent).toMatch(/47,00/);
    expect((await zeile("Freizeit")).textContent).toMatch(/47,00/);
    // Ohne Budget: was ein Budget hier zählte.
    expect((await zeile("Haushalt")).textContent).toMatch(/19,00/);
    expect((await zeile("Haushalt")).textContent).toContain(i18n.t("budgets.liste.niemand"));
    // Die Kategorie der Rücklage steht da wie jede ohne Budget — mit null und ohne Knopf
    // zum Anlegen (ein Budget an dieser Stelle wiese `budgetAnlegen` ab) — aber sie nennt
    // die Rücklage als Grund, statt „kein Budget" zu sagen. Ohne Shell nur als Text.
    const reisen = await zeile("Reisen");
    expect(reisen.textContent).toContain(i18n.t("budgets.liste.ruecklage", { name: "Velmarun" }));
    expect(reisen.textContent).not.toContain(i18n.t("budgets.liste.niemand"));
    expect(reisen.textContent).toMatch(/0,00/);
    expect(within(reisen as HTMLElement).queryByRole("button")).toBeNull();
    expect(within(await zeile("Haushalt") as HTMLElement).getByRole("button", { name: i18n.t("budgets.liste.anlegenHier", { name: "Haushalt" }) })).toBeInTheDocument();

    // Kein Betrag einer Vertragsrate, keiner der Rücklage, kein Wort über beide.
    // (Ihr Name steht an ihrer Kategorie, siehe oben, und nirgends sonst.)
    for (const fremd of ["31,00", "66,00", "78,00", "85,00", "523,00", "570,00", "Ohlert"]) {
      expect(liste.textContent, fremd).not.toContain(fremd);
    }
    expect(liste.textContent!.split("Velmarun")).toHaveLength(2);
    // Und kein Filter dafür.
    expect(within(screen.getByRole("group", { name: i18n.t("budgets.liste.filter") })).getAllByRole("button")).toHaveLength(4);
  });

  it("führt von der Rücklage in der Budgetliste in den Bereich Rücklagen", async () => {
    await stammdatenBasis();
    await sqliteKategorieRepository.speichern({ id: "frei", name: "Freizeit", defaultCharakter: "Aufwand" });
    await sqliteKategorieRepository.speichern({ id: "reise", name: "Reisen", defaultCharakter: "Aufwand" });
    // Ohne ein Budget zeigt der Bereich seinen leeren Zustand und keine Liste.
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "frei", kontoId: "k1", betraege: [{ abMonat: "2026-01", betrag: 30000 }], art: "monatlich", start: "2026-01-01",
    });
    await sqliteRuecklagenRepository.speichern({
      id: "r1", bezeichnung: "Velmarun", kategorieId: "reise", beginn: "2026-01-01", findetAb: "2026-01-01",
      raten: [{ abMonat: "2026-01", betrag: 5000 }],
    });
    const hin = vi.fn();
    rendere(<BudgetsScreen onNavigate={hin} />);
    const knopf = await screen.findByRole("button", { name: i18n.t("budgets.liste.ruecklage", { name: "Velmarun" }) });
    await userEvent.setup().click(knopf);
    expect(hin).toHaveBeenCalledWith("ruecklagen");
  });

  /**
   * Was zusammengehört, zeigt die Schiene am Rand — und nur sie. Die Hervorhebung unter
   * dem Zeiger (Zeilen desselben Budgets hell, der Rest gedämpft) wechselte beim
   * langsamen Überfahren von Zeile zu Zeile und las sich als Flackern.
   */
  it("verändert keine Zeile, wenn der Zeiger darüberfährt oder der Fokus hineingeht", async () => {
    await stammdatenBasis();
    await sqliteKategorieRepository.speichern({ id: "frei", name: "Freizeit", defaultCharakter: "Aufwand" });
    await sqliteKategorieRepository.speichern({ id: "sport", name: "Sport", elternId: "frei", defaultCharakter: "Aufwand" });
    await sqliteKategorieRepository.speichern({ id: "haus", name: "Haushalt", defaultCharakter: "Aufwand" });
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "frei", kontoId: "k1", betraege: [{ abMonat: "2026-01", betrag: 30000 }], art: "monatlich", start: "2026-01-01",
    });

    const nutzer = userEvent.setup();
    rendere(<BudgetsScreen />);
    const dach = (await screen.findByText("Freizeit")).closest("[role=row]") as HTMLElement;
    const zeilen = () => [...dach.closest("[role=table]")!.querySelectorAll("[role=row]")].map((z) => z.className);
    const vorher = zeilen();

    await nutzer.hover(dach);
    expect(zeilen()).toEqual(vorher);
    await nutzer.hover(screen.getByText("Haushalt"));
    expect(zeilen()).toEqual(vorher);
    dach.focus();
    expect(zeilen()).toEqual(vorher);
    // Die Schiene steht trotzdem: am Dach und an der Zeile darunter.
    expect(dach.querySelector(".kliste-strich")).not.toBeNull();
    expect(screen.getByText("Sport").closest("[role=row]")!.querySelector(".kliste-strich")).not.toBeNull();
  });

  it("legt unter Budgets ein monatliches an — ohne Wahl der Art", async () => {
    await stammdatenBasis();
    await sqliteKategorieRepository.speichern({ id: "kat2", name: "Lebensmittel", defaultCharakter: "Aufwand" });

    const nutzer = userEvent.setup();
    rendere(<BudgetsScreen />);
    await nutzer.click(await screen.findByRole("button", { name: /budget anlegen/i }));
    expect(screen.queryByRole("combobox", { name: "Art" })).toBeNull();

    await nutzer.click(screen.getByRole("button", { name: /Kategorie wählen|—|▾/ }));
    await nutzer.click(await screen.findByRole("button", { name: /Lebensmittel/ }));
    const betrag = screen.getAllByRole("textbox").find((f) => f.getAttribute("inputmode") === "decimal");
    await nutzer.type(betrag!, "100");
    const alle = screen.getAllByRole("button", { name: /speichern/i });
    await nutzer.click(alle[alle.length - 1]);

    await waitFor(async () => {
      const gespeichert = await sqliteBudgetRepository.alle();
      expect(gespeichert.map((b) => b.art)).toEqual(["monatlich"]);
    });
  });

  it("speichert mit Enter im Betragsfeld — ohne den Knopf", async () => {
    // Die Dialoge sind kein Formular; das Absenden per Enter kommt aus `Modal`. Hier an
    // einem echten Dialog, weil es an seinem Fuss hängt: genau EINE Hauptaktion.
    await stammdatenBasis();
    await sqliteKategorieRepository.speichern({ id: "kat2", name: "Lebensmittel", defaultCharakter: "Aufwand" });

    const nutzer = userEvent.setup();
    rendere(<BudgetsScreen />);
    await nutzer.click(await screen.findByRole("button", { name: /budget anlegen/i }));

    // Beim Öffnen steht der Zeiger im Betrag — dem ersten Feld zum Schreiben —, nicht
    // auf dem Knopf des Kategorie-Wählers davor.
    const betrag = screen.getAllByRole("textbox").find((f) => f.getAttribute("inputmode") === "decimal");
    await waitFor(() => expect(document.activeElement).toBe(betrag));

    await nutzer.click(screen.getByRole("button", { name: /Kategorie wählen|—|▾/ }));
    await nutzer.click(await screen.findByRole("button", { name: /Lebensmittel/ }));
    await nutzer.type(betrag!, "100{Enter}");

    await waitFor(async () => {
      const gespeichert = await sqliteBudgetRepository.alle();
      expect(gespeichert.map((b) => b.betraege[0].betrag)).toEqual([10000]);
    });
    // Und genau einmal: der Dialog ist danach zu.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("legt den ersten Betrag in den Monat aus dem Feld gilt-ab, nicht in den laufenden", async () => {
    await stammdatenBasis();
    await sqliteKategorieRepository.speichern({ id: "kat2", name: "Urlaub", defaultCharakter: "Aufwand" });

    const nutzer = userEvent.setup();
    rendere(<BudgetsScreen />);
    await nutzer.click(await screen.findByRole("button", { name: /budget anlegen/i }));

    await nutzer.click(screen.getByRole("button", { name: /Kategorie wählen|—|▾/ }));
    await nutzer.click(await screen.findByRole("button", { name: /Urlaub/ }));
    const betrag = screen.getAllByRole("textbox").find((f) => f.getAttribute("inputmode") === "decimal");
    await nutzer.type(betrag!, "100");

    // Drei Monate zurueck — der Fall, um den es geht: ein Budget fuer etwas, das schon
    // laeuft. Getippt wird ISO; das liest das Datumsfeld in jeder Sprache.
    const frueher = monatVersetzt(-3);
    const giltAb = screen.getByRole("textbox", { name: "Gilt ab" });
    await nutzer.clear(giltAb);
    await nutzer.type(giltAb, `${frueher}-01`);
    await nutzer.tab();

    const alle = screen.getAllByRole("button", { name: /speichern/i });
    await nutzer.click(alle[alle.length - 1]);

    await waitFor(async () => {
      const gespeichert = await sqliteBudgetRepository.alle();
      expect(gespeichert).toHaveLength(1);
      // Beides aus demselben Feld: die erste Betragsversion UND der Sammelanker. Zwei
      // Felder fuer einen Zeitpunkt waeren zwei Wahrheiten.
      expect(gespeichert[0].betraege).toEqual([{ abMonat: frueher, betrag: 10000 }]);
      expect(gespeichert[0].start).toBe(`${frueher}-01`);
    });
  });

  it("zeigt eine Fehlermeldung statt zu speichern, wenn die Kategorie fehlt", async () => {
    await stammdatenBasis();
    const nutzer = userEvent.setup();
    rendere(<BudgetsScreen />);
    await nutzer.click(await screen.findByRole("button", { name: /budget anlegen/i }));

    const alle = screen.getAllByRole("button", { name: /speichern/i });
    await nutzer.click(alle[alle.length - 1]);

    // Nichts gespeichert, und der Dialog bleibt offen — ein stilles „nichts passiert"
    // wäre der eigentliche Fehler.
    expect(await sqliteBudgetRepository.alle()).toHaveLength(0);
    await waitFor(() => expect(document.body.textContent).toMatch(/Kategorie|wählen/i));
  });
});

/**
 * Vorschläge — der Weg läuft über zwei Tabellen (Betrag an der `ist_buchung`, Empfänger
 * am `umsatz`) und über die Vertragserkennung, die entscheidet, was NICHT steuerbar ist.
 */
describe("BudgetsScreen — Vorschläge", () => {
  const heute = new Date();
  /** Monatsschlüssel `i` Monate vor heute. */
  const monat = (i: number) => {
    const d = new Date(heute.getFullYear(), heute.getMonth() - i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  };

  async function erfassen(id: string, datum: string, betrag: number, kategorieId: string, gegenpartei: string) {
    await sqliteLedgerRepository.speichern({
      id, datum, betrag: -betrag, kontoId: "k1", charakter: "Aufwand", quelle: "import", kategorieId,
    });
    await sqliteUmsatzRepository.anlegen({
      id: `u-${id}`, laufId: "l1", zahlungskontoId: "k1", buchungstag: datum, betrag: -betrag,
      waehrung: "EUR", gegenpartei, verwendungszweck: "", rohHash: `h-${id}`,
      status: "verbucht", istbuchungId: id,
    });
  }

  /** Unregelmäßige Einkäufe: kein Vertrag, aber eine stabile Monatssumme. */
  async function einkaufsreihe(praefix: string, kategorieId: string, monatssumme: number, gegenpartei: string) {
    const tage = ["03", "12", "25"];
    for (let i = 0; i < 12; i++) {
      const teile = [Math.round(monatssumme * 0.5), Math.round(monatssumme * 0.2)];
      teile.push(monatssumme - teile[0] - teile[1]);
      for (const [j, betrag] of teile.entries()) {
        await erfassen(`${praefix}-${i}-${j}`, `${monat(i)}-${tage[(i + j) % 3]}`, betrag, kategorieId, gegenpartei);
      }
    }
  }

  async function stammdaten() {
    await sqliteZahlungskontoRepository.speichern({
      id: "k1", bezeichnung: "Girokonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 250000,
    });
    await sqliteKategorieRepository.speichern({ id: "leben", name: "Lebenshaltung", defaultCharakter: "Aufwand" });
    await sqliteKategorieRepository.speichern({ id: "essen", name: "Lebensmittel", elternId: "leben", defaultCharakter: "Aufwand" });
    await sqliteKategorieRepository.speichern({ id: "wohnen", name: "Wohnen", defaultCharakter: "Aufwand" });
    await sqliteKategorieRepository.speichern({ id: "miete", name: "Miete", elternId: "wohnen", defaultCharakter: "Aufwand" });
  }

  /**
   * Zweimal im Jahr etwas Großes ist kein Fall für ein monatliches Budget, sondern für
   * eines mit Übertrag — und dessen Vorschlag steht in der eigenen Karte darunter, nie in
   * dieser. Das Gegenstück steht in `UebertragVorschlaege.test.tsx`.
   */
  it("schlägt für seltene große Ausgaben kein monatliches Budget vor", async () => {
    await stammdaten();
    await einkaufsreihe("e", "essen", 43700, "Nordhoff");
    await erfassen("r-1", `${monat(10)}-08`, 60000, "miete", "Bergblick");
    await erfassen("r-2", `${monat(4)}-08`, 60000, "miete", "Bergblick");

    rendere(<BudgetsScreen />);
    await screen.findByText("Lebenshaltung");
    // Kein Wort über Rücklagen in der Karte: keine Spalte „Art", kein Hinweis darauf.
    // (Die Erklärung oben auf der Seite nennt Rücklagen zu Recht — geprüft wird die Karte.)
    const titel = await screen.findByText(i18n.t("budgets.vorschlaegeTitel"));
    const karte = titel.parentElement!.parentElement!.parentElement!;
    expect(karte.textContent).not.toMatch("Wohnen");
    expect(karte.textContent).not.toMatch(i18n.t("ruecklagen.ruecklage"));
    // Und der eine Vorschlag führt in den Dialog eines Budgets, nicht einer Rücklage.
    const nutzer = userEvent.setup();
    await nutzer.click(within(karte).getByRole("button", { name: i18n.t("budgets.vorschlagUebernehmen") }));
    await waitFor(() => expect(screen.getByDisplayValue("440")).toBeInTheDocument());
    expect(screen.queryByText(i18n.t("ruecklagen.modalAnlegen"))).not.toBeInTheDocument();
  });

  it("zeigt ohne Buchungen keine Vorschlagskarte", async () => {
    rendere(<BudgetsScreen />);
    await waitFor(() => expect(document.body.textContent).toMatch(/Noch keine Budgets/));
    expect(document.body.textContent).not.toMatch(/Aus deinen Ausgaben abgeleitet/);
  });

  /**
   * Die Reihenfolge ist eine Aussage und keine Formsache: die eigenen Budgets zuerst, der
   * Vorschlag als Nachtrag. Stünde er oben, schöbe er sich bei jedem Besuch vor das,
   * weswegen man den Bereich geöffnet hat — und je mehr Kategorien sich bewegen, desto
   * weiter rutschte das Eigentliche nach unten.
   *
   * Geprüft an der DOM-Reihenfolge und nicht am Aussehen: eine Karte, die per CSS
   * woandershin gerückt wird, liest ein Screenreader trotzdem in dieser Folge.
   */
  it("stellt die eigene Budgetliste vor die Vorschläge", async () => {
    await stammdaten();
    await einkaufsreihe("e", "essen", 43700, "Nordhoff");
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "miete", kontoId: "k1",
      betraege: [{ abMonat: monat(6), betrag: 40000 }], art: "monatlich", start: `${monat(6)}-01`,
    });

    rendere(<BudgetsScreen />);
    await screen.findAllByText("Lebenshaltung");

    const text = document.body.textContent ?? "";
    const liste = text.indexOf(i18n.t("budgets.liste.titel"));
    const vorschlaege = text.indexOf("Aus deinen Ausgaben abgeleitet");
    expect(liste, "Überschrift der Budgetliste steht im Text").toBeGreaterThanOrEqual(0);
    expect(vorschlaege, "Überschrift der Vorschläge steht im Text").toBeGreaterThanOrEqual(0);
    expect(liste).toBeLessThan(vorschlaege);
  });

  it("schlägt eine Hauptkategorie mit ihrem üblichen Monatsbetrag vor", async () => {
    await stammdaten();
    await einkaufsreihe("e", "essen", 43700, "Nordhoff");

    rendere(<BudgetsScreen />);
    expect(await screen.findByText("Lebenshaltung")).toBeInTheDocument();
    // Median 437,00 → Vorschlag 440,00.
    await waitFor(() => expect(document.body.textContent).toMatch(/440,00/));
  });

  /**
   * Die Stelle, an der beide Vorschlagssysteme zusammenhängen: die Miete ist eine
   * erkannte Vertragszahlung. „Wohnen" ist damit nicht steuerbar und darf trotz höchster
   * Summe NICHT als Budget erscheinen.
   */
  it("lässt eine rein vertragliche Kategorie weg", async () => {
    await stammdaten();
    await einkaufsreihe("e", "essen", 43700, "Nordhoff");
    for (let i = 0; i < 12; i++) {
      await erfassen(`m-${i}`, `${monat(i)}-15`, 47000, "miete", "SWB Wohnungsvermietung");
    }

    rendere(<BudgetsScreen />);
    expect(await screen.findByText("Lebenshaltung")).toBeInTheDocument();
    expect(screen.queryByText("Wohnen")).not.toBeInTheDocument();
  });

  it("füllt beim Übernehmen die Anlege-Maske vor und legt das Budget an", async () => {
    await stammdaten();
    await einkaufsreihe("e", "essen", 43700, "Nordhoff");
    const nutzer = userEvent.setup();
    rendere(<BudgetsScreen />);
    await screen.findByText("Lebenshaltung");

    await nutzer.click(screen.getByRole("button", { name: /übernehmen/i }));
    await waitFor(() => expect(screen.getByDisplayValue("440")).toBeInTheDocument());

    const alle = screen.getAllByRole("button", { name: /speichern/i });
    await nutzer.click(alle[alle.length - 1]);

    await waitFor(async () => {
      const budgets = await sqliteBudgetRepository.alle();
      expect(budgets).toHaveLength(1);
      expect(budgets[0].kategorieId).toBe("leben");
      expect(budgets[0].betraege[budgets[0].betraege.length - 1].betrag).toBe(44000);
    });
    // Und der Vorschlag ist weg, weil es das Budget jetzt gibt.
    await waitFor(() => expect(document.body.textContent).not.toMatch(/Aus deinen Ausgaben abgeleitet/));
  });

  it("merkt sich ein weggeklicktes Verwerfen über einen Neustart", async () => {
    await stammdaten();
    await sqliteKategorieRepository.speichern({ id: "freizeit", name: "Freizeit", defaultCharakter: "Aufwand" });
    await einkaufsreihe("e", "essen", 43700, "Nordhoff");
    // Zweiter Vorschlag als Anker: nur wenn DER nach dem Neustart wieder dasteht, sind
    // die Vorschläge geladen. Ohne ihn prüfte der Test gegen einen Bildschirm, auf dem
    // die Karte schlicht noch nicht gerendert ist — und wäre auch grün, wenn nichts
    // gespeichert würde.
    await einkaufsreihe("f", "freizeit", 20000, "Kino Seewinkel");

    const nutzer = userEvent.setup();
    const ersteAnsicht = rendere(<BudgetsScreen />);
    await screen.findByText("Lebenshaltung");

    // Sortiert nach Vorschlagshöhe — Lebenshaltung (440) steht vor Freizeit (200).
    await nutzer.click(screen.getAllByRole("button", { name: /kein budget/i })[0]);
    await waitFor(() => expect(screen.queryByText("Lebenshaltung")).not.toBeInTheDocument());
    expect(screen.getByText("Freizeit")).toBeInTheDocument();

    ersteAnsicht.unmount();
    rendere(<BudgetsScreen />);
    expect(await screen.findByText("Freizeit")).toBeInTheDocument();
    expect(screen.queryByText("Lebenshaltung")).not.toBeInTheDocument();
  });
});

/**
 * Der Betrag ist versioniert: ihn zu ändern legt eine neue Version ab dem laufenden Monat
 * an, statt die Vergangenheit zu überschreiben. Vorher sah ein Budget rückwirkend so aus,
 * als hätte man immer schon mit dem heutigen Rahmen geplant.
 */
describe("BudgetsScreen · Betragsversionen", () => {
  async function monatlichesBudget() {
    await stammdatenBasis();
    await sqliteKategorieRepository.speichern({ id: "kat1", name: "Lebensmittel", defaultCharakter: "Aufwand" });
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "kat1", kontoId: "k1", art: "monatlich",
      start: `${monatVersetzt(-3)}-01`,
      betraege: [{ abMonat: `${monatVersetzt(-3)}`, betrag: 40000 }],
    });
  }

  /** Öffnet den Bearbeiten-Dialog, trägt einen Betrag ein und speichert. */
  async function betragAendern(nutzer: ReturnType<typeof userEvent.setup>, neuerBetrag: string) {
    await nutzer.click(await screen.findByRole("button", { name: "bearbeiten" }));
    await screen.findByText(/Budget bearbeiten/);
    const feld = screen.getByPlaceholderText("0,00");
    await nutzer.clear(feld);
    await nutzer.type(feld, neuerBetrag);
    await nutzer.click(screen.getByRole("button", { name: "Speichern" }));
  }

  it("legt beim Ändern eine neue Version ab dem laufenden Monat an, statt die alte zu ersetzen", async () => {
    await monatlichesBudget();
    const nutzer = userEvent.setup();
    rendere(<BudgetsScreen />);
    await screen.findByText(/Lebensmittel/);

    await betragAendern(nutzer, "450");

    await waitFor(async () => {
      const [b] = await sqliteBudgetRepository.alle();
      expect(b.betraege).toEqual([
        { abMonat: monatVersetzt(-3), betrag: 40000 },
        { abMonat: monatVersetzt(0), betrag: 45000 },
      ]);
    });
  });

  it("zeigt im Verlauf für jeden Monat die Rate, die damals galt", async () => {
    await monatlichesBudget();
    const nutzer = userEvent.setup();
    rendere(<BudgetsScreen />);
    await screen.findByText(/Lebensmittel/);
    await betragAendern(nutzer, "450");

    await nutzer.click(await klickbareZeile("Lebensmittel"));
    await screen.findByText(/Verlauf · Lebensmittel/);

    // Laufender Monat: der neue Rahmen, plus der Hinweis auf den Wechsel.
    await waitFor(() => expect(document.body.textContent).toMatch(/Rahmen geändert/));
    expect(document.body.textContent).toMatch(/vorher 400,00/);

    // Vormonat: der alte Rahmen — und KEIN Hinweis, da hat sich nichts geändert.
    await auswahlWaehlen(nutzer, "Monat", monatVersetzt(-1));
    await waitFor(() => expect(document.body.textContent).toMatch(/von 400,00/));
    expect(document.body.textContent).not.toMatch(/Rahmen geändert:/);
  });

  it("führt die Beträge im Dialog auf und lässt eine alte Version korrigieren", async () => {
    await monatlichesBudget();
    const nutzer = userEvent.setup();
    rendere(<BudgetsScreen />);
    await screen.findByText(/Lebensmittel/);
    await betragAendern(nutzer, "450");
    // Erst wenn der Dialog zu ist, ist gespeichert — sonst öffnet der nächste Klick ihn
    // nicht neu, sondern trifft den noch offenen mit dem alten Stand.
    await waitFor(() => expect(screen.queryByText(/Budget bearbeiten/)).toBeNull());

    await nutzer.click(await screen.findByRole("button", { name: "bearbeiten" }));
    await screen.findByText(/Beträge im Zeitverlauf/);
    expect(document.body.textContent).toMatch(new RegExp(`ab ${monatVersetzt(-3)}`));

    // Die ALTE Version ins Feld holen und dort korrigieren — nicht eine dritte anlegen.
    await nutzer.click(screen.getByRole("button", { name: `Betrag ab ${monatVersetzt(-3)} korrigieren` }));
    const feld = screen.getByPlaceholderText("0,00");
    await nutzer.clear(feld);
    await nutzer.type(feld, "380");
    await nutzer.click(screen.getByRole("button", { name: "Speichern" }));

    await waitFor(async () => {
      const [b] = await sqliteBudgetRepository.alle();
      expect(b.betraege).toEqual([
        { abMonat: monatVersetzt(-3), betrag: 38000 },
        { abMonat: monatVersetzt(0), betrag: 45000 },
      ]);
    });
  });

  it("zeigt Monate vor dem ersten Betrag als „kein Budget“, nicht als überzogen", async () => {
    await stammdatenBasis();
    await sqliteKategorieRepository.speichern({ id: "kat1", name: "Lebensmittel", defaultCharakter: "Aufwand" });
    // Wie im echten Bestand: ein monatliches Budget trägt als Start den Tag, an dem es
    // angelegt wurde — der Verlauf reicht trotzdem zurück.
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "kat1", kontoId: "k1", art: "monatlich",
      start: `${monatVersetzt(0)}-01`,
      betraege: [{ abMonat: monatVersetzt(0), betrag: 40000 }],
    });
    await sqliteLedgerRepository.speichern({
      id: "alt", datum: `${monatVersetzt(-2)}-05`, betrag: -7000, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1",
    });

    const nutzer = userEvent.setup();
    rendere(<BudgetsScreen />);
    await nutzer.click(await klickbareZeile("Lebensmittel"));
    await screen.findByText(/Verlauf · Lebensmittel/);

    await auswahlWaehlen(nutzer, "Monat", monatVersetzt(-2));
    // Nicht „−70,00 von 0,00": damals gab es keinen Rahmen, also auch keine Überziehung.
    await waitFor(() => expect(document.body.textContent).toMatch(/kein Budget in diesem Monat/));
    expect(document.body.textContent).toMatch(/70,00/);
  });

  it("bietet das Löschen erst an, wenn es mehr als eine Version gibt", async () => {
    await monatlichesBudget();
    const nutzer = userEvent.setup();
    rendere(<BudgetsScreen />);
    await screen.findByText(/Lebensmittel/);

    // Eine einzige Version: kein Löschen — ein Budget ohne Betrag wäre nur ein Etikett.
    await nutzer.click(await screen.findByRole("button", { name: "bearbeiten" }));
    await screen.findByText(/Beträge im Zeitverlauf/);
    expect(screen.queryByRole("button", { name: /Betrag ab .* entfernen/ })).toBeNull();

    await nutzer.click(screen.getByRole("button", { name: "Abbrechen" }));
    await betragAendern(nutzer, "450");
    await waitFor(() => expect(screen.queryByText(/Budget bearbeiten/)).toBeNull());

    await nutzer.click(await screen.findByRole("button", { name: "bearbeiten" }));
    await screen.findByText(/Beträge im Zeitverlauf/);
    await nutzer.click(screen.getByRole("button", { name: `Betrag ab ${monatVersetzt(0)} entfernen` }));
    // Seit 2026-08-27 fragt jeder Löschweg nach — bestätigen gehört jetzt dazu.
    await nutzer.click(await screen.findByRole("button", { name: "Endgültig löschen" }));

    await waitFor(async () => {
      const [b] = await sqliteBudgetRepository.alle();
      expect(b.betraege).toEqual([{ abMonat: monatVersetzt(-3), betrag: 40000 }]);
    });
  });
});
