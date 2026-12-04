/** @vitest-environment jsdom */
// Die Monatskarten oben in der Übersicht.
//
// Zwei Ebenen: die Karten selbst gegen übergebene Daten (dort ist `heute` festgenagelt,
// damit die Tests nicht mit der Uhr wandern), und einmal der ganze Weg über den
// UebersichtScreen gegen eine echte In-Memory-SQLite — der prüft die Verdrahtung
// (Repositories, Spalten-Mapping), nicht die Rechnung. Die Rechnung selbst steht in
// `core/ergebnis.test.ts`.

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
import { ErgebnisKarten } from "./ErgebnisKarten";
import { UebersichtScreen } from "./UebersichtScreen";
import { sqliteBudgetRepository } from "../../persistence/sqliteBudgetRepository";
import { sqliteLedgerRepository } from "../../persistence/sqliteLedgerRepository";
import {
  sqliteKategorieRepository,
  sqliteZahlungskontoRepository,
} from "../../persistence/sqliteStammdatenRepositories";
import { sqliteRuecklagenRepository } from "../../persistence/sqliteRuecklagenRepository";
import { sqliteVorsorgeRepository } from "../../persistence/sqliteVorsorgeRepository";
import { sqliteVermoegenRepository } from "../../persistence/sqliteVermoegenRepository";
import { ergebnisbasis, monatsErgebnisse } from "../../../core";
import type { Budget, ErgebnisVorsorge, Ruecklage, IstBuchung, Kategorie, Zahlungskonto, Zahlungsregel } from "../../../core";
import { planzahlungSpeichern } from "../../../testwerkzeug/planzahlung";

let db: Database;
beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
});

const KATEGORIEN: Kategorie[] = [
  { id: "wohnen", name: "Wohnen", defaultCharakter: "Aufwand" },
  { id: "miete", name: "Miete", elternId: "wohnen", defaultCharakter: "Aufwand" },
  { id: "lebenshaltung", name: "Lebenshaltung", defaultCharakter: "Aufwand" },
  { id: "lebensmittel", name: "Lebensmittel", elternId: "lebenshaltung", defaultCharakter: "Aufwand" },
  { id: "urlaub", name: "Urlaub", defaultCharakter: "Aufwand" },
  { id: "gehalt", name: "Gehalt", defaultCharakter: "Ertrag" },
];

const KONTEN: Zahlungskonto[] = [{ id: "giro", bezeichnung: "Giro", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0 }];

const REGELN: Zahlungsregel[] = [
  { id: "r-miete", bezeichnung: "Vermieter", betrag: -53000, rhythmus: "monatlich", startdatum: "2026-01-04", charakter: "Aufwand", kategorieId: "miete", vertragId: "v-miete" },
  { id: "r-lohn", bezeichnung: "Arbeitgeber", betrag: 280000, rhythmus: "monatlich", startdatum: "2026-01-28", charakter: "Ertrag", kategorieId: "gehalt", vertragId: "v-lohn" },
];

const BUDGETS: Budget[] = [{ id: "b1", kategorieId: "lebenshaltung", kontoId: "giro", betraege: [{ abMonat: "2026-01", betrag: 43000 }], art: "monatlich", start: "2026-01-01" }];

const IST: IstBuchung[] = [
  { id: "i1", datum: "2026-08-05", betrag: -51800, kontoId: "giro", kategorieId: "miete", charakter: "Aufwand", quelle: "import" },
  { id: "i2", datum: "2026-08-11", betrag: -7000, kontoId: "giro", kategorieId: "lebensmittel", charakter: "Aufwand", quelle: "import" },
];

// Rücklage: 12.000,00 auf 100 Monate → 120,00 im Monat. Kalkulatorisch, nie gebucht.
const RUECKLAGEN: Ruecklage[] = [
  { id: "g-auto", bezeichnung: "Auto", ziel: 1200000, fristMonate: 100, beginn: "2024-01-01" },
];

const ROH = {
  regeln: REGELN, budgets: BUDGETS, ruecklagen: [] as Ruecklage[], ausbuchungen: [], ruecklagenzuordnungen: [], ist: IST, kategorien: KATEGORIEN,
  konten: KONTEN, vertragJeBuchung: new Map([["i1", "v-miete"]]), heute: "2026-08-16",
};

/** Dass der Test den Kern anfasst, ist erlaubt — die Schichtgrenze gilt dem Produktivcode. */
function props(over: Partial<typeof ROH> = {}) {
  const roh = { ...ROH, ...over };
  return {
    ergebnisse: monatsErgebnisse(ergebnisbasis(roh)),
    hatPlandaten: roh.regeln.length > 0 || roh.budgets.length > 0 || roh.ruecklagen.length > 0,
    kategorieNamen: new Map(roh.kategorien.map((k) => [k.id, k.name])),
    empfaenger: new Map<string, string>(),
  };
}

/**
 * Die Karte eines Monats. Der EinstellungenProvider rendert erst nach dem Laden, deshalb
 * asynchron. Der Weg über drei Elternebenen hängt am Aufbau der Card (Titel → Titelblock
 * → Kopfzeile → Karte) — bricht die, bricht dieser Helfer sichtbar und nicht still.
 */
async function karte(titel: string): Promise<HTMLElement> {
  const kopf = await screen.findByText(titel);
  const box = kopf.parentElement?.parentElement?.parentElement;
  if (!box) throw new Error(`Karte nicht gefunden: ${titel}`);
  return box;
}

const text = (schluessel: string) => i18n.t(schluessel);

describe("ErgebnisKarten", () => {
  it("zeigt den laufenden Monat und die beiden folgenden", async () => {
    rendere(<ErgebnisKarten {...props()} />);
    expect(await screen.findByText("August 2026")).toBeInTheDocument();
    expect(screen.getByText("September 2026")).toBeInTheDocument();
    expect(screen.getByText("Oktober 2026")).toBeInTheDocument();
  });

  it("rechnet im laufenden Monat Bisheriges und Geplantes nebeneinander auf", async () => {
    rendere(<ErgebnisKarten {...props()} />);
    const august = await karte("August 2026");
    // Unter dem Strich: bisher −518,00 − 70,00, geplant 2800,00 − 530,00 − 430,00.
    expect(within(august).getByText("−588,00 €")).toBeInTheDocument();
    expect(within(august).getByText("+1.840,00 €")).toBeInTheDocument();
    expect(within(august).getByText("−530,00")).toBeInTheDocument();
  });

  it("nennt am Budget, was im Monat zurückkam, und zeichnet es in den Balken", async () => {
    const mitErstattung: IstBuchung[] = [
      ...IST,
      { id: "i3", datum: "2026-08-13", betrag: 2500, kontoId: "giro", kategorieId: "lebensmittel", charakter: "Aufwand", quelle: "import" },
    ];
    rendere(<ErgebnisKarten {...props({ ist: mitErstattung })} />);
    const august = await karte("August 2026");
    const nutzer = userEvent.setup();
    if (!august.querySelector("[data-zurueck-text]")) await nutzer.click(within(august).getByText(text("ergebnis.zeile.laufend")));
    const zeile = august.querySelector("[data-zurueck-text]")!;
    expect(zeile.textContent).toContain(i18n.t("budgets.davonZurueck", { betrag: "" }).trim());
    expect(zeile.textContent).toContain("25,00");
    expect(august.querySelector("[data-zurueck]")).not.toBeNull();
  });

  it("zieht nach den Pflichten eine Zwischensumme", async () => {
    rendere(<ErgebnisKarten {...props()} />);
    const august = await karte("August 2026");
    expect(within(august).getByText(text("ergebnis.stufe.nachPflichten"))).toBeInTheDocument();
    expect(within(august).getByText("+2.270,00 €")).toBeInTheDocument();
  });

  it("wiederholt das Ergebnis nicht als Zwischensumme, wenn danach nichts mehr abgeht", async () => {
    rendere(<ErgebnisKarten {...props()} />);
    const august = await karte("August 2026");
    // Ohne Rücklagen und Vorsorge wäre „was der Alltag übrig lässt" dieselbe Zahl.
    expect(within(august).queryByText(text("ergebnis.stufe.nachAlltag"))).not.toBeInTheDocument();
    expect(within(august).getByText(text("ergebnis.stufe.ergebnis"))).toBeInTheDocument();
  });

  it("stellt das Bisherige vor das Geplante", async () => {
    rendere(<ErgebnisKarten {...props()} />);
    const august = await karte("August 2026");
    const ist = within(august).getByText(text("ergebnis.spalteIst"));
    const plan = within(august).getByText(text("ergebnis.spaltePlan"));
    expect(ist.compareDocumentPosition(plan) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("nennt nur am laufenden Monat, womit er voraussichtlich endet", async () => {
    rendere(<ErgebnisKarten {...props()} />);
    const august = await karte("August 2026");
    expect(within(august).getByText(text("ergebnis.erwartet"))).toBeInTheDocument();
    const september = await karte("September 2026");
    expect(within(september).queryByText(text("ergebnis.erwartet"))).not.toBeInTheDocument();
  });

  it("zeigt für kommende Monate nur die Plan-Spalte und keinen Weg zum Konto", async () => {
    rendere(<ErgebnisKarten {...props()} />);
    const september = await karte("September 2026");
    expect(within(september).queryByText(text("ergebnis.spalteIst"))).not.toBeInTheDocument();
    expect(within(september).getByText("+1.840,00 €")).toBeInTheDocument();
    expect(within(september).queryByText(new RegExp(text("ergebnis.ueberleitung.titel").replace("?", "\\?")))).not.toBeInTheDocument();
  });

  it("klappt die Fixkosten auf und zeigt, was schon gebucht ist", async () => {
    const nutzer = userEvent.setup();
    rendere(<ErgebnisKarten {...props()} />);
    const august = await karte("August 2026");

    expect(within(august).queryByText("Vermieter")).not.toBeInTheDocument();
    await nutzer.click(within(august).getByText(text("ergebnis.zeile.fixkosten")));

    expect(within(august).getByTitle("Vermieter")).toBeInTheDocument();
    // Der TATSÄCHLICH gebuchte Betrag steht am Posten, nicht der geplante — einmal in
    // der Zeilensumme, einmal am aufgeklappten Posten.
    expect(within(august).getAllByText("−518,00")).toHaveLength(2);
  });

  it("zeigt einen Vertrag ohne zugeordnete Zahlung als offen", async () => {
    const nutzer = userEvent.setup();
    rendere(<ErgebnisKarten {...props({ vertragJeBuchung: new Map() })} />);
    const august = await karte("August 2026");
    await nutzer.click(within(august).getByText(text("ergebnis.zeile.fixkosten")));
    expect(within(august).getAllByText(text("ergebnis.statusOffen")).length).toBeGreaterThan(0);
    // Die Zahlung steht dann als Ungeplantes da — gezählt wird sie genau einmal.
    expect(within(august).getByText(text("ergebnis.zeile.ungeplant"))).toBeInTheDocument();
  });

  it("klappt die laufenden Kosten auf und zeigt, wie weit der Rahmen durch ist", async () => {
    const nutzer = userEvent.setup();
    rendere(<ErgebnisKarten {...props()} />);
    const august = await karte("August 2026");

    await nutzer.click(within(august).getByText(text("ergebnis.zeile.laufend")));
    expect(within(august).getByText("Lebenshaltung")).toBeInTheDocument();
    expect(within(august).getByText("70,00 / 430,00 €")).toBeInTheDocument();
  });

  /**
   * Kam in einem Monat unterm Strich Geld ZURÜCK — eine Erstattung, die höher war als
   * die Ausgaben derselben Kategorie —, dann ist nichts verbraucht worden. Mit
   * `Math.abs` erschiene der Rückfluss als Verbrauch in genau seiner Höhe.
   */
  it("zeigt einen Rückfluss nicht als Verbrauch", async () => {
    const nutzer = userEvent.setup();
    const zurueck: IstBuchung[] = [
      IST[0],
      { id: "i3", datum: "2026-08-12", betrag: 9000, kontoId: "giro", kategorieId: "lebensmittel", charakter: "Aufwand", quelle: "manuell" },
    ];
    rendere(<ErgebnisKarten {...props({ ist: zurueck })} />);
    const august = await karte("August 2026");

    await nutzer.click(within(august).getByText(text("ergebnis.zeile.laufend")));
    // Das Wort wechselt, der Betrag steht ohne Vorzeichen: ein Minus vor einem Rahmen
    // läse sich als Verbrauch.
    const ist = august.querySelector("[data-budget-ist]")!;
    // Der Anfang genau, der Rahmen dahinter nur am Betrag: vor dem Währungszeichen steht
    // ein geschütztes Leerzeichen.
    expect(ist.textContent!.split(" / ")[0]).toBe(i18n.t("budgets.davonZurueck", { betrag: "90,00" }));
    expect(ist.textContent).toContain("430,00");
    expect(ist.textContent).not.toContain("−");
    // Oben steht „zurück" schon — darunter nicht noch einmal.
    expect(august.querySelector("[data-zurueck-text]")).toBeNull();
    // Im Balken steht nur das grüne Stück.
    expect(august.querySelector("[data-zurueck]")).not.toBeNull();
  });

  /**
   * Oben steht bei einem Stand unter null schon „zurück" (der Überschuss). Eine zweite
   * Zeile mit demselben Wort und einem anderen Betrag darunter las sich als Doppelung.
   */
  it("nennt unter einem Stand unter null das Wort zurück nur einmal, auch wenn im Monat etwas ausgegeben wurde", async () => {
    const nutzer = userEvent.setup();
    // 30,00 ausgegeben, 55,00 erstattet: unterm Strich 25,00 zurück.
    const gemischt: IstBuchung[] = [
      IST[0],
      { id: "i4", datum: "2026-08-09", betrag: -3000, kontoId: "giro", kategorieId: "lebensmittel", charakter: "Aufwand", quelle: "manuell" },
      { id: "i5", datum: "2026-08-12", betrag: 5500, kontoId: "giro", kategorieId: "lebensmittel", charakter: "Aufwand", quelle: "manuell" },
    ];
    rendere(<ErgebnisKarten {...props({ ist: gemischt })} />);
    const august = await karte("August 2026");

    await nutzer.click(within(august).getByText(text("ergebnis.zeile.laufend")));
    expect(august.querySelector("[data-budget-ist]")!.textContent!.split(" / ")[0]).toBe(i18n.t("budgets.davonZurueck", { betrag: "25,00" }));
    expect(august.querySelector("[data-zurueck-text]")).toBeNull();
    // Was insgesamt zurückkam, bleibt im Balken zu sehen.
    expect(august.querySelector("[data-zurueck]")).not.toBeNull();
  });

  it("zeigt die Raten der Rücklagen als Kosten und erklärt den Weg zum Konto", async () => {
    const nutzer = userEvent.setup();
    rendere(<ErgebnisKarten {...props({ ruecklagen: RUECKLAGEN })} />);
    const august = await karte("August 2026");
    expect(within(august).getByText(text("ergebnis.zeile.abschreibungen"))).toBeInTheDocument();
    // Jetzt geht nach dem Alltag noch etwas ab — die Zwischensumme steht da.
    expect(within(august).getByText(text("ergebnis.stufe.nachAlltag"))).toBeInTheDocument();
    // Bisher: −588,00 − 120,00.
    expect(within(august).getByText("−708,00 €")).toBeInTheDocument();

    await nutzer.click(within(august).getByRole("button", { name: new RegExp(text("ergebnis.ueberleitung.titel").replace("?", "\\?")) }));
    expect(within(august).getByText(text("ergebnis.ueberleitung.raten"))).toBeInTheDocument();
    // Die Rate blieb auf dem Konto: die Kontostände änderten sich um −588,00.
    expect(within(august).getByText(text("ergebnis.ueberleitung.summe"))).toBeInTheDocument();
    expect(within(august).getByText("−588,00")).toBeInTheDocument();
  });

  /**
   * Summe und Liste der Zeile „Rücklagen" kommen aus derselben Menge — bis auf eines: eine
   * laufende Rücklage, die diesen Monat nichts zurücklegt, steht trotzdem in der Liste,
   * ohne Betrag, und trägt nichts zur Summe bei. Fehlte sie, läse sich die Liste, als gäbe
   * es sie nicht mehr.
   *
   * Der Fall dahinter: jemand führt elf Rücklagen und zählt unter der Zeile acht.
   */
  it("listet unter den Rücklagen jede laufende — die ohne Rate ohne Betrag, mit Wort bei erreichtem Ziel", async () => {
    const nutzer = userEvent.setup();
    const kosten: [Ruecklage, string][] = [
      [{ id: "g1", bezeichnung: "Haldenmoor", ziel: 120000, fristMonate: 100, beginn: "2025-03-01", kategorieId: "urlaub" }, "−12,00"],
      [{ id: "g2", bezeichnung: "Brackwede", ziel: 240000, fristMonate: 60, beginn: "2025-06-01", kategorieId: "wohnen" }, "−40,00"],
      [{ id: "g3", bezeichnung: "Stellwerk", ziel: 90000, fristMonate: 36, beginn: "2026-02-01" }, "−25,00"],
      [{ id: "g4", bezeichnung: "Lindhorst", rate: 1500, beginn: "2024-09-01" }, "−15,00"],
      [{ id: "g5", bezeichnung: "Querfeld", rate: 3300, beginn: "2026-01-01", kategorieId: "lebenshaltung" }, "−33,00"],
      [{ id: "g6", bezeichnung: "Mittelgrund", ziel: 60000, fristMonate: 120, beginn: "2024-01-01" }, "−5,00"],
      [{ id: "g7", bezeichnung: "Ostkamp", ziel: 480000, fristMonate: 48, beginn: "2026-08-01" }, "−100,00"],
      [{ id: "g8", bezeichnung: "Rehwinkel", rate: 700, beginn: "2025-11-01" }, "−7,00"],
    ];
    const ohneKosten: Ruecklage[] = [
      // Frist um, Ziel erreicht: bindet nichts mehr, bis sie abgeschlossen wird.
      { id: "g9", bezeichnung: "Altenbruch", ziel: 60000, fristMonate: 12, beginn: "2024-01-01" },
      { id: "g10", bezeichnung: "Felsenau", ziel: 30000, fristMonate: 6, beginn: "2025-01-01" },
      // Beginnt erst nach den drei gezeigten Monaten.
      { id: "g11", bezeichnung: "Nordlage", ziel: 120000, fristMonate: 12, beginn: "2026-12-01" },
    ];
    rendere(<ErgebnisKarten {...props({ ruecklagen: [...kosten.map(([r]) => r), ...ohneKosten] })} />);
    const august = await karte("August 2026");

    // 12 + 40 + 25 + 15 + 33 + 5 + 100 + 7 — in „bisher" wie in „geplant".
    const zeile = within(august).getByText(text("ergebnis.zeile.abschreibungen")).closest("[aria-expanded]") as HTMLElement;
    expect(zeile.textContent).toMatch(/−237,00.*−237,00/);

    await nutzer.click(zeile);
    for (const [r, betrag] of kosten) {
      // Der Name trägt sich selbst als `title`; seine Zeile ist das Element darüber.
      expect(within(august).getByTitle(r.bezeichnung).parentElement!.textContent).toContain(betrag);
    }
    // Ziel erreicht: da, mit Wort und Häkchen, der Betrag ein Gedankenstrich.
    for (const name of ["Altenbruch", "Felsenau"]) {
      const zeile = within(august).getByTitle(name).parentElement!;
      expect(zeile.textContent).toContain(`✓ ${text("ergebnis.zielErreicht")}`);
      expect(zeile.textContent).toContain("—");
    }
    // Noch nicht begonnen: gibt es in dem Monat noch nicht.
    expect(within(august).queryByTitle("Nordlage")).not.toBeInTheDocument();
    // Zehn Posten — keiner wird zusammengefasst oder gekappt.
    // (Der Scrollbereich der Fläche ist eine Höhe, kein Zeilendeckel: siehe `aufklappen.ts`.)
    const flaeche = within(august).getByTitle("Haldenmoor").parentElement!.parentElement!;
    expect(flaeche.children).toHaveLength(10);
  });

  it("zeigt an einem Budget mit Übertrag den Betrag als Kosten und die Entnahme daneben", async () => {
    const nutzer = userEvent.setup();
    // Bis Migration 81 ein aufbauendes Budget.
    const topf: Budget = { id: "b-urlaub", kategorieId: "urlaub", kontoId: "giro", betraege: [{ abMonat: "2026-01", betrag: 10000 }], art: "uebertrag", start: "2026-01-01" };
    const reise: IstBuchung = { id: "i9", datum: "2026-08-03", betrag: -60000, kontoId: "giro", kategorieId: "urlaub", charakter: "Aufwand", quelle: "import" };
    rendere(<ErgebnisKarten {...props({ budgets: [topf], ist: [...IST, reise] })} />);
    const august = await karte("August 2026");

    // Seit Migration 90 steht es in der Zeile der Budgets.
    await nutzer.click(within(august).getByText(text("ergebnis.zeile.laufend")));
    // Acht Beträge haben sich angesammelt, 600 gehen raus: der Monat kostet den Betrag.
    expect(within(august).getAllByText("−100,00").length).toBeGreaterThan(0);
    expect(within(august).getByText(new RegExp("600,00"))).toBeInTheDocument();
  });

  it("führt ein Budget mit Übertrag bei den Budgets und nicht in der Zeile der Rücklagen", async () => {
    const topf: Budget = { id: "b-urlaub", kategorieId: "urlaub", kontoId: "giro", betraege: [{ abMonat: "2026-01", betrag: 10000 }], art: "uebertrag", start: "2026-01-01" };
    rendere(<ErgebnisKarten {...props({ ruecklagen: [...RUECKLAGEN], budgets: [topf] })} />);
    const august = await karte("August 2026");
    // Die Zeile „Rücklagen" trägt nur die Rücklagen (120,00, siehe oben) …
    const ruecklagen = within(august).getByText(text("ergebnis.zeile.abschreibungen")).closest("[aria-expanded]") as HTMLElement;
    expect(ruecklagen.textContent).toMatch(/−120,00/);
    // … und die 100,00 des Budgets mit Übertrag stehen bei den Budgets.
    const budgets = within(august).getByText(text("ergebnis.zeile.laufend")).closest("[aria-expanded]") as HTMLElement;
    expect(budgets.textContent).toMatch(/−100,00/);
  });

  it("zeigt am Vorsorgeziel die Rate als Kosten und daneben, was überwiesen wurde", async () => {
    const nutzer = userEvent.setup();
    const konten: Zahlungskonto[] = [...KONTEN, { id: "anlage", bezeichnung: "Anlage", typ: "Depot", klasse: "investment", inhaberIds: [], saldo: 0 }];
    const ist: IstBuchung[] = [
      ...IST,
      { id: "u1", datum: "2026-08-10", betrag: -30000, kontoId: "giro", gegenkontoId: "anlage", transferId: "t1", charakter: "Umschichtung", quelle: "manuell" },
      { id: "u2", datum: "2026-08-10", betrag: 30000, kontoId: "anlage", gegenkontoId: "giro", transferId: "t1", charakter: "Umschichtung", quelle: "manuell" },
    ];
    // Lücke 1.000 über zwölf Monate Entnahme, ohne Rendite und ohne Vermögen, zwölf
    // Monate bis zum Ziel: die Rate ist 1.000 im Monat.
    const vorsorge: ErgebnisVorsorge = {
      zielId: "z1",
      bezeichnung: "Hasselbrink",
      annahmen: [{ zielId: "z1", abMonat: "2026-08", zielMonat: "2027-08", wunschMonatlich: 250000, renteMonatlich: 150000, entnahmeMonate: 12, renditeBp: 0 }],
      bestand: { konten, buchungen: ist, depots: [], depotwerte: [], gegenstaende: [], werte: [] },
    };
    rendere(<ErgebnisKarten {...props()} ergebnisse={monatsErgebnisse(ergebnisbasis({ ...ROH, konten, ist, vorsorge }))} />);
    const august = await karte("August 2026");

    await nutzer.click(within(august).getByText(text("ergebnis.zeile.vorsorge")));
    expect(within(august).getByTitle("Hasselbrink")).toBeInTheDocument();
    expect(within(august).getAllByText("−1.000,00").length).toBeGreaterThan(0);
    const ueberwiesen = i18n.t("ergebnis.ueberwiesen", { betrag: "" }).trim();
    expect(within(august).getByText((inhalt) => inhalt.includes(ueberwiesen) && inhalt.includes("300,00"))).toBeInTheDocument();

    // Und im Weg zum Konto: die Rate blieb, die Überweisung ging, und sie liegt auf einem eigenen Konto.
    await nutzer.click(within(august).getByRole("button", { name: new RegExp(text("ergebnis.ueberleitung.titel").replace("?", "\\?")) }));
    expect(within(august).getByText(text("ergebnis.ueberleitung.zufuehrung"))).toBeInTheDocument();
    expect(within(august).getByText(text("ergebnis.ueberleitung.vorsorgeEigen"))).toBeInTheDocument();
  });

  it("weist darauf hin, wenn gar keine Einnahmen geplant sind", async () => {
    rendere(<ErgebnisKarten {...props({ regeln: [REGELN[0]] })} />);
    expect(await screen.findByText(text("ergebnis.hinweisKeineEinnahmen"))).toBeInTheDocument();
  });

  it("zeigt ohne Verträge, Budgets und Rücklagen einen Hinweis statt drei leerer Karten", async () => {
    rendere(<ErgebnisKarten {...props({ regeln: [], budgets: [] })} />);
    expect(await screen.findByText(text("ergebnis.leer"))).toBeInTheDocument();
    expect(screen.queryByText("August 2026")).not.toBeInTheDocument();
  });

  it("schweigt über fehlende Einnahmen, sobald ein Ertrags-Vertrag existiert", async () => {
    rendere(<ErgebnisKarten {...props()} />);
    await screen.findByText("August 2026");
    expect(screen.queryByText(text("ergebnis.hinweisKeineEinnahmen"))).not.toBeInTheDocument();
  });
});

describe("Übersicht — Monatskarten am echten Schema", () => {
  it("lädt Regeln, Budgets und Rücklagen aus der Datenbank und zeigt die drei Karten", async () => {
    for (const k of KATEGORIEN) await sqliteKategorieRepository.speichern(k);
    for (const r of REGELN) await planzahlungSpeichern({ ...r, vertragId: undefined });
    for (const b of BUDGETS) await sqliteBudgetRepository.speichern(b);
    await sqliteZahlungskontoRepository.speichern({ ...KONTEN[0], saldo: 100000 });
    for (const g of RUECKLAGEN) await sqliteRuecklagenRepository.speichern(g);
    // Eine Buchung im laufenden Monat — welcher das ist, entscheidet hier die echte Uhr.
    const jetzt = new Date();
    const monatsErster = `${jetzt.getFullYear()}-${String(jetzt.getMonth() + 1).padStart(2, "0")}-01`;
    await sqliteLedgerRepository.speichern({
      id: "i1", datum: monatsErster, betrag: -6250, kontoId: "giro",
      kategorieId: "lebensmittel", charakter: "Aufwand", quelle: "manuell",
    });

    rendere(<UebersichtScreen />);

    // Drei Karten, und die Miete steht als Posten der Fixkosten drin (Regel korrekt gemappt).
    await waitFor(() => expect(screen.getAllByText(text("ergebnis.stufe.ergebnis"))).toHaveLength(3));
    const nutzer = userEvent.setup();
    await nutzer.click(screen.getAllByText(text("ergebnis.zeile.fixkosten"))[0]);
    expect(screen.getAllByText("Vermieter").length).toBeGreaterThan(0);
    // Und die Rücklage aus der Datenbank steht mit ihrer Rate in jeder Karte.
    expect(screen.getAllByText(text("ergebnis.zeile.abschreibungen"))).toHaveLength(3);
  });
  it("liest das Vorsorgeziel aus der Datenbank und rechnet seine Rate in jede Karte", async () => {
    for (const k of KATEGORIEN) await sqliteKategorieRepository.speichern(k);
    for (const r of REGELN) await planzahlungSpeichern({ ...r, vertragId: undefined });
    await sqliteZahlungskontoRepository.speichern({ ...KONTEN[0], saldo: 100000 });
    const jetzt = new Date();
    const monat = `${jetzt.getFullYear()}-${String(jetzt.getMonth() + 1).padStart(2, "0")}`;
    await sqliteVorsorgeRepository.zielSpeichern({ id: "z1", bezeichnung: "Hasselbrink" }, `${monat}-01T00:00:00Z`);
    // Ein Ziel weit genug in der Zukunft, dass es in allen drei Karten eine Rate verlangt.
    await sqliteVorsorgeRepository.annahmeSpeichern({
      zielId: "z1", abMonat: monat, zielMonat: `${jetzt.getFullYear() + 10}-01`,
      wunschMonatlich: 250000, renteMonatlich: 150000, entnahmeMonate: 120, renditeBp: 0,
    });

    rendere(<UebersichtScreen />);

    // Ohne Ziel und ohne Umbuchung gäbe es die Zeile gar nicht: sie steht nur da, weil die
    // Rate aus der Datenbank kam.
    await waitFor(() => expect(screen.getAllByText(text("ergebnis.zeile.vorsorge"))).toHaveLength(3));
    const nutzer = userEvent.setup();
    await nutzer.click(screen.getAllByText(text("ergebnis.zeile.vorsorge"))[0]);
    expect(screen.getAllByTitle("Hasselbrink").length).toBeGreaterThan(0);
    const ueberwiesen = i18n.t("ergebnis.ueberwiesen", { betrag: "" }).trim();
    expect(screen.getByText((inhalt) => inhalt.includes(ueberwiesen))).toBeInTheDocument();
  });

  it("zeigt einen Quartalsvertrag im Monat seiner Fälligkeit ganz und in den anderen gar nicht", async () => {
    for (const k of KATEGORIEN) await sqliteKategorieRepository.speichern(k);
    await sqliteZahlungskontoRepository.speichern({ ...KONTEN[0], saldo: 100000 });
    // Fällig im nächsten Monat; der laufende und der übernächste liegen dazwischen.
    const jetzt = new Date();
    const monatsname = (n: number) => {
      const d = new Date(Date.UTC(jetzt.getFullYear(), jetzt.getMonth() + n, 1));
      return { iso: d.toISOString().slice(0, 10), name: `${text(`ergebnis.monat.${d.getUTCMonth() + 1}`)} ${d.getUTCFullYear()}` };
    };
    await planzahlungSpeichern({
      id: "r-quartal", bezeichnung: "Vibora", betrag: -9000, rhythmus: "quartalsweise", startdatum: monatsname(1).iso.replace(/01$/, "15"),
      charakter: "Aufwand", kategorieId: "wohnen",
    });

    rendere(<UebersichtScreen />);
    await waitFor(() => expect(screen.getAllByText(text("ergebnis.stufe.ergebnis"))).toHaveLength(3));

    const vertraege = async (n: number) => {
      const k = await karte(monatsname(n).name);
      return within(k).getByText(text("ergebnis.zeile.fixkosten")).closest(".aufklappzeile")?.textContent ?? "";
    };
    // Nach Fälligkeit: 90,00 ganz im nächsten Monat, nicht ein Drittel in jedem.
    expect(await vertraege(1)).toContain("−90,00");
    expect(await vertraege(0)).not.toContain("30,00");
    expect(await vertraege(0)).toContain("+0,00");
    expect(await vertraege(2)).toContain("+0,00");
    expect(screen.queryByText(i18n.t("ergebnis.anteil", { teile: 3 }))).toBeNull();
  });

  it("liest die Schuld zum Kreditvertrag aus der Datenbank und teilt seine Rate in jeder Karte", async () => {
    for (const k of KATEGORIEN) await sqliteKategorieRepository.speichern(k);
    await sqliteZahlungskontoRepository.speichern({ ...KONTEN[0], saldo: 100000 });
    const jahr = new Date().getFullYear();
    await planzahlungSpeichern({
      id: "r-kredit", bezeichnung: "Tornquist", betrag: -90000, rhythmus: "monatlich", startdatum: `${jahr - 3}-01-20`,
      charakter: "Aufwand", kategorieId: "wohnen", vertragId: "v-kredit",
    });
    // Zwei Jahresauszüge vor dem laufenden Jahr: 150,00 Tilgung im Monat, fortgeschrieben.
    await sqliteVermoegenRepository.verbindlichkeitSpeichern({ id: "s1", bezeichnung: "Darlehen Felsach", art: "immobilienkredit", vertragId: "v-kredit" });
    await sqliteVermoegenRepository.standEintragen({ verbindlichkeitId: "s1", stichtag: `${jahr - 2}-12-31`, restschuld: 6_000_000 }, `${jahr}-01-02T00:00:00Z`);
    await sqliteVermoegenRepository.standEintragen({ verbindlichkeitId: "s1", stichtag: `${jahr - 1}-12-31`, restschuld: 5_820_000 }, `${jahr}-01-02T00:00:00Z`);

    rendere(<UebersichtScreen />);

    // Ohne die Schuld gäbe es die Zeile nicht: sie steht nur da, weil Reihe und Verweis
    // aus der Datenbank kamen.
    await waitFor(() => expect(screen.getAllByText(text("ergebnis.zeile.tilgung"))).toHaveLength(3));
    const nutzer = userEvent.setup();
    await nutzer.click(screen.getAllByText(text("ergebnis.zeile.tilgung"))[0]);
    expect(screen.getAllByTitle("Darlehen Felsach").length).toBeGreaterThan(0);
    expect(screen.getAllByText("−150,00").length).toBeGreaterThan(0);
    // Der Vertrag darüber zeigt nur noch die Zinsen.
    await nutzer.click(screen.getAllByText(text("ergebnis.zeile.fixkosten"))[0]);
    expect(screen.getAllByText("−750,00").length).toBeGreaterThan(0);
    // Das Wort steht im Zusatz neben dem Namen, zusammen mit der Kategorie.
    expect(screen.getAllByText((inhalt) => inhalt.split(" · ").includes(text("ergebnis.nurZinsen"))).length).toBeGreaterThan(0);
  });

  it("klappt ein Budget der Liste auf und zeigt seine Buchungen", async () => {
    for (const k of KATEGORIEN) await sqliteKategorieRepository.speichern(k);
    for (const b of BUDGETS) await sqliteBudgetRepository.speichern(b);
    await sqliteZahlungskontoRepository.speichern({ id: "giro", bezeichnung: "Giro", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0 });
    const jetzt = new Date();
    const monatsErster = `${jetzt.getFullYear()}-${String(jetzt.getMonth() + 1).padStart(2, "0")}-01`;
    await sqliteLedgerRepository.speichern({
      id: "i1", datum: monatsErster, betrag: -6250, kontoId: "giro",
      kategorieId: "lebensmittel", charakter: "Aufwand", quelle: "manuell", notiz: "Wocheneinkauf",
    });

    rendere(<UebersichtScreen />);
    const nutzer = userEvent.setup();
    // Die Budget-Liste unten trägt denselben Kategorienamen wie die aufgeklappte
    // Budgets-Zeile der Karte — deshalb über die aufklappende Kopfzeile greifen (seit der
    // Balken darunter benannt ist, trägt auch er den Namen).
    const kopf = await screen.findByRole("button", { name: /Lebenshaltung/ });
    expect(screen.queryByText("Wocheneinkauf")).not.toBeInTheDocument();

    await nutzer.click(kopf);
    expect(await screen.findByText("Wocheneinkauf")).toBeInTheDocument();
    // Ohne Summenzeile: der Betrag steht schon in der Budgetzeile darüber.
    expect(screen.queryByText("Verbraucht")).not.toBeInTheDocument();
  });

  /**
   * Und von dort aus weiter in die Buchung.
   *
   * Die aufgeklappte Liste ist die Stelle, an der eine falsch einsortierte Zeile auffällt:
   * man sieht sie unter einem Budget stehen, in das sie nicht gehört. Ohne den Weg von
   * hier aus musste man sie sich merken und im Kontoauszug wiederfinden.
   */
  it("öffnet die Buchung aus der aufgeklappten Budgetliste", async () => {
    for (const k of KATEGORIEN) await sqliteKategorieRepository.speichern(k);
    for (const b of BUDGETS) await sqliteBudgetRepository.speichern(b);
    await sqliteZahlungskontoRepository.speichern({ id: "giro", bezeichnung: "Giro", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0 });
    const jetzt = new Date();
    const monatsErster = `${jetzt.getFullYear()}-${String(jetzt.getMonth() + 1).padStart(2, "0")}-01`;
    await sqliteLedgerRepository.speichern({
      id: "i1", datum: monatsErster, betrag: -6250, kontoId: "giro",
      kategorieId: "lebensmittel", charakter: "Aufwand", quelle: "manuell", notiz: "Wocheneinkauf",
    });

    rendere(<UebersichtScreen />);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: /Lebenshaltung/ }));

    // Die Zeile hat die Rolle eines Knopfs und steht in der Tab-Reihenfolge — nur so ist
    // sie auch mit der Tastatur erreichbar (seit 2026-11-09 eine Tabellenzeile in
    // `Aufklapptabelle`, vorher ein echtes <button>).
    const zeile = (await screen.findByText("Wocheneinkauf")).closest('[role="button"]') as HTMLElement | null;
    expect(zeile).not.toBeNull();
    expect(zeile!.tabIndex).toBe(0);

    await nutzer.click(zeile!);
    const dialog = await screen.findByRole("dialog");
    // Nach den DATEN suchen, die der Test angelegt hat: der Dialog zeigt die Buchung.
    expect(within(dialog).getAllByDisplayValue("Wocheneinkauf").length).toBeGreaterThan(0);
  });
});
