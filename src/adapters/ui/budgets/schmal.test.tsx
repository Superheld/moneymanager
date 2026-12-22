/** @vitest-environment jsdom */
// Budgets schmal: die Liste ordnet sich in CSS um (Name, Betrag und Knöpfe oben, Träger
// und Balken darunter), und die beiden Vorschlagskarten fallen auf zwei Spalten zusammen.
//
// jsdom wendet keine Medienabfragen an (`.kliste-*` in `app.css`): von der Liste lässt
// sich hier nur sagen, dass die Teile im Markup stehen, auf die sich die schmale Form
// stützt — und in der Reihenfolge, in der sie dort gelesen werden. Wie sie stehen, sieht
// man nur am Bildschirm.
//
// `matchMedia` gibt es in jsdom nicht; ohne die Attrappe gilt BREIT (siehe `useSchmal`).
// Gegen die echte In-Memory-SQLite, Namen und Beträge erfunden.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));

import i18n from "../../../i18n/i18n";
import { frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { sqliteBudgetRepository } from "../../persistence/sqliteBudgetRepository";
import { sqliteLedgerRepository } from "../../persistence/sqliteLedgerRepository";
import { sqliteUmsatzRepository } from "../../persistence/sqliteImportRepositories";
import {
  sqliteKategorieRepository,
  sqliteZahlungskontoRepository,
} from "../../persistence/sqliteStammdatenRepositories";
import { BudgetsScreen } from "./BudgetsScreen";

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
 * „Dorvik": Einkäufe in jedem Monat (Vorschlag für ein monatliches Budget). „Feldhaus":
 * zwei grosse Ausgaben im Jahr (Vorschlag mit Übertrag). „Quarnek": hat ein Budget und
 * steht damit in der Liste mit Knöpfen.
 */
async function bestand() {
  await sqliteZahlungskontoRepository.speichern({
    id: "k1", bezeichnung: "Girokonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 250000,
  });
  for (const [id, name] of [["dorvik", "Dorvik"], ["feldhaus", "Feldhaus"], ["quarnek", "Quarnek"]] as const) {
    await sqliteKategorieRepository.speichern({ id, name, defaultCharakter: "Aufwand" });
    await sqliteKategorieRepository.speichern({ id: `${id}-a`, name: `${name} A`, elternId: id, defaultCharakter: "Aufwand" });
  }
  const tage = ["03", "12", "25"];
  for (let i = 0; i < 12; i++) {
    for (const [j, betrag] of [21850, 8740, 13110].entries()) {
      await erfassen(`e-${i}-${j}`, `${monat(i)}-${tage[(i + j) % 3]}`, betrag, "dorvik-a", "Quessel");
    }
  }
  await erfassen("s-1", `${monat(10)}-08`, 60000, "feldhaus-a", "Tarnow");
  await erfassen("s-2", `${monat(4)}-08`, 60000, "feldhaus-a", "Tarnow");
  await sqliteBudgetRepository.speichern({
    id: "b1", kategorieId: "quarnek", kontoId: "k1", betraege: [{ abMonat: monat(12), betrag: 30000 }], art: "monatlich", start: `${monat(12)}-01`,
  });
}

/** Die Karte, deren Titel `titel` ist — der Titel sitzt drei Ebenen unter ihr. */
function karteMit(titel: HTMLElement): HTMLElement {
  return titel.parentElement!.parentElement!.parentElement!;
}

describe("Budgets — schmal", () => {
  it("hält in der Liste die Teile einer Zeile in der Lesereihenfolge der schmalen Form", async () => {
    await bestand();
    schmalStellen();
    rendere(<BudgetsScreen />);

    const zeile = (await screen.findAllByText("Quarnek"))[0].closest("[role=row]") as HTMLElement;
    const teile = [...zeile.querySelectorAll("[role=cell]")].map((z) => z.className.split(" ")[0]);
    // Die schmale Form legt sie per `grid-row` neu: Name, Betrag, Knöpfe oben, Träger und
    // Balken darunter. Sie braucht alle fünf Zellen — fehlte eine, wanderte die nächste
    // auf ihren Platz.
    expect(teile).toEqual(["kliste-name", "kliste-wer", "kliste-mess", "kliste-betrag", "kliste-tun"]);
    expect(within(zeile).getByRole("button", { name: t("budgets.bearbeiten") })).toBeInTheDocument();
    expect(within(zeile).getByRole("button", { name: t("budgets.loeschen") })).toBeInTheDocument();
    // Der Kopf steht im Markup, damit die Tabelle für Vorlesehilfen eine bleibt; schmal
    // blendet ihn CSS aus.
    expect(zeile.closest("[role=table]")!.querySelector(".kliste-kopf")).not.toBeNull();
  });

  it("zeigt bei den Vorschlägen Kategorie, Betrag, bisher, Verlauf und die Knöpfe", async () => {
    await bestand();
    schmalStellen();
    rendere(<BudgetsScreen />);

    const karte = karteMit(await screen.findByText(t("budgets.vorschlaegeTitel")));
    const zeile = within(karte).getByText("Dorvik").closest("tr") as HTMLElement;
    expect(within(karte).getAllByRole("columnheader")).toHaveLength(2);
    expect(zeile.textContent).toContain(t("budgets.spalteBisher"));
    expect(within(zeile).getByRole("button", { name: t("budgets.vorschlagUebernehmen") })).toBeInTheDocument();
    expect(within(zeile).getByRole("button", { name: t("budgets.vorschlagVerwerfen") })).toBeInTheDocument();
  });

  it("zeigt bei den Vorschlägen mit Übertrag Kategorie, Betrag, bisher und die Knöpfe", async () => {
    await bestand();
    schmalStellen();
    rendere(<BudgetsScreen />);

    const karte = karteMit(await screen.findByText(t("budgets.uebertragVorschlaege.titel")));
    const zeile = within(karte).getByText("Feldhaus").closest("tr") as HTMLElement;
    expect(within(karte).getAllByRole("columnheader")).toHaveLength(2);
    // 2 × 600 über zwölf Monate: der Vorschlag ist die Zahl rechts.
    expect(zeile.textContent).toContain("100,00");
    expect(zeile.textContent).toContain(t("budgets.uebertragVorschlaege.spalteBisher"));
    expect(within(zeile).getByRole("button", { name: t("budgets.uebertragVorschlaege.uebernehmen") })).toBeInTheDocument();
    expect(within(zeile).getByRole("button", { name: t("budgets.uebertragVorschlaege.verwerfen") })).toBeInTheDocument();
  });
});
