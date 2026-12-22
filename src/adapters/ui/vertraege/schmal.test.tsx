/** @vitest-environment jsdom */
// Verträge schmal: eine Zeile ist wer, wie viel, wann als Nächstes — dazu die Aktionen der
// Zeile. Alles Übrige (Rhythmus, Kündigung, je Monat, Zahlungen …) steht im Dialog zum
// Bearbeiten und unter der Tabelle, nicht in der schmalen Zeile.
//
// `matchMedia` gibt es in jsdom nicht; ohne die Attrappe gilt BREIT (siehe `useSchmal`).
// Gegen die echte In-Memory-SQLite, Namen und Beträge erfunden.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));

import i18n from "../../../i18n/i18n";
import { klickbareZeile, frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { planzahlungSpeichern } from "../../../testwerkzeug/planzahlung";
import { sqliteLedgerRepository } from "../../persistence/sqliteLedgerRepository";
import { sqliteUmsatzRepository } from "../../persistence/sqliteImportRepositories";
import { sqliteVertragRepository } from "../../persistence/sqliteVertragRepository";
import {
  sqliteVertragserkennungRepository,
  sqliteVertragszuordnungRepository,
} from "../../persistence/sqliteVertragZuordnungRepositories";
import { sqliteZahlungskontoRepository } from "../../persistence/sqliteStammdatenRepositories";
import { VertraegeScreen } from "./VertraegeScreen";

let db: Database;
beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
});
afterEach(() => {
  Reflect.deleteProperty(window, "matchMedia");
});

const t = (schluessel: string, werte?: Record<string, unknown>) => i18n.t(schluessel, werte ?? {}) as string;

function schmalStellen() {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (media: string) => ({
      matches: true, media, onchange: null,
      addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
      addListener() {}, removeListener() {},
    }),
  });
}

const tagVor = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

async function konto() {
  await sqliteZahlungskontoRepository.speichern({
    id: "k1", bezeichnung: "Girokonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 250000,
  });
}

async function zahlung(id: string, datum: string, betrag: number, gegenpartei: string) {
  await sqliteLedgerRepository.speichern({ id, datum, betrag, kontoId: "k1", charakter: "Aufwand", quelle: "import" });
  await sqliteUmsatzRepository.anlegen({
    id: `u-${id}`, laufId: "l1", zahlungskontoId: "k1", buchungstag: datum, betrag, waehrung: "EUR",
    gegenpartei, verwendungszweck: "", rohHash: `h-${id}`, status: "verbucht", istbuchungId: id,
  });
}

/** Ein jährlicher Vertrag: Rhythmus und Kündigungsfrist gibt es, schmal gehören sie nicht in die Zeile. */
async function vertrag() {
  await konto();
  await sqliteVertragRepository.speichern({
    id: "v1", anbieter: "Kesselmann", beginn: "2024-01-01", verlaengerung: "automatisch",
  });
  await planzahlungSpeichern({
    id: "r-v1", bezeichnung: "Kesselmann", betrag: -12000, rhythmus: "jaehrlich",
    startdatum: "2027-03-01", charakter: "Aufwand", kontoId: "k1", vertragId: "v1",
  });
}

describe("Verträge — schmal", () => {
  it("zeigt je Vertrag Anbieter, Betrag und nächste Zahlung samt Aktionen", async () => {
    await vertrag();
    schmalStellen();
    rendere(<VertraegeScreen />);

    const zeile = (await screen.findByText("Kesselmann")).closest("tr") as HTMLElement;
    const tabelle = zeile.closest("table") as HTMLElement;
    // Zwei Spaltenköpfe: Anbieter und Betrag — der Rest ist weg, nicht gequetscht.
    expect(within(tabelle).getAllByRole("columnheader")).toHaveLength(2);
    expect(zeile.textContent).toContain("120,00");
    // „Nächste" trägt seinen Namen, ein blosses Datum sagte nicht, welches.
    expect(zeile.textContent).toContain(t("vertraege.spalteNaechste"));
    // Bearbeiten und Löschen bleiben in der Zeile: der Vertragsdialog kennt kein Löschen.
    expect(within(zeile).getByRole("button", { name: t("vertraege.bearbeiten") })).toBeInTheDocument();
    expect(within(zeile).getByRole("button", { name: t("vertraege.loeschen") })).toBeInTheDocument();
    // Was in der Zeile nicht mehr steht.
    expect(zeile.textContent).not.toContain(t("vertraege.rhythmus.jaehrlich"));
    expect(zeile.textContent).not.toContain(t("vertraege.spalteKuendigenBis"));
    expect(zeile.textContent).not.toContain(t("vertraege.spalteJeMonat"));
    expect(zeile.textContent).not.toContain(t("vertraege.spalteZugeordnet"));
  });

  it("löscht schmal über den Knopf in der Zeile", async () => {
    await vertrag();
    schmalStellen();
    rendere(<VertraegeScreen />);
    const zeile = (await screen.findByText("Kesselmann")).closest("tr") as HTMLElement;

    await userEvent.click(within(zeile).getByRole("button", { name: t("vertraege.loeschen") }));
    await userEvent.click(await screen.findByRole("button", { name: /endgültig löschen/i }));

    await waitFor(async () => expect(await sqliteVertragRepository.alle()).toHaveLength(0));
  });

  it("zeigt bei den Vorschlägen Anbieter, Betrag, Rhythmus und die drei Knöpfe", async () => {
    await konto();
    for (let i = 0; i < 12; i++) await zahlung(`a-${i}`, tagVor(i * 30), -1650, "Vibora GmbH");
    schmalStellen();
    rendere(<VertraegeScreen />);

    const zeile = (await screen.findByText("Vibora GmbH")).closest("tr") as HTMLElement;
    expect(within(zeile.closest("table") as HTMLElement).getAllByRole("columnheader")).toHaveLength(2);
    expect(zeile.textContent).toContain("16,50");
    expect(zeile.textContent).toContain(t("vertraege.rhythmus.monatlich"));
    for (const name of ["vertraege.erkennung.aktion", "vertraege.vorschlagUebernehmen", "vertraege.vorschlagVerwerfen"]) {
      expect(within(zeile).getByRole("button", { name: t(name) })).toBeInTheDocument();
    }
    // Stabilität, Anzahl und letzte Zahlung stehen im Befund hinter „Woran erkannt?".
    expect(zeile.textContent).not.toContain(t("vertraege.spalteLetzte"));
    expect(zeile.textContent).not.toContain(t("vertraege.spalteZahlungen"));
  });

  it("zeigt die Zahlungen eines Vertrags als Datum, Betrag und Charakter", async () => {
    await konto();
    await sqliteVertragRepository.speichern({ id: "v1", anbieter: "Talmberg", beginn: "2026-01-01", verlaengerung: "keine" });
    await sqliteLedgerRepository.speichern({
      id: "b1", datum: "2026-08-11", betrag: -4720, kontoId: "k1", charakter: "Aufwand", quelle: "import",
    });
    await sqliteVertragszuordnungRepository.speichern({ istbuchungId: "b1", vertragId: "v1", herkunft: "manuell" });
    schmalStellen();
    rendere(<VertraegeScreen />);

    await userEvent.click(await klickbareZeile("Talmberg"));
    await screen.findByText(t("vertraege.zahlungenTitel", { anbieter: "Talmberg" }));
    // Der Vertrag hat keine Regel und damit keinen eigenen Betrag: 47,20 steht nur hier.
    const zeile = screen.getByText(/47,20/).closest("tr") as HTMLElement;
    const tabelle = zeile.closest("table") as HTMLElement;
    expect(within(tabelle).getAllByRole("columnheader")).toHaveLength(2);
    expect(zeile.textContent).toContain(t("charakter.Aufwand"));
  });

  it("legt die Folge einer Null an einem Merkmal als Text offen, nicht in ein title", async () => {
    await konto();
    for (let i = 0; i < 3; i++) await zahlung(`o-${i}`, tagVor(i * 30), -4678, "MOBILFUNK GMBH");
    await sqliteVertragRepository.speichern({ id: "v1", anbieter: "Zweitfunk", beginn: "2024-01-01", verlaengerung: "automatisch" });
    await planzahlungSpeichern({
      id: "r-v1", bezeichnung: "Zweitfunk", betrag: -4678, rhythmus: "monatlich",
      startdatum: "2025-01-01", charakter: "Aufwand", kontoId: "k1", vertragId: "v1",
    });
    await sqliteVertragserkennungRepository.speichern({
      vertragId: "v1",
      merkmale: [{ art: "empfaenger", muster: "gibtesnicht*" }, { art: "empfaenger", muster: "mobilfunk*" }],
    });
    schmalStellen();
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Zweitfunk");
    await nutzer.click(await screen.findByRole("button", { name: t("vertraege.bearbeiten") }));
    await nutzer.click(await screen.findByRole("button", { name: /^erkennung/i }));

    // Der Satz steht im Text und ist damit ohne Überfahren erreichbar.
    expect(await screen.findByText(t("vertraege.regel.merkmalTrifftNieHinweis"))).toBeInTheDocument();
  });
});
