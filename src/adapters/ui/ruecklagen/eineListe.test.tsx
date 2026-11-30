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
 * Zwei Rücklagen:
 *  - „Tellwick" läuft weiter, seit zwei Monaten 100,00 im Monat auf dem Tagesgeld, an
 *    `kat-t`; im Vormonat hat sie eine Buchung über 30,00 getragen → Stand 270,00.
 *  - „Ombrast" wird abgeschlossen, Ziel 1.200,00 in 12 Monaten, ohne Konto, an `kat-o`.
 */
async function bestand() {
  await sqliteZahlungskontoRepository.speichern({ id: "tg", bezeichnung: "Tagesgeld", typ: "Tagesgeld", klasse: "ruecklage", inhaberIds: [], saldo: 500000 });
  await sqliteKategorieRepository.speichern({ id: "kat-t", name: "Werkstatt", defaultCharakter: "Aufwand" });
  await sqliteKategorieRepository.speichern({ id: "kat-o", name: "Geraete", defaultCharakter: "Aufwand" });
  await sqliteRuecklagenRepository.speichern({ id: "r-t", bezeichnung: "Tellwick", kategorieId: "kat-t", kontoId: "tg", art: "fortlaufend", beginn: `${monatVersetzt(-2)}-01` });
  await sqliteRuecklagenRepository.rateSpeichern("r-t", { abMonat: monatVersetzt(-2), betrag: 10000 });
  await sqliteRuecklagenRepository.speichern({ id: "r-o", bezeichnung: "Ombrast", ziel: 120000, fristMonate: 12, kategorieId: "kat-o", art: "abschliessend", beginn: `${monatVersetzt(-3)}-01`, findetAb: `${monatVersetzt(-3)}-01` });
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
  it("zeigt unter den Sparraten nur, was abgeschlossen wird — mit Sorte, Kategorie, Stand und Konto", async () => {
    await bestand();
    rendere(<RuecklagenScreen />);
    // Ohne Kaufangaben sind beide Sparraten; die Gruppe der Wertverluste steht leer daneben.
    expect(await screen.findByText(i18n.t("ruecklagen.gruppe.sparrate.titel"))).toBeInTheDocument();
    expect(screen.getByText(i18n.t("ruecklagen.gruppe.wertverlust.leer"))).toBeInTheDocument();
    // Die beiden Karten von davor gibt es nicht mehr.
    expect(document.body.textContent).not.toMatch(/Von Hand ausgebucht|Über die Kategorie/);

    const abschluss = await eintrag("Ombrast");
    // Die, die weiterläuft, steht bei den Budgets und hier nicht.
    expect(screen.queryByText("Tellwick")).toBeNull();
    expect(within(abschluss).getByText(i18n.t("ruecklagen.sorte.abschliessend"))).toBeInTheDocument();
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
  it("lässt einen Altfall ohne Kategorie stehen, verlangt sie aber beim Speichern", async () => {
    await sqliteRuecklagenRepository.speichern({ id: "r-alt", bezeichnung: "Quelvin", ziel: 60000, fristMonate: 12, beginn: "2026-01-01", art: "abschliessend" });
    const nutzer = userEvent.setup();
    rendere(<RuecklagenScreen />);
    const alt = await eintrag("Quelvin");
    // In der Liste steht er, mit dem Hinweis, dass keine Kategorie da ist.
    expect(alt.textContent).toMatch(i18n.t("ruecklagen.ohneKategorie"));
    await nutzer.click(within(alt).getByRole("button", { name: i18n.t("ruecklagen.bearbeiten") }));
    expect(await screen.findByText(i18n.t("ruecklagen.kategorieNachtragen"))).toBeInTheDocument();
    await nutzer.click(screen.getByRole("button", { name: /^speichern$/i }));
    expect(await screen.findByText(i18n.t("fehler.ruecklage.kategorieFehlt"))).toBeInTheDocument();
    // Nichts geschrieben.
    expect((await sqliteRuecklagenRepository.alle())[0]).toMatchObject({ bezeichnung: "Quelvin", kategorieId: undefined });
  });
});
