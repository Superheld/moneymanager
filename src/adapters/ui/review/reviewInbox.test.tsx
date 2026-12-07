/** @vitest-environment jsdom */
// Die Import-Inbox als einzige Vorstufe — was der Dateiimport bringt, wird vorher geprüft.
//
// Der Dublettenverdacht hing bis 2026-08-20 nur am Konto-Block „Neu von der Bank". Den
// gibt es nicht mehr; die Prüfung, die den Dateiimport absichert, muss also hier stehen.
//
// Namen und Beträge sind erfunden — das Repo ist öffentlich.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));

import { frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { ReviewScreen } from "./ReviewScreen";
import {
  sqliteImportLaufRepository as laufRepo,
  sqliteUmsatzRepository as umsatzRepo,
} from "../../persistence/sqliteImportRepositories";
import {
  sqliteKategorieRepository as kategorieRepo,
  sqliteZahlungskontoRepository as kontoRepo,
} from "../../persistence/sqliteStammdatenRepositories";
import i18n from "../../../i18n/i18n";

let db: Database;

beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
});

const GEMEINSAM = {
  zahlungskontoId: "k1", buchungstag: "2026-08-11", betrag: -5700, waehrung: "EUR",
  gegenpartei: "Musterladen", verwendungszweck: "Musterladen, Musterstadt",
};

async function grunddaten() {
  await kontoRepo.speichern({ id: "k1", bezeichnung: "Girokonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0 });
  await laufRepo.speichern({ id: "l-datei", quelle: "finanzguru", zeitpunkt: "2026-08-19T09:00:00Z", eingelesen: 1, neu: 1, duplikate: 0 });
  await laufRepo.speichern({ id: "l-bank", quelle: "fints", zeitpunkt: "2026-08-18T09:00:00Z", eingelesen: 1, neu: 1, duplikate: 0 });
}

describe("Import-Inbox", () => {
  it("meldet an der Zeile, dass es sie womöglich schon gibt", async () => {
    await grunddaten();
    // Die Bank hat dieselbe Zahlung schon gebracht und sie ist längst gebucht.
    await umsatzRepo.anlegen({
      ...GEMEINSAM, id: "u-bank", laufId: "l-bank", rohHash: "h-bank",
      status: "verbucht", istbuchungId: "b-bank",
    });
    // Und jetzt kommt sie aus einer Datei noch einmal herein.
    await umsatzRepo.anlegen({
      ...GEMEINSAM, id: "u-datei", laufId: "l-datei", rohHash: "h-datei", status: "neu",
    });

    rendere(<ReviewScreen />);

    await waitFor(async () => {
      expect(await screen.findByText(/steht schon drin|könnte doppelt sein/)).toBeInTheDocument();
    });
    // Mit Begründung — eine Markierung ohne Grund ist nicht überprüfbar.
    expect(await screen.findByText(/Gründe:/)).toBeInTheDocument();
    // Und der Hinweis nennt den Zustand des Gegenstücks.
    expect(await screen.findByText(/bereits gebucht/)).toBeInTheDocument();
  });

  it("schweigt bei einer Zeile ohne Gegenstück", async () => {
    await grunddaten();
    await umsatzRepo.anlegen({
      ...GEMEINSAM, id: "u-datei", laufId: "l-datei", rohHash: "h-datei", status: "neu",
    });

    rendere(<ReviewScreen />);

    await screen.findByText("Musterladen");
    expect(screen.queryByText(/steht schon drin|könnte doppelt sein/)).not.toBeInTheDocument();
  });
});

describe("Mehrere Zeilen auf einmal", () => {
  /** Zwei offene Zeilen und ein Katalog, aus dem gewählt werden kann. */
  async function stapel() {
    await grunddaten();
    await kategorieRepo.speichern({ id: "k-le", name: "Lebensmittel", defaultCharakter: "Aufwand" });
    await umsatzRepo.anlegen({
      ...GEMEINSAM, id: "u-1", laufId: "l-datei", rohHash: "h-1", status: "neu",
      gegenpartei: "Kesselmann",
    });
    await umsatzRepo.anlegen({
      ...GEMEINSAM, id: "u-2", laufId: "l-datei", rohHash: "h-2", status: "neu",
      gegenpartei: "Vibora",
    });
  }

  /** Schaltet den Sammelmodus ein und markiert alles, was gerade dasteht. */
  async function alleMarkieren(nutzer: ReturnType<typeof userEvent.setup>) {
    await nutzer.click(await screen.findByRole("checkbox", { name: i18n.t("review.sammel.modus") }));
    await nutzer.click(await screen.findByRole("checkbox", { name: i18n.t("review.sammel.alleWaehlen") }));
  }

  it("zeigt die Kästchen erst, wenn man den Modus einschaltet", async () => {
    // Sonst trüge jede Zeile für immer ein Kästchen, das man in den meisten Sitzungen
    // nicht braucht — die Inbox ist die Ansicht, in der man ZEILENWEISE arbeitet.
    await stapel();
    const nutzer = userEvent.setup();
    rendere(<ReviewScreen />);

    await screen.findByText("Kesselmann");
    expect(screen.queryByRole("checkbox", { name: i18n.t("review.sammel.zeileWaehlen") })).not.toBeInTheDocument();

    await nutzer.click(await screen.findByRole("checkbox", { name: i18n.t("review.sammel.modus") }));
    expect(await screen.findAllByRole("checkbox", { name: i18n.t("review.sammel.zeileWaehlen") })).toHaveLength(2);
  });

  it("setzt die Kategorie an allen markierten Zeilen", async () => {
    // **Der Kern der Sammelbearbeitung.** Was die Übersetzung der Quelle nicht abdeckt,
    // bliebe sonst Zeile für Zeile liegen — und was Zeile für Zeile zu tun ist, bleibt
    // bei einem Jahresexport einfach liegen.
    await stapel();
    const nutzer = userEvent.setup();
    rendere(<ReviewScreen />);
    await screen.findByText("Kesselmann");
    await alleMarkieren(nutzer);

    await nutzer.click(await screen.findByLabelText(i18n.t("review.sammel.kategorieSetzen")));
    const treffer = await screen.findAllByText("Lebensmittel");
    await nutzer.click(treffer[treffer.length - 1]);

    await waitFor(async () => {
      const alle = await umsatzRepo.alle();
      expect(alle.map((u) => u.vorschlag?.kategorieId)).toEqual(["k-le", "k-le"]);
    });
    // Von Hand gesetzt — daran hängt, dass ein Training das als Korrektur lesen darf.
    expect((await umsatzRepo.alle())[0].vorschlag?.quelle).toBe("manuell");
  });

  it("legt alle markierten Zeilen auf einmal weg", async () => {
    await stapel();
    const nutzer = userEvent.setup();
    rendere(<ReviewScreen />);
    await screen.findByText("Kesselmann");
    await alleMarkieren(nutzer);

    await nutzer.click(await screen.findByText(i18n.t("review.sammel.weglegen", { n: 2 })));

    // Weggelegt heisst NICHT gelöscht: die Zeilen stehen weiter in der Datenbank und
    // zählen bei der nächsten Dublettenprüfung mit.
    await waitFor(async () => {
      const alle = await umsatzRepo.alle();
      expect(alle.filter((u) => u.status === "verworfen")).toHaveLength(2);
    });
  });

  it("lässt eine Umbuchung in Ruhe und sagt das vorher", async () => {
    // **Die Regel, die der Sammelweg nicht aushebeln darf.** Die Einzelansicht bietet bei
    // einer Umbuchung gar keine Kategoriewahl an.
    await grunddaten();
    await kategorieRepo.speichern({ id: "k-le", name: "Lebensmittel", defaultCharakter: "Aufwand" });
    await umsatzRepo.anlegen({
      ...GEMEINSAM, id: "u-um", laufId: "l-datei", rohHash: "h-um", status: "neu",
      gegenpartei: "Eigenes Konto",
      vorschlag: { charakter: "Umschichtung", quelle: "umbuchung" },
    });

    const nutzer = userEvent.setup();
    rendere(<ReviewScreen />);
    await screen.findByText("Eigenes Konto");
    await alleMarkieren(nutzer);

    expect(
      await screen.findByText(i18n.t("review.sammel.umbuchungHinweis", { n: 1 })),
    ).toBeInTheDocument();
  });
});

describe("Zeilen weglegen und eingrenzen", () => {
  async function zwei() {
    await grunddaten();
    await umsatzRepo.anlegen({ ...GEMEINSAM, id: "u-a", laufId: "l-datei", rohHash: "h-a", status: "neu", gegenpartei: "Ohlert" });
    await umsatzRepo.anlegen({ ...GEMEINSAM, id: "u-b", laufId: "l-datei", rohHash: "h-b", status: "neu", gegenpartei: "Halvern" });
  }

  it("legt eine einzelne Zeile weg — sie bleibt in der Datenbank, nur nicht im Stapel", async () => {
    await zwei();
    const nutzer = userEvent.setup();
    rendere(<ReviewScreen />);
    await screen.findByText("Ohlert");

    await nutzer.click(screen.getAllByRole("button", { name: i18n.t("review.zeileVerwerfen") })[0]);

    await waitFor(() => expect(screen.queryByText("Ohlert")).not.toBeInTheDocument());
    const alle = await umsatzRepo.alle();
    expect(alle.find((u) => u.id === "u-a")?.status).toBe("verworfen");
  });

  it("legt den Rest erst nach der Nachfrage weg", async () => {
    await zwei();
    const nutzer = userEvent.setup();
    rendere(<ReviewScreen />);
    await screen.findByText("Ohlert");

    await nutzer.click(screen.getByRole("button", { name: new RegExp(i18n.t("review.restVerwerfen")) }));
    expect((await umsatzRepo.alle()).every((u) => u.status !== "verworfen")).toBe(true);
    await nutzer.click(await screen.findByRole("button", { name: i18n.t("review.verwerfenJa") }));

    await waitFor(async () => expect((await umsatzRepo.alle()).every((u) => u.status === "verworfen")).toBe(true));
  });

  it("grenzt über die Suche ein", async () => {
    await zwei();
    const nutzer = userEvent.setup();
    rendere(<ReviewScreen />);
    await screen.findByText("Ohlert");
    await nutzer.type(screen.getByPlaceholderText(i18n.t("review.suche")), "halv");
    await waitFor(() => expect(screen.queryByText("Ohlert")).not.toBeInTheDocument());
    expect(screen.getByText("Halvern")).toBeInTheDocument();
  });

  /**
   * Das Suchfeld trägt die Form der Tabellenfilter und keinen eigenen Inline-Stil: der
   * kannte keine Breite und stand schmal in 13 px — iOS zoomte beim Antippen. Ob die
   * Klasse schmal 16 px und 44 px Höhe hat, prüft `trefferflaechen.test.ts`.
   */
  it("gibt dem Suchfeld die Form eines Tabellenfilters", async () => {
    await zwei();
    rendere(<ReviewScreen />);
    await screen.findByText("Ohlert");
    const suche = screen.getByPlaceholderText(i18n.t("review.suche"));
    expect(suche).toHaveClass("field", "tabellenfilter");
    expect(suche.style.fontSize).toBe("");
  });
});

describe("Ein langer Stapel kommt seitenweise", () => {
  /**
   * Mehr Zeilen, als eine Seite trägt — wie nach dem Import einer Ausfuhr über Jahre. Bis
   * 2026-12-07 kam alles auf einmal und wurde hier in Seiten geteilt; jetzt holt
   * „Weitere laden" den nächsten Ausschnitt (`inbox`).
   */
  async function lang(n: number) {
    await grunddaten();
    for (let i = 0; i < n; i++) {
      await umsatzRepo.anlegen({
        ...GEMEINSAM, id: `u-${i}`, laufId: "l-datei", rohHash: `h-${i}`, status: "neu",
        gegenpartei: `Quessel ${String(i).padStart(3, "0")}`, buchungstag: `2026-0${1 + (i % 8)}-1${i % 10}`,
      });
    }
  }

  it("zeigt die erste Seite, die Zahl aller Treffer und holt den Rest nach", async () => {
    await lang(130);
    const nutzer = userEvent.setup();
    rendere(<ReviewScreen />);

    expect(await screen.findByText(i18n.t("weitereLaden.stand", { geladen: 100, gesamt: 130 }))).toBeInTheDocument();
    expect(screen.getByText(i18n.t("review.treffer", { n: 130 }))).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: i18n.t("review.zeileVerwerfen") })).toHaveLength(100);

    await nutzer.click(screen.getByRole("button", { name: i18n.t("weitereLaden.knopf") }));

    await waitFor(() => expect(screen.getAllByRole("button", { name: i18n.t("review.zeileVerwerfen") })).toHaveLength(130));
    expect(screen.queryByRole("button", { name: i18n.t("weitereLaden.knopf") })).not.toBeInTheDocument();
  });

  it("markiert nur das Geladene und sagt das — Rest weglegen trifft dagegen alles", async () => {
    await lang(130);
    const nutzer = userEvent.setup();
    rendere(<ReviewScreen />);
    await screen.findByText(i18n.t("weitereLaden.stand", { geladen: 100, gesamt: 130 }));

    await nutzer.click(await screen.findByRole("checkbox", { name: i18n.t("review.sammel.modus") }));
    await nutzer.click(await screen.findByRole("checkbox", { name: i18n.t("review.sammel.alleWaehlen") }));
    expect(await screen.findByText(i18n.t("review.sammel.gewaehlt", { n: 100 }))).toBeInTheDocument();
    expect(screen.getByText(i18n.t("review.sammel.nurGeladene", { geladen: 100, gesamt: 130 }))).toBeInTheDocument();
    await nutzer.click(screen.getByRole("button", { name: i18n.t("review.sammel.aufheben") }));

    // „Der Rest" meint alles, was zum Filter passt, nicht nur die geladene Seite.
    await nutzer.click(screen.getByRole("button", { name: new RegExp(i18n.t("review.restVerwerfen")) }));
    expect(await screen.findByText(i18n.t("review.verwerfenFrage", { n: 130 }))).toBeInTheDocument();
    await nutzer.click(screen.getByRole("button", { name: i18n.t("review.verwerfenJa") }));

    await waitFor(async () => expect((await umsatzRepo.alle()).filter((u) => u.status === "verworfen")).toHaveLength(130));
    // Danach steht der Rückweg mit allen da, geholt erst beim Aufklappen.
    const rueckweg = await screen.findByRole("button", { name: i18n.t("review.weggelegt.titel", { n: 130 }) });
    await nutzer.click(rueckweg);
    expect(await screen.findByText(i18n.t("weitereLaden.stand", { geladen: 100, gesamt: 130 }))).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: i18n.t("review.weggelegt.zurueckholen") })).toHaveLength(100);
  });
});
