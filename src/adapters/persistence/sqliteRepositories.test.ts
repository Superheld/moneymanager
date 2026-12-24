// Repository-Tests gegen eine echte SQLite-Engine (sql.js, In-Memory) — nie gegen die
// Nutzer-DB. Getestet wird das, was zwischen Aggregat und Tabelle passiert: Spalten-
// Mapping, Rundreise (speichern → laden), Löschen und die typabhängigen Spielarten.
//
// Der Zugang wird über `getDb` gemockt: die Repos sprechen sonst tauri-plugin-sql an,
// das es im Test nicht gibt. Der Adapter übersetzt dessen API ($1-Platzhalter, select/
// execute) auf sql.js — dieselbe SQL-Engine, die auch in der App läuft.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import { MIGRATIONS } from "./migrations";
import type { IstBuchung } from "../../core";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return {
    setzen: (d: unknown) => (aktuell = d),
    lesen: () => aktuell,
  };
});

vi.mock("./db", () => ({
  getDb: async () => halter.lesen(),
}));

import { sqliteBudgetRepository as budgetRepository } from "./sqliteBudgetRepository";
import { sqliteEinstellungenRepository as einstellungenRepository } from "./sqliteEinstellungenRepository";
import { sqliteRuecklagenRepository as ruecklagenRepository } from "./sqliteRuecklagenRepository";
import { sqliteRuecklagenzuordnungRepository as zuordnungRuecklageRepository } from "./sqliteRuecklagenzuordnungRepository";
import { sqliteLedgerRepository as ledgerRepository } from "./sqliteLedgerRepository";
import { sqliteKlassifikatorRepository as klassifikatorRepository } from "./sqliteKlassifikatorRepository";
import { sqliteMerkmalskonfigurationRepository as merkmalRepository } from "./sqliteMerkmalskonfigurationRepository";
import { sqliteTrainingslaufRepository as laufRepository } from "./sqliteTrainingslaufRepository";
import { klassifizieren, trainieren } from "../../core";
import { sqliteVertragRepository as vertragRepository } from "./sqliteVertragRepository";
import {
  sqliteVertragserkennungRepository as erkennungRepository,
  sqliteVertragszuordnungRepository as zuordnungRepository,
} from "./sqliteVertragZuordnungRepositories";
import { sqliteZahlungsregelRepository as zahlungsregelRepository } from "./sqliteZahlungsregelRepository";
import {
  sqliteKategorieRepository as kategorieRepository,
  sqlitePersonRepository as personRepository,
  sqliteZahlungskontoRepository as zahlungskontoRepository,
} from "./sqliteStammdatenRepositories";
import { sqliteKontostandsankerRepository as ankerRepository } from "./sqliteKontostandRepository";
import { sqliteVormerkungRepository as vormerkungRepository } from "./sqliteVormerkungRepository";
import { sqliteDepotRepository as depotRepository } from "./sqliteDepotRepository";
import {
  sqliteDublettenfreigabeRepository as freigabeRepository,
  sqliteImportLaufRepository as importLaufRepository,
  sqliteUmsatzRepository as umsatzRepository,
} from "./sqliteImportRepositories";

/**
 * tauri-plugin-sql-API auf sql.js. Der Plugin nummeriert Platzhalter ($1, $2, …), sql.js
 * bindet Arrays an „?" — deshalb werden die Werte hier auf benannte Parameter abgebildet.
 */
function pluginApi(db: Database) {
  const benannt = (werte: unknown[] = []) =>
    Object.fromEntries(werte.map((w, i) => [`$${i + 1}`, w as never]));
  return {
    async execute(sql: string, werte?: unknown[]) {
      db.run(sql, benannt(werte));
      return { rowsAffected: db.getRowsModified(), lastInsertId: 0 };
    },
    async select<T>(sql: string, werte?: unknown[]): Promise<T> {
      const stmt = db.prepare(sql);
      if (werte?.length) stmt.bind(benannt(werte));
      const zeilen: unknown[] = [];
      while (stmt.step()) zeilen.push(stmt.getAsObject());
      stmt.free();
      return zeilen as unknown as T;
    },
  };
}

const require = createRequire(import.meta.url);
let SQL: SqlJsStatic;
let db: Database;

beforeAll(async () => {
  SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
});

beforeEach(() => {
  db?.close();
  db = new SQL.Database();
  for (const m of MIGRATIONS) for (const sql of m.sql) db.run(sql);
  halter.setzen(pluginApi(db));
});

describe("Stammdaten-Repositories", () => {
  it("speichert und liest eine Person", async () => {
    await personRepository.speichern({ id: "p1", name: "Bruce", rolle: "hauptperson" });
    const alle = await personRepository.alle();
    expect(alle).toHaveLength(1);
    expect(alle[0].name).toBe("Bruce");
  });

  it("speichert ein Zahlungskonto mit allen Feldern und liest es zurück", async () => {
    await zahlungskontoRepository.speichern({
      id: "k1",
      bezeichnung: "Giro",
      typ: "Giro", klasse: "liquide",
      iban: "DE93999999990000000001",
      inhaberIds: [],
      saldo: 123456,
    });
    const [k] = await zahlungskontoRepository.alle();
    expect(k.bezeichnung).toBe("Giro");
    expect(k.typ).toBe("Giro");
    expect(k.klasse).toBe("liquide");
    expect(k.iban).toBe("DE93999999990000000001");
    expect(k.saldo).toBe(123456);
  });

  it("hält Typ und Klasse getrennt", async () => {
    // Ein Depot, das der Nutzer ausdrücklich als verfügbar führt: der Typ sagt, was es
    // ist, die Klasse, ob es mitzählt. Ein Repository, das die Klasse aus dem Typ
    // ableitet, nähme ihm diese Wahl.
    await zahlungskontoRepository.speichern({
      id: "k9",
      bezeichnung: "Depot",
      typ: "Depot",
      klasse: "liquide",
      inhaberIds: [],
      saldo: 900,
    });
    const k = (await zahlungskontoRepository.alle()).find((x) => x.id === "k9")!;
    expect(k.typ).toBe("Depot");
    expect(k.klasse).toBe("liquide");
  });

  it("gibt einem Konto ohne gespeicherte Klasse den Vorschlag aus dem Typ", async () => {
    // Migration 40 belegt alles vor — aber eine Zeile, die auf anderem Weg hereinkommt,
    // soll nicht am Fehlen eines Feldes still aus den liquiden Mitteln fallen.
    const db = halter.lesen() as { execute: (sql: string, w?: unknown[]) => Promise<unknown> };
    await db.execute(
      `INSERT INTO zahlungskonto (id, bezeichnung, typ, klasse, inhaber_ids, kontostand)
       VALUES ($1, $2, $3, NULL, '[]', 0)`,
      ["k8", "Altes Depot", "Depot"],
    );
    const k = (await zahlungskontoRepository.alle()).find((x) => x.id === "k8")!;
    expect(k.klasse).toBe("investment");
  });

  it("führt ein neu gespeichertes Konto als aktiv", async () => {
    // Die Spaltenvorgabe, von oben gelesen. `speichern` schickt das Feld gar nicht mit —
    // ein neues Konto muss trotzdem geführt dastehen, sonst wäre jedes angelegte Konto
    // sofort stillgelegt.
    await zahlungskontoRepository.speichern({
      id: "ka", bezeichnung: "Neu", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0,
    });
    const k = (await zahlungskontoRepository.alle()).find((x) => x.id === "ka")!;
    expect(k.aktiv).toBe(true);
  });

  it("legt still und nimmt wieder auf", async () => {
    await zahlungskontoRepository.speichern({
      id: "kb", bezeichnung: "Alte Kasse", typ: "Bargeld", klasse: "liquide", inhaberIds: [], saldo: 0,
    });
    await zahlungskontoRepository.aktivSetzen("kb", false);
    const still = (await zahlungskontoRepository.alle()).find((x) => x.id === "kb")!;
    expect(still.aktiv).toBe(false);

    await zahlungskontoRepository.aktivSetzen("kb", true);
    const wieder = (await zahlungskontoRepository.alle()).find((x) => x.id === "kb")!;
    expect(wieder.aktiv).toBe(true);
  });

  it("macht ein stillgelegtes Konto durch Bearbeiten NICHT wieder aktiv", async () => {
    // Der Fall, wegen dem `aktiv` einen eigenen Schreibweg hat. `kontoAnlegen` dient auch
    // dem BEARBEITEN (mit `id`, über das ON CONFLICT) und baut ein Konto ohne dieses Feld;
    // stünde `aktiv` in der UPDATE-Klausel, holte jedes Umbenennen das Konto still zurück
    // in die Gegenwart — und niemand sähe der Aufrufstelle an, dass es passiert.
    await zahlungskontoRepository.speichern({
      id: "kc", bezeichnung: "Alt", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0,
    });
    await zahlungskontoRepository.aktivSetzen("kc", false);
    await zahlungskontoRepository.speichern({
      id: "kc", bezeichnung: "Umbenannt", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 500,
    });
    const k = (await zahlungskontoRepository.alle()).find((x) => x.id === "kc")!;
    expect(k.bezeichnung).toBe("Umbenannt");
    expect(k.saldo).toBe(500);
    expect(k.aktiv).toBe(false);
  });

  it("speichert eine Kategorie mit Elternbezug", async () => {
    await kategorieRepository.speichern({
      id: "k-eltern",
      name: "Wohnen",
      defaultCharakter: "Aufwand",
    });
    await kategorieRepository.speichern({
      id: "k-kind",
      name: "Miete",
      defaultCharakter: "Aufwand",
      elternId: "k-eltern",
    });
    const alle = await kategorieRepository.alle();
    expect(alle).toHaveLength(2);
    expect(alle.find((k) => k.id === "k-kind")?.elternId).toBe("k-eltern");
  });

  it("löscht eine Person wieder", async () => {
    await personRepository.speichern({ id: "p1", name: "Bruce", rolle: "hauptperson" });
    await personRepository.loeschen("p1");
    expect(await personRepository.alle()).toHaveLength(0);
  });

  it("aktualisiert beim erneuten Speichern derselben ID, statt zu doppeln", async () => {
    await personRepository.speichern({ id: "p1", name: "Bruce", rolle: "hauptperson" });
    await personRepository.speichern({ id: "p1", name: "Bruce W.", rolle: "hauptperson" });
    const alle = await personRepository.alle();
    expect(alle).toHaveLength(1);
    expect(alle[0].name).toBe("Bruce W.");
  });
});

describe("Budget-Repository", () => {
  it("macht die Rundreise — und liest nur monatliche", async () => {
    await budgetRepository.speichern({
      id: "b1", kategorieId: "k1", kontoId: "giro",
      betraege: [{ abMonat: "2026-08", betrag: 40000 }], art: "monatlich", start: "2026-08-01",
    });
    // Ein aufbauendes, das Migration 81 nicht überführen konnte (eine Id-Kollision): es
    // bleibt in der Tabelle, wird aber nicht gelesen — und laut gemeldet.
    const db = halter.lesen() as { execute: (sql: string, werte?: unknown[]) => Promise<unknown> };
    await db.execute("INSERT INTO budget (id, kategorie_id, konto_id, art, start) VALUES ($1, $2, $3, $4, $5)", ["b2", "k2", "tagesgeld", "aufbauend", "2026-01-01"]);
    const warnung = vi.spyOn(console, "warn").mockImplementation(() => {});
    // `speichern` rührt die Beträge nicht an — die Reihe hat ihren eigenen Weg. Genau
    // deshalb überlebt sie ein Bearbeiten von Konto oder Art.
    await budgetRepository.betragSpeichern("b1", { abMonat: "2026-08", betrag: 40000 });
    await budgetRepository.betragSpeichern("b1", { abMonat: "2026-10", betrag: 45000 });
    await budgetRepository.betragSpeichern("b2", { abMonat: "2026-01", betrag: 5000 });

    const alle = await budgetRepository.alle();
    expect(alle.map((b) => b.id)).toEqual(["b1"]);
    expect(warnung).toHaveBeenCalledWith(expect.any(String), ["b2"]);
    warnung.mockRestore();
    expect(alle[0].bezeichnung).toBeUndefined();
    expect(alle[0].traegtAb).toBeUndefined();

    const monatlich = alle.find((b) => b.id === "b1");
    // Aufsteigend — `betragImMonat` verlässt sich darauf.
    expect(monatlich?.betraege).toEqual([
      { abMonat: "2026-08", betrag: 40000 },
      { abMonat: "2026-10", betrag: 45000 },
    ]);
    expect(monatlich?.art).toBe("monatlich");
    expect(monatlich?.kontoId).toBe("giro");
  });

  // Die Stelle, an der `speichern` die Reihe auf den uebergebenen Stand zurechtstutzt:
  // was nicht mitkommt, faellt weg. Vorher stand die Monatsliste dafuer als
  // handgequotete Zeichenkette im SQL — jetzt sind es gebundene Platzhalter, und der
  // Test haelt fest, dass sich am Verhalten nichts geaendert hat.
  it("wirft beim Speichern die Beträge weg, die nicht mitkommen", async () => {
    await budgetRepository.speichern({
      id: "b9", kategorieId: "k9", kontoId: "giro", art: "monatlich", start: "2026-03-01",
      betraege: [
        { abMonat: "2026-03", betrag: 12000 },
        { abMonat: "2026-05", betrag: 13000 },
        { abMonat: "2026-07", betrag: 14000 },
      ],
    });

    await budgetRepository.speichern({
      id: "b9", kategorieId: "k9", kontoId: "giro", art: "monatlich", start: "2026-03-01",
      betraege: [{ abMonat: "2026-05", betrag: 13000 }],
    });

    const b = (await budgetRepository.alle()).find((x) => x.id === "b9");
    expect(b?.betraege).toEqual([{ abMonat: "2026-05", betrag: 13000 }]);
  });

  it("räumt die ganze Reihe, wenn kein Betrag mitkommt", async () => {
    await budgetRepository.speichern({
      id: "b10", kategorieId: "k10", kontoId: "giro", art: "monatlich", start: "2026-02-01",
      betraege: [{ abMonat: "2026-02", betrag: 7500 }],
    });

    await budgetRepository.speichern({
      id: "b10", kategorieId: "k10", kontoId: "giro", art: "monatlich", start: "2026-02-01",
      betraege: [],
    });

    const b = (await budgetRepository.alle()).find((x) => x.id === "b10");
    expect(b?.betraege).toEqual([]);
  });

  // Migration 90: die zweite Art, mit Name und Tragebeginn — und ohne Konto.
  it("schreibt ein Budget mit Übertrag samt Name und Tragebeginn und liest es zurück", async () => {
    const b = {
      id: "b-ueb", kategorieId: "k1", art: "uebertrag" as const, start: "2026-03-17",
      bezeichnung: "Hofseite", traegtAb: "2026-03-17", betraege: [{ abMonat: "2026-03", betrag: 5000 }],
    };
    await budgetRepository.speichern(b);
    const [gelesen] = await budgetRepository.alle();
    expect(gelesen).toEqual(b);
    expect("kontoId" in gelesen && gelesen.kontoId !== undefined).toBe(false);
    // Beim nächsten Speichern ohne die beiden Angaben sind sie weg — wie am Aggregat.
    await budgetRepository.speichern({ ...b, bezeichnung: undefined, traegtAb: undefined, kontoId: "giro" });
    const [danach] = await budgetRepository.alle();
    expect(danach).toMatchObject({ art: "uebertrag", kontoId: "giro" });
    expect(danach.bezeichnung).toBeUndefined();
    expect(danach.traegtAb).toBeUndefined();
    expect(danach.artwechsel).toBeUndefined();
    expect(danach.anfangsbestand).toBeUndefined();

    // Mitgebrachtes und die Wechsel der Art, aufsteigend; Speichern schreibt die Reihe ganz.
    const artwechsel = [{ abMonat: "2026-05", art: "monatlich" as const }, { abMonat: "2026-08", art: "uebertrag" as const }];
    await budgetRepository.speichern({ ...b, anfangsbestand: 30000, artwechsel });
    expect((await budgetRepository.alle()).find((x) => x.id === b.id)).toMatchObject({ anfangsbestand: 30000, artwechsel });
    await budgetRepository.speichern({ ...b, artwechsel: artwechsel.slice(0, 1) });
    expect((await budgetRepository.alle()).find((x) => x.id === b.id)!.artwechsel).toEqual(artwechsel.slice(0, 1));
  });

  it("löscht ein Budget", async () => {
    await budgetRepository.speichern({
      id: "b1", kategorieId: "k1", kontoId: "giro",
      betraege: [{ abMonat: "2026-08", betrag: 40000 }], art: "monatlich", start: "2026-08-01",
    });
    await budgetRepository.loeschen("b1");
    expect(await budgetRepository.alle()).toHaveLength(0);
  });
});

describe("Ledger-Repository", () => {
  it("speichert eine Ist-Buchung und liest sie zurück", async () => {
    await ledgerRepository.speichern({
      id: "i1", datum: "2026-06-01", betrag: -1500, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", kategorieId: "kat1",
    });
    const alle = await ledgerRepository.alle();
    expect(alle).toHaveLength(1);
    expect(alle[0].betrag).toBe(-1500);
    expect(alle[0].charakter).toBe("Aufwand");
    expect(alle[0].kategorieId).toBe("kat1");
  });

  it("hält das Vorzeichen exakt (Minor Units, kein Float)", async () => {
    await ledgerRepository.speichern({
      id: "i1", datum: "2026-06-01", betrag: -1, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell",
    });
    await ledgerRepository.speichern({
      id: "i2", datum: "2026-06-02", betrag: 999999, kontoId: "k1",
      charakter: "Ertrag", quelle: "manuell",
    });
    const summe = (await ledgerRepository.alle()).reduce((s, b) => s + b.betrag, 0);
    expect(summe).toBe(999998);
  });

  it("löscht eine Buchung", async () => {
    await ledgerRepository.speichern({
      id: "i1", datum: "2026-06-01", betrag: -1500, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell",
    });
    await ledgerRepository.loeschen("i1");
    expect(await ledgerRepository.alle()).toHaveLength(0);
  });

  it("trägt die Kategorie-Herkunft durch Schema und zurück", async () => {
    await ledgerRepository.speichern({
      id: "i1", datum: "2026-06-01", betrag: -1500, kontoId: "k1",
      charakter: "Aufwand", quelle: "import", kategorieId: "kat1", kategorieHerkunft: "manuell",
    });
    // Ohne Angabe: die Spalte ist NOT NULL, das Feld optional — der Adapter muss den
    // Default setzen, sonst schlägt das INSERT fehl statt still „automatisch" zu meinen.
    await ledgerRepository.speichern({
      id: "i2", datum: "2026-06-02", betrag: -200, kontoId: "k1",
      charakter: "Aufwand", quelle: "import", kategorieId: "kat2",
    });

    const nachId = new Map((await ledgerRepository.alle()).map((b) => [b.id, b]));
    expect(nachId.get("i1")?.kategorieHerkunft).toBe("manuell");
    expect(nachId.get("i2")?.kategorieHerkunft).toBe("automatisch");
  });

  it("überschreibt die Herkunft beim Aktualisieren derselben Buchung", async () => {
    const basis = {
      id: "i1", datum: "2026-06-01", betrag: -1500, kontoId: "k1",
      charakter: "Aufwand" as const, quelle: "import" as const, kategorieId: "kat1",
    };
    await ledgerRepository.speichern({ ...basis, kategorieHerkunft: "automatisch" });
    await ledgerRepository.speichern({ ...basis, kategorieId: "kat2", kategorieHerkunft: "manuell" });

    const alle = await ledgerRepository.alle();
    expect(alle).toHaveLength(1);
    // Fehlte die Spalte im ON-CONFLICT-Zweig, bliebe hier „automatisch" stehen — und die
    // Korrektur wäre beim nächsten Abgleich wieder weg.
    expect(alle[0].kategorieHerkunft).toBe("manuell");
    expect(alle[0].kategorieId).toBe("kat2");
  });
});

describe("Vertrag- und Zahlungsregel-Repository", () => {
  it("speichert einen Vertrag mit Laufzeitfeldern", async () => {
    await vertragRepository.speichern({
      id: "v1", anbieter: "Petrossen", beginn: "2026-01-01",
      verlaengerung: "automatisch", verlaengerungMonate: 12,
      mindestlaufzeitMonate: 12, kuendigungsfristMonate: 3,
    });
    const [v] = await vertragRepository.alle();
    expect(v.anbieter).toBe("Petrossen");
    expect(v.mindestlaufzeitMonate).toBe(12);
    expect(v.kuendigungsfristMonate).toBe(3);
    expect(v.verlaengerung).toBe("automatisch");
  });

  it("speichert die Zahlung am Vertrag und liest sie als Regel der Planung zurück", async () => {
    await vertragRepository.speichern({
      id: "v1", anbieter: "Tollgreve", beginn: "2026-01-01", verlaengerung: "keine",
      kategorieId: undefined,
      zahlung: { betrag: -90000, rhythmus: "monatlich", ersteZahlung: "2026-01-03", charakter: "Aufwand" },
    });
    const [v] = await vertragRepository.alle();
    expect(v.zahlung).toEqual({
      betrag: -90000, rhythmus: "monatlich", ersteZahlung: "2026-01-03", charakter: "Aufwand",
      kontoId: undefined, gegenkontoId: undefined,
    });
    const [z] = await zahlungsregelRepository.alle();
    // Eine Regel je Vertrag: sie trägt seine Id und seinen Namen.
    expect(z).toMatchObject({
      id: "v1", vertragId: "v1", bezeichnung: "Tollgreve",
      betrag: -90000, rhythmus: "monatlich", startdatum: "2026-01-03", charakter: "Aufwand",
    });
  });

  it("baut aus einem Vertrag ohne Zahlung keine Regel", async () => {
    await vertragRepository.speichern({
      id: "v1", anbieter: "Ummelt", beginn: "2026-01-01", verlaengerung: "keine",
    });
    expect((await vertragRepository.alle())[0].zahlung).toBeUndefined();
    expect(await zahlungsregelRepository.alle()).toHaveLength(0);
  });

  it("löscht mit dem Vertrag seine Zahlung", async () => {
    await vertragRepository.speichern({
      id: "v1", anbieter: "Wiebold", beginn: "2026-01-01", verlaengerung: "keine",
      zahlung: { betrag: -100, rhythmus: "monatlich", ersteZahlung: "2026-01-01", charakter: "Aufwand" },
    });
    await vertragRepository.loeschen("v1");
    expect(await vertragRepository.alle()).toHaveLength(0);
    expect(await zahlungsregelRepository.alle()).toHaveLength(0);
  });

  it("gibt der Regel das Ende ihres Vertrags mit — ein gekündigter Vertrag plant nicht weiter", async () => {
    await vertragRepository.speichern({
      id: "v1", anbieter: "Ohlert", beginn: "2025-01-01", verlaengerung: "keine", ende: "2026-03-31",
      zahlung: { betrag: -2500, rhythmus: "monatlich", ersteZahlung: "2025-01-15", charakter: "Aufwand" },
    });
    await vertragRepository.speichern({
      id: "v2", anbieter: "Pagel", beginn: "2025-01-01", verlaengerung: "keine",
      zahlung: { betrag: -1000, rhythmus: "monatlich", ersteZahlung: "2025-01-01", charakter: "Aufwand" },
    });
    expect((await vertragRepository.alle()).find((v) => v.id === "v1")?.ende).toBe("2026-03-31");
    const regeln = new Map((await zahlungsregelRepository.alle()).map((r) => [r.id, r]));
    expect(regeln.get("v1")?.vertragsende).toBe("2026-03-31");
    expect(regeln.get("v2")?.vertragsende).toBeUndefined();
  });
});

describe("Rücklagen-Repository", () => {
  it("speichert eine Rücklage samt Rücklagenkonto", async () => {
    await ruecklagenRepository.speichern({
      id: "g1", bezeichnung: "Waschmaschine", beginn: "2024-01-01",
      ziel: 60000, fristMonate: 120, kontoId: "k-tagesgeld",
    });
    const [g] = await ruecklagenRepository.alle();
    expect(g.bezeichnung).toBe("Waschmaschine");
    expect(g.ziel).toBe(60000);
    expect(g.fristMonate).toBe(120);
    expect(g.beginn).toBe("2024-01-01");
    expect(g.kontoId).toBe("k-tagesgeld");
  });

  it("liefert ohne Zuordnung undefined statt eines leeren Strings", async () => {
    await ruecklagenRepository.speichern({
      id: "g1", bezeichnung: "Ohne Konto", beginn: "2024-01-01",
      ziel: 100, fristMonate: 12,
    });
    const [g] = await ruecklagenRepository.alle();
    expect(g.kontoId).toBeUndefined();
  });

  it("speichert Kauf und Nutzungsdauer und nimmt sie beim nächsten Speichern ohne wieder weg (Migration 82)", async () => {
    const r = { id: "g1", bezeichnung: "Wellmers", beginn: "2026-01-01", ziel: 120000, fristMonate: 36 };
    await ruecklagenRepository.speichern({ ...r, kauf: { datum: "2024-03-15", preis: 120000, nutzungsdauerMonate: 60 } });
    expect((await ruecklagenRepository.alle())[0].kauf).toEqual({ datum: "2024-03-15", preis: 120000, nutzungsdauerMonate: 60 });
    // Die anderen Felder bleiben, wie sie waren.
    expect((await ruecklagenRepository.alle())[0]).toMatchObject({ ziel: 120000, fristMonate: 36 });
    await ruecklagenRepository.speichern(r);
    expect((await ruecklagenRepository.alle())[0].kauf).toBeUndefined();
  });

  it("löscht eine Rücklage", async () => {
    await ruecklagenRepository.speichern({
      id: "g1", bezeichnung: "X", beginn: "2024-01-01",
      ziel: 100, fristMonate: 12,
    });
    await ruecklagenRepository.loeschen("g1");
    expect(await ruecklagenRepository.alle()).toHaveLength(0);
  });

  // Migration 76: eine beendete Rücklage bleibt in der Tabelle und ist trotzdem für
  // jede laufende Rechnung weg. Ihre Spur ist die Ausbuchung, samt dem Zyklus davor.
  it("liefert eine beendete Rücklage nicht mehr aus, ihre Ausbuchung mit Zyklus und Namen schon", async () => {
    await ruecklagenRepository.speichern({ id: "g3", bezeichnung: "Reisekasse", beginn: "2024-01-01", rate: 5000 });
    await ruecklagenRepository.ausbuchungSpeichern({
      id: "a1", ruecklageId: "g3", datum: "2024-07-10", betrag: 28000,
      zyklusBeginn: "2024-01-01", zyklusRate: 5000,
    });
    await ruecklagenRepository.speichern({ id: "g3", bezeichnung: "Reisekasse", beginn: "2024-01-01", rate: 5000, beendetAm: "2024-07-10" });

    expect(await ruecklagenRepository.alle()).toHaveLength(0);
    const [a] = await ruecklagenRepository.ausbuchungen();
    expect(a).toMatchObject({ zyklusBeginn: "2024-01-01", zyklusRate: 5000, bezeichnung: "Reisekasse" });
    // Die Form „mit Ziel" war es nicht: ihre Spalten kommen als undefined, nicht als 0.
    expect(a.zyklusZiel).toBeUndefined();
  });

  // Der Leseweg für die Geschichte: nur die beendeten, mit dem Tag ihres Endes, jüngste
  // zuerst — und `alle()` bleibt dabei unberührt.
  it("liefert über beendete() genau die beendeten Rücklagen, jüngste zuerst", async () => {
    await ruecklagenRepository.speichern({ id: "h1", bezeichnung: "Lindtner", beginn: "2023-01-01", rate: 4000, beendetAm: "2023-09-02" });
    await ruecklagenRepository.speichern({ id: "h2", bezeichnung: "Moravek", beginn: "2024-01-01", rate: 2500, beendetAm: "2025-02-11" });
    await ruecklagenRepository.speichern({ id: "h3", bezeichnung: "Quandel", beginn: "2024-01-01", ziel: 90000, fristMonate: 36 });

    const beendet = await ruecklagenRepository.beendete();
    expect(beendet.map((r) => [r.id, r.beendetAm])).toEqual([["h2", "2025-02-11"], ["h1", "2023-09-02"]]);
    expect(beendet[0]).toMatchObject({ bezeichnung: "Moravek", rate: 2500, beginn: "2024-01-01" });
    expect((await ruecklagenRepository.alle()).map((r) => r.id)).toEqual(["h3"]);
  });

  // Die freie Form. Ihre drei Spalten stehen auf NULL, und das muss durch das Mapping
  // hindurch als `undefined` ankommen — nicht als 0, sonst hätte sie ein Ziel von 0 und
  // `hatZiel` fiele auf die falsche Seite.
  it("speichert eine Rücklage ohne Ziel, nur mit Rate", async () => {
    await ruecklagenRepository.speichern({
      id: "g2", bezeichnung: "Urlaubskasse", beginn: "2024-01-01", rate: 5000,
    });
    const [g] = await ruecklagenRepository.alle();
    expect(g.rate).toBe(5000);
    expect(g.ziel).toBeUndefined();
    expect(g.fristMonate).toBeUndefined();
  });

  it("hält Ausbuchungen samt Buchungsverknüpfung fest", async () => {
    await ruecklagenRepository.speichern({
      id: "g1", bezeichnung: "Waschmaschine", beginn: "2024-01-01", ziel: 60000, fristMonate: 120,
    });
    await ruecklagenRepository.ausbuchungSpeichern({
      id: "a1", ruecklageId: "g1", datum: "2026-05-04", betrag: 62000, istbuchungId: "b1",
    });
    const [a] = await ruecklagenRepository.ausbuchungen();
    expect(a.betrag).toBe(62000);
    expect(a.istbuchungId).toBe("b1");
  });

  // Migration 79: Fundfenster und Reihe kommen mit, und eine Rücklage, die sie nicht
  // nennt, liest sich wie jede bisherige.
  it("liefert ohne Angabe kein Fundfenster und eine leere Reihe", async () => {
    await ruecklagenRepository.speichern({ id: "s1", bezeichnung: "Halvorsen", beginn: "2025-01-01", rate: 3000 });
    const [r] = await ruecklagenRepository.alle();
    expect(r.findetAb).toBeUndefined();
    expect(r.raten).toEqual([]);
  });

  it("schreibt das Fundfenster und liest es zurück", async () => {
    await ruecklagenRepository.speichern({ id: "s2", bezeichnung: "Wennemann", beginn: "2025-01-01", rate: 3000, findetAb: "2025-04-01" });
    const [r] = await ruecklagenRepository.alle();
    expect(r).toMatchObject({ findetAb: "2025-04-01" });
  });

  // Seit Migration 90 gibt es die Sorte „läuft weiter" nicht mehr. Steht trotzdem eine da,
  // hat die Migration sie nicht abräumen können: sie wird nicht gelesen (ihr Budget steht
  // schon bei den Budgets, sie zählte sonst zweimal) und laut gemeldet.
  it("liest eine stehengebliebene Rücklage der früheren Sorte nicht und meldet sie", async () => {
    await ruecklagenRepository.speichern({ id: "s3", bezeichnung: "Krusenbaum", beginn: "2025-01-01", rate: 3000 });
    const db = halter.lesen() as { execute: (sql: string, werte?: unknown[]) => Promise<unknown> };
    await db.execute("INSERT INTO ruecklage (id, bezeichnung, beginn, art) VALUES ($1, $2, $3, $4)", ["s-alt", "Tellwick", "2025-01-01", "fortlaufend"]);
    const warnung = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await ruecklagenRepository.alle()).map((r) => r.id)).toEqual(["s3"]);
    expect(warnung).toHaveBeenCalledWith(expect.any(String), ["s-alt"]);
    warnung.mockRestore();
  });

  it("führt die Reihe der Raten über ihren eigenen Weg, aufsteigend nach Monat", async () => {
    await ruecklagenRepository.speichern({ id: "s4", bezeichnung: "Pfannkuch", beginn: "2025-01-01", rate: 3000 });
    await ruecklagenRepository.speichern({ id: "s5", bezeichnung: "Querfurt", beginn: "2025-01-01", rate: 1000 });
    await ruecklagenRepository.rateSpeichern("s4", { abMonat: "2025-06", betrag: 4000 });
    await ruecklagenRepository.rateSpeichern("s4", { abMonat: "2025-01", betrag: 3000 });
    await ruecklagenRepository.rateSpeichern("s5", { abMonat: "2025-01", betrag: 1000 });
    // Derselbe Monat ein zweites Mal überschreibt, statt eine zweite Zeile anzulegen.
    await ruecklagenRepository.rateSpeichern("s4", { abMonat: "2025-06", betrag: 4500 });

    const jeId = new Map((await ruecklagenRepository.alle()).map((r) => [r.id, r.raten]));
    expect(jeId.get("s4")).toEqual([{ abMonat: "2025-01", betrag: 3000 }, { abMonat: "2025-06", betrag: 4500 }]);
    expect(jeId.get("s5")).toEqual([{ abMonat: "2025-01", betrag: 1000 }]);

    await ruecklagenRepository.rateLoeschen("s4", "2025-06");
    const [nachher] = (await ruecklagenRepository.alle()).filter((r) => r.id === "s4");
    expect(nachher.raten).toEqual([{ abMonat: "2025-01", betrag: 3000 }]);
  });

  // Warum `speichern` die Reihe nicht anfasst: wer die Rücklage aus einer Eingabe neu
  // baut, bringt keine Reihe mit — und hätte sie sonst mit dem ersten Bearbeiten gelöscht.
  it("lässt die Reihe stehen, wenn die Rücklage ohne sie gespeichert wird", async () => {
    await ruecklagenRepository.speichern({ id: "s6", bezeichnung: "Ellerbrock", beginn: "2025-01-01", rate: 2000 });
    await ruecklagenRepository.rateSpeichern("s6", { abMonat: "2025-01", betrag: 2000 });
    await ruecklagenRepository.speichern({ id: "s6", bezeichnung: "Ellerbrock", beginn: "2025-01-01", rate: 2500, raten: [] });
    const [r] = await ruecklagenRepository.alle();
    expect(r.raten).toEqual([{ abMonat: "2025-01", betrag: 2000 }]);
  });

  it("nimmt Reihe und Zuordnungen beim Löschen mit, auch ohne Fremdschlüssel", async () => {
    await ruecklagenRepository.speichern({ id: "s7", bezeichnung: "Gerdesmeyer", beginn: "2025-01-01", rate: 2000 });
    await ruecklagenRepository.rateSpeichern("s7", { abMonat: "2025-01", betrag: 2000 });
    await zuordnungRuecklageRepository.setzen({ istbuchungId: "b-gerdesmeyer", ruecklageId: "s7" });
    await ruecklagenRepository.loeschen("s7");
    expect(db.exec("SELECT COUNT(*) FROM ruecklage_rate")[0].values[0][0]).toBe(0);
    expect(await zuordnungRuecklageRepository.alle()).toEqual([]);
  });
});

describe("Rücklagenzuordnung-Repository", () => {
  // Mit eingeschalteten Fremdschlüsseln wie in der App: sql.js hat sie AUS, und die
  // CASCADE-Regeln der Tabelle sind ein Teil dessen, was hier geprüft wird.
  async function mitBestand() {
    db.run("PRAGMA foreign_keys = ON");
    db.run("INSERT INTO kategorie (id, name, default_charakter) VALUES ('kat-x','Haushalt','Aufwand'), ('kat-y','Freizeit','Aufwand')");
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, inhaber_ids) VALUES ('k1','Girokonto','Giro','[]')");
    db.run(
      "INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle) VALUES ('b1','2025-08-04',-12000,'k1','Aufwand','manuell'), ('b2','2025-08-05',-3000,'k1','Aufwand','manuell')",
    );
    await ruecklagenRepository.speichern({ id: "rz-a", bezeichnung: "Achterberg", beginn: "2025-01-01", rate: 2000 });
    await ruecklagenRepository.speichern({ id: "rz-b", bezeichnung: "Bolwerk", beginn: "2025-01-01", rate: 3000 });
  }

  it("setzt je Anteil eine Zuordnung und liest sie ohne leere Strings zurück", async () => {
    await mitBestand();
    await zuordnungRuecklageRepository.setzen({ istbuchungId: "b1", kategorieId: "kat-x", ruecklageId: "rz-a" });
    await zuordnungRuecklageRepository.setzen({ istbuchungId: "b1", kategorieId: "kat-y", ruecklageId: "rz-b" });
    await zuordnungRuecklageRepository.setzen({ istbuchungId: "b2" });
    expect(await zuordnungRuecklageRepository.alle()).toEqual([
      { istbuchungId: "b1", kategorieId: "kat-x", ruecklageId: "rz-a" },
      { istbuchungId: "b1", kategorieId: "kat-y", ruecklageId: "rz-b" },
      // Ganze Buchung, ausdrücklich keine Rücklage — beides als `undefined`, nicht als "".
      { istbuchungId: "b2", kategorieId: undefined, ruecklageId: undefined },
    ]);
  });

  it("ersetzt die Zuordnung desselben Anteils, statt eine zweite anzulegen", async () => {
    await mitBestand();
    await zuordnungRuecklageRepository.setzen({ istbuchungId: "b1", kategorieId: "kat-x", ruecklageId: "rz-a" });
    await zuordnungRuecklageRepository.setzen({ istbuchungId: "b1", kategorieId: "kat-x", ruecklageId: "rz-b" });
    // Auch für die ganze Buchung, wo `kategorie_id` NULL ist — der Fall, den ein
    // gewöhnlicher UNIQUE-Index durchliesse.
    await zuordnungRuecklageRepository.setzen({ istbuchungId: "b2", ruecklageId: "rz-a" });
    await zuordnungRuecklageRepository.setzen({ istbuchungId: "b2", ruecklageId: "rz-b" });
    expect(await zuordnungRuecklageRepository.alle()).toEqual([
      { istbuchungId: "b1", kategorieId: "kat-x", ruecklageId: "rz-b" },
      { istbuchungId: "b2", kategorieId: undefined, ruecklageId: "rz-b" },
    ]);
  });

  it("entfernt genau den einen Anteil", async () => {
    await mitBestand();
    await zuordnungRuecklageRepository.setzen({ istbuchungId: "b1", kategorieId: "kat-x", ruecklageId: "rz-a" });
    await zuordnungRuecklageRepository.setzen({ istbuchungId: "b1", ruecklageId: "rz-b" });
    await zuordnungRuecklageRepository.entfernen("b1");
    expect(await zuordnungRuecklageRepository.alle()).toEqual([{ istbuchungId: "b1", kategorieId: "kat-x", ruecklageId: "rz-a" }]);
    await zuordnungRuecklageRepository.entfernen("b1", "kat-x");
    expect(await zuordnungRuecklageRepository.alle()).toEqual([]);
  });

  it("verliert die Zuordnung mit ihrer Buchung, ihrer Kategorie oder ihrer Rücklage", async () => {
    await mitBestand();
    await zuordnungRuecklageRepository.setzen({ istbuchungId: "b1", kategorieId: "kat-x", ruecklageId: "rz-a" });
    await zuordnungRuecklageRepository.setzen({ istbuchungId: "b1", kategorieId: "kat-y", ruecklageId: "rz-b" });
    await zuordnungRuecklageRepository.setzen({ istbuchungId: "b2", ruecklageId: "rz-b" });

    db.run("DELETE FROM kategorie WHERE id = 'kat-x'");
    expect((await zuordnungRuecklageRepository.alle()).map((z) => z.kategorieId ?? "-")).toEqual(["kat-y", "-"]);
    db.run("DELETE FROM ist_buchung WHERE id = 'b2'");
    expect((await zuordnungRuecklageRepository.alle()).map((z) => z.istbuchungId)).toEqual(["b1"]);
    db.run("DELETE FROM ruecklage WHERE id = 'rz-b'");
    expect(await zuordnungRuecklageRepository.alle()).toEqual([]);
  });

  it("weist eine Zuordnung auf eine Buchung ab, die es nicht gibt", async () => {
    await mitBestand();
    await expect(zuordnungRuecklageRepository.setzen({ istbuchungId: "gibt-es-nicht", ruecklageId: "rz-a" })).rejects.toThrow(
      /FOREIGN KEY/,
    );
  });
});

describe("Einstellungen-Repository", () => {
  it("liefert vor dem ersten Schreiben nichts und danach den Wert", async () => {
    expect(await einstellungenRepository.lesen()).toEqual({});
    await einstellungenRepository.schreiben("locale", "de-DE");
    expect(await einstellungenRepository.lesen()).toEqual({ locale: "de-DE" });
  });

  it("überschreibt denselben Schlüssel, statt eine zweite Zeile anzulegen", async () => {
    await einstellungenRepository.schreiben("locale", "de-DE");
    await einstellungenRepository.schreiben("locale", "en-US");
    await einstellungenRepository.schreiben("waehrung", "USD");
    expect(await einstellungenRepository.lesen()).toEqual({ locale: "en-US", waehrung: "USD" });
  });
});

describe("Vormerkungen", () => {
  const vormerkung = (over: Record<string, unknown> = {}) => ({
    id: "vm1", zahlungskontoId: "k1", betrag: -2500, waehrung: "EUR",
    gegenpartei: "Kesselmann", verwendungszweck: "Kartenzahlung",
    erfasstAm: "2026-09-05T20:00:00.000Z", ...over,
  });

  it("haelt eine Vormerkung ueber die Rundreise — auch ohne Datum", () => {
    // Eine noch nicht gebuchte CAMT-Zeile kann ganz ohne Datum kommen. Das ist kein
    // Fehler, sondern eine Vormerkung ohne Termin, und die Spalte ist deshalb nullable.
    return vormerkungRepository
      .ersetzen("k1", [vormerkung(), vormerkung({ id: "vm2", datum: "2026-09-06" })])
      .then(() => vormerkungRepository.alle())
      .then((alle) => {
        expect(alle).toHaveLength(2);
        // Ohne Datum zuerst: was die Bank ohne Termin meldet, ist das Naechste.
        expect(alle[0].id).toBe("vm1");
        expect(alle[0].datum).toBeUndefined();
        expect(alle[0].gegenpartei).toBe("Kesselmann");
        expect(alle[1].datum).toBe("2026-09-06");
      });
  });

  it("haelt Glaeubiger-ID und Gegen-IBAN ueber die Rundreise, und leer bleibt leer", async () => {
    await vormerkungRepository.ersetzen("k1", [
      vormerkung({ glaeubigerId: "DE98ZZZ09999999903", gegenparteiIban: "DE66999999970000000003" }),
      vormerkung({ id: "vm2" }),
    ]);
    const alle = await vormerkungRepository.alle();
    const mit = alle.find((v) => v.id === "vm1");
    expect(mit?.glaeubigerId).toBe("DE98ZZZ09999999903");
    expect(mit?.gegenparteiIban).toBe("DE66999999970000000003");
    const ohne = alle.find((v) => v.id === "vm2");
    expect(ohne?.glaeubigerId).toBeUndefined();
    expect(ohne?.gegenparteiIban).toBeUndefined();
  });

  /**
   * Die einzige Schreiboperation, und sie ist der ganze Umgang mit Vormerkungen: was die
   * Bank nicht mehr meldet, gibt es nicht mehr. Fortzuschreiben ergaebe eine Liste, die
   * nur waechst und deren Eintraege nie enden.
   */
  it("ersetzt den Bestand eines Kontos vollstaendig", async () => {
    await vormerkungRepository.ersetzen("k1", [vormerkung(), vormerkung({ id: "vm2" })]);
    await vormerkungRepository.ersetzen("k1", [vormerkung({ id: "vm3", betrag: -900 })]);

    const alle = await vormerkungRepository.alle();
    expect(alle.map((v) => v.id)).toEqual(["vm3"]);
  });

  it("schreibt auch eine LEERE Liste — „nichts mehr offen\" ist eine Aussage", async () => {
    await vormerkungRepository.ersetzen("k1", [vormerkung()]);
    await vormerkungRepository.ersetzen("k1", []);
    expect(await vormerkungRepository.alle()).toEqual([]);
  });

  it("laesst die Vormerkungen der anderen Konten stehen", async () => {
    await vormerkungRepository.ersetzen("k1", [vormerkung()]);
    await vormerkungRepository.ersetzen("k2", [vormerkung({ id: "vm9", zahlungskontoId: "k2" })]);
    await vormerkungRepository.ersetzen("k1", []);

    const alle = await vormerkungRepository.alle();
    expect(alle.map((v) => v.id)).toEqual(["vm9"]);
  });
});

describe("Import-Repositories", () => {
  const umsatz = (over: Record<string, unknown> = {}) => ({
    id: "u1", laufId: "l1", zahlungskontoId: "k1", buchungstag: "2026-01-05",
    betrag: -500, waehrung: "EUR", gegenpartei: "Rewe", verwendungszweck: "Einkauf",
    rohHash: "h1", status: "neu" as const, ...over,
  });

  it("speichert einen Lauf und seine Umsätze und liest sie je Lauf", async () => {
    await importLaufRepository.speichern({
      id: "l1", quelle: "finanzguru", zeitpunkt: "2026-01-06T10:00:00Z",
      eingelesen: 1, neu: 1, duplikate: 0,
    });
    await umsatzRepository.anlegenViele([umsatz()]);
    const laeufe = await importLaufRepository.alle();
    expect(laeufe).toHaveLength(1);
    const ausLauf = await umsatzRepository.nachLauf("l1");
    expect(ausLauf).toHaveLength(1);
    expect(ausLauf[0].gegenpartei).toBe("Rewe");
  });

  it("liefert offene Umsätze samt ihrer Belege", async () => {
    // Der Lauf gehoert dazu: erst er sagt, aus welcher QUELLE ein Beleg kam, und die
    // Quelle ist die eine Haelfte des Schluessels.
    await importLaufRepository.speichern({
      id: "l1", quelle: "finanzguru", zeitpunkt: "2026-01-06T10:00:00Z",
      eingelesen: 2, neu: 2, duplikate: 0,
    });
    await umsatzRepository.anlegenViele([
      umsatz({ id: "u1", rohHash: "h1", nativeId: "n1" }),
      umsatz({ id: "u2", rohHash: "h2" }),
    ]);
    expect(await umsatzRepository.offene()).toHaveLength(2);
    // Jede Zahlung traegt ihren Beleg, und der Beleg weiss, aus welcher Quelle er kam —
    // daran haengt sein Rang beim Zusammenfuehren.
    const alle = await umsatzRepository.alle();
    expect(alle.flatMap((u) => u.belege ?? []).map((b) => b.quelle)).toEqual([
      "finanzguru",
      "finanzguru",
    ]);
  });

  it("löscht einen Umsatz", async () => {
    await umsatzRepository.anlegen(umsatz());
    await umsatzRepository.loeschen("u1");
    expect(await umsatzRepository.alle()).toHaveLength(0);
  });

  /**
   * Die vier CAMT-Angaben aus Migration 67 gehen durch vier Stellen, an denen ein Fehler
   * nicht knallt, sondern still das Falsche tut: Spaltenliste, Platzhalter-Nummern,
   * Werteliste, SELECT. Ein verrutschtes `$` vertauscht zwei Werte und faellt nirgends
   * auf — die Felder sind alle vom selben Typ und heute liest sie niemand.
   */
  it("haelt die vier CAMT-Angaben ueber die Rundreise", async () => {
    await umsatzRepository.anlegen(
      umsatz({
        eintragReferenz: "NTRY-4711",
        bankBuchungscode: "NTRF+117",
        transaktionsId: "TX-2026-0042",
        strukturierteReferenz: "RF18539007547034",
      }),
    );
    const [u] = await umsatzRepository.alle();
    expect(u.eintragReferenz).toBe("NTRY-4711");
    expect(u.bankBuchungscode).toBe("NTRF+117");
    expect(u.transaktionsId).toBe("TX-2026-0042");
    expect(u.strukturierteReferenz).toBe("RF18539007547034");
  });

  it("haelt die Sammelposten ueber die Rundreise — als JSON-Text", async () => {
    await umsatzRepository.anlegen(
      umsatz({
        gegenpartei: "",
        betrag: -125000,
        sammelposten: [
          { betrag: -45000, gegenpartei: "Kesselmann", verwendungszweck: "Abschlag" },
          { betrag: -80000, gegenpartei: "Ohlert" },
        ],
      }),
    );
    const [u] = await umsatzRepository.alle();
    expect(u.sammelposten).toHaveLength(2);
    expect(u.sammelposten?.[0].gegenpartei).toBe("Kesselmann");
    expect(u.sammelposten?.[0].betrag).toBe(-45000);
    expect(u.sammelposten?.[1].verwendungszweck).toBeUndefined();
  });

  /**
   * Elf weitere Spalten aus Migration 69, und dieselbe Gefahr wie bei den vier davor: ein
   * verrutschtes `$` vertauscht zwei Werte, und weil heute niemand sie liest, faellt das
   * erst auf, wenn Jahre spaeter jemand eine Auswertung darauf baut.
   */
  it("haelt alles, was die Bank sonst noch sagt, ueber die Rundreise", async () => {
    await umsatzRepository.anlegen(
      umsatz({
        buchungsstand: "PDNG",
        istStorno: true,
        originalBetrag: -2499,
        originalWaehrung: "USD",
        wechselkurs: 1.0842,
        gebuehrBetrag: -175,
        gebuehrWaehrung: "EUR",
        ruecklaufCode: "AC04",
        ruecklaufText: "Konto aufgeloest",
        kundenreferenz: "NONREF",
        bankfelder: { transactionType: "NTRF", batch: { numberOfTransactions: 3 } },
      }),
    );
    const [u] = await umsatzRepository.alle();
    expect(u.buchungsstand).toBe("PDNG");
    expect(u.istStorno).toBe(true);
    expect([u.originalBetrag, u.originalWaehrung, u.wechselkurs]).toEqual([-2499, "USD", 1.0842]);
    expect([u.gebuehrBetrag, u.gebuehrWaehrung]).toEqual([-175, "EUR"]);
    expect([u.ruecklaufCode, u.ruecklaufText]).toEqual(["AC04", "Konto aufgeloest"]);
    expect(u.kundenreferenz).toBe("NONREF");
    expect(u.bankfelder).toEqual({ transactionType: "NTRF", batch: { numberOfTransactions: 3 } });
  });

  it("haelt „kein Storno\" und „nicht gesagt\" auseinander", async () => {
    // SQLite kennt kein Boolean. Ohne die Unterscheidung waere jede Zeile, ueber die die
    // Bank nichts gesagt hat, ein ausdrueckliches „kein Storno" — und das ist eine
    // Behauptung, die niemand aufgestellt hat.
    await umsatzRepository.anlegen(umsatz({ id: "u1", istStorno: false }));
    await umsatzRepository.anlegen(umsatz({ id: "u2", rohHash: "h2" }));
    const alle = await umsatzRepository.alle();
    expect(alle.find((u) => u.id === "u1")?.istStorno).toBe(false);
    expect(alle.find((u) => u.id === "u2")?.istStorno).toBeUndefined();
  });

  it("macht aus keinen Sammelposten undefined und nicht eine leere Liste", async () => {
    // Sonst waeren „keine Sammelbuchung" und „eine Sammelbuchung ohne Zahlungen darin"
    // dieselbe Zelle. Das zweite gibt es nicht.
    await umsatzRepository.anlegen(umsatz({ id: "u1", sammelposten: [] }));
    await umsatzRepository.anlegen(umsatz({ id: "u2", rohHash: "h2" }));
    const alle = await umsatzRepository.alle();
    expect(alle.every((u) => u.sammelposten === undefined)).toBe(true);
  });

  it("haengt einen zweiten Beleg an, statt den ersten zu ueberschreiben", async () => {
    await umsatzRepository.anlegen(umsatz({ bankBuchungscode: "NTRF+117" }));
    await umsatzRepository.belegAnhaengen(
      "u1",
      umsatz({
        id: "u2",
        bankBuchungscode: "ANDERS+999",
        strukturierteReferenz: "RF18539007547034",
        zweckCode: "SALA",
      }),
    );
    const alle = await umsatzRepository.alle();
    // EINE Zahlung, zwei Belege — nicht zwei Zahlungen.
    expect(alle).toHaveLength(1);
    expect(alle[0].belege).toHaveLength(2);
    // Beide Belege haben hier denselben Lauf und damit denselben Rang; dann entscheidet
    // die Ordnung, und der erste bleibt vorn. Was FEHLTE, kommt trotzdem dazu.
    expect(alle[0].bankBuchungscode).toBe("NTRF+117");
    expect(alle[0].strukturierteReferenz).toBe("RF18539007547034");
    expect(alle[0].zweckCode).toBe("SALA");
  });

  it("laesst den ersten Beleg dabei unangetastet", async () => {
    // Die Zusicherung, um die es geht: `umsatz_roh` wird nach dem Anlegen nicht mehr
    // beschrieben. Vorher gab es dafuer eine Ausnahme (`ergaenzen`); jetzt gibt es keine.
    await umsatzRepository.anlegen(umsatz({ bankBuchungscode: "NTRF+117" }));
    await umsatzRepository.belegAnhaengen("u1", umsatz({ id: "u2", bankBuchungscode: "ANDERS+999" }));
    const zeilen = db.exec("SELECT bank_buchungscode FROM umsatz_roh WHERE id = 'u1'");
    expect(zeilen[0].values[0][0]).toBe("NTRF+117");
  });

  it("hält Vorschlag und Ist-Buchungs-Verknüpfung über die Rundreise", async () => {
    await umsatzRepository.anlegen(
      umsatz({
        vorschlag: { kategorieId: "kat1", charakter: "Aufwand", quelle: "remapping" },
        istbuchungId: "i1",
      }),
    );
    const [u] = await umsatzRepository.alle();
    expect(u.vorschlag?.kategorieId).toBe("kat1");
    expect(u.vorschlag?.quelle).toBe("remapping");
    expect(u.istbuchungId).toBe("i1");
  });
});

/**
 * Erkennungsregel und Zuordnung (Migration 19). Beides geht durch eine JSON-Textspalte
 * bzw. eine NULL-tragende Spalte, deren Bedeutung leicht verloren geht — genau die zwei
 * Stellen, an denen ein Mapping-Fehler nicht knallt, sondern still das Falsche tut.
 */
describe("Vertragszuordnung — Persistenz", () => {
  it("hält typisierte Merkmale und alle Grenzen über die Rundreise", async () => {
    await erkennungRepository.speichern({
      vertragId: "v1",
      merkmale: [
        { art: "glaeubigerId", muster: "DE98ZZZ09999999999" },
        { art: "empfaenger", muster: "petrossen*" },
      ],
      betragVon: 1000,
      betragBis: 2000,
      gueltigAb: "2025-01-01",
      gueltigBis: "2026-12-31",
      kontoId: "k1",
    });
    const [e] = await erkennungRepository.alle();
    expect(e.merkmale).toEqual([
      { art: "glaeubigerId", muster: "DE98ZZZ09999999999" },
      { art: "empfaenger", muster: "petrossen*" },
    ]);
    expect(e.betragVon).toBe(1000);
    expect(e.gueltigBis).toBe("2026-12-31");
    expect(e.kontoId).toBe("k1");
  });

  /**
   * Das Format der ersten Fassung: eine flache Liste von Schlüsseln ohne Art. So stehen
   * die Regeln in Datenbanken, die vor der Typisierung angelegt wurden — der Leser muss
   * sie noch verstehen und die Art an der Form des Werts erraten.
   */
  it("liest die flache Schlüsselliste der ersten Fassung", async () => {
    db.run(
      `INSERT INTO vertrag_erkennung (vertrag_id, schluessel, betrag_von, betrag_bis)
       VALUES ('alt', '["vibora","DE98ZZZ09999999999"]', 990, 2970)`,
    );
    const [e] = await erkennungRepository.alle();
    expect(e.merkmale).toEqual([
      { art: "empfaenger", muster: "vibora" },
      { art: "glaeubigerId", muster: "DE98ZZZ09999999999" },
    ]);
    expect(e.betragVon).toBe(990);
  });

  it("hält Pflichtmerkmale und das Fälligkeitsfenster über die Rundreise", async () => {
    // Beide Wege durch dieselbe Tabelle, aber auf verschiedenen Bahnen: das Pflichtflag
    // steckt im JSON von `schluessel`, das Fenster in vier eigenen Spalten (Migration 72).
    await erkennungRepository.speichern({
      vertragId: "police",
      merkmale: [
        { art: "glaeubigerId", muster: "DE39ZZZ09999999123", pflicht: true },
        { art: "verwendungszweck", muster: "*KV-8842*", pflicht: true },
        { art: "empfaenger", muster: "ohlert*" },
      ],
      monatVon: 11,
      monatBis: 2,
      tagVon: 1,
      tagBis: 5,
    });
    const [e] = await erkennungRepository.alle();
    expect(e.merkmale).toEqual([
      { art: "glaeubigerId", muster: "DE39ZZZ09999999123", pflicht: true },
      { art: "verwendungszweck", muster: "*KV-8842*", pflicht: true },
      // Das offene Merkmal kommt OHNE `pflicht: false` zurück — ein mitgeschlepptes
      // falsches Flag liesse jede alte Regel beim Speichern um ein Feld wachsen, das
      // nichts aussagt.
      { art: "empfaenger", muster: "ohlert*" },
    ]);
    expect(e.monatVon).toBe(11);
    expect(e.monatBis).toBe(2);
    expect(e.tagVon).toBe(1);
    expect(e.tagBis).toBe(5);
  });

  it("liest eine Regel ohne Fenster als kein-Fenster und nicht als Null", async () => {
    // Der Unterschied entscheidet: `undefined` heisst „egal", eine 0 wäre ein Monat, den
    // es nicht gibt, und `imFenster` liesse dann nichts mehr durch.
    await erkennungRepository.speichern({
      vertragId: "ohne-fenster",
      merkmale: [{ art: "empfaenger", muster: "kesselmann*" }],
    });
    const [e] = await erkennungRepository.alle();
    expect(e.monatVon).toBeUndefined();
    expect(e.tagBis).toBeUndefined();
  });

  it("überlebt eine kaputte JSON-Spalte, ohne die Liste ausfallen zu lassen", async () => {
    db.run(`INSERT INTO vertrag_erkennung (vertrag_id, schluessel) VALUES ('kaputt', '{nicht')`);
    const [e] = await erkennungRepository.alle();
    expect(e.merkmale).toEqual([]);
  });

  /**
   * `vertragId: null` ist die Aussage „gehört ausdrücklich zu keinem Vertrag" und darf
   * beim Laden NICHT zu `undefined` werden — sonst wäre die Korrektur von Hand nicht mehr
   * von „noch nicht entschieden" zu unterscheiden.
   */
  it("hält das ausdrückliche „kein Vertrag“ über die Rundreise", async () => {
    // Die Zuordnung steht seit v47 AN der Buchung. Ohne Buchung gibt es sie nicht mehr —
    // und genau das war der Bug: es standen Zuordnungen zu gelöschten Buchungen herum.
    db.run(`INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle)
            VALUES ('i1','2026-08-11',-5700,'k1','Aufwand','manuell')`);
    await zuordnungRepository.speichern({ istbuchungId: "i1", vertragId: null, herkunft: "manuell" });
    const [z] = await zuordnungRepository.alle();
    expect(z.vertragId).toBeNull();
    expect(z.herkunft).toBe("manuell");
  });

  it("überschreibt eine bestehende Zuordnung statt zu doppeln", async () => {
    db.run(`INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle)
            VALUES ('i1','2026-08-11',-5700,'k1','Aufwand','manuell')`);
    await zuordnungRepository.speichern({ istbuchungId: "i1", vertragId: "v1", herkunft: "automatisch" });
    await zuordnungRepository.speichern({ istbuchungId: "i1", vertragId: "v2", herkunft: "manuell" });
    const alle = await zuordnungRepository.alle();
    expect(alle).toHaveLength(1);
    expect(alle[0].vertragId).toBe("v2");
  });

  /**
   * Zurücknehmen muss BEIDE Spalten räumen. Bliebe `vertrag_herkunft` stehen, sähe die
   * Buchung aus wie „ausdrücklich keinem Vertrag zugeordnet" — und die Automatik liesse
   * sie künftig in Ruhe, obwohl sie gerade wieder ran darf.
   */
  it("gibt die Buchung nach dem Zuruecknehmen wieder frei", async () => {
    db.run(`INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle)
            VALUES ('i1','2026-08-11',-5700,'k1','Aufwand','manuell')`);
    await zuordnungRepository.speichern({ istbuchungId: "i1", vertragId: null, herkunft: "manuell" });
    await zuordnungRepository.loeschen("i1");
    expect(await zuordnungRepository.alle()).toHaveLength(0);
  });
});

describe("Klassifikator-Repository", () => {
  it("trägt ein Modell verlustfrei durch das Schema", async () => {
    const modell = trainieren([
      { merkmale: ["emp=rewe", "vz:-"], kategorieId: "kat-lm" },
      { merkmale: ["emp=shell", "vz:-"], kategorieId: "kat-sprit" },
    ]);
    await klassifikatorRepository.speichern({
      modell, trainiertAm: "2026-08-16T12:00:00.000Z", genauigkeit: 0.891,
    });

    const zurueck = await klassifikatorRepository.laden();
    expect(zurueck?.trainiertAm).toBe("2026-08-16T12:00:00.000Z");
    expect(zurueck?.genauigkeit).toBeCloseTo(0.891, 5);
    expect([...zurueck!.modell.kategorien]).toEqual([...modell.kategorien]);
    expect([...zurueck!.modell.vokabular]).toEqual([...modell.vokabular]);
    // Bit für Bit: die Gewichte gehen als Float32 durch base64, nicht über Textzahlen.
    expect([...zurueck!.modell.gewichte]).toEqual([...modell.gewichte]);
    expect([...zurueck!.modell.bias]).toEqual([...modell.bias]);
  });

  it("liefert das geladene Modell mit identischen Entscheidungen", async () => {
    const beispiele = [
      { merkmale: ["emp=rewe", "vwz:einkauf"], kategorieId: "kat-lm" },
      { merkmale: ["emp=shell", "vwz:tanken"], kategorieId: "kat-sprit" },
    ];
    const modell = trainieren(beispiele);
    await klassifikatorRepository.speichern({ modell, trainiertAm: "2026-08-16T12:00:00.000Z" });

    const zurueck = (await klassifikatorRepository.laden())!.modell;
    for (const b of beispiele) {
      expect(klassifizieren(zurueck, b.merkmale)?.kategorieId).toBe(
        klassifizieren(modell, b.merkmale)?.kategorieId,
      );
    }
  });

  it("liefert null, solange nie trainiert wurde", async () => {
    expect(await klassifikatorRepository.laden()).toBeNull();
  });

  it("ersetzt das Modell statt ein zweites anzulegen", async () => {
    const a = trainieren([{ merkmale: ["emp=alt"], kategorieId: "kat-a" }]);
    const b = trainieren([{ merkmale: ["emp=neu"], kategorieId: "kat-b" }]);
    await klassifikatorRepository.speichern({ modell: a, trainiertAm: "2026-08-01T00:00:00.000Z" });
    await klassifikatorRepository.speichern({ modell: b, trainiertAm: "2026-08-16T00:00:00.000Z" });

    const zurueck = await klassifikatorRepository.laden();
    expect([...zurueck!.modell.kategorien]).toEqual(["kat-b"]);
    expect(zurueck!.trainiertAm).toBe("2026-08-16T00:00:00.000Z");
  });

  it("übersteht ein leeres Modell (nichts zu lernen gewesen)", async () => {
    await klassifikatorRepository.speichern({
      modell: trainieren([]), trainiertAm: "2026-08-16T00:00:00.000Z",
    });
    const zurueck = await klassifikatorRepository.laden();
    expect(zurueck!.modell.kategorien).toHaveLength(0);
    expect(zurueck!.modell.vokabular).toHaveLength(0);
    expect(zurueck!.genauigkeit).toBeUndefined();
  });
});

describe("Trainingsläufe", () => {
  const lauf = (id: string, zeitpunkt: string) => ({
    id,
    zeitpunkt,
    beispiele: 80,
    konfiguration: { herkuenfte: ["empGanz" as const], ausschluesse: [{ wort: "sepa" }] },
    kennzahlen: { genauigkeit: 0.9, pruefAnzahl: 16, pruefmenge: "alle" as const, stichtag: "2026-03-01" },
    vorhersagen: [{ id: "b1", tatsaechlich: "kat-a", vorhergesagt: "kat-b" }],
  });

  it("legt an und liest verlustfrei zurück, neuester zuerst", async () => {
    await laufRepository.anlegen(lauf("l1", "2026-11-01T10:00:00.000Z"));
    await laufRepository.anlegen(lauf("l2", "2026-11-02T10:00:00.000Z"));
    const [neu, alt] = await laufRepository.juengste(10);
    expect(neu.id).toBe("l2");
    expect(alt).toEqual(lauf("l1", "2026-11-01T10:00:00.000Z"));
  });

  it("dünnt auf die jüngsten aus", async () => {
    for (let i = 1; i <= 5; i++) await laufRepository.anlegen(lauf(`l${i}`, `2026-11-0${i}T10:00:00.000Z`));
    await laufRepository.ausduennen(2);
    expect((await laufRepository.juengste(10)).map((l) => l.id)).toEqual(["l5", "l4"]);
  });
});

describe("Merkmalskonfiguration — Persistenz", () => {
  it("unterscheidet „nie gesetzt“ von „alles abgeschaltet“", async () => {
    expect(await merkmalRepository.herkuenfteLesen()).toBeNull();

    await merkmalRepository.herkuenfteSetzen([]);

    // Ein leerer Eintrag ist eine Entscheidung; würde er als „nie gesetzt" gelesen,
    // käme beim nächsten Start der Standard zurück.
    expect(await merkmalRepository.herkuenfteLesen()).toEqual([]);
  });

  it("trägt die aktiven Herkünfte durch das Schema", async () => {
    await merkmalRepository.herkuenfteSetzen(["empGanz", "vwz"]);
    expect(await merkmalRepository.herkuenfteLesen()).toEqual(["empGanz", "vwz"]);
  });

  it("überschreibt die Herkünfte statt sie zu ergänzen", async () => {
    await merkmalRepository.herkuenfteSetzen(["empGanz", "vwz"]);
    await merkmalRepository.herkuenfteSetzen(["empWort"]);
    expect(await merkmalRepository.herkuenfteLesen()).toEqual(["empWort"]);
  });

  it("lässt eine Herkunft weg, die es nicht mehr gibt", async () => {
    // `gid` und `vz` sind gefallen, ihr Eintrag in der Einstellung bleibt stehen. Der
    // Rückgabetyp behauptet gültige Herkünfte — eine tote Zeichenkette durchzureichen
    // hiesse, sie erst weit oben als Nichts auffliegen zu lassen.
    const db = halter.lesen() as { execute: (sql: string, w?: unknown[]) => Promise<unknown> };
    await db.execute(
      `INSERT INTO einstellung (schluessel, wert) VALUES ($1, $2)
       ON CONFLICT(schluessel) DO UPDATE SET wert = excluded.wert`,
      ["merkmalsherkuenfte", "empGanz,gid,vwz,vz"],
    );
    expect(await merkmalRepository.herkuenfteLesen()).toEqual(["empGanz", "vwz"]);
  });

  it("speichert einen globalen Ausschluss ohne Herkunftsliste", async () => {
    await merkmalRepository.ausschlussSetzen({ wort: "kdn", quelle: "manuell" });

    const [a] = await merkmalRepository.ausschluesseLesen();
    expect(a.wort).toBe("kdn");
    // NULL in der Spalte muss als „fehlend" zurückkommen, nicht als leere Liste — im
    // Kern bedeutet die leere Liste etwas anderes.
    expect(a.herkuenfte).toBeUndefined();
    expect(a.quelle).toBe("manuell");
  });

  it("speichert einen auf Herkünfte eingeschränkten Ausschluss", async () => {
    await merkmalRepository.ausschlussSetzen({ wort: "bank", herkuenfte: ["vwz", "empWort"], quelle: "manuell" });
    expect((await merkmalRepository.ausschluesseLesen())[0].herkuenfte).toEqual(["vwz", "empWort"]);
  });

  it("normalisiert das Wort beim Speichern und Löschen", async () => {
    await merkmalRepository.ausschlussSetzen({ wort: "  KDN  ", quelle: "manuell" });
    expect((await merkmalRepository.ausschluesseLesen())[0].wort).toBe("kdn");

    await merkmalRepository.ausschlussEntfernen("KDN");
    expect(await merkmalRepository.ausschluesseLesen()).toHaveLength(0);
  });

  it("ändert einen vorhandenen Eintrag statt einen zweiten anzulegen", async () => {
    await merkmalRepository.ausschlussSetzen({ wort: "bank", quelle: "standard" });
    await merkmalRepository.ausschlussSetzen({ wort: "bank", herkuenfte: ["vwz"], quelle: "manuell" });

    const alle = await merkmalRepository.ausschluesseLesen();
    expect(alle).toHaveLength(1);
    expect(alle[0].quelle).toBe("manuell");
    expect(alle[0].herkuenfte).toEqual(["vwz"]);
  });
});


describe("Vertrag — Kategorie am Aggregat", () => {
  it("trägt die Kategorie durch das Schema", async () => {
    await vertragRepository.speichern({
      id: "v1", anbieter: "Kesselmann", beginn: "2026-01-01",
      verlaengerung: "automatisch", kategorieId: "kat-abo",
    });
    expect((await vertragRepository.alle())[0].kategorieId).toBe("kat-abo");
  });

  it("ein Vertrag ohne Kategorie bleibt ohne", async () => {
    await vertragRepository.speichern({
      id: "v1", anbieter: "Kesselmann", beginn: "2026-01-01",
      verlaengerung: "keine",
    });
    expect((await vertragRepository.alle())[0].kategorieId).toBeUndefined();
  });

  it("überschreibt die Kategorie beim Aktualisieren", async () => {
    const basis = { id: "v1", anbieter: "Kesselmann", beginn: "2026-01-01", verlaengerung: "keine" as const, status: "aktiv" as const };
    await vertragRepository.speichern({ ...basis, kategorieId: "kat-alt" });
    await vertragRepository.speichern({ ...basis, kategorieId: "kat-neu" });
    expect((await vertragRepository.alle())[0].kategorieId).toBe("kat-neu");
  });
});


describe("Dubletten-Freigabe — von Hand festgehalten", () => {
  it("speichert das Paar und liest es zurück", async () => {
    await freigabeRepository.speichern({ umsatzA: "u-a", umsatzB: "u-b", angelegt: "2026-08-20T10:00:00.000Z" });
    expect(await freigabeRepository.alle()).toEqual([
      { umsatzA: "u-a", umsatzB: "u-b", angelegt: "2026-08-20T10:00:00.000Z" },
    ]);
  });

  it("legt dasselbe Paar nicht zweimal an", async () => {
    await freigabeRepository.speichern({ umsatzA: "u-a", umsatzB: "u-b", angelegt: "2026-08-20T10:00:00.000Z" });
    await freigabeRepository.speichern({ umsatzA: "u-a", umsatzB: "u-b", angelegt: "2026-08-21T10:00:00.000Z" });
    const alle = await freigabeRepository.alle();
    expect(alle).toHaveLength(1);
    expect(alle[0].angelegt).toBe("2026-08-21T10:00:00.000Z");
  });

  it("entfernt auch, wenn die IDS andersherum kommen", async () => {
    // Die Anzeige kennt „diese Zeile und ihr Zwilling" — welche davon in Spalte A steht,
    // weiss sie nicht.
    await freigabeRepository.speichern({ umsatzA: "u-a", umsatzB: "u-b", angelegt: "2026-08-20T10:00:00.000Z" });
    await freigabeRepository.entfernen("u-b", "u-a");
    expect(await freigabeRepository.alle()).toEqual([]);
  });
});


describe("Kontostands-Anker", () => {
  it("trägt Stichtag, Herkunft und Erfassungszeitpunkt getrennt durch das Schema", async () => {
    await ankerRepository.speichern({
      kontoId: "giro", datum: "2026-08-20", herkunft: "bank", betrag: 145678,
      erfasstAm: "2026-08-20T22:47:25.284Z",
    });
    expect(await ankerRepository.alle()).toEqual([
      { kontoId: "giro", datum: "2026-08-20", herkunft: "bank", betrag: 145678, erfasstAm: "2026-08-20T22:47:25.284Z" },
    ]);
  });

  it("überschreibt denselben Stichtag derselben Quelle, statt zu doppeln", async () => {
    // Zwei Abrufe an einem Tag sind zwei Aussagen über DENSELBEN Tag.
    const basis = { kontoId: "giro", datum: "2026-08-20", herkunft: "bank" as const };
    await ankerRepository.speichern({ ...basis, betrag: 145678, erfasstAm: "2026-08-20T09:00:00.000Z" });
    await ankerRepository.speichern({ ...basis, betrag: 170000, erfasstAm: "2026-08-20T22:00:00.000Z" });
    const alle = await ankerRepository.alle();
    expect(alle).toHaveLength(1);
    expect(alle[0].betrag).toBe(170000);
  });

  it("hält Bank und Kassensturz desselben Tages auseinander", async () => {
    // Zwei Quellen, zwei Aussagen — die dürfen sich nicht gegenseitig überschreiben.
    await ankerRepository.speichern({ kontoId: "bar", datum: "2026-08-20", herkunft: "bank", betrag: 100, erfasstAm: "x" });
    await ankerRepository.speichern({ kontoId: "bar", datum: "2026-08-20", herkunft: "hand", betrag: 4750, erfasstAm: "y" });
    expect(await ankerRepository.alle()).toHaveLength(2);
  });

  it("entfernt gezielt einen Anker", async () => {
    await ankerRepository.speichern({ kontoId: "giro", datum: "2026-08-20", herkunft: "bank", betrag: 1, erfasstAm: "x" });
    await ankerRepository.speichern({ kontoId: "giro", datum: "2026-08-21", herkunft: "bank", betrag: 2, erfasstAm: "x" });
    await ankerRepository.entfernen("giro", "2026-08-20", "bank");
    expect((await ankerRepository.alle()).map((a) => a.datum)).toEqual(["2026-08-21"]);
  });
});

describe("Depot — Beobachtungen statt Buchungen", () => {
  const depot = {
    id: "d1",
    zugangId: "z1",
    schluessel: "9876543210|Depot",
    bezeichnung: "Depot",
    waehrung: "EUR",
  };

  it("macht die Rundreise über alle drei Tabellen", async () => {
    await depotRepository.speichern(depot);
    await depotRepository.wertSpeichern(
      { depotId: "d1", stichtag: "2026-08-20", gesamtwert: 1_250_00 },
      "2026-08-20T10:00:00.000Z",
    );
    await depotRepository.positionenErsetzen("d1", "2026-08-20", [
      {
        depotId: "d1",
        stichtag: "2026-08-20",
        kennung: "DE000TEST001",
        isin: "DE000TEST001",
        wkn: "TST001",
        name: "Vibora Sammelanlage",
        stueck: 12.3456,
        kurs: 87.65,
        wert: 1_082_09,
        waehrung: "EUR",
        einstandDatum: "2024-03-01",
        einstandKurs: 60.5,
      },
    ]);

    expect(await depotRepository.alle()).toEqual([depot]);
    expect(await depotRepository.werte("d1")).toEqual([
      { depotId: "d1", stichtag: "2026-08-20", gesamtwert: 1_250_00 },
    ]);
    const positionen = await depotRepository.positionen("d1");
    expect(positionen).toHaveLength(1);
    // Die Stückzahl überlebt als Bruch: sie ist eine Menge, kein Geld, und würde als
    // Integer auf 12 zusammenfallen.
    expect(positionen[0].stueck).toBe(12.3456);
    expect(positionen[0].kurs).toBe(87.65);
    expect(positionen[0].wert).toBe(1_082_09);
    expect(positionen[0].einstandKurs).toBe(60.5);
  });

  it("überschreibt einen zweiten Abruf desselben Stichtags", async () => {
    // Zwei Werte für denselben Tag wären keine Geschichte, sondern ein Widerspruch — die
    // spätere Aussage der Bank ist die genauere.
    await depotRepository.speichern(depot);
    await depotRepository.wertSpeichern({ depotId: "d1", stichtag: "2026-08-20", gesamtwert: 100 }, "a");
    await depotRepository.wertSpeichern({ depotId: "d1", stichtag: "2026-08-20", gesamtwert: 200 }, "b");
    expect(await depotRepository.werte("d1")).toEqual([
      { depotId: "d1", stichtag: "2026-08-20", gesamtwert: 200 },
    ]);
  });

  it("hält die Stichtage auseinander und liefert sie geordnet", async () => {
    await depotRepository.speichern(depot);
    await depotRepository.wertSpeichern({ depotId: "d1", stichtag: "2026-08-20", gesamtwert: 300 }, "x");
    await depotRepository.wertSpeichern({ depotId: "d1", stichtag: "2026-06-30", gesamtwert: 100 }, "x");
    await depotRepository.wertSpeichern({ depotId: "d1", stichtag: "2026-07-31", gesamtwert: 200 }, "x");
    expect((await depotRepository.werte("d1")).map((w) => w.stichtag)).toEqual([
      "2026-06-30",
      "2026-07-31",
      "2026-08-20",
    ]);
  });

  it("ersetzt Positionen, statt sie anzuhäufen", async () => {
    // Eine Position, die im neuen Abruf fehlt, ist verkauft. Nur einzufügen ergäbe ein
    // Depot, das nur wachsen kann.
    await depotRepository.speichern(depot);
    const basis = { depotId: "d1", stichtag: "2026-08-20" };
    await depotRepository.positionenErsetzen("d1", "2026-08-20", [
      { ...basis, kennung: "A", name: "Ohlert Anteil", wert: 100 },
      { ...basis, kennung: "B", name: "Kesselmann Anteil", wert: 200 },
    ]);
    await depotRepository.positionenErsetzen("d1", "2026-08-20", [
      { ...basis, kennung: "A", name: "Ohlert Anteil", wert: 150 },
    ]);
    const positionen = await depotRepository.positionen("d1", "2026-08-20");
    expect(positionen.map((p) => p.kennung)).toEqual(["A"]);
    expect(positionen[0].wert).toBe(150);
  });

  it("hält zwei namenlose Positionen desselben Tages auseinander", async () => {
    // Ohne eigene Kennung wären sie in einem zusammengesetzten Schlüssel aus NULL-Werten
    // ununterscheidbar — SQLite betrachtet NULLs dort paarweise als verschieden, die
    // Zeilen kämen bei jedem Abruf erneut dazu.
    await depotRepository.speichern(depot);
    const basis = { depotId: "d1", stichtag: "2026-08-20" };
    await depotRepository.positionenErsetzen("d1", "2026-08-20", [
      { ...basis, kennung: "#0", wert: 100 },
      { ...basis, kennung: "#1", wert: 200 },
    ]);
    expect(await depotRepository.positionen("d1", "2026-08-20")).toHaveLength(2);
  });

  it("räumt beim Löschen die Wertreihe und die Positionen mit ab", async () => {
    await depotRepository.speichern(depot);
    await depotRepository.wertSpeichern({ depotId: "d1", stichtag: "2026-08-20", gesamtwert: 1 }, "x");
    await depotRepository.positionenErsetzen("d1", "2026-08-20", [
      { depotId: "d1", stichtag: "2026-08-20", kennung: "A", wert: 1 },
    ]);
    await depotRepository.loeschen("d1");
    expect(await depotRepository.alle()).toEqual([]);
    expect(await depotRepository.werte()).toEqual([]);
    expect(await depotRepository.positionen("d1")).toEqual([]);
  });
});

describe("Ledger-Journal — was mit einer Buchung geschah", () => {
  function buchung(over: Partial<IstBuchung> = {}): IstBuchung {
    return {
      id: "b1", datum: "2026-08-11", betrag: -4500, kontoId: "k1",
      charakter: "Aufwand", quelle: "manuell", ...over,
    };
  }

  function journal(): { art: string; vorher: string | null; nachher: string | null }[] {
    const r = db.exec("SELECT art, vorher, nachher FROM buchung_journal ORDER BY rowid");
    return r.length
      ? r[0].values.map((z) => ({
          art: String(z[0]),
          vorher: z[1] === null ? null : String(z[1]),
          nachher: z[2] === null ? null : String(z[2]),
        }))
      : [];
  }

  it("haelt das Anlegen fest", async () => {
    await ledgerRepository.speichern(buchung());
    expect(journal()).toHaveLength(1);
    expect(journal()[0].art).toBe("angelegt");
    expect(journal()[0].vorher).toBeNull();
  });

  /**
   * Der Kern: nach einer Aenderung muss der URSPRUENGLICHE Inhalt feststellbar bleiben.
   * Vorher ueberschrieb jedes Speichern still, und was dastand, war danach fort.
   */
  it("bewahrt den alten Betrag, wenn er geaendert wird", async () => {
    await ledgerRepository.speichern(buchung({ betrag: -4500 }));
    await ledgerRepository.speichern(buchung({ betrag: -9900 }));

    const eintraege = journal();
    expect(eintraege.map((e) => e.art)).toEqual(["angelegt", "geaendert"]);
    expect(JSON.parse(eintraege[1].vorher!).betrag).toBe(-4500);
    expect(JSON.parse(eintraege[1].nachher!).betrag).toBe(-9900);
  });

  /**
   * Das Loeschen ist der Fall, fuer den es die Tabelle gibt — und der Grund, warum sie
   * KEINEN Fremdschluessel auf die Buchung traegt. Mit CASCADE raeumte die Loeschung
   * genau den Eintrag weg, der sie festhaelt.
   */
  it("ueberlebt das Loeschen der Buchung, die es protokolliert", async () => {
    await ledgerRepository.speichern(buchung({ notiz: "Rechnung Talmberg" }));
    await ledgerRepository.loeschen("b1");

    expect(await ledgerRepository.alle()).toHaveLength(0);
    const eintraege = journal();
    expect(eintraege.map((e) => e.art)).toEqual(["angelegt", "geloescht"]);
    // Der letzte Stand bleibt lesbar, obwohl die Buchung fort ist.
    expect(JSON.parse(eintraege[1].vorher!).notiz).toBe("Rechnung Talmberg");
    expect(eintraege[1].nachher).toBeNull();
  });

  /**
   * Ein Speichern ohne Aenderung ist keine Tatsache ueber das Geld. Ein Protokoll, das
   * jeden Klick festhaelt, wird zu Rauschen, in dem die echten Aenderungen untergehen.
   */
  it("schreibt nichts, wenn sich nichts geaendert hat", async () => {
    await ledgerRepository.speichern(buchung());
    await ledgerRepository.speichern(buchung());
    expect(journal()).toHaveLength(1);
  });

  it("zaehlt auch eine geaenderte Aufteilung als Aenderung", async () => {
    await ledgerRepository.speichern(buchung({
      aufteilungen: [{ kategorieId: "kat", betrag: -4500 }],
    }));
    await ledgerRepository.speichern(buchung({
      aufteilungen: [{ kategorieId: "kat", betrag: -2000 }, { kategorieId: "kat2", betrag: -2500 }],
    }));

    const eintraege = journal();
    expect(eintraege).toHaveLength(2);
    expect(JSON.parse(eintraege[1].vorher!).aufteilungen).toHaveLength(1);
    expect(JSON.parse(eintraege[1].nachher!).aufteilungen).toHaveLength(2);
  });

  /**
   * Die Vertragszuordnung steht seit v47 an derselben Zeile, wird aber vom
   * Ledger-Repository nicht geschrieben. Sie im Protokoll wegzulassen liesse es
   * behaupten, sie sei entfernt worden.
   */
  it("laesst die Vertragszuordnung im Protokoll stehen, obwohl es sie nicht schreibt", async () => {
    await ledgerRepository.speichern(buchung());
    db.run("UPDATE ist_buchung SET vertrag_id='v1', vertrag_herkunft='manuell' WHERE id='b1'");
    await ledgerRepository.speichern(buchung({ betrag: -9900 }));

    const eintraege = journal();
    const letzte = eintraege[eintraege.length - 1];
    expect(JSON.parse(letzte.nachher!).vertrag_id).toBe("v1");
  });
});

describe("Beleg — die Felder, die nur CAMT liefert", () => {
  const umsatz = (over: Record<string, unknown> = {}) => ({
    id: "u1", laufId: "l1", zahlungskontoId: "k1", buchungstag: "2026-08-11",
    betrag: -4500, waehrung: "EUR", gegenpartei: "Zahlungsdienstleister",
    verwendungszweck: "Bestellung", rohHash: "h1", status: "neu" as const, ...over,
  });

  it("traegt Zweckcode und Endempfaenger durch die Rundreise", async () => {
    await umsatzRepository.anlegen(umsatz({ zweckCode: "SALA", endempfaenger: "Buchhandlung Talmberg" }));
    const [u] = await umsatzRepository.alle();
    expect(u.zweckCode).toBe("SALA");
    expect(u.endempfaenger).toBe("Buchhandlung Talmberg");
    // Die direkte Gegenpartei bleibt daneben stehen.
    expect(u.gegenpartei).toBe("Zahlungsdienstleister");
  });

  /**
   * Der Ergaenzen-Fall: eine Zeile aus MT940 kennt beide Felder nicht, ein spaeterer
   * CAMT-Abruf schon. Nachgetragen wird nur, was FEHLT — bestehende Werte bleiben.
   */
  it("traegt sie nach, wenn eine zweite Quelle sie kennt", async () => {
    await umsatzRepository.anlegen(umsatz());
    await umsatzRepository.belegAnhaengen(
      "u1",
      umsatz({ id: "u2", zweckCode: "RENT", endempfaenger: "Talmberg Wohnen" }),
    );

    const [u] = await umsatzRepository.alle();
    expect(u.zweckCode).toBe("RENT");
    expect(u.endempfaenger).toBe("Talmberg Wohnen");
  });

  it("laesst bei gleichem Rang den ersten Beleg vorn", async () => {
    // Kein Vorrang ohne Grund: stammen beide aus derselben Art Quelle, bleibt es bei dem,
    // was zuerst dastand. Erst ein hoeherer Rang dreht das um — siehe belege.test.ts.
    await umsatzRepository.anlegen(umsatz({ zweckCode: "SALA" }));
    await umsatzRepository.belegAnhaengen("u1", umsatz({ id: "u2", zweckCode: "RENT" }));
    expect((await umsatzRepository.alle())[0].zweckCode).toBe("SALA");
  });
});
