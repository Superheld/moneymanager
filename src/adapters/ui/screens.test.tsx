/** @vitest-environment jsdom */
// Screen-Tests — Integration von der Oberfläche bis ins Schema.
//
// Jeder Screen wird zweimal geprüft: im Leerzustand (frische Datenbank) und mit Daten,
// die über die echten Repositories geschrieben wurden. Dazwischen liegt nichts Gefaktes —
// dieselben Use-Cases, derselbe Kern, dieselbe SQL-Engine wie in der App.
//
// Bewusst NICHT auf Layout oder Formulierungen geprüft: die Tests suchen nach Daten, die
// der Test selbst angelegt hat (Bezeichnungen, Beträge). So bleiben sie beim nächsten
// Wording- oder Design-Durchgang stehen, statt reihenweise rot zu werden.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";
import i18n from "../../i18n/i18n";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../persistence/db", () => ({ getDb: async () => halter.lesen() }));

import { auswahlWaehlen, frischeDb, pluginApi, registerWaehlen, rendere, sqlLaden } from "../../testwerkzeug/harness";
import { BudgetsScreen } from "./budgets/BudgetsScreen";
import { EinstellungenScreen } from "./einstellungen/EinstellungenScreen";
import { AnalyseScreen } from "./analyse/AnalyseScreen";
import { UebersichtScreen } from "./uebersicht/UebersichtScreen";
import { ImportScreen } from "./import/ImportScreen";
import { RuecklagenScreen } from "./ruecklagen/RuecklagenScreen";
import { KontenScreen } from "./kontoauszug/KontenScreen";
import { ReviewScreen } from "./review/ReviewScreen";
import { sqliteKlassifikatorRepository } from "../persistence/sqliteKlassifikatorRepository";
import { trainieren } from "../../core";
import { VertraegeScreen } from "./vertraege/VertraegeScreen";
import { sqliteBudgetRepository } from "../persistence/sqliteBudgetRepository";
import { sqliteDepotRepository } from "../persistence/sqliteDepotRepository";
import { sqliteRuecklagenRepository } from "../persistence/sqliteRuecklagenRepository";
import { sqliteLedgerRepository } from "../persistence/sqliteLedgerRepository";
import { sqliteVertragRepository } from "../persistence/sqliteVertragRepository";
import {
  sqliteKategorieRepository,
  sqlitePersonRepository,
  sqliteZahlungskontoRepository,
} from "../persistence/sqliteStammdatenRepositories";
import { sqliteUmsatzRepository } from "../persistence/sqliteImportRepositories";
import { planzahlungSpeichern } from "../../testwerkzeug/planzahlung";

let db: Database;

beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
});

/** Häufig gebrauchtes Grundgerüst: ein Konto und eine Kategorie. */
async function grunddaten() {
  await sqliteZahlungskontoRepository.speichern({
    id: "k1", bezeichnung: "Girokonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 250000,
  });
  await sqliteKategorieRepository.speichern({
    id: "kat1", name: "Lebensmittel", defaultCharakter: "Aufwand",
  });
}

/**
 * Die Karte „Nach Kategorien" als Suchraum.
 *
 * Seit die Analyse einen Befunde-Block hat, steht ein Kategoriename mehrfach im Dokument
 * — einmal in der Aufschlüsselung, einmal in den Ranglisten darunter. Eine Suche über den
 * ganzen Screen trifft dann mehrere Elemente und bricht ab. Gesucht wird deshalb IN der
 * Karte, um die es geht; das bleibt auch dann richtig, wenn weitere Karten dazukommen.
 */
/**
 * Wählt im Verlauf einen Monat und liefert die Karte darunter, die ihn aufschlüsselt —
 * seit 2026-11-11 steht die Aufschlüsselung wieder im Verlauf, unter dem gewählten Monat.
 */
async function inMonatsauswertung(nutzer: ReturnType<typeof userEvent.setup>, monat: string) {
  await auswahlWaehlen(nutzer, "Monat", monat);
  const titel = await screen.findByText(`Wofür das Geld im ${monat} ging`);
  // Titel → Titelspalte → Kopfzeile → Karte. `Card` baut den Kopf aus zwei geschachtelten
  // `div`s; ohne Klasse daran bleibt nur der Weg über die Ebenen.
  const karte = titel.parentElement?.parentElement?.parentElement as HTMLElement;
  return within(karte);
}

describe("KontenScreen", () => {
  it("rendert im Leerzustand ohne zu scheitern", async () => {
    rendere(<KontenScreen onNavigate={() => {}} />);
    await waitFor(() => expect(document.body.textContent).toBeTruthy());
  });

  it("zeigt ein Konto mit seiner Bezeichnung", async () => {
    await grunddaten();
    rendere(<KontenScreen onNavigate={() => {}} />);
    // Steht mehrfach (Kontoliste und Auszugs-Kopf) — beides gewollt.
    expect((await screen.findAllByText(/Girokonto/)).length).toBeGreaterThan(0);
  });

  it("zeigt gebuchte Umsätze des Kontos im Auszug", async () => {
    await grunddaten();
    await sqliteLedgerRepository.speichern({
      id: "i1", datum: "2026-06-01", betrag: -4250, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1", notiz: "Wocheneinkauf",
    });
    rendere(<KontenScreen onNavigate={() => {}} />);
    await waitFor(() => expect(document.body.textContent).toMatch(/42,50|Wocheneinkauf/));
  });

  it("öffnet den Buchungsdialog", async () => {
    await grunddaten();
    const nutzer = userEvent.setup();
    rendere(<KontenScreen onNavigate={() => {}} />);
    const knoepfe = await screen.findAllByRole("button", { name: /buchung|buchen/i });
    await nutzer.click(knoepfe[0]);
    await waitFor(() => expect(screen.getAllByRole("button").length).toBeGreaterThan(1));
  });
});

describe("BudgetsScreen", () => {
  it("rendert im Leerzustand", async () => {
    rendere(<BudgetsScreen />);
    await waitFor(() => expect(document.body.textContent).toBeTruthy());
  });

  it("zeigt ein Budget mit Kategorie und Rahmen", async () => {
    await grunddaten();
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "kat1", kontoId: "k1", betraege: [{ abMonat: "2026-01", betrag: 40000 }], art: "monatlich", start: "2026-01-01",
    });
    rendere(<BudgetsScreen />);
    expect(await screen.findByText(/Lebensmittel/)).toBeInTheDocument();
    await waitFor(() => expect(document.body.textContent).toMatch(/400,00/));
  });

  it("rechnet gebuchte Aufwände als Verbrauch gegen das Budget", async () => {
    await grunddaten();
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "kat1", kontoId: "k1", betraege: [{ abMonat: "2026-01", betrag: 40000 }], art: "monatlich", start: "2026-01-01",
    });
    await sqliteLedgerRepository.speichern({
      id: "i1", datum: new Date().toISOString().slice(0, 10), betrag: -15000,
      kontoId: "k1", charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1",
    });
    rendere(<BudgetsScreen />);
    await waitFor(() => expect(document.body.textContent).toMatch(/150,00/));
  });
});

describe("VertraegeScreen", () => {
  it("rendert im Leerzustand", async () => {
    rendere(<VertraegeScreen />);
    await waitFor(() => expect(document.body.textContent).toBeTruthy());
  });

  it("zeigt einen Vertrag mit Anbieter", async () => {
    await sqliteVertragRepository.speichern({
      id: "v1", anbieter: "Petrossen", beginn: "2026-01-01",
 verlaengerung: "automatisch", verlaengerungMonate: 12,
      mindestlaufzeitMonate: 12, kuendigungsfristMonate: 3,
    });
    rendere(<VertraegeScreen />);
    expect(await screen.findByText(/Petrossen/)).toBeInTheDocument();
  });
});

describe("RuecklagenScreen", () => {
  it("rendert im Leerzustand", async () => {
    rendere(<RuecklagenScreen />);
    await waitFor(() => expect(document.body.textContent).toBeTruthy());
  });

  it("zeigt einen Gegenstand mit Bezeichnung", async () => {
    await sqliteRuecklagenRepository.speichern({
      id: "g1", bezeichnung: "Waschmaschine", beginn: "2024-01-01",
      ziel: 60000, fristMonate: 120,
    });
    rendere(<RuecklagenScreen />);
    // In der Liste und unter „Ohne Konto" in der Karte „Wo das Geld liegt".
    expect((await screen.findAllByText(/Waschmaschine/)).length).toBeGreaterThan(0);
  });
});

describe("UebersichtScreen", () => {
  /** Der Monatsschlüssel `zurueck` Monate vor heute. */
  function monat(zurueck: number): string {
    const n = new Date();
    const d = new Date(n.getFullYear(), n.getMonth() - zurueck, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }

  it("rendert im Leerzustand", async () => {
    rendere(<UebersichtScreen />);
    await waitFor(() => expect(document.body.textContent).toBeTruthy());
  });

  /**
   * Monatskarten und Budgetliste zählen DIESELBEN Buchungen (seit 2026-11-15). Kosten
   * hängen nicht daran, von welchem Konto bezahlt wurde. Bis dahin rechneten die Karten
   * nur über die liquiden Konten und die Liste über alle — dasselbe Budget zeigte im
   * selben Bild zwei verschiedene Zahlen.
   */
  it("zählt in Monatskarten und Budgetliste dieselben Buchungen, gleich von welchem Konto", async () => {
    await grunddaten();
    await sqliteZahlungskontoRepository.speichern({
      id: "k-rueck", bezeichnung: "Tagesgeldkonto", typ: "Tagesgeld", klasse: "ruecklage",
      inhaberIds: [], saldo: 0,
    });
    // Ein Budget auf dem Girokonto, damit die Karten überhaupt rechnen.
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "kat1", kontoId: "k1", betraege: [{ abMonat: monat(6), betrag: 100000 }],
      art: "monatlich", start: `${monat(6)}-01`,
    });
    // Zwei Ausgaben DERSELBEN Kategorie, eine je Konto. Nur die vom Girokonto darf zählen.
    await sqliteLedgerRepository.speichern({
      id: "liquide", datum: `${monat(0)}-05`, betrag: -12345, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1",
    });
    await sqliteLedgerRepository.speichern({
      id: "zurueckgelegt", datum: `${monat(0)}-05`, betrag: -67891, kontoId: "k-rueck",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1",
    });

    rendere(<UebersichtScreen />);
    // Die Monatskarte zeigt die Summe beider Konten: 123,45 + 678,91 …
    await waitFor(() => expect(document.body.textContent).toMatch(/802,36/));
    // … und die Budgetliste rechnet mit denselben: 1.000,00 − 802,36 = 197,64.
    await waitFor(() => expect(document.body.textContent).toMatch(/197,64/));
    expect(document.body.textContent).not.toMatch(/876,55/);
  });

  /**
   * Eine Umbuchung zwischen erfassten Konten verschiebt eigenes Geld — sie gehört in
   * keine Zeile, auch nicht, wenn sie die liquiden Konten verlässt. Was zurückgelegt
   * wird, steht stattdessen als Rate in „Rücklagen".
   */
  it("lässt Umbuchungen auf erfasste Konten heraus und zieht die Rücklagen-Raten ab", async () => {
    await grunddaten();
    await sqliteZahlungskontoRepository.speichern({
      id: "k2", bezeichnung: "Zweitkonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0,
    });
    // Ein Sparkonto — die Klasse ist absichtlich NICHT Rücklage: seit 2026-11-09 hängt an
    // ihr nicht mehr, ob eine Umbuchung in der Karte steht.
    await sqliteZahlungskontoRepository.speichern({
      id: "k-spar", bezeichnung: "Tagesgeldkonto", typ: "Tagesgeld", klasse: "sparen",
      inhaberIds: [], saldo: 0,
    });
    for (const [id, ziel, betrag] of [["r-intern", "k2", -4321], ["r-spar", "k-spar", -20000]] as const) {
      await planzahlungSpeichern({
        id, bezeichnung: id, betrag, rhythmus: "monatlich", startdatum: `${monat(1)}-03`,
        charakter: "Umschichtung", kontoId: "k1", gegenkontoId: ziel,
      });
    }
    await sqliteRuecklagenRepository.speichern({
      id: "rk", bezeichnung: "Puffer", rate: 15000, beginn: `${monat(0)}-01`, kontoId: "k-spar",
    });

    rendere(<UebersichtScreen />);
    // Gesucht wird IN der Monatskarte: „Was noch kommt" führt jede Fälligkeit je Konto,
    // auch die Umbuchung — dort gehört sie hin, sie bewegt ja ein Konto.
    const zeile = (await screen.findAllByText("Rücklagen"))[0];
    let karte: HTMLElement = zeile;
    while (!/bleibt/i.test(karte.textContent ?? "")) karte = karte.parentElement!;
    expect(karte.textContent).toMatch(/150,00/);
    expect(karte.textContent).not.toMatch(/43,21/);
    expect(karte.textContent).not.toMatch(/200,00/);
    expect(karte.textContent).not.toMatch(/Umbuchungen nach außen/);
  });

  /** Was insgesamt da ist, steht daneben — nach Klasse, nicht nach Gruppe. */
  it("zeigt die Stände je Kontoklasse", async () => {
    await grunddaten();
    await sqliteZahlungskontoRepository.speichern({
      id: "k-rueck", bezeichnung: "Tagesgeldkonto", typ: "Tagesgeld", klasse: "ruecklage",
      inhaberIds: [], saldo: 111100,
    });
    rendere(<UebersichtScreen />);
    await screen.findByText("Was da ist");
    await waitFor(() => expect(document.body.textContent).toMatch(/1\.111,00/));
    // Und die Summe über beide Klassen.
    expect(document.body.textContent).toMatch(/3\.611,00/);
  });

  it("zeigt den Depotwert, nicht den Kontostand des Depot-Kontos", async () => {
    // Der Fall aus der Praxis: ein Depot-Konto hat Saldo 0, weil es keine Buchungen gibt.
    // Der Wert steht in der Wertreihe der Bank — und der gehört in die Karte.
    await grunddaten();
    await sqliteDepotRepository.speichern({
      id: "d1",
      zugangId: "z1",
      schluessel: "1234567800|Depot",
      bezeichnung: "Wertpapierdepot",
      waehrung: "EUR",
    });
    await sqliteDepotRepository.wertSpeichern(
      { depotId: "d1", stichtag: "2026-08-20", gesamtwert: 314159 },
      "2026-08-20T10:00:00.000Z",
    );

    rendere(<UebersichtScreen />);
    expect(await screen.findByText("Wertpapierdepot")).toBeInTheDocument();
    await waitFor(() => expect(document.body.textContent).toMatch(/3\.141,59/));
  });

  it("zeigt die Budgets des laufenden Monats mit ihrem Rest", async () => {
    await grunddaten();
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "kat1", kontoId: "k1", betraege: [{ abMonat: monat(6), betrag: 40000 }],
      art: "monatlich", start: `${monat(6)}-01`,
    });
    await sqliteLedgerRepository.speichern({
      id: "i1", datum: `${monat(0)}-05`, betrag: -15000, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1",
    });

    rendere(<UebersichtScreen />);
    expect(await screen.findByText(/Lebensmittel/)).toBeInTheDocument();
    // 400,00 Rahmen − 150,00 verbraucht = 250,00 Rest.
    await waitFor(() => expect(document.body.textContent).toMatch(/250,00/));
  });

  it("schaltet auf einen vergangenen Monat um und rechnet dessen Verbrauch", async () => {
    await grunddaten();
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "kat1", kontoId: "k1", betraege: [{ abMonat: monat(6), betrag: 40000 }],
      art: "monatlich", start: `${monat(6)}-01`,
    });
    // Nur im VORmonat gebucht — im laufenden ist der Rahmen unangetastet.
    await sqliteLedgerRepository.speichern({
      id: "i1", datum: `${monat(1)}-05`, betrag: -30000, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1",
    });

    const nutzer = userEvent.setup();
    rendere(<UebersichtScreen />);
    await screen.findByText(/Lebensmittel/);
    // Laufender Monat: nichts verbraucht, voller Rahmen.
    await waitFor(() => expect(document.body.textContent).toMatch(/400,00/));

    await auswahlWaehlen(nutzer, "Monat", monat(1));
    // Vormonat: 400,00 − 300,00 = 100,00.
    await waitFor(() => expect(document.body.textContent).toMatch(/100,00/));
  });

  /**
   * Das Budget mit Übertrag steht in der Karte „Budgets" der Übersicht wie ein
   * monatliches, mit dem Rest gegen den Rahmen dieses Monats (Übertrag + Monatsbetrag).
   * Es zählt in der Zeile „Budgets" der Monatskarten und unter „Was da ist" als gebunden.
   */
  it("zeigt ein Budget mit Übertrag in der Karte Budgets, in den Monatskarten und als gebunden", async () => {
    await grunddaten();
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "kat1", kontoId: "k1", art: "uebertrag", start: `${monat(2)}-01`,
      betraege: [{ abMonat: monat(2), betrag: 10000 }],
    });
    await sqliteLedgerRepository.speichern({
      id: "i1", datum: `${monat(1)}-05`, betrag: -3000, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1",
    });

    rendere(<UebersichtScreen />);
    // Zwei Monate je 100,00, im Vormonat 30,00 ausgegeben: 170,00 kommen mit, dazu die
    // 100,00 dieses Monats — 270,00 Rest von 270,00.
    expect(await screen.findByText(i18n.t("budgets.liste.uebertragMarke"))).toBeInTheDocument();
    expect(screen.queryByText(i18n.t("uebersicht.budgetsLeer"))).toBeNull();
    expect(document.body.textContent).toMatch(/270,00/);
    // In den Monatskarten steht es in der Zeile der Budgets, nicht bei den Rücklagen.
    expect(screen.getAllByText(i18n.t("ergebnis.zeile.laufend")).length).toBeGreaterThan(0);
    expect(screen.queryByText(i18n.t("ergebnis.zeile.abschreibungen"))).toBeNull();
    // Und weil es Geld auf seinem Konto bindet, unter „Was da ist".
    expect(screen.getAllByText(/Lebensmittel/).length).toBeGreaterThan(0);
  });

  it("nennt in der Karte Budgets, was im Monat zurückkam, und zeichnet es in den Balken", async () => {
    await grunddaten();
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "kat1", kontoId: "k1", art: "monatlich", start: `${monat(2)}-01`,
      betraege: [{ abMonat: monat(2), betrag: 40000 }],
    });
    await sqliteLedgerRepository.speichern({
      id: "i1", datum: `${monat(0)}-02`, betrag: -9000, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1",
    });
    await sqliteLedgerRepository.speichern({
      id: "i2", datum: `${monat(0)}-03`, betrag: 3500, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1",
    });

    rendere(<UebersichtScreen />);
    // Der Balken der Karte trägt den Namen des Budgets; die Zeile darum ist sein Elternteil.
    const balken = await screen.findByRole("meter", { name: "Lebensmittel" });
    const zeile = balken.parentElement as HTMLElement;
    const text = zeile.querySelector("[data-zurueck-text]")!;
    expect(text.textContent).toContain(i18n.t("budgets.davonZurueck", { betrag: "" }).trim());
    expect(text.textContent).toContain("35,00");
    expect(balken.querySelector("[data-zurueck]")).not.toBeNull();
    // Netto 55,00 verbraucht: der Rest zählt die Erstattung mit.
    expect(zeile.textContent).toMatch(/345,00/);
  });

  /**
   * Ohne Rahmen und mit einem Stand unter null heisst der Satz der Zeile schon „kein
   * Budget in diesem Monat · zurück …". Die Zeile darunter wiederholte das Wort.
   */
  it("nennt in der Karte Budgets das Wort zurück nur einmal, wenn der Monat keinen Rahmen hat", async () => {
    await grunddaten();
    // Der erste Betrag gilt erst ab dem nächsten Monat: der laufende hat keinen Rahmen.
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "kat1", kontoId: "k1", art: "monatlich", start: `${monat(2)}-01`,
      betraege: [{ abMonat: monat(-1), betrag: 40000 }],
    });
    await sqliteLedgerRepository.speichern({
      id: "i1", datum: `${monat(0)}-02`, betrag: 3500, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1",
    });

    rendere(<UebersichtScreen />);
    const balken = await screen.findByRole("meter", { name: "Lebensmittel" });
    const zeile = balken.parentElement as HTMLElement;
    expect(zeile.textContent).toContain(i18n.t("budgets.verlaufOhnePlanZurueck", { verbraucht: "" }).trim());
    expect(zeile.querySelector("[data-zurueck-text]")).toBeNull();
    expect(balken.querySelector("[data-zurueck]")).not.toBeNull();
  });

  it("lässt ein Budget mit Übertrag in einem Monat vor seinem Start aus der Karte", async () => {
    await grunddaten();
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "kat1", kontoId: "k1", art: "uebertrag", start: `${monat(0)}-01`,
      betraege: [{ abMonat: monat(0), betrag: 10000 }],
    });
    // Eine Buchung im Vormonat, damit er sich überhaupt wählen lässt.
    await sqliteLedgerRepository.speichern({
      id: "i1", datum: `${monat(1)}-05`, betrag: -3000, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1",
    });
    const nutzer = userEvent.setup();
    rendere(<UebersichtScreen />);
    await screen.findByText(i18n.t("budgets.liste.uebertragMarke"));

    await auswahlWaehlen(nutzer, "Monat", monat(1));
    await waitFor(() => expect(screen.queryByText(i18n.t("budgets.liste.uebertragMarke"))).toBeNull());
  });

  it("zeigt beim aufgeklappten Budget die Buchungen DIESES Monats, nicht alle seit Start", async () => {
    await grunddaten();
    await sqliteBudgetRepository.speichern({
      id: "b1", kategorieId: "kat1", kontoId: "k1", betraege: [{ abMonat: monat(2), betrag: 10000 }],
      art: "monatlich", start: `${monat(2)}-01`,
    });
    await sqliteLedgerRepository.speichern({
      id: "alt", datum: `${monat(1)}-05`, betrag: -3000, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1", notiz: "Fährticket",
    });
    await sqliteLedgerRepository.speichern({
      id: "neu", datum: `${monat(0)}-05`, betrag: -2000, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1", notiz: "Zeltplatz",
    });

    const nutzer = userEvent.setup();
    rendere(<UebersichtScreen />);
    await nutzer.click(await screen.findByRole("button", { name: /Lebensmittel — Buchungen zeigen/ }));

    await waitFor(() => expect(document.body.textContent).toMatch(/Zeltplatz/));
    // Sonst summierte sich die Liste auf eine andere Zahl als die Zeile darüber.
    expect(document.body.textContent).not.toMatch(/Fährticket/);
  });
});

describe("AnalyseScreen", () => {
  it("rendert im Leerzustand", async () => {
    rendere(<AnalyseScreen />);
    await waitFor(() => expect(document.body.textContent).toBeTruthy());
  });

  it("zeigt gebuchte Beträge in der Historie", async () => {
    await grunddaten();
    await sqliteLedgerRepository.speichern({
      id: "i1", datum: "2026-06-01", betrag: -12345, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1",
    });
    rendere(<AnalyseScreen />);
    await waitFor(() => expect(document.body.textContent).toMatch(/123,45/));
  });

  /**
   * Der Durchschnitt ist der Maßstab, gegen den ein einzelner Monat etwas aussagt.
   * Zwei Monate mit 100 € und 300 € → Ø 200 €; er darf sich nicht mitverschieben,
   * wenn ein Monat gewählt wird, sonst verglichen man den Monat mit sich selbst.
   */
  it("zeigt den Durchschnitt pro Monat und vergleicht einen gewählten Monat damit", async () => {
    await grunddaten();
    const heute = new Date();
    const monat = (rueck: number) => {
      const d = new Date(heute.getFullYear(), heute.getMonth() - rueck, 15);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-15`;
    };
    await sqliteLedgerRepository.speichern({
      id: "a", datum: monat(1), betrag: -10000, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1",
    });
    await sqliteLedgerRepository.speichern({
      id: "b", datum: monat(0), betrag: -30000, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1",
    });

    const nutzer = userEvent.setup();
    rendere(<AnalyseScreen />);

    // Ø über die 12 Monate des Zeitraums: 400 € / 12 = 33,33 €.
    await waitFor(() => expect(document.body.textContent).toMatch(/33,33/));

    // Einen Monat wählen — die Kennzahlen zeigen dann diesen Monat.
    const laufend = `${heute.getFullYear()}-${String(heute.getMonth() + 1).padStart(2, "0")}`;
    await auswahlWaehlen(nutzer, "Monat", laufend);

    await waitFor(() => {
      const text = document.body.textContent ?? "";
      expect(text).toMatch(/300,00/); // Ausgaben des gewählten Monats
      expect(text).toMatch(/33,33/); // Ø bleibt der des Zeitraums
      expect(text).toMatch(/vs\./); // Abweichung wird ausgewiesen
    });
  });

  /** Der Weg, der vorher nur über den Konto-Auszug ging: Kategorie → Buchung → Details. */
  /**
   * Die Abschnitte stehen in Registern, und nur die mit Inhalt bekommen einen Reiter:
   * ohne abgerufenes Depot gibt es keinen Reiter „Depot" (der Bericht steht immer da und
   * sagt ohne abgeschlossenen Monat, ab wann es ihn gibt). Die Filter stehen seit
   * 2026-11-09 am Register, das sie einstellen: Verlauf Monat und Zeitraum, Befunde nur
   * den Zeitraum, der Ausblick keinen — er steht fest.
   */
  it("zeigt die Abschnitte als Register, jedes mit den Filtern, die es einstellen", async () => {
    await grunddaten();
    await sqliteLedgerRepository.speichern({
      id: "i1", datum: "2026-06-01", betrag: -12345, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1",
    });
    rendere(<AnalyseScreen />);

    await screen.findByRole("tab", { name: "Verlauf" });
    expect(screen.getAllByRole("tab").map((r) => r.textContent)).toEqual(["Verlauf", "Kategorien", "Ausblick", "Befunde", "Bericht"]);
    expect(screen.getByText("Monatsverlauf")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Befunde" }));
    await waitFor(() => expect(screen.queryByText("Monatsverlauf")).toBeNull());
    expect(screen.getByRole("tab", { name: "Befunde" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText("Zeitraum")).toBeInTheDocument();
    expect(screen.queryByLabelText("Monat")).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Ausblick" }));
    await waitFor(() => expect(screen.queryByLabelText("Zeitraum")).toBeNull());
    expect(screen.queryByLabelText("Monat")).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Verlauf" }));
    await screen.findByText("Monatsverlauf");
    expect(screen.getByLabelText("Zeitraum")).toBeInTheDocument();
    expect(screen.getByLabelText("Monat")).toBeInTheDocument();
  });

  it("öffnet die Buchungsdetails aus einer aufgeklappten Kategorie", async () => {
    await grunddaten();
    await sqliteLedgerRepository.speichern({
      id: "i1", datum: "2026-06-01", betrag: -12345, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1", notiz: "Sondermüll",
    });
    const nutzer = userEvent.setup();
    rendere(<AnalyseScreen />);

    // Monat wählen, darunter die Kategorie aufklappen …
    await nutzer.click((await inMonatsauswertung(nutzer, "2026-06")).getByText(/Lebensmittel/));
    // … dann die Buchung darin.
    await waitFor(() => expect(screen.getAllByTitle(/Buchung öffnen/).length).toBeGreaterThan(0));
    await nutzer.click(screen.getAllByTitle(/Buchung öffnen/)[0]);

    // Der Detaildialog trägt die Notiz der Buchung.
    await waitFor(() => expect(document.body.textContent).toMatch(/Sondermüll/));
  });

  it("bündelt die Auswertung auf Wunsch zu Hauptgruppen", async () => {
    await grunddaten();
    await sqliteKategorieRepository.speichern({
      id: "gruppe1", name: "Lebenshaltung", defaultCharakter: "Aufwand",
    });
    await sqliteKategorieRepository.speichern({
      id: "kat1", name: "Lebensmittel", defaultCharakter: "Aufwand", elternId: "gruppe1",
    });
    await sqliteLedgerRepository.speichern({
      id: "i1", datum: "2026-06-01", betrag: -12345, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1",
    });
    const nutzer = userEvent.setup();
    rendere(<AnalyseScreen />);

    await waitFor(() => expect(document.body.textContent).toMatch(/123,45/));
    const karte = await inMonatsauswertung(nutzer, "2026-06");
    await nutzer.click(karte.getByRole("button", { name: "Hauptgruppen" }));

    // Jetzt steht die Hauptgruppe da; die Unterkategorie erst nach dem Aufklappen.
    await waitFor(() => expect(karte.getByText(/Lebenshaltung/)).toBeInTheDocument());
    expect(karte.queryByText(/Lebensmittel/)).not.toBeInTheDocument();

    await nutzer.click(karte.getByText(/Lebenshaltung/));
    await waitFor(() => expect(karte.getByText(/Lebensmittel/)).toBeInTheDocument());
  });

  /**
   * Seit 2026-11-11 hat jedes Register seinen eigenen Zeitraum. Vorher stellte der
   * Zeitraum der Befunde auch den Verlauf um — und ein Monat im Verlauf die Kategorien.
   */
  it("hält den Zeitraum je Register getrennt", async () => {
    await grunddaten();
    await sqliteLedgerRepository.speichern({
      id: "i1", datum: "2026-06-01", betrag: -12345, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1",
    });
    const nutzer = userEvent.setup();
    rendere(<AnalyseScreen />);
    await screen.findByText("Monatsverlauf");

    fireEvent.click(screen.getByRole("tab", { name: "Befunde" }));
    await auswahlWaehlen(nutzer, "Zeitraum", "Letzte 24 Monate");

    fireEvent.click(screen.getByRole("tab", { name: "Verlauf" }));
    await screen.findByText("Monatsverlauf");
    expect(screen.getByLabelText("Zeitraum")).toHaveTextContent("Letzte 12 Monate");

    fireEvent.click(screen.getByRole("tab", { name: "Befunde" }));
    await waitFor(() => expect(screen.getByLabelText("Zeitraum")).toHaveTextContent("Letzte 24 Monate"));
  });

  /** Das Register „Kategorien" ist seit 2026-11-11 eine Auswertung über die Zeit. */
  it("zeigt im Register Kategorien jede Kategorie mit Summe und öffnet sie im Einzelnen", async () => {
    await grunddaten();
    await sqliteLedgerRepository.speichern({
      id: "i1", datum: "2026-06-01", betrag: -12345, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1", notiz: "Altpapier",
    });
    const nutzer = userEvent.setup();
    rendere(<AnalyseScreen />);
    fireEvent.click(await screen.findByRole("tab", { name: "Kategorien" }));

    await screen.findByText("Kategorien über die Zeit");
    const zeile = (await screen.findByText("Lebensmittel")).closest("tr") as HTMLElement;
    expect(zeile.textContent).toMatch(/123,45/);
    expect(zeile.textContent).toMatch(/100 %/);

    await nutzer.click(zeile);
    // Darunter die Kategorie im Einzelnen, mit ihren Buchungen.
    await waitFor(() => expect(screen.getAllByTitle(/Buchung öffnen/).length).toBeGreaterThan(0));
  });
});

describe("ReviewScreen", () => {
  it("rendert im Leerzustand", async () => {
    rendere(<ReviewScreen />);
    await waitFor(() => expect(document.body.textContent).toBeTruthy());
  });

  it("listet offene Umsätze aus dem Import", async () => {
    await grunddaten();
    await sqliteUmsatzRepository.anlegen({
      id: "u1", laufId: "l1", zahlungskontoId: "k1", buchungstag: "2026-01-05",
      betrag: -2599, waehrung: "EUR", gegenpartei: "Buchhandlung Beispiel",
      verwendungszweck: "Fachbuch", rohHash: "h1", status: "neu",
    });
    rendere(<ReviewScreen />);
    await waitFor(() =>
      expect(document.body.textContent).toMatch(/Buchhandlung Beispiel|Fachbuch|25,99/),
    );
  });

  it("legt eine Zeile weg, die nie übernommen wird", async () => {
    // Der gemeldete Fall: neun Zeilen aus einem Dateiimport standen dauerhaft in der
    // Inbox — ohne Kategorie, ohne Weg nach vorn und ohne Weg hinaus.
    await grunddaten();
    await sqliteUmsatzRepository.anlegen({
      id: "u1", laufId: "l1", zahlungskontoId: "k1", buchungstag: "2026-01-05",
      betrag: -2599, waehrung: "EUR", gegenpartei: "Buchhandlung Beispiel",
      verwendungszweck: "Fachbuch", rohHash: "h1", status: "neu",
    });
    const nutzer = userEvent.setup();
    rendere(<ReviewScreen />);
    await screen.findByText("Buchhandlung Beispiel");

    await nutzer.click(screen.getByLabelText(/diese zeile weglegen/i));

    await waitFor(() => expect(screen.queryByText("Buchhandlung Beispiel")).not.toBeInTheDocument());
    // Weggelegt heisst nicht gelöscht: die Zeile bleibt und zählt bei der
    // Dublettenprüfung weiter mit.
    const alle = await sqliteUmsatzRepository.alle();
    expect(alle).toHaveLength(1);
    expect(alle[0].status).toBe("verworfen");
  });

  it("zeigt bei jedem Vorschlag, woher er kommt", async () => {
    await grunddaten();
    await sqliteUmsatzRepository.anlegen({
      id: "u1", laufId: "l1", zahlungskontoId: "k1", buchungstag: "2026-01-05",
      betrag: -2599, waehrung: "EUR", gegenpartei: "Buchhandlung Beispiel",
      verwendungszweck: "Fachbuch", rohHash: "h1", status: "neu",
      vorschlag: { kategorieId: "kat1", charakter: "Aufwand", quelle: "ki" },
    });

    rendere(<ReviewScreen />);

    // Ohne die Herkunft ist einem Vorschlag nicht anzusehen, ob ihn ein Vertrag, eine
    // Festlegung oder das Modell gesetzt hat — und damit nicht, wie sehr man ihm traut.
    await waitFor(() => expect(screen.getAllByText("Erkennung").length).toBeGreaterThan(0));
  });

  it("begründet einen Vorschlag des Modells mit seinen Belegen", async () => {
    await grunddaten();
    await sqliteKlassifikatorRepository.speichern({
      modell: trainieren([
        { merkmale: ["emp=buchhandlung beispiel", "vwz:fachbuch", "vz:-"], kategorieId: "kat1" },
        { merkmale: ["emp=ganz anderer"], kategorieId: "kat2" },
      ]),
      trainiertAm: "2026-08-17T10:00:00.000Z",
    });
    await sqliteUmsatzRepository.anlegen({
      id: "u1", laufId: "l1", zahlungskontoId: "k1", buchungstag: "2026-01-05",
      betrag: -2599, waehrung: "EUR", gegenpartei: "Buchhandlung Beispiel",
      verwendungszweck: "Fachbuch", rohHash: "h1", status: "neu",
      vorschlag: { kategorieId: "kat1", charakter: "Aufwand", quelle: "ki" },
    });

    rendere(<ReviewScreen />);

    await waitFor(() => expect(screen.getAllByText("Erkennung").length).toBeGreaterThan(0));
    // Die Belege werden beim Anzeigen neu gerechnet — sie hängen am aktuellen Modell.
    expect(document.body.textContent).toMatch(/emp=buchhandlung beispiel/);
    expect(document.body.textContent).toMatch(/sicher/);
  });
});

describe("ImportScreen", () => {
  it("rendert die Dateiauswahl", async () => {
    rendere(<ImportScreen />);
    await waitFor(() => expect(document.body.textContent).toBeTruthy());
  });
});

describe("EinstellungenScreen", () => {
  it("rendert die Einstellungen", async () => {
    rendere(<EinstellungenScreen />);
    await waitFor(() => expect(document.body.textContent).toBeTruthy());
  });

  it("zeigt angelegte Stammdaten", async () => {
    await grunddaten();
    await sqlitePersonRepository.speichern({ id: "p1", name: "Bruce", rolle: "hauptperson" });
    const nutzer = userEvent.setup();
    rendere(<EinstellungenScreen />);
    await registerWaehlen(nutzer, /^Personalisierung$/);
    await waitFor(() => expect(document.body.textContent).toMatch(/Bruce|Girokonto|Lebensmittel/));
  });
});
