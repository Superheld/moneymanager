// Die schlanken Sichten — `uebersicht`, `budgetbereich` und `ruecklagen` tragen seit
// 2026-12-06 nur noch, was der Bildschirm sofort zeigt; was er dazu nachfragt, rechnen
// eigene Use-Cases am Ort der Daten.
//
// Zwei Zusicherungen, gegen den erfundenen Spielstand:
//
// 1. **Dieselben Zahlen wie vorher.** Jeder neue Aufruf liefert, was die Oberfläche bis
//    dahin selbst aus der mitgeschickten Sicht rechnete. Die Referenz baut die Sicht hier
//    aus den Repositories so, wie `uebersichtLaden` und `ruecklagenLaden` sie bauten und
//    mitschickten, und ruft darauf dieselben reinen Funktionen wie früher der Screen. Ein
//    neuer Rechenweg in einem der Use-Cases fiele hier auf.
// 2. **Der Wächter:** keine der drei Sichten trägt wieder eine Buchungsliste oder einen
//    Zeilenkontext. Im Server-Betrieb ging damit bei jedem Öffnen der ganze Kontoauszug
//    über die Leitung; ein Feld, das „nur kurz" die Sicht wieder mitnimmt, ist genau der
//    Rückweg dorthin.

import { beforeAll, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import { kodieren } from "./leitung/kodierung";
import { sqliteLedgerRepository } from "./persistence/sqliteLedgerRepository";
import { sqliteKategorieRepository, sqliteZahlungskontoRepository } from "./persistence/sqliteStammdatenRepositories";
import { sqliteBudgetRepository } from "./persistence/sqliteBudgetRepository";
import { sqliteVertragszuordnungRepository } from "./persistence/sqliteVertragZuordnungRepositories";
import { sqliteVertragRepository } from "./persistence/sqliteVertragRepository";
import { sqliteRuecklagenRepository } from "./persistence/sqliteRuecklagenRepository";
import { sqliteRuecklagenzuordnungRepository } from "./persistence/sqliteRuecklagenzuordnungRepository";
import { sqliteUmsatzRepository } from "./persistence/sqliteImportRepositories";
import {
  begonneneUebertragstaende,
  budgetstaende,
  budgetVerlauf,
  budgetzeilenImMonat,
} from "../application/budgets/budgetsichten";
import {
  abschlussvorschau,
  buchungswahlFuer,
  kaufbuchungswahl,
  ruecklagenVerlauf,
  ruecklagenWertverlust,
  ruecklagenzeilenImMonat,
  type Kaufbuchung,
} from "../application/ruecklagen/ruecklagensichten";
import { zeilenkontext } from "../application/buchung/buchungszeile";
import { spurenAus } from "../application/buchung/zahlungsspuren";
import { empfaengerJeBuchung } from "../application/buchung/belegZuBuchung";
import { vertragsnamenLaden } from "../application/vertraege/vertragszuordnung";
import type { Zustaendigkeitssicht } from "../core";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

/** Fester Stichtag, wie im Wächter über den Spielstand (`seed.test.ts`). */
const STICHTAG = new Date(2026, 5, 15);
const HEUTE = "2026-06-15";
const DIESER_MONAT = HEUTE.slice(0, 7);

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
 * Die Sicht, wie die Übersicht und der Bereich Rücklagen sie bis 2026-12-06 bauten und
 * mitschickten — hier von Hand aus den Repositories, damit die Referenz nicht über die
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

/** Der Zeilenkontext, der bis dahin mit `uebersicht` und `budgetbereich` kam. */
async function vollerKontext(sicht: Zustaendigkeitssicht) {
  const [umsaetze, konten, vertragsnamen] = await Promise.all([
    sqliteUmsatzRepository.alle(),
    sqliteZahlungskontoRepository.alle(),
    vertragsnamenLaden(sqliteVertragszuordnungRepository, sqliteVertragRepository),
  ]);
  return zeilenkontext(umsaetze, konten, sicht.kategorien, vertragsnamen);
}

/** Ein Monat mit Buchungen im Budget — sonst bewiese der Vergleich zweier leerer Listen nichts. */
function monatMitBuchungen<T extends { verbraucht: number; von: string; bis: string }>(monate: readonly T[]): T {
  const m = [...monate].reverse().find((x) => x.verbraucht !== 0);
  expect(m, "kein Monat mit Verbrauch im Spielstand").toBeDefined();
  return m!;
}

describe("Was die Übersicht und der Bereich Budgets nachfragen", () => {
  it("budgetmonat: ein vergangener Monat wie früher aus der mitgeschickten Sicht", async () => {
    halter.setzen(pluginApi(mitSeed()));
    const sicht = await volleSicht();
    for (const monat of ["2026-04", "2026-05"]) {
      const am = `${monat}-28`;
      const neu = await dienste.budgetmonat(am);
      expect(neu.staende).toEqual(budgetstaende(sicht, am));
      expect(neu.uebertrag).toEqual(begonneneUebertragstaende(sicht, am));
      expect(neu.staende.length).toBeGreaterThan(0);
    }
  });

  it("budgetmonat für den laufenden Monat ist dasselbe, was die Übersicht beim Öffnen zeigt", async () => {
    halter.setzen(pluginApi(mitSeed()));
    const daten = await dienste.uebersicht(HEUTE);
    const neu = await dienste.budgetmonat(`${DIESER_MONAT}-28`);
    expect(neu.staende).toEqual(daten.staende);
    expect(neu.uebertrag).toEqual(daten.uebertrag);
  });

  it("budgetverlauf: zwölf Monate eines Budgets, beide Arten", async () => {
    halter.setzen(pluginApi(mitSeed()));
    const sicht = await volleSicht();
    const monatlich = sicht.budgets.find((b) => b.art !== "uebertrag");
    const mitUebertrag = sicht.budgets.find((b) => b.art === "uebertrag");
    expect(monatlich && mitUebertrag).toBeTruthy();
    expect(await dienste.budgetverlauf(monatlich!.id, HEUTE)).toEqual(budgetVerlauf(sicht, monatlich!, HEUTE, 12));
    expect(await dienste.budgetverlauf(mitUebertrag!.id, HEUTE)).toEqual(budgetVerlauf(sicht, mitUebertrag!, HEUTE, 12));
    expect(await dienste.budgetverlauf("gibt-es-nicht", HEUTE)).toEqual([]);
  });

  it("budgetzeilen: die Buchungen eines aufgeklappten Budgets, mit Namen und Konto", async () => {
    halter.setzen(pluginApi(mitSeed()));
    const sicht = await volleSicht();
    const kontext = await vollerKontext(sicht);
    let verglichen = 0;
    for (const budget of sicht.budgets) {
      const verlauf = budgetVerlauf(sicht, budget, HEUTE, 12);
      const m = [...verlauf].reverse().find((x) => x.verbraucht !== 0);
      if (!m) continue;
      const neu = await dienste.budgetzeilen(budget.id, m.von, m.bis);
      expect(neu, budget.id).toEqual(budgetzeilenImMonat(sicht, budget, m, kontext));
      verglichen += neu.length;
    }
    expect(verglichen).toBeGreaterThan(0);
  });

  it("buchungLaden: die Buchung hinter einer Zeile der Monatskarten, null wenn es sie nicht gibt", async () => {
    halter.setzen(pluginApi(mitSeed()));
    const daten = await dienste.uebersicht(HEUTE);
    const istId = daten.ergebnisse.flatMap((e) => e.zeilen.flatMap((z) => z.posten.flatMap((p) => (p.istId ? [p.istId] : []))))[0];
    expect(istId).toBeDefined();
    const alle = await sqliteLedgerRepository.alle();
    expect(await dienste.buchungLaden(istId!)).toEqual(alle.find((b) => b.id === istId));
    expect(await dienste.buchungLaden("gibt-es-nicht")).toBeNull();
  });

  it("die Übersicht nennt Empfänger nur zu den Buchungen, die ihre Karten zeigen — und dieselben wie vorher", async () => {
    halter.setzen(pluginApi(mitSeed()));
    const daten = await dienste.uebersicht(HEUTE);
    const vorher = empfaengerJeBuchung(await sqliteUmsatzRepository.alle());
    const genannt = new Set(daten.ergebnisse.flatMap((e) => e.zeilen.flatMap((z) => z.posten.flatMap((p) => (p.istId ? [p.istId] : [])))));
    expect(daten.empfaenger.size).toBeGreaterThan(0);
    expect(daten.empfaenger.size).toBeLessThan(vorher.size);
    for (const [id, name] of daten.empfaenger) {
      expect(genannt.has(id), id).toBe(true);
      expect(name).toBe(vorher.get(id));
    }
    // Jede genannte Buchung, die einen Empfänger HAT, steht auch da.
    for (const id of genannt) if (vorher.has(id)) expect(daten.empfaenger.get(id), id).toBe(vorher.get(id));
  });
});

describe("Was der Bereich Rücklagen nachfragt", () => {
  it("ruecklageVerlauf: Verlauf und Wertverlust einer Rücklage", async () => {
    halter.setzen(pluginApi(mitSeed()));
    const sicht = await volleSicht();
    for (const id of ["rue-fall-reise", "rue-fall-fernseher"]) {
      const r = sicht.ruecklagen!.find((x) => x.id === id)!;
      expect(r, id).toBeDefined();
      const neu = await dienste.ruecklageVerlauf(id, HEUTE);
      expect(neu.monate).toEqual(ruecklagenVerlauf({ verlaufsicht: sicht }, r, HEUTE, 12));
      expect(neu.wertverlust).toEqual(ruecklagenWertverlust(r, HEUTE, 12));
    }
    expect(await dienste.ruecklageVerlauf("gibt-es-nicht", HEUTE)).toEqual({ monate: [], wertverlust: [] });
  });

  it("die Linie in der Zeile einer Sparrate ist das Ende desselben Verlaufs", async () => {
    halter.setzen(pluginApi(mitSeed()));
    const bereich = await dienste.ruecklagen(HEUTE);
    const sparraten = bereich.zeilen.filter((z) => z.gruppe === "sparrate");
    expect(sparraten.length).toBeGreaterThan(0);
    for (const z of sparraten) {
      const verlauf = await dienste.ruecklageVerlauf(z.ruecklage.id, HEUTE);
      expect(z.linie, z.ruecklage.id).toEqual(verlauf.monate.map((m) => m.rest));
    }
  });

  it("ruecklagezeilen: die Buchungen, die eine Rücklage in einem Monat getragen hat", async () => {
    halter.setzen(pluginApi(mitSeed()));
    const sicht = await volleSicht();
    const kontext = await vollerKontext(sicht);
    const r = sicht.ruecklagen!.find((x) => x.id === "rue-fall-reise")!;
    const m = monatMitBuchungen(ruecklagenVerlauf({ verlaufsicht: sicht }, r, HEUTE, 12));
    const neu = await dienste.ruecklagezeilen(r.id, m.von, m.bis);
    expect(neu.length).toBeGreaterThan(0);
    expect(neu).toEqual(ruecklagenzeilenImMonat({ verlaufsicht: sicht, zeilenkontext: kontext }, r, m));
  });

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

describe("Der Wächter: die drei Sichten tragen keinen Kontoauszug mehr", () => {
  const VERBOTEN = ["sicht", "zeilenkontext", "verlaufsicht", "buchungswahl", "kaufwahl"];

  it.each([
    ["uebersicht", () => dienste.uebersicht(HEUTE)],
    ["budgetbereich", () => dienste.budgetbereich(HEUTE)],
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
