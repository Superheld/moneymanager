/** @vitest-environment jsdom */
// Die Vorschläge für Budgets mit Übertrag — von der Oberfläche bis ins Schema.
//
// Sie stehen seit 2026-11-30 wieder im Bereich Budgets, in einer eigenen Karte unter der
// der monatlichen (dazwischen standen sie im Bereich Rücklagen). Hier steht, dass jede
// Kategorie in genau einer der beiden Karten steht, dass Übernehmen den Budget-Dialog
// mit der Sorte „mit Übertrag" öffnet, dass Verwerfen nur diese Karte trifft und dass
// ein früher verworfener Vorschlag verworfen bleibt.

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
import { RuecklagenScreen } from "../ruecklagen/RuecklagenScreen";
import { BudgetsScreen } from "./BudgetsScreen";
import { sqliteBudgetRepository } from "../../persistence/sqliteBudgetRepository";
import { sqliteRuecklagenRepository } from "../../persistence/sqliteRuecklagenRepository";
import { sqliteLedgerRepository } from "../../persistence/sqliteLedgerRepository";
import { sqliteUmsatzRepository } from "../../persistence/sqliteImportRepositories";
import { sqliteEinstellungenRepository } from "../../persistence/sqliteEinstellungenRepository";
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

const heute = new Date();
/** Monatsschlüssel `i` Monate vor heute — die Screens lesen die Uhr selbst. */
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

/**
 * Zwei Hauptkategorien: „Dorvik" mit Einkäufen jeden Monat (ein Budget) und „Feldhaus"
 * mit zwei grossen Ausgaben im Jahr (eine Rücklage, 2 × 600 € über zwölf Monate →
 * 100 € im Monat). Die Unterkategorien tragen die Buchungen, wie im Bestand üblich.
 */
async function bestand() {
  await sqliteZahlungskontoRepository.speichern({
    id: "k1", bezeichnung: "Girokonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 250000,
  });
  await sqliteKategorieRepository.speichern({ id: "dorvik", name: "Dorvik", defaultCharakter: "Aufwand" });
  await sqliteKategorieRepository.speichern({ id: "dorvik-a", name: "Dorvik A", elternId: "dorvik", defaultCharakter: "Aufwand" });
  await sqliteKategorieRepository.speichern({ id: "feldhaus", name: "Feldhaus", defaultCharakter: "Aufwand" });
  await sqliteKategorieRepository.speichern({ id: "feldhaus-a", name: "Feldhaus A", elternId: "feldhaus", defaultCharakter: "Aufwand" });
  const tage = ["03", "12", "25"];
  for (let i = 0; i < 12; i++) {
    const teile = [21850, 8740, 13110]; // zusammen 437,00 €, an wechselnden Tagen
    for (const [j, betrag] of teile.entries()) {
      await erfassen(`e-${i}-${j}`, `${monat(i)}-${tage[(i + j) % 3]}`, betrag, "dorvik-a", "Quessel");
    }
  }
  await erfassen("s-1", `${monat(10)}-08`, 60000, "feldhaus-a", "Tarnow");
  await erfassen("s-2", `${monat(4)}-08`, 60000, "feldhaus-a", "Tarnow");
}

/** Die Karte, deren Titel `titel` ist — der Titel sitzt drei Ebenen unter ihr. */
function karteMit(titel: HTMLElement): HTMLElement {
  return titel.parentElement!.parentElement!.parentElement!;
}

describe("Budgets — Vorschläge für Unregelmäßiges", () => {
  const TITEL = () => i18n.t("budgets.uebertragVorschlaege.titel");

  it("zeigt jede Kategorie in genau einer der beiden Karten", async () => {
    await bestand();
    rendere(<BudgetsScreen />);
    const uebertrag = karteMit(await screen.findByText(TITEL()));
    const monatlich = karteMit(await screen.findByText(i18n.t("budgets.vorschlaegeTitel")));
    expect(uebertrag.textContent).toMatch("Feldhaus");
    expect(uebertrag.textContent).not.toMatch("Dorvik");
    expect(monatlich.textContent).toMatch("Dorvik");
    expect(monatlich.textContent).not.toMatch("Feldhaus");
    // 2 × 600 über zwölf Monate.
    expect(uebertrag.textContent).toMatch("100,00");
    // Keine Schwankung: hier ist der teure Monat der Zweck.
    expect(uebertrag.textContent).not.toMatch(i18n.t("budgets.spalteSchwankung"));
  });

  it("steht nicht mehr im Bereich Rücklagen", async () => {
    await bestand();
    rendere(<RuecklagenScreen />);
    await waitFor(() => expect(document.body.textContent).toMatch(i18n.t("ruecklagen.leerErklaerung")));
    expect(screen.queryByText("Feldhaus")).not.toBeInTheDocument();
  });

  it("öffnet beim Übernehmen den Dialog mit der Sorte und legt ein Budget mit Übertrag an", async () => {
    await bestand();
    const nutzer = userEvent.setup();
    rendere(<BudgetsScreen />);
    const karte = karteMit(await screen.findByText(TITEL()));

    await nutzer.click(within(karte).getByRole("button", { name: i18n.t("budgets.uebertragVorschlaege.uebernehmen") }));
    // Vorbelegt: der Betrag aus dem Vorschlag, die Sorte „mit Übertrag".
    await waitFor(() => expect(screen.getByDisplayValue("100")).toBeInTheDocument());
    expect(screen.getByRole("combobox", { name: i18n.t("budgets.art.frage") }).textContent).toContain(i18n.t("budgets.art.uebertrag"));

    await nutzer.click(screen.getByRole("button", { name: i18n.t("budgets.speichern") }));
    await waitFor(async () => {
      const [r] = await sqliteRuecklagenRepository.alle();
      // Gespeichert als Rücklage, die weiterläuft, benannt nach ihrer Kategorie.
      expect(r).toMatchObject({ bezeichnung: "Feldhaus", kategorieId: "feldhaus", art: "fortlaufend" });
      expect(r?.raten?.map((x) => x.betrag)).toEqual([10000]);
    });
    // Ein monatliches Budget entsteht dabei nicht, der Vorschlag ist weg, und die Zeile steht in der Liste.
    expect(await sqliteBudgetRepository.alle()).toEqual([]);
    await waitFor(() => expect(screen.queryByText(TITEL())).not.toBeInTheDocument());
    const zeile = (await screen.findAllByText("Feldhaus"))[0].closest("[role=row]")!;
    expect(zeile.textContent).toContain(i18n.t("budgets.liste.uebertragMarke"));
  });

  it("merkt sich ein Verwerfen nur für diese Karte", async () => {
    await bestand();
    const nutzer = userEvent.setup();
    const erste = rendere(<BudgetsScreen />);
    const karte = karteMit(await screen.findByText(TITEL()));
    await nutzer.click(within(karte).getByRole("button", { name: i18n.t("budgets.uebertragVorschlaege.verwerfen") }));
    await waitFor(() => expect(screen.queryByText(TITEL())).not.toBeInTheDocument());
    // Geschrieben wurde der eigene Schlüssel, nicht der der monatlichen Vorschläge.
    const kv = await sqliteEinstellungenRepository.lesen();
    expect(JSON.parse(kv["ruecklagenvorschlag.ignoriert"])).toEqual(["feldhaus"]);
    expect(kv["budgetvorschlag.ignoriert"]).toBeUndefined();

    // Nach einem Neustart bleibt er weg, und der monatliche Vorschlag steht unverändert da.
    erste.unmount();
    rendere(<BudgetsScreen />);
    expect(await screen.findByText("Dorvik")).toBeInTheDocument();
    expect(screen.queryByText(TITEL())).not.toBeInTheDocument();
  });

  /**
   * Vor der ersten Trennung verwarf man auch diesen Vorschlag über „kein Budget", und das
   * stand im Schlüssel der Budgets. Ohne Migration: er wird mitgelesen.
   */
  it("lässt einen schon früher über „kein Budget“ verworfenen Vorschlag weg", async () => {
    await bestand();
    await sqliteEinstellungenRepository.schreiben("budgetvorschlag.ignoriert", JSON.stringify(["feldhaus"]));
    rendere(<BudgetsScreen />);
    expect(await screen.findByText("Dorvik")).toBeInTheDocument();
    expect(screen.queryByText(TITEL())).not.toBeInTheDocument();
  });
});
