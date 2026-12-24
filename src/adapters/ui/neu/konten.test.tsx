/** @vitest-environment jsdom */
// Ein Konto pflegen, eine Datei einlesen und ihre Zeilen verbuchen, im echten Rahmen und gegen die
// echte In-Memory-Datenbank: jede Handlung schreibt genau das, was sie sagt.

import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));

import i18n from "../../../i18n/i18n";
import { auswahlWaehlen, frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { seedEinspielen } from "../../../testwerkzeug/seedDaten";
import { xlsxAusZeilen } from "../../../testwerkzeug/xlsxBauen";
import * as dienste from "../../dienste";
import { gehe } from "./bausteine/verlauf";
import { tagVon } from "./bausteine/zeit";
import { NeueOberflaeche } from "./NeueOberflaeche";

const t = (k: string, w: Record<string, unknown> = {}) => String(i18n.t(k, w));
const k = (s: string, w: Record<string, unknown> = {}) => t(`neu.konto.${s}`, w);
const a = (s: string, w: Record<string, unknown> = {}) => t(`neu.abgleich.${s}`, w);
const e = (s: string, w: Record<string, unknown> = {}) => t(`neu.einlesen.${s}`, w);
const g = (s: string, w: Record<string, unknown> = {}) => t(`neu.eingelesen.${s}`, w);
const blatt = async (titel: string) => within(await screen.findByRole("dialog", { name: titel }));
const beginnt = (s: string) => ({ name: new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) });
const wert = (sql: string) => db.exec(sql)[0]?.values[0]?.[0];
const zeile = (sql: string) => db.exec(sql)[0]?.values[0];

let db: Database;

beforeAll(sqlLaden);
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 5, 15, 12) });
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  act(() => gehe({ bereich: "uebersicht" }));
  await new Promise((r) => setTimeout(r, 20));
});
afterEach(() => {
  vi.useRealTimers();
});

function oeffnen(bereich: Parameters<typeof gehe>[0]["bereich"], angabe?: string) {
  act(() => gehe({ bereich, angabe }));
  rendere(<NeueOberflaeche sperren={() => {}} onAlterScreen={() => {}} />);
  return userEvent.setup();
}

/** Ein Konto des Spielstands, mit aufgeklapptem „Selten gebraucht". */
async function konto(id: string) {
  seedEinspielen(db, new Date(2026, 5, 15));
  const u = oeffnen("konten", id);
  await u.click(await screen.findByRole("button", beginnt(t("neu.selten"))));
  return u;
}

describe("Ein Konto anlegen", () => {
  it("ohne Bank: fragt einmal, wofür es da ist, rät die Art aus dem Namen und zeigt danach das Konto", async () => {
    const u = oeffnen("konten");
    await u.click(await screen.findByRole("button", { name: t("neu.konten.leerKnopf") }));
    await u.click((await blatt(k("neu"))).getByRole("button", beginnt(k("ohneBank"))));
    await screen.findByRole("textbox", { name: k("name") });
    const s = await blatt(k("neu"));
    await u.type(s.getByRole("textbox", { name: k("name") }), "Haushaltskasse");
    await u.type(s.getByRole("textbox", beginnt(k("standHeute"))), "12,50");
    await u.click(s.getByRole("button", { name: t("neu.speichern") }));
    expect(await s.findByText(k("wofuerFehlt"))).toBeInTheDocument();
    expect(wert("SELECT COUNT(*) FROM zahlungskonto")).toBe(0);
    await auswahlWaehlen(u, k("wofuer"), k("wofuerWahl.sparen"));
    await u.click(s.getByRole("button", { name: t("neu.speichern") }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(zeile("SELECT bezeichnung, typ, klasse, kontostand FROM zahlungskonto")).toEqual(["Haushaltskasse", "Bargeld", "sparen", 1250]);
    expect((await screen.findAllByText(/12,50/)).length).toBeGreaterThan(0);
  });
});

describe("Ein Konto ändern", () => {
  it("schreibt nur, was geändert wurde: Stand, Inhaber und Stilllegung bleiben", async () => {
    const u = await konto("konto-alt");
    db.run("UPDATE zahlungskonto SET inhaber_ids = '[\"person-1\",\"weg\"]' WHERE id = 'konto-alt'");
    const vorher = zeile("SELECT kontostand, typ, iban, inhaber_ids, aktiv FROM zahlungskonto WHERE id = 'konto-alt'");
    await u.click(await screen.findByRole("button", beginnt(k("aendern"))));
    const s = await blatt(k("aendern"));
    const name = await s.findByRole("textbox", { name: k("name") });
    await u.clear(name);
    await u.type(name, "Früheres Konto");
    await auswahlWaehlen(u, k("wofuer"), k("wofuerWahl.ruecklage"));
    await u.click(s.getByRole("button", { name: t("neu.speichern") }));
    await waitFor(() => expect(zeile("SELECT bezeichnung, klasse FROM zahlungskonto WHERE id = 'konto-alt'")).toEqual(["Früheres Konto", "ruecklage"]));
    expect(zeile("SELECT kontostand, typ, iban, inhaber_ids, aktiv FROM zahlungskonto WHERE id = 'konto-alt'")).toEqual(vorher);
  });

  it("eine falsche IBAN wird abgewiesen", async () => {
    const u = await konto("konto-bar");
    await u.click(await screen.findByRole("button", beginnt(k("aendern"))));
    const s = await blatt(k("aendern"));
    await u.click(await s.findByRole("button", { name: new RegExp(`${t("neu.aendern")}$`) }));
    await u.type(await s.findByRole("textbox", { name: k("iban") }), "DE00 0000");
    await u.click(s.getByRole("button", { name: t("neu.speichern") }));
    expect(await s.findByText(t("fehler.iban.ungueltig"))).toBeInTheDocument();
    expect(wert("SELECT iban FROM zahlungskonto WHERE id = 'konto-bar'")).toBeNull();
  });
});

describe("Ein Konto loswerden", () => {
  it("mit Buchungen von der Bank nur stilllegen und wieder aufnehmen", async () => {
    const u = await konto("konto-tagesgeld");
    await u.click(await screen.findByRole("button", beginnt(k("wegZeile"))));
    const s = await blatt(k("weg", { name: "Ruecklage" }));
    expect(await s.findByText(k("bankBleibt"))).toBeInTheDocument();
    await u.click(s.getByRole("button", { name: k("stilllegen") }));
    await u.click(await screen.findByRole("button", beginnt(k("wegStillZeile"))));
    const still = await blatt(k("wegStill", { name: "Ruecklage" }));
    expect(await still.findByText(k("bankBleibt"))).toBeInTheDocument();
    expect(still.getByRole("button", { name: k("aufnehmen") })).toBeInTheDocument();
    for (const x of ["loeschen", "endgueltig"]) expect(still.queryByRole("button", { name: k(x) })).toBeNull();
  });

  it("stilllegen, wieder aufnehmen, und erst stillgelegt mit seinen Buchungen löschen", async () => {
    const u = await konto("konto-tagesgeld");
    // Alles aus einer Datei: mit etwas von der Bank darauf ginge es nicht.
    db.run("UPDATE import_lauf SET quelle = 'finanzguru' WHERE quelle = 'fints'");
    await u.click(await screen.findByRole("button", beginnt(k("wegZeile"))));
    const s = await blatt(k("weg", { name: "Ruecklage" }));
    // Mit Buchungen darauf gibt es hier kein Löschen.
    expect(await s.findByText(k("erstStill"))).toBeInTheDocument();
    expect(s.queryByRole("button", { name: k("endgueltig") })).toBeNull();
    await u.click(s.getByRole("button", { name: k("stilllegen") }));
    await waitFor(() => expect(wert("SELECT aktiv FROM zahlungskonto WHERE id = 'konto-tagesgeld'")).toBe(0));

    await u.click(await screen.findByRole("button", beginnt(k("wegStillZeile"))));
    await u.click((await blatt(k("wegStill", { name: "Ruecklage" }))).getByRole("button", { name: k("aufnehmen") }));
    await waitFor(() => expect(wert("SELECT aktiv FROM zahlungskonto WHERE id = 'konto-tagesgeld'")).toBe(1));

    await u.click(await screen.findByRole("button", beginnt(k("wegZeile"))));
    await u.click(await (await blatt(k("weg", { name: "Ruecklage" }))).findByRole("button", { name: k("stilllegen") }));
    await u.click(await screen.findByRole("button", beginnt(k("wegStillZeile"))));
    const l = await dienste.kontoloeschung("konto-tagesgeld");
    const weg = await blatt(k("wegStill", { name: "Ruecklage" }));
    // Die Folgen stehen da, bevor etwas geschieht.
    expect(await weg.findByText(k("folge.buchungen", { count: l.buchungen }))).toBeInTheDocument();
    expect(weg.getByText(k("folge.ruecklagen", { count: l.ruecklagen }))).toBeInTheDocument();
    await u.click(weg.getByRole("button", { name: k("endgueltig") }));
    await waitFor(() => expect(wert("SELECT COUNT(*) FROM zahlungskonto WHERE id = 'konto-tagesgeld'")).toBe(0));
    expect(wert("SELECT COUNT(*) FROM ist_buchung WHERE konto_id = 'konto-tagesgeld'")).toBe(0);
    await waitFor(() => expect(screen.queryByText(t("neu.konten.weg"))).toBeNull());
  });
});

describe("Kontostand abgleichen", () => {
  it("zählen ändert nichts, zeigt den Unterschied, und angleichen verschiebt den Anfangsbestand", async () => {
    const u = await konto("konto-bar");
    const saldo = Number(wert("SELECT kontostand FROM zahlungskonto WHERE id = 'konto-bar'"));
    const vorher = (await dienste.kontoabgleich("konto-bar"))!;
    await u.click(await screen.findByRole("button", beginnt(a("titel"))));
    await u.click(await (await blatt(a("titel"))).findByRole("button", { name: a("zaehlen") }));
    const z = await blatt(a("zaehlen"));
    await u.type(z.getByRole("textbox", beginnt(a("wieViel"))), ((vorher.gerechnet + 100_000) / 100).toFixed(2).replace(".", ","));
    await u.click(z.getByRole("button", { name: t("neu.speichern") }));

    const s = await blatt(a("titel"));
    expect(await s.findByText(a("mehrDa"))).toBeInTheDocument();
    expect(wert("SELECT kontostand FROM zahlungskonto WHERE id = 'konto-bar'")).toBe(saldo);
    // Nicht genau 1.000 €: verglichen wird am Tag des Zählens, der Stand kennt auch spätere Buchungen.
    const unterschied = (await dienste.kontoabgleich("konto-bar"))!.abweichung!;
    expect(unterschied).toBeGreaterThan(0);
    await u.click(s.getByRole("button", { name: a("angleichen") }));
    await u.click((await blatt(a("angleichen"))).getByRole("button", { name: a("angleichen") }));
    await waitFor(() => expect(wert("SELECT kontostand FROM zahlungskonto WHERE id = 'konto-bar'")).toBe(saldo + unterschied));
    expect(await s.findByText(a("stimmt"))).toBeInTheDocument();
  });
});

const KOPF = [
  "Buchungstag", "Referenzkonto", "Name Referenzkonto", "Betrag", "Kontostand", "Waehrung",
  "Beguenstigter/Auftraggeber", "IBAN Beguenstigter/Auftraggeber", "Verwendungszweck", "E-Ref",
  "Mandatsreferenz", "Glaeubiger-ID", "Analyse-Hauptkategorie", "Analyse-Unterkategorie",
  "Analyse-Vertrag", "Analyse-Vertragsturnus", "Analyse-Vertrags-ID", "Analyse-Umbuchung",
  "Analyse-Vom frei verfuegbaren Einkommen ausgeschlossen", "Analyse-Umsatzart", "Analyse-Betrag",
  "Analyse-Woche", "Analyse-Monat", "Analyse-Quartal", "Analyse-Jahr", "Buchungs-ID",
  "Referenz-Original-ID", "Split-Typ",
];
/** Eine Zeile der Datei; `konto` ist ihr Name, die Kennung davor keine IBAN. */
const reihe = (id: string, wer: string, betrag: string, konto: string, unterkategorie = "Lebensmittel") => [
  "05.01.2026", `kennung-${konto}`, konto, betrag, "0", "EUR", wer, "", "Probe", "", "", "",
  "Essen & Trinken", unterkategorie, "nein", "", "", "nein", "nein", "Kartenzahlung",
  "Ausgaben", "2026-01", "2026-01", "2026-Q1", "2026", id, "", "",
];

async function dateiGeben(u: ReturnType<typeof userEvent.setup>, inhalt: Uint8Array, name = "probe.xlsx") {
  await screen.findByRole("dialog", { name: e("titel") });
  await u.upload(document.querySelector<HTMLInputElement>('input[type="file"]')!, new File([new Uint8Array(inhalt)], name));
}

describe("Eine Datei einlesen", () => {
  it("Konten zuordnen, eines weglassen, eine Kategorie übersetzen, dann alles verbuchen", async () => {
    const lebensmittel = await dienste.kategorieAnlegen({ name: "Lebensmittel", defaultCharakter: "Aufwand" });
    const sonst = await dienste.kategorieAnlegen({ name: "Sonstiges Probe", defaultCharakter: "Aufwand" });
    const u = oeffnen("konten");
    await u.click(await screen.findByRole("button", { name: t("neu.konten.leerKnopf") }));
    await u.click((await blatt(k("neu"))).getByRole("button", beginnt(k("ausDatei"))));
    await dateiGeben(u, xlsxAusZeilen([KOPF, reihe("p-1", "Ohlert", "-12,50", "Probe Tagesgeld"), reihe("p-2", "Vibora", "-7,00", "Probe Tagesgeld", "Unbekanntes"), reihe("p-3", "Aukamp", "-3,00", "Anderes")]));
    const s = await blatt(e("titel"));

    await u.click(await s.findByRole("button", { name: e("knopf", { count: 3 }) }));
    expect(await s.findByText(t("neu.bank.wofuerFehlt", { name: "Probe Tagesgeld" }))).toBeInTheDocument();
    await u.click(s.getAllByRole("combobox", { name: k("wofuer") })[0]);
    await u.click(await screen.findByRole("option", { name: k("wofuerWahl.ruecklage") }));
    await auswahlWaehlen(u, e("wohin", { count: 1 }), e("nicht"));

    // Die Kategorie, die hier niemand kennt, steht schon in der zugeklappten Zeile.
    await u.click(s.getByRole("button", beginnt(e("kategorienOhne", { count: 1 }))));
    await u.click(await s.findByRole("button", beginnt("Unbekanntes")));
    await u.click(await (await blatt(t("neu.buchung.wofuer"))).findByRole("button", { name: "Sonstiges Probe" }));

    // Das weggelassene Konto fehlt auch in der Vorschau.
    await u.click(s.getByRole("button", beginnt(e("vorschau", { count: 2 }))));
    expect(await s.findByText("Ohlert")).toBeInTheDocument();
    expect(s.queryByText("Aukamp")).toBeNull();

    await u.click(s.getByRole("button", { name: e("knopf", { count: 2 }) }));
    expect(await s.findByText(e("neu", { count: 2 }))).toBeInTheDocument();
    expect(db.exec("SELECT bezeichnung, typ, klasse FROM zahlungskonto")[0].values).toEqual([["Probe Tagesgeld", "Tagesgeld", "ruecklage"]]);
    expect(wert("SELECT COUNT(*) FROM ist_buchung")).toBe(0);

    await u.click(s.getByRole("button", { name: e("zuErledigen") }));
    await u.click(await screen.findByRole("button", { name: `✓ ${g("alle", { count: 2 })}` }));
    await waitFor(() => expect(db.exec("SELECT betrag, kategorie_id FROM ist_buchung ORDER BY betrag")[0].values).toEqual([[-1250, lebensmittel.id], [-700, sonst.id]]));
  });

  it("eine fremde Datei wird abgewiesen, ohne etwas anzulegen", async () => {
    const u = oeffnen("aufgaben");
    await u.click(await screen.findByRole("button", { name: e("titel") }));
    await dateiGeben(u, new TextEncoder().encode("irgendwas;ganz;anderes\n1;2;3"));
    expect(await screen.findByText(e("nichtErkannt"))).toBeInTheDocument();
    expect(wert("SELECT COUNT(*) FROM import_lauf")).toBe(0);
  });
});

describe("Zeilen aus einer Datei in „Zu erledigen“", () => {
  let kategorie: string;
  /** Drei Zeilen, eine mit Kategorie. */
  async function drei() {
    kategorie = (await dienste.kategorieAnlegen({ name: "Probekategorie", defaultCharakter: "Aufwand" })).id;
    await dienste.kontoAnlegen({ bezeichnung: "Probekonto", typ: "Giro" }, "k1");
    db.run("INSERT INTO import_lauf (id, quelle, zeitpunkt, eingelesen, neu, duplikate) VALUES ('l1', 'finanzguru', '2026-06-01T10:00:00Z', 3, 3, 0)");
    ["Ohlert", "Vibora", "Vibora"].forEach((wer, i) => {
      db.run("INSERT INTO umsatz_roh (id, lauf_id, zahlung_id, buchungstag, betrag, waehrung, gegenpartei, verwendungszweck, roh_hash) VALUES (?, 'l1', ?, ?, ?, 'EUR', ?, 'Probe', ?)", [`u${i}`, `u${i}`, `2026-06-0${i + 1}`, -100 * (i + 1), wer, `h${i}`]);
      db.run("INSERT INTO umsatz_verarbeitung (umsatz_id, zahlungskonto_id, status, geaendert_am) VALUES (?, 'k1', 'neu', '2026-06-01T10:00:00Z')", [`u${i}`]);
    });
    await dienste.entwuerfeZuordnen({ ids: ["u0"] }, kategorie);
    return oeffnen("aufgaben");
  }
  const status = () => db.exec("SELECT umsatz_id, status FROM umsatz_verarbeitung ORDER BY umsatz_id")[0].values.map(([, s]) => s);
  const karte = async (betrag: RegExp) => within((await screen.findByText(betrag)).closest("li")!);

  it("eine stimmt so und wird verbucht; eine bekommt eine andere Kategorie und wird mit ihr verbucht", async () => {
    const u = await drei();
    await u.click(await (await karte(/1,00/)).findByRole("button", { name: "✓ Probekategorie" }));
    await waitFor(() => expect(status()).toEqual(["verbucht", "neu", "neu"]));
    await new Promise((r) => setTimeout(r, 400));
    await u.click((await karte(/2,00/)).getByRole("button", { name: t("neu.buchung.wofuer") }));
    await u.click(await (await blatt(t("neu.buchung.wofuer"))).findByRole("button", { name: "Probekategorie" }));
    await waitFor(() => expect(status()).toEqual(["verbucht", "verbucht", "neu"]));
    expect(wert("SELECT COUNT(*) FROM ist_buchung WHERE kategorie_id IS NOT NULL")).toBe(2);
  });

  it("weglegen und zurückholen; der Rest ohne Kategorie erst nach der Rückfrage", async () => {
    const u = await drei();
    await u.click((await karte(/1,00/)).getByRole("button", { name: g("weglegen") }));
    await waitFor(() => expect(status()).toEqual(["verworfen", "neu", "neu"]));
    await u.click(await screen.findByRole("button", beginnt(g("weggelegt", { count: 1 }))));
    await u.click(await screen.findByRole("button", { name: g("zurueckholen") }));
    await waitFor(() => expect(status()).toEqual(["neu", "neu", "neu"]));

    await u.click(await screen.findByRole("button", beginnt(t("neu.konten.filtern"))));
    await u.click(await screen.findByRole("button", { name: g("restWeglegen", { count: 2 }) }));
    expect(status()).toEqual(["neu", "neu", "neu"]);
    await u.click((await blatt(g("weglegenTitel", { count: 2 }))).getByRole("button", { name: g("weglegen") }));
    await waitFor(() => expect(status()).toEqual(["neu", "verworfen", "verworfen"]));
  });

  it("was die Suche findet, bekommt zusammen eine Kategorie, wird aber noch nicht verbucht", async () => {
    const u = await drei();
    await u.click(await screen.findByRole("button", beginnt(t("neu.konten.filtern"))));
    await u.type(await screen.findByRole("textbox", { name: t("neu.suchen") }), "vibora");
    await u.click(await screen.findByRole("button", { name: g("kategorieFuer", { count: 2 }) }));
    await u.click(await (await blatt(t("neu.buchung.wofuer"))).findByRole("button", { name: "Probekategorie" }));
    await waitFor(() => expect(wert(`SELECT COUNT(*) FROM umsatz_verarbeitung WHERE vorschlag_kategorie_id = '${kategorie}'`)).toBe(3));
    expect(status()).toEqual(["neu", "neu", "neu"]);
  });
});

describe("Woher die Buchungen kamen", () => {
  it("nennt Abrufe und Dateien, auch ohne Neues; antippen führt zu den Zeilen und zur Buchung", async () => {
    const u = await konto("konto-giro");
    db.run("INSERT INTO import_lauf (id, quelle, zeitpunkt, eingelesen, neu, duplikate, zahlungskonto_id, abgeschnitten) VALUES ('leer', 'fints', '2026-07-15T08:00:00Z', 4, 0, 4, 'konto-giro', 1)");
    const { zeilen } = await dienste.kontolaeufe("konto-giro", { ab: 0, anzahl: 25 });
    const mit = zeilen.find((l) => l.vonDerBank && l.neue > 0)!;
    const inhalt = (await dienste.kontolauf("konto-giro", mit.id, { ab: 0, anzahl: 25 }))!;
    const gebucht = inhalt.zeilen.find((z) => z.istId)!;

    await u.click(screen.getByRole("button", beginnt(t("neu.herkunft.titel"))));
    const b = await blatt(t("neu.herkunft.titel"));
    await waitFor(() => expect(b.getAllByRole("listitem")).toHaveLength(zeilen.length));
    const leer = b.getAllByRole("listitem")[0];
    expect(leer).toHaveTextContent(`15.07.2026${t("neu.herkunft.vonDerBank")}, ${t("neu.herkunft.gekappt")}${t("neu.herkunft.nichtsNeues")}`);
    expect(within(leer).queryByRole("button")).toBeNull();

    await u.click(within(b.getAllByRole("listitem")[zeilen.indexOf(mit)]).getByRole("button"));
    const tag = tagVon(mit.zeitpunkt).split("-").reverse().join(".");
    const l = await blatt(t("neu.herkunft.abruf", { datum: tag }));
    await waitFor(() => expect(l.getAllByRole("listitem")).toHaveLength(inhalt.zeilen.length));
    await u.click(within(l.getAllByRole("listitem")[inhalt.zeilen.indexOf(gebucht)]).getByRole("button"));
    expect(await screen.findByText(t("neu.buchung.mehr"))).toBeInTheDocument();
  });
});
