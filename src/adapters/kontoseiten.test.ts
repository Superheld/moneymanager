// Die Seiten der Oberfläche gegen den erfundenen Spielstand: Übersicht, Konto (Stand,
// ein Monat, die nächsten Wochen), „Zu erledigen", eine Buchung — und das Abhaken.
//
// Zwei Zusicherungen stehen über allem:
//
// 1. **Was dasselbe meint, ist dieselbe Zahl**, egal welcher Aufruf sie liefert. Die Seiten
//    stehen nebeneinander; „frei" oben und „frei" im Konto dürfen sich nicht widersprechen.
// 2. **Ein Aufruf liest jede grosse Tabelle höchstens einmal ganz.** Auf dem Server liest die
//    Frage nach einem Schreiben kalt.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import { sqliteLedgerRepository } from "./persistence/sqliteLedgerRepository";
import { sqliteUmsatzRepository } from "./persistence/sqliteImportRepositories";
import type { Monatsfilter } from "../application/kontoseiten";
import { FachlicherFehler } from "../core";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

const STICHTAG = new Date(2026, 5, 15);
const HEUTE = "2026-06-15";
const MONAT = "2026-06";
const ALLES: Monatsfilter = { suche: "", art: "alle", waehrung: { code: "EUR", skala: 2 }, locale: "de-DE" };
const SEITE = { ab: 0, anzahl: 20 };

let SQL: SqlJsStatic;
let db: Database;
/** Jede Abfrage, die lief — für die Frage, wie oft eine Tabelle ganz gelesen wurde. */
let abfragen: string[];

beforeAll(async () => {
  const require = createRequire(import.meta.url);
  SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
});

beforeEach(() => {
  db = new SQL.Database();
  for (const m of MIGRATIONS) for (const sql of m.sql) db.run(sql);
  seedEinspielen(db, STICHTAG);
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
const wert = (sql: string): string => String(db.exec(sql)[0].values[0][0]);

/** Alle Zeilen eines Monats, über alle Seiten. */
async function ganzerMonat(kontoId: string, monat: string, filter = ALLES) {
  const erste = (await dienste.kontomonat(kontoId, monat, filter, SEITE, HEUTE))!;
  const zeilen = [...erste.zeilen];
  while (zeilen.length < erste.treffer) {
    zeilen.push(...(await dienste.kontomonat(kontoId, monat, filter, { ...SEITE, ab: zeilen.length }, HEUTE))!.zeilen);
  }
  return { ...erste, zeilen };
}

/** Dieselbe Zahlung ein zweites Mal gebucht, aus einem anderen Lauf. */
function doppeltBuchen(): void {
  const laeufe = db.exec("SELECT id FROM import_lauf ORDER BY id LIMIT 2")[0].values.map((z) => String(z[0]));
  ["a", "b"].forEach((n, i) => {
    db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle) VALUES (?, '2026-06-09', -4321, 'konto-giro', 'Aufwand', 'import')", [`zwei-${n}`]);
    db.run(
      `INSERT INTO umsatz_roh (id, lauf_id, zahlung_id, buchungstag, betrag, waehrung, gegenpartei, verwendungszweck, roh_hash)
       VALUES (?, ?, ?, '2026-06-09', -4321, 'EUR', 'Tielbeck', 'Probe', ?)`,
      [`u-zwei-${n}`, laeufe[i], `u-zwei-${n}`, `h-zwei-${n}`],
    );
    db.run(
      `INSERT INTO umsatz_verarbeitung (umsatz_id, zahlungskonto_id, status, istbuchung_id, geaendert_am)
       VALUES (?, 'konto-giro', 'verbucht', ?, '2026-06-09T00:00:00Z')`,
      [`u-zwei-${n}`, `zwei-${n}`],
    );
  });
}

/** Anfangsbestand und alles Gebuchte, ohne einen der Aufrufe. */
const gebuchterStand = (id: string) =>
  Number(db.exec("SELECT z.kontostand + coalesce((SELECT sum(betrag) FROM ist_buchung WHERE konto_id = z.id), 0) FROM zahlungskonto z WHERE z.id = ?", [id])[0].values[0][0]);

/** Jede Buchung, die das Blatt eines Budgets zeigt. */
async function budgetzeilen(id: string) {
  const erste = (await dienste.budgetblatt(id, { ab: 0, anzahl: 12 }, HEUTE))!;
  const zeilen = [...erste.ansehen.zeilen, ...erste.uebrige.zeilen];
  for (let ab = erste.uebrige.zeilen.length; ab < erste.uebrige.treffer; ) {
    const naechste = (await dienste.budgetblatt(id, { ab, anzahl: 12 }, HEUTE))!.uebrige.zeilen;
    zeilen.push(...naechste);
    ab += naechste.length;
  }
  return zeilen;
}

describe("Was dasselbe meint, ist dieselbe Zahl", () => {
  it("Stand und frei je Konto: Übersicht, Konto und was gebucht ist", async () => {
    const stand = await dienste.uebersichtsstand(HEUTE);
    expect(stand.konten.length).toBeGreaterThan(3);
    for (const k of stand.konten) {
      const { konto, bis } = await dienste.kontostand(k.id, HEUTE);
      expect({ stand: konto!.stand, frei: konto!.frei, depot: konto!.depot }, k.name).toEqual({ stand: k.stand, frei: k.frei, depot: k.depot });
      expect(bis).toBe(stand.bis);
      expect(k.stand).toBe(gebuchterStand(k.id));
      expect(konto!.frei).toBe(konto!.stand - summe(konto!.gruppen.flatMap((g) => g.posten), (p) => p.betrag) + konto!.unterwegs);
    }
    expect(stand.bis).toBe("2026-06-30");
  });

  it("offen je Budget: Übersicht, Bereich Budgets, Abzug am Konto und Blatt einer Buchung", async () => {
    const stand = await dienste.uebersichtsstand(HEUTE);
    const bereich = await dienste.budgetuebersicht(HEUTE);
    expect(stand.budgets.length).toBeGreaterThan(1);
    expect(stand.budgets.map((b) => [b.id, b.verbraucht, b.betrag, b.offen])).toEqual(
      bereich.staende.map((s) => [s.budget.id, s.verbraucht, s.rahmen, Math.max(0, s.rest)]),
    );
    const planung = await dienste.monatsplan(HEUTE);
    // Vorausdatiertes gilt am Budget schon als verbraucht, im Monat kommt es noch.
    const spaeter = async (id: string) => summe((await budgetzeilen(id)).filter((z) => z.datum > HEUTE && z.datum < "2026-07-01"), (z) => z.betrag);
    const monatlich = summe(await Promise.all(stand.budgets.map((b) => spaeter(b.id))), (x) => x);
    expect(monatlich).toBeLessThan(0);
    // Mit Übertrag kostet nur, was über den Stand hinausgeht.
    const ungedeckt = await Promise.all(bereich.uebertrag.map(async (u) => Math.max(await spaeter(u.budget.id), Math.min(0, u.rest))));
    expect(planung.zeilen.find((z) => z.art === "budgets")!.erwartet).toBe(-summe(stand.budgets, (b) => b.offen) + monatlich + summe(ungedeckt, (x) => x));

    const abzuege = new Map<string, number>();
    for (const k of stand.konten) {
      const { konto } = await dienste.kontostand(k.id, HEUTE);
      for (const p of konto!.gruppen.flatMap((g) => g.posten)) if (p.quelle === "budget") abzuege.set(p.id, p.betrag);
    }
    const gefuehrt = new Set(stand.konten.map((k) => k.id));
    const mitKonto = bereich.staende.filter((s) => s.budget.kontoId && gefuehrt.has(s.budget.kontoId)).map((s) => s.budget.id);
    expect(mitKonto.length).toBeGreaterThan(0);
    for (const b of stand.budgets) if (mitKonto.includes(b.id)) expect(abzuege.get(b.id) ?? 0, b.name).toBe(b.offen);

    // Und auf dem Blatt der Buchungen, die dagegen zählen — auch bei einem mit Übertrag.
    const uebertrag = bereich.uebertrag.map((u) => ({ id: u.budget.id, offen: Math.max(0, u.rest) }));
    let gesehen = 0;
    for (const { id, offen } of [...stand.budgets, ...uebertrag]) {
      const zeile = (await budgetzeilen(id)).find((z) => z.datum >= "2026-05-01");
      if (!zeile) continue;
      gesehen++;
      const blatt = await dienste.buchungsblatt(zeile.id, HEUTE);
      expect(blatt!.budgets).toContainEqual(expect.objectContaining({ id, offen }));
    }
    expect(gesehen).toBeGreaterThan(1);
  });

  it("offene Verträge: Planung des Monats, was noch kommt, Bereich Verträge und die Abzüge an den Konten", async () => {
    const stand = await dienste.uebersichtsstand(HEUTE);
    const offen = (await dienste.monatsplan(HEUTE)).zeilen.find((z) => z.art === "vertraege")!.erwartet;
    expect(offen).toBeLessThan(0);
    expect(offen).toBe((await dienste.vertraege(HEUTE)).kennzahlen.nochBisMonatsende);
    const alle = await dienste.kommtNoch({ ab: 0, anzahl: 25 }, HEUTE);
    const dieserMonat = alle.zeilen.slice(0, alle.monate[0].anzahl);
    expect(summe(dieserMonat.filter((z) => !z.buchungId && !z.nach && z.betrag < 0), (z) => z.betrag)).toBe(offen);
    let anKonten = 0;
    for (const k of stand.konten) {
      const { konto } = await dienste.kontostand(k.id, HEUTE);
      anKonten += konto!.gruppen.find((g) => g.art === "vertraege")?.summe ?? 0;
    }
    expect(anKonten).toBe(-offen);
  });

  it("was noch kommt: der erste Blick ist der Anfang der ganzen Liste, mit denselben Summen", async () => {
    db.run("INSERT INTO vormerkung (id, zahlungskonto_id, datum, betrag, waehrung, gegenpartei, erfasst_am) VALUES ('vm', 'konto-giro', '2026-06-16', -1234, 'EUR', 'Brokdorf', '2026-06-15')");
    const { kommt, bis } = await dienste.uebersichtsstand(HEUTE);
    const erste = await dienste.kommtNoch({ ab: 0, anzahl: 3 }, HEUTE);
    const rest = await dienste.kommtNoch({ ab: 3, anzahl: 25 }, HEUTE);
    const alle = [...erste.zeilen, ...rest.zeilen];
    expect(alle).toHaveLength(erste.treffer);
    expect(rest.monate).toEqual(erste.monate);
    const { zeilen, danach, ...summen } = kommt;
    expect(summen).toEqual(erste.monate[0]);
    expect(danach).toBe(erste.monate[1].anzahl);
    expect(zeilen).toEqual(alle.slice(0, 5));
    expect(kommt.bis).toBe(bis);
    const imMonat = alle.slice(0, kommt.anzahl);
    expect(imMonat.every((z) => z.datum <= bis)).toBe(true);
    expect(alle.slice(kommt.anzahl).every((z) => z.datum > bis)).toBe(true);
    // Der Spielstand trägt jede Art; sonst prüfte das hier weniger, als es sagt.
    expect(imMonat.some((z) => z.ueberfaelligSeit) && imMonat.some((z) => z.buchungId) && imMonat.some((z) => z.vorgemerkt) && imMonat.some((z) => z.nach)).toBe(true);
    const echt = imMonat.filter((z) => !z.nach);
    expect(kommt.abgaenge + kommt.eingaenge).toBe(summe(echt, (z) => z.betrag));
    await expect(dienste.kommtNoch({ ab: 0, anzahl: 26 }, HEUTE)).rejects.toThrow();
  });

  it("zuletzt gebucht: die jüngsten bis heute, wie sie auch in den Konten stehen", async () => {
    const { zuletzt, konten } = await dienste.uebersichtsstand(HEUTE);
    expect(zuletzt).toHaveLength(5);
    const jeKonto = await Promise.all(konten.map((k) => ganzerMonat(k.id, MONAT)));
    const bisHeute = jeKonto.flatMap((m) => m.zeilen).filter((z) => z.datum <= HEUTE);
    const jeId = new Map(bisHeute.map((z) => [z.id, z]));
    for (const z of zuletzt) expect(jeId.get(z.id)).toMatchObject({ datum: z.datum, name: z.name, betrag: z.nach ? expect.any(Number) : z.betrag });
    const juenger = bisHeute.filter((z) => z.datum > zuletzt[4].datum && !z.umbuchung).map((z) => z.id);
    expect(zuletzt.map((z) => z.id)).toEqual(expect.arrayContaining(juenger));
  });

  it("die Planung des Monats: Gebuchtes wie in den Monatskarten, am Ende gebucht plus erwartet", async () => {
    const planung = await dienste.monatsplan(HEUTE);
    expect(planung.bis).toBe("2026-06-30");
    expect(planung.uebrig.ende).toBe(summe(planung.zeilen, (z) => z.gebucht + z.erwartet));
    // Die Monatskarten und die Analyse zählen Vorausdatiertes mit. Ohne es sind es dieselben Zahlen.
    expect(planung.uebrig.gebucht).not.toBe((await dienste.uebersicht(HEUTE)).ergebnisse[0].ergebnis.ist);
    db.run("DELETE FROM ist_buchung WHERE datum > ?", [HEUTE]);
    expect(planung.uebrig.gebucht).toBe((await dienste.uebersicht(HEUTE)).ergebnisse[0].ergebnis.ist);
    const bisHeute = (await dienste.analysekosten("12", HEUTE)).monate.find((m) => m.laufend)!;
    const gebucht = (art: string) => planung.zeilen.find((z) => z.art === art)!.gebucht;
    expect([gebucht("einnahmen"), -gebucht("budgets"), -gebucht("ruecklagen"), -gebucht("vorsorge"), -gebucht("ungeplant")]).toEqual([
      bisHeute.einnahmen, bisHeute.kosten.laufend, bisHeute.kosten.abschreibungen, bisHeute.kosten.vorsorge, bisHeute.kosten.ungeplant,
    ]);
  });

  it("die Zahl der Aufgaben: Übersicht und Liste", async () => {
    doppeltBuchen();
    const liste = await dienste.aufgaben(SEITE);
    expect(liste.doppelte.treffer).toBeGreaterThan(0);
    expect(liste.anzahl).toBe(liste.buchungen.treffer + liste.doppelte.treffer + liste.entwuerfe);
    // Was eine Datei brachte, wartet auch: ohne es stünde „Alles erledigt" über unverbuchten Zeilen.
    expect(liste.entwuerfe).toBeGreaterThan(0);
    expect((await dienste.uebersichtsstand(HEUTE)).aufgaben).toBe(liste.anzahl);
  });

  it("die Wochen eines liquiden Kontos beginnen beim selben Stand wie der Ausblick der Analyse", async () => {
    // Dass auch die Wochen selbst gleich sind, prüft `application/geldwochensicht.test.ts`.
    const { start, wochen } = (await dienste.kontowochen("konto-giro", HEUTE))!;
    expect(wochen).toHaveLength(5);
    expect(wochen[0].von).toBe(HEUTE);
    expect(start).toBe((await dienste.geldausblick("konto-giro", HEUTE)).wochen[0].anfang);
  });
});

describe("kontostand", () => {
  it("nennt ohne Kennung das erste Konto und trägt die Auswahl aller, stillgelegte zuletzt", async () => {
    const sicht = await dienste.kontostand(null, HEUTE);
    expect(sicht.konto!.id).toBe(sicht.konten[0].id);
    expect(sicht.konten).toHaveLength(Number(wert("SELECT count(*) FROM zahlungskonto")));
    expect(sicht.konten[sicht.konten.length - 1]).toEqual({ id: "konto-alt", name: "Altes Girokonto", stillgelegt: true });
  });

  it("zeigt ein stillgelegtes Konto mit Stand und ohne frei; ein unbekanntes gar nicht", async () => {
    const alt = (await dienste.kontostand("konto-alt", HEUTE)).konto!;
    expect(alt).toMatchObject({ stand: gebuchterStand("konto-alt"), frei: null, gruppen: [], erwartet: [] });
    const fehlt = await dienste.kontostand("gibt-es-nicht", HEUTE);
    expect(fehlt.konto).toBeNull();
    expect(fehlt.konten.length).toBeGreaterThan(0);
  });
});

describe("Ein Depot", () => {
  it("zeigt an Übersicht und Konto den Wert laut Bank, nicht den gebuchten Stand", async () => {
    db.run("INSERT INTO bankkonto_zuordnung (zugang_id, schluessel, zahlungskonto_id) SELECT zugang_id, schluessel, 'konto-depot' FROM depot WHERE id = 'depot-1'");
    const [stichtag, betrag] = db.exec("SELECT stichtag, gesamtwert FROM depotwert WHERE depot_id = 'depot-1' ORDER BY stichtag DESC LIMIT 1")[0].values[0];
    const depot = { wert: Number(betrag), stichtag: String(stichtag) };
    expect((await dienste.kontostand("konto-depot", HEUTE)).konto!.depot).toEqual(depot);
    expect((await dienste.uebersichtsstand(HEUTE)).konten.find((k) => k.id === "konto-depot")!.depot).toEqual(depot);
  });
});

describe("kontomonat", () => {
  it("Anfang plus alle Buchungen ergibt das Ende, und das ist der Anfang des nächsten — jedes Konto, jeder Monat", async () => {
    for (const { id } of (await dienste.kontostand(null, HEUTE)).konten) {
      let monat = MONAT;
      let danach: number | undefined;
      for (;;) {
        const m = await ganzerMonat(id, monat);
        expect(m.anfang + summe(m.zeilen, (z) => z.betrag), `${id} ${monat}`).toBe(m.ende);
        if (danach !== undefined) expect(m.ende).toBe(danach);
        danach = m.anfang;
        if (!m.davor) break;
        const [j, n] = monat.split("-").map(Number);
        monat = n === 1 ? `${j - 1}-12` : `${j}-${String(n - 1).padStart(2, "0")}`;
      }
    }
  }, 60_000);

  it("endet im laufenden Monat beim Stand von heute", async () => {
    const m = (await dienste.kontomonat("konto-giro", MONAT, ALLES, SEITE, HEUTE))!;
    expect(m).toMatchObject({ laufend: true, davor: true, danach: false });
    expect(m.ende).toBe((await dienste.kontostand("konto-giro", HEUTE)).konto!.stand);
    expect((await dienste.kontomonat("konto-giro", "2026-05", ALLES, SEITE, HEUTE))!).toMatchObject({ laufend: false, danach: true });
  });

  it("eine schon gebuchte Zeile im nächsten Monat lässt sich erreichen und steckt nicht im Ende von diesem", async () => {
    const vorher = (await dienste.kontomonat("konto-giro", MONAT, ALLES, SEITE, HEUTE))!;
    db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle) VALUES ('voraus', '2026-07-01', -700, 'konto-giro', 'Aufwand', 'manuell')");
    expect(await dienste.kontomonat("konto-giro", MONAT, ALLES, SEITE, HEUTE)).toEqual({ ...vorher, danach: true });
    expect(await dienste.kontomonat("konto-giro", "2026-07", ALLES, SEITE, HEUTE)).toMatchObject({
      anfang: vorher.ende, ende: vorher.ende - 700, danach: false, gebucht: 1,
    });
  });

  it("Filter und Suche wählen aus dem Monat und lassen Anfang und Ende stehen", async () => {
    const alles = await ganzerMonat("konto-giro", "2026-05");
    const buchungen = await sqliteLedgerRepository.alle();
    expect(alles.treffer).toBe(alles.gebucht);
    let gezaehlt = 0;
    const suchwort = alles.zeilen.find((z) => z.name)!.name.split(" ")[0];
    const faelle: Partial<Monatsfilter>[] = [{ art: "ausgaben" }, { art: "einnahmen" }, { art: "umbuchung" }, { suche: suchwort }];
    for (const filter of faelle) {
      const m = await ganzerMonat("konto-giro", "2026-05", { ...ALLES, ...filter });
      expect([m.anfang, m.ende, m.gebucht]).toEqual([alles.anfang, alles.ende, alles.gebucht]);
      expect(m.treffer).toBeGreaterThan(0);
      const umbuchungen = new Set(buchungen.filter((b) => b.gegenkontoId).map((b) => b.id));
      const erwartet = alles.zeilen.filter((z) =>
        filter.suche ? m.zeilen.some((x) => x.id === z.id)
          : filter.art === "umbuchung" ? umbuchungen.has(z.id)
          : !umbuchungen.has(z.id) && (filter.art === "ausgaben" ? z.betrag < 0 : z.betrag > 0));
      expect(m.zeilen).toEqual(erwartet);
      if (filter.suche) expect(m.zeilen.map((z) => z.id)).toEqual(expect.arrayContaining(alles.zeilen.filter((z) => z.name.includes(suchwort)).map((z) => z.id)));
      if (filter.art) gezaehlt += m.treffer;
    }
    expect(gezaehlt).toBe(alles.gebucht);
  });

  it("trägt je Zeile den Marker und die fehlende Kategorie", async () => {
    const m = await ganzerMonat("konto-giro", MONAT);
    expect(m.zeilen.find((z) => z.name === "Kolbeck")).toEqual({
      id: expect.any(String), datum: "2026-06-03", name: "Kolbeck", betrag: -8790, kategorie: null, ansehen: true,
    });
  });

  it("lehnt einen falschen Monat und eine zu grosse Seite ab; ein unbekanntes Konto gibt es nicht", async () => {
    await expect(dienste.kontomonat("konto-giro", "2026-13", ALLES, SEITE, HEUTE)).rejects.toThrow();
    await expect(dienste.kontomonat("konto-giro", MONAT, ALLES, { ab: 0, anzahl: 26 }, HEUTE)).rejects.toThrow();
    expect(await dienste.kontomonat("gibt-es-nicht", MONAT, ALLES, SEITE, HEUTE)).toBeNull();
  });
});

describe("kontosuche", () => {
  const alleFunde = async (id: string, filter: Monatsfilter) => {
    const erste = (await dienste.kontosuche(id, filter, SEITE))!;
    const zeilen = [...erste.zeilen];
    while (zeilen.length < erste.treffer) zeilen.push(...(await dienste.kontosuche(id, filter, { ...SEITE, ab: zeilen.length }))!.zeilen);
    return { ...erste, zeilen };
  };

  it("findet in allen Monaten dieselben Buchungen wie jeder Monat für sich, neueste zuerst", async () => {
    const alleMonate = db.exec("SELECT DISTINCT substr(datum, 1, 7) FROM ist_buchung WHERE konto_id = 'konto-giro' ORDER BY 1 DESC")[0].values.map((z) => String(z[0]));
    for (const filter of [{ suche: "Kolbeck" }, { suche: "e", art: "einnahmen" }, { suche: "12,99" }, { suche: "gibtesnicht" }] as Partial<Monatsfilter>[]) {
      const f = await alleFunde("konto-giro", { ...ALLES, ...filter });
      const einzeln = [];
      for (const m of alleMonate) einzeln.push(...(await ganzerMonat("konto-giro", m, { ...ALLES, ...filter })).zeilen);
      expect(f.zeilen.map((z) => [z.id, z.name, z.betrag]), filter.suche).toEqual(einzeln.map((z) => [z.id, z.name, z.betrag]));
      expect(f.treffer).toBe(einzeln.length);
    }
    const monate = (await alleFunde("konto-giro", { ...ALLES, suche: "e" })).zeilen.map((z) => z.datum.slice(0, 7));
    expect(new Set(monate).size).toBeGreaterThan(3);
  });

  it("liest nur dieses Konto, trägt keinen Stand und keine zu grosse Seite", async () => {
    abfragen = [];
    const f = (await dienste.kontosuche("konto-giro", { ...ALLES, suche: "e" }, SEITE))!;
    expect(Object.keys(f).sort()).toEqual(["ab", "kontoId", "treffer", "zeilen"]);
    expect(abfragen.filter((sql) => /FROM ist_buchung\b/.test(sql) && !/WHERE/.test(sql))).toEqual([]);
    await expect(dienste.kontosuche("konto-giro", ALLES, { ab: 0, anzahl: 26 })).rejects.toThrow();
    expect(await dienste.kontosuche("gibt-es-nicht", ALLES, SEITE)).toBeNull();
  });
});

describe("kontolaeufe und kontolauf", () => {
  const lauf = (id: string, zeitpunkt: string, quelle: string, konto: string | null, abgeschnitten = 0) =>
    db.run("INSERT INTO import_lauf (id, quelle, zeitpunkt, dateiname, eingelesen, neu, duplikate, zahlungskonto_id, abgeschnitten) VALUES (?, ?, ?, ?, 0, 0, 0, ?, ?)", [id, quelle, zeitpunkt, quelle === "fints" ? null : "probe.xlsx", konto, abgeschnitten]);
  const zeile = (id: string, laufId: string, status: string, istId: string | null) => {
    db.run("INSERT INTO umsatz_roh (id, lauf_id, zahlung_id, buchungstag, betrag, waehrung, gegenpartei, verwendungszweck, roh_hash) VALUES (?, ?, ?, '2026-06-08', -500, 'EUR', 'Ohlert', 'Probe', ?)", [id, laufId, id, `h-${id}`]);
    db.run("INSERT INTO umsatz_verarbeitung (umsatz_id, zahlungskonto_id, status, istbuchung_id, geaendert_am) VALUES (?, 'konto-giro', ?, ?, '2026-06-09T00:00:00Z')", [id, status, istId]);
  };

  it("nennt jeden Lauf mit dem, was er diesem Konto Neues brachte, und auch den ohne Neues", async () => {
    lauf("leer", "2026-07-14T08:00:00Z", "fints", "konto-giro", 1);
    lauf("anderes", "2026-07-14T09:00:00Z", "fints", "konto-sparen");
    lauf("datei", "2026-07-13T08:00:00Z", "finanzguru", null);
    db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle) VALUES ('steht', '2026-06-08', -500, 'konto-giro', 'Aufwand', 'import')");
    zeile("a", "datei", "verbucht", "steht");
    zeile("b", "datei", "verbucht", "weg");
    zeile("c", "datei", "neu", null);
    zeile("d", "datei", "verworfen", null);
    zeile("e", "datei", "duplikat", null);
    const { zeilen, treffer } = await dienste.kontolaeufe("konto-giro", { ab: 0, anzahl: 25 });
    expect(zeilen[0]).toEqual({ id: "leer", zeitpunkt: "2026-07-14T08:00:00Z", vonDerBank: true, neue: 0, ohneBuchung: 0, gekappt: true });
    expect(zeilen[1]).toEqual({ id: "datei", zeitpunkt: "2026-07-13T08:00:00Z", vonDerBank: false, datei: "probe.xlsx", neue: 5, ohneBuchung: 4 });
    expect(zeilen.map((l) => l.id)).not.toContain("anderes");
    expect(treffer).toBe(zeilen.length);

    const inhalt = (await dienste.kontolauf("konto-giro", "datei", { ab: 0, anzahl: 25 }))!;
    expect(Object.fromEntries(inhalt.zeilen.map((z) => [z.id, z.stand]))).toEqual({ a: "gebucht", b: "geloescht", c: "offen", d: "weggelegt", e: "doppelt" });
    expect(inhalt.zeilen.filter((z) => z.istId).map((z) => z.istId)).toEqual(["steht"]);
    expect(await dienste.kontolauf("gibt-es-nicht", "datei", { ab: 0, anzahl: 25 })).toBeNull();
    await expect(dienste.kontolaeufe("konto-giro", { ab: 0, anzahl: 26 })).rejects.toThrow();
  });
});

describe("kontowochen", () => {
  it("rechnet auch ein Konto, das nicht liquide ist, und keines, das niemand mehr führt", async () => {
    expect((await dienste.kontowochen("konto-tagesgeld", HEUTE))!.wochen).toHaveLength(5);
    expect(await dienste.kontowochen("konto-alt", HEUTE)).toBeNull();
    expect(await dienste.kontowochen("gibt-es-nicht", HEUTE)).toBeNull();
  });
});

describe("aufgaben", () => {
  it("nennt die Buchungen zum Ansehen über alle Konten, seitenweise", async () => {
    const { buchungen } = await dienste.aufgaben(SEITE);
    const markiert = (await sqliteLedgerRepository.alle()).filter((b) => b.zuPruefen);
    expect(buchungen.treffer).toBe(markiert.length);
    expect(new Set(buchungen.zeilen.map((z) => z.id))).toEqual(new Set(markiert.map((b) => b.id)));
    expect(new Set(buchungen.zeilen.map((z) => z.kontoName)).size).toBeGreaterThan(1);
    expect(buchungen.zeilen.map((z) => z.datum)).toEqual(buchungen.zeilen.map((z) => z.datum).sort().reverse());
    const zweite = await dienste.aufgaben({ ab: 1, anzahl: 1 });
    expect(zweite.buchungen).toEqual({ treffer: buchungen.treffer, ab: 1, zeilen: [buchungen.zeilen[1]] });
    await expect(dienste.aufgaben({ ab: 0, anzahl: 21 })).rejects.toThrow();
  });

  it("nennt ein Paar einmal, und nach der Freigabe nicht mehr", async () => {
    const vorher = (await dienste.aufgaben(SEITE)).doppelte.treffer;
    doppeltBuchen();
    const { doppelte } = await dienste.aufgaben(SEITE);
    expect(doppelte.treffer).toBe(vorher + 1);
    const [a, b] = doppelte.paare.find((p) => p.zeilen[0].id === "zwei-a")!.zeilen;
    expect(a).toMatchObject({ umsatzId: "u-zwei-a", name: "Tielbeck", betrag: -4321, kontoId: "konto-giro" });
    expect(b).toMatchObject({ id: "zwei-b", umsatzId: "u-zwei-b" });
    await dienste.dublettenFreigeben(a.umsatzId, b.umsatzId);
    expect((await dienste.aufgaben(SEITE)).doppelte.treffer).toBe(vorher);
  });
});

describe("buchungenAbhaken", () => {
  const offene = async () => (await dienste.aufgaben(SEITE)).buchungen.zeilen.map((z) => z.id);
  const journal = () => Number(wert("SELECT COUNT(*) FROM buchung_journal"));

  it("nimmt den Marker von allen und ändert sonst nichts — wie das Abhaken einer einzelnen", async () => {
    const ids = await offene();
    expect(ids.length).toBeGreaterThan(1);
    const vorher = await sqliteLedgerRepository.nachIds(ids);
    const eintraege = journal();
    // Schon abgehakt oder doppelt genannt ist kein Fehler.
    await dienste.pruefmarkerSetzen(ids[0], false);
    await dienste.buchungenAbhaken([...ids, ids[1]]);
    expect(await offene()).toEqual([]);
    expect(await sqliteLedgerRepository.nachIds(ids)).toEqual(vorher.map((b) => ({ ...b, zuPruefen: undefined })));
    expect(journal() - eintraege, "je Buchung ein Eintrag").toBe(ids.length);
    await dienste.buchungenAbhaken(ids);
    expect(journal() - eintraege).toBe(ids.length);
  });

  it("schreibt nichts, wenn eine Kennung unbekannt ist", async () => {
    const ids = await offene();
    await expect(dienste.buchungenAbhaken([...ids, "gibt-es-nicht"])).rejects.toThrow(FachlicherFehler);
    expect(await offene()).toEqual(ids);
  });

  it("schreibt keine, wenn das Schreiben einer scheitert", async () => {
    const ids = await offene();
    const letzte = (await sqliteLedgerRepository.nachIds(ids))[ids.length - 1].id;
    db.run(`CREATE TRIGGER stopp BEFORE UPDATE ON ist_buchung WHEN NEW.id = '${letzte}' BEGIN SELECT RAISE(ABORT, 'Probe'); END`);
    await expect(dienste.buchungenAbhaken(ids)).rejects.toThrow();
    db.run("DROP TRIGGER stopp");
    expect(await offene()).toEqual(ids);
  });
});

describe("kategorieSetzen", () => {
  const zeile = async (id: string) => (await sqliteLedgerRepository.nachIds([id]))[0];
  const offene = async () => (await dienste.aufgaben(SEITE)).buchungen.zeilen.map((z) => z.id);
  const journal = () => Number(wert("SELECT COUNT(*) FROM buchung_journal"));

  it("ordnet zu und hakt ab, sonst nichts", async () => {
    const ids = await offene();
    const vorher = await sqliteLedgerRepository.nachIds(ids);
    // Auch ein Zufluss zählt danach als Ausgabe, die zurückkam: die Kategorie sagt es.
    const erwartet = vorher.map((b) => ({ ...b, zuPruefen: undefined, kategorieId: "kat-steuern", kategorieHerkunft: "manuell", charakter: "Aufwand" }));
    const eintraege = journal();

    await dienste.kategorieSetzen([...ids, ids[0]], "kat-steuern");
    const nachher = await sqliteLedgerRepository.nachIds(ids);
    expect(nachher).toEqual(erwartet);
    expect(nachher[0]).toMatchObject({ kategorieId: "kat-steuern", kategorieHerkunft: "manuell" });
    expect(journal() - eintraege, "je Buchung ein Eintrag").toBe(ids.length);
    // Noch einmal dasselbe schreibt nichts.
    await dienste.kategorieSetzen(ids, "kat-steuern");
    expect(journal() - eintraege).toBe(ids.length);
  });

  it("nimmt die Kategorie auf ausdrücklichen Wunsch weg, und der Charakter folgt der neuen", async () => {
    const [id] = await offene();
    const davor = await zeile(id);
    await dienste.kategorieSetzen([id], null);
    expect(await zeile(id)).toEqual({ ...davor, kategorieId: undefined, kategorieHerkunft: davor.kategorieId ? "manuell" : davor.kategorieHerkunft, zuPruefen: undefined });
    const ertrag = (await dienste.kategorienliste()).find((k) => k.defaultCharakter === "Ertrag")!;
    await dienste.kategorieSetzen([id], ertrag.id);
    expect((await zeile(id)).charakter).toBe("Ertrag");
  });

  it("schreibt nichts bei unbekannter Buchung, unbekannter Kategorie, einer Umbuchung oder einem Fehler mittendrin", async () => {
    const ids = await offene();
    const bein = wert("SELECT id FROM ist_buchung WHERE transfer_id IS NOT NULL LIMIT 1");
    await expect(dienste.kategorieSetzen([...ids, "gibt-es-nicht"], "kat-steuern")).rejects.toThrow("buchung.fehlt");
    await expect(dienste.kategorieSetzen(ids, "gibt-es-nicht")).rejects.toThrow("kategorie.waehlen");
    await expect(dienste.kategorieSetzen([...ids, bein], "kat-steuern")).rejects.toThrow("kategorie.umbuchung");
    const letzte = (await sqliteLedgerRepository.nachIds(ids))[ids.length - 1].id;
    db.run(`CREATE TRIGGER stopp BEFORE UPDATE ON ist_buchung WHEN NEW.id = '${letzte}' BEGIN SELECT RAISE(ABORT, 'Probe'); END`);
    await expect(dienste.kategorieSetzen(ids, "kat-steuern")).rejects.toThrow();
    db.run("DROP TRIGGER stopp");
    expect(await offene()).toEqual(ids);
  });
});

describe("buchungsblatt", () => {
  it("nennt Vertrag und höchstens fünf weitere vom selben Empfänger, die jüngsten zuerst", async () => {
    const id = wert("SELECT id FROM ist_buchung WHERE vertrag_id = 'vertrag-miete' ORDER BY datum DESC LIMIT 1");
    const blatt = (await dienste.buchungsblatt(id, HEUTE))!;
    expect(blatt).toMatchObject({ id, kontoId: "konto-giro", vertrag: { id: "vertrag-miete" }, budgets: [] });
    expect(blatt.kontoName).not.toBe("");
    expect(blatt.weitere).toHaveLength(5);
    const empfaenger = (await sqliteUmsatzRepository.zuBuchungen([id]))[0].gegenpartei;
    const erwartet = (await sqliteUmsatzRepository.alle())
      .filter((u) => u.istbuchungId && u.istbuchungId !== id && u.gegenpartei === empfaenger)
      .map((u) => u.istbuchungId!)
      .reverse()
      .slice(0, 5);
    expect(blatt.weitere.map((w) => w.id)).toEqual(erwartet);
  });

  it("nennt die Teile einer aufgeteilten und das andere Konto einer Umbuchung", async () => {
    const blatt = (await dienste.buchungsblatt(wert("SELECT istbuchung_id FROM ist_buchung_aufteilung WHERE id = 'teil-2'"), HEUTE))!;
    expect(blatt.aufgeteilt).toBe(true);
    expect(summe(blatt.teile!, (t) => t.betrag)).toBe(blatt.betrag);
    const bein = wert("SELECT id FROM ist_buchung WHERE gegenkonto_id = 'konto-tagesgeld' LIMIT 1");
    expect(await dienste.buchungsblatt(bein, HEUTE)).toMatchObject({
      umbuchung: true, gegenkonto: { id: "konto-tagesgeld", name: "Ruecklage" }, budgets: [],
    });
    expect(await dienste.buchungsblatt("gibt-es-nicht", HEUTE)).toBeNull();
  });
});

describe("Jeder Aufruf liest jede grosse Tabelle höchstens einmal ganz", () => {
  const ganz = (tabelle: "ist_buchung" | "umsatz_roh") =>
    abfragen.filter((s) => new RegExp(`FROM ${tabelle}\\b`).test(s) && !/\bWHERE\b/.test(s)).length;

  it.each<[string, () => Promise<unknown>, number, number]>([
    ["uebersichtsstand", () => dienste.uebersichtsstand(HEUTE), 1, 1],
    ["kommtNoch", () => dienste.kommtNoch(SEITE, HEUTE), 1, 0],
    ["monatsplan", () => dienste.monatsplan(HEUTE), 1, 0],
    ["kontostand", () => dienste.kontostand("konto-giro", HEUTE), 1, 0],
    ["kontomonat", () => dienste.kontomonat("konto-giro", MONAT, ALLES, SEITE, HEUTE), 0, 0],
    ["kontowochen", () => dienste.kontowochen("konto-giro", HEUTE), 1, 0],
    ["ausgabenmonat", () => dienste.ausgabenmonat(MONAT, HEUTE), 1, 0],
    ["ausgabenblatt", () => dienste.ausgabenblatt("kat-lebensmittel", MONAT, SEITE, HEUTE), 1, 0],
    ["ausgabenverlauf", () => dienste.ausgabenverlauf("12", HEUTE), 1, 0],
    ["geldausblick", () => dienste.geldausblick(null, HEUTE), 1, 0],
    ["aufgaben", () => dienste.aufgaben(SEITE), 1, 1],
  ])("%s", async (_name, aufruf, buchungen, belege) => {
    await aufruf();
    expect([ganz("ist_buchung"), ganz("umsatz_roh")]).toEqual([buchungen, belege]);
  });

  it("buchungsblatt — und für eine Vertragszahlung liest es das Ledger gar nicht ganz", async () => {
    await dienste.buchungsblatt(wert("SELECT id FROM ist_buchung WHERE vertrag_id IS NULL AND charakter = 'Aufwand' LIMIT 1"), HEUTE);
    expect([ganz("ist_buchung"), ganz("umsatz_roh")]).toEqual([1, 0]);
    abfragen = [];
    await dienste.buchungsblatt(wert("SELECT id FROM ist_buchung WHERE vertrag_id IS NOT NULL LIMIT 1"), HEUTE);
    expect([ganz("ist_buchung"), ganz("umsatz_roh")]).toEqual([0, 0]);
  });
});
