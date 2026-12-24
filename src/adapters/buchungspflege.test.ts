// Die Schreibwege des Buchungsblatts gegen den erfundenen Spielstand: hinein kommen Kennung und
// Änderung, und geändert wird genau das. Was heute feststeht (Tag und Betrag an der Bank, die
// beiden Seiten einer Umbuchung, die Summe einer Aufteilung), hält der Use-Case und nicht der
// Bildschirm.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "sql.js";
import { frischeDb, pluginApi, sqlLaden } from "../testwerkzeug/harness";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import * as dienste from "./dienste";
import { belegstandSpeichern } from "../application/buchung/bankbuchung";
import { zuruecksetzen } from "../application/import";
import { sqliteUmsatzRepository } from "./persistence/sqliteImportRepositories";
import { sqliteLedgerRepository } from "./persistence/sqliteLedgerRepository";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

let db: Database;
beforeAll(sqlLaden);
beforeEach(() => {
  db = frischeDb();
  seedEinspielen(db, new Date(2026, 5, 15));
  halter.setzen(pluginApi(db));
});

const wert = (sql: string) => String(db.exec(sql)[0]?.values[0]?.[0]);
const buchung = async (id: string) => (await sqliteLedgerRepository.nachIds([id]))[0];
const bar = (betrag: number, kategorieId?: string) =>
  dienste.buchungErfassen({ kontoId: "konto-bar", datum: "2026-06-04", betrag, charakter: betrag < 0 ? "Aufwand" : "Ertrag", notiz: "Vibora", ...(kategorieId ? { kategorieId } : {}) });
/** Eine Zeile mit Beleg, die niemand gepaart hat, aus einem Abruf oder aus einer Datei. */
function eingelesen(id: string, quelle: "fints" | "datei", betrag = -4321): string {
  const lauf = wert(`SELECT id FROM import_lauf WHERE quelle ${quelle === "fints" ? "=" : "<>"} 'fints' LIMIT 1`);
  db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle, zu_pruefen) VALUES (?, '2026-06-08', ?, 'konto-giro', 'Aufwand', 'import', 1)", [id, betrag]);
  db.run(
    `INSERT INTO umsatz_roh (id, lauf_id, zahlung_id, buchungstag, betrag, waehrung, gegenpartei, verwendungszweck, roh_hash)
     VALUES (?, ?, ?, '2026-06-08', ?, 'EUR', 'Ohlert', 'Probe', ?)`,
    [`u-${id}`, lauf, `u-${id}`, betrag, `h-${id}`],
  );
  db.run("INSERT INTO umsatz_verarbeitung (umsatz_id, zahlungskonto_id, status, istbuchung_id, geaendert_am) VALUES (?, 'konto-giro', 'verbucht', ?, '2026-06-09T00:00:00Z')", [`u-${id}`, id]);
  return id;
}
const status = (id: string) => wert(`SELECT status FROM umsatz_verarbeitung WHERE umsatz_id = 'u-${id}'`);

describe("buchungAendern", () => {
  it("ändert nur, was genannt ist, auch wenn die Buchung seither woanders geändert wurde", async () => {
    const { id } = await bar(-1500);
    await dienste.kategorieSetzen([id], "kat-steuern");
    const davor = await buchung(id);
    await dienste.buchungAendern(id, { notiz: "Kesselmann" });
    expect(await buchung(id)).toEqual({ ...davor, notiz: "Kesselmann" });
    await dienste.buchungAendern(id, { datum: "2026-06-02", betrag: 700 });
    expect(await buchung(id)).toEqual({ ...davor, notiz: "Kesselmann", datum: "2026-06-02", betrag: 700 });
    await dienste.buchungAendern(id, { notiz: "" });
    expect((await buchung(id)).notiz).toBeUndefined();
  });

  it("die Kategorie bringt ihren Charakter mit und hakt ab; ohne sie sagt ihn die Richtung", async () => {
    const { id } = await bar(-1500);
    await dienste.pruefmarkerSetzen(id, true);
    await dienste.buchungAendern(id, { betrag: 1500 });
    expect(await buchung(id)).toMatchObject({ charakter: "Ertrag", zuPruefen: true });
    // Eine Erstattung bleibt eine Ausgabe mit Zufluss.
    await dienste.buchungAendern(id, { kategorieId: "kat-steuern" });
    expect(await buchung(id)).toMatchObject({ charakter: "Aufwand", betrag: 1500, kategorieHerkunft: "manuell" });
    expect((await buchung(id)).zuPruefen).toBeUndefined();
    await dienste.buchungAendern(id, { kategorieId: null });
    expect((await buchung(id)).kategorieId).toBeUndefined();
  });

  it("an der Bank stehen Tag und Betrag fest, die Einordnung nicht", async () => {
    const online = wert("SELECT zahlungskonto_id FROM bankkonto_zuordnung LIMIT 1");
    const id = wert(`SELECT id FROM ist_buchung WHERE konto_id = '${online}' AND transfer_id IS NULL AND quelle = 'import' LIMIT 1`);
    const davor = await buchung(id);
    await expect(dienste.buchungAendern(id, { betrag: davor.betrag - 1 })).rejects.toMatchObject({ code: "buchung.vonDerBank" });
    await expect(dienste.buchungAendern(id, { datum: "2026-01-01" })).rejects.toMatchObject({ code: "buchung.vonDerBank" });
    // Auch nicht auf dem Weg dorthin.
    const { id: hand } = await bar(-1500);
    await expect(dienste.buchungAendern(hand, { kontoId: online, betrag: -1 })).rejects.toMatchObject({ code: "buchung.vonDerBank" });
    await dienste.buchungAendern(id, { notiz: "Vibora", kategorieId: "kat-steuern" });
    expect(await buchung(id)).toMatchObject({ betrag: davor.betrag, datum: davor.datum, notiz: "Vibora", kategorieId: "kat-steuern" });
  });

  it("kam sie von der Bank, stehen Tag und Betrag auch ohne Bankzugang fest", async () => {
    db.run("DELETE FROM bankkonto_zuordnung");
    eingelesen("bank", "fints");
    await expect(dienste.buchungAendern("bank", { betrag: -1 })).rejects.toMatchObject({ code: "buchung.vonDerBank" });
    await expect(dienste.buchungAendern("bank", { datum: "2026-06-01" })).rejects.toMatchObject({ code: "buchung.vonDerBank" });
    await dienste.buchungAendern("bank", { notiz: "Kesselmann" });
    expect(await buchung("bank")).toMatchObject({ betrag: -4321, datum: "2026-06-08", notiz: "Kesselmann" });
    // Aus einer Datei: sie bleibt änderbar.
    eingelesen("datei", "datei");
    await dienste.buchungAendern("datei", { betrag: -4000 });
    expect((await buchung("datei")).betrag).toBe(-4000);
  });

  it("ein anderes Konto zieht den Beleg mit", async () => {
    eingelesen("eine", "datei");
    await dienste.buchungAendern("eine", { kontoId: "konto-kk" });
    expect((await buchung("eine")).kontoId).toBe("konto-kk");
    expect(wert("SELECT zahlungskonto_id FROM umsatz_verarbeitung WHERE umsatz_id = 'u-eine'")).toBe("konto-kk");
    await expect(dienste.buchungAendern("eine", { kontoId: "gibtesnicht" })).rejects.toMatchObject({ code: "konto.fehlt" });
  });

  it("an einer Umbuchung und an einer aufgeteilten bleibt, was beiden Seiten oder den Teilen gehört", async () => {
    const { ab, zu } = await dienste.umbuchungErfassen({ vonKontoId: "konto-bar", nachKontoId: "konto-kk", datum: "2026-06-04", betrag: 1500 });
    await expect(dienste.buchungAendern(ab.id, { betrag: -1 })).rejects.toMatchObject({ code: "umbuchung.betragFest" });
    await expect(dienste.buchungAendern(ab.id, { kontoId: "konto-sparen" })).rejects.toMatchObject({ code: "konten.kontoWechselGepaart" });
    await expect(dienste.buchungAendern(ab.id, { kategorieId: "kat-steuern" })).rejects.toMatchObject({ code: "kategorie.umbuchung" });
    const davor = await buchung(ab.id);
    await dienste.buchungAendern(ab.id, { datum: "2026-06-03", notiz: "Kasse" });
    expect(await buchung(ab.id)).toEqual({ ...davor, datum: "2026-06-03", notiz: "Kasse" });
    expect((await buchung(zu.id)).datum).toBe("2026-06-04");

    const { id } = await bar(-1500);
    await dienste.buchungAufteilen(id, [{ kategorieId: "kat-steuern", betrag: 1000 }, { kategorieId: "kat-haushalt", betrag: 500 }]);
    await expect(dienste.buchungAendern(id, { betrag: -1600 })).rejects.toMatchObject({ code: "split.erstAufheben" });
    await expect(dienste.buchungAendern(id, { kategorieId: "kat-steuern" })).rejects.toMatchObject({ code: "split.erstAufheben" });
    await expect(dienste.buchungUmbuchen(id, { kontoId: "konto-kk" })).rejects.toMatchObject({ code: "split.erstAufheben" });
    await dienste.buchungAendern(id, { notiz: "Vibora 2" });
    expect((await buchung(id)).aufteilungen).toHaveLength(2);
    await dienste.buchungsaufteilungAufheben(id);
    expect((await buchung(id)).aufteilungen ?? []).toEqual([]);
  });

  it("eine Buchung, die es nicht gibt, ist ein Fehler", async () => {
    await expect(dienste.buchungAendern("weg", { notiz: "x" })).rejects.toMatchObject({ code: "buchung.fehlt" });
    await expect(dienste.buchungEntfernen("weg")).rejects.toMatchObject({ code: "buchung.fehlt" });
    expect(await dienste.buchungsbearbeitung("weg")).toBeNull();
  });
});

describe("buchungUmbuchen und umbuchungLoesen", () => {
  it("verbindet zwei, trennt sie wieder und legt an der Bank keine Gegenseite an", async () => {
    const { id: a } = await bar(-1500, "kat-steuern");
    db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle) VALUES ('b', '2026-06-06', 1500, 'konto-sparen', 'Ertrag', 'manuell')");
    expect((await dienste.paarungskandidaten(a)).map((k) => k.buchung.id)).toContain("b");
    await dienste.buchungUmbuchen(a, { buchungId: "b" });
    expect(await buchung(a)).toMatchObject({ gegenkontoId: "konto-sparen", charakter: "Umschichtung" });
    expect((await buchung(a)).kategorieId).toBeUndefined();
    expect((await dienste.buchungsbearbeitung(a))!.gegenbuchung).toMatchObject({ id: "b" });
    await dienste.umbuchungLoesen("b");
    expect((await buchung(a)).transferId).toBeUndefined();
    expect((await buchung("b")).transferId).toBeUndefined();

    const online = wert("SELECT zahlungskonto_id FROM bankkonto_zuordnung LIMIT 1");
    await expect(dienste.buchungUmbuchen(a, { kontoId: online })).rejects.toMatchObject({ code: "umbuchung.zielOnline" });
    const blatt = (await dienste.buchungsbearbeitung(a))!;
    expect(blatt.gegenkonten.map((k) => k.id)).not.toContain(online);
    expect(blatt.gegenkonten.map((k) => k.id)).not.toContain("konto-alt");
  });
});

describe("Eine getrennte Umbuchung", () => {
  const getrennt = async () => {
    const { ab, zu } = await dienste.umbuchungErfassen({ vonKontoId: "konto-bar", nachKontoId: "konto-kk", datum: "2026-06-04", betrag: 1500 });
    await dienste.umbuchungLoesen(ab.id);
    expect(await buchung(ab.id)).toMatchObject({ charakter: "Umschichtung" });
    return { ab: ab.id, zu: zu.id };
  };
  const zaehltAls = async (id: string) => (await dienste.buchungsbearbeitung(id))!.einordnung.map((e) => e.art);

  it("zählt mit einer Kategorie als Ausgabe, auf jedem Weg zur Kategorie", async () => {
    const eine = await getrennt();
    await dienste.buchungAendern(eine.ab, { kategorieId: "kat-steuern" });
    expect(await buchung(eine.ab)).toMatchObject({ charakter: "Aufwand", kategorieId: "kat-steuern", betrag: -1500 });
    expect(await zaehltAls(eine.ab)).not.toContain("vorsorge");
    // Die andere Seite hat niemand angefasst.
    expect((await buchung(eine.zu)).charakter).toBe("Umschichtung");

    const zweite = await getrennt();
    await dienste.kategorieSetzen([zweite.ab], "kat-steuern");
    expect((await buchung(zweite.ab)).charakter).toBe("Aufwand");
  });

  it("aufgeteilt sagt es die Richtung", async () => {
    const { ab, zu } = await getrennt();
    const teile = [{ kategorieId: "kat-steuern", betrag: 1000 }, { kategorieId: "kat-haushalt", betrag: 500 }];
    await dienste.buchungAufteilen(ab, teile);
    await dienste.buchungAufteilen(zu, teile);
    expect((await buchung(ab)).charakter).toBe("Aufwand");
    expect((await buchung(zu)).charakter).toBe("Ertrag");
    expect(await zaehltAls(ab)).not.toContain("vorsorge");
  });
});

describe("Eine Zeile aus einer Datei, die auch die Bank gemeldet hat", () => {
  it("lässt sich nicht weglegen, einzeln nicht und nicht mit einer Suche", async () => {
    const lauf = (vergleich: string) => wert(`SELECT id FROM import_lauf WHERE quelle ${vergleich} 'fints' LIMIT 1`);
    const zeile = (id: string, zahlung: string, laufId: string) =>
      db.run(
        `INSERT INTO umsatz_roh (id, lauf_id, zahlung_id, buchungstag, betrag, waehrung, gegenpartei, verwendungszweck, roh_hash)
         VALUES (?, ?, ?, '2026-06-08', -4321, 'EUR', 'Trentmoor', 'Probe', ?)`,
        [id, laufId, zahlung, `h-${id}`],
      );
    for (const id of ["u-beide", "u-nur"]) {
      zeile(id, id, lauf("<>"));
      db.run("INSERT INTO umsatz_verarbeitung (umsatz_id, zahlungskonto_id, status, geaendert_am) VALUES (?, 'konto-giro', 'neu', '2026-06-09T00:00:00Z')", [id]);
    }
    zeile("u-abruf", "u-beide", lauf("="));

    const filter = { kontoId: "alle", status: "alle", suche: "Trentmoor" } as const;
    const seite = await dienste.entwuerfe(filter, { ab: 0, anzahl: 20 });
    expect(seite.zeilen.find((z) => z.id === "u-beide")).toMatchObject({ vonDerBank: true });
    expect(seite.zeilen.find((z) => z.id === "u-nur")!.vonDerBank).toBeUndefined();
    expect(seite.treffer).toBe(2);
    expect(seite.weglegbar.treffer).toBe(1);

    await expect(dienste.entwuerfeWeglegen({ ids: ["u-beide", "u-nur"] })).rejects.toMatchObject({ code: "import.umsatz.bankBleibt" });
    expect([status("beide"), status("nur")]).toEqual(["neu", "neu"]);
    expect(await dienste.entwuerfeWeglegen({ filter })).toBe(1);
    expect([status("beide"), status("nur")]).toEqual(["neu", "verworfen"]);
    expect(await dienste.inboxRestVerwerfen(filter)).toBe(0);
    expect(status("beide")).toBe("neu");
  });
});

describe("Was die Bank geliefert hat, löscht kein Weg", () => {
  const steht = async (id: string) => {
    expect(await buchung(id)).toBeDefined();
    expect(status(id)).toBe("verbucht");
  };

  it("keiner der Aufrufe, und danach steht alles wie vorher", async () => {
    eingelesen("bank", "fints");
    const davor = await buchung("bank");
    expect(await dienste.buchungsbearbeitung("bank")).toMatchObject({ vonDerBank: true, zurueckInDenEingang: false });
    const [beleg] = await sqliteUmsatzRepository.zuBuchungen(["bank"]);
    for (const weg of [
      () => dienste.buchungEntfernen("bank"),
      () => dienste.buchungEntfernen("bank", true),
      // Ohne ihren Beleg wüsste niemand mehr, woher sie kam.
      () => belegstandSpeichern(sqliteUmsatzRepository, zuruecksetzen(beleg)),
    ])
      await expect(weg()).rejects.toMatchObject({ code: "buchung.bankBleibt" });
    expect(await buchung("bank")).toEqual(davor);
    await steht("bank");
  });

  it("auch nicht, wenn sie zuerst aus einer Datei kam und der Abruf sie bestätigt hat", async () => {
    eingelesen("datei", "datei");
    db.run(
      `INSERT INTO umsatz_roh (id, lauf_id, zahlung_id, buchungstag, betrag, waehrung, gegenpartei, verwendungszweck, roh_hash)
       VALUES ('u-abruf', (SELECT id FROM import_lauf WHERE quelle = 'fints' LIMIT 1), 'u-datei', '2026-06-08', -4321, 'EUR', 'Ohlert', 'Probe', 'h-abruf')`,
    );
    const b = (await dienste.buchungsbearbeitung("datei"))!;
    expect(b).toMatchObject({ vonDerBank: true, zurueckInDenEingang: false });
    expect(b.beleg!.datei).toBeUndefined();
    await expect(dienste.buchungEntfernen("datei")).rejects.toMatchObject({ code: "buchung.bankBleibt" });
    await steht("datei");
  });

  it("an einer Umbuchung geht nur die Seite von Hand, die andere steht danach einzeln da", async () => {
    eingelesen("bank", "fints", -1500);
    await dienste.buchungUmbuchen("bank", { kontoId: "konto-bar" });
    const hand = (await dienste.buchungsbearbeitung("bank"))!.gegenbuchung!.id;
    expect(await dienste.buchungsbearbeitung(hand)).toMatchObject({ vonDerBank: false, zurueckInDenEingang: false, gegenbuchung: { id: "bank", vonDerBank: true } });
    await expect(dienste.buchungEntfernen("bank")).rejects.toMatchObject({ code: "buchung.bankBleibt" });
    expect(await buchung(hand)).toBeDefined();
    await dienste.buchungEntfernen(hand);
    expect(await buchung(hand)).toBeUndefined();
    expect(await buchung("bank")).toMatchObject({ betrag: -1500 });
    expect((await buchung("bank")).transferId).toBeUndefined();
    await steht("bank");
  });

  it("ein Konto, auf dem etwas von ihr liegt, lässt sich nur stilllegen", async () => {
    const anzahl = () => wert("SELECT count(*) FROM ist_buchung WHERE konto_id = 'konto-giro'");
    const vorher = anzahl();
    await expect(dienste.kontoLoeschen("konto-giro")).rejects.toMatchObject({ code: "konto.bankBleibt" });
    await dienste.kontoStilllegen("konto-giro");
    await expect(dienste.kontoVollstaendigLoeschen("konto-giro")).rejects.toMatchObject({ code: "konto.bankBleibt" });
    expect(anzahl()).toBe(vorher);
  });
});

describe("buchungEntfernen bei allem anderen", () => {
  it("aus einer Datei: wieder im Eingang", async () => {
    eingelesen("datei", "datei");
    expect(await dienste.buchungsbearbeitung("datei")).toMatchObject({ vonDerBank: false, zurueckInDenEingang: true, beleg: { empfaenger: "Ohlert", zweck: "Probe" } });
    await dienste.buchungEntfernen("datei");
    expect(await buchung("datei")).toBeUndefined();
    expect(status("datei")).toBe("neu");
  });

  it("eine Umbuchung mit beiden Seiten; nur diese lässt die andere stehen", async () => {
    eingelesen("datei", "datei", -1500);
    await dienste.buchungUmbuchen("datei", { kontoId: "konto-bar" });
    const andere = (await dienste.buchungsbearbeitung("datei"))!.gegenbuchung!.id;
    await dienste.buchungEntfernen(andere);
    expect(await buchung("datei")).toBeUndefined();
    expect(await buchung(andere)).toBeUndefined();
    expect(status("datei")).toBe("neu");

    const { ab, zu } = await dienste.umbuchungErfassen({ vonKontoId: "konto-bar", nachKontoId: "konto-kk", datum: "2026-06-04", betrag: 900 });
    await dienste.buchungEntfernen(ab.id, true);
    expect(await buchung(ab.id)).toBeUndefined();
    expect((await buchung(zu.id)).transferId).toBeUndefined();
  });
});

describe("Was das Blatt liest", () => {
  it("der Verlauf nennt je Eintrag, was sich änderte, und den Weg zurück", async () => {
    const { id } = await bar(-1500, "kat-haushalt");
    expect((await dienste.buchungsverlauf(id)).rueckweg).toEqual({ moeglich: false, grund: "unveraendert" });
    await dienste.buchungAendern(id, { betrag: -1700, kategorieId: "kat-steuern" });
    const v = await dienste.buchungsverlauf(id);
    expect(v.eintraege).toHaveLength(2);
    expect(v.eintraege[0]).toMatchObject({ art: "geaendert", felder: ["betrag", "kategorieId"] });
    expect(v.seitdem).toMatchObject({ felder: ["betrag", "kategorieId"], damals: { betrag: -1500, kategorieId: "Haushalt" }, heute: { betrag: -1700, kategorieId: "Steuern" } });
    await dienste.buchungsaenderungenZuruecknehmen(id);
    expect(await buchung(id)).toMatchObject({ betrag: -1500, kategorieId: "kat-haushalt" });
  });

  it("von Hand eingetragen wird auf geführten Konten ohne Bankzugang", async () => {
    const online = db.exec("SELECT zahlungskonto_id FROM bankkonto_zuordnung")[0].values.map(String);
    const ids = (await dienste.eintragskonten()).map((k) => k.id);
    expect(ids).toContain("konto-bar");
    expect(ids).not.toContain("konto-alt");
    for (const id of online) expect(ids).not.toContain(id);
  });

  it("ein Verdacht steht am Blatt beider, bis jemand sagt, dass es zwei sind, und das geht zurück", async () => {
    eingelesen("bank", "fints");
    eingelesen("datei", "datei");
    for (const id of ["bank", "datei"]) expect((await dienste.buchungsblatt(id, "2026-06-15"))!.doppelt, id).toBe(true);
    await dienste.dublettenFreigeben("u-bank", "u-datei");
    expect((await dienste.buchungsblatt("bank", "2026-06-15"))!.doppelt).toBeUndefined();
    const { nichtDoppelt } = (await dienste.buchungsbearbeitung("bank"))!;
    await dienste.dublettenFreigabeAufheben(nichtDoppelt!.umsatzA, nichtDoppelt!.umsatzB);
    expect((await dienste.buchungsblatt("bank", "2026-06-15"))!.doppelt).toBe(true);
  });
});
