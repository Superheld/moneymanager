// Die schlanken Sichten — `uebersicht` und `ruecklagen` tragen nur Ergebnisse und keine Listen
// über den Bestand. Sie bedienen die Werkzeuge unter `/mcp`; die Oberfläche hat ihre eigenen Seiten.
//
// Zwei Zusicherungen, gegen den erfundenen Spielstand:
//
// 1. **Dieselben Zahlen wie aus dem ganzen Bestand.** Die Referenz baut die Sicht hier aus den
//    Repositories und ruft darauf dieselben reinen Funktionen. Ein neuer Rechenweg in einem der
//    Use-Cases fiele hier auf.
// 2. **Der Wächter:** keine der Sichten trägt wieder eine Buchungsliste oder einen Zeilenkontext.

import { beforeAll, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import { kodieren } from "./leitung/kodierung";
import { sqliteLedgerRepository } from "./persistence/sqliteLedgerRepository";
import { sqliteKategorieRepository } from "./persistence/sqliteStammdatenRepositories";
import { sqliteBudgetRepository } from "./persistence/sqliteBudgetRepository";
import { sqliteVertragszuordnungRepository } from "./persistence/sqliteVertragZuordnungRepositories";
import { sqliteRuecklagenRepository } from "./persistence/sqliteRuecklagenRepository";
import { sqliteRuecklagenzuordnungRepository } from "./persistence/sqliteRuecklagenzuordnungRepository";
import { sqliteUmsatzRepository } from "./persistence/sqliteImportRepositories";
import { abschlussvorschau, buchungswahlFuer, kaufbuchungswahl, type Kaufbuchung } from "../application/ruecklagen/ruecklagensichten";
import { spurenAus } from "../application/buchung/zahlungsspuren";
import type { Zustaendigkeitssicht } from "../core";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

/** Fester Stichtag, wie im Wächter über den Spielstand (`seed.test.ts`). */
const STICHTAG = new Date(2026, 5, 15);
const HEUTE = "2026-06-15";

let SQL: SqlJsStatic;
beforeAll(async () => {
  const require = createRequire(import.meta.url);
  SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
});

function mitSeed(): Database {
  const db = new SQL.Database();
  for (const m of MIGRATIONS) for (const sql of m.sql) db.run(sql);
  seedEinspielen(db, STICHTAG);
  return db;
}

/**
 * Der ganze Bestand als Sicht — hier von Hand aus den Repositories, damit die Referenz nicht über die
 * Use-Cases läuft, die sie prüfen soll.
 */
async function volleSicht(): Promise<Zustaendigkeitssicht> {
  const [buchungen, kategorien, budgets, zuordnungen, ruecklagen, beendete, ausbuchungen, ruecklagenzuordnungen] = await Promise.all([
    sqliteLedgerRepository.alle(),
    sqliteKategorieRepository.alle(),
    sqliteBudgetRepository.alle(),
    sqliteVertragszuordnungRepository.alle(),
    sqliteRuecklagenRepository.alle(),
    sqliteRuecklagenRepository.beendete(),
    sqliteRuecklagenRepository.ausbuchungen(),
    sqliteRuecklagenzuordnungRepository.alle(),
  ]);
  return {
    buchungen,
    kategorien,
    budgets,
    vertragsBuchungen: new Set(zuordnungen.filter((z) => z.vertragId).map((z) => z.istbuchungId)),
    ruecklagen: [...ruecklagen, ...beendete],
    ruecklagenzuordnungen,
    ausbuchungen,
  };
}

describe("Was die Rücklagen nachfragen", () => {
  it("abschlussvorschau: was ein Abschluss an einem Tag ergäbe", async () => {
    halter.setzen(pluginApi(mitSeed()));
    const sicht = await volleSicht();
    for (const id of ["rue-fall-reise", "rue-fall-kamera"]) {
      const r = sicht.ruecklagen!.find((x) => x.id === id)!;
      for (const am of [HEUTE, "2026-05-31"]) {
        expect(await dienste.abschlussvorschau(id, am), `${id} ${am}`).toEqual(abschlussvorschau({ verlaufsicht: sicht }, r, am));
      }
    }
    expect(await dienste.abschlussvorschau("gibt-es-nicht", HEUTE)).toBeNull();
  });

  it("buchungswahl und kaufsuche: dieselben Auswahlen wie aus den mitgeschickten Listen", async () => {
    halter.setzen(pluginApi(mitSeed()));
    const [buchungen, umsaetze, kategorien, ruecklagen, beendete, ausbuchungen, zuordnungen] = await Promise.all([
      sqliteLedgerRepository.alle(),
      sqliteUmsatzRepository.alle(),
      sqliteKategorieRepository.alle(),
      sqliteRuecklagenRepository.alle(),
      sqliteRuecklagenRepository.beendete(),
      sqliteRuecklagenRepository.ausbuchungen(),
      sqliteVertragszuordnungRepository.alle(),
    ]);
    const notizen = new Map(buchungen.map((b) => [b.id, b.notiz]));
    // Die beiden Listen, wie `ruecklagenLaden` sie bis 2026-12-06 baute und mitschickte.
    const buchungswahl = spurenAus(buchungen, umsaetze)
      .filter((sp) => sp.betrag < 0)
      .sort((a, b) => b.datum.localeCompare(a.datum))
      .map((sp) => ({ id: sp.id, datum: sp.datum, betrag: sp.betrag, bezeichnung: sp.gegenpartei || sp.verwendungszweck || notizen.get(sp.id) || "", kategorieId: sp.kategorieId }));
    const kaufVon = new Map<string, string>();
    for (const a of ausbuchungen) if (a.zyklusKaufBuchungId) kaufVon.set(a.zyklusKaufBuchungId, a.ruecklageId);
    for (const r of [...ruecklagen, ...beendete]) if (r.kauf?.buchungId) kaufVon.set(r.kauf.buchungId, r.id);
    const mitVertrag = new Set(zuordnungen.filter((z) => z.vertragId).map((z) => z.istbuchungId));
    const kaufwahl: Kaufbuchung[] = spurenAus(buchungen.filter((b) => b.charakter === "Aufwand" && b.transferId == null && b.betrag < 0 && !mitVertrag.has(b.id)), umsaetze)
      .sort((a, b) => b.datum.localeCompare(a.datum))
      .map((sp) => ({
        id: sp.id, datum: sp.datum, betrag: sp.betrag, bezeichnung: sp.gegenpartei || sp.verwendungszweck || notizen.get(sp.id) || "", kategorieId: sp.kategorieId,
        ...(kaufVon.has(sp.id) ? { kaufVon: kaufVon.get(sp.id) } : {}),
      }));

    const kueche = ruecklagen.find((r) => r.id === "rue-fall-kueche")!;
    const wahl = await dienste.buchungswahl(kueche.id);
    expect(wahl.length).toBeGreaterThan(0);
    expect(wahl).toEqual(buchungswahlFuer({ buchungswahl, kategorien }, kueche));

    const fernseher = ruecklagen.find((r) => r.id === "rue-fall-fernseher")!;
    const gewaehlt = fernseher.kauf?.buchungId;
    // Ein Suchtext, der etwas trifft: die ersten Zeichen des Namens einer möglichen Kaufbuchung.
    const suche = kaufwahl.find((b) => b.bezeichnung.length >= 3)!.bezeichnung.slice(0, 3);
    for (const [s, rid, g] of [[suche, undefined, undefined], [suche, fernseher.id, gewaehlt], ["", fernseher.id, gewaehlt]] as const) {
      const neu = await dienste.kaufsuche(s, rid, g);
      expect(neu, `${s} ${rid}`).toEqual(kaufbuchungswahl({ kaufwahl }, s, rid, g));
    }
    expect((await dienste.kaufsuche(suche, undefined, undefined)).length).toBeGreaterThan(0);
  });
});

/** Ein Objekt mit den Feldern einer `IstBuchung`. */
function istBuchung(wert: unknown): boolean {
  return wert !== null && typeof wert === "object" && !Array.isArray(wert) && !(wert instanceof Map) && !(wert instanceof Set)
    && ["id", "kontoId", "datum", "betrag", "charakter", "quelle"].every((k) => k in (wert as object));
}

/**
 * Wo im Ergebnis Buchungen stecken: einzelne (`einzeln`) und LISTEN von Buchungen
 * (`listen`: ein Array, eine Menge oder eine Abbildung, die eine Buchung direkt enthält).
 * Eine Liste ist der Kontoauszug unter anderem Namen; eine einzelne Buchung an ihrer Zeile
 * (die Ausgabe, mit der eine Rücklage ausgebucht wurde) ist es nicht.
 */
function buchungenDarin(wert: unknown, gesehen = new Set<unknown>()): { einzeln: number; listen: number } {
  if (wert === null || typeof wert !== "object" || gesehen.has(wert)) return { einzeln: 0, listen: 0 };
  gesehen.add(wert);
  const sammlung = wert instanceof Map || wert instanceof Set || Array.isArray(wert);
  const kinder = wert instanceof Map ? [...wert.keys(), ...wert.values()] : wert instanceof Set ? [...wert] : Array.isArray(wert) ? wert : Object.values(wert);
  const summe = { einzeln: istBuchung(wert) ? 1 : 0, listen: sammlung && kinder.some(istBuchung) ? 1 : 0 };
  for (const k of kinder) {
    const darunter = buchungenDarin(k, gesehen);
    summe.einzeln += darunter.einzeln;
    summe.listen += darunter.listen;
  }
  return summe;
}

describe("Der Wächter: die Sichten tragen keinen Kontoauszug mehr", () => {
  const VERBOTEN = ["sicht", "zeilenkontext", "verlaufsicht", "buchungswahl", "kaufwahl"];

  it.each([
    ["uebersicht", () => dienste.uebersicht(HEUTE)],
    ["ruecklagen", () => dienste.ruecklagen(HEUTE)],
  ] as const)("%s: kein Feld für Sicht oder Zeilenkontext, keine Buchungsliste", async (_name, laden) => {
    halter.setzen(pluginApi(mitSeed()));
    const ergebnis = (await laden()) as unknown as Record<string, unknown>;
    for (const feld of VERBOTEN) expect(Object.keys(ergebnis), feld).not.toContain(feld);
    const gefunden = buchungenDarin(ergebnis);
    expect(gefunden.listen).toBe(0);
    // Einzelne Buchungen nur an den Zeilen „Schon abgeschlossen" der Rücklagen — die
    // Ausgabe, mit der eine ausgebucht wurde, höchstens eine je Zeile.
    const geschichte = Array.isArray(ergebnis.geschichte) ? ergebnis.geschichte.length : 0;
    expect(gefunden.einzeln).toBeLessThanOrEqual(geschichte);
    // Und kleiner als der Kontoauszug selbst — ein neues Feld, das ihn unter anderem Namen
    // wieder mitnähme, fiele spätestens hier auf.
    const kontoauszug = kodieren(await sqliteLedgerRepository.alle()).length;
    expect(kodieren(ergebnis).length).toBeLessThan(kontoauszug);
  });

  it("der Wächter selbst findet eine Buchung, wo eine steckt", async () => {
    halter.setzen(pluginApi(mitSeed()));
    const [eine] = await sqliteLedgerRepository.alle();
    expect(buchungenDarin({ tief: [{ x: new Map([["a", eine]]) }] })).toEqual({ einzeln: 1, listen: 1 });
    expect(buchungenDarin({ zeile: { buchung: eine } })).toEqual({ einzeln: 1, listen: 0 });
  });
});
