// Gezielt gegen voll: die Pflege einzelner Buchungen ergibt denselben Bestand wie der
// volle Lauf über alle.
//
// Seit 2026-12-13 pflegen die Schreibwege, die nur einzelne Buchungen ändern, nur diese
// (`buchungenPflegen`, gebunden in `dienste.ts` über `danachGezieltPflegen`). Das trägt nur,
// weil die Zuordnung einer Buchung an keiner anderen hängt (Begründung an
// `buchungenPflegen`). Dieser Test hält drei Dinge fest, gegen den erfundenen Spielstand:
//
// 1. **Dasselbe wie voll.** Nach jedem gezielten Schreibweg findet ein voller Lauf nichts
//    mehr zu tun und ändert an keiner Tabelle etwas.
// 2. **Auch in den Fällen, in denen eine Zuordnung kippt**: eine Zahlung rückt in das
//    Fälligkeitsfenster einer Regel oder heraus, Betrag oder Empfänger passen nicht mehr,
//    eine Handzuordnung bleibt, eine andere Zahlung desselben Vertrags bleibt unberührt.
//    Dafür eigene, erfundene Verträge und Zahlungen über dem Spielstand.
// 3. **Gezielt liest nicht den Bestand.** Weder Buchungen noch Belege noch Zuordnungen
//    werden über `alle()` gelesen.
//
// Die Einteilung der Wege (wer gezielt, wer voll pflegt) prüft `vertragspflege.test.ts`.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

const zaehler = vi.hoisted(() => ({ voll: 0, gezielt: 0 }));
vi.mock("../application/vertraege/vertragszuordnung", async (original) => {
  const echt = await original<typeof import("../application/vertraege/vertragszuordnung")>();
  return {
    ...echt,
    vertraegePflegen: async (...a: Parameters<typeof echt.vertraegePflegen>) => {
      zaehler.voll++;
      return echt.vertraegePflegen(...a);
    },
    buchungenPflegen: async (...a: Parameters<typeof echt.buchungenPflegen>) => {
      zaehler.gezielt++;
      return echt.buchungenPflegen(...a);
    },
  };
});

import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import { buchungenPflegen, vertraegePflegen } from "../application/vertraege/vertragszuordnung";
import { sqliteVertragszuordnungRepository, vertragspflegeDeps } from "./persistence/sqliteVertragZuordnungRepositories";
import { sqliteLedgerRepository } from "./persistence/sqliteLedgerRepository";
import { sqliteUmsatzRepository } from "./persistence/sqliteImportRepositories";
import { sqliteZahlungskontoRepository } from "./persistence/sqliteStammdatenRepositories";
import { zuruecksetzen, type Umsatz } from "../application/import";
import type { IstBuchung } from "../core";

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
  // Der Spielstand schreibt Zuordnungen direkt; der Start bringt ihn auf Stand, wie in der App.
  await dienste.appStarten();
  zaehler.voll = 0;
  zaehler.gezielt = 0;
});

/** Jede Tabelle mit allen Zeilen, je Tabelle sortiert. */
function abzug(): Record<string, string[]> {
  const tabellen = db.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
  const raus: Record<string, string[]> = {};
  for (const [name] of tabellen[0].values) {
    const zeilen = db.exec(`SELECT * FROM "${String(name)}"`);
    raus[String(name)] = (zeilen[0]?.values ?? []).map((z) => JSON.stringify(z)).sort();
  }
  return raus;
}

/**
 * Der Beweis je Fall: der Weg pflegt gezielt (und nicht voll), und ein voller Lauf danach
 * findet nichts mehr und ändert keine Zeile.
 */
async function gezieltWieVoll(schreiben: () => Promise<unknown>): Promise<void> {
  zaehler.voll = 0;
  zaehler.gezielt = 0;
  await schreiben();
  expect(zaehler.gezielt, "pflegt nicht gezielt").toBeGreaterThan(0);
  expect(zaehler.voll, "pflegt voll").toBe(0);
  const stand = abzug();
  expect(await vertraegePflegen(vertragspflegeDeps)).toEqual({ nachgezogen: 0, gesetzt: 0, entfernt: 0 });
  expect(abzug()).toEqual(stand);
}

async function buchung(id: string): Promise<IstBuchung> {
  const [b] = await sqliteLedgerRepository.nachIds([id]);
  if (!b) throw new Error(`Buchung ${id} fehlt`);
  return b;
}

async function zuordnung(id: string) {
  const [z] = await sqliteVertragszuordnungRepository.zuBuchungen([id]);
  return z;
}

async function belegVon(id: string): Promise<Umsatz> {
  const [u] = await sqliteUmsatzRepository.zuBuchungen([id]);
  if (!u) throw new Error(`Beleg zu ${id} fehlt`);
  return u;
}

/** Eine Zahlung im Spielstand, die die Regel ihrem Vertrag zugeordnet hat, mit Beleg. */
async function vertragszahlung(): Promise<IstBuchung> {
  const zuordnungen = (await sqliteVertragszuordnungRepository.alle()).filter((z) => z.herkunft === "automatisch" && z.vertragId);
  const belegt = new Set((await sqliteUmsatzRepository.alle()).map((u) => u.istbuchungId).filter(Boolean));
  for (const z of zuordnungen) {
    if (!belegt.has(z.istbuchungId)) continue;
    const b = await buchung(z.istbuchungId);
    if (b.charakter !== "Umschichtung" && !b.aufteilungen?.length) return b;
  }
  throw new Error("Der Spielstand trägt keine erkannte Vertragszahlung mit Beleg");
}

/** Das abgehende Bein einer Umbuchung, die ihr Umbuchungsvertrag erkannt hat. */
async function umbuchungsbein(): Promise<IstBuchung> {
  for (const z of await sqliteVertragszuordnungRepository.alle()) {
    if (z.herkunft !== "automatisch" || !z.vertragId) continue;
    const b = await buchung(z.istbuchungId);
    if (b.charakter === "Umschichtung" && b.transferId && b.gegenkontoId) return b;
  }
  throw new Error("Der Spielstand trägt keine erkannte Umbuchung");
}

/** Alles aus einer Datei: was die Bank geliefert hat, lässt sich nicht löschen. */
const nichtsVonDerBank = () => db.run("UPDATE import_lauf SET quelle = 'finanzguru' WHERE quelle = 'fints'");

describe("Gezielt gegen voll am Spielstand", () => {
  it("der Spielstand ist nach dem Start gepflegt und trägt, was die Fälle brauchen", async () => {
    expect(await vertraegePflegen(vertragspflegeDeps)).toEqual({ nachgezogen: 0, gesetzt: 0, entfernt: 0 });
    await vertragszahlung();
    await umbuchungsbein();
  });

  it("buchungBearbeiten: ein Betrag weit ausserhalb der Spanne", async () => {
    const b = await vertragszahlung();
    await gezieltWieVoll(() => dienste.buchungBearbeiten(b, { datum: b.datum, betrag: b.betrag * 5, charakter: b.charakter }));
    expect(await zuordnung(b.id)).toBeUndefined();
  });

  it("buchungSplitten und splitAufheben", async () => {
    const b = await vertragszahlung();
    const teil = Math.round(b.betrag / 2);
    await gezieltWieVoll(() => dienste.buchungSplitten(b, [
      { betrag: teil, kategorieId: "kat-gezielt-a" }, { betrag: b.betrag - teil, kategorieId: "kat-gezielt-b" },
    ]));
    await gezieltWieVoll(async () => dienste.splitAufheben(await buchung(b.id)));
  });

  it("buchungLoeschen, bankzeileVerwerfen und buchungenLoeschen", async () => {
    nichtsVonDerBank();
    const b = await vertragszahlung();
    await gezieltWieVoll(() => dienste.buchungLoeschen(b.id));
    const zweite = await vertragszahlung();
    await gezieltWieVoll(() => dienste.bankzeileVerwerfen(zweite.id));
    const bein = await umbuchungsbein();
    await gezieltWieVoll(() => dienste.buchungenLoeschen([bein], new Set()));
  });

  it("umsatzSpeichern: der Beleg geht zurück in den Eingang und nimmt den Empfänger mit", async () => {
    nichtsVonDerBank();
    const b = await vertragszahlung();
    const beleg = await belegVon(b.id);
    await gezieltWieVoll(() => dienste.umsatzSpeichern(zuruecksetzen(beleg)));
    expect(await zuordnung(b.id)).toBeUndefined();
  });

  it("vertraegeSammelZuordnen und vertragZuordnungZuruecksetzen geben an die Regel zurück", async () => {
    const b = await vertragszahlung();
    const vertragId = (await zuordnung(b.id))!.vertragId;
    await dienste.vertragZuordnenVonHand(b.id, null);
    await gezieltWieVoll(() => dienste.vertraegeSammelZuordnen([b.id], { art: "automatik" }));
    expect(await zuordnung(b.id)).toEqual({ istbuchungId: b.id, vertragId, herkunft: "automatisch" });
    await dienste.vertragZuordnenVonHand(b.id, null);
    await gezieltWieVoll(() => dienste.vertragZuordnungZuruecksetzen(b.id));
    expect((await zuordnung(b.id))?.vertragId).toBe(vertragId);
  });

  it("die Wege der Umbuchung: lösen, paaren, verschieben, erfassen, erzeugen, löschen", async () => {
    const bein = await umbuchungsbein();
    const gegenbein = (await sqliteLedgerRepository.alle()).find((x) => x.transferId === bein.transferId && x.id !== bein.id)!;
    await gezieltWieVoll(() => dienste.paarungLoesen(bein.transferId!));
    expect(await zuordnung(bein.id)).toBeUndefined();
    await gezieltWieVoll(async () => dienste.buchungenPaaren(await buchung(bein.id), await buchung(gegenbein.id)));
    expect(await zuordnung(bein.id)).toBeDefined();

    // Zehn Tage neben dem Termin: ausserhalb des Fensters, in dem eine Umbuchung ihren Vertrag trifft.
    const verschoben = new Date(`${bein.datum}T00:00:00Z`);
    verschoben.setUTCDate(verschoben.getUTCDate() + 10);
    await gezieltWieVoll(async () => dienste.umbuchungsBeinBearbeiten(await buchung(bein.id), { datum: verschoben.toISOString().slice(0, 10) }));
    expect(await zuordnung(bein.id)).toBeUndefined();

    // Dieselbe Umbuchung noch einmal, am Tag des Originals: sie trifft den Vertrag.
    const betrag = Math.abs(bein.betrag);
    let neu = "";
    await gezieltWieVoll(async () => {
      neu = (await dienste.umbuchungErfassen({ vonKontoId: bein.kontoId, nachKontoId: bein.gegenkontoId!, datum: bein.datum, betrag })).ab.id;
    });
    expect((await zuordnung(neu))?.vertragId).toBeTruthy();

    await sqliteLedgerRepository.speichern({ id: "bar-gezielt", datum: bein.datum, betrag: -betrag, kontoId: bein.kontoId, charakter: "Aufwand", quelle: "manuell" });
    await gezieltWieVoll(async () => dienste.gegenbeinErzeugen(await buchung("bar-gezielt"), bein.gegenkontoId!));
    await gezieltWieVoll(async () => dienste.umbuchungLoeschen((await buchung(neu)).transferId!));
  });

  it("buchungErfassen und umsaetzeBuchen", async () => {
    const b = await vertragszahlung();
    const beleg = await belegVon(b.id);
    await gezieltWieVoll(() => dienste.buchungErfassen({ kontoId: b.kontoId, datum: b.datum, betrag: b.betrag, charakter: b.charakter }));

    // Ein neuer Beleg desselben Empfängers aus dem Eingang wird verbucht und erkannt.
    await sqliteUmsatzRepository.anlegen({
      ...beleg, id: "u-gezielt", laufId: "l-gezielt", rohHash: "h-gezielt", nativeId: undefined, belege: undefined,
      status: "neu", istbuchungId: undefined, vorschlag: { charakter: b.charakter, quelle: "manuell" },
    });
    const [offen] = (await sqliteUmsatzRepository.offene()).filter((u) => u.id === "u-gezielt");
    await gezieltWieVoll(() => dienste.umsaetzeBuchen([offen]));
    const id = (await sqliteUmsatzRepository.alle()).find((u) => u.id === "u-gezielt")!.istbuchungId!;
    expect((await zuordnung(id))?.vertragId).toBe((await zuordnung(b.id))?.vertragId);
  });
});

/**
 * Erfundene Fälle über dem Spielstand: ein eigener Vertrag mit Fälligkeitsfenster und seine
 * Zahlungen, jede mit Beleg. Namen je Fall eigen (`src/CLAUDE.md`, „Testdaten").
 */
describe("Wo eine Zuordnung kippt", () => {
  /** Legt einen Vertrag an, dessen Regel nur am 1. bis 5. eines Monats greift. */
  async function vertragMitFenster(anbieter: string, betrag: number): Promise<{ vertragId: string; kontoId: string }> {
    const konto = (await sqliteZahlungskontoRepository.alle()).find((k) => k.klasse === "liquide" && k.aktiv !== false)!;
    const { vertrag } = await dienste.vertragAnlegen({
      anbieter, beginn: "2025-01-01", verlaengerung: "keine", betrag, rhythmus: "monatlich",
      charakter: "Aufwand", kontoId: konto.id, ersteZahlung: "2025-01-03",
    });
    const regel = (await dienste.vertragserkennungen()).find((e) => e.vertragId === vertrag.id)!;
    await dienste.vertragserkennungSpeichern({ ...regel, tagVon: 1, tagBis: 5 });
    return { vertragId: vertrag.id, kontoId: konto.id };
  }

  /** Eine Zahlung mit Beleg, direkt geschrieben, danach gezielt gepflegt wie nach einem Import. */
  async function zahlung(id: string, kontoId: string, datum: string, betrag: number, gegenpartei: string): Promise<IstBuchung> {
    await sqliteLedgerRepository.speichern({ id, datum, betrag, kontoId, charakter: "Aufwand", quelle: "import" });
    await sqliteUmsatzRepository.anlegen({
      id: `u-${id}`, laufId: "l-fall", zahlungskontoId: kontoId, buchungstag: datum, betrag, waehrung: "EUR",
      gegenpartei, verwendungszweck: "", rohHash: `h-${id}`, status: "verbucht", istbuchungId: id,
    });
    await buchungenPflegen(vertragspflegeDeps, [id]);
    return buchung(id);
  }

  it("eine Zahlung rückt in das Fälligkeitsfenster", async () => {
    const { vertragId, kontoId } = await vertragMitFenster("Torvik", 4400);
    const b = await zahlung("f-hinein", kontoId, "2026-05-20", -4400, "Torvik");
    expect(await zuordnung(b.id)).toBeUndefined();
    await gezieltWieVoll(() => dienste.buchungBearbeiten(b, { datum: "2026-05-03", betrag: b.betrag, charakter: b.charakter }));
    expect(await zuordnung(b.id)).toEqual({ istbuchungId: b.id, vertragId, herkunft: "automatisch" });
  });

  it("eine Zahlung rückt aus dem Fälligkeitsfenster", async () => {
    const { vertragId, kontoId } = await vertragMitFenster("Elmquist", 1800);
    const b = await zahlung("f-hinaus", kontoId, "2026-05-02", -1800, "Elmquist");
    expect((await zuordnung(b.id))?.vertragId).toBe(vertragId);
    await gezieltWieVoll(() => dienste.buchungBearbeiten(b, { datum: "2026-05-22", betrag: b.betrag, charakter: b.charakter }));
    expect(await zuordnung(b.id)).toBeUndefined();
  });

  it("der Betrag passt nicht mehr zur Spanne der Regel", async () => {
    const { vertragId, kontoId } = await vertragMitFenster("Rautenberg", 2600);
    const b = await zahlung("f-betrag", kontoId, "2026-04-04", -2600, "Rautenberg");
    expect((await zuordnung(b.id))?.vertragId).toBe(vertragId);
    await gezieltWieVoll(() => dienste.buchungBearbeiten(b, { datum: b.datum, betrag: -26000, charakter: b.charakter }));
    expect(await zuordnung(b.id)).toBeUndefined();
  });

  it("der Betrag kommt mit dem Zurücksetzen zurück in die Spanne", async () => {
    // Eine eigene Zahlung und keine des Spielstands: der schreibt seine Buchungen am Ledger
    // vorbei, ihnen fehlt deshalb der Journaleintrag, auf den der Rückweg zurückgeht.
    const { vertragId, kontoId } = await vertragMitFenster("Lindqvist", 3700);
    const b = await zahlung("f-zurueck", kontoId, "2026-04-02", -3700, "Lindqvist");
    await dienste.buchungBearbeiten(b, { datum: b.datum, betrag: -37000, charakter: b.charakter });
    expect(await zuordnung(b.id)).toBeUndefined();
    await gezieltWieVoll(async () => dienste.buchungZuruecksetzen(await buchung(b.id)));
    expect((await zuordnung(b.id))?.vertragId).toBe(vertragId);
  });

  it("der Empfänger fällt mit dem Beleg weg", async () => {
    const { vertragId, kontoId } = await vertragMitFenster("Haldorf", 3100);
    const b = await zahlung("f-empfaenger", kontoId, "2026-03-05", -3100, "Haldorf");
    expect((await zuordnung(b.id))?.vertragId).toBe(vertragId);
    await gezieltWieVoll(async () => dienste.umsatzSpeichern(zuruecksetzen(await belegVon(b.id))));
    expect(await zuordnung(b.id)).toBeUndefined();
  });

  it("eine Handzuordnung bleibt, auch wenn die Regel nicht mehr greift", async () => {
    const { vertragId, kontoId } = await vertragMitFenster("Quistorp", 990);
    const hand = await zahlung("f-hand", kontoId, "2026-02-25", -990, "Quistorp");
    const nein = await zahlung("f-nein", kontoId, "2026-02-03", -990, "Quistorp");
    await dienste.vertragZuordnenVonHand(hand.id, vertragId);
    await dienste.vertragZuordnenVonHand(nein.id, null);
    await gezieltWieVoll(() => dienste.buchungBearbeiten(hand, { datum: hand.datum, betrag: -99000, charakter: hand.charakter }));
    await gezieltWieVoll(() => dienste.buchungBearbeiten(nein, { datum: nein.datum, betrag: nein.betrag, charakter: nein.charakter, notiz: "geändert" }));
    expect(await zuordnung(hand.id)).toEqual({ istbuchungId: hand.id, vertragId, herkunft: "manuell" });
    expect(await zuordnung(nein.id)).toEqual({ istbuchungId: nein.id, vertragId: null, herkunft: "manuell" });
  });

  it("eine Zahlung verdrängt keine andere desselben Vertrags", async () => {
    // Zwei Zahlungen im selben Monat, beide im Fenster: es gibt keine Regel „eine je
    // Periode", also gehören beide dazu — und eine dritte, die hineinrückt, ändert daran nichts.
    const { vertragId, kontoId } = await vertragMitFenster("Wendisch", 1250);
    const a = await zahlung("f-a", kontoId, "2026-06-01", -1250, "Wendisch");
    const b = await zahlung("f-b", kontoId, "2026-06-04", -1250, "Wendisch");
    const c = await zahlung("f-c", kontoId, "2026-06-12", -1250, "Wendisch");
    await gezieltWieVoll(() => dienste.buchungBearbeiten(c, { datum: "2026-06-02", betrag: c.betrag, charakter: c.charakter }));
    for (const id of [a.id, b.id, c.id]) expect((await zuordnung(id))?.vertragId).toBe(vertragId);
  });
});

describe("Gezielt liest nicht den Bestand", () => {
  it("weder Buchungen noch Belege noch Zuordnungen über alle()", async () => {
    const b = await vertragszahlung();
    const spione = [
      vi.spyOn(sqliteLedgerRepository, "alle"),
      vi.spyOn(sqliteUmsatzRepository, "alle"),
      vi.spyOn(sqliteVertragszuordnungRepository, "alle"),
    ];
    try {
      await dienste.buchungBearbeiten(b, { datum: b.datum, betrag: b.betrag * 5, charakter: b.charakter });
      expect(zaehler.gezielt).toBe(1);
      for (const spion of spione) expect(spion, spion.getMockName()).not.toHaveBeenCalled();

      // Gegenprobe: der volle Lauf liest alle drei — sonst bewiese das Schweigen oben nichts.
      await vertraegePflegen(vertragspflegeDeps);
      for (const spion of spione) expect(spion).toHaveBeenCalled();
    } finally {
      for (const spion of spione) spion.mockRestore();
    }
  });

  it("ohne betroffene Buchung liest die gezielte Pflege gar nichts", async () => {
    const spione = [
      vi.spyOn(sqliteLedgerRepository, "nachIds"),
      vi.spyOn(sqliteUmsatzRepository, "zuBuchungen"),
      vi.spyOn(sqliteVertragszuordnungRepository, "zuBuchungen"),
    ];
    try {
      expect(await buchungenPflegen(vertragspflegeDeps, [])).toEqual({ gesetzt: 0, entfernt: 0 });
      for (const spion of spione) expect(spion).not.toHaveBeenCalled();
    } finally {
      for (const spion of spione) spion.mockRestore();
    }
  });
});
