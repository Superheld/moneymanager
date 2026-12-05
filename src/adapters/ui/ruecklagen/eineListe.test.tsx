/** @vitest-environment jsdom */
// Der Bereich Rücklagen seit Paket 4 (ADR-0006): EINE Liste, der Verlauf je Rücklage und
// EIN Dialog. Seit 2026-11-30 steht in der Liste nur, was abgeschlossen wird; eine, die
// weiterläuft, steht im Bereich Budgets (`budgets/uebertrag.test.tsx`). Von der Oberfläche
// bis ins Schema; alle Werte erfunden.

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

import { frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { RuecklagenScreen } from "./RuecklagenScreen";
import { sqliteRuecklagenRepository } from "../../persistence/sqliteRuecklagenRepository";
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
 * Ein Budget mit Übertrag und eine Rücklage:
 *  - das Budget an „Werkstatt" (`kat-t`), seit zwei Monaten 100,00 im Monat auf dem
 *    Tagesgeld — es gehört nicht in diesen Bereich;
 *  - „Ombrast", Ziel 1.200,00 in 12 Monaten, ohne Konto, an `kat-o`.
 */
async function bestand() {
  await sqliteZahlungskontoRepository.speichern({ id: "tg", bezeichnung: "Tagesgeld", typ: "Tagesgeld", klasse: "ruecklage", inhaberIds: [], saldo: 500000 });
  await sqliteKategorieRepository.speichern({ id: "kat-t", name: "Werkstatt", defaultCharakter: "Aufwand" });
  await sqliteKategorieRepository.speichern({ id: "kat-o", name: "Geraete", defaultCharakter: "Aufwand" });
  await sqliteBudgetRepository.speichern({
    id: "r-t", bezeichnung: "Tellwick", kategorieId: "kat-t", kontoId: "tg", art: "uebertrag",
    start: `${monatVersetzt(-2)}-01`, betraege: [{ abMonat: monatVersetzt(-2), betrag: 10000 }],
  });
  await sqliteRuecklagenRepository.speichern({ id: "r-o", bezeichnung: "Ombrast", ziel: 120000, fristMonate: 12, kategorieId: "kat-o", beginn: `${monatVersetzt(-3)}-01`, findetAb: `${monatVersetzt(-3)}-01` });
  await sqliteLedgerRepository.speichern({
    id: "i1", datum: `${monatVersetzt(-1)}-05`, betrag: -3000, kontoId: "tg",
    charakter: "Aufwand", quelle: "manuell", kategorieId: "kat-t", notiz: "Quelvin Ersatzteil",
  });
}

/** Der Block einer Rücklage in der Liste — von ihrem Namen aus (ab der zweiten trägt er die Trennlinie). */
async function eintrag(name: string): Promise<HTMLElement> {
  const link = await screen.findByRole("button", { name: i18n.t("ruecklagen.verlaufAuf", { name }) });
  return link.closest(".ruecklage-zeile") as HTMLElement;
}

describe("Rücklagen — die eine Liste", () => {
  it("zeigt unter den Sparraten die Rücklagen — mit Kategorie, Stand und Konto, ohne das Budget mit Übertrag", async () => {
    await bestand();
    rendere(<RuecklagenScreen />);
    // Ohne Kaufangaben sind beide Sparraten; die Gruppe der Wertverluste steht leer daneben.
    expect(await screen.findByText(i18n.t("ruecklagen.gruppe.sparrate.titel"))).toBeInTheDocument();
    expect(screen.getByText(i18n.t("ruecklagen.gruppe.wertverlust.leer"))).toBeInTheDocument();
    // Die beiden Karten von davor gibt es nicht mehr.
    expect(document.body.textContent).not.toMatch(/Von Hand ausgebucht|Über die Kategorie/);

    const abschluss = await eintrag("Ombrast");
    // Das Budget mit Übertrag steht bei den Budgets und hier nicht.
    expect(screen.queryByText("Tellwick")).toBeNull();
    expect(abschluss.textContent).toMatch(/Geraete/);
    // Ohne Konto: es steht in der Zeile unter dem Namen.
    expect(abschluss.textContent).toContain(i18n.t("ruecklagen.kontoKeins"));
    // Drei Monate zu 100,00, und das Ziel daneben.
    expect(abschluss.textContent).toMatch(/300,00/);
    expect(abschluss.textContent).toContain(i18n.t("ruecklagen.vonZiel", { betrag: "§" }).split("§")[0]);
    expect(abschluss.textContent).toMatch(/1\.200,00/);
  });

  it("bietet das Abschliessen an — ohne Ausbuchen daneben", async () => {
    await bestand();
    rendere(<RuecklagenScreen />);
    const abschluss = await eintrag("Ombrast");
    expect(within(abschluss).getByRole("button", { name: i18n.t("ruecklagen.abschliessen") })).toBeInTheDocument();
    // Mit Kategorie gibt es keine Buchungswahl mehr — das Ausbuchen bleibt dem Altbestand.
    expect(within(abschluss).queryByRole("button", { name: i18n.t("ruecklagen.ausbuchen") })).toBeNull();
  });

  it("öffnet über den Namen den Verlauf und schliesst ihn wieder", async () => {
    await bestand();
    const nutzer = userEvent.setup();
    rendere(<RuecklagenScreen />);
    await nutzer.click(await screen.findByRole("button", { name: i18n.t("ruecklagen.verlaufAuf", { name: "Ombrast" }) }));
    expect(await screen.findByText(i18n.t("ruecklagen.verlaufTitel", { name: "Ombrast" }))).toBeInTheDocument();
    // Vorbelegt der laufende Monat: zwei Raten bis zum Vormonat, die dritte kommt dazu.
    expect(document.body.textContent).toMatch(/Übertrag 200,00/);
    await nutzer.click(screen.getByRole("button", { name: i18n.t("ruecklagen.verlaufZu", { name: "Ombrast" }) }));
    await waitFor(() => expect(screen.queryByText(i18n.t("ruecklagen.verlaufTitel", { name: "Ombrast" }))).toBeNull());
  });
});

describe("Rücklagen — der eine Dialog", () => {
  it("sagt bei einem Altfall ohne Kategorie, dass er noch ausgebucht wird, und speichert ihn so", async () => {
    await sqliteRuecklagenRepository.speichern({ id: "r-alt", bezeichnung: "Quelvin", ziel: 60000, fristMonate: 12, beginn: "2026-01-01" });
    const nutzer = userEvent.setup();
    rendere(<RuecklagenScreen />);
    const alt = await eintrag("Quelvin");
    // In der Liste steht er, mit dem Hinweis, dass keine Kategorie da ist.
    expect(alt.textContent).toMatch(i18n.t("ruecklagen.ohneKategorie"));
    await nutzer.click(within(alt).getByRole("button", { name: i18n.t("ruecklagen.bearbeiten") }));
    expect(await screen.findByText(i18n.t("ruecklagen.kategorieNachtragen"))).toBeInTheDocument();
    await nutzer.click(screen.getByRole("button", { name: /^speichern$/i }));
    await waitFor(() => expect(screen.queryByText(i18n.t("ruecklagen.kategorieNachtragen"))).toBeNull());
    // Er bleibt, was er war: ohne Kategorie und ohne Fundfenster, also weiter auszubuchen.
    const nachher = (await sqliteRuecklagenRepository.alle())[0];
    expect(nachher).toMatchObject({ bezeichnung: "Quelvin" });
    expect(nachher.kategorieId).toBeUndefined();
    expect(nachher.findetAb).toBeUndefined();
    expect(within(await eintrag("Quelvin")).getByRole("button", { name: i18n.t("ruecklagen.ausbuchen") })).toBeInTheDocument();
  });
  it("führt den Altbestand auf Wunsch als Sparziel: Schalter angekreuzt, gespeichert, danach abschliessen statt ausbuchen", async () => {
    await sqliteRuecklagenRepository.speichern({ id: "r-alt2", bezeichnung: "Drumhel", ziel: 60000, fristMonate: 12, beginn: "2026-01-01" });
    const nutzer = userEvent.setup();
    rendere(<RuecklagenScreen />);
    const alt = await eintrag("Drumhel");
    await nutzer.click(within(alt).getByRole("button", { name: i18n.t("ruecklagen.bearbeiten") }));
    await nutzer.click(await screen.findByRole("checkbox", { name: i18n.t("ruecklagen.alsSparzielFuehren") }));
    await nutzer.click(screen.getByRole("button", { name: /^speichern$/i }));
    await waitFor(async () => expect((await sqliteRuecklagenRepository.alle())[0].findetAb).toBeTruthy());
    const nachher = (await sqliteRuecklagenRepository.alle())[0];
    expect(nachher.kategorieId).toBeUndefined();
    const liste = await eintrag("Drumhel");
    expect(within(liste).queryByRole("button", { name: i18n.t("ruecklagen.ausbuchen") })).toBeNull();
    expect(within(liste).getByRole("button", { name: i18n.t("ruecklagen.abschliessen") })).toBeInTheDocument();
  });

  it("zeigt den Schalter nicht bei einer Rücklage, die schon ein Fundfenster hat", async () => {
    await sqliteKategorieRepository.speichern({ id: "kat-zumbek", name: "Zumbek", defaultCharakter: "Aufwand" });
    await sqliteRuecklagenRepository.speichern({ id: "r-neu", bezeichnung: "Fenstrow", ziel: 60000, fristMonate: 12, beginn: "2026-01-01", findetAb: "2026-01-01" });
    const nutzer = userEvent.setup();
    rendere(<RuecklagenScreen />);
    const neu = await eintrag("Fenstrow");
    await nutzer.click(within(neu).getByRole("button", { name: i18n.t("ruecklagen.bearbeiten") }));
    await screen.findByText(i18n.t("ruecklagen.modalBearbeiten"));
    expect(screen.queryByRole("checkbox", { name: i18n.t("ruecklagen.alsSparzielFuehren") })).toBeNull();
  });
});
