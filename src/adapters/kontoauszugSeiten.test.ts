// Der Kontoauszug in Seiten — `kontoauszug`, `herkunftszeilen` und `herkunftslaeufe`
// liefern seit 2026-12-07 einen Ausschnitt, gefiltert am Ort der Daten. Bis dahin kam mit
// `konten` jede Buchung samt Belegen, Läufen, Einordnungen und Dublettenurteilen, mit
// `herkunft` jede Rohzeile jedes Kontos, und die Oberfläche rechnete daraus selbst
// (`registerSicht`, `useRegisterfilter`, die Filter im `HerkunftBereich`).
//
// Zwei Zusicherungen, gegen den erfundenen Spielstand — wie `schlankeSichten.test.ts`:
//
// 1. **Dieselben Zeilen wie vorher.** Die Referenz baut Register und Filter hier aus den
//    Repositories so, wie Kontensicht, `registerSicht` und der Filter der Oberfläche es
//    taten, dreht sie wie die Tabelle (neueste zuerst) und schneidet die Seite heraus.
//    Inhalt, Reihenfolge und laufender Saldo müssen gleich sein — für die erste Seite,
//    eine Folgeseite, die Suche und jeden Filter.
// 2. **Der Wächter:** die Kontensicht trägt keine Buchungsliste mehr.
// 3. **Seit Leitung 9 jedes Feld einmal.** Die Zeile trägt die Registerzeile des Kerns nicht
//    mehr neben der Buchung, und den Verwendungszweck nicht mehr hinaus. Die Referenz baut
//    weiter die alte Form; `alsZeile` zeigt, dass beim Kürzen nichts verloren ging, was die
//    Liste las. Und `kontoauszugzeilen` (einzelne Zeilen nach einer Änderung) liefert
//    dieselbe Zeile wie die Seite.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type SqlJsStatic } from "sql.js";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import { sqliteLedgerRepository } from "./persistence/sqliteLedgerRepository";
import { sqliteKategorieRepository, sqliteZahlungskontoRepository } from "./persistence/sqliteStammdatenRepositories";
import { sqliteBudgetRepository } from "./persistence/sqliteBudgetRepository";
import { sqliteVertragszuordnungRepository } from "./persistence/sqliteVertragZuordnungRepositories";
import { sqliteVertragRepository } from "./persistence/sqliteVertragRepository";
import { sqliteRuecklagenRepository } from "./persistence/sqliteRuecklagenRepository";
import { sqliteRuecklagenzuordnungRepository } from "./persistence/sqliteRuecklagenzuordnungRepository";
import {
  sqliteDublettenfreigabeRepository,
  sqliteImportLaufRepository,
  sqliteUmsatzRepository,
} from "./persistence/sqliteImportRepositories";
import { kontoRegister, geldFormatieren, parseBetrag, type IstBuchung, type RegisterZeile, type Zahlungskonto } from "../core";
import { ABRUF_QUELLEN } from "../application/import";
import { belegZuBuchung } from "../application/buchung/belegZuBuchung";
import { buchungsname } from "../application/buchung/buchungszeile";
import { freigegebenePaare, ledgerVerdacht } from "../application/dubletten/dublettensicht";
import { vertragsnamenLaden } from "../application/vertraege/vertragszuordnung";
import { einordnungJeBuchung, einordnungVon } from "../application/einordnungssicht";
import { ruecklagenbestandLaden } from "../application/ruecklagen/ruecklagenbestand";
import type { Herkunftsstatus, Herkunftszeile, Registerfilter, Registerzeile } from "../application";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

/** Fester Stichtag, wie im Wächter über den Spielstand (`seed.test.ts`). */
const STICHTAG = new Date(2026, 5, 15);
const HEUTE = "2026-06-15";

const OHNE_FILTER: Registerfilter = {
  suche: "", art: "alle", kategorie: "alle", nurDubletten: false,
  waehrung: { code: "EUR", skala: 2 }, locale: "de-DE",
};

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

/** Die Zeile, wie sie bis Leitung 9 über die Leitung ging: Registerzeile des Kerns UND Buchung. */
interface AlteZeile extends Omit<Registerzeile, "buchung" | "saldo" | "zukuenftig"> {
  readonly zeile: RegisterZeile;
  readonly buchung?: IstBuchung;
  readonly verwendungszweck: string;
}

/**
 * Die alte Zeile in der Form von heute. Was wegfiel, stand doppelt (an der Buchung) oder
 * las die Liste nicht — das prüft diese Funktion mit, statt es anzunehmen.
 */
function alsZeile(r: AlteZeile): Registerzeile {
  const { zeile, buchung, verwendungszweck: _nurFuerDieSuche, ...rest } = r;
  if (!buchung) throw new Error(`Zeile ohne Buchung: ${zeile.istId}`);
  expect({ datum: zeile.datum, betrag: zeile.betrag, kategorieId: zeile.kategorieId, istId: zeile.istId, quelle: zeile.quelle, transferId: zeile.transferId, gegenkontoId: zeile.gegenkontoId, charakter: zeile.charakter })
    .toEqual({ datum: buchung.datum, betrag: buchung.betrag, kategorieId: buchung.kategorieId, istId: buchung.id, quelle: buchung.quelle, transferId: buchung.transferId, gegenkontoId: buchung.gegenkontoId, charakter: buchung.charakter });
  return { ...rest, buchung, saldo: zeile.saldo, zukuenftig: !!zeile.zukuenftig };
}

/**
 * Das Register eines Kontos, wie die Oberfläche es bis 2026-12-07 sah: die Kontensicht
 * (`kontenLaden`) mit allen Buchungen, Belegen, Dublettenurteilen, Vertragsnamen und
 * Einordnungen ÜBER DEN GANZEN BESTAND, daraus `registerSicht`.
 */
async function altesRegister(konto: Zahlungskonto) {
  const [konten, buchungen, kategorien, umsaetze, laeufe, freigaben, vertragsnamen, budgets, zuordnungen, vertraege] =
    await Promise.all([
      sqliteZahlungskontoRepository.alle(),
      sqliteLedgerRepository.alle(),
      sqliteKategorieRepository.alle(),
      sqliteUmsatzRepository.alle(),
      sqliteImportLaufRepository.alle(),
      sqliteDublettenfreigabeRepository.alle(),
      vertragsnamenLaden(sqliteVertragszuordnungRepository, sqliteVertragRepository),
      sqliteBudgetRepository.alle(),
      sqliteVertragszuordnungRepository.alle(),
      sqliteVertragRepository.alle(),
    ]);
  const abrufLaeufe = new Set(laeufe.filter((l) => ABRUF_QUELLEN.has(l.quelle)).map((l) => l.id));
  const ausBankabruf = new Set(umsaetze.flatMap((u) => (u.istbuchungId && abrufLaeufe.has(u.laufId) ? [u.istbuchungId] : [])));
  const umsatzZuBuchung = belegZuBuchung(umsaetze);
  const dublettenverdacht = ledgerVerdacht(umsaetze, new Set(buchungen.map((b) => b.id)), freigegebenePaare(freigaben));
  const einordnungen = einordnungJeBuchung({
    buchungen, kategorien, budgets, konten, zuordnungen, vertraege,
    ...(await ruecklagenbestandLaden(sqliteRuecklagenRepository, sqliteRuecklagenzuordnungRepository)),
  });
  const register = kontoRegister(konto, buchungen, HEUTE);
  const buchungJeId = new Map(buchungen.map((b) => [b.id, b]));
  const kategorieNamen = new Map(kategorien.map((k) => [k.id, k.name]));
  const gebucht = register.gebucht.map((zeile): AlteZeile => {
    const buchung = zeile.istId ? buchungJeId.get(zeile.istId) : undefined;
    const umsatz = zeile.istId ? umsatzZuBuchung.get(zeile.istId) : undefined;
    return {
      zeile,
      buchung,
      bezeichnung:
        buchungsname(buchung?.notiz, umsatz) ||
        (zeile.bezeichnung && zeile.bezeichnung !== "Buchung" ? zeile.bezeichnung : ""),
      verwendungszweck: umsatz?.verwendungszweck ?? "",
      kategorieName: zeile.kategorieId ? kategorieNamen.get(zeile.kategorieId) ?? "" : "",
      dublette: zeile.istId ? dublettenverdacht.get(zeile.istId) : undefined,
      vertragsname: zeile.istId ? vertragsnamen.get(zeile.istId) : undefined,
      einordnung: einordnungVon(einordnungen, zeile.istId),
      // Bis dahin eine Menge an der Kontensicht (`ausBankabruf`), jetzt ein Feld der Zeile.
      ausBankabruf: !!zeile.istId && ausBankabruf.has(zeile.istId),
    };
  });
  return { gebucht, standHeute: register.standHeute, kategorieNamen };
}

/** Der Filter der Oberfläche bis 2026-12-07 (`useRegisterfilter`), mit `useGeld` für Euro. */
function alterFilter(f: Registerfilter) {
  const q = f.suche.trim().toLowerCase();
  const qBetrag = f.suche.trim() ? parseBetrag(f.suche.trim(), f.waehrung) : null;
  return (r: AlteZeile) => {
    const z = r.zeile;
    if (f.nurDubletten && !r.dublette) return false;
    if (f.kategorie === "__ohne" ? !!z.kategorieId : f.kategorie !== "alle" && z.kategorieId !== f.kategorie) return false;
    if (f.art === "umbuchung" && !z.gegenkontoId) return false;
    if (f.art === "einnahmen" && !(z.betrag > 0 && !z.gegenkontoId)) return false;
    if (f.art === "ausgaben" && !(z.betrag < 0 && !z.gegenkontoId)) return false;
    if (q) {
      const heu = `${r.bezeichnung} ${r.verwendungszweck} ${r.kategorieName} ${geldFormatieren(Math.abs(z.betrag), { waehrung: f.waehrung, locale: f.locale })}`.toLowerCase();
      const trifftBetrag = qBetrag != null && Math.abs(z.betrag) === Math.abs(qBetrag);
      if (!heu.includes(q) && !trifftBetrag) return false;
    }
    return true;
  };
}

async function konto(id: string): Promise<Zahlungskonto> {
  const k = (await sqliteZahlungskontoRepository.alle()).find((x) => x.id === id);
  if (!k) throw new Error(`Der Spielstand kennt ${id} nicht`);
  return k;
}

/** Vergleicht eine Seite des neuen Aufrufs mit der alten Rechnung. */
async function gleich(kontoId: string, filter: Partial<Registerfilter>, ab: number, anzahl: number) {
  const f = { ...OHNE_FILTER, ...filter };
  const alt = await altesRegister(await konto(kontoId));
  // Die Tabelle zeigte die gefilterten Zeilen umgedreht: neueste zuerst.
  const altGefiltert = alt.gebucht.filter(alterFilter(f)).reverse();
  const neu = await dienste.kontoauszug(kontoId, f, { ab, anzahl }, HEUTE);

  expect(neu).not.toBeNull();
  expect(neu!.zeilen).toEqual(altGefiltert.slice(ab, ab + anzahl).map(alsZeile));
  expect(neu!.treffer).toBe(altGefiltert.length);
  expect(neu!.gebucht).toBe(alt.gebucht.length);
  expect(neu!.standHeute).toBe(alt.standHeute);
  expect(neu!.dublettenAnzahl).toBe(alt.gebucht.filter((r) => r.dublette).length);
  // Das Dropdown: die Kategorien, die im ganzen Register vorkommen (wie `kategorienImRegister`).
  const ids = new Set(alt.gebucht.flatMap((r) => (r.zeile.kategorieId ? [r.zeile.kategorieId] : [])));
  expect(neu!.kategorien).toEqual(
    [...ids].map((id) => ({ id, name: alt.kategorieNamen.get(id) ?? "?" })).sort((a, b) => a.name.localeCompare(b.name)),
  );
  return { neu: neu!, altGefiltert };
}

describe("kontoauszug liefert dieselben Zeilen wie Kontensicht und Register vorher", () => {
  it("die erste Seite", async () => {
    const { neu, altGefiltert } = await gleich("konto-giro", {}, 0, 100);
    // Nicht leer und nicht schon ganz: sonst bewiese die Folgeseite nichts.
    expect(neu.zeilen).toHaveLength(100);
    expect(altGefiltert.length).toBeGreaterThan(200);
  });

  it("eine Folgeseite — samt laufendem Saldo, der über das ganze Register läuft", async () => {
    const { neu } = await gleich("konto-giro", {}, 100, 100);
    expect(neu.zeilen).toHaveLength(100);
    // Die jüngste Zeile der Folgeseite trägt den Saldo VOR der ältesten der ersten Seite:
    // er läuft über das ganze Register und fängt nicht je Seite neu an.
    const erste = (await dienste.kontoauszug("konto-giro", OHNE_FILTER, { ab: 0, anzahl: 100 }, HEUTE))!;
    const aelteste = erste.zeilen[erste.zeilen.length - 1];
    expect(neu.zeilen[0].saldo).toBe(aelteste.saldo - aelteste.buchung.betrag);
  });

  it("die letzte, angeschnittene Seite", async () => {
    const alt = await altesRegister(await konto("konto-giro"));
    const ab = Math.floor(alt.gebucht.length / 100) * 100;
    await gleich("konto-giro", {}, ab, 100);
  });

  it("jedes Konto des Spielstands", async () => {
    for (const k of await sqliteZahlungskontoRepository.alle()) await gleich(k.id, {}, 0, 100);
  });

  it("die Suche nach einem Namen, über das ganze Register", async () => {
    const { neu } = await gleich("konto-giro", { suche: "steenbeck" }, 0, 10);
    expect(neu.treffer).toBeGreaterThan(10);
    await gleich("konto-giro", { suche: "steenbeck" }, 10, 10);
  });

  it("die Suche nach einem Betrag, geparst und als Text", async () => {
    const { neu } = await gleich("konto-giro", { suche: "980" }, 0, 100);
    expect(neu.treffer).toBeGreaterThan(0);
    await gleich("konto-giro", { suche: "1.2" }, 0, 100);
  });

  it("jede Art", async () => {
    for (const art of ["einnahmen", "ausgaben", "umbuchung"] as const) {
      const { neu } = await gleich("konto-giro", { art }, 0, 50);
      expect(neu.treffer, art).toBeGreaterThan(0);
    }
  });

  it("eine Kategorie und die Zeilen ohne Kategorie", async () => {
    const { neu } = await gleich("konto-giro", { kategorie: "kat-lebensmittel" }, 0, 50);
    expect(neu.treffer).toBeGreaterThan(0);
    await gleich("konto-giro", { kategorie: "__ohne" }, 0, 50);
  });

  it("nur mögliche Dubletten", async () => {
    await gleich("konto-giro", { nurDubletten: true }, 0, 50);
  });

  it("ein unbekanntes Konto gibt es nicht", async () => {
    expect(await dienste.kontoauszug("weg", OHNE_FILTER, { ab: 0, anzahl: 10 }, HEUTE)).toBeNull();
  });
});

/**
 * Einzelne Zeilen nach einer Änderung, die nur sie betrifft (seit Leitung 9): der Bildschirm
 * ersetzt sie, statt Kontoliste und Seiten neu zu holen. Sie müssen GENAU die Zeilen sein,
 * die ein volles Neuladen brächte — sonst stünde nach dem Ersetzen etwas anderes da als
 * nach dem nächsten Öffnen.
 */
describe("kontoauszugzeilen liefert dieselbe Zeile wie das volle Neuladen", () => {
  /** Alle Zeilen eines Kontos aus der Seite, nach Kennung. */
  async function ganzeSeite(kontoId: string) {
    const seite = (await dienste.kontoauszug(kontoId, OHNE_FILTER, { ab: 0, anzahl: 10_000 }, HEUTE))!;
    return new Map(seite.zeilen.map((r) => [r.buchung.id, r]));
  }

  it("für Zeilen von der ersten und einer späteren Seite, jedes Konto", async () => {
    for (const k of await sqliteZahlungskontoRepository.alle()) {
      const alle = await ganzeSeite(k.id);
      const ids = [...alle.keys()];
      if (ids.length === 0) continue;
      // Die jüngste, eine aus der Mitte (weit hinter der ersten Seite) und die älteste.
      const gefragt = [...new Set([ids[0], ids[Math.floor(ids.length / 2)], ids[ids.length - 1]])];
      const zeilen = await dienste.kontoauszugzeilen(k.id, gefragt, HEUTE);
      expect(zeilen, k.id).toEqual(gefragt.map((id) => alle.get(id)));
    }
  });

  it("nach dem Wegnehmen des Prüf-Markers — und nichts sonst an der Seite ändert sich", async () => {
    const vorher = await dienste.kontoauszug("konto-giro", OHNE_FILTER, { ab: 0, anzahl: 200 }, HEUTE);
    const markiert = vorher!.zeilen.find((r) => r.buchung.zuPruefen);
    // Der Spielstand trägt markierte Zeilen (Bankabruf); sonst bewiese der Fall nichts.
    expect(markiert).toBeDefined();
    const id = markiert!.buchung.id;

    await dienste.pruefmarkerSetzen(id, false);
    const [ersetzt] = await dienste.kontoauszugzeilen("konto-giro", [id], HEUTE);
    const nachher = await dienste.kontoauszug("konto-giro", OHNE_FILTER, { ab: 0, anzahl: 200 }, HEUTE);

    expect(ersetzt.buchung.zuPruefen).toBeUndefined();
    expect(ersetzt).toEqual(nachher!.zeilen.find((r) => r.buchung.id === id));
    // Die Annahme hinter dem Ersetzen: dieselbe Seite, dieselben Zahlen, nur die eine Zeile neu.
    expect(nachher!.zeilen.map((r) => (r.buchung.id === id ? ersetzt : r))).toEqual(nachher!.zeilen);
    expect(nachher!.zeilen.map((r) => (r.buchung.id === id ? markiert : r))).toEqual(vorher!.zeilen);
    expect({ ...nachher!, zeilen: [] }).toEqual({ ...vorher!, zeilen: [] });
  });

  it("lässt weg, was auf dem Konto nicht steht", async () => {
    const alle = await ganzeSeite("konto-giro");
    const eine = [...alle.keys()][0];
    expect(await dienste.kontoauszugzeilen("konto-giro", [eine, "weg"], HEUTE)).toEqual([alle.get(eine)]);
    expect(await dienste.kontoauszugzeilen("weg", [eine], HEUTE)).toEqual([]);
  });
});

describe("herkunftszeilen und herkunftslaeufe liefern, was der Herkunftsbereich vorher filterte", () => {
  /** Die Rohzeilen eines Kontos, wie `herkunftLaden` sie lieferte: neueste zuerst, mit Lauf. */
  async function alteZeilen(kontoId: string): Promise<Herkunftszeile[]> {
    const [umsaetze, laeufe, buchungen] = await Promise.all([
      sqliteUmsatzRepository.alle(),
      sqliteImportLaufRepository.alle(),
      sqliteLedgerRepository.alle(),
    ]);
    const laufJeId = new Map(laeufe.map((l) => [l.id, l]));
    const gebucht = new Set(buchungen.map((b) => b.id));
    return umsaetze
      .filter((u) => u.zahlungskontoId === kontoId)
      .sort((a, b) => b.buchungstag.localeCompare(a.buchungstag) || b.id.localeCompare(a.id))
      .map((umsatz) => ({ umsatz, lauf: laufJeId.get(umsatz.laufId), gebucht: !!umsatz.istbuchungId && gebucht.has(umsatz.istbuchungId) }));
  }

  /** Der Filter des `HerkunftBereich` bis 2026-12-07. */
  function alterFilter(zeilen: Herkunftszeile[], f: { zugangId?: string; laufId?: string; quelle?: string; status: Herkunftsstatus }) {
    let z = zeilen;
    if (f.zugangId) z = z.filter((x) => x.lauf?.zugangId === f.zugangId);
    if (f.laufId) z = z.filter((x) => x.lauf?.id === f.laufId);
    if (f.quelle && f.quelle !== "alle") z = z.filter((x) => x.lauf?.quelle === f.quelle);
    if (f.status === "alle") return z;
    return z.filter((x) => {
      if (f.status === "verbucht") return x.umsatz.status === "verbucht";
      if (f.status === "offen") return x.umsatz.status === "neu";
      return x.umsatz.status === "verworfen" || x.umsatz.status === "duplikat";
    });
  }

  it("dieselben Zeilen, je Status und Quelle, erste und Folgeseite", async () => {
    const alle = await alteZeilen("konto-giro");
    expect(alle.length).toBeGreaterThan(100);
    const quellen = [...new Set(alle.map((z) => z.lauf?.quelle).filter((q): q is string => !!q))];
    expect(quellen.length).toBeGreaterThan(1);
    for (const status of ["alle", "verbucht", "weggelegt", "offen"] as const) {
      for (const quelle of [undefined, ...quellen]) {
        const erwartet = alterFilter(alle, { status, quelle });
        for (const ab of [0, 50]) {
          const neu = await dienste.herkunftszeilen("konto-giro", { status, quelle }, { ab, anzahl: 50 });
          expect(neu!.zeilen, `${status} ${quelle} ${ab}`).toEqual(erwartet.slice(ab, ab + 50));
          expect(neu!.treffer).toBe(erwartet.length);
          expect([...neu!.quellen].sort()).toEqual([...quellen].sort());
        }
      }
    }
  });

  it("unter einem Lauf nur seine Zeilen, und die Läufe mit dem, was sie brachten", async () => {
    const alle = await alteZeilen("konto-giro");
    const { laeufe, treffer } = await dienste.herkunftslaeufe("konto-giro", undefined, { ab: 0, anzahl: 500 });
    expect(treffer).toBe(laeufe.length);
    expect(laeufe.length).toBeGreaterThan(1);
    for (const l of laeufe) {
      const eigene = alle.filter((z) => z.lauf?.id === l.lauf.id);
      expect(l.zeilen).toBe(eigene.length);
      const neu = await dienste.herkunftszeilen("konto-giro", { status: "alle", laufId: l.lauf.id }, { ab: 0, anzahl: 500 });
      expect(neu!.zeilen).toEqual(eigene);
    }
    // Neueste zuerst, wie bisher.
    expect(laeufe.map((l) => l.lauf.zeitpunkt)).toEqual([...laeufe.map((l) => l.lauf.zeitpunkt)].sort().reverse());
  });
});

describe("Der Wächter", () => {
  it("die Kontensicht trägt keine Buchungen, Belege und Läufe mehr", async () => {
    const sicht = await dienste.konten();
    // Seit Leitung 10 nur noch die Zeilen; was dazu kommt, steht in `kontenliste.test.ts`.
    expect(Object.keys(sicht)).toEqual(["zeilen"]);
    // Und das Depot an einer Kontozeile trägt nur den zuletzt gemeldeten Wert.
    for (const z of sicht.zeilen) if (z.depot) expect(Object.keys(z.depot).every((k) => k === "aktuell")).toBe(true);
  });
});
