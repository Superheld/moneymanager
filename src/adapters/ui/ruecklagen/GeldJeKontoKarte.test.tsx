/** @vitest-environment jsdom */
// Der Bereich Rücklagen über beide Formen: die Kennzahlen oben und die Karte „Wo das Geld
// liegt". Von der Oberfläche bis ins Schema, alle Werte erfunden.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));

import i18n from "../../../i18n/i18n";
import { frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { planzahlungSpeichern } from "../../../testwerkzeug/planzahlung";
import { RuecklagenScreen } from "./RuecklagenScreen";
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

/**
 * Zwei Konten mit Ansprüchen und eine Rücklage ohne Konto:
 *  - Tagesgeld (1.000,00): „Kalmbach" von Hand, 100,00 seit drei Monaten → 300,00, gedeckt.
 *  - Sparkonto (100,00): „Rubrik Q" über die Kategorie, 300,00 im laufenden Monat → Rest
 *    300,00, davon nur 100,00 da — es fehlen 200,00.
 *  - „Wendhausen" von Hand ohne Konto, 20,00 seit zwei Monaten → 40,00.
 */
async function bestand() {
  await sqliteZahlungskontoRepository.speichern({ id: "tg", bezeichnung: "Tagesgeld", typ: "Tagesgeld", klasse: "ruecklage", inhaberIds: [], saldo: 100000 });
  await sqliteZahlungskontoRepository.speichern({ id: "spar", bezeichnung: "Sparkonto", typ: "Tagesgeld", klasse: "sparen", inhaberIds: [], saldo: 10000 });
  await sqliteKategorieRepository.speichern({ id: "kat-q", name: "Rubrik Q", defaultCharakter: "Aufwand" });
  await sqliteRuecklagenRepository.speichern({ id: "r-kalmbach", bezeichnung: "Kalmbach", rate: 10000, beginn: monatsanfang(3), kontoId: "tg" });
  await sqliteRuecklagenRepository.speichern({ id: "r-wendhausen", bezeichnung: "Wendhausen", rate: 2000, beginn: monatsanfang(2) });
  await sqliteRuecklagenRepository.speichern({ id: "r-ostend", bezeichnung: "Ostend", rate: 5000, beginn: monatsanfang(2), kontoId: "spar" });
  // Ein Budget mit Übertrag auf demselben Sparkonto: es teilt sich das Geld dort mit der
  // Rücklage, zählt aber in keiner Kennzahl dieses Bereichs.
  await sqliteBudgetRepository.speichern({
    id: "b-q", kategorieId: "kat-q", kontoId: "spar", art: "uebertrag", start: monatsanfang(0),
    betraege: [{ abMonat: monatsanfang(0).slice(0, 7), betrag: 30000 }],
  });
}

/** Die Karte zu einem Titel — der Titel sitzt drei Ebenen unter ihrer Fläche. */
async function karte(titel: string): Promise<HTMLElement> {
  const el = await screen.findByText(titel);
  return el.parentElement!.parentElement!.parentElement as HTMLElement;
}

/** Wechselt in einen Reiter des Bereichs — er steht erst da, wenn die Sicht geladen ist. */
async function reiter(id: string): Promise<void> {
  await userEvent.click(await screen.findByRole("tab", { name: i18n.t(`ruecklagen.register.${id}`) }));
}

describe("Rücklagen — Kennzahlen", () => {
  it("zählt nur Rücklagen in Soll, Gedecktes, Deckung und Bedarf — das Budget mit Übertrag nicht", async () => {
    await bestand();
    rendere(<RuecklagenScreen />);
    const stand = await karte(i18n.t("ruecklagen.standTitel"));
    // Soll: 300,00 + 40,00 (ohne Konto) + 100,00 = 440,00 — ohne die 300,00 des Budgets.
    await waitFor(() => expect(stand.textContent).toMatch(/440,00/));
    // Da: 300,00 auf dem Tagesgeld + 25,00 auf dem Sparkonto (dort liegen 100,00, und
    // beansprucht sind 400,00: ein Viertel ist gedeckt). Deckung 325 / 400 → 81 %.
    expect(stand.textContent).toMatch(/325,00/);
    expect(stand.textContent).toMatch(/81/);
    // Bedarf diesen Monat: 100,00 + 20,00 + 50,00 — in der Zeile oben und im Reiter daneben.
    expect(stand.textContent).toMatch(/170,00/);
    await reiter("geld");
    const fluss = await karte(i18n.t("ruecklagen.flussTitel"));
    expect(fluss.textContent).toMatch(/170,00/);
  });

  it("nennt unter den drei Zahlen den Vertrag, der die Rücklagen füllt", async () => {
    await bestand();
    await sqliteZahlungskontoRepository.speichern({ id: "giro", bezeichnung: "Girokonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0 });
    await planzahlungSpeichern({
      id: "v-ostrau", bezeichnung: "Dauerauftrag Ostrau", betrag: -25000, rhythmus: "monatlich",
      startdatum: monatsanfang(6), charakter: "Umschichtung", kontoId: "giro", gegenkontoId: "tg",
    });
    rendere(<RuecklagenScreen />);
    await reiter("geld");
    const fluss = await karte(i18n.t("ruecklagen.flussTitel"));
    await waitFor(() => expect(fluss.textContent).toContain("Dauerauftrag Ostrau"));
    expect(fluss.textContent).toContain(i18n.t("ruecklagen.flussPlanListe"));
    expect(fluss.textContent).toContain(i18n.t("ruecklagen.flussPlanWeg", { von: "Girokonto", nach: "Tagesgeld" }));
    expect(fluss.textContent).toMatch(/250,00/);
  });

  // Ein Budget mit Übertrag ist keine Rücklage. Gibt es NUR solche, ist der Bereich leer.
  it("zeigt den leeren Bereich, wenn es nur Budgets mit Übertrag gibt", async () => {
    await sqliteZahlungskontoRepository.speichern({ id: "spar", bezeichnung: "Sparkonto", typ: "Tagesgeld", klasse: "sparen", inhaberIds: [], saldo: 50000 });
    await sqliteKategorieRepository.speichern({ id: "kat-z", name: "Rubrik Z", defaultCharakter: "Aufwand" });
    await sqliteBudgetRepository.speichern({
      id: "b-z", kategorieId: "kat-z", kontoId: "spar", art: "uebertrag", start: monatsanfang(0),
      betraege: [{ abMonat: monatsanfang(0).slice(0, 7), betrag: 12000 }],
    });
    rendere(<RuecklagenScreen />);
    expect(await screen.findByText(i18n.t("ruecklagen.leerErklaerung"))).toBeInTheDocument();
    expect(screen.queryByText(i18n.t("ruecklagen.standTitel"))).not.toBeInTheDocument();
    expect(screen.queryByText("Rubrik Z")).not.toBeInTheDocument();
  });
});

describe("Rücklagen — Wo das Geld liegt", () => {
  it("zeigt je Konto alles, was dort gebunden ist, was gedeckt ist und was fehlt", async () => {
    await bestand();
    rendere(<RuecklagenScreen />);
    await reiter("geld");
    await karte(i18n.t("ruecklagen.geldJeKonto.titel"));

    const tg = await screen.findByRole("region", { name: "Tagesgeld" });
    expect(tg.textContent).toContain("Kalmbach");
    expect(tg.textContent).toMatch(/300,00/);
    // Voll gedeckt: keine Spalte „gedeckt", kein Satz, was fehlt.
    expect(within(tg).getAllByRole("columnheader")).toHaveLength(2);

    const spar = screen.getByRole("region", { name: "Sparkonto" });
    // Die Rücklage und das Budget mit Übertrag, das sich das Konto mit ihr teilt.
    expect(spar.textContent).toContain("Ostend");
    expect(spar.textContent).toContain("Rubrik Q");
    expect(within(spar).getAllByRole("columnheader").map((h) => h.textContent)).toContainEqual(expect.stringContaining(i18n.t("konten.belegung.spalteGedeckt")));
    // Es fehlen 300,00 — der Satz aus dem Kontoauszug.
    expect(spar.textContent).toMatch(/300,00/);
    expect(spar.textContent).toMatch(/25 %/);
  });

  // Derselbe Bestand wie in `budgets/BudgetbelegungKarte.test.tsx`: auf dem Sparkonto
  // liegen 100,00, beansprucht sind 100,00 (Rücklage) und 300,00 (Budget) — beide
  // Bereiche müssen dort 25,00 und 75,00 als gedeckt zeigen und den anderen nennen.
  it("sagt am geteilten Konto, dass dort auch Geld für Budgets gebunden ist und wie viel", async () => {
    await bestand();
    rendere(<RuecklagenScreen />);
    await reiter("geld");

    const spar = await screen.findByRole("region", { name: "Sparkonto" });
    const zeile = (name: string) => within(spar).getByText(name).closest("[role=row], tr") as HTMLElement;
    expect(zeile("Ostend").textContent).toContain(i18n.t("konten.belegung.art.ruecklage"));
    expect(zeile("Ostend").textContent).toMatch(/100,00.*25,00/);
    expect(zeile("Rubrik Q").textContent).toContain(i18n.t("konten.belegung.art.budget"));
    expect(zeile("Rubrik Q").textContent).toMatch(/300,00.*75,00/);
    const geteilt = spar.querySelectorAll("p")[1];
    expect(geteilt.textContent).toMatch(/100,00/);
    expect(geteilt.textContent).toMatch(/300,00/);
    // Ein Sparkonto ist kein Konto für den Alltag: der Satz zum Tagesstand fehlt.
    expect(spar.textContent).not.toContain(i18n.t("konten.belegung.tagesstand"));

    // Auf dem Tagesgeld liegt nur eine Rücklage: keine Art an der Zeile, kein Satz.
    const tg = screen.getByRole("region", { name: "Tagesgeld" });
    expect(tg.textContent).not.toContain(i18n.t("konten.belegung.art.ruecklage"));
    expect(tg.querySelectorAll("p")).toHaveLength(0);
  });

  it("zählt am Tacho nicht mit, was auf den Rücklagenkonten für Budgets gebunden ist, und nennt es", async () => {
    await bestand();
    rendere(<RuecklagenScreen />);
    await reiter("geld");
    const tacho = await karte(i18n.t("ruecklagen.mindestTitel"));
    // Auf den Rücklagenkonten liegen 1.000,00 + 100,00; 75,00 davon rechnet die Belegung
    // dem Budget zu. Gemessen werden 1.025,00, und die 75,00 stehen daneben.
    await waitFor(() => expect(tacho.textContent).toMatch(/1\.025,00/));
    expect(tacho.textContent).not.toMatch(/1\.100,00/);
    const hinweis = [...tacho.querySelectorAll(".hinweis")].map((h) => h.textContent ?? "").find((h) => h.includes(i18n.t("konten.belegung.abgezogenWeitere", { betrag: "" }).trim()));
    expect(hinweis).toMatch(/75,00/);
  });

  it("sagt an den Kennzahlen, warum die Deckung unter dem Kontostand liegt", async () => {
    await bestand();
    rendere(<RuecklagenScreen />);
    const stand = await karte(i18n.t("ruecklagen.standTitel"));
    await waitFor(() => expect(stand.textContent).toMatch(/325,00/));
    const hinweise = [...stand.querySelectorAll(".hinweis")].map((h) => h.textContent ?? "");
    expect(hinweise.some((h) => /300,00/.test(h))).toBe(true);
  });

  it("nennt eine Rücklage ohne Konto und öffnet sie zum Bearbeiten", async () => {
    const nutzer = userEvent.setup();
    await bestand();
    rendere(<RuecklagenScreen />);
    await reiter("geld");

    const ohne = await screen.findByRole("region", { name: i18n.t("ruecklagen.geldJeKonto.ohneKontoTitel") });
    expect(ohne.textContent).toContain("Wendhausen");
    expect(ohne.textContent).toMatch(/40,00/);
    // Die mit Konto stehen dort nicht.
    expect(ohne.textContent).not.toContain("Kalmbach");
    expect(ohne.textContent).not.toContain("Rubrik Q");

    await nutzer.click(within(ohne).getByText("Wendhausen"));
    const dialog = await screen.findByRole("dialog");
    const [name] = within(dialog).getAllByRole("textbox");
    expect((name as HTMLInputElement).value).toBe("Wendhausen");
  });

  it("fehlt, wenn keine Rücklage etwas beansprucht und keine ohne Konto ist", async () => {
    await sqliteZahlungskontoRepository.speichern({ id: "tg", bezeichnung: "Tagesgeld", typ: "Tagesgeld", klasse: "ruecklage", inhaberIds: [], saldo: 100000 });
    rendere(<RuecklagenScreen />);
    await reiter("geld");
    await screen.findByText(i18n.t("ruecklagen.mindestTitel"));
    expect(screen.queryByText(i18n.t("ruecklagen.geldJeKonto.titel"))).toBeNull();
  });

  it("sagt ohne ein Budget auf den Konten nichts über Budgets", async () => {
    await sqliteZahlungskontoRepository.speichern({ id: "tg", bezeichnung: "Tagesgeld", typ: "Tagesgeld", klasse: "ruecklage", inhaberIds: [], saldo: 5000 });
    // 100,00 seit drei Monaten gegen 50,00 auf dem Konto: unterdeckt, aber allein.
    await sqliteRuecklagenRepository.speichern({ id: "r-brakel", bezeichnung: "Brakel", rate: 10000, beginn: monatsanfang(3), kontoId: "tg" });
    rendere(<RuecklagenScreen />);
    const stand = await karte(i18n.t("ruecklagen.standTitel"));
    await waitFor(() => expect(stand.textContent).toMatch(/300,00/));
    expect(stand.querySelectorAll(".hinweis")).toHaveLength(0);
    await reiter("geld");
    const tacho = await karte(i18n.t("ruecklagen.mindestTitel"));
    expect(tacho.textContent).not.toMatch(/Budget/);
  });
});
