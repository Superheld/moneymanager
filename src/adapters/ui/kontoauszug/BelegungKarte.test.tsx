/** @vitest-environment jsdom */
// „Gebunden auf …" im Kontoauszug sagt dasselbe wie die Karten der Bereiche Rücklagen und
// Budgets: mit wem geteilt wird, und dass ein Budget auf einem Konto für den Alltag nur
// gegen den Stand von heute gehalten wird. Von der Oberfläche bis ins Schema, alle Werte
// erfunden.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));

import i18n from "../../../i18n/i18n";
import { frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { KontenScreen } from "./KontenScreen";
import { sqliteBudgetRepository } from "../../persistence/sqliteBudgetRepository";
import { sqliteRuecklagenRepository } from "../../persistence/sqliteRuecklagenRepository";
import { sqliteKategorieRepository, sqliteZahlungskontoRepository } from "../../persistence/sqliteStammdatenRepositories";

let db: Database;
beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
});

/** Der Erste des Monats, `zurueck` Monate vor dem laufenden. */
function monatsanfang(zurueck: number): string {
  const n = new Date();
  const d = new Date(Date.UTC(n.getFullYear(), n.getMonth() - zurueck, 1));
  return d.toISOString().slice(0, 10);
}

/** Die Karte zu ihrem Titel — der Titel sitzt drei Ebenen unter ihrer Fläche. */
async function karte(konto: string): Promise<HTMLElement> {
  const el = await screen.findByText(i18n.t("konten.belegung.titel", { konto }));
  return el.parentElement!.parentElement!.parentElement as HTMLElement;
}

/** Ein Budget mit Übertrag über 200,00, das im laufenden Monat beginnt, auf `kontoId`. */
async function budgetAuf(kontoId: string) {
  await sqliteKategorieRepository.speichern({ id: "kat-n", name: "Rubrik N", defaultCharakter: "Aufwand" });
  await sqliteBudgetRepository.speichern({
    id: "b-n", kategorieId: "kat-n", kontoId, art: "uebertrag", start: monatsanfang(0),
    betraege: [{ abMonat: monatsanfang(0).slice(0, 7), betrag: 20000 }],
  });
}

describe("Kontoauszug — Gebunden auf …", () => {
  it("sagt bei einem Budget auf dem Girokonto, dass gegen den Stand von heute gemessen wird", async () => {
    await sqliteZahlungskontoRepository.speichern({ id: "giro", bezeichnung: "Hauskonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 60000 });
    await budgetAuf("giro");
    rendere(<KontenScreen onNavigate={() => {}} />);
    const k = await karte("Hauskonto");
    expect(k.textContent).toContain("Rubrik N");
    expect(k.textContent).toContain(i18n.t("konten.belegung.tagesstand"));
  });

  it("nennt auf einem geteilten Konto beide Ansprüche mit ihrer Art — ohne den Satz zum Tagesstand", async () => {
    await sqliteZahlungskontoRepository.speichern({ id: "tg", bezeichnung: "Festkonto", typ: "Tagesgeld", klasse: "ruecklage", inhaberIds: [], saldo: 60000 });
    await budgetAuf("tg");
    // 50,00 seit zwei Monaten → 100,00.
    await sqliteRuecklagenRepository.speichern({ id: "r-lohne", bezeichnung: "Lohne", rate: 5000, beginn: monatsanfang(2), kontoId: "tg" });
    rendere(<KontenScreen onNavigate={() => {}} />);
    const k = await karte("Festkonto");
    expect(k.textContent).toContain(`Lohne · ${i18n.t("konten.belegung.art.ruecklage")}`);
    expect(k.textContent).toContain(`Rubrik N · ${i18n.t("konten.belegung.art.budget")}`);
    expect(k.textContent).not.toContain(i18n.t("konten.belegung.tagesstand"));
  });
});
