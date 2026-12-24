// Konto ändern, Bankkonten übernehmen, Zeilen aus einer Datei verbuchen: die Aufrufe der neuen
// Oberfläche gegen die echte In-Memory-Datenbank mit dem erfundenen Spielstand. Gefragt wird vor
// allem nach dem, was eine Maske nicht zeigt: was stehen bleibt, und dass eine Absage nichts
// halb geschrieben hat.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

import type { Kontoklasse } from "../application";
import { frischeDb, pluginApi, sqlLaden } from "../testwerkzeug/harness";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import * as dienste from "./dienste";
import { probeIban } from "./fints/probebank";
import { sqliteImportLaufRepository, sqliteUmsatzRepository } from "./persistence/sqliteImportRepositories";
import { sqliteLedgerRepository } from "./persistence/sqliteLedgerRepository";
import { sqliteKontostandsankerRepository } from "./persistence/sqliteKontostandRepository";
import { sqliteZahlungskontoRepository } from "./persistence/sqliteStammdatenRepositories";
import { inboxLaden } from "../application/inboxsicht";
import { abweichungsfenster, anfangsbestandAusAnker, ankerAbweichung, juengsterAnker } from "../core";

const HEUTE = "2026-06-15";
let db: Database;
const zeilen = (sql: string) => db.exec(sql)[0]?.values ?? [];
const code = (fehler: string) => expect.objectContaining({ code: fehler });

beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  seedEinspielen(db, new Date(2026, 5, 15));
});

describe("kontoAendern", () => {
  it("lässt stehen, was nicht genannt ist, auch das Stillgelegte", async () => {
    const vorher = zeilen("SELECT typ, klasse, iban, inhaber_ids, kontostand, aktiv FROM zahlungskonto WHERE id = 'konto-alt'");
    await dienste.kontoAendern("konto-alt", { name: "  Umbenannt " });
    expect(zeilen("SELECT bezeichnung FROM zahlungskonto WHERE id = 'konto-alt'")).toEqual([["Umbenannt"]]);
    expect(zeilen("SELECT typ, klasse, iban, inhaber_ids, kontostand, aktiv FROM zahlungskonto WHERE id = 'konto-alt'")).toEqual(vorher);
  });

  it("weist ab, was es nicht gibt oder nicht stimmt, und schreibt dann nichts", async () => {
    const vorher = zeilen("SELECT * FROM zahlungskonto");
    await expect(dienste.kontoAendern("weg", { name: "x" })).rejects.toEqual(code("konto.fehlt"));
    await expect(dienste.kontoAendern("konto-giro", { name: " " })).rejects.toEqual(code("bezeichnung.fehlt"));
    await expect(dienste.kontoAendern("konto-giro", { name: "Neu", iban: "DE00" })).rejects.toEqual(code("iban.ungueltig"));
    await expect(dienste.kontoAendern("konto-giro", { klasse: "" as Kontoklasse })).rejects.toEqual(code("konto.wofuerFehlt"));
    expect(zeilen("SELECT * FROM zahlungskonto")).toEqual(vorher);
  });
});

describe("Bankkonten übernehmen", () => {
  const IBAN = probeIban("99999905", "1301402"); // die der Altersvorsorge im Spielstand

  it("schlägt das Konto mit derselben IBAN vor, nie ein stillgelegtes und nie ein schon verbundenes", async () => {
    const alt = String(zeilen("SELECT iban FROM zahlungskonto WHERE id = 'konto-alt'")[0][0]);
    const wahl = await dienste.bankkontenwahl("zugang-giro", [
      { schluessel: "a|", iban: IBAN.toLowerCase().replace(/(.{4})/g, "$1 ") },
      { schluessel: "b|", iban: alt },
      { schluessel: "99999901/1002004" },
    ]);
    expect(wahl.vorschlag).toEqual({ "a|": "konto-vorsorge" });
    expect(Object.keys(wahl.verbunden)).toEqual(["99999901/1002004"]);
    const zurWahl = wahl.konten.map((k) => k.id);
    expect(zurWahl).not.toContain("konto-alt");
    for (const [id] of zeilen("SELECT zahlungskonto_id FROM bankkonto_zuordnung")) expect(zurWahl).not.toContain(id);
  });

  it("prüft alle, bevor es das erste anlegt", async () => {
    const vorher = [zeilen("SELECT * FROM zahlungskonto"), zeilen("SELECT * FROM bankkonto_zuordnung")];
    const gut = { schluessel: "a|", neu: { name: "Probekonto", klasse: "liquide" as const } };
    await expect(dienste.bankkontenUebernehmen("zugang-giro", [gut, { schluessel: "b|", neu: { name: "Zweites", klasse: "" as Kontoklasse } }])).rejects.toEqual(code("konto.wofuerFehlt"));
    await expect(dienste.bankkontenUebernehmen("zugang-giro", [gut, { schluessel: "b|", kontoId: "konto-giro" }])).rejects.toEqual(code("bankzugang.kontoVergeben"));
    await expect(dienste.bankkontenUebernehmen("zugang-giro", [{ schluessel: "b|", kontoId: "konto-bar" }, { schluessel: "c|", kontoId: "konto-bar" }])).rejects.toEqual(code("bankzugang.kontoVergeben"));
    await expect(dienste.bankkontenUebernehmen("zugang-giro", [gut, gut])).rejects.toEqual(code("bankzugang.schonVerbunden"));
    await expect(dienste.bankkontenUebernehmen("weg", [gut])).rejects.toEqual(code("bankzugang.unbekannt"));
    expect([zeilen("SELECT * FROM zahlungskonto"), zeilen("SELECT * FROM bankkonto_zuordnung")]).toEqual(vorher);
  });

  it("ein neues Konto beginnt bei null; ein vorhandenes mit Zeilen aus einer Datei wird ab dem letzten Tag abgerufen", async () => {
    db.run("DELETE FROM bankkonto_zuordnung");
    const [neu, giro] = await dienste.bankkontenUebernehmen("zugang-giro", [
      { schluessel: "a|", neu: { name: "Probe Tagesgeld", klasse: "ruecklage" } },
      { schluessel: "b|", kontoId: "konto-giro" },
    ]);
    expect(giro).toBe("konto-giro");
    expect(zeilen(`SELECT typ, klasse, kontostand FROM zahlungskonto WHERE id = '${neu}'`)).toEqual([["Tagesgeld", "ruecklage", 0]]);
    expect(zeilen("SELECT schluessel, letzter_abruf_bis FROM bankkonto_zuordnung ORDER BY schluessel")).toEqual([
      ["a|", null],
      ["b|", zeilen("SELECT max(r.buchungstag) FROM umsatz_roh r JOIN umsatz_verarbeitung v ON v.umsatz_id = r.id WHERE v.zahlungskonto_id = 'konto-giro'")[0][0]],
    ]);
  });
});

describe("Zeilen aus einer Datei", () => {
  const FILTER = { kontoId: "alle", status: "alle", suche: "" } as const;
  const SEITE = { ab: 0, anzahl: 20 };

  it("zählen dieselben wie die Inbox und nennen beim Verdacht den Tag der anderen Zeile", async () => {
    const [seite, inbox] = [await dienste.entwuerfe(FILTER, SEITE), await inboxLaden({ umsatzRepo: sqliteUmsatzRepository, laufRepo: sqliteImportLaufRepository }, FILTER, SEITE)];
    expect([seite.treffer, seite.offen, seite.fertig, seite.weggelegt]).toEqual([inbox.treffer, inbox.offen, inbox.fertig, inbox.weggelegt]);
    const verdacht = inbox.zeilen.find((z) => z.verdacht)!;
    expect(seite.zeilen.find((z) => z.id === verdacht.umsatz.id)!.verdacht!.datum).toBe(verdacht.verdacht!.zwillingDatum);
    expect((await dienste.aufgaben(SEITE)).entwuerfe).toBe(seite.treffer);
  });

  it("was ein anderes Gerät schon verbucht hat, wird weder noch einmal gebucht noch weggelegt", async () => {
    const [z] = (await dienste.entwuerfe(FILTER, SEITE)).zeilen;
    await dienste.entwuerfeVerbuchen([z.id]);
    const buchungen = zeilen("SELECT COUNT(*) FROM ist_buchung");
    await dienste.entwuerfeVerbuchen([z.id]);
    await dienste.entwuerfeZuordnen({ ids: [z.id] }, "kat-sport", { verbuchen: true });
    expect(await dienste.entwuerfeWeglegen({ ids: [z.id] })).toBe(0);
    expect(zeilen("SELECT COUNT(*) FROM ist_buchung")).toEqual(buchungen);
    expect(zeilen(`SELECT status FROM umsatz_verarbeitung WHERE umsatz_id = '${z.id}'`)).toEqual([["verbucht"]]);
  });
});

describe("kontoabgleich", () => {
  it("sagt dasselbe wie die Rechnung über den ganzen Bestand, mit höchstens zwölf Stichtagen, neueste zuerst", async () => {
    for (let i = 1; i <= 14; i++) await dienste.kontostandFesthalten({ kontoId: "konto-bar", datum: `2026-05-${String(i).padStart(2, "0")}`, betrag: 1000 * i });
    const [buchungen, anker] = [await sqliteLedgerRepository.alle(), await sqliteKontostandsankerRepository.alle()];
    const konto = (await sqliteZahlungskontoRepository.alle()).find((k) => k.id === "konto-bar")!;
    const juengster = juengsterAnker(anker, "konto-bar")!;
    const eines = (await dienste.kontoabgleich("konto-bar"))!;
    expect(eines.abweichung).toBe(ankerAbweichung(konto, buchungen, juengster));
    expect(eines.abweichung).not.toBe(0);
    expect(eines.anfangsbestandVorschlag).toBe(anfangsbestandAusAnker(buchungen, juengster));
    expect(eines.luecken).toBe(abweichungsfenster(buchungen, anker, "konto-bar").length);
    expect(eines.stichtage).toHaveLength(12);
    expect(eines.stichtage[0].datum).toBe(juengster.datum);
    expect(await dienste.kontoabgleich("weg")).toBeNull();
  });
});

describe("importUebernehmen", () => {
  it("legt ein Konto mit der genannten Bestimmung an; ohne Angabe wird sie wie bisher geraten", async () => {
    const roh = (konto: string) => ({ buchungstag: HEUTE, betrag: -100, waehrung: "EUR", gegenpartei: "Ohlert", verwendungszweck: konto, kontoIban: konto, kontoName: konto, istUmbuchung: false, quelle: "csv" });
    await dienste.importUebernehmen({
      quelle: "csv",
      zeitpunkt: `${HEUTE}T10:00:00Z`,
      rohUmsaetze: [roh("EINS"), roh("ZWEI")],
      konten: [
        { quelleKey: "EINS", neu: { bezeichnung: "Eins", typ: "Giro", klasse: "sparen" } },
        { quelleKey: "ZWEI", neu: { bezeichnung: "Zwei", typ: "Giro" } },
      ],
    } as unknown as Parameters<typeof dienste.importUebernehmen>[0]);
    expect(zeilen("SELECT bezeichnung, klasse FROM zahlungskonto WHERE bezeichnung IN ('Eins', 'Zwei') ORDER BY bezeichnung")).toEqual([["Eins", "sparen"], ["Zwei", "liquide"]]);
  });
});
