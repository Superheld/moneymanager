/** @vitest-environment jsdom */
// Die Karte „Wo das Geld der Budgets liegt" im Bereich Budgets — das Gegenstück zu „Wo
// das Geld liegt" im Bereich Rücklagen. Von der Oberfläche bis ins Schema, alle Werte
// erfunden.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));

import i18n from "../../../i18n/i18n";
import { frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { BudgetsScreen } from "./BudgetsScreen";
import { sqliteRuecklagenRepository } from "../../persistence/sqliteRuecklagenRepository";
import { sqliteBudgetRepository } from "../../persistence/sqliteBudgetRepository";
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

const kategorie = (id: string, name: string) => sqliteKategorieRepository.speichern({ id, name, defaultCharakter: "Aufwand" });

/** Ein Budget mit Übertrag, das im laufenden Monat beginnt: sein Stand ist der Betrag. */
const uebertrag = (id: string, kategorieId: string, betrag: number, kontoId?: string) =>
  sqliteBudgetRepository.speichern({
    id, kategorieId, ...(kontoId ? { kontoId } : {}), art: "uebertrag", start: monatsanfang(0),
    betraege: [{ abMonat: monatsanfang(0).slice(0, 7), betrag }],
  });

/**
 * Derselbe Bestand wie in `ruecklagen/GeldJeKontoKarte.test.tsx`: auf dem Sparkonto
 * liegen 100,00, die Rücklage „Ostend" beansprucht 100,00 (50,00 seit zwei Monaten), das
 * Budget an „Rubrik Q" 300,00 — ein Viertel ist gedeckt.
 */
async function geteiltesKonto() {
  await sqliteZahlungskontoRepository.speichern({ id: "spar", bezeichnung: "Sparkonto", typ: "Tagesgeld", klasse: "sparen", inhaberIds: [], saldo: 10000 });
  await kategorie("kat-q", "Rubrik Q");
  await sqliteRuecklagenRepository.speichern({ id: "r-ostend", bezeichnung: "Ostend", rate: 5000, beginn: monatsanfang(2), kontoId: "spar" });
  await uebertrag("b-q", "kat-q", 30000, "spar");
}

const titel = () => i18n.t("budgets.belegung.titel");

/** Die Karte zu ihrem Titel — der Titel sitzt drei Ebenen unter ihrer Fläche. */
async function karte(): Promise<HTMLElement> {
  const el = await screen.findByText(titel());
  return el.parentElement!.parentElement!.parentElement as HTMLElement;
}

describe("Budgets — Wo das Geld der Budgets liegt", () => {
  it("zeigt am geteilten Konto dieselbe anteilige Deckung wie der Bereich Rücklagen und nennt die Rücklage", async () => {
    await geteiltesKonto();
    rendere(<BudgetsScreen />);
    await karte();

    const spar = await screen.findByRole("region", { name: "Sparkonto" });
    const zeile = (name: string) => within(spar).getByText(name).closest("[role=row], tr") as HTMLElement;
    expect(zeile("Rubrik Q").textContent).toContain(i18n.t("konten.belegung.art.budget"));
    expect(zeile("Rubrik Q").textContent).toMatch(/300,00.*75,00/);
    expect(zeile("Ostend").textContent).toContain(i18n.t("konten.belegung.art.ruecklage"));
    expect(zeile("Ostend").textContent).toMatch(/100,00.*25,00/);
    // Stand, gebunden, frei — und der Satz aus dem Kontoauszug: es fehlen 300,00, 25 %.
    expect(spar.textContent).toContain(i18n.t("konten.belegung.stand"));
    expect(spar.textContent).toMatch(/400,00/);
    expect(spar.textContent).toMatch(/25 %/);
    const geteilt = spar.querySelectorAll("p")[1];
    expect(geteilt.textContent).toMatch(/100,00/);
    expect(geteilt.textContent).toMatch(/300,00/);
  });

  it("führt nur Konten mit einem Budget und nennt die Budgets ohne Konto in einem Satz", async () => {
    await geteiltesKonto();
    // Ein Konto, auf dem nur eine Rücklage liegt — es gehört in den anderen Bereich.
    await sqliteZahlungskontoRepository.speichern({ id: "tg", bezeichnung: "Tagesgeld", typ: "Tagesgeld", klasse: "ruecklage", inhaberIds: [], saldo: 100000 });
    await sqliteRuecklagenRepository.speichern({ id: "r-kalmbach", bezeichnung: "Kalmbach", rate: 10000, beginn: monatsanfang(3), kontoId: "tg" });
    await kategorie("kat-w", "Rubrik W");
    await uebertrag("b-w", "kat-w", 4000);
    rendere(<BudgetsScreen />);

    const k = await karte();
    expect(screen.queryByRole("region", { name: "Tagesgeld" })).toBeNull();
    expect(k.textContent).not.toContain("Kalmbach");
    expect(k.textContent).toContain(i18n.t("budgets.belegung.ohneKonto", { count: 1, namen: "Rubrik W" }));
  });

  // Ein Budget auf dem Girokonto: sein Stand ist Rechnung, der Kontostand schwankt mit
  // jeder Zahlung. Das gehört offen an die Zahlen — aber nur dort.
  it("sagt bei einem Budget auf einem liquiden Konto, dass gegen den Stand von heute gemessen wird", async () => {
    await geteiltesKonto();
    await sqliteZahlungskontoRepository.speichern({ id: "giro", bezeichnung: "Girokonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 90000 });
    await kategorie("kat-v", "Rubrik V");
    await uebertrag("b-v", "kat-v", 20000, "giro");
    rendere(<BudgetsScreen />);
    await karte();

    const giro = await screen.findByRole("region", { name: "Girokonto" });
    expect(giro.textContent).toContain(i18n.t("konten.belegung.tagesstand"));
    // Voll gedeckt und allein: 700,00 frei, kein Satz übers Teilen.
    expect(giro.textContent).toMatch(/700,00/);
    expect(giro.querySelectorAll("p")).toHaveLength(1);
    expect(screen.getByRole("region", { name: "Sparkonto" }).textContent).not.toContain(i18n.t("konten.belegung.tagesstand"));
  });

  it("fehlt, wenn es nur monatliche Budgets gibt", async () => {
    await sqliteZahlungskontoRepository.speichern({ id: "giro", bezeichnung: "Girokonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 90000 });
    await kategorie("kat-u", "Rubrik U");
    await sqliteBudgetRepository.speichern({
      id: "b-u", kategorieId: "kat-u", kontoId: "giro", art: "monatlich", start: monatsanfang(0),
      betraege: [{ abMonat: monatsanfang(0).slice(0, 7), betrag: 15000 }],
    });
    rendere(<BudgetsScreen />);
    // Die Liste steht da (die Kategorie in ihrer Zeile), die Karte nicht.
    await screen.findAllByText("Rubrik U");
    expect(screen.queryByText(titel())).toBeNull();
  });
});
