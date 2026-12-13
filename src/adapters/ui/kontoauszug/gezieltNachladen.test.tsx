/** @vitest-environment jsdom */
// Der Kontoauszug lädt nach einer Änderung nur, was sie betrifft (seit Leitung 11 nach der
// Änderungsmeldung des Schreibaufrufs, `bausteine/aenderungen.ts`), und der Buchungsdialog
// schreibt je Handlung genau einmal.
//
// Gezählt wird an den Aufrufen der Tür: `dienstzugang` schlägt jeden Namen beim Aufruf in
// `dienste` nach, ein Spion dort sieht also jeden Aufruf des Bildschirms. Im Server-Betrieb
// ist jeder davon ein Weg über die Leitung — genau das, was hier nicht unnötig geschehen soll.
//
// Die Spione reichen das Versprechen des echten Aufrufs unverändert durch: an ihm hängt die
// Meldung (`meldungZu`). Ein Spion, der ein eigenes Versprechen zurückgäbe, liesse die Meldung
// auf die Tabelle der Schreibwege zurückfallen — und der Test bewiese nichts über die Zeilen.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  let bremse = 0;
  return {
    setzen: (d: unknown) => (aktuell = d),
    lesen: () => aktuell,
    bremsen: (ms: number) => (bremse = ms),
    bremse: () => bremse,
  };
});
// Mit Bremse braucht jeder Zugriff auf die Datenbank etwas Zeit, wie über die Leitung: sonst
// wäre der Dialog zu, bevor der zweite Klick ankommt, und der Test bewiese nichts über die Sperre.
vi.mock("../../persistence/db", () => ({
  getDb: async () => {
    if (halter.bremse() > 0) await new Promise((r) => setTimeout(r, halter.bremse()));
    return halter.lesen();
  },
}));

vi.mock("../../dienste", async (importOriginal) => {
  const echt = await importOriginal<typeof import("../../dienste")>();
  return {
    ...echt,
    konten: vi.fn(echt.konten),
    kontoauszug: vi.fn(echt.kontoauszug),
    kontoauszugzeilen: vi.fn(echt.kontoauszugzeilen),
    kontobelegung: vi.fn(echt.kontobelegung),
    buchungsdetail: vi.fn(echt.buchungsdetail),
    pruefmarkerSetzen: vi.fn(echt.pruefmarkerSetzen),
    buchungBearbeiten: vi.fn(echt.buchungBearbeiten),
  };
});

import { frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import i18n from "../../../i18n/i18n";
import * as dienste from "../../dienste";
import * as tuer from "../../dienstzugang";
import { KontenScreen } from "./KontenScreen";
import {
  sqliteKategorieRepository as kategorieRepo,
  sqliteZahlungskontoRepository as kontoRepo,
} from "../../persistence/sqliteStammdatenRepositories";
import { sqliteLedgerRepository } from "../../persistence/sqliteLedgerRepository";

/**
 * sql.js hat EINE Verbindung, und zwei Schreibaufrufe zugleich schickten zwei `BEGIN`
 * hintereinander. Die App und der Server reihen Transaktionen ein (`persistence/CLAUDE.md`,
 * „Die Naht"); dasselbe tut dieser Umschlag, damit der Test zwei gleichzeitige Aufrufe
 * überhaupt fahren kann.
 */
function eingereiht(api: ReturnType<typeof pluginApi>): ReturnType<typeof pluginApi> {
  let kette: Promise<void> = Promise.resolve();
  let freigeben: (() => void) | null = null;
  return {
    select: api.select,
    async execute(sql, werte) {
      if (sql === "BEGIN") {
        const vorher = kette;
        let frei!: () => void;
        kette = new Promise((r) => (frei = r));
        await vorher;
        freigeben = frei;
      }
      try {
        return await api.execute(sql, werte);
      } finally {
        if (sql === "COMMIT" || sql === "ROLLBACK") {
          freigeben?.();
          freigeben = null;
        }
      }
    },
  };
}

let db: Database;
beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(eingereiht(pluginApi(db)));
  halter.bremsen(0);
  vi.clearAllMocks();
});

const gezaehlt = (f: unknown) => (f as ReturnType<typeof vi.fn>).mock.calls.length;

/** Ein Konto ohne Bankverbindung mit drei Buchungen; die mittlere ist zum Ansehen markiert. */
async function konto() {
  await kontoRepo.speichern({ id: "k1", bezeichnung: "Alltagskonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0 });
  await kategorieRepo.speichern({ id: "kat-a", name: "Haushalt", defaultCharakter: "Aufwand" });
  await kategorieRepo.speichern({ id: "kat-b", name: "Werkzeug", defaultCharakter: "Aufwand" });
  const zeilen = [
    { id: "b1", datum: "2025-03-01", notiz: "Vibora", zuPruefen: undefined },
    { id: "b2", datum: "2025-03-02", notiz: "Ohlert", zuPruefen: true },
    { id: "b3", datum: "2025-03-03", notiz: "Brunnmeier", zuPruefen: undefined },
  ];
  for (const z of zeilen) {
    await sqliteLedgerRepository.speichern({
      id: z.id, datum: z.datum, betrag: -2500, kontoId: "k1", charakter: "Aufwand", quelle: "manuell",
      kategorieId: "kat-a", notiz: z.notiz, ...(z.zuPruefen ? { zuPruefen: true } : {}),
    });
  }
}

/** Den Bildschirm öffnen und warten, bis Kontoliste und Seite da sind; zurück kommt der Stand der Zähler. */
async function geoeffnet() {
  rendere(<KontenScreen onNavigate={() => {}} />);
  await screen.findByText("Vibora");
  await waitFor(() => expect(gezaehlt(dienste.kontoauszug)).toBeGreaterThan(0));
  await waitFor(() => expect(gezaehlt(dienste.kontobelegung)).toBeGreaterThan(0));
  return { konten: gezaehlt(dienste.konten), auszug: gezaehlt(dienste.kontoauszug), detail: gezaehlt(dienste.buchungsdetail) };
}

/** Kontoliste und Seite wurden nicht neu geholt. */
function nichtsNeuGeholt(vorher: { konten: number; auszug: number }) {
  expect(gezaehlt(dienste.konten)).toBe(vorher.konten);
  expect(gezaehlt(dienste.kontoauszug)).toBe(vorher.auszug);
}

/** Die Buchung im Dialog öffnen. */
async function dialogZu(nutzer: ReturnType<typeof userEvent.setup>, name: string) {
  await nutzer.click(await screen.findByText(name));
  const dialog = within(await screen.findByRole("dialog"));
  await waitFor(() => expect(gezaehlt(dienste.buchungsdetail)).toBeGreaterThan(0));
  return dialog;
}

describe("Was nur Zeilen ändert, tauscht nur diese Zeilen aus", () => {
  it("der Prüf-Marker aus der Pille", async () => {
    await konto();
    const nutzer = userEvent.setup();
    const vorher = await geoeffnet();

    await nutzer.click(await screen.findByRole("button", { name: i18n.t("konten.pruefenWeg") }));

    // Die Pille ist weg, weil die Zeile ersetzt wurde — nicht, weil alles neu kam.
    await waitFor(() => expect(screen.queryByRole("button", { name: i18n.t("konten.pruefenWeg") })).toBeNull());
    expect(dienste.pruefmarkerSetzen).toHaveBeenCalledTimes(1);
    expect(dienste.kontoauszugzeilen).toHaveBeenCalledTimes(1);
    expect(dienste.kontoauszugzeilen).toHaveBeenCalledWith("k1", ["b2"], expect.objectContaining({ kategorie: "alle" }), expect.any(String));
    nichtsNeuGeholt(vorher);
    // Der Marker zählt in keiner Summe: auch die Belegung bleibt.
    expect(dienste.kontobelegung).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Vibora")).toBeInTheDocument();
    expect(screen.getByText("Brunnmeier")).toBeInTheDocument();
  });

  it("der Prüf-Marker aus dem Dialog — und der Dialog fragt seine Sicht nicht neu", async () => {
    await konto();
    const nutzer = userEvent.setup();
    await geoeffnet();
    const dialog = await dialogZu(nutzer, "Ohlert");
    const kaestchen = await dialog.findByRole("checkbox", { name: i18n.t("konten.pillPruefen") });
    await waitFor(() => expect(kaestchen).toBeChecked());
    const vorher = { konten: gezaehlt(dienste.konten), auszug: gezaehlt(dienste.kontoauszug), detail: gezaehlt(dienste.buchungsdetail) };

    await nutzer.click(kaestchen);

    await waitFor(() => expect(kaestchen).not.toBeChecked());
    await waitFor(() => expect(dienste.kontoauszugzeilen).toHaveBeenCalledTimes(1));
    nichtsNeuGeholt(vorher);
    expect(gezaehlt(dienste.buchungsdetail)).toBe(vorher.detail);
  });

  it("die Kategorie aus der Liste — die Zeile zeigt die neue, Kontoliste und Seite bleiben", async () => {
    await konto();
    const nutzer = userEvent.setup();
    const vorher = await geoeffnet();
    const zeile = screen.getByText("Vibora").closest("tr")!;

    await nutzer.click(within(zeile as HTMLElement).getByRole("button", { name: /^Kategorie$/ }));
    await nutzer.click(await screen.findByRole("button", { name: /Werkzeug/ }));

    await waitFor(() => expect(within(zeile as HTMLElement).getByText("Werkzeug")).toBeInTheDocument());
    expect(dienste.kontoauszugzeilen).toHaveBeenCalledWith("k1", ["b1"], expect.anything(), expect.any(String));
    nichtsNeuGeholt(vorher);
  });

  it("die Notiz aus der Sammelbearbeitung der Liste", async () => {
    await konto();
    const nutzer = userEvent.setup();
    const vorher = await geoeffnet();
    await nutzer.click(screen.getByRole("checkbox", { name: /mehrere bearbeiten/i }));
    const zeile = screen.getByText("Brunnmeier").closest("tr") as HTMLElement;
    await nutzer.click(within(zeile).getByRole("checkbox", { name: /diese buchung wählen/i }));

    await nutzer.click(screen.getByRole("button", { name: i18n.t("konten.sammel.bearbeiten") }));
    const dialog = within(await screen.findByRole("dialog"));
    await nutzer.click(dialog.getByRole("checkbox", { name: i18n.t("konten.sammel.bezeichnungSetzen") }));
    await nutzer.type(dialog.getByRole("textbox", { name: i18n.t("konten.sammel.bezeichnungSetzen") }), "Kesselmann");
    await nutzer.click(dialog.getByRole("button", { name: i18n.t("konten.sammel.anwenden") }));

    expect(await screen.findByText("Kesselmann")).toBeInTheDocument();
    expect(dienste.kontoauszugzeilen).toHaveBeenCalledWith("k1", ["b3"], expect.anything(), expect.any(String));
    nichtsNeuGeholt(vorher);
  });

  it("die Notiz aus dem Dialog", async () => {
    await konto();
    const nutzer = userEvent.setup();
    const vorher = await geoeffnet();
    const dialog = await dialogZu(nutzer, "Vibora");
    const feld = dialog.getByRole("textbox", { name: i18n.t("konten.feldBezeichnung") });
    await nutzer.clear(feld);
    await nutzer.type(feld, "Kesselmann");
    await nutzer.click(dialog.getByRole("button", { name: i18n.t("konten.speichern") }));

    expect(await screen.findByText("Kesselmann")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(dienste.kontoauszugzeilen).toHaveBeenCalledWith("k1", ["b1"], expect.anything(), expect.any(String));
    nichtsNeuGeholt(vorher);
  });

  it("die Kategorie aus dem Dialog", async () => {
    await konto();
    const nutzer = userEvent.setup();
    const vorher = await geoeffnet();
    const dialog = await dialogZu(nutzer, "Vibora");
    await nutzer.click(dialog.getByRole("button", { name: /Haushalt/ }));
    await nutzer.click(await screen.findByRole("button", { name: /Werkzeug/ }));
    await nutzer.click(dialog.getByRole("button", { name: i18n.t("konten.speichern") }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const zeile = screen.getByText("Vibora").closest("tr") as HTMLElement;
    await waitFor(() => expect(within(zeile).getByText("Werkzeug")).toBeInTheDocument());
    expect(dienste.kontoauszugzeilen).toHaveBeenCalledWith("k1", ["b1"], expect.anything(), expect.any(String));
    nichtsNeuGeholt(vorher);
  });
});

describe("Was Saldo oder Reihenfolge verschiebt, lädt die Liste neu", () => {
  it("ein Doppelklick auf Speichern nach einem neuen Betrag schreibt einmal und lädt einmal", async () => {
    await konto();
    const nutzer = userEvent.setup();
    const vorher = await geoeffnet();
    const dialog = await dialogZu(nutzer, "Vibora");
    const detailVorher = gezaehlt(dienste.buchungsdetail);
    const betrag = dialog.getByLabelText(i18n.t("konten.feldBetrag"));
    await nutzer.clear(betrag);
    await nutzer.type(betrag, "31");
    halter.bremsen(20);

    await nutzer.dblClick(dialog.getByRole("button", { name: i18n.t("konten.speichern") }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(dienste.buchungBearbeiten).toHaveBeenCalledTimes(1);
    // Der Betrag verschiebt den Saldo jeder jüngeren Zeile und den Stand: EINMAL neu.
    await waitFor(() => expect(gezaehlt(dienste.kontoauszug)).toBe(vorher.auszug + 1));
    await waitFor(() => expect(gezaehlt(dienste.konten)).toBe(vorher.konten + 1));
    expect(dienste.kontoauszugzeilen).not.toHaveBeenCalled();
    // Der Dialog schliesst: seine eigene Sicht neu zu holen, sähe niemand mehr.
    expect(gezaehlt(dienste.buchungsdetail)).toBe(detailVorher);
  });
});

describe("Zwei Schreibaufrufe zugleich", () => {
  it("vermischen ihre Meldungen nicht — jede tauscht nur ihre eigene Zeile aus", async () => {
    await konto();
    const vorher = await geoeffnet();
    const [b1] = await sqliteLedgerRepository.nachIds(["b1"]);
    const gehoert: unknown[] = [];
    const abmelden = tuer.beiAenderung((m) => gehoert.push(m));

    await Promise.all([
      tuer.pruefmarkerSetzen("b2", false),
      tuer.buchungenSammelbearbeiten([b1], { notiz: "Kesselmann" }, []),
    ]);
    abmelden();

    expect(gehoert).toHaveLength(2);
    expect(gehoert).toContainEqual({ buchungen: ["b2"], konten: ["k1"], reichweite: "zeile", bereiche: [] });
    expect(gehoert).toContainEqual(expect.objectContaining({ buchungen: ["b1"], konten: ["k1"], reichweite: "zeile" }));
    await screen.findByText("Kesselmann");
    await waitFor(() => expect(dienste.kontoauszugzeilen).toHaveBeenCalledTimes(2));
    const gefragt = vi.mocked(dienste.kontoauszugzeilen).mock.calls.map((c) => c[1]);
    expect(gefragt).toEqual(expect.arrayContaining([["b1"], ["b2"]]));
    nichtsNeuGeholt(vorher);
  });
});
