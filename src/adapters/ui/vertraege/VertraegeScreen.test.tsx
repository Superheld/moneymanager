/** @vitest-environment jsdom */
// Vertragsvorschläge — von der Oberfläche bis ins Schema.
//
// Der Weg ist hier besonders leicht zu brechen, weil er über ZWEI Tabellen läuft: der
// Empfänger steht am `umsatz`, der Betrag an der `ist_buchung`, verbunden über
// `istbuchung_id`. Ein falsches Spalten-Mapping würde die Erkennung nicht knallen
// lassen, sondern still nichts finden — deshalb geht dieser Test durch die echte DB.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));

import { klickbareZeile, auswahlWaehlen, frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { VertraegeScreen } from "./VertraegeScreen";
import { sqliteVertragRepository } from "../../persistence/sqliteVertragRepository";
import {
  sqliteVertragserkennungRepository,
  sqliteVertragszuordnungRepository,
  vertragspflegeDeps,
} from "../../persistence/sqliteVertragZuordnungRepositories";
import { vertraegePflegen, zuordnungenAbgleichen } from "../../../application/vertraege/vertragszuordnung";
import { appStarten } from "../../dienste";
import { addMonate, parseIso, standardErkennung, toIso } from "../../../core";
import i18n from "../../../i18n/i18n";
import { sqliteZahlungsregelRepository } from "../../persistence/sqliteZahlungsregelRepository";
import { sqliteLedgerRepository } from "../../persistence/sqliteLedgerRepository";
import { sqliteUmsatzRepository } from "../../persistence/sqliteImportRepositories";
import {
  sqliteKategorieRepository,
  sqliteZahlungskontoRepository,
} from "../../persistence/sqliteStammdatenRepositories";
import { planzahlungSpeichern } from "../../../testwerkzeug/planzahlung";

let db: Database;

beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
});

const heute = new Date();
const tagVor = (n: number) =>
  new Date(heute.getTime() - n * 86_400_000).toISOString().slice(0, 10);
const tagNach = (n: number) => tagVor(-n);
/** Ein ISO-Datum, wie die deutsche Oberfläche es mit Jahr zeigt (`useDatum().mitJahr`). */
const datumDe = (iso: string) => iso.split("-").reverse().join(".");

/** Legt `n` monatliche Abbuchungen samt zugehöriger Umsätze an. */
async function monatsreihe(praefix: string, gegenpartei: string, betrag: number, n = 12) {
  for (let i = 0; i < n; i++) {
    const id = `${praefix}-${i}`;
    const datum = tagVor(i * 30);
    await sqliteLedgerRepository.speichern({
      id, datum, betrag: -betrag, kontoId: "k1", charakter: "Aufwand", quelle: "import",
    });
    await sqliteUmsatzRepository.anlegen({
      id: `u-${id}`, laufId: "l1", zahlungskontoId: "k1", buchungstag: datum,
      betrag: -betrag, waehrung: "EUR", gegenpartei, verwendungszweck: "",
      rohHash: `h-${id}`, status: "verbucht", istbuchungId: id,
    });
  }
}

/** Dieselbe Reihe als Eingang: positiver Betrag, Charakter Ertrag (Gehalt). */
async function einnahmereihe(praefix: string, gegenpartei: string, betrag: number, n = 12) {
  for (let i = 0; i < n; i++) {
    const id = `${praefix}-${i}`;
    const datum = tagVor(i * 30);
    await sqliteLedgerRepository.speichern({
      id, datum, betrag, kontoId: "k1", charakter: "Ertrag", quelle: "import",
    });
    await sqliteUmsatzRepository.anlegen({
      id: `u-${id}`, laufId: "l1", zahlungskontoId: "k1", buchungstag: datum,
      betrag, waehrung: "EUR", gegenpartei, verwendungszweck: "",
      rohHash: `h-${id}`, status: "verbucht", istbuchungId: id,
    });
  }
}

async function konto() {
  await sqliteZahlungskontoRepository.speichern({
    id: "k1", bezeichnung: "Girokonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 250000,
  });
}

/**
 * Die Maske trennt Vertragsbeginn und erste Fälligkeit. Solange ein Feld beides war,
 * verschob das Nachtragen des echten Vertragsbeginns (2015 statt „heute") sämtliche
 * geplanten Zahlungen — bei einem Jahresvertrag um bis zu elf Monate.
 */
/**
 * Drei Blicke auf denselben Bestand. Geprüft wird an den Zahlen, die der Test selbst
 * anlegt — Reihenfolge und Rücklagenbetrag —, nicht an Beschriftungen.
 */
describe("VertraegeScreen — Ansichten", () => {
  /** Ein Vertrag samt Regel; künftiger Start ⇒ die nächste Fälligkeit IST der Start. */
  async function vertragMitRegel(id: string, anbieter: string, betrag: number, rhythmus: string, start: string, art?: "abo" | "dauervertrag") {
    await sqliteVertragRepository.speichern({
      id, anbieter, beginn: start, verlaengerung: "keine", ...(art ? { art } : {}),
    });
    await planzahlungSpeichern({
      id: `r-${id}`, bezeichnung: anbieter, betrag, rhythmus: rhythmus as "monatlich",
      startdatum: start, charakter: "Aufwand", kontoId: "k1", vertragId: id,
    });
  }

  async function bestand() {
    await konto();
    await vertragMitRegel("a", "Alpha", -12000, "jaehrlich", tagNach(40));
    await vertragMitRegel("b", "Beta", -5544, "quartalsweise", tagNach(10));
    await vertragMitRegel("c", "Gamma", -4700, "monatlich", tagNach(100));
  }

  /** Anbieternamen in der Reihenfolge, in der sie in den Tabellen stehen. */
  function zeilenfolge(): string[] {
    return [...document.querySelectorAll("tbody tr")]
      .map((tr) => tr.querySelector("td")?.textContent?.trim() ?? "")
      .filter((x) => ["Alpha", "Beta", "Gamma"].includes(x));
  }

  /** 120 €/Jahr → 10,00 pro Monat; 55,44 €/Quartal → 18,48; monatlich zählt nicht mit. */
  it("nennt den monatlichen Rücklagenbedarf der nicht-monatlichen Verträge", async () => {
    await bestand();
    rendere(<VertraegeScreen />);
    await screen.findByText("Alpha");
    await waitFor(() => expect(document.body.textContent).toMatch(/28,48/));
  });

  /**
   * Die Kennzahlen sind die erste Stufe der Ergebnisrechnung, über die Verträge als Plan:
   * Kosten je Monat statt Betrag je Fälligkeit. 120/Jahr → 10,00, 55,44/Quartal → 18,48,
   * dazu 47,00 monatlich: 75,48 Fixkosten. Die Sparrate ist eine Umbuchung und zählt in
   * keine der beiden Summen — sonst stünde hier eine andere Zahl als in der Übersicht.
   */
  it("nennt Fixkosten, Einnahmen und was nach den Pflichten bleibt — je Monat", async () => {
    await bestand();
    await sqliteVertragRepository.speichern({
      id: "e", anbieter: "Epsilon", beginn: tagNach(5), verlaengerung: "keine", art: "dauervertrag",
    });
    await planzahlungSpeichern({
      id: "r-e", bezeichnung: "Epsilon", betrag: 200000, rhythmus: "monatlich",
      startdatum: tagNach(5), charakter: "Ertrag", kontoId: "k1", vertragId: "e",
    });
    await sqliteZahlungskontoRepository.speichern({
      id: "k2", bezeichnung: "Tagesgeld", typ: "Tagesgeld", klasse: "sparen", inhaberIds: [], saldo: 0,
    });
    await sqliteVertragRepository.speichern({
      id: "u", anbieter: "Zeta", beginn: tagNach(5), verlaengerung: "keine", art: "umbuchung",
    });
    await planzahlungSpeichern({
      id: "r-u", bezeichnung: "Zeta", betrag: -30000, rhythmus: "monatlich",
      startdatum: tagNach(5), charakter: "Umschichtung", kontoId: "k1", gegenkontoId: "k2", vertragId: "u",
    });
    rendere(<VertraegeScreen />);
    await screen.findByText("Alpha");

    const kpis = document.querySelector(".kpis") as HTMLElement;
    const kachel = (schluessel: string) => within(kpis).getByText(i18n.t(schluessel)).parentElement!.textContent ?? "";
    await waitFor(() => expect(kachel("vertraege.kpiFixkosten")).toMatch(/75,48/));
    expect(kachel("vertraege.kpiEinnahmen")).toMatch(/2\.000,00/);
    // 2.000,00 − 75,48 — ohne die 300,00 der Umbuchung.
    expect(kachel("ergebnis.stufe.nachPflichten")).toMatch(/1\.924,52/);
  });

  it("zeigt je Vertrag die Kosten je Monat neben dem Betrag je Fälligkeit", async () => {
    await bestand();
    rendere(<VertraegeScreen />);
    const zeile = (await screen.findByText("Alpha")).closest("tr") as HTMLElement;
    // Der Jahresbeitrag steht mit beidem da: was abgeht und was er kostet.
    expect(zeile.textContent).toMatch(/120,00/);
    expect(zeile.textContent).toMatch(/10,00/);
  });

  /**
   * Der Filter nach Art blendet in der Liste aus, lässt die Kennzahlen darüber aber
   * stehen: die gelten dem ganzen Bestand und kommen fertig aus der Anwendungsschicht.
   * Und mit nur EINER Art im Bestand gibt es ihn gar nicht — zwischen „alle" und ihr
   * gäbe es nichts zu wählen.
   */
  it("filtert die Liste nach Art und lässt die Kennzahlen beim ganzen Bestand", async () => {
    await konto();
    await vertragMitRegel("a", "Alpha", -12000, "jaehrlich", tagNach(40), "abo");
    await vertragMitRegel("b", "Beta", -5544, "quartalsweise", tagNach(10), "dauervertrag");
    // Gamma OHNE Art: das Feld ist optional und zählt dann als Abo.
    await vertragMitRegel("c", "Gamma", -4700, "monatlich", tagNach(100));
    const nutzer = userEvent.setup();
    /** Der Anbieter steht mit seiner Art-Pille in derselben Zelle, daher der Anfang. */
    const anbieter = () =>
      [...document.querySelectorAll("tbody tr")].map((tr) => tr.querySelector("td")?.textContent?.trim() ?? "")
        .map((x) => ["Alpha", "Beta", "Gamma"].find((n) => x.startsWith(n)))
        .filter(Boolean);
    rendere(<VertraegeScreen />);
    await screen.findByText("Alpha");

    await auswahlWaehlen(nutzer, "Art", "Dauervertrag");
    await waitFor(() => expect(anbieter()).toEqual(["Beta"]));
    // Die Anzahl oben zählt weiter alle drei.
    const kpis = document.querySelector(".kpis") as HTMLElement;
    expect(within(kpis).getByText(i18n.t("vertraege.kpiAnzahl")).parentElement!.textContent).toMatch(/3/);

    await auswahlWaehlen(nutzer, "Art", "Abo");
    await waitFor(() => expect(anbieter()).toEqual(["Alpha", "Gamma"]));

    await auswahlWaehlen(nutzer, "Art", "Alle Arten");
    await waitFor(() => expect(anbieter()).toEqual(["Alpha", "Beta", "Gamma"]));
  });

  it("bietet den Filter nach Art nicht an, solange es nur eine Art gibt", async () => {
    await bestand();
    rendere(<VertraegeScreen />);
    await screen.findByText("Alpha");
    expect(screen.queryByLabelText("Art")).toBeNull();
  });

  it("sortiert die Fälligkeits-Ansicht nach der nächsten Zahlung", async () => {
    await bestand();
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Alpha");

    await nutzer.click(screen.getByRole("button", { name: /fälligkeit/i }));
    // Beta zahlt in 10 Tagen, Alpha in 40, Gamma in 100.
    await waitFor(() => expect(zeilenfolge()).toEqual(["Beta", "Alpha", "Gamma"]));
  });

  it("gruppiert die Turnus-Ansicht nach Takt und zeigt die Rücklage je Vertrag", async () => {
    await bestand();
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Alpha");

    await nutzer.click(screen.getByRole("button", { name: /turnus/i }));
    // Vom kürzesten zum längsten Takt: monatlich, quartalsweise, jährlich.
    await waitFor(() => expect(zeilenfolge()).toEqual(["Gamma", "Beta", "Alpha"]));
    // Die Rücklagen-Spalte steht nur in den nicht-monatlichen Gruppen.
    expect(document.body.textContent).toMatch(/18,48/);
    expect(document.body.textContent).toMatch(/10,00/);
  });

  /**
   * Der Kopf einer nicht-monatlichen Turnus-Gruppe nennt ZWEI verschiedene Zahlen: was
   * je Fälligkeit abgeht und was das im Monat ausmacht. Vorher standen dort Monatsanteil
   * und Rücklagenbedarf — bei einer reinen Abflussgruppe derselbe Wert, also zweimal
   * dieselbe Aussage. Geprüft an einem BLATTknoten: nur wenn beide Zahlen in einem
   * Element ohne Kinder stehen, ist es wirklich die Kopfzeile und nicht ihr Container.
   */
  it("nennt im Turnus-Kopf Summe je Fälligkeit und Monatsanteil", async () => {
    await bestand();
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Alpha");
    await nutzer.click(screen.getByRole("button", { name: /turnus/i }));

    // Alpha: 120,00 € im Jahr ⇒ 10,00 € pro Monat. Beides im selben Kopf.
    const kopf = await screen.findAllByText(
      (_, el) =>
        !!el &&
        el.children.length === 0 &&
        /120,00/.test(el.textContent ?? "") &&
        /10,00/.test(el.textContent ?? ""),
    );
    expect(kopf.length).toBeGreaterThan(0);
  });
});

describe("VertraegeScreen — Beginn und Fälligkeit", () => {
  it("gruppiert die Verträge nach Kategorie, teuerste Gruppe zuerst", async () => {
    await konto();
    await sqliteKategorieRepository.speichern({ id: "wohnen", name: "Wohnen", defaultCharakter: "Aufwand" });
    await sqliteKategorieRepository.speichern({ id: "medien", name: "Medien", defaultCharakter: "Aufwand" });
    const vertraege: [string, string, number, string | undefined][] = [
      ["v1", "Vermieter", -90000, "wohnen"],
      ["v2", "Petrossen", -12000, "wohnen"],
      ["v3", "Streamingdienst", -1799, "medien"],
      ["v4", "Ohne Zuordnung", -500, undefined],
    ];
    for (const [id, anbieter, betrag, kategorieId] of vertraege) {
      await sqliteVertragRepository.speichern({
        id, anbieter, beginn: "2025-01-01", verlaengerung: "automatisch",
      });
      await planzahlungSpeichern({
        id: `r-${id}`, bezeichnung: anbieter, betrag, rhythmus: "monatlich",
        startdatum: "2025-01-01", charakter: "Aufwand", kontoId: "k1", vertragId: id, kategorieId,
      });
    }

    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Vermieter");
    await nutzer.click(screen.getByRole("button", { name: "Kategorie" }));

    // Reihenfolge der Gruppen: Monatskosten groß nach klein, „ohne Kategorie" zuletzt.
    // getAllByText liefert in Dokumentreihenfolge — genau das ist hier die Aussage.
    const koepfe = await screen.findAllByText(/^(Wohnen|Medien|Ohne Kategorie)$/);
    expect(koepfe.map((e) => e.textContent)).toEqual(["Wohnen", "Medien", "Ohne Kategorie"]);
    // Die Gruppe trägt ihre Summe: 900 + 120 = 1.020 € pro Monat.
    expect(document.body.textContent).toMatch(/1\.020,00/);
  });

  /**
   * Gebucht wird auf Unterkategorien („Strom", „Gas"), gefragt ist aber die
   * Hauptkategorie: drei Gruppen mit je einem Vertrag beantworten „wofür geht das Geld?"
   * schlechter als eine Gruppe „Wohnen". Geprüft an den Namen, die der Test selbst
   * angelegt hat — die Unterkategorien dürfen NICHT als Gruppenkopf auftauchen.
   */
  it("rollt die Kategorie-Ansicht auf die Hauptkategorie hoch", async () => {
    await konto();
    await sqliteKategorieRepository.speichern({ id: "wohnen", name: "Wohnen", defaultCharakter: "Aufwand" });
    await sqliteKategorieRepository.speichern({ id: "strom", name: "Strom", elternId: "wohnen", defaultCharakter: "Aufwand" });
    await sqliteKategorieRepository.speichern({ id: "gas", name: "Gas", elternId: "wohnen", defaultCharakter: "Aufwand" });
    const vertraege: [string, string, number, string][] = [
      ["v1", "Petrossen Strom", -8000, "strom"],
      ["v2", "Petrossen Gas", -6000, "gas"],
    ];
    for (const [id, anbieter, betrag, kategorieId] of vertraege) {
      await sqliteVertragRepository.speichern({
        id, anbieter, beginn: "2025-01-01", verlaengerung: "automatisch",
      });
      await planzahlungSpeichern({
        id: `r-${id}`, bezeichnung: anbieter, betrag, rhythmus: "monatlich",
        startdatum: "2025-01-01", charakter: "Aufwand", kontoId: "k1", vertragId: id, kategorieId,
      });
    }

    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Petrossen Strom");
    await nutzer.click(screen.getByRole("button", { name: "Kategorie" }));

    // Eine Gruppe „Wohnen" mit beiden Verträgen — 80 + 60 = 140 € pro Monat.
    expect(await screen.findByText("Wohnen")).toBeInTheDocument();
    expect(screen.queryByText("Strom")).toBeNull();
    expect(screen.queryByText("Gas")).toBeNull();
    expect(document.body.textContent).toMatch(/140,00/);
  });

  it("hält die Konditionen zugeklappt und fasst zusammen, was drinsteht", async () => {
    await konto();
    await sqliteVertragRepository.speichern({
      id: "v1", anbieter: "Sportverein", beginn: "2015-03-01", mindestlaufzeitMonate: 24,
      kuendigungsfristMonate: 3, verlaengerung: "automatisch", verlaengerungMonate: 12,
    });
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await nutzer.click(await screen.findByRole("button", { name: /bearbeiten/i }));

    // Zugeklappt: die Felder sind weg, ihr Inhalt steht trotzdem in der Kopfzeile —
    // sonst müsste man aufklappen, nur um zu sehen, ob es etwas zu sehen gibt.
    const kopf = await screen.findByRole("button", { name: /Vertragsdaten/i });
    expect(kopf).toHaveAttribute("aria-expanded", "false");
    expect(kopf.textContent).toMatch(/24/);
    expect(kopf.textContent).toMatch(/3/);
    // Die Mindestlaufzeit liegt eindeutig im zugeklappten Block (der Vertragsbeginn
    // teilt sein Datum mit der ersten Fälligkeit und taugt nicht als Prüfstein).
    expect(screen.queryByDisplayValue("24")).toBeNull();

    await nutzer.click(kopf);
    expect(await screen.findByDisplayValue("24")).toBeInTheDocument();
  });

  it("lässt den Zahlungstakt stehen, wenn der Vertragsbeginn nachgetragen wird", async () => {
    await konto();
    await sqliteVertragRepository.speichern({
      id: "v1", anbieter: "Sportverein", beginn: "2015-03-01",
      verlaengerung: "automatisch", verlaengerungMonate: 12,
    });
    await planzahlungSpeichern({
      id: "r1", bezeichnung: "Sportverein", betrag: -18000, rhythmus: "jaehrlich",
      startdatum: "2026-04-01", charakter: "Aufwand", kontoId: "k1", vertragId: "v1",
    });

    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await nutzer.click(await screen.findByRole("button", { name: /bearbeiten/i }));

    // Die Konditionen liegen zugeklappt — der Vertragsbeginn gehört dazu.
    await nutzer.click(await screen.findByRole("button", { name: /Vertragsdaten/i }));

    // Die erste Fälligkeit kommt aus der Regel, nicht aus dem Vertragsbeginn.
    //
    // Beide Felder sind seit 2026-08-25 ein `Datumsfeld` und keine nativen `input[type=date]`
    // mehr: sie zeigen das Datum in der Sprache des Nutzers und übernehmen es beim
    // VERLASSEN, nicht bei jedem Anschlag. Getippt wird hier trotzdem ISO — das erkennt
    // das Feld immer, unabhängig von der Sprache.
    const faelligkeit = await screen.findByRole("textbox", { name: "Erste Fälligkeit" });
    const vertragsbeginn = screen.getByRole("textbox", { name: "Beginn" });
    expect(faelligkeit).toHaveValue("01.04.2026");
    await nutzer.clear(vertragsbeginn);
    // Verlassen mit Tab, nicht mit Enter: Enter übernimmt auch, speichert in einem Dialog
    // aber gleich mit (`Modal`) — hier soll zwischen Übernehmen und Speichern geprüft werden.
    await nutzer.type(vertragsbeginn, "2014-01-15{Tab}");
    expect(faelligkeit).toHaveValue("01.04.2026");

    const speichern = screen.getAllByRole("button", { name: /speichern/i });
    await nutzer.click(speichern[speichern.length - 1]);

    await waitFor(async () => {
      expect((await sqliteVertragRepository.alle())[0].beginn).toBe("2014-01-15");
    });
    expect((await sqliteZahlungsregelRepository.alle())[0].startdatum).toBe("2026-04-01");
  });
});

describe("VertraegeScreen — Vorschläge", () => {
  it("zeigt ohne Buchungen keine Vorschlagskarte", async () => {
    rendere(<VertraegeScreen />);
    await waitFor(() => expect(document.body.textContent).toMatch(/Verträge/));
    expect(document.body.textContent).not.toMatch(/Aus deinen Buchungen erkannt/);
  });

  it("erkennt eine monatliche Abbuchung und schlägt sie vor", async () => {
    await konto();
    await monatsreihe("a", "Vibora GmbH", 1650);

    rendere(<VertraegeScreen />);
    expect(await screen.findByText("Vibora GmbH")).toBeInTheDocument();
    // 1650 Minor Units → „16,50" in de-DE, dazu die Zahl der Zahlungen.
    await waitFor(() => expect(document.body.textContent).toMatch(/16,50/));
    expect(document.body.textContent).toMatch(/Aus deinen Buchungen erkannt/);
  });

  /** Der teure stille Fehler: Einkäufe beim selben Händler sind kein Vertrag. */
  it("schlägt unregelmäßige Einkäufe nicht vor", async () => {
    await konto();
    const abstaende = [0, 2, 60, 63, 65, 120, 122, 180];
    for (const [i, t] of abstaende.entries()) {
      const datum = tagVor(t);
      await sqliteLedgerRepository.speichern({
        id: `e${i}`, datum, betrag: -(1000 + i * 800), kontoId: "k1",
        charakter: "Aufwand", quelle: "import",
      });
      await sqliteUmsatzRepository.anlegen({
        id: `ue${i}`, laufId: "l1", zahlungskontoId: "k1", buchungstag: datum,
        betrag: -(1000 + i * 800), waehrung: "EUR", gegenpartei: "Nordhoff",
        verwendungszweck: "", rohHash: `he${i}`, status: "verbucht", istbuchungId: `e${i}`,
      });
    }
    rendere(<VertraegeScreen />);
    await waitFor(() => expect(document.body.textContent).toMatch(/Verträge/));
    expect(screen.queryByText("Nordhoff")).not.toBeInTheDocument();
  });

  /**
   * „Woran erkannt?" — die Begründung hinter dem Vorschlag. Geprüft wird, dass die
   * angezeigten Belege aus dem Befund kommen und nicht aus einem festen Text: der Takt
   * und die Zahl der Termine müssen zu den Buchungen passen, die der Test angelegt hat.
   */
  it("legt die Erkennungsregeln zu einem Vorschlag offen", async () => {
    await konto();
    await monatsreihe("a", "Vibora GmbH", 1650);
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Vibora GmbH");

    await nutzer.click(screen.getByRole("button", { name: /woran erkannt/i }));

    // Der Schlüssel: ohne Gläubiger-ID gruppiert der normalisierte Name — die
    // Rechtsform „GmbH" fällt dabei weg.
    await waitFor(() => expect(document.body.textContent).toMatch(/vibora/));
    expect(document.body.textContent).not.toMatch(/vibora gmbh/);
    // Der gemessene Takt und das Fenster, gegen das er geprüft wurde.
    expect(document.body.textContent).toMatch(/30 Tage/);
    expect(document.body.textContent).toMatch(/25 bis 38 Tagen/);
  });

  it("füllt beim Übernehmen die Anlege-Maske vor und legt den Vertrag an", async () => {
    await konto();
    await monatsreihe("a", "Vibora GmbH", 1650);
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Vibora GmbH");

    await nutzer.click(screen.getByRole("button", { name: /übernehmen/i }));
    // Anbieter und Betrag stehen vorbelegt im Formular.
    await waitFor(() => expect(screen.getByDisplayValue("Vibora GmbH")).toBeInTheDocument());
    expect(screen.getByDisplayValue("16.5")).toBeInTheDocument();

    const speichern = screen.getAllByRole("button", { name: /speichern/i });
    await nutzer.click(speichern[speichern.length - 1]);

    await waitFor(async () => {
      const vertraege = await sqliteVertragRepository.alle();
      expect(vertraege).toHaveLength(1);
      expect(vertraege[0].anbieter).toBe("Vibora GmbH");
    });
    // Die abgeleitete Zahlungsregel trägt Betrag und Rhythmus des Vorschlags.
    const regeln = await sqliteZahlungsregelRepository.alle();
    expect(regeln).toHaveLength(1);
    expect(regeln[0].betrag).toBe(-1650);
    expect(regeln[0].rhythmus).toBe("monatlich");
  });

  /**
   * Der Punkt, an dem aus einem Vorschlag eine echte Verknüpfung wird: der neu erfasste
   * Vertrag muss RÜCKWIRKEND greifen. Seine Zahlungen liegen längst im Bestand — würde
   * die Zuordnung erst ab dem Anlegen wirken, stünde der Vertrag in der Liste, ohne je
   * eine Buchung zu kennen. Geprüft an der gespeicherten Zuordnung, nicht an der Anzeige.
   */
  it("ordnet dem übernommenen Vertrag seine bisherigen Zahlungen zu", async () => {
    await konto();
    await monatsreihe("a", "Vibora GmbH", 1650); // 12 Abbuchungen
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Vibora GmbH");

    await nutzer.click(screen.getByRole("button", { name: /übernehmen/i }));
    await waitFor(() => expect(screen.getByDisplayValue("Vibora GmbH")).toBeInTheDocument());
    const speichern = screen.getAllByRole("button", { name: /speichern/i });
    await nutzer.click(speichern[speichern.length - 1]);

    await waitFor(async () => {
      const zuordnungen = await sqliteVertragszuordnungRepository.alle();
      expect(zuordnungen).toHaveLength(12);
    });
    const vertragId = (await sqliteVertragRepository.alle())[0].id;
    const zuordnungen = await sqliteVertragszuordnungRepository.alle();
    expect(zuordnungen.every((z) => z.vertragId === vertragId)).toBe(true);
    expect(zuordnungen.every((z) => z.herkunft === "automatisch")).toBe(true);
  });

  /**
   * Verträge sind älter als die Zuordnung. Ohne das Nachziehen trüge der gesamte Bestand
   * keine Erkennungsregel und damit keine einzige Zuordnung — die Automatik begänne erst
   * beim nächsten neu erfassten Vertrag zu wirken.
   */
  it("zieht die Erkennungsregel für einen Vertrag ohne Regel nach", async () => {
    await konto();
    await monatsreihe("a", "Vibora GmbH", 1650);
    // Direkt ins Repository geschrieben — wie ein Vertrag aus der Zeit vor Migration 19.
    await sqliteVertragRepository.speichern({
      id: "alt", anbieter: "Vibora GmbH", beginn: "2025-01-01",
      verlaengerung: "automatisch",
    });
    await planzahlungSpeichern({
      id: "r-alt", bezeichnung: "Vibora GmbH", betrag: -1650, rhythmus: "monatlich",
      startdatum: "2025-01-01", charakter: "Aufwand", kontoId: "k1", vertragId: "alt",
    });

    // Das Öffnen allein zieht nichts mehr nach (seit 2026-12-07 schreibt kein Lesen):
    // geheilt wird ein solcher Bestand beim Start der App.
    rendere(<VertraegeScreen />);
    await screen.findByText("Vibora GmbH");
    expect(await sqliteVertragserkennungRepository.alle()).toHaveLength(0);

    await appStarten();
    expect(await sqliteVertragserkennungRepository.alle()).toHaveLength(1);
    expect(await sqliteVertragszuordnungRepository.alle()).toHaveLength(12);
  });

  /**
   * Die Gegenprobe: ein UMBUCHUNGSVERTRAG bekommt keine nachgezogene Regel.
   *
   * Er wird am Weg erkannt (Konto → Gegenkonto an seiner Zahlungsregel), nicht am
   * Empfaenger — bei einer Zahlung zwischen zwei eigenen Konten steht dort je nach Bank
   * die eigene IBAN, der eigene Name oder gar nichts. Eine Standardregel aus dem
   * Anbieternamen kann dort per Konstruktion nie treffen. Sie war trotzdem da, und seit
   * die Maske je Merkmal „trifft nie" meldet, warnte sie an einer Einstellung, die
   * voellig richtig ist.
   */
  it("zieht für einen Umbuchungsvertrag KEINE Erkennungsregel nach", async () => {
    await konto();
    await sqliteVertragRepository.speichern({
      id: "um", anbieter: "Sparrate aufs Tagesgeld", beginn: "2025-01-01",
      verlaengerung: "automatisch", art: "umbuchung",
    });
    await planzahlungSpeichern({
      id: "r-um", bezeichnung: "Sparrate aufs Tagesgeld", betrag: -20000, rhythmus: "monatlich",
      startdatum: "2025-01-01", charakter: "Umschichtung", kontoId: "k1", gegenkontoId: "k2",
      vertragId: "um",
    });

    rendere(<VertraegeScreen />);
    await screen.findByText("Sparrate aufs Tagesgeld");

    // Kein „irgendwann kommt sie doch": nach dem Laden ist der Nachzug gelaufen.
    await waitFor(async () => {
      expect(await sqliteVertragserkennungRepository.alle()).toHaveLength(0);
    });
  });

  /**
   * Der Fall, für den die Regel überhaupt bearbeitbar ist: der Preis ist gestiegen, die
   * neuen Zahlungen fallen aus der Betragsspanne und werden nicht mehr zugeordnet. Der
   * Weg zurück führt über das Nachsteuern der Obergrenze — geprüft am Bestand vorher und
   * nachher, nicht an der Anzeige.
   */
  /**
   * Den Bearbeiten-Dialog oeffnen und den Erkennungs-Abschnitt aufklappen.
   *
   * Die Erkennung stand bis 2026-09-04 hinter einem eigenen Icon in der Vertragszeile
   * und hatte ihren eigenen Speichern-Knopf. Sie ist jetzt ein Abschnitt IM
   * Bearbeiten-Dialog — eingeklappt, weil beim Bearbeiten meist Betrag oder Kategorie
   * gemeint sind und die Erkennung gezielt gesucht wird.
   */
  async function erkennungOeffnen(nutzer: ReturnType<typeof userEvent.setup>) {
    await nutzer.click(await screen.findByRole("button", { name: /bearbeiten/i }));
    await nutzer.click(await screen.findByRole("button", { name: /^erkennung/i }));
  }

  /** Die Musterfelder der Merkmalsliste, in der Reihenfolge der Zeilen. */
  function musterFelder() {
    return screen.getAllByRole("textbox", { name: /^muster$/i });
  }

  it("nimmt nach dem Weiten der Betragsspanne die teureren Zahlungen mit auf", async () => {
    await konto();
    await monatsreihe("a", "Vibora GmbH", 1650, 12);
    // Drei spätere Zahlungen zum erhöhten Preis — außerhalb der Standardspanne
    // (60…180 % von 16,50 € = 9,90…29,70 €).
    for (let i = 0; i < 3; i++) {
      const id = `teuer-${i}`;
      const datum = tagVor(400 + i * 30);
      await sqliteLedgerRepository.speichern({
        id, datum, betrag: -4000, kontoId: "k1", charakter: "Aufwand", quelle: "import",
      });
      await sqliteUmsatzRepository.anlegen({
        id: `u-${id}`, laufId: "l1", zahlungskontoId: "k1", buchungstag: datum,
        betrag: -4000, waehrung: "EUR", gegenpartei: "Vibora GmbH", verwendungszweck: "",
        rohHash: `h-${id}`, status: "verbucht", istbuchungId: id,
      });
    }
    await sqliteVertragRepository.speichern({
      id: "v1", anbieter: "Vibora GmbH", beginn: "2024-01-01",
      verlaengerung: "automatisch",
    });
    // Der Vertrag braucht seine Zahlungsregel, seit die Erkennung IM Bearbeiten-Dialog
    // steht: gespeichert wird beides zusammen, und `vertragAktualisieren` verlangt einen
    // Betrag ueber null. Ein Vertrag ohne Regel entsteht nur hier im Test — beide
    // Use-Cases legen immer eine an.
    await planzahlungSpeichern({
      id: "r-v1", bezeichnung: "Vibora GmbH", betrag: -1650, rhythmus: "monatlich",
      startdatum: "2025-01-01", charakter: "Aufwand", kontoId: "k1", vertragId: "v1",
    });
    await sqliteVertragserkennungRepository.speichern(standardErkennung("v1", "Vibora GmbH", 1650));
    await zuordnungenAbgleichen(vertragspflegeDeps);
    expect(await sqliteVertragszuordnungRepository.alle()).toHaveLength(12);

    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Vibora GmbH");
    await erkennungOeffnen(nutzer);

    const obergrenze = await screen.findByRole("textbox", { name: /betrag bis/i });
    await nutzer.clear(obergrenze);
    await nutzer.type(obergrenze, "50");

    const speichern = screen.getAllByRole("button", { name: /speichern/i });
    await nutzer.click(speichern[speichern.length - 1]);

    await waitFor(async () => {
      expect(await sqliteVertragszuordnungRepository.alle()).toHaveLength(15);
    });
  });

  /**
   * Der Dialog darf nicht anbieten, was schon dasteht.
   *
   * Die Vorbelegung legt den Anbieternamen seit 2026-08-27 MIT Stern an (`ohlert*`). Der
   * Hinweis „Namen ergänzen" verglich aber auf Gleichheit gegen die sternlose Form, fand
   * ihn nie mehr und stand damit bei JEDEM Vertrag da — ein Klick hätte ein zweites,
   * engeres Muster danebengesetzt. Geprüft wird jetzt, ob ein vorhandenes Muster den
   * Namen ABDECKT.
   */
  it("bietet den Anbieternamen nicht an, wenn ein Muster ihn schon abdeckt", async () => {
    await konto();
    await monatsreihe("a", "Ohlert", 5000, 3);
    await sqliteVertragRepository.speichern({
      id: "v1", anbieter: "Ohlert", beginn: "2024-01-01",
      verlaengerung: "automatisch",
    });
    await sqliteVertragserkennungRepository.speichern(standardErkennung("v1", "Ohlert", 5000));

    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Ohlert");
    await erkennungOeffnen(nutzer);

    // Die eine Zeile trägt die Vorbelegung mit Stern …
    await waitFor(() => expect(musterFelder()).toHaveLength(1));
    expect(musterFelder()[0]).toHaveValue("ohlert*");
    // … und deshalb gibt es nichts zu ergänzen.
    expect(screen.queryByRole("button", { name: /als Empfänger aufnehmen/i })).toBeNull();
  });

  /** Die Gegenprobe: fehlt der Name wirklich, wird er weiterhin angeboten — mit Stern. */
  it("bietet den Anbieternamen mit Stern an, wenn gar kein Muster ihn abdeckt", async () => {
    await konto();
    await monatsreihe("a", "Ohlert", 5000, 3);
    await sqliteVertragRepository.speichern({
      id: "v1", anbieter: "Ohlert", beginn: "2024-01-01",
      verlaengerung: "automatisch",
    });
    await sqliteVertragserkennungRepository.speichern({
      vertragId: "v1",
      merkmale: [{ art: "empfaenger", muster: "vibora" }],
    });

    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Ohlert");
    await erkennungOeffnen(nutzer);

    const angebot = await screen.findByRole("button", { name: /als Empfänger aufnehmen/i });
    await nutzer.click(angebot);
    // Eine ZWEITE Zeile, nicht eine zweite Zeile im selben Feld: die Merkmale sind eine
    // Liste, und jedes trägt seine eigene Art und seine eigene Trefferzahl.
    await waitFor(() => expect(musterFelder()).toHaveLength(2));
    expect(musterFelder()[1]).toHaveValue("ohlert*");
  });

  /**
   * Wildcards durch die Maske. Der Fall: derselbe Anbieter taucht im Auszug mit
   * angehängter Rechnungs- oder Vertragsangabe auf — ohne Platzhalter bräuchte jede
   * Schreibweise eine eigene Zeile. Zugleich der Beweis, dass das Empfänger-Feld auch
   * wirklich als Empfänger-Merkmal ankommt und nicht als Gläubiger-ID.
   */
  it("nimmt über ein Muster mit * auch abweichende Schreibweisen auf", async () => {
    await konto();
    await monatsreihe("a", "Petrossen Bonn", 5000, 4);
    await monatsreihe("b", "Petrossen Bonn Rg 4711", 5000, 3);
    await sqliteVertragRepository.speichern({
      id: "v1", anbieter: "Petrossen Bonn", beginn: "2024-01-01",
      verlaengerung: "automatisch",
    });
    // Bewusst OHNE Stern angelegt — nicht über `standardErkennung`, die seit 2026-08-27
    // von sich aus einen anhängt. Gebraucht wird hier die enge Ausgangslage, damit die
    // Änderung durch die Maske überhaupt etwas bewegt; wäre sie aus der Vorbelegung
    // geborgt, prüfte der Test ab dem nächsten Wechsel der Vorbelegung nichts mehr.
    // Der Vertrag braucht seine Zahlungsregel, seit die Erkennung IM Bearbeiten-Dialog
    // steht: gespeichert wird beides zusammen, und `vertragAktualisieren` verlangt einen
    // Betrag ueber null. Ein Vertrag ohne Regel entsteht nur hier im Test — beide
    // Use-Cases legen immer eine an.
    await planzahlungSpeichern({
      id: "r-v1", bezeichnung: "Petrossen Bonn", betrag: -5000, rhythmus: "monatlich",
      startdatum: "2025-01-01", charakter: "Aufwand", kontoId: "k1", vertragId: "v1",
    });
    await sqliteVertragserkennungRepository.speichern({
      ...standardErkennung("v1", "Petrossen Bonn", 5000),
      merkmale: [{ art: "empfaenger", muster: "petrossen bonn" }],
    });
    await zuordnungenAbgleichen(vertragspflegeDeps);
    // Nur die exakt geschriebenen vier — die drei mit Zusatz fallen durch.
    expect(await sqliteVertragszuordnungRepository.alle()).toHaveLength(4);

    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Petrossen Bonn");
    await erkennungOeffnen(nutzer);

    const [muster] = musterFelder();
    await nutzer.clear(muster);
    await nutzer.type(muster, "petrossen bonn*");

    const speichern = screen.getAllByRole("button", { name: /speichern/i });
    await nutzer.click(speichern[speichern.length - 1]);

    await waitFor(async () => {
      expect(await sqliteVertragszuordnungRepository.alle()).toHaveLength(7);
    });
    // Und das Merkmal steht als Empfänger in der Regel, nicht als Gläubiger-ID.
    const [regel] = await sqliteVertragserkennungRepository.alle();
    expect(regel.merkmale).toEqual([{ art: "empfaenger", muster: "petrossen bonn*" }]);
  });

  /**
   * Ein Vertrag, dessen Regel ZWEI Merkmale traegt, von denen nur eines je gearbeitet
   * hat: der Empfaenger im Auszug heisst anders als der Vertrag, die Zuordnung haengt
   * allein an der Glaeubiger-ID. Genau dieser Zustand hat einen echten Vertrag ohne
   * Meldung ausfallen lassen, als ein Abruf das Format wechselte und die ID nicht mehr
   * mitkam — und an der alten Maske war er nicht zu sehen: zwei Muster untereinander,
   * beide sahen gleich gueltig aus.
   */
  async function vertragMitTotemMerkmal() {
    await konto();
    for (let i = 0; i < 3; i++) {
      const id = `o2-${i}`;
      const datum = tagVor(i * 30);
      await sqliteLedgerRepository.speichern({
        id, datum, betrag: -4678, kontoId: "k1", charakter: "Aufwand", quelle: "import",
      });
      await sqliteUmsatzRepository.anlegen({
        id: `u-${id}`, laufId: "l1", zahlungskontoId: "k1", buchungstag: datum,
        betrag: -4678, waehrung: "EUR", gegenpartei: "MOBILFUNK GMBH",
        glaeubigerId: "DE99ZZZ00000000001", verwendungszweck: "",
        rohHash: `h-${id}`, status: "verbucht", istbuchungId: id,
      });
    }
    await sqliteVertragRepository.speichern({
      id: "v1", anbieter: "Zweitfunk", beginn: "2024-01-01",
      verlaengerung: "automatisch",
    });
    await planzahlungSpeichern({
      id: "r-v1", bezeichnung: "Zweitfunk", betrag: -4678, rhythmus: "monatlich",
      startdatum: "2025-01-01", charakter: "Aufwand", kontoId: "k1", vertragId: "v1",
    });
    await sqliteVertragserkennungRepository.speichern({
      vertragId: "v1",
      merkmale: [
        { art: "empfaenger", muster: "zweitfunk*" },
        { art: "glaeubigerId", muster: "DE99ZZZ00000000001" },
      ],
    });
  }

  it("sagt an jeder Zeile, welches Merkmal noch nie getroffen hat", async () => {
    await vertragMitTotemMerkmal();
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Zweitfunk");
    await erkennungOeffnen(nutzer);

    await waitFor(() => expect(musterFelder()).toHaveLength(2));
    // Der Empfaengername findet nichts — die Regel haengt allein an der ID.
    expect(await screen.findByText(/trifft nie/i)).toBeInTheDocument();
    expect(screen.getByText("3×")).toBeInTheDocument();
  });

  it("entfernt ein Merkmal und speichert die Regel ohne es", async () => {
    await vertragMitTotemMerkmal();
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Zweitfunk");
    await erkennungOeffnen(nutzer);

    await waitFor(() => expect(musterFelder()).toHaveLength(2));
    const [entfernen] = screen.getAllByRole("button", { name: /merkmal entfernen/i });
    await nutzer.click(entfernen);
    await waitFor(() => expect(musterFelder()).toHaveLength(1));

    const speichern = screen.getAllByRole("button", { name: /speichern/i });
    await nutzer.click(speichern[speichern.length - 1]);

    await waitFor(async () => {
      const [regel] = await sqliteVertragserkennungRepository.alle();
      expect(regel.merkmale).toEqual([{ art: "glaeubigerId", muster: "DE99ZZZ00000000001" }]);
    });
  });

  /**
   * Zwei Policen bei DERSELBEN Versicherung: gleiche Glaeubiger-ID, gleicher Empfaenger.
   * Unterschieden sind sie nur an der Versicherungsnummer im Verwendungszweck.
   *
   * Das ist der Fall, an dem die rein ODER-verknuepfte Merkmalsliste scheiterte: ein
   * Zweckmuster daneben verengte die Regel nicht, es erweiterte sie — beide Vertraege
   * trafen beide Zahlungen, und entschieden wurde alphabetisch nach Vertrags-Id.
   */
  async function zweiPolicenBeimSelbenEinzieher() {
    await konto();
    const gid = "DE99ZZZ00000000007";
    for (const [nr, praefix] of [["KV-8842", "a"], ["KV-9107", "b"]] as const) {
      for (let i = 0; i < 3; i++) {
        const id = `${praefix}-${i}`;
        const datum = tagVor(i * 30);
        await sqliteLedgerRepository.speichern({
          id, datum, betrag: -5500, kontoId: "k1", charakter: "Aufwand", quelle: "import",
        });
        await sqliteUmsatzRepository.anlegen({
          id: `u-${id}`, laufId: "l1", zahlungskontoId: "k1", buchungstag: datum,
          betrag: -5500, waehrung: "EUR", gegenpartei: "Ohlert Assekuranz",
          glaeubigerId: gid, verwendungszweck: `Beitrag ${nr} Jahrespraemie`,
          rohHash: `h-${id}`, status: "verbucht", istbuchungId: id,
        });
      }
    }
    await sqliteVertragRepository.speichern({
      id: "v1", anbieter: "Ohlert Assekuranz", beginn: "2024-01-01",
      verlaengerung: "automatisch",
    });
    await planzahlungSpeichern({
      id: "r-v1", bezeichnung: "Ohlert Assekuranz", betrag: -5500, rhythmus: "monatlich",
      startdatum: "2025-01-01", charakter: "Aufwand", kontoId: "k1", vertragId: "v1",
    });
    // Die Standardregel, wie sie beim Anlegen entsteht: Empfaenger und ID, beide offen.
    await sqliteVertragserkennungRepository.speichern({
      vertragId: "v1",
      merkmale: [
        { art: "empfaenger", muster: "ohlert*" },
        { art: "glaeubigerId", muster: gid },
      ],
    });
  }

  it("zeigt den Verwendungszweck in der Vorschau", async () => {
    // Ohne ihn baut man eine Regel auf ein Feld, das die Maske nirgends anzeigt — und
    // die Versicherungsnummer, die die beiden Policen trennt, steht nur dort.
    await zweiPolicenBeimSelbenEinzieher();
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Ohlert Assekuranz");
    await erkennungOeffnen(nutzer);

    // Je drei Zahlungen pro Police — gesucht wird deshalb die Menge, nicht das Element.
    expect(await screen.findAllByText(/Beitrag KV-8842 Jahrespraemie/)).toHaveLength(3);
    expect(screen.getAllByText(/Beitrag KV-9107 Jahrespraemie/)).toHaveLength(3);
  });

  it("trennt zwei Policen beim selben Einzieher ueber ein Pflichtmerkmal", async () => {
    await zweiPolicenBeimSelbenEinzieher();
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Ohlert Assekuranz");
    await erkennungOeffnen(nutzer);

    // Ohne Zutun trifft die Standardregel BEIDE Policen — sechs Zahlungen.
    await waitFor(() => expect(musterFelder()).toHaveLength(2));
    expect(await screen.findByText("6 Zahlungen")).toBeInTheDocument();

    // Eine Zeile fuer den Verwendungszweck anlegen und als Pflicht markieren.
    await nutzer.click(screen.getByRole("button", { name: /merkmal hinzufügen/i }));
    await waitFor(() => expect(musterFelder()).toHaveLength(3));
    // `Auswahl` ist kein natives <select> (Base UI) — bedient wird sie mit zwei Klicks.
    const arten = screen.getAllByRole("combobox", { name: /art des merkmals/i });
    await nutzer.click(arten[arten.length - 1]);
    await nutzer.click(await screen.findByRole("option", { name: /verwendungszweck/i }));
    await nutzer.type(musterFelder()[2], "*KV-8842*");
    const haken = screen.getAllByRole("checkbox", { name: /muss/i });
    await nutzer.click(haken[haken.length - 1]);

    // Jetzt muss der Zweck treffen UND einer der beiden offenen (Empfaenger/ID).
    expect(await screen.findByText("3 Zahlungen")).toBeInTheDocument();

    const speichern = screen.getAllByRole("button", { name: /speichern/i });
    await nutzer.click(speichern[speichern.length - 1]);

    await waitFor(async () => {
      const [regel] = await sqliteVertragserkennungRepository.alle();
      expect(regel.merkmale).toContainEqual({
        art: "verwendungszweck", muster: "*KV-8842*", pflicht: true,
      });
      // Die beiden offenen bleiben ohne Flag — sie fangen weiter die Schreibweisen ein.
      expect(regel.merkmale.filter((m) => m.pflicht)).toHaveLength(1);
    });
  });

  it("nimmt das Faelligkeitsfenster in die Regel auf", async () => {
    await zweiPolicenBeimSelbenEinzieher();
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Ohlert Assekuranz");
    await erkennungOeffnen(nutzer);
    await waitFor(() => expect(musterFelder()).toHaveLength(2));

    await nutzer.type(screen.getByRole("textbox", { name: /^monat von$/i }), "11");
    await nutzer.type(screen.getByRole("textbox", { name: /^monat bis$/i }), "2");

    const speichern = screen.getAllByRole("button", { name: /speichern/i });
    await nutzer.click(speichern[speichern.length - 1]);

    await waitFor(async () => {
      const [regel] = await sqliteVertragserkennungRepository.alle();
      // Ueber den Jahreswechsel: von groesser als bis ist gewollt und kein Vertipper.
      expect(regel.monatVon).toBe(11);
      expect(regel.monatBis).toBe(2);
    });
  });

  /**
   * Einnahmen laufen durch dieselbe Naht wie Ausgaben, nur mit umgekehrtem Vorzeichen.
   * Der Test geht bis in die Regel, weil erst dort sichtbar wird, ob der Charakter das
   * Vorzeichen richtig dreht: ein Gehalt mit negativem Betrag verschöbe die gesamte
   * Liquiditätsplanung.
   */
  it("erkennt ein Gehalt und legt es als Ertrag mit erkanntem Konto an", async () => {
    await konto();
    await einnahmereihe("g", "Musterfirma AG", 250000);
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Musterfirma AG");

    await nutzer.click(screen.getByRole("button", { name: /übernehmen/i }));
    await waitFor(() => expect(screen.getByDisplayValue("Musterfirma AG")).toBeInTheDocument());
    // Konto und Charakter stehen vorbelegt; geprüft wird das unten an der gespeicherten
    // Regel — die Maske könnte sie sonst anzeigen, ohne sie zu übernehmen.
    const speichern = screen.getAllByRole("button", { name: /speichern/i });
    await nutzer.click(speichern[speichern.length - 1]);

    await waitFor(async () => {
      expect(await sqliteVertragRepository.alle()).toHaveLength(1);
    });
    const regeln = await sqliteZahlungsregelRepository.alle();
    expect(regeln[0].betrag).toBe(250000);
    expect(regeln[0].charakter).toBe("Ertrag");
    expect(regeln[0].kontoId).toBe("k1");
  });

  /** Ein erfasster Vertrag darf nicht weiter als Vorschlag erscheinen. */
  it("blendet den Vorschlag aus, sobald der Vertrag existiert", async () => {
    await konto();
    await monatsreihe("a", "Vibora GmbH", 1650);
    await sqliteVertragRepository.speichern({
      id: "v1", anbieter: "vibora", beginn: "2025-01-01",
      verlaengerung: "automatisch",
    });

    rendere(<VertraegeScreen />);
    // Der Vertrag selbst steht in der Tabelle, der Vorschlag nicht mehr.
    expect(await screen.findByText("vibora")).toBeInTheDocument();
    await waitFor(() => expect(document.body.textContent).not.toMatch(/Aus deinen Buchungen erkannt/));
  });

  it("merkt sich ein weggeklicktes Verwerfen über einen Neustart", async () => {
    await konto();
    await monatsreihe("a", "Vibora GmbH", 1650);
    // Zweiter Kandidat als Anker: nur wenn DER nach dem Neustart wieder dasteht, sind
    // die Vorschläge geladen. Ohne ihn prüfte der Test gegen einen noch leeren Bildschirm
    // und wäre auch dann grün, wenn nichts gespeichert würde.
    await monatsreihe("b", "Octopus Energy", 5135);

    const nutzer = userEvent.setup();
    const ersteAnsicht = rendere(<VertraegeScreen />);
    await screen.findByText("Vibora GmbH");

    const verwerfen = screen.getAllByRole("button", { name: /kein vertrag/i });
    // Vibora steht wegen der Sortierung nach Jahreskosten hinter Octopus.
    await nutzer.click(verwerfen[verwerfen.length - 1]);
    await waitFor(() => expect(screen.queryByText("Vibora GmbH")).not.toBeInTheDocument());

    // Neu gerendert (wie nach einem App-Start) darf er nicht zurückkommen.
    ersteAnsicht.unmount();
    rendere(<VertraegeScreen />);
    expect(await screen.findByText("Octopus Energy")).toBeInTheDocument();
    expect(screen.queryByText("Vibora GmbH")).not.toBeInTheDocument();
  });
});

describe("VertraegeScreen — die Zahlungen hinter einem Vertrag", () => {
  /**
   * Die Spalte nennt die ANZAHL zugeordneter Zahlungen. Die sagt „die Regel greift" —
   * aber nicht, WAS sie greift. Und genau daran erkennt man den Fehlgriff: eine fremde
   * Zahlung an denselben Empfaenger zaehlt genauso mit und macht aus einer falschen
   * Zuordnung eine gute Kennzahl.
   */
  async function vertragMitZahlung() {
    await sqliteZahlungskontoRepository.speichern({
      id: "k1", bezeichnung: "Girokonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0,
    });
    await sqliteVertragRepository.speichern({
      id: "v1", anbieter: "Talmberg Energie", beginn: "2026-01-01",
      verlaengerung: "keine",
    });
    await sqliteLedgerRepository.speichern({
      id: "b1", datum: "2026-08-11", betrag: -4720, kontoId: "k1",
      charakter: "Aufwand", quelle: "import",
    });
    // VON HAND zugeordnet: die naechste Pflege (nach jedem Schreiben) raeumt eine
    // automatische ohne passende Erkennungsregel weg. Handarbeit bleibt — genau dafuer gibt
    // es die Herkunft.
    await sqliteVertragszuordnungRepository.speichern({
      istbuchungId: "b1", vertragId: "v1", herkunft: "manuell",
    });
  }

  it("klappt die zugeordneten Zahlungen unter der Tabelle auf", async () => {
    await vertragMitZahlung();
    rendere(<VertraegeScreen />);

    const link = await klickbareZeile("Talmberg Energie");
    // Vorher steht der Betrag der Zahlung nirgends.
    expect(document.body.textContent ?? "").not.toMatch(/47,20/);

    await userEvent.click(link);

    await waitFor(() => expect(document.body.textContent ?? "").toMatch(/47,20/));
  });

  it("klappt beim zweiten Klick wieder zu", async () => {
    await vertragMitZahlung();
    rendere(<VertraegeScreen />);

    const link = await klickbareZeile("Talmberg Energie");
    await userEvent.click(link);
    await waitFor(() => expect(document.body.textContent ?? "").toMatch(/47,20/));

    await userEvent.click(link);
    await waitFor(() => expect(document.body.textContent ?? "").not.toMatch(/47,20/));
  });

  /**
   * Die Zahlungen kommen seitenweise (seit 2026-12-07): die Sicht trägt sie nur als Zahl,
   * die Liste fragt der Bildschirm beim Aufklappen nach, und „Weitere laden" hängt an.
   */
  it("holt weitere Zahlungen nach, wenn es mehr als eine Seite sind", async () => {
    await vertragMitZahlung();
    for (let i = 2; i <= 30; i++) {
      const id = `b${i}`;
      await sqliteLedgerRepository.speichern({
        id, datum: `2024-${String(((i - 1) % 12) + 1).padStart(2, "0")}-11`, betrag: -4720, kontoId: "k1",
        charakter: "Aufwand", quelle: "import",
      });
      await sqliteVertragszuordnungRepository.speichern({ istbuchungId: id, vertragId: "v1", herkunft: "manuell" });
    }
    rendere(<VertraegeScreen />);

    await userEvent.click(await klickbareZeile("Talmberg Energie"));
    const stand = await screen.findByText(i18n.t("weitereLaden.stand", { geladen: 25, gesamt: 30 }));
    await userEvent.click(within(stand.parentElement as HTMLElement).getByRole("button", { name: i18n.t("weitereLaden.knopf") }));

    await waitFor(() => expect(screen.queryByText(i18n.t("weitereLaden.stand", { geladen: 25, gesamt: 30 }))).toBeNull());
    // Der Betrag steht sonst nirgends (der Vertrag hat keine Zahlung als Regel): jede
    // Fundstelle ist eine Zeile der Liste.
    expect(screen.getAllByText(/47,20/)).toHaveLength(30);
  });

  /**
   * Eine Null in der Spalte heisst „die Regel findet nichts". Seit 2026-11-11 sagt das die
   * Pille in der Zeile, und es gibt nichts aufzuklappen — eine Zeile, die nichts zeigen
   * kann, bietet auch keinen Klick an.
   */
  it("sagt es, wenn die Regel auf nichts greift", async () => {
    await sqliteZahlungskontoRepository.speichern({
      id: "k1", bezeichnung: "Girokonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0,
    });
    await sqliteVertragRepository.speichern({
      id: "v1", anbieter: "Ohlert Seewinkel", beginn: "2026-01-01",
      verlaengerung: "keine",
    });
    rendere(<VertraegeScreen />);

    // Bei null gibt es nichts aufzuklappen: die Pille sagt es, ein Knopf fehlt.
    const zeile = (await screen.findByText("Ohlert Seewinkel")).closest("tr") as HTMLElement;
    expect(zeile.textContent).toMatch(new RegExp(i18n.t("vertraege.keineZuordnung")));
    expect(within(zeile).queryByRole("button", { name: /Ohlert Seewinkel/ })).toBeNull();
  });
});

/**
 * Die App FRAGT, statt anzunehmen: eine Zahlung, die die Erkennungsregel nicht greift,
 * aber nach Kategorie, Betrag und Termin passt, steht als Vorschlag am Vertrag. Ohne
 * Zuordnung stünde sie in der Übersicht unter „Ungeplant" und der Vertrag als „offen" —
 * die Ergebnisrechnung findet Fixkosten über die Zuordnung, nicht über Betragsnähe.
 */
describe("VertraegeScreen — Könnte dazugehören", () => {
  /**
   * Ein Vertrag, dessen Regel am Namen scheitert: der Beleg trägt einen anderen
   * Empfänger als der Vertrag. Daneben eine Zahlung, die nur in der Kategorie passt.
   */
  async function vertragMitUnerkannterZahlung() {
    await konto();
    await sqliteKategorieRepository.speichern({ id: "kat-x", name: "Kategorie X", defaultCharakter: "Aufwand" });
    await sqliteVertragRepository.speichern({
      id: "v1", anbieter: "Brakelmann", beginn: "2026-01-01", verlaengerung: "keine", kategorieId: "kat-x",
    });
    await planzahlungSpeichern({
      id: "r-v1", bezeichnung: "Brakelmann", betrag: -61300, rhythmus: "monatlich",
      startdatum: "2026-01-03", charakter: "Aufwand", kontoId: "k1", kategorieId: "kat-x", vertragId: "v1",
    });
    const zahlung = async (id: string, datum: string, betrag: number, gegenpartei: string) => {
      await sqliteLedgerRepository.speichern({
        id, datum, betrag, kontoId: "k1", charakter: "Aufwand", quelle: "import", kategorieId: "kat-x",
      });
      await sqliteUmsatzRepository.anlegen({
        id: `u-${id}`, laufId: "l1", zahlungskontoId: "k1", buchungstag: datum,
        betrag, waehrung: "EUR", gegenpartei, verwendungszweck: "", rohHash: `h-${id}`,
        status: "verbucht", istbuchungId: id,
      });
    };
    // Passt in allem ausser dem Namen — der Kandidat.
    await zahlung("passt", "2026-08-04", -61300, "Tjarksen KD");
    // Dieselbe Kategorie, aber ein ganz anderer Betrag — kein Kandidat.
    await zahlung("fremd", "2026-08-05", -1990, "Tjarksen KD");
  }

  const kandidaten = () => screen.queryByTestId("zuordnungskandidaten");

  it("zeigt die passende Zahlung als Vorschlag und ordnet sie nicht selbst zu", async () => {
    await vertragMitUnerkannterZahlung();
    rendere(<VertraegeScreen />);

    const zeile = await klickbareZeile("Brakelmann");
    // In der Zeile steht, dass etwas wartet — und dass nichts zugeordnet ist.
    await waitFor(() => expect(zeile.textContent).toMatch(i18n.t("vertraege.kandidaten.pille", { count: 1 })));
    expect(zeile.textContent).toMatch(i18n.t("vertraege.keineZuordnung"));

    await userEvent.click(zeile);
    const liste = await screen.findByTestId("zuordnungskandidaten");
    expect(liste.textContent).toMatch(/613,00/);
    expect(liste.textContent).toMatch(/Tjarksen KD/);
    expect(liste.textContent).not.toMatch(/19,90/);
    // Geschrieben ist nichts: der Vorschlag allein ist keine Zuordnung.
    expect(await sqliteVertragszuordnungRepository.alle()).toEqual([]);
  });

  it("ordnet auf einen Klick von Hand zu und nimmt die Zeile aus den Vorschlägen", async () => {
    await vertragMitUnerkannterZahlung();
    rendere(<VertraegeScreen />);
    await userEvent.click(await klickbareZeile("Brakelmann"));
    const liste = await screen.findByTestId("zuordnungskandidaten");

    await userEvent.click(within(liste).getByRole("button", { name: i18n.t("vertraege.kandidaten.zuordnen") }));

    await waitFor(async () =>
      expect(await sqliteVertragszuordnungRepository.alle()).toEqual([
        { istbuchungId: "passt", vertragId: "v1", herkunft: "manuell" },
      ]),
    );
    // Nach dem Neuladen: kein Vorschlag mehr, dafür eine zugeordnete Zahlung.
    await waitFor(() => expect(kandidaten()).toBeNull());
    const zeile = await klickbareZeile("Brakelmann");
    expect(zeile.textContent).not.toMatch(i18n.t("vertraege.keineZuordnung"));
  });

  it("merkt sich ein Nein als Handentscheidung und fragt nicht wieder", async () => {
    await vertragMitUnerkannterZahlung();
    rendere(<VertraegeScreen />);
    await userEvent.click(await klickbareZeile("Brakelmann"));
    const liste = await screen.findByTestId("zuordnungskandidaten");

    await userEvent.click(within(liste).getByRole("button", { name: i18n.t("vertraege.kandidaten.keinVertrag") }));

    // `vertragId` leer bei gesetzter Herkunft: „gehört ausdrücklich zu keinem Vertrag".
    await waitFor(async () =>
      expect(await sqliteVertragszuordnungRepository.alle()).toEqual([
        { istbuchungId: "passt", vertragId: null, herkunft: "manuell" },
      ]),
    );
    await waitFor(() => expect(kandidaten()).toBeNull());
  });
});

/**
 * Löschen — der Weg vom Knopf bis in die Tabelle.
 *
 * Er stand einmal still: die Spalte griff auf `v.vertrag.anbieter` zu, obwohl die
 * Tabelle mit `Vertrag` gefüttert wird und nicht mit `Vertragszeile`. Der Zugriff warf
 * beim KLICK — der Bestätigungsdialog ging nie auf, und der Knopf sah aus wie einer ohne
 * Wirkung. Kein Typecheck konnte das sehen (`render: (row: any)` in `DataTable.d.ts`),
 * und kein Test lief bis zum Klick. Deshalb dieser hier.
 */
describe("VertraegeScreen — Löschen", () => {
  it("löscht einen Vertrag über den Knopf in der Zeile", async () => {
    await sqliteZahlungskontoRepository.speichern({
      id: "k1", bezeichnung: "Girokonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0,
    });
    await sqliteVertragRepository.speichern({
      id: "v1", anbieter: "Ohlert Seewinkel", beginn: "2026-01-01",
      verlaengerung: "keine",
    });

    rendere(<VertraegeScreen />);
    await screen.findByText("Ohlert Seewinkel");

    await userEvent.click(screen.getAllByRole("button", { name: /^löschen$/i })[0]);

    // Die Rückfrage muss überhaupt aufgehen — genau das tat sie nicht — und sie trägt
    // den Anbieternamen: er kommt aus dem Feld, das den Fehler trug.
    const bestaetigen = await screen.findByRole("button", { name: /endgültig löschen/i });
    expect(document.body.textContent ?? "").toMatch(/Ohlert Seewinkel“ wird gelöscht/);

    await userEvent.click(bestaetigen);

    await waitFor(async () => expect(await sqliteVertragRepository.alle()).toHaveLength(0));
  });
});

/**
 * Der Umbuchungsvertrag — der Weg von der Maske bis in die Zuordnung.
 *
 * Er ist der einzige Vertrag, der an keinem Empfänger hängt: bei einer Zahlung zwischen
 * zwei eigenen Konten steht dort je nach Bank die eigene IBAN, der eigene Name oder
 * nichts. Erkannt wird er am WEG, und dieser Test läuft genau die Kette ab, die daran
 * hängt — Maske, Zahlungsregel, Abgleich.
 */
describe("VertraegeScreen — Umbuchungsvertrag", () => {
  async function konten() {
    await sqliteZahlungskontoRepository.speichern({
      id: "giro", bezeichnung: "Girokonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0,
    });
    await sqliteZahlungskontoRepository.speichern({
      id: "tagesgeld", bezeichnung: "Tagesgeldkonto", typ: "Tagesgeld", klasse: "ruecklage", inhaberIds: [], saldo: 0,
    });
  }

  it("zeigt das Zielkonto erst bei einer Umschichtung", async () => {
    await konten();
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await nutzer.click(await screen.findByRole("button", { name: /vertrag/i }));

    // Bei Aufwand gibt es kein Zielkonto — dort verlässt das Geld den erfassten Bereich.
    expect(screen.queryByRole("combobox", { name: /Zielkonto/i })).toBeNull();

    await auswahlWaehlen(nutzer, /^Charakter/i, /Sparen & Vorsorge/i);
    expect(await screen.findByRole("combobox", { name: /Zielkonto/i })).toBeTruthy();
  });

  it("speichert den Weg an der Zahlungsregel und ordnet die Umschichtung zu", async () => {
    await konten();
    // Die gebuchte Umbuchung liegt schon im Bestand — der Vertrag muss RÜCKWIRKEND greifen.
    // Drei Monate vor heute: das Formular belegt die erste Zahlung mit heute vor, und
    // der Vertrag greift nur, wo Weg, Betrag UND Termin passen.
    const imTakt = toIso(addMonate(parseIso(new Date().toISOString().slice(0, 10)), -3));
    await sqliteLedgerRepository.speichern({
      id: "ab", datum: imTakt, betrag: -30000, kontoId: "giro", gegenkontoId: "tagesgeld",
      transferId: "t1", charakter: "Umschichtung", quelle: "import",
    });
    await sqliteLedgerRepository.speichern({
      id: "zu", datum: imTakt, betrag: 30000, kontoId: "tagesgeld", gegenkontoId: "giro",
      transferId: "t1", charakter: "Umschichtung", quelle: "import",
    });
    // Derselbe Weg, anderer Betrag: eine einzelne Umbuchung, kein Teil des Vertrags.
    await sqliteLedgerRepository.speichern({
      id: "einzeln", datum: imTakt, betrag: -12000, kontoId: "giro", gegenkontoId: "tagesgeld",
      transferId: "t2", charakter: "Umschichtung", quelle: "import",
    });

    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await nutzer.click(await screen.findByRole("button", { name: /vertrag/i }));
    await nutzer.type(await screen.findByLabelText(/^Anbieter/i), "Sparrate");
    await nutzer.type(await screen.findByLabelText(/^Betrag/i), "300");
    await auswahlWaehlen(nutzer, /^Charakter/i, /Sparen & Vorsorge/i);
    await auswahlWaehlen(nutzer, /^Konto/i, /Girokonto/);
    await auswahlWaehlen(nutzer, /^Zielkonto/i, /Tagesgeldkonto/);
    await nutzer.click(screen.getByRole("button", { name: /^speichern$/i }));

    await waitFor(async () => {
      const [r] = await sqliteZahlungsregelRepository.alle();
      expect(r?.gegenkontoId).toBe("tagesgeld");
    });

    // Und der Abgleich findet das ABGEHENDE Bein — nur das, sonst hübe sich die
    // Ist-Summe des Vertrags selbst auf.
    await waitFor(async () => {
      const zuordnungen = await sqliteVertragszuordnungRepository.alle();
      expect(zuordnungen.map((z) => z.istbuchungId)).toEqual(["ab"]);
    });
  });
});

/**
 * Die Erkennung beim ANLEGEN — was der Vorschlag gemessen hat, muss die Regel erreichen.
 *
 * Beide Fälle hier waren bis 2026-09-13 offen und hingen zusammen: die Lupe am Vorschlag
 * zeigte Termine und Betragsgrenzen, die Regel entstand daraus nicht, und der Abschnitt,
 * in dem man das hätte sehen können, erschien erst beim Bearbeiten. Wer einen Vertrag von
 * Hand erfasste, bekam eine Regel zugeschrieben, ohne sie je zu Gesicht zu bekommen.
 */
describe("VertraegeScreen — die Regel beim Anlegen", () => {
  /**
   * Eine Reihe mit FESTEM Tag im Monat. `monatsreihe` rechnet in 30-Tage-Schritten und
   * wandert dadurch über den Monat — für ein Fälligkeitsfenster wäre das genau der Fall,
   * in dem keines entsteht.
   *
   * Die Monate zählen vom HEUTIGEN zurück und stehen nicht fest im Test: eine Reihe, deren
   * letzte Zahlung zu lange her ist, gilt als beendet und wird nicht mehr vorgeschlagen.
   * Mit festen Monaten wurde der Test darum eines Tages rot, ohne dass sich am Code
   * etwas geändert hätte. Begonnen wird im Vormonat — der 2. des laufenden Monats kann
   * noch vor uns liegen.
   */
  async function reiheAmErsten(praefix: string, gegenpartei: string, betrag: number, n = 6) {
    for (let i = 0; i < n; i++) {
      const id = `${praefix}-${i}`;
      const tag = new Date(Date.UTC(heute.getUTCFullYear(), heute.getUTCMonth() - 1 - i, 2));
      const datum = tag.toISOString().slice(0, 10);
      await sqliteLedgerRepository.speichern({
        id, datum, betrag: -betrag, kontoId: "k1", charakter: "Aufwand", quelle: "import",
      });
      await sqliteUmsatzRepository.anlegen({
        id: `u-${id}`, laufId: "l1", zahlungskontoId: "k1", buchungstag: datum,
        betrag: -betrag, waehrung: "EUR", gegenpartei, verwendungszweck: "",
        rohHash: `h-${id}`, status: "verbucht", istbuchungId: id,
      });
    }
  }

  it("zeigt den Erkennungsabschnitt schon beim Anlegen von Hand", async () => {
    await konto();
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);

    await nutzer.click(await screen.findByRole("button", { name: /vertrag anlegen/i }));
    // Ueber den i18n-SCHLUESSEL und nicht ueber den Wortlaut — sonst faellt der Test beim
    // naechsten Wording-Durchgang um (siehe src/CLAUDE.md).
    const anbieterfeld = await screen.findByPlaceholderText(
      i18n.t("vertraege.feldAnbieterPlatzhalter"),
    );
    await nutzer.type(anbieterfeld, "Terhoven");
    await nutzer.click(await screen.findByRole("button", { name: /^erkennung/i }));

    // Das Merkmal wächst mit dem getippten Namen mit — ohne Speichern, ohne zweites
    // Öffnen. Der normalisierte Name mit nachgestelltem Stern ist die Standardregel.
    await waitFor(() =>
      expect(screen.getAllByRole("textbox", { name: /^muster$/i })[0]).toHaveValue("terhoven*"),
    );
  });

  it("übernimmt das gemessene Fälligkeitsfenster aus einem Vorschlag in die Regel", async () => {
    await konto();
    await reiheAmErsten("t", "Terhoven Media", 1200);
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Terhoven Media");

    await nutzer.click(screen.getByRole("button", { name: /übernehmen/i }));
    await waitFor(() => expect(screen.getByDisplayValue("Terhoven Media")).toBeInTheDocument());
    const speichern = screen.getAllByRole("button", { name: /speichern/i });
    await nutzer.click(speichern[speichern.length - 1]);

    await waitFor(async () => {
      const [regel] = await sqliteVertragserkennungRepository.alle();
      expect(regel).toBeDefined();
      // Alle Zahlungen am 2. — das Fenster liegt gepuffert darum, und es liegt NICHT
      // über dem halben Monat: was nichts einschränkt, entsteht gar nicht.
      expect(regel.tagVon).toBeDefined();
      expect(regel.tagBis).toBeDefined();
      // Ein monatlicher Vertrag bekommt kein Monatsfenster: er ist in jedem Monat fällig.
      expect(regel.monatVon).toBeUndefined();
    });
  });
});

/**
 * Die Kategorie rückwirkend auf die zugeordneten Zahlungen — der Weg durch die Maske.
 *
 * Der Fall aus dem Bestand: die Erkennung ordnet einem frisch erfassten Vertrag seine
 * Zahlungen von Jahren zurück zu, und die behalten die Kategorie, die sie damals
 * bekamen. Die Zuordnung sagt „gehört zu diesem Vertrag", die Kategorie daneben
 * widerspricht ihr.
 *
 * Geprüft wird am Ledger und nicht an der Anzeige: die Frage ist, ob geschrieben wurde.
 */
describe("VertraegeScreen — Kategorie auf die Zahlungen übertragen", () => {
  async function vertragMitZahlungen() {
    await konto();
    await sqliteKategorieRepository.speichern({
      id: "kat-alt", name: "Sonstiges", defaultCharakter: "Aufwand",
    });
    await sqliteKategorieRepository.speichern({
      id: "kat-neu", name: "Laufende Kosten", defaultCharakter: "Aufwand",
    });
    for (let i = 0; i < 4; i++) {
      const id = `z-${i}`;
      const datum = tagVor(i * 30);
      await sqliteLedgerRepository.speichern({
        id, datum, betrag: -2900, kontoId: "k1", charakter: "Aufwand", quelle: "import",
        kategorieId: "kat-alt", kategorieHerkunft: "automatisch",
      });
      await sqliteUmsatzRepository.anlegen({
        id: `u-${id}`, laufId: "l1", zahlungskontoId: "k1", buchungstag: datum,
        betrag: -2900, waehrung: "EUR", gegenpartei: "Terhoven Media", verwendungszweck: "",
        rohHash: `h-${id}`, status: "verbucht", istbuchungId: id,
      });
    }
    await sqliteVertragRepository.speichern({
      id: "v-terhoven", anbieter: "Terhoven Media", beginn: "2025-01-01",
      verlaengerung: "automatisch", kategorieId: "kat-neu",
    });
    await planzahlungSpeichern({
      id: "r-terhoven", bezeichnung: "Terhoven Media", betrag: -2900, rhythmus: "monatlich",
      startdatum: "2025-01-01", charakter: "Aufwand", kontoId: "k1",
      vertragId: "v-terhoven", kategorieId: "kat-neu",
    });
    // Direkt in die Repositories geschrieben, also ohne die Pflege, die ein Schreibweg der
    // App danach laufen liesse — sie kommt hier von Hand.
    await vertraegePflegen(vertragspflegeDeps);
  }

  it("schreibt die Vertragskategorie auf die Zahlungen, wenn der Haken steht", async () => {
    await vertragMitZahlungen();
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Terhoven Media");
    // Erst wenn der Abgleich gelaufen ist, hängen die Zahlungen am Vertrag.
    await waitFor(async () =>
      expect(await sqliteVertragszuordnungRepository.alle()).toHaveLength(4),
    );

    await nutzer.click(await screen.findByRole("button", { name: /bearbeiten/i }));
    // Die Zeile nennt die ZAHL der zugeordneten Zahlungen — deshalb der Schluessel mit
    // `count` und nicht der ohne.
    const haken = await screen.findByRole("checkbox", {
      name: i18n.t("vertraege.kategorieUebertragenZahl", { count: 4 }),
    });
    await nutzer.click(haken);
    const speichern = screen.getAllByRole("button", { name: /speichern/i });
    await nutzer.click(speichern[speichern.length - 1]);

    await waitFor(async () => {
      const buchungen = await sqliteLedgerRepository.alle();
      expect(buchungen.every((b) => b.kategorieId === "kat-neu")).toBe(true);
      // Ohne das holte die Kategorie-Automatik den alten Wert beim nächsten Import zurück.
      expect(buchungen.every((b) => b.kategorieHerkunft === "manuell")).toBe(true);
    });
  });

  it("lässt die Zahlungen OHNE Haken unberührt", async () => {
    // Die Gegenprobe, und sie ist die wichtigere: die Pflege läuft nach jedem Speichern
    // eines Vertrags. Griffe sie dabei in die Kategorien, wäre jede Handkorrektur beim
    // nächsten Speichern weg.
    await vertragMitZahlungen();
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await screen.findByText("Terhoven Media");
    await waitFor(async () =>
      expect(await sqliteVertragszuordnungRepository.alle()).toHaveLength(4),
    );

    await nutzer.click(await screen.findByRole("button", { name: /bearbeiten/i }));
    const speichern = screen.getAllByRole("button", { name: /speichern/i });
    await nutzer.click(speichern[speichern.length - 1]);

    await waitFor(async () => {
      const buchungen = await sqliteLedgerRepository.alle();
      expect(buchungen.every((b) => b.kategorieId === "kat-alt")).toBe(true);
    });
  });
});

/**
 * Kündigen statt löschen. Der Anlass: wer einen gekündigten Vertrag loswerden wollte,
 * konnte ihn nur löschen — und dann kam er als Vorschlag wieder, weil nur ein
 * bestehender Vertrag den Vorschlag verdeckt, und die Zuordnungen seiner alten Zahlungen
 * gingen mit.
 */
describe("VertraegeScreen — Kündigen", () => {
  it("ein beendeter Vertrag bleibt stehen, behält seine Zahlungen und holt den Vorschlag nicht zurück", async () => {
    await konto();
    await monatsreihe("a", "Vibora GmbH", 1650);
    await sqliteVertragRepository.speichern({
      id: "v1", anbieter: "Vibora GmbH", beginn: "2025-01-01",
      verlaengerung: "automatisch", ende: tagVor(1),
    });
    await planzahlungSpeichern({
      id: "r1", bezeichnung: "Vibora GmbH", betrag: -1650, rhythmus: "monatlich",
      startdatum: "2025-01-01", charakter: "Aufwand", kontoId: "k1", vertragId: "v1",
    });
    // Direkt geschrieben, also ohne die Pflege eines Schreibwegs der App.
    await vertraegePflegen(vertragspflegeDeps);

    rendere(<VertraegeScreen />);
    // Er steht unter „Beendet", mit dem Tag seines Endes.
    const beendet = await screen.findByTestId("beendete-vertraege");
    expect(within(beendet).getByText("Vibora GmbH")).toBeInTheDocument();
    expect(within(beendet).getByText(i18n.t("vertraege.beendetZum", { datum: datumDe(tagVor(1)) }))).toBeInTheDocument();
    await waitFor(async () => {
      expect(await sqliteVertragszuordnungRepository.alle()).toHaveLength(12);
    });
    expect(document.body.textContent).not.toMatch(/Aus deinen Buchungen erkannt/);
  });

  it("kündigt über das Feld im Dialog, und die Planung nimmt das Ende vom Vertrag", async () => {
    await konto();
    await sqliteVertragRepository.speichern({
      id: "v1", anbieter: "Ohlert", beginn: "2025-01-01", verlaengerung: "automatisch",
    });
    await planzahlungSpeichern({
      id: "r1", bezeichnung: "Ohlert", betrag: -2500, rhythmus: "monatlich",
      startdatum: "2025-01-15", charakter: "Aufwand", kontoId: "k1", vertragId: "v1",
    });

    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await nutzer.click(await screen.findByRole("button", { name: /bearbeiten/i }));
    await nutzer.click(await screen.findByRole("button", { name: /Vertragsdaten/i }));

    const ende = await screen.findByRole("textbox", { name: i18n.t("vertraege.feldEnde") });
    // Enter im Datumsfeld übernimmt das Datum UND speichert den Dialog (`Modal`) — der
    // Knopf wird dafür nicht gebraucht.
    await nutzer.type(ende, `${tagNach(60)}{Enter}`);

    await waitFor(async () => {
      expect((await sqliteVertragRepository.alle())[0].ende).toBe(tagNach(60));
    });
    // Gespeichert am Vertrag; die Regel der Planung wird aus ihm gebaut und trägt es mit.
    expect((await sqliteZahlungsregelRepository.alle())[0].vertragsende).toBe(tagNach(60));
    // In der Liste steht er danach als gekündigt — mit Datum, weil er bis dahin noch zahlt.
    expect(await screen.findByText(/gekündigt zum/i)).toBeInTheDocument();
    // Und zwar bei den laufenden: sein Ende steht noch aus.
    expect(screen.queryByTestId("beendete-vertraege")).not.toBeInTheDocument();
  });
});

/**
 * Laufende und beendete Verträge stehen getrennt. Die Grenze ist die des Kerns
 * (`vertragsstatus`): beendet ist, wessen Ende vorbei ist — ein Ende in der Zukunft
 * lässt den Vertrag bis dahin laufen.
 */
describe("VertraegeScreen — beendete Verträge", () => {
  async function vertrag(id: string, anbieter: string, betrag: number, ende?: string) {
    await sqliteVertragRepository.speichern({
      id, anbieter, beginn: "2025-01-01", verlaengerung: "keine", ...(ende ? { ende } : {}),
    });
    await planzahlungSpeichern({
      id: `r-${id}`, bezeichnung: anbieter, betrag, rhythmus: "monatlich",
      startdatum: "2025-01-10", charakter: "Aufwand", kontoId: "k1", vertragId: id,
    });
  }
  /** Die Anbieter einer Tabelle, in der Reihenfolge ihrer Zeilen. */
  const anbieterIn = (el: Element, namen: string[]) =>
    [...el.querySelectorAll("tbody tr")]
      .map((tr) => namen.find((n) => (tr.querySelector("td")?.textContent ?? "").startsWith(n)))
      .filter(Boolean);
  const kennzahl = (schluessel: string) =>
    within(document.querySelector(".kpis") as HTMLElement).getByText(i18n.t(schluessel)).parentElement!.textContent ?? "";

  it("stellt beendete in eine eigene Karte unter die laufenden und zählt oben nur laufende", async () => {
    await konto();
    await vertrag("l", "Kesselmann", -4000);
    // Gekündigt, das Ende steht noch aus: läuft bis dahin und zahlt bis dahin.
    await vertrag("g", "Durrenbach", -2500, tagNach(45));
    await vertrag("b1", "Tannwald", -9000, tagVor(200));
    await vertrag("b2", "Elsterwerk", -1000, tagVor(20));
    const namen = ["Kesselmann", "Durrenbach", "Tannwald", "Elsterwerk"];

    rendere(<VertraegeScreen />);
    const beendet = await screen.findByTestId("beendete-vertraege");
    // Zuletzt beendet zuerst.
    expect(anbieterIn(beendet, namen)).toEqual(["Elsterwerk", "Tannwald"]);
    expect(screen.getByText(i18n.t("vertraege.beendeteTitel", { count: 2 }))).toBeInTheDocument();

    // Die Liste darüber trägt nur die laufenden — der teuerste Vertrag des Bestands ist
    // beendet und steht dort nicht mehr an erster Stelle.
    const tabellen = [...document.querySelectorAll("table")];
    const laufend = tabellen.find((x) => !beendet.contains(x))!;
    expect(anbieterIn(laufend, namen)).toEqual(["Kesselmann", "Durrenbach"]);

    // Anzahl und Fixkosten meinen dieselbe Menge: zwei Verträge, 40,00 + 25,00.
    expect(kennzahl("vertraege.kpiAnzahl")).toMatch(/2/);
    expect(kennzahl("vertraege.kpiFixkosten")).toMatch(/65,00/);
  });

  it("zeigt die Karte nicht, solange kein Vertrag beendet ist", async () => {
    await konto();
    await vertrag("l", "Marbeck", -3000);
    await vertrag("g", "Selkenhof", -1200, tagNach(10));

    rendere(<VertraegeScreen />);
    await screen.findByText("Marbeck");
    expect(screen.queryByTestId("beendete-vertraege")).not.toBeInTheDocument();
  });

  it("zeigt auch die Zahlungen eines beendeten Vertrags auf einen Klick", async () => {
    await konto();
    await vertrag("l", "Ruthenau", -3000);
    await vertrag("b", "Wiedbrook", -1800, tagVor(30));

    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    const beendet = await screen.findByTestId("beendete-vertraege");
    await nutzer.click(within(beendet).getByText("Wiedbrook"));
    expect(await screen.findByText(i18n.t("vertraege.zahlungenTitel", { anbieter: "Wiedbrook" }))).toBeInTheDocument();
  });

  it("lässt die Liste der laufenden weg, wenn alle Verträge beendet sind", async () => {
    await konto();
    await vertrag("b", "Hollerbusch", -2200, tagVor(5));

    rendere(<VertraegeScreen />);
    const beendet = await screen.findByTestId("beendete-vertraege");
    expect(within(beendet).getByText("Hollerbusch")).toBeInTheDocument();
    // Der Umschalter der Ansichten gehört zur Liste der laufenden.
    expect(screen.queryByText(i18n.t("vertraege.ansicht.turnus"))).not.toBeInTheDocument();
    expect(kennzahl("vertraege.kpiAnzahl")).toMatch(/0/);
  });
});

/**
 * Was die Maske speichert, ohne dass jemand die zugeklappten Vertragsdaten öffnet: nichts
 * Erfundenes beim Anlegen, nichts Verlorenes beim Bearbeiten.
 */
describe("VertraegeScreen — Vertragsdaten, die niemand angefasst hat", () => {
  const speichern = () => screen.getByRole("button", { name: i18n.t("vertraege.speichern") });

  it("legt ohne Angabe zur Kündigung keine Verlängerung an und warnt nicht", async () => {
    await konto();
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await nutzer.click(await screen.findByRole("button", { name: /vertrag/i }));
    await nutzer.type(await screen.findByPlaceholderText(i18n.t("vertraege.feldAnbieterPlatzhalter")), "Brelinger");
    await nutzer.type(screen.getByRole("textbox", { name: new RegExp(`^${i18n.t("vertraege.feldBetrag")}`) }), "12");
    await nutzer.click(speichern());

    await waitFor(async () => expect(await sqliteVertragRepository.alle()).toHaveLength(1));
    expect((await sqliteVertragRepository.alle())[0].verlaengerungMonate).toBeUndefined();
    expect(await screen.findByText("Brelinger")).toBeInTheDocument();
    expect(screen.queryByText(i18n.t("vertraege.bald"))).toBeNull();
  });

  it("behält Nummer und Notizen, erfindet keine Monate und leert die geleerte Frist", async () => {
    await konto();
    await sqliteVertragRepository.speichern({
      id: "v1", anbieter: "Brelinger", beginn: "2025-01-01", verlaengerung: "automatisch",
      vertragsnummer: "A-1", notizen: "Tarif prüfen", kuendigungsfristMonate: 7,
      zahlung: { betrag: -1200, rhythmus: "monatlich", ersteZahlung: "2025-01-01", charakter: "Aufwand" },
    });
    const nutzer = userEvent.setup();
    rendere(<VertraegeScreen />);
    await nutzer.click(await screen.findByRole("button", { name: /bearbeiten/i }));
    await nutzer.click(await screen.findByRole("button", { name: /Vertragsdaten/i }));
    await nutzer.clear(await screen.findByDisplayValue("7"));
    await nutzer.click(speichern());

    await waitFor(async () =>
      expect((await sqliteVertragRepository.alle())[0].kuendigungsfristMonate).toBeUndefined());
    const [v] = await sqliteVertragRepository.alle();
    expect(v.vertragsnummer).toBe("A-1");
    expect(v.notizen).toBe("Tarif prüfen");
    expect(v.verlaengerungMonate).toBeUndefined();
  });
});
