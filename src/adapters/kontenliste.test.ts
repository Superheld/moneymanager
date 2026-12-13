// Die Kontoliste seit Leitung 10 gegen die alte Rechnung — am Spielstand.
//
// `konten` rechnete bis Leitung 9 jede Kontozeile über den GANZEN Buchungsbestand und trug
// dazu den Kategorienbaum, die Kontonamen, die Vormerkungen aller Konten und je Zeile
// Anker, Lücken, Anfangsbestandsvorschlag und Depot mit Positionen. Jetzt rechnet es je
// Konto nur über dessen Buchungen und trägt, was die Liste zeigt; der Rest kommt aus eigenen
// Nachfragen. Hier steht die alte Rechnung als Referenz (`alteKontensicht`, wortgleich zum
// letzten Stand vor dem Umbau), und jede Antwort wird gegen sie geprüft:
//
// 1. jede Kontozeile trägt dieselben Werte,
// 2. `kontodetail` dieselben Vormerkungen und dasselbe Depot wie die alte Sicht,
// 3. `abgleich` dieselben Lücken und denselben Vorschlag wie die alte Zeile,
// 4. `kategorienliste` denselben Baum.
//
// Damit die Probe etwas beweist, ergänzt der Test den Spielstand um das, was er sonst nicht
// hat: Anker auf mehreren Konten (mit und ohne Abweichung, über mehrere Stichtage, damit es
// Lücken gibt), Vormerkungen auf zwei Konten und ein Depot, das an einem Konto hängt. Was er
// braucht, prüft er vorher (`sieht etwas`) — eine Referenz, die nur leere Felder vergleicht,
// wäre grün und sagte nichts.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import { sqliteLedgerRepository } from "./persistence/sqliteLedgerRepository";
import { sqliteKategorieRepository, sqliteZahlungskontoRepository } from "./persistence/sqliteStammdatenRepositories";
import { sqliteKontostandsankerRepository } from "./persistence/sqliteKontostandRepository";
import { sqliteVormerkungRepository } from "./persistence/sqliteVormerkungRepository";
import { sqliteDepotRepository } from "./persistence/sqliteDepotRepository";
import { sqliteKontozuordnungRepository } from "./persistence/sqliteBankzugangRepositories";
import {
  abweichungsfenster,
  anfangsbestandAusAnker,
  ankerAbweichung,
  istSummeBis,
  istSummeKonto,
  juengsterAnker,
  realerKontostand,
  type Vormerkung,
} from "../core";
import { depotJeKonto, depotsLaden } from "../application/depot/depotsichten";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

/** Fester Stichtag, wie im Wächter über den Spielstand (`seed.test.ts`). */
const STICHTAG = new Date(2026, 5, 15);

let SQL: SqlJsStatic;
let db: Database;
beforeAll(async () => {
  const require = createRequire(import.meta.url);
  SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
});
beforeEach(async () => {
  db = new SQL.Database();
  for (const m of MIGRATIONS) for (const sql of m.sql) db.run(sql);
  seedEinspielen(db, STICHTAG);
  halter.setzen(pluginApi(db));
  await ergaenzen();
});

/**
 * Was der Spielstand für diese Probe nicht hat. Die Anker liegen so, dass am jüngsten
 * Stichtag eines Kontos die Rechnung aufgeht und bei den anderen nicht, und dass zwischen
 * zwei Stichtagen eines Kontos eine Lücke entsteht.
 */
async function ergaenzen() {
  const [konten, buchungen] = await Promise.all([sqliteZahlungskontoRepository.alle(), sqliteLedgerRepository.alle()]);
  const anker = db.prepare("INSERT INTO kontostand_anker (konto_id, datum, herkunft, betrag, erfasst_am) VALUES (?, ?, ?, ?, ?)");
  const gerechnet = (kontoId: string, datum: string) =>
    konten.find((k) => k.id === kontoId)!.saldo + istSummeBis(buchungen, kontoId, datum);
  // Giro: drei Stichtage, der jüngste passt genau, dazwischen fehlt etwas.
  anker.run(["konto-giro", "2026-02-27", "bank", gerechnet("konto-giro", "2026-02-27"), "2026-02-28T06:00:00Z"]);
  anker.run(["konto-giro", "2026-04-30", "bank", gerechnet("konto-giro", "2026-04-30") + 4321, "2026-05-01T06:00:00Z"]);
  anker.run(["konto-giro", "2026-06-12", "bank", gerechnet("konto-giro", "2026-06-12"), "2026-06-13T06:00:00Z"]);
  // Kreditkarte: am selben Tag Bank und Kassensturz — der zuletzt erfasste gewinnt.
  anker.run(["konto-kk", "2026-05-31", "bank", gerechnet("konto-kk", "2026-05-31") - 1999, "2026-06-01T06:00:00Z"]);
  anker.run(["konto-kk", "2026-05-31", "hand", gerechnet("konto-kk", "2026-05-31") - 2500, "2026-06-02T18:00:00Z"]);
  // Bargeld: ein Anker mit Abweichung, der einen Vorschlag für den Anfangsbestand trägt.
  anker.run(["konto-bar", "2026-06-01", "hand", gerechnet("konto-bar", "2026-06-01") + 750, "2026-06-01T20:00:00Z"]);
  anker.free();

  // Das Depot hängt über dieselbe Zuordnung an einem Konto wie ein Bankkonto.
  db.run(
    "INSERT INTO bankkonto_zuordnung (zugang_id, schluessel, zahlungskonto_id, letzter_abruf_bis, letztes_format, format_wahl) VALUES (?, ?, ?, ?, ?, ?)",
    ["zugang-1", "D-1", "konto-depot", "2026-06-14", "camt", "auto"],
  );

  const vormerkung = (id: string, kontoId: string, betrag: number, gegenpartei: string, datum?: string): Vormerkung => ({
    id, zahlungskontoId: kontoId, betrag, waehrung: "EUR", gegenpartei, verwendungszweck: `Probe ${id}`,
    erfasstAm: "2026-06-15T06:00:00Z", ...(datum ? { datum } : {}),
  });
  await sqliteVormerkungRepository.ersetzen("konto-giro", [
    vormerkung("vm-1", "konto-giro", -4290, "Tessaro", "2026-06-16"),
    vormerkung("vm-2", "konto-giro", 12000, "Brandvik"),
  ]);
  await sqliteVormerkungRepository.ersetzen("konto-kk", [vormerkung("vm-3", "konto-kk", -1555, "Quellbach", "2026-06-17")]);
}

/**
 * Die Kontensicht, wie `kontenLaden` sie bis Leitung 9 rechnete: jede Regel über ALLE
 * Buchungen und Anker des Bestands. Wortgleich zum letzten Stand davor, nur ohne Ports.
 */
async function alteKontensicht() {
  const [konten, buchungen, kategorien, zuordnungen, anker, depotdaten, alleVormerkungen] = await Promise.all([
    sqliteZahlungskontoRepository.alle(),
    sqliteLedgerRepository.alle(),
    sqliteKategorieRepository.alle(),
    sqliteKontozuordnungRepository.alle(),
    sqliteKontostandsankerRepository.alle(),
    depotsLaden({ depotRepo: sqliteDepotRepository }),
    sqliteVormerkungRepository.alle(),
  ]);
  const vormerkungen = new Map<string, Vormerkung[]>();
  for (const v of alleVormerkungen) {
    const liste = vormerkungen.get(v.zahlungskontoId);
    if (liste) liste.push(v);
    else vormerkungen.set(v.zahlungskontoId, [v]);
  }
  const zuordnungJeKonto = new Map(zuordnungen.map((z) => [z.zahlungskontoId, z]));
  const depots = depotJeKonto(depotdaten.depots, zuordnungen);
  return {
    buchungen,
    zeilen: konten.map((konto) => {
      const juengster = juengsterAnker(anker, konto.id);
      const abweichung = juengster ? ankerAbweichung(konto, buchungen, juengster) : undefined;
      const depot = depots.get(konto.id);
      return {
        konto,
        bewegungen: istSummeKonto(buchungen, konto.id),
        realerStand: realerKontostand(konto, buchungen),
        online: zuordnungJeKonto.has(konto.id),
        depot: depot ? { depot: depot.depot, aktuell: depot.aktuell, positionen: depot.positionen } : undefined,
        anker: juengster,
        abweichung,
        luecken: abweichungsfenster(buchungen, anker, konto.id),
        anfangsbestandVorschlag: juengster && abweichung !== 0 ? anfangsbestandAusAnker(buchungen, juengster) : undefined,
      };
    }),
    kategorien,
    kontoNamen: new Map(konten.map((k) => [k.id, k.bezeichnung])),
    vormerkungen,
  };
}

describe("Die Kontoliste gegen die alte Rechnung über den ganzen Bestand", () => {
  it("sieht etwas: Umbuchungen, Anker mit und ohne Abweichung, Lücken, Vorschlag, Depot, Vormerkungen", async () => {
    const alt = await alteKontensicht();
    // Eine Umbuchung hat ein Bein je Konto; das Gegenkonto zählt für keine der Regeln.
    const umbuchung = alt.buchungen.find((b) => b.kontoId === "konto-giro" && b.gegenkontoId);
    expect(umbuchung).toBeDefined();
    expect(alt.buchungen.some((b) => b.transferId === umbuchung!.transferId && b.kontoId === umbuchung!.gegenkontoId)).toBe(true);
    expect(alt.zeilen.filter((z) => z.abweichung === 0).length).toBeGreaterThan(0);
    expect(alt.zeilen.filter((z) => z.abweichung !== undefined && z.abweichung !== 0).length).toBeGreaterThan(1);
    expect(alt.zeilen.some((z) => z.luecken.length > 0)).toBe(true);
    expect(alt.zeilen.some((z) => z.anfangsbestandVorschlag !== undefined)).toBe(true);
    expect(alt.zeilen.some((z) => z.depot && z.depot.positionen.length > 0 && z.depot.aktuell)).toBe(true);
    expect(alt.vormerkungen.size).toBe(2);
    expect(alt.zeilen.filter((z) => z.bewegungen !== 0).length).toBeGreaterThan(3);
  });

  it("jede Kontozeile trägt dieselben Werte wie die alte Rechnung", async () => {
    const [neu, alt] = await Promise.all([dienste.konten(), alteKontensicht()]);
    expect(neu.zeilen.map((z) => z.konto.id)).toEqual(alt.zeilen.map((z) => z.konto.id));
    neu.zeilen.forEach((z, i) => {
      const a = alt.zeilen[i];
      expect({ konto: z.konto, bewegungen: z.bewegungen, realerStand: z.realerStand, online: z.online, abweichung: z.abweichung }, z.konto.id)
        .toEqual({ konto: a.konto, bewegungen: a.bewegungen, realerStand: a.realerStand, online: a.online, abweichung: a.abweichung });
      // Der Kontoauszug fragte `anker` nur, um die Pille zu zeigen; dafür steht jetzt die Abweichung.
      expect(z.abweichung !== undefined, z.konto.id).toBe(a.anker !== undefined);
      // Am Depot-Konto der zuletzt gemeldete Wert, sonst kein Feld.
      expect(z.depot !== undefined, z.konto.id).toBe(a.depot !== undefined);
      if (a.depot) expect(z.depot).toEqual(a.depot.aktuell ? { aktuell: a.depot.aktuell } : {});
    });
  });

  it("die Namen der Konten stehen weiter in der Liste — der Kontoauszug baut die Karte daraus", async () => {
    const [neu, alt] = await Promise.all([dienste.konten(), alteKontensicht()]);
    expect(new Map(neu.zeilen.map((z) => [z.konto.id, z.konto.bezeichnung]))).toEqual(alt.kontoNamen);
  });

  it("kontodetail liefert je Konto die Vormerkungen und das Depot der alten Sicht", async () => {
    const alt = await alteKontensicht();
    for (const a of alt.zeilen) {
      const detail = await dienste.kontodetail(a.konto.id);
      expect(detail?.vormerkungen, a.konto.id).toEqual(alt.vormerkungen.get(a.konto.id) ?? []);
      expect(detail?.depot, a.konto.id).toEqual(a.depot);
    }
    expect(await dienste.kontodetail("konto-gibt-es-nicht")).toBeNull();
  });

  it("der Abgleich liefert die Lücken und den Vorschlag der alten Kontozeile", async () => {
    const [abgleich, alt] = await Promise.all([dienste.abgleich(), alteKontensicht()]);
    for (const a of alt.zeilen) {
      const zeile = abgleich.find((z) => z.konto.id === a.konto.id);
      expect(zeile?.fenster, a.konto.id).toEqual(a.luecken);
      expect(zeile?.anfangsbestandVorschlag, a.konto.id).toEqual(a.anfangsbestandVorschlag);
    }
  });

  it("kategorienliste liefert den Baum der alten Kontensicht", async () => {
    const [neu, alt] = await Promise.all([dienste.kategorienliste(), alteKontensicht()]);
    expect(neu.length).toBeGreaterThan(10);
    expect(neu).toEqual(alt.kategorien);
  });
});
