// Die Werkbank des Trainings fragt nach — seit 2026-12-07 bekommt jede Karte ihr Ergebnis:
// die Zahlen über das Material (`trainingsdaten`), eine Seite der Wörter (`wortbestand`),
// das Modell ohne Gewichte (`modellStand`), Matrix und Paare eines Trainings
// (`modellTrainieren`), die Zeilen hinter einem Paar (`verwechslungszeilen`), die Läufe ohne
// Vorhersagen (`laufhistorie`) und den Abgleich als Zahlen, Übergänge und Kennung
// (`kategorieAbgleichVorschau`, `kategorieAbgleichAnwenden`).
//
// Die Zusicherung, gegen den erfundenen Spielstand — wie `reviewNachfragen.test.ts`:
// **dasselbe wie vorher.** Die Referenz rechnet so, wie es der Bildschirm bis dahin tat: aus
// dem ganzen Trainingsmaterial (`trainingsmaterial`), dem Wortbestand mit dem Filter über
// das Geladene und der Sortierung der Tabelle, der Matrix aus der ganzen Bewertung
// (`verwechslungsmatrix`), den Fehltreffern eines Paars samt der Verteilung ihrer Wörter, und
// dem ganzen Abgleichsplan mit `uebergaenge` und `charakterWechsel`. Die Seiten
// zusammengehängt ergeben die alte Liste.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type SqlJsStatic } from "sql.js";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import { sqliteLedgerRepository } from "./persistence/sqliteLedgerRepository";
import { sqliteUmsatzRepository } from "./persistence/sqliteImportRepositories";
import { sqliteKategorieRepository } from "./persistence/sqliteStammdatenRepositories";
import { sqliteVertragRepository } from "./persistence/sqliteVertragRepository";
import { sqliteVertragserkennungRepository } from "./persistence/sqliteVertragZuordnungRepositories";
import { sqliteKlassifikatorRepository } from "./persistence/sqliteKlassifikatorRepository";
import { sqliteMerkmalskonfigurationRepository } from "./persistence/sqliteMerkmalskonfigurationRepository";
import { sqliteTrainingslaufRepository } from "./persistence/sqliteTrainingslaufRepository";
import { STANDARD_KONFIGURATION, verwechslungsmatrix, type Merkmalskonfiguration } from "../core";
import { trainingsmaterial } from "../application/klassifikator/trainingsmaterial";
import { bestandszahlen, merkmalsbestand, type Wortzeile } from "../application/klassifikator/merkmalsbestand";
import { konfigurationLaden } from "../application/klassifikator/merkmalskonfiguration";
import {
  klassifikatorTrainieren,
  modellzustand,
  trainingslaeufe,
  type TrainingsErgebnis,
} from "../application/klassifikator/klassifikatorTraining";
import {
  abgleichVorschau,
  charakterWechsel,
  uebergaenge,
  CHARAKTERWECHSEL_HOECHSTENS,
} from "../application/klassifikator/kategorieAbgleich";
import {
  GEKIPPT_HOECHSTENS,
  PAARE_HOECHSTENS,
  WORTSPALTEN,
  type Wortfilter,
  type Wortsortierung,
} from "../application/klassifikator/trainingssichten";
import { FachlicherFehler } from "../core";
import type { Seitenwahl } from "../application/seitenwahl";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

/** Fester Stichtag, wie im Wächter über den Spielstand (`seed.test.ts`). */
const STICHTAG = new Date(2026, 5, 15);

const MODELL = {
  ledger: sqliteLedgerRepository,
  umsatzRepo: sqliteUmsatzRepository,
  klassifikatorRepo: sqliteKlassifikatorRepository,
};
const KETTE = {
  kategorieRepo: sqliteKategorieRepository,
  vertragRepo: sqliteVertragRepository,
  erkennungRepo: sqliteVertragserkennungRepository,
  klassifikatorRepo: sqliteKlassifikatorRepository,
  merkmalRepo: sqliteMerkmalskonfigurationRepository,
};

/** Mehrere Konfigurationen, wie die Werkbank sie schicken kann. */
const KONFIGURATIONEN: Record<string, Merkmalskonfiguration> = {
  standard: STANDARD_KONFIGURATION,
  nurEmpfaenger: { ...STANDARD_KONFIGURATION, herkuenfte: ["empGanz", "empWort"] },
  mitBetrag: { ...STANDARD_KONFIGURATION, herkuenfte: ["empGanz", "empWort", "vwz", "betrag"] },
  ohneAusschluesse: { herkuenfte: ["empGanz", "empWort", "vwz"], ausschluesse: [] },
};

let SQL: SqlJsStatic;

beforeAll(async () => {
  const require = createRequire(import.meta.url);
  SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
});

/** Ein frischer Spielstand je Test. */
beforeEach(() => {
  const db = new SQL.Database();
  for (const m of MIGRATIONS) for (const sql of m.sql) db.run(sql);
  seedEinspielen(db, STICHTAG);
  halter.setzen(pluginApi(db));
});

/** Alle Seiten einer Liste hintereinander, wie „Weitere laden" sie anhängt. */
async function alleSeiten<S extends { zeilen: readonly unknown[]; treffer: number }>(
  laden: (seite: Seitenwahl) => Promise<S>,
  anzahl: number,
) {
  const zeilen: S["zeilen"][number][] = [];
  const seiten: S[] = [];
  for (let ab = 0; ; ab += anzahl) {
    const seite = await laden({ ab, anzahl });
    expect(seite.zeilen.length).toBeLessThanOrEqual(anzahl);
    seiten.push(seite);
    zeilen.push(...seite.zeilen);
    if (ab + anzahl >= seite.treffer) break;
  }
  return { zeilen, seiten };
}

/** Ein Training auf dem alten Weg — mit der ganzen Bewertung, wie die Werkbank sie bekam. */
function altesTraining(konfiguration: Merkmalskonfiguration, id: string): Promise<TrainingsErgebnis> {
  return klassifikatorTrainieren({
    ...MODELL,
    laufRepo: sqliteTrainingslaufRepository,
    neueId: () => id,
    konfiguration,
    jetzt: () => "2026-06-15T10:00:00.000Z",
  });
}

describe("1 · Trainingsdaten: die Zahlen statt des Materials", () => {
  it.each(Object.keys(KONFIGURATIONEN))("%s — dieselben Zahlen wie aus dem ganzen Material", async (name) => {
    const konfiguration = KONFIGURATIONEN[name];
    const m = await trainingsmaterial(sqliteLedgerRepository, sqliteUmsatzRepository, konfiguration);
    // Nicht leer: der Vergleich zweier leerer Antworten bewiese nichts.
    expect(m.beispiele.length).toBeGreaterThan(50);

    expect(await dienste.trainingsdaten(konfiguration)).toEqual({
      gesamt: m.gesamt,
      beispiele: m.beispiele.length,
      ausgeschlossen: m.ausgeschlossen,
      kategorien: m.kategorien,
      duenneKategorien: m.duenneKategorien,
      vokabular: { groesse: m.vokabular.groesse, einmalige: m.vokabular.einmalige },
    });
  });
});

describe("2 · Wörter: eine Seite statt des Bestands", () => {
  /** Der Wortbestand, wie der Bildschirm ihn bis 2026-12-07 zeigte — gefiltert, dann sortiert. */
  async function alteWortliste(filter: Wortfilter, sortierung: Wortsortierung | null) {
    const stand = await konfigurationLaden(sqliteMerkmalskonfigurationRepository);
    const material = await trainingsmaterial(sqliteLedgerRepository, sqliteUmsatzRepository, stand.konfiguration);
    const alle = merkmalsbestand(material, stand.ausschluesse);
    const suchbegriff = filter.suche.trim().toLowerCase();
    const sichtbar = alle.filter(
      (z) =>
        (filter.mitStandard || z.quelle !== "standard" || z.belege > 0) &&
        (!filter.zustand || z.zustand === filter.zustand) &&
        (!filter.herkunft || z.herkunft === filter.herkunft) &&
        (!suchbegriff || z.anzeige.includes(suchbegriff) || z.wort.includes(suchbegriff)),
    );
    // Die Sortierung der `DataTable`: roh aus der Zeile, Zahlen nach Grösse, sonst als Text.
    const vergleichen = (va: unknown, vb: unknown) =>
      typeof va === "number" && typeof vb === "number"
        ? va - vb
        : String(va ?? "").localeCompare(String(vb ?? ""), undefined, { numeric: true, sensitivity: "base" });
    const zeilen = sortierung
      ? sichtbar.slice().sort((a, b) => {
          const cmp = vergleichen(a[sortierung.spalte], b[sortierung.spalte]);
          return sortierung.richtung === "auf" ? cmp : -cmp;
        })
      : sichtbar;
    return {
      zeilen,
      gesamt: alle.length,
      zahlen: bestandszahlen(alle),
      maxTrennkraft: sichtbar.reduce((m, z) => Math.max(m, z.trennkraft), 0),
    };
  }

  async function vergleichen(filter: Wortfilter, sortierung: Wortsortierung | null, anzahl: number) {
    const alt = await alteWortliste(filter, sortierung);
    const neu = await alleSeiten((seite) => dienste.wortbestand(filter, sortierung, seite), anzahl);
    expect(neu.zeilen).toEqual(alt.zeilen);
    for (const seite of neu.seiten) {
      expect(seite).toMatchObject({ treffer: alt.zeilen.length, gesamt: alt.gesamt, zahlen: alt.zahlen, maxTrennkraft: alt.maxTrennkraft });
    }
    return alt.zeilen;
  }

  const OHNE: Wortfilter = { suche: "", zustand: "", herkunft: "", mitStandard: false };

  it("ohne Filter und Sortierung — häufigste zuerst, über mehrere Seiten", async () => {
    // Eine Seite der Werkbank trägt 50; der Spielstand hat mehr Wörter, sonst prüfte das
    // Zusammenhängen nichts.
    const zeilen = await vergleichen(OHNE, null, 50);
    expect(zeilen.length).toBeGreaterThan(50);
  });

  it.each([
    ["mit der Grundausstattung", { ...OHNE, mitStandard: true }],
    ["nur gesperrte", { ...OHNE, mitStandard: true, zustand: "gesperrt" }],
    ["nur strukturell verworfene", { ...OHNE, zustand: "strukturell" }],
    ["nur aus dem Verwendungszweck", { ...OHNE, herkunft: "vwz" }],
    ["gesucht, mit Rand und gross geschrieben", { ...OHNE, suche: "  E " }],
    ["gesucht und gefiltert", { ...OHNE, suche: "an", zustand: "genutzt", herkunft: "empWort" }],
  ] as [string, Wortfilter][])("%s", async (_name, filter) => {
    const zeilen = await vergleichen(filter, null, 7);
    expect(zeilen.length).toBeGreaterThan(0);
  });

  it.each(WORTSPALTEN.flatMap((spalte) => (["auf", "ab"] as const).map((richtung) => ({ spalte, richtung }))))(
    "sortiert nach $spalte ($richtung), stabil über die Seitengrenzen",
    async (sortierung) => {
      await vergleichen({ ...OHNE, mitStandard: true }, sortierung, 37);
    },
  );

  it("folgt der gespeicherten Konfiguration: eine abgeschaltete Quelle, ein gesperrtes Wort", async () => {
    const vorher = await vergleichen(OHNE, null, 50);
    await dienste.herkunftUmschalten("betrag", true);
    await dienste.herkunftUmschalten("vwz", false);
    const wort = vorher.find((z: Wortzeile) => z.zustand === "genutzt")!.wort;
    await dienste.wortSperren(wort);

    const nachher = await vergleichen(OHNE, null, 50);
    expect(nachher).not.toEqual(vorher);
    expect(nachher.some((z) => z.herkunft === "betrag")).toBe(true);
    expect(nachher.filter((z) => z.wort === wort).every((z) => z.zustand === "gesperrt")).toBe(true);
  });

  it("lehnt einen Filter oder eine Sortierung ab, die es nicht gibt", async () => {
    await expect(dienste.wortbestand({ ...OHNE, zustand: "x" as never }, null, { ab: 0, anzahl: 5 })).rejects.toThrow();
    await expect(dienste.wortbestand(OHNE, { spalte: "wort" as never, richtung: "auf" }, { ab: 0, anzahl: 5 })).rejects.toThrow();
    await expect(dienste.wortbestand(OHNE, null, { ab: -1, anzahl: 5 })).rejects.toThrow();
  });
});

describe("3 · Das Modell: Stand, Training, Paare und Läufe ohne die Gewichte", () => {
  it("ein Training liefert Matrix, Paare und Vergleich wie aus der ganzen Bewertung", async () => {
    const konfiguration = STANDARD_KONFIGURATION;
    await altesTraining(konfiguration, "lauf-1");
    const alt = await altesTraining(konfiguration, "lauf-2");
    const b = alt.bewertung!;
    // Der Spielstand muss etwas verwechseln, sonst prüften Paare und Zeilen nichts.
    expect(b.verwechslungen.length).toBeGreaterThan(0);
    expect(alt.vergleich).toBeDefined();

    // Der neue Weg auf demselben Bestand: das Training ist deterministisch, also dieselbe
    // Bewertung; anders ist nur der Vergleich (er vergleicht mit „lauf-2" statt „lauf-1").
    const neu = await dienste.modellTrainieren(konfiguration);
    const { laufId, ...verwechslung } = neu.verwechslung!;
    expect(verwechslung).toEqual({
      gesamt: b.gesamt,
      richtig: b.richtig,
      zellen: b.verwechslungen.length,
      matrix: verwechslungsmatrix(b),
      paare: b.verwechslungen.slice(0, PAARE_HOECHSTENS),
    });
    expect(neu.stand).toEqual({ trainiertAm: expect.any(String), genauigkeit: alt.stand.genauigkeit, beispiele: alt.stand.modell.beispiele });
    expect(neu.grundlinie).toEqual(alt.grundlinie);
    expect(neu.protokoll).toEqual(alt.protokoll);
    expect(neu.vergleich!.gekippt.length).toBeLessThanOrEqual(GEKIPPT_HOECHSTENS);
    expect(neu).not.toHaveProperty("material");
    expect(neu).not.toHaveProperty("bewertung");

    // Die Zeilen hinter jedem Paar, seitenweise: dieselben Fehltreffer, dieselbe Verteilung
    // ihrer Wörter wie aus dem Vokabular des Materials.
    const verteilungJe = new Map(alt.material.vokabular.merkmale.map((m) => [m.merkmal, m.verteilung]));
    for (const paar of verwechslung.paare) {
      const erwartet = b.fehltreffer.filter((f) => f.tatsaechlich === paar.tatsaechlich && f.vorhergesagt === paar.vorhergesagt);
      const { zeilen } = await alleSeiten((seite) => dienste.verwechslungszeilen(laufId, paar, seite), 3);
      expect(zeilen.map(({ verteilung: _v, ...f }) => f)).toEqual(erwartet);
      expect(zeilen.length).toBe(paar.anzahl);
      for (const f of zeilen) {
        for (const p of f.erklaerung.posten) {
          expect(f.verteilung.get(p.merkmal)).toEqual(verteilungJe.get(p.merkmal));
        }
      }
    }
  });

  it("die Zeilen eines früheren Trainings gibt es nicht mehr — ein Fachfehler, keine falschen Zeilen", async () => {
    const erstes = await dienste.modellTrainieren(STANDARD_KONFIGURATION);
    const paar = erstes.verwechslung!.paare[0];
    await dienste.modellTrainieren(KONFIGURATIONEN.nurEmpfaenger);

    const frage = dienste.verwechslungszeilen(erstes.verwechslung!.laufId, paar, { ab: 0, anzahl: 10 });
    await expect(frage).rejects.toBeInstanceOf(FachlicherFehler);
    await expect(frage).rejects.toMatchObject({ code: "training.pruefungVorbei" });
  });

  it("Stand und Läufe: dieselben Zahlen, ohne Gewichte und ohne Vorhersagen", async () => {
    // Ohne Training: kein Stand.
    expect((await dienste.modellStand(STANDARD_KONFIGURATION)).stand).toBeNull();
    await dienste.modellTrainieren(STANDARD_KONFIGURATION);
    await dienste.modellTrainieren(KONFIGURATIONEN.mitBetrag);

    for (const konfiguration of Object.values(KONFIGURATIONEN)) {
      const alt = await modellzustand({ ...MODELL, konfiguration });
      expect(await dienste.modellStand(konfiguration)).toEqual({
        beispieleJetzt: alt.beispieleJetzt,
        zuwachs: alt.zuwachs,
        veraltet: alt.veraltet,
        stand: { trainiertAm: alt.stand!.trainiertAm, genauigkeit: alt.stand!.genauigkeit, beispiele: alt.stand!.modell.beispiele },
      });
    }

    const laeufe = await trainingslaeufe({ laufRepo: sqliteTrainingslaufRepository });
    expect(laeufe).toHaveLength(2);
    expect(laeufe[0].vorhersagen.length).toBeGreaterThan(0);
    expect(await dienste.laufhistorie()).toEqual(
      laeufe.map((l) => ({ id: l.id, zeitpunkt: l.zeitpunkt, beispiele: l.beispiele, kennzahlen: l.kennzahlen })),
    );
  });
});

describe("4 · Abgleich: Zahlen, Übergänge und eine Kennung statt des Plans", () => {
  it("die Vorschau trägt, was die Karte aus dem ganzen Plan zeigte", async () => {
    // Ein Modell mit wenig Wörtern liegt öfter neben dem Gebuchten — so hat der Plan Inhalt.
    await dienste.modellTrainieren(KONFIGURATIONEN.nurEmpfaenger);
    const plan = await abgleichVorschau(sqliteLedgerRepository, sqliteUmsatzRepository, KETTE);
    expect(plan.setzen.length).toBeGreaterThan(0);

    const vorschau = await dienste.kategorieAbgleichVorschau();
    expect(vorschau).toMatchObject({
      aenderungen: plan.setzen.length,
      unveraendert: plan.unveraendert,
      uebersprungen: plan.uebersprungen,
      uebergaenge: uebergaenge(plan),
      charakterwechsel: {
        anzahl: charakterWechsel(plan).length,
        beispiele: charakterWechsel(plan).slice(0, CHARAKTERWECHSEL_HOECHSTENS),
      },
    });
    expect(vorschau).not.toHaveProperty("setzen");

    // Übernehmen schreibt genau diesen Plan, danach ist nichts mehr zu tun.
    expect(await dienste.kategorieAbgleichAnwenden(vorschau.kennung)).toBe(plan.setzen.length);
    expect((await dienste.kategorieAbgleichVorschau()).aenderungen).toBe(0);
  });

  it("ändert sich der Bestand nach der Vorschau, schreibt das Übernehmen nichts", async () => {
    await dienste.modellTrainieren(KONFIGURATIONEN.nurEmpfaenger);
    const vorschau = await dienste.kategorieAbgleichVorschau();
    const [erster, zweiter] = vorschau.uebergaenge.flatMap((u) => u.beispiele);
    expect(zweiter).toBeDefined();

    // Jemand setzt eine der Buchungen inzwischen selbst — der Plan ist ein anderer.
    const db = halter.lesen() as { execute: (sql: string, werte: unknown[]) => Promise<unknown> };
    await db.execute("UPDATE ist_buchung SET kategorie_id = $1, kategorie_herkunft = 'manuell' WHERE id = $2", [
      erster.nachKategorieId,
      erster.istbuchungId,
    ]);
    const vorher = (await sqliteLedgerRepository.alle()).find((b) => b.id === zweiter.istbuchungId)!;

    const versuch = dienste.kategorieAbgleichAnwenden(vorschau.kennung);
    await expect(versuch).rejects.toMatchObject({ code: "abgleich.veraltet" });
    const nachher = (await sqliteLedgerRepository.alle()).find((b) => b.id === zweiter.istbuchungId)!;
    expect(nachher.kategorieId).toBe(vorher.kategorieId);

    // Mit der neuen Vorschau geht es.
    const neu = await dienste.kategorieAbgleichVorschau();
    expect(neu.kennung).not.toBe(vorschau.kennung);
    expect(await dienste.kategorieAbgleichAnwenden(neu.kennung)).toBe(neu.aenderungen);
  });
});
