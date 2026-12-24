// Die Aufrufe der Verträge gegen den erfundenen Spielstand: dieselben Zahlen wie überall sonst,
// was das Formular annimmt, und dass jedes Schreiben genau das ändert, was genannt ist.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import type { NeuerVertrag } from "../application";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

const HEUTE = "2026-06-15";
const SEITE = { ab: 0, anzahl: 12 };

let SQL: SqlJsStatic;
let db: Database;
let abfragen: string[];

beforeAll(async () => {
  const require = createRequire(import.meta.url);
  SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
});

beforeEach(() => {
  db = new SQL.Database();
  for (const m of MIGRATIONS) for (const sql of m.sql) db.run(sql);
  seedEinspielen(db, new Date(2026, 5, 15));
  db.run("PRAGMA foreign_keys = ON");
  abfragen = [];
  const api = pluginApi(db);
  halter.setzen({
    ...api,
    select: (sql: string, werte?: unknown[]) => {
      abfragen.push(sql);
      return api.select(sql, werte);
    },
  });
});

const summe = <T,>(liste: readonly T[], wert: (x: T) => number): number => liste.reduce((s, x) => s + wert(x), 0);
const zeilen = (sql: string) => db.exec(sql)[0]?.values ?? [];
const blatt = async (id: string) => (await dienste.vertragsblatt(id, SEITE, HEUTE))!;
/** Eine Zeile der Tabelle als Objekt. */
const vertrag = (id: string): Record<string, unknown> => {
  const r = db.exec(`SELECT * FROM vertrag WHERE id = '${id}'`)[0];
  return Object.fromEntries(r.columns.map((c, i) => [c, r.values[0][i]]));
};
function buche(id: string, datum: string, betrag: number, vertragId: string | null, over: { ansehen?: number; wer?: string } = {}) {
  db.run(
    "INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle, notiz, zu_pruefen, vertrag_id, vertrag_herkunft) VALUES (?, ?, ?, 'konto-giro', 'Aufwand', 'manuell', ?, ?, ?, ?)",
    [id, datum, betrag, over.wer ?? `Name ${id}`, over.ansehen ?? 0, vertragId, vertragId ? "manuell" : null],
  );
}

describe("Dieselbe Zahl wie überall", () => {
  it("was noch abgeht: Stand, alte Liste, Monatsplan und Übersicht", async () => {
    const s = await dienste.vertragsstand(HEUTE);
    expect(s.offene.length).toBeGreaterThan(0);
    expect(s.offen).toBe(summe(s.offene, (p) => p.kosten));
    expect(s.abgegangen).toBe(summe(s.abgegangene, (p) => p.kosten));
    expect(-s.offen).toBe((await dienste.vertraege(HEUTE)).kennzahlen.nochBisMonatsende);
    expect((await dienste.monatsplan(HEUTE)).zeilen.find((z) => z.art === "vertraege")).toMatchObject({ gebucht: -s.abgegangen, erwartet: -s.offen });
    const kommt = (await dienste.kommtNoch({ ab: 0, anzahl: 25 }, HEUTE)).zeilen.filter((z) => z.datum <= "2026-06-30");
    for (const p of s.offene) expect(kommt.map((z) => [z.datum, z.betrag, z.ueberfaelligSeit])).toContainEqual([p.datum, -p.kosten, p.ueberfaelligSeit]);
  });

  it("eine Rate von 700 €, auf morgen gebucht: heute „geht noch ab“, morgen „schon abgegangen“, nie in beiden", async () => {
    const id = await dienste.vertragErstellen({ name: "Kesselmann", art: "ausgabe", betrag: 70000, rhythmus: "monatlich", naechste: "2026-06-16", kontoId: "konto-giro" }, HEUTE);
    const am = async (heute: string) => {
      const s = await dienste.vertragsstand(heute);
      const von = (liste: typeof s.offene) => liste.filter((p) => p.vertragId === id).map((p) => p.kosten);
      expect(-s.offen).toBe((await dienste.vertraege(heute)).kennzahlen.nochBisMonatsende);
      expect((await dienste.monatsplan(heute)).zeilen.find((z) => z.art === "vertraege")).toMatchObject({ gebucht: -s.abgegangen, erwartet: -s.offen });
      return { offen: von(s.offene), abgegangen: von(s.abgegangene), summe: s.offen + s.abgegangen, zeile: (await dienste.vertraege(heute)).zeilen.find((z) => z.vertrag.id === id)! };
    };
    const geplant = await am(HEUTE);
    const frei = (await dienste.kontostand("konto-giro", HEUTE)).konto!.frei;
    buche("rate", "2026-06-16", -70000, id);
    const heute = await am(HEUTE);
    expect(heute).toMatchObject({ offen: [70000], abgegangen: [], summe: geplant.summe, zeile: { letzteBuchung: null, offeneZahlung: { datum: "2026-06-16", betrag: -70000, gebucht: true } } });
    // Am Konto ist sie kein Abzug mehr, denn sie steckt schon im Kontostand: frei bleibt gleich.
    expect((await dienste.kontostand("konto-giro", HEUTE)).konto!.frei).toBe(frei);
    expect(await am("2026-06-16")).toMatchObject({ offen: [], abgegangen: [70000], zeile: { letzteBuchung: { datum: "2026-06-16" }, offeneZahlung: { datum: "2026-07-16" } } });
  });

  it("Jahr, Monat und Stand meinen dieselben Zahlungen", async () => {
    const [s, j] = [await dienste.vertragsstand(HEUTE), await dienste.vertragsjahr(2026, HEUTE)];
    expect(j.monate).toHaveLength(12);
    expect(j.monate[5]).toEqual({ monat: "2026-06", summe: s.offen + s.abgegangen, kommt: true });
    expect(j.summe).toBe(summe(j.monate, (m) => m.summe));
    for (const m of j.monate) expect(summe(await dienste.vertragsmonat(m.monat, HEUTE), (p) => p.kosten), m.monat).toBe(m.summe);
    // Vergangenes ist gebucht, Kommendes geplant.
    expect(j.monate.map((m) => !!m.kommt)).toEqual([false, false, false, false, false, true, true, true, true, true, true, true]);
    expect(j.schnitt).toBe(Math.round(j.summe / 12));
  });

  it("blättert bis zum ersten Jahr mit einer Zahlung, und dort zählt der Schnitt erst ab ihr", async () => {
    let j = await dienste.vertragsjahr(2027, HEUTE);
    expect([j.davor, j.danach]).toEqual([true, false]);
    while (j.davor) j = await dienste.vertragsjahr(j.jahr - 1, HEUTE);
    const erster = j.monate.findIndex((m) => m.summe > 0);
    expect(erster).toBeGreaterThan(0);
    expect(j.schnitt).toBe(Math.round(j.summe / (12 - erster)));
    for (const jahr of [2028, 1.5, Number.NaN]) await expect(dienste.vertragsjahr(jahr, HEUTE)).rejects.toThrow();
    await expect(dienste.vertragsmonat("2026-13", HEUTE)).rejects.toThrow();
  });

  it("letzte und nächste Buchung: Liste, Stand, Blatt und alte Oberfläche", async () => {
    const [alle, alt, s] = [await dienste.vertragsuebersicht(HEUTE), await dienste.vertraege(HEUTE), await dienste.vertragsstand(HEUTE)];
    expect(alle).toHaveLength(alt.zeilen.length);
    for (const z of alt.zeilen) {
      const v = alle.find((x) => x.id === z.vertrag.id)!;
      expect(v, v.name).toMatchObject({ betrag: z.regel!.betrag, rhythmus: z.regel!.rhythmus });
      expect(v.letzte).toBe(z.letzteBuchung?.datum);
      expect(v.naechste ?? null).toEqual(z.offeneZahlung);
      expect((await blatt(v.id)).naechste ?? null).toEqual(z.offeneZahlung);
    }
    for (const p of s.offene) expect(p.zuletzt).toBe(alle.find((v) => v.id === p.vertragId)!.letzte);
    for (const p of s.abgegangene) expect(p.wieder).toBe(alle.find((v) => v.id === p.vertragId)!.naechste?.datum);
    expect(alle.find((v) => v.art === "umbuchung")).toMatchObject({ id: "vertrag-sparrate", nach: expect.stringMatching(/./) });
  });

  it("ein Stand liest keine grosse Tabelle zweimal ganz", async () => {
    abfragen.length = 0;
    await dienste.vertragsstand(HEUTE);
    for (const tabelle of ["ist_buchung", "umsatz_roh"]) expect(abfragen.filter((q) => new RegExp(`FROM ${tabelle}\\b`).test(q) && !/WHERE/.test(q)).length, tabelle).toBeLessThanOrEqual(1);
  });
});

describe("Das Blatt", () => {
  it("trennt, was noch anzusehen ist, und blättert im Rest; die Erstattung fehlt im Verlauf", async () => {
    buche("neu", "2026-06-14", -4500, "vertrag-internet", { ansehen: 1 });
    buche("zurueck", "2026-06-13", 1200, "vertrag-internet");
    const b = await blatt("vertrag-internet");
    expect(b.ansehen).toMatchObject({ treffer: 1, zeilen: [{ id: "neu", betrag: -4500 }] });
    expect(b.uebrige.zeilen[0]).toMatchObject({ id: "zurueck", betrag: 1200 });
    const ids = new Set(b.uebrige.zeilen.map((z) => z.id));
    while (ids.size < b.uebrige.treffer) for (const z of (await dienste.vertragsblatt("vertrag-internet", { ab: ids.size, anzahl: 12 }, HEUTE))!.uebrige.zeilen) ids.add(z.id);
    expect(ids.size + 1).toBe((await dienste.vertraege(HEUTE)).zeilen.find((z) => z.vertrag.id === "vertrag-internet")!.zahlungen);
    expect(b.verlauf).toHaveLength(6);
    expect(b.verlauf[5]).toEqual({ id: "neu", datum: "2026-06-14", betrag: 4500 });
    expect(b).toMatchObject({ art: "ausgabe", betrag: 4500, imJahr: 54000, konto: { id: "konto-giro" } });
    expect(await dienste.vertragsblatt("gibt-es-nicht", SEITE, HEUTE)).toBeNull();
    await expect(dienste.vertragsblatt("vertrag-internet", { ab: 0, anzahl: 13 }, HEUTE)).rejects.toThrow();
  });

  it("ein Vertrag ohne Betrag (Altbestand) sagt es, statt eine Null zu zeigen", async () => {
    db.run("UPDATE vertrag SET betrag = NULL, rhythmus = NULL, erste_zahlung = NULL, charakter = NULL, konto_id = NULL WHERE id = 'vertrag-internet'");
    const b = await blatt("vertrag-internet");
    expect([b.betrag, b.rhythmus, b.naechste, b.imJahr]).toEqual([undefined, undefined, undefined, undefined]);
    await expect(dienste.vertragAendern("vertrag-internet", { kontoId: "konto-giro" }, HEUTE)).rejects.toThrow("betrag.groesserNull");
    await dienste.vertragAendern("vertrag-internet", { betrag: 4500, rhythmus: "monatlich", naechste: "2026-07-05", kontoId: "konto-giro" }, HEUTE);
    expect(await blatt("vertrag-internet")).toMatchObject({ betrag: 4500, art: "ausgabe", naechste: { datum: "2026-07-05" } });
  });
});

describe("Der Kündigungstermin ist eine Angabe, keine Frage", () => {
  it.each(["monatlich", "jaehrlich"])("naht er, steht er im Blatt und in der alten Oberfläche, und zu erledigen ist nichts (%s)", async (rhythmus) => {
    const anzahl = async () => [(await dienste.aufgaben({ ab: 0, anzahl: 1 })).anzahl, (await dienste.uebersichtsstand(HEUTE)).aufgaben];
    db.run("UPDATE vertrag SET kuendigungsfrist_monate = NULL, verlaengerung_monate = NULL, mindestlaufzeit_monate = NULL, rhythmus = ? WHERE id = 'vertrag-internet'", [rhythmus]);
    expect((await blatt("vertrag-internet")).kuendigung).toBeUndefined();
    const vorher = await anzahl();
    // Endet am 1. Oktober, zu kündigen bis 1. Juli.
    db.run("UPDATE vertrag SET beginn = '2024-10-01', mindestlaufzeit_monate = 24, verlaengerung_monate = 12, kuendigungsfrist_monate = 3 WHERE id = 'vertrag-internet'");
    expect((await dienste.vertraege(HEUTE)).zeilen.find((z) => z.vertrag.id === "vertrag-internet")!.kuendigungNaht).toBe(true);
    expect((await blatt("vertrag-internet")).kuendigung).toEqual({ kuendigenBis: "2026-07-01", endeDatum: "2026-10-01" });
    expect((await dienste.vertragsuebersicht(HEUTE)).find((v) => v.id === "vertrag-internet")!.kuendbar).toBe(true);
    expect(await anzahl()).toEqual(vorher);
  });
});

describe("Ändern: nur was genannt ist", () => {
  it.each([
    [{ name: "Halvern Nord" }, { anbieter: "Halvern Nord" }],
    [{ betrag: 4900 }, { betrag: -4900 }],
    [{ kategorieId: null }, { kategorie_id: null }],
    [{ kontoId: "konto-tagesgeld" }, { konto_id: "konto-tagesgeld" }],
    [{ ende: "2026-12-31" }, { ende: "2026-12-31" }],
    [{ kuendigung: { fristMonate: 1 } }, { kuendigungsfrist_monate: 1 }],
    [{ kuendigung: { verlaengerungMonate: null } }, { verlaengerung_monate: null }],
  ])("%o", async (aenderung, erwartet) => {
    const vorher = vertrag("vertrag-internet");
    await dienste.vertragAendern("vertrag-internet", aenderung, HEUTE);
    expect(vertrag("vertrag-internet")).toEqual({ ...vorher, ...erwartet });
  });

  it("wem er gehört, steht erst zur Wahl und auf dem Blatt, wenn es zwei Personen gibt", async () => {
    expect((await dienste.vertragswahl(HEUTE)).personen).toEqual([]);
    expect((await blatt("vertrag-internet")).inhaber).toBeUndefined();
    db.run("INSERT INTO person (id, name, rolle) VALUES ('person-2', 'Ostrander', 'erwachsen')");
    expect((await dienste.vertragswahl(HEUTE)).personen.map((p) => p.id).sort()).toEqual(["person-1", "person-2"]);
    const vorher = vertrag("vertrag-internet");
    await dienste.vertragAendern("vertrag-internet", { inhaberId: "person-2" }, HEUTE);
    expect(vertrag("vertrag-internet")).toEqual({ ...vorher, inhaber_id: "person-2" });
    expect(await blatt("vertrag-internet")).toMatchObject({ inhaber: "Ostrander", angaben: { inhaberId: "person-2" } });
    await dienste.vertragAendern("vertrag-internet", { inhaberId: null }, HEUTE);
    expect(vertrag("vertrag-internet").inhaber_id).toBeNull();
  });

  it("die Vertragsart bleibt, wie sie ist, auch wenn die Kündigung sich ändert", async () => {
    db.run("UPDATE vertrag SET art = 'dauervertrag' WHERE id = 'vertrag-internet'");
    await dienste.vertragAendern("vertrag-internet", { betrag: 4900, kuendigung: { fristMonate: 1, verlaengerungMonate: 12 } }, HEUTE);
    expect(vertrag("vertrag-internet")).toMatchObject({ art: "dauervertrag", kuendigungsfrist_monate: 1 });
  });

  it("ein anderer Tag verschiebt den Takt und lässt den Beginn, wo er war", async () => {
    const vorher = String(vertrag("vertrag-internet").erste_zahlung);
    await dienste.vertragAendern("vertrag-internet", { naechste: "2026-07-20" }, HEUTE);
    expect(vertrag("vertrag-internet").erste_zahlung).toBe(`${vorher.slice(0, 7)}-20`);
    expect((await blatt("vertrag-internet")).angaben.termin).toBe("2026-07-20");
    await dienste.vertragAendern("vertrag-internet", { rhythmus: "jaehrlich", naechste: "2026-09-01" }, HEUTE);
    expect(vertrag("vertrag-internet")).toMatchObject({ rhythmus: "jaehrlich", erste_zahlung: expect.stringMatching(/-09-01$/) });
  });

  it("nur ein anderer Turnus setzt den Tag des Wechsels, in beiden Oberflächen, und nichts sonst rührt ihn an", async () => {
    const alt = { anbieter: "Halvern", beginn: "2024-10-01", verlaengerung: "automatisch", betrag: 4900, charakter: "Aufwand" } as const;
    const tag = () => vertrag("vertrag-internet").turnus_seit;
    await dienste.vertragAendern("vertrag-internet", { rhythmus: "monatlich", naechste: "2026-07-20", betrag: 4900 }, HEUTE);
    await dienste.vertragAktualisieren("vertrag-internet", { ...alt, rhythmus: "monatlich" }, HEUTE);
    expect(tag()).toBeNull();
    await dienste.vertragAendern("vertrag-internet", { rhythmus: "jaehrlich", naechste: "2026-07-20" }, HEUTE);
    expect(tag()).toBe(HEUTE);
    await dienste.vertragAendern("vertrag-internet", { betrag: 5000, naechste: "2026-08-01" }, "2026-06-20");
    await dienste.vertragAktualisieren("vertrag-internet", { ...alt, rhythmus: "jaehrlich" }, "2026-06-21");
    expect(tag()).toBe(HEUTE);
    await dienste.vertragAktualisieren("vertrag-internet", { ...alt, rhythmus: "quartalsweise" }, "2026-06-22");
    expect(tag()).toBe("2026-06-22");
  });

  it("die letzte Monatsrate, am selben Tag umgestellt, bezahlt die erste Jahresrate nicht", async () => {
    const id = await dienste.vertragErstellen({ name: "Kesselmann", art: "ausgabe", betrag: 1000, rhythmus: "monatlich", naechste: "2026-06-15", kontoId: "konto-giro" }, HEUTE);
    buche("letzte", HEUTE, -1000, id);
    await dienste.vertragAendern(id, { rhythmus: "jaehrlich", naechste: "2026-07-01", betrag: 10000 }, HEUTE);
    expect((await blatt(id)).angaben.termin).toBe("2026-07-01");
    expect((await dienste.vertraege(HEUTE)).zeilen.find((z) => z.vertrag.id === id)!.offeneZahlung).toMatchObject({ datum: "2026-07-01", betrag: -10000 });
  });

  it("beenden und doch weiterlaufen lassen; die Buchungen bleiben", async () => {
    // Der Spielstand schreibt Zuordnungen direkt; gepflegt ist er erst nach dem Start.
    await dienste.appStarten();
    const { uebrige } = await blatt("vertrag-internet");
    await dienste.vertragAendern("vertrag-internet", { ende: "2026-06-14" }, HEUTE);
    const b = await blatt("vertrag-internet");
    expect(b).toMatchObject({ beendet: true, ende: "2026-06-14", uebrige: { treffer: uebrige.treffer } });
    expect([b.naechste, b.kuendigung]).toEqual([undefined, undefined]);
    const alle = await dienste.vertragsuebersicht(HEUTE);
    expect(alle[alle.length - 1]).toMatchObject({ id: "vertrag-internet", beendet: true });
    await dienste.vertragAendern("vertrag-internet", { ende: null }, HEUTE);
    expect((await blatt("vertrag-internet")).naechste).toBeDefined();
  });

  it.each([
    [{ name: "  " }, "name.fehlt"],
    [{ betrag: 0 }, "betrag.groesserNull"],
    [{ betrag: 10.5 }, "betrag.groesserNull"],
    [{ naechste: "2026-02-31" }, "datum.ungueltig"],
    [{ kontoId: "gibt-es-nicht" }, "konto.waehlen"],
    [{ kontoId: "konto-alt" }, "konto.waehlen"],
    [{ kategorieId: "gibt-es-nicht" }, "kategorie.waehlen"],
    [{ inhaberId: "gibt-es-nicht" }, "person.fehlt"],
    [{ ende: "2001-01-01" }, "ende.vorBeginn"],
    [{ kuendigung: { fristMonate: 1.5 } }, "vertrag.monate"],
    [{ kuendigung: { fristMonate: 6000 } }, "vertrag.monate"],
  ])("weist %o ab, und nichts ändert sich", async (aenderung, fehler) => {
    const vorher = vertrag("vertrag-internet");
    await expect(dienste.vertragAendern("vertrag-internet", aenderung, HEUTE)).rejects.toThrow(fehler);
    expect(vertrag("vertrag-internet")).toEqual(vorher);
  });

  it("eine Umbuchung bleibt eine, und ihre Konten sind verschieden", async () => {
    await expect(dienste.vertragAendern("vertrag-sparrate", { nachKontoId: "konto-giro" }, HEUTE)).rejects.toThrow("konten.verschieden");
    await dienste.vertragAendern("vertrag-sparrate", { betrag: 25000, kuendigung: { fristMonate: 1 } }, HEUTE);
    expect(vertrag("vertrag-sparrate")).toMatchObject({ betrag: -25000, art: "umbuchung", gegenkonto_id: "konto-tagesgeld" });
  });
});

describe("Ein neuer Vertrag", () => {
  const NEU: NeuerVertrag = { name: "Ohlert", art: "ausgabe", betrag: 1300, rhythmus: "monatlich", naechste: "2026-07-05", kontoId: "konto-giro" };

  it("ohne Angaben zur Kündigung hat er keinen Termin", async () => {
    const id = await dienste.vertragErstellen(NEU, HEUTE);
    expect(vertrag(id)).toMatchObject({ anbieter: "Ohlert", betrag: -1300, beginn: HEUTE, erste_zahlung: "2026-07-05", kuendigungsfrist_monate: null, verlaengerung_monate: null, art: "abo" });
    expect((await blatt(id)).kuendigung).toBeUndefined();
    expect(zeilen(`SELECT count(*) FROM vertrag_erkennung WHERE vertrag_id = '${id}'`)).toEqual([[1]]);
  });

  it("aus einem Vorschlag: Annahme und Vorschlag sagen dasselbe, und die bisherigen Zahlungen gehören gleich dazu", async () => {
    const [idee] = (await dienste.vertragsstand(HEUTE)).ideen;
    expect(idee).toBeDefined();
    const a = await dienste.vertragsannahme(idee.name, idee.schluessel, HEUTE);
    expect(a).toMatchObject({ art: idee.art, betrag: idee.betrag, rhythmus: idee.rhythmus });
    const id = await dienste.vertragErstellen(
      { name: idee.name, art: a.art!, betrag: a.betrag!, rhythmus: a.rhythmus!, naechste: a.naechste[a.rhythmus!], kontoId: a.kontoId!, kategorieId: a.kategorieId, vorschlag: idee.schluessel },
      HEUTE,
    );
    expect(vertrag(id)).toMatchObject({ beginn: idee.seit, erste_zahlung: idee.seit });
    expect((await blatt(id)).uebrige.treffer).toBeGreaterThan(2);
    expect((await dienste.vertragsstand(HEUTE)).ideen.map((i) => i.schluessel)).not.toContain(idee.schluessel);
  });

  it("nimmt aus einer einzelnen Zahlung Betrag und Tag, aber keinen Turnus", async () => {
    buche("einmal", "2026-06-03", -4711, null);
    const lauf = zeilen("SELECT id FROM import_lauf LIMIT 1")[0][0];
    db.run("INSERT INTO umsatz_roh (id, lauf_id, zahlung_id, buchungstag, betrag, waehrung, gegenpartei, verwendungszweck, roh_hash) VALUES ('u-einmal', ?, 'u-einmal', '2026-06-03', -4711, 'EUR', 'Quellmann GmbH', '', 'h-einmal')", [lauf]);
    db.run("INSERT INTO umsatz_verarbeitung (umsatz_id, zahlungskonto_id, status, istbuchung_id, geaendert_am) VALUES ('u-einmal', 'konto-giro', 'verbucht', 'einmal', '2026-06-04T00:00:00Z')");
    const a = await dienste.vertragsannahme("quellmann", null, HEUTE);
    expect(a).toEqual({ art: "ausgabe", betrag: 4711, kontoId: "konto-giro", naechste: { monatlich: "2026-07-03", quartalsweise: "2026-09-03", halbjaehrlich: "2026-12-03", jaehrlich: "2027-06-03" } });
    const id = await dienste.vertragErstellen({ ...NEU, name: "Quellmann", betrag: 4711, naechste: "2026-07-03" }, HEUTE);
    expect(vertrag(id)).toMatchObject({ beginn: "2026-06-03", erste_zahlung: "2026-06-03" });
    expect((await dienste.vertragsstand(HEUTE)).abgegangene.map((p) => p.id)).toContain("einmal");
  });

  it("ein unbekannter Name sagt nichts, ausser in einem Monat", async () => {
    expect(await dienste.vertragsannahme("Niemand", null, HEUTE)).toEqual({ naechste: { monatlich: "2026-07-15", quartalsweise: "2026-07-15", halbjaehrlich: "2026-07-15", jaehrlich: "2026-07-15" } });
    expect(await dienste.vertragsannahme("", null, HEUTE)).toHaveProperty("naechste");
  });

  it("eine Umbuchung hat zwei verschiedene Konten und keine Kategorie", async () => {
    const um = { ...NEU, name: "Polster", art: "umbuchung" } as const;
    await expect(dienste.vertragErstellen(um, HEUTE)).rejects.toThrow("konto.waehlen");
    await expect(dienste.vertragErstellen({ ...um, nachKontoId: "konto-giro" }, HEUTE)).rejects.toThrow("konten.verschieden");
    const id = await dienste.vertragErstellen({ ...um, nachKontoId: "konto-sparen" }, HEUTE);
    expect(vertrag(id)).toMatchObject({ art: "umbuchung", charakter: "Umschichtung", betrag: -1300, gegenkonto_id: "konto-sparen", kategorie_id: null });
  });

  it("denselben Namen gibt es nicht zweimal, ausser der erste ist beendet", async () => {
    await expect(dienste.vertragErstellen({ ...NEU, name: "halvern " }, HEUTE)).rejects.toThrow("vertrag.nameGibtEs");
    await dienste.vertragAendern("vertrag-internet", { ende: "2026-06-14" }, HEUTE);
    await dienste.vertragErstellen({ ...NEU, name: "Halvern" }, HEUTE);
    expect(zeilen("SELECT count(*) FROM vertrag WHERE anbieter = 'Halvern'")).toEqual([[2]]);
  });

  it.each([
    [{ name: " " }, "name.fehlt"],
    [{ betrag: -1300 }, "betrag.groesserNull"],
    [{ naechste: "" }, "datum.ungueltig"],
    [{ kontoId: "konto-alt" }, "konto.waehlen"],
    [{ kategorieId: "gibt-es-nicht" }, "kategorie.waehlen"],
    [{ rhythmus: "woechentlich" }, "Turnus"],
    [{ art: "sonst" }, "Art"],
  ])("weist %o ab, und nichts entsteht", async (over, fehler) => {
    const vorher = zeilen("SELECT count(*) FROM vertrag");
    await expect(dienste.vertragErstellen({ ...NEU, ...over } as NeuerVertrag, HEUTE)).rejects.toThrow(fehler);
    expect(zeilen("SELECT count(*) FROM vertrag")).toEqual(vorher);
  });

  it("schlägt das Konto vor, von dem die meisten Verträge abgehen", async () => {
    const w = await dienste.vertragswahl(HEUTE);
    expect(w.kontoId).toBe("konto-giro");
    expect(w.konten.map((k) => k.id)).not.toContain("konto-alt");
    expect(w.namen).toEqual(expect.arrayContaining((await dienste.vertragsstand(HEUTE)).ideen.map((i) => i.name)));
  });
});

describe("Woran die App die Buchungen erkennt", () => {
  const regel = async () => (await dienste.vertragsregel("vertrag-internet")).regel;

  it("geändert wird nur, was genannt ist, und null nimmt eine Grenze weg", async () => {
    const vorher = await regel();
    await dienste.vertragsregelAendern("vertrag-internet", { tagVon: 1, tagBis: 9 });
    expect(await regel()).toEqual({ ...vorher, tagVon: 1, tagBis: 9 });
    await dienste.vertragsregelAendern("vertrag-internet", { tagVon: null, tagBis: null, kontoId: null });
    expect(await regel()).toEqual({ ...vorher, kontoId: undefined });
  });

  it.each<[string, object, string]>([
    ["halbes Fenster", { monatVon: 3 }, "vertrag.fensterHalb"],
    ["verdrehte Spanne", { betragVon: 200, betragBis: 100 }, "vertrag.spanneVerdreht"],
    ["krummer Betrag", { betragVon: 1.5 }, "betrag.groesserNull"],
    ["kein Datum", { gueltigAb: "gestern" }, "datum.ungueltig"],
    ["fremdes Konto", { kontoId: "gibt-es-nicht" }, "konto.waehlen"],
    ["Tag 32", { tagVon: 1, tagBis: 32 }, "Tag"],
    ["unbekannte Art", { merkmale: [{ art: "farbe", muster: "x" }] }, "Art"],
  ])("weist ab: %s", async (_name, aenderung, code) => {
    const vorher = await regel();
    await expect(dienste.vertragsregelAendern("vertrag-internet", aenderung)).rejects.toThrow(code);
    expect(await regel()).toEqual(vorher);
  });

  it("eine Umbuchung hat keine Merkmale", async () => {
    const id = (await dienste.vertragsliste()).find((v) => v.zahlung?.charakter === "Umschichtung")!.id;
    await expect(dienste.vertragsregel(id)).rejects.toThrow();
  });
});
