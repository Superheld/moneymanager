// Die Analyse fragt je Register nach — seit 2026-12-07 liefert jeder Aufruf das Ergebnis
// eines Registers (`analyseverlauf`, `analysebefunde`, `depotentwicklung` …). Bis dahin kam
// mit `analyse` die ganze Analysebasis, und die Oberfläche rechnete jedes Register selbst;
// mit `depots` kam die ganze Wertreihe jedes Depots.
//
// Zwei Zusicherungen, gegen den erfundenen Spielstand — wie `schlankeSichten.test.ts` und
// `kontoauszugSeiten.test.ts`:
//
// 1. **Dasselbe wie vorher.** Die Referenz lädt die Basis so, wie `analyse` sie lieferte
//    (`analyseLaden` über dieselben Repositories), und rechnet daraus jedes Register so, wie
//    die Oberfläche es tat — mit denselben reinen Funktionen und derselben Projektion
//    (Kennzahlen des Verlaufs, die Liste unter einer Kategorie bei höchstens fünfzig
//    Zeilen, die Ausreisser bei sechzig mit dem Namen ihres Kontos, die Buchungen unter
//    „Ungeplant"). Für mehrere Zeiträume und Auswahlen.
// 2. **Die Depots tragen keine Wertreihe mehr**, und die Entwicklung je Zeitraum nur die
//    Stände im Fenster.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type SqlJsStatic } from "sql.js";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import { sqliteLedgerRepository } from "./persistence/sqliteLedgerRepository";
import { sqliteKategorieRepository, sqliteZahlungskontoRepository } from "./persistence/sqliteStammdatenRepositories";
import { sqliteUmsatzRepository } from "./persistence/sqliteImportRepositories";
import { sqliteVertragszuordnungRepository, sqliteVertragserkennungRepository } from "./persistence/sqliteVertragZuordnungRepositories";
import { sqliteVertragRepository } from "./persistence/sqliteVertragRepository";
import { sqliteBudgetRepository } from "./persistence/sqliteBudgetRepository";
import { sqliteZahlungsregelRepository } from "./persistence/sqliteZahlungsregelRepository";
import { sqliteRuecklagenRepository } from "./persistence/sqliteRuecklagenRepository";
import { sqliteRuecklagenzuordnungRepository } from "./persistence/sqliteRuecklagenzuordnungRepository";
import { sqliteVormerkungRepository } from "./persistence/sqliteVormerkungRepository";
import { sqliteDepotRepository } from "./persistence/sqliteDepotRepository";
import { sqliteVermoegenRepository } from "./persistence/sqliteVermoegenRepository";
import { sqliteVorsorgeRepository } from "./persistence/sqliteVorsorgeRepository";
import { sqliteKontozuordnungRepository } from "./persistence/sqliteBankzugangRepositories";
import { einordnen, einordnungskontext, ungeplantNachKategorie, type Charakter } from "../core";
import {
  analyseAufschluesselung,
  analyseAusblick,
  analyseBefunde,
  analyseBericht,
  analyseBuchungen,
  analyseFenster,
  analyseFensterTaggenau,
  analyseGruppen,
  analyseKategorienreihen,
  analyseKostenverlauf,
  analyseLaden,
  analyseLiquiditaet,
  analysePlanrechnung,
  analyseReichweite,
  analyseVerlauf,
  type Analysebasis,
  type Zeitraum,
} from "../application/analysesichten";
import { buchungszeile, type Buchungszeile } from "../application/buchung/buchungszeile";
import { depotsichtenLaden, depotEntwicklung } from "../application/depot/depotsichten";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

/** Fester Stichtag, wie im Wächter über den Spielstand (`seed.test.ts`). */
const STICHTAG = new Date(2026, 5, 15);
const HEUTE = "2026-06-15";
const ZEITRAEUME: readonly Zeitraum[] = ["12", "24", "jahr", "alles"];
const SEITEN: readonly Charakter[] = ["Aufwand", "Ertrag", "Umschichtung"];

/** Die Basis, wie `analyse` sie bis 2026-12-07 an die Oberfläche gab — über dieselben Repositories. */
function alteBasis(): Promise<Analysebasis> {
  const vermoegensbestand = {
    vermoegenRepo: sqliteVermoegenRepository,
    vertragRepo: sqliteVertragRepository,
    kontoRepo: sqliteZahlungskontoRepository,
    ledger: sqliteLedgerRepository,
    depotRepo: sqliteDepotRepository,
    kontozuordnungen: () => sqliteKontozuordnungRepository.alle(),
  };
  return analyseLaden({
    ledger: sqliteLedgerRepository,
    kontoRepo: sqliteZahlungskontoRepository,
    kategorieRepo: sqliteKategorieRepository,
    umsatzRepo: sqliteUmsatzRepository,
    zuordnungRepo: sqliteVertragszuordnungRepository,
    vertragRepo: sqliteVertragRepository,
    budgetRepo: sqliteBudgetRepository,
    regelRepo: sqliteZahlungsregelRepository,
    ruecklagenRepo: sqliteRuecklagenRepository,
    ruecklagenzuordnungRepo: sqliteRuecklagenzuordnungRepository,
    vormerkungRepo: sqliteVormerkungRepository,
    erkennungRepo: sqliteVertragserkennungRepository,
    vorsorge: { ...vermoegensbestand, vorsorgeRepo: sqliteVorsorgeRepository },
  });
}

/** Die Liste unter einer Kategorie, wie `Buchungsliste` sie zeigte: fünfzig Zeilen, „n mehr", die Summe aller. */
function alsListe(zeilen: readonly Buchungszeile[]) {
  return { zeilen: zeilen.slice(0, 50), treffer: zeilen.length, summe: zeilen.reduce((s, z) => s + z.betrag, 0) };
}

/** Die Buchungen unter „Ungeplant", wie `analyseBefunde` sie bis 2026-12-07 an jede Zeile hängte. */
function alteUngeplantZeilen(basis: Analysebasis, von: string, bis: string) {
  const kontext = {
    umsatzZuBuchung: basis.umsatzZuBuchung,
    kontoNamen: basis.kontoNamen,
    kategorieNamen: new Map(basis.kategorien.map((k) => [k.id, k.name])),
    vertragsnamen: basis.vertragsnamen,
  };
  return ungeplantNachKategorie(einordnen(basis.buchungen, einordnungskontext(basis)), basis.kategorien, von, bis).map((u) => ({
    kategorieId: u.kategorieId ?? null,
    zeilen: u.anteile.map((x) => buchungszeile(x.buchung, x.betrag, x.kategorieId, kontext)),
  }));
}

let SQL: SqlJsStatic;
beforeAll(async () => {
  const require = createRequire(import.meta.url);
  SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
});
beforeEach(() => {
  const db = new SQL.Database();
  for (const m of MIGRATIONS) for (const sql of m.sql) db.run(sql);
  seedEinspielen(db, STICHTAG);
  halter.setzen(pluginApi(db));
});

describe("Die Register der Analyse liefern dasselbe wie die Rechnung von vorher", () => {
  it("der Kopf: leer, Kategorien, Plan und Depots wie die Reiterliste von vorher", async () => {
    const basis = await alteBasis();
    const depots = await sqliteDepotRepository.alle();
    expect(await dienste.analysekopf(HEUTE)).toEqual({
      leer: basis.buchungen.length === 0,
      hatKategorien: basis.kategorien.length > 0,
      hatPlan: analysePlanrechnung(basis, HEUTE).hatPlan,
      hatDepots: depots.length > 0,
    });
    // Der Spielstand zeigt jeden Reiter — sonst bewiese der Vergleich wenig.
    expect(await dienste.analysekopf(HEUTE)).toEqual({ leer: false, hatKategorien: true, hatPlan: true, hatDepots: true });
  });

  it.each(ZEITRAEUME)("Verlauf und Kosten über den Zeitraum %s", async (zeitraum) => {
    const basis = await alteBasis();
    const { von, bis } = analyseFenster(basis, zeitraum, HEUTE);
    const monate = analyseVerlauf(basis, von, bis);
    expect(monate.length).toBeGreaterThan(0);
    const summe = (f: (m: (typeof monate)[number]) => number) => monate.reduce((s, m) => s + f(m), 0);
    // Die Kennzahlen, wie `VerlaufRegister` sie rechnete.
    expect(await dienste.analyseverlauf(zeitraum, HEUTE)).toEqual({
      von,
      bis,
      monate,
      einnahmen: summe((m) => m.einnahmen),
      ausgaben: summe((m) => m.ausgaben),
      schnittEinnahmen: Math.round(summe((m) => m.einnahmen) / monate.length),
      schnittAusgaben: Math.round(summe((m) => m.ausgaben) / monate.length),
      saldo: monate[monate.length - 1].saldo,
    });
    expect(await dienste.analysekosten(zeitraum, HEUTE)).toEqual({ von, bis, ...analyseKostenverlauf(basis, von, bis, HEUTE) });
  });

  it("die Aufschlüsselung eines Monats und mehrerer, einzeln und in Hauptgruppen", async () => {
    const basis = await alteBasis();
    for (const [von, bis] of [["2026-05-01", "2026-05-01"], ["2026-01-01", "2026-01-01"], ["2025-07-01", "2026-06-01"]]) {
      const kategorien = analyseAufschluesselung(basis, von, bis);
      expect(kategorien.length).toBeGreaterThan(0);
      const neu = await dienste.analyseaufschluesselung(von, bis);
      expect(neu.kategorien).toEqual(kategorien);
      for (const ch of SEITEN) expect(neu.gruppen[ch]).toEqual(analyseGruppen(basis, kategorien.filter((k) => k.charakter === ch)));
    }
  });

  it("die Buchungen unter einer Kategorie — höchstens fünfzig, mit der Zahl und Summe aller", async () => {
    const basis = await alteBasis();
    let begrenzt = false;
    for (const zeitraum of ZEITRAEUME) {
      const { von, bis } = analyseFenster(basis, zeitraum, HEUTE);
      for (const k of analyseAufschluesselung(basis, von, bis).filter((k) => k.kategorieId)) {
        const alt = analyseBuchungen(basis, k.kategorieId!, von, bis);
        if (alt.length > 50) begrenzt = true;
        expect(await dienste.analysebuchungen(k.kategorieId!, von, bis)).toEqual(alsListe(alt));
      }
    }
    // Mindestens eine Liste ist länger als die Grenze — sonst prüfte der Test sie nicht.
    expect(begrenzt).toBe(true);
  });

  it.each(ZEITRAEUME)("die Kategorien über die Zeit, Zeitraum %s", async (zeitraum) => {
    const basis = await alteBasis();
    const { von, bis } = analyseFenster(basis, zeitraum, HEUTE);
    expect(await dienste.analysekategorien(zeitraum, HEUTE)).toEqual({ von, bis, ...analyseKategorienreihen(basis, von, bis, HEUTE) });
  });

  it("der Ausblick mit Liquidität und Reichweite, und die Planrechnung", async () => {
    const basis = await alteBasis();
    // Sechs Monate zurück, zwölf voraus — wie der Bildschirm sie bis dahin fest einsetzte.
    expect(await dienste.analyseausblick(HEUTE)).toEqual({
      punkte: analyseAusblick(basis, HEUTE, 6, 12),
      liquiditaet: analyseLiquiditaet(basis, HEUTE),
      reichweite: analyseReichweite(basis, HEUTE),
    });
    expect(await dienste.analyseplanrechnung(HEUTE)).toEqual(analysePlanrechnung(basis, HEUTE));
  });

  it.each(ZEITRAEUME)("die Befunde über den Zeitraum %s, mit den Buchungen unter „Ungeplant“", async (zeitraum) => {
    const basis = await alteBasis();
    const { von, bis } = analyseFenster(basis, zeitraum, HEUTE);
    const alt = analyseBefunde(basis, von, bis);
    const neu = await dienste.analysebefunde(zeitraum, HEUTE);
    // Die Ausreisser, wie die Tabelle sie zeigte: sechzig, mit dem Namen ihres Kontos.
    expect(neu).toEqual({
      ...alt,
      von,
      bis,
      grossposten: alt.grossposten.slice(0, 60).map((g) => ({ ...g, kontoName: basis.kontoNamen.get(g.buchung.kontoId) })),
    });
    expect(neu.ungeplant.length).toBeGreaterThan(0);
    for (const u of alteUngeplantZeilen(basis, von, bis)) {
      expect(await dienste.analyseungeplant(u.kategorieId, von, bis)).toEqual(alsListe(u.zeilen));
    }
  });

  it("der Bericht für jede Art und mehrere Wahlen, auch eine, die es nicht gibt", async () => {
    const basis = await alteBasis();
    for (const art of ["monat", "jahr"] as const) {
      const wahl = analyseBericht(basis, art, null, HEUTE).wahl;
      for (const schluessel of [null, ...wahl.slice(0, 3), "1999-01"]) {
        expect(await dienste.analysebericht(art, schluessel, HEUTE)).toEqual(analyseBericht(basis, art, schluessel, HEUTE));
      }
    }
  });

  it("lehnt einen Zeitraum ab, den es nicht gibt — er kommt im Server-Betrieb von aussen", async () => {
    await expect(dienste.analyseverlauf("13" as Zeitraum, HEUTE)).rejects.toThrow(/Zeitraum/);
    await expect(dienste.analysebericht("woche" as "monat", null, HEUTE)).rejects.toThrow(/Berichtsart/);
  });
});

describe("Die Depots", () => {
  it("der Stand trägt keine Wertreihe, aber die Veränderung zum vorletzten Stichtag", async () => {
    const daten = await dienste.depots();
    expect(daten.depots.length).toBeGreaterThan(0);
    for (const d of daten.depots) expect(d).not.toHaveProperty("reihe");
    const sichten = await depotsichtenLaden({ depotRepo: sqliteDepotRepository });
    for (const s of sichten) {
      const d = daten.depots.find((x) => x.depot.id === s.depot.id)!;
      const [davor, jetzt] = s.reihe.slice(-2);
      expect(d.seitLetztemStand).toEqual({ betrag: jetzt.gesamtwert - davor.gesamtwert, von: davor.stichtag });
    }
  });

  it.each(ZEITRAEUME)("die Entwicklung über den Zeitraum %s wie vorher, mit den Ständen im Fenster", async (zeitraum) => {
    const basis = await alteBasis();
    const fenster = analyseFenster(basis, zeitraum, HEUTE);
    const von = fenster.von;
    const bis = analyseFensterTaggenau(fenster.bis);
    const sichten = await depotsichtenLaden({ depotRepo: sqliteDepotRepository });
    const neu = await dienste.depotentwicklung(zeitraum, HEUTE);
    expect(neu).toEqual({
      von,
      bis,
      depots: sichten.map((s) => ({
        depot: s.depot,
        aktuell: s.aktuell,
        positionen: s.positionen,
        entwicklung: depotEntwicklung(s, von, bis),
        punkte: s.reihe.filter((w) => w.stichtag >= von && w.stichtag <= bis),
      })),
    });
    expect(neu.depots.some((d) => d.punkte.length > 1)).toBe(true);
  });
});
