// Der Wächter über die Pflege der Verträge: Lesen schreibt nicht, Schreiben pflegt.
//
// Bis 2026-12-07 zog `vertraegeLaden` bei jedem Öffnen der Verträge fehlende
// Erkennungsregeln nach und glich die Zuordnungen ab — ein Lesen, das schrieb. Seitdem
// pflegt jeder Schreibweg, der etwas daran ändert (`danachPflegen` in `dienste.ts`), und
// dieser Test hält beide Hälften fest:
//
//   • **Lesen schreibt nicht.** Nach `vertraege` ist jede Tabelle Zeile für Zeile gleich,
//     auch wenn eine Pflege zu tun hätte.
//   • **Nach jedem Schreibweg ist der Bestand gepflegt.** Für jeden Fall unten liefert
//     `vertraege` ohne Pflege dasselbe wie die alte Fassung, die vorher pflegte — und eine
//     Pflege danach findet nichts mehr zu tun.
//
// **Jeder Schreibweg ist eingeteilt** (`SCHREIBEND`, dazu alles in `AUSGESCHLOSSEN`):
// er pflegt gezielt oder voll (`VERTRAGSPFLEGE`), er pflegt im Use-Case, oder er braucht
// es nicht — mit Grund. Ob und wie ein Weg pflegt, wird gezählt, nicht behauptet:
// `vertraegePflegen` (voll) und `buchungenPflegen` (gezielt) sind umwickelt, und ein Weg,
// der anders pflegt als eingeteilt, ist rot. Dass gezielt dasselbe ergibt wie voll, zeigt
// jeder Fall: ein voller Lauf danach findet nichts mehr und ändert an keiner Tabelle etwas.
//
// Die Daten sind je Fall eigen und erfunden, kein Spielstand: ein Konto, ein Vertrag mit
// monatlichen Zahlungen samt Beleg und ein Umbuchungsvertrag mit seinen Beinen.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "sql.js";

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

import { frischeDb, pluginApi, sqlLaden } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import { vertraegePflegen } from "../application/vertraege/vertragszuordnung";
import { sqliteVertragszuordnungRepository, vertragspflegeDeps } from "./persistence/sqliteVertragZuordnungRepositories";
import { sqliteLedgerRepository } from "./persistence/sqliteLedgerRepository";
import { sqliteUmsatzRepository } from "./persistence/sqliteImportRepositories";
import { sqliteZahlungskontoRepository } from "./persistence/sqliteStammdatenRepositories";
import { SCHREIBEND, VERTRAGSPFLEGE } from "../testwerkzeug/schreibwege";
import { AUSGESCHLOSSEN } from "./leitung/aufrufe";
import type { IstBuchung } from "../core";
import type { VertragEingabe } from "../application/vertraege/vertragAnlegen";
import { zuruecksetzen, type Umsatz } from "../application/import";

const HEUTE = "2026-06-15";
/** Erfunden, mit einer Bankleitzahl, die es nicht gibt (`src/CLAUDE.md`, „IBANs"). */
const IBAN_GIRO = "DE43999999110000123456";
const MONATE = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"];

let db: Database;

beforeAll(sqlLaden);

/** Jede Tabelle mit allen Zeilen, je Tabelle sortiert — der Stand, an dem Lesen nichts ändern darf. */
function abzug(): Record<string, string[]> {
  const tabellen = db.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
  const raus: Record<string, string[]> = {};
  for (const [name] of tabellen[0].values) {
    const zeilen = db.exec(`SELECT * FROM "${String(name)}"`);
    raus[String(name)] = (zeilen[0]?.values ?? []).map((z) => JSON.stringify(z)).sort();
  }
  return raus;
}

/** Eine Zahlung mit Beleg, direkt geschrieben — wie sie ein Import hinterlässt, ohne Pflege. */
async function zahlung(id: string, datum: string, betrag: number, gegenpartei: string): Promise<void> {
  await sqliteLedgerRepository.speichern({ id, datum, betrag, kontoId: "k-giro", charakter: "Aufwand", quelle: "import" });
  await sqliteUmsatzRepository.anlegen({
    id: `u-${id}`, laufId: "l-1", zahlungskontoId: "k-giro", buchungstag: datum, betrag, waehrung: "EUR",
    gegenpartei, verwendungszweck: "", rohHash: `h-${id}`, status: "verbucht", istbuchungId: id,
  });
}

/** Beide Beine einer Umbuchung vom Giro- aufs Tagesgeldkonto, direkt geschrieben. */
async function umbuchung(n: string, datum: string, betrag: number): Promise<void> {
  await sqliteLedgerRepository.speichern({
    id: `ab-${n}`, datum, betrag: -betrag, kontoId: "k-giro", charakter: "Umschichtung", quelle: "manuell",
    transferId: `t-${n}`, gegenkontoId: "k-tages",
  });
  await sqliteLedgerRepository.speichern({
    id: `zu-${n}`, datum, betrag, kontoId: "k-tages", charakter: "Umschichtung", quelle: "manuell",
    transferId: `t-${n}`, gegenkontoId: "k-giro",
  });
}

const QUELLMANN: VertragEingabe = {
  anbieter: "Quellmann", beginn: "2025-12-01", verlaengerung: "keine",
  betrag: 2390, rhythmus: "monatlich", charakter: "Aufwand", kontoId: "k-giro", ersteZahlung: "2026-01-07",
};
const SPARRATE: VertragEingabe = {
  anbieter: "Rate aufs Tagesgeld", beginn: "2025-12-01", verlaengerung: "keine", art: "umbuchung",
  betrag: 15000, rhythmus: "monatlich", charakter: "Umschichtung", kontoId: "k-giro", gegenkontoId: "k-tages",
  ersteZahlung: "2026-01-03",
};

/** Eine Aufteilung in zwei Teile, beide unter einer Kategorie, die es nicht geben muss. */
const TEILE = [{ betrag: 1390, kategorieId: "kat-a" }, { betrag: 1000, kategorieId: "kat-b" }];

/** Die Ids der beiden Verträge des Grundbestands. */
const ids = { quellmann: "", sparrate: "" };

/**
 * Der Grundbestand, über die Wege der App angelegt — also gepflegt: sechs Zahlungen an
 * Quellmann, sechs Umbuchungen aufs Tagesgeld, und beide Verträge dazu.
 */
async function grundbestand(): Promise<void> {
  await sqliteZahlungskontoRepository.speichern({ id: "k-giro", bezeichnung: "Giro", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0, iban: IBAN_GIRO });
  await sqliteZahlungskontoRepository.speichern({ id: "k-tages", bezeichnung: "Tagesgeld", typ: "Tagesgeld", klasse: "ruecklage", inhaberIds: [], saldo: 0 });
  for (const [i, m] of MONATE.entries()) {
    await zahlung(`q-${i}`, `${m}-07`, -2390, "Quellmann");
    await umbuchung(String(i), `${m}-03`, 15000);
  }
  ids.quellmann = (await dienste.vertragAnlegen(QUELLMANN)).vertrag.id;
  ids.sparrate = (await dienste.vertragAnlegen(SPARRATE)).vertrag.id;
}

/** Buchungs-Id → Vertrag und Herkunft, so wie sie gerade gespeichert sind. */
async function zuordnung(buchungId: string) {
  return (await sqliteVertragszuordnungRepository.alle()).find((z) => z.istbuchungId === buchungId);
}

async function buchung(id: string): Promise<IstBuchung> {
  const b = (await sqliteLedgerRepository.alle()).find((x) => x.id === id);
  if (!b) throw new Error(`Buchung ${id} fehlt`);
  return b;
}

async function beleg(id: string): Promise<Umsatz> {
  const u = (await sqliteUmsatzRepository.alle()).find((x) => x.id === id);
  if (!u) throw new Error(`Beleg ${id} fehlt`);
  return u;
}

beforeEach(async () => {
  db = frischeDb();
  halter.setzen(pluginApi(db));
  await grundbestand();
});

describe("Lesen schreibt nicht", () => {
  it("vertraege und seine Nachfragen ändern an keiner Tabelle etwas, auch wenn eine Pflege zu tun hätte", async () => {
    // Eine Zahlung, die zum Vertrag gehört, aber an keinem Schreibweg vorbeikam.
    await zahlung("q-neu", "2026-06-10", -2390, "Quellmann");
    const regel = (await dienste.vertragserkennungen()).find((e) => e.vertragId === ids.quellmann)!;
    const vorher = abzug();

    await dienste.vertraege(HEUTE);
    await dienste.vertragszahlungen(ids.quellmann, { ab: 0, anzahl: 10 });
    await dienste.zuordnungsvorschlaege(ids.quellmann, { ab: 0, anzahl: 10 });
    await dienste.erkennungsprobe(regel);
    await dienste.merkmalsvorschlag(ids.quellmann);

    expect(abzug()).toEqual(vorher);
    // Und es gab etwas zu tun — sonst bewiese der Vergleich nichts.
    expect((await vertraegePflegen(vertragspflegeDeps)).gesetzt).toBe(1);
  });
});

describe("Der Start der App", () => {
  it("bringt einen Bestand auf Stand, den kein Schreibweg gepflegt hat", async () => {
    // So sieht ein Bestand aus, den eine ältere Fassung hinterlässt, in der erst das
    // Öffnen der Verträge pflegte: Zahlungen ohne Zuordnung.
    await zahlung("q-alt", "2025-12-07", -2390, "Quellmann");
    expect(await zuordnung("q-alt")).toBeUndefined();

    await dienste.appStarten();

    expect(await zuordnung("q-alt")).toEqual({ istbuchungId: "q-alt", vertragId: ids.quellmann, herkunft: "automatisch" });
  });
});

/** Ein Schreibweg, durchgespielt am Grundbestand, mit dem, was er sichtbar ändert. */
type Fall = () => Promise<void>;

/**
 * Jeder Weg, der pflegt, mit einem Fall. Wo es geht, zeigt der Fall die Wirkung der
 * Pflege an einer Zuordnung; einige Wege ändern im gewöhnlichen Fall nichts, was die
 * Pflege umwürfe, und pflegen trotzdem, weil ein Sonderfall es kann — dort prüft der Fall
 * nur, dass danach alles auf Stand ist.
 */
const PFLEGT: Readonly<Record<string, Fall>> = {
  async vertragAnlegen() {
    await zahlung("o-1", "2026-05-20", -4100, "Ostrander");
    const { vertrag } = await dienste.vertragAnlegen({ ...QUELLMANN, anbieter: "Ostrander", betrag: 4100 });
    expect((await zuordnung("o-1"))?.vertragId).toBe(vertrag.id);
  },
  async vertragAktualisieren() {
    // Ein anderer Betrag am Umbuchungsvertrag: seine Beine passen nicht mehr.
    await dienste.vertragAktualisieren(ids.sparrate, { ...SPARRATE, betrag: 16000 }, HEUTE);
    expect(await zuordnung("ab-0")).toBeUndefined();
  },
  async vertragErstellen() {
    await zahlung("o-1", "2026-05-20", -4100, "Ostrander");
    const id = await dienste.vertragErstellen({ name: "Ostrander", art: "ausgabe", betrag: 4100, rhythmus: "monatlich", naechste: "2026-06-20", kontoId: "k-giro" }, HEUTE);
    expect((await zuordnung("o-1"))?.vertragId).toBe(id);
  },
  async vertragAendern() {
    await dienste.vertragAendern(ids.sparrate, { betrag: 16000 }, HEUTE);
    expect(await zuordnung("ab-0")).toBeUndefined();
  },
  async vertragLoeschen() {
    // Zwei Verträge greifen auf dieselben Zahlungen; fällt der eine, gehören sie dem anderen.
    const { vertrag: zweiter } = await dienste.vertragAnlegen({ ...QUELLMANN, vertragsnummer: "2" });
    const inhaber = (await zuordnung("q-0"))!.vertragId!;
    await dienste.vertragLoeschen(inhaber);
    expect((await zuordnung("q-0"))?.vertragId).toBe(inhaber === ids.quellmann ? zweiter.id : ids.quellmann);
  },
  async vertragserkennungSpeichern() {
    const regel = (await dienste.vertragserkennungen()).find((e) => e.vertragId === ids.quellmann)!;
    await dienste.vertragserkennungSpeichern({ ...regel, merkmale: [{ art: "empfaenger", muster: "Niemand" }] });
    expect(await zuordnung("q-0")).toBeUndefined();
  },
  async vertragsregelAendern() {
    await dienste.vertragsregelAendern(ids.quellmann, { merkmale: [{ art: "empfaenger", muster: "Niemand" }] });
    expect(await zuordnung("q-0")).toBeUndefined();
  },
  async vertraegeSammelZuordnen() {
    await dienste.vertragZuordnenVonHand("q-0", null);
    await dienste.vertraegeSammelZuordnen(["q-0"], { art: "automatik" });
    expect(await zuordnung("q-0")).toEqual({ istbuchungId: "q-0", vertragId: ids.quellmann, herkunft: "automatisch" });
  },
  async vertragZuordnungZuruecksetzen() {
    await dienste.vertragZuordnenVonHand("q-0", null);
    await dienste.vertragZuordnungZuruecksetzen("q-0");
    expect(await zuordnung("q-0")).toEqual({ istbuchungId: "q-0", vertragId: ids.quellmann, herkunft: "automatisch" });
  },
  async buchungErfassen() {
    // Das Zugangsbein kam von der Bank und nennt das Girokonto; das erfasste Abgangsbein
    // wird mit ihm gepaart und trifft erst als Umschichtung den Umbuchungsvertrag.
    await sqliteLedgerRepository.speichern({ id: "zu-neu", datum: "2026-06-04", betrag: 15000, kontoId: "k-tages", charakter: "Ertrag", quelle: "import" });
    await sqliteUmsatzRepository.anlegen({
      id: "u-zu-neu", laufId: "l-1", zahlungskontoId: "k-tages", buchungstag: "2026-06-04", betrag: 15000, waehrung: "EUR",
      gegenpartei: "Ich", gegenparteiIban: IBAN_GIRO, verwendungszweck: "", rohHash: "h-zu-neu", status: "verbucht", istbuchungId: "zu-neu",
    });
    const b = await dienste.buchungErfassen({ kontoId: "k-giro", datum: "2026-06-04", betrag: -15000, charakter: "Aufwand" });
    expect((await buchung(b.id)).gegenkontoId).toBe("k-tages");
    expect((await zuordnung(b.id))?.vertragId).toBe(ids.sparrate);
  },
  async buchungBearbeiten() {
    const b = await buchung("q-0");
    await dienste.buchungBearbeiten(b, { datum: b.datum, betrag: -9990, charakter: "Aufwand" });
    expect(await zuordnung("q-0")).toBeUndefined();
  },
  async buchungZuruecksetzen() {
    const b = await buchung("q-0");
    await dienste.buchungBearbeiten(b, { datum: b.datum, betrag: -9990, charakter: "Aufwand" });
    await dienste.buchungZuruecksetzen(await buchung("q-0"));
    expect((await buchung("q-0")).betrag).toBe(-2390);
    expect((await zuordnung("q-0"))?.vertragId).toBe(ids.quellmann);
  },
  async buchungAendern() {
    await dienste.buchungAendern("q-0", { betrag: -9990 });
    expect(await zuordnung("q-0")).toBeUndefined();
  },
  async buchungsaenderungenZuruecknehmen() {
    await dienste.buchungAendern("q-0", { betrag: -9990 });
    await dienste.buchungsaenderungenZuruecknehmen("q-0");
    expect((await zuordnung("q-0"))?.vertragId).toBe(ids.quellmann);
  },
  async buchungAufteilen() {
    await dienste.buchungAufteilen("q-0", TEILE);
  },
  async buchungsaufteilungAufheben() {
    await dienste.buchungAufteilen("q-0", TEILE);
    await dienste.buchungsaufteilungAufheben("q-0");
  },
  async buchungUmbuchen() {
    await dienste.umbuchungLoesen("ab-0");
    await dienste.buchungUmbuchen("ab-0", { buchungId: "zu-0" });
    expect((await zuordnung("ab-0"))?.vertragId).toBe(ids.sparrate);
  },
  async umbuchungLoesen() {
    await dienste.umbuchungLoesen("zu-0");
    expect(await zuordnung("ab-0")).toBeUndefined();
  },
  async buchungEntfernen() {
    await dienste.buchungEntfernen("q-0");
  },
  async buchungLoeschen() {
    await dienste.buchungLoeschen("q-0");
  },
  async buchungenLoeschen() {
    await dienste.buchungenLoeschen([await buchung("q-0"), await buchung("q-1")], new Set());
  },
  async bankzeileVerwerfen() {
    await dienste.bankzeileVerwerfen("q-0");
  },
  async buchungSplitten() {
    const b = await buchung("q-0");
    await dienste.buchungSplitten(b, TEILE);
  },
  async splitAufheben() {
    const b = await buchung("q-0");
    await dienste.buchungSplitten(b, TEILE);
    await dienste.splitAufheben(await buchung("q-0"));
  },
  async umbuchungErfassen() {
    const { ab } = await dienste.umbuchungErfassen({ vonKontoId: "k-giro", nachKontoId: "k-tages", datum: "2026-06-04", betrag: 15000 });
    expect((await zuordnung(ab.id))?.vertragId).toBe(ids.sparrate);
  },
  async umbuchungLoeschen() {
    await dienste.umbuchungLoeschen("t-0");
  },
  async paarungLoesen() {
    await dienste.paarungLoesen("t-0");
    expect(await zuordnung("ab-0")).toBeUndefined();
  },
  async buchungenPaaren() {
    await dienste.paarungLoesen("t-0");
    await dienste.buchungenPaaren(await buchung("ab-0"), await buchung("zu-0"));
    expect((await zuordnung("ab-0"))?.vertragId).toBe(ids.sparrate);
  },
  async gegenbeinErzeugen() {
    await sqliteLedgerRepository.speichern({ id: "bar", datum: "2026-06-04", betrag: -15000, kontoId: "k-giro", charakter: "Aufwand", quelle: "manuell" });
    await dienste.gegenbeinErzeugen(await buchung("bar"), "k-tages");
    expect((await zuordnung("bar"))?.vertragId).toBe(ids.sparrate);
  },
  async umbuchungsBeinBearbeiten() {
    // Zehn Tage neben der Fälligkeit: ausserhalb des Fensters, in dem eine Umbuchung ihren Vertrag trifft.
    await dienste.umbuchungsBeinBearbeiten(await buchung("ab-5"), { datum: "2026-06-13" });
    expect(await zuordnung("ab-5")).toBeUndefined();
  },
  async umsatzSpeichern() {
    // Der Beleg geht zurück in den Eingang und nimmt den Empfänger der Buchung mit.
    await dienste.umsatzSpeichern(zuruecksetzen(await beleg("u-q-0")));
    expect(await zuordnung("q-0")).toBeUndefined();
  },
  async umsaetzeBuchen() {
    await sqliteUmsatzRepository.anlegen({
      id: "u-offen", laufId: "l-2", zahlungskontoId: "k-giro", buchungstag: "2025-12-07", betrag: -2390, waehrung: "EUR",
      gegenpartei: "Quellmann", verwendungszweck: "", rohHash: "h-offen", status: "neu",
      vorschlag: { charakter: "Aufwand", quelle: "manuell" },
    });
    await dienste.umsaetzeBuchen([await beleg("u-offen")]);
    const id = (await beleg("u-offen")).istbuchungId!;
    expect((await zuordnung(id))?.vertragId).toBe(ids.quellmann);
  },
  async inboxVerbuchen() {
    // Derselbe Weg wie `umsaetzeBuchen`, nur über die ganze Inbox statt über eine Liste.
    await sqliteUmsatzRepository.anlegen({
      id: "u-inbox", laufId: "l-2", zahlungskontoId: "k-giro", buchungstag: "2025-12-07", betrag: -2390, waehrung: "EUR",
      gegenpartei: "Quellmann", verwendungszweck: "", rohHash: "h-inbox", status: "neu",
      vorschlag: { charakter: "Aufwand", quelle: "manuell" },
    });
    await dienste.inboxVerbuchen();
    const id = (await beleg("u-inbox")).istbuchungId!;
    expect((await zuordnung(id))?.vertragId).toBe(ids.quellmann);
  },
  async inboxRestVerwerfen() {
    // Verwirft offene Belege ohne Buchung; gepflegt wird trotzdem, wie bei `umsatzSpeichern`,
    // über das dieser Weg bis 2026-12-07 Zeile für Zeile lief.
    await sqliteUmsatzRepository.anlegen({
      id: "u-rest", laufId: "l-2", zahlungskontoId: "k-giro", buchungstag: "2026-06-11", betrag: -990, waehrung: "EUR",
      gegenpartei: "Halvern", verwendungszweck: "", rohHash: "h-rest", status: "neu",
    });
    expect(await dienste.inboxRestVerwerfen({ kontoId: "alle", status: "alle", suche: "" })).toBe(1);
    expect((await beleg("u-rest")).status).toBe("verworfen");
  },
  async entwuerfeVerbuchen() {
    await sqliteUmsatzRepository.anlegen({ ...ENTWURF, id: "u-e1", rohHash: "h-e1", vorschlag: { charakter: "Aufwand", quelle: "manuell" } });
    await dienste.entwuerfeVerbuchen(["u-e1"]);
    expect((await zuordnung((await beleg("u-e1")).istbuchungId!))?.vertragId).toBe(ids.quellmann);
  },
  async entwuerfeZuordnen() {
    await sqliteUmsatzRepository.anlegen({ ...ENTWURF, id: "u-e2", rohHash: "h-e2" });
    const kategorie = await dienste.kategorieAnlegen({ name: "Probe Entwurf", defaultCharakter: "Aufwand" });
    await dienste.entwuerfeZuordnen({ ids: ["u-e2"] }, kategorie.id, { verbuchen: true });
    expect((await zuordnung((await beleg("u-e2")).istbuchungId!))?.vertragId).toBe(ids.quellmann);
  },
  async entwuerfeWeglegen() {
    await sqliteUmsatzRepository.anlegen({ ...ENTWURF, id: "u-e3", rohHash: "h-e3" });
    expect(await dienste.entwuerfeWeglegen({ ids: ["u-e3"] })).toBe(1);
  },
  async entwurfZurueckholen() {
    await sqliteUmsatzRepository.anlegen({ ...ENTWURF, id: "u-e4", rohHash: "h-e4", status: "verworfen" });
    await dienste.entwurfZurueckholen("u-e4");
    expect((await beleg("u-e4")).status).toBe("neu");
  },
  async importUebernehmen() {
    const ergebnis = await dienste.importUebernehmen({
      quelle: "csv", zeitpunkt: `${HEUTE}T10:00:00`, konten: [{ quelleKey: "giro", kontoId: "k-giro" }],
      rohUmsaetze: [{ buchungstag: "2026-06-12", betrag: -2390, waehrung: "EUR", gegenpartei: "Quellmann", verwendungszweck: "", kontoName: "giro", quelle: "csv" }],
    } as unknown as Parameters<typeof dienste.importUebernehmen>[0]);
    expect(ergebnis.eingelesen).toBe(1);
  },
  async kontoVollstaendigLoeschen() {
    // Mit dem Tagesgeldkonto verlieren die Abgangsbeine auf dem Girokonto ihren Weg.
    await dienste.kontoStilllegen("k-tages");
    await dienste.kontoVollstaendigLoeschen("k-tages");
    expect(await zuordnung("ab-0")).toBeUndefined();
  },
  async appStarten() {
    await dienste.appStarten();
  },
};

/**
 * Wege, die nichts schreiben, was eine Zuordnung entscheidet — mit Grund. Wer hier einen
 * Weg einträgt, der doch pflegen müsste, wird nur dann rot, wenn er unten einen Fall hat;
 * im Zweifel gehört er nach `PFLEGT`.
 */
/** Eine offene Zeile aus einer Datei, die ein Vertrag des Grundbestands erkennt. */
const ENTWURF = {
  laufId: "l-2", zahlungskontoId: "k-giro", buchungstag: "2025-12-07", betrag: -2390, waehrung: "EUR",
  gegenpartei: "Quellmann", verwendungszweck: "", status: "neu",
} as const;

const OHNE_PFLEGE: Readonly<Record<string, string>> = {
  vertragZuordnenVonHand: "Eine Handzuordnung überspringt der Abgleich; nachgezogen wird nur für Verträge ohne Regel, und die gibt es nach einer Pflege nur als Umbuchungsvertrag, der keine bekommt.",
  vertragskategorieUebertragen: "Schreibt Kategorien; die Erkennung fragt nach Empfänger, Zweck, Gläubiger-ID, Betrag, Datum und Weg.",
  vertragsvorschlagIgnorieren: "Schreibt eine Einstellung.",
  buchungenSammelbearbeiten: "Ändert nur Kategorie und Notiz.",
  kategorieSetzen: "Ändert nur Kategorie und Prüfmarke.",
  pruefmarkerSetzen: "Setzt die Prüfmarke einer Buchung.",
  buchungenAbhaken: "Nimmt die Prüfmarke von Buchungen.",
  kategorieAbgleichAnwenden: "Schreibt Kategorien.",
  umsaetzeSammelKategorisieren: "Schreibt den Kategorievorschlag offener Belege.",
  umsaetzeSammelVerwerfen: "Verwirft offene Belege; an ihnen hängt noch keine Buchung.",
  kontostandFesthalten: "Schreibt einen Kontostands-Anker, keine Buchung.",
  anfangsbestandAbgleichen: "Schreibt den Anfangsbestand des Kontos, keine Buchung.",
  dublettenFreigeben: "Schreibt eine Freigabe zwischen zwei Belegen.",
  dublettenFreigabeAufheben: "Nimmt eine Freigabe zurück.",
  konfigurationImport: "Legt Kategorien an.",
  kontoAnlegen: "Ein neues Konto trägt keine Buchung.",
  kontoLoeschen: "Löscht nur ein Konto ohne Buchungen.",
  kontoStilllegen: "Ändert nur, ob das Konto geführt wird; Buchungen bleiben.",
  kontoWiederaufnehmen: "Wie kontoStilllegen.",
  ruecklageAusbuchen: "Setzt an der Buchung nur, ob sie gegen ein Budget zählt.",
  altruecklageAusbuchen: "Wie ruecklageAusbuchen.",
  ...Object.fromEntries([
    "budgetLoeschen", "budgetBetragLoeschen", "budgetAnlegen", "budgetErstellen", "budgetAendern", "budgetvorschlagVerwerfen", "regionSetzen",
    "experimentSetzen", "personAnlegen", "bereichskontenSetzen", "kategorieAnlegen", "standardkategorienAnlegen",
    "kategorieAendern", "bankzugangAendern", "bankzugangSpeichern", "bankzugangLoeschen", "kontoAendern", "bankkontenUebernehmen", "umsatzformatSetzen", "kontozuordnungSpeichern", "kontozuordnungLoeschen", "personLoeschen",
    "kategorieLoeschen", "vorsorgezielFestlegen", "vorsorgezielLoeschen", "vorsorgeAendern", "vorsorgeAnnahmeLoeschen", "depotAendern", "vermoegenswertAnlegen",
    "vermoegenswertErstellen", "vermoegenswertAngabenAendern", "schuldErstellen", "schuldAngabenAendern", "depotAngabenAendern", "vorsorgeZaehlt",
    "vermoegenswertAendern", "vermoegenswertFuehren", "vermoegenswertLoeschen", "wertEintragen", "wertEntfernen",
    "schuldAnlegen", "schuldAendern", "schuldFuehren", "schuldLoeschen", "restschuldEintragen", "restschuldEntfernen",
    "uebertragvorschlagVerwerfen", "ruecklageAnlegen", "ruecklageAktualisieren", "ruecklageErstellen", "ruecklageAendern", "ersatzErstellen", "ersatzAendern", "ruecklageKategorieAendern", "ruecklageFormAendern", "ruecklageAlsSparziel",
    "ruecklageRateLoeschen",
    "ruecklageZuordnen", "ruecklageAbschliessen", "ruecklageLoeschen", "modellTrainieren", "herkunftUmschalten",
    "wortSperren", "wortFreigeben", "grundausstattungZurueck", "letztesKontoMerken",
  ].map((n) => [n, "Berührt weder Buchung, Beleg, Vertrag noch Erkennung."])),
};

/** Wege ausserhalb der Leitung, die im Use-Case pflegen oder nichts schreiben. */
const AUSSERHALB: Readonly<Record<string, string>> = {
  bankAbrufen: "Pflegt im Use-Case (`abrufAusfuehren`, geprüft in `abrufAusfuehren.test.ts`).",
  bankAbrufenMit: "Pflegt im Use-Case (`abrufAusfuehren`, geprüft in `abrufAusfuehren.test.ts`).",
};

/** Ein Weg, der nicht pflegen soll, und trotzdem den Bestand auf Stand lässt — Beleg für seinen Grund. */
const OHNE_PFLEGE_FAELLE: Readonly<Record<string, Fall>> = {
  async vertragZuordnenVonHand() {
    await dienste.vertragZuordnenVonHand("q-0", ids.sparrate);
    await dienste.vertragZuordnenVonHand("q-1", null);
  },
  async buchungenSammelbearbeiten() {
    await dienste.buchungenSammelbearbeiten([await buchung("q-0")], { notiz: "Neu", kategorieId: null }, []);
  },
  async pruefmarkerSetzen() {
    await dienste.pruefmarkerSetzen("q-0", true);
  },
  async vertragskategorieUebertragen() {
    await dienste.vertragskategorieUebertragen(ids.quellmann);
  },
  async kontoStilllegen() {
    await dienste.kontoStilllegen("k-tages");
  },
};

describe("Nach jedem Schreibweg ist der Bestand gepflegt", () => {
  it("der Grundbestand ist gepflegt und trägt, was die Fälle voraussetzen", async () => {
    expect(await vertraegePflegen(vertragspflegeDeps)).toEqual({ nachgezogen: 0, gesetzt: 0, entfernt: 0 });
    expect((await zuordnung("q-0"))?.vertragId).toBe(ids.quellmann);
    expect((await zuordnung("ab-0"))?.vertragId).toBe(ids.sparrate);
    expect(await zuordnung("zu-0")).toBeUndefined();
  });

  const alle = { ...PFLEGT, ...OHNE_PFLEGE_FAELLE };
  it.each(Object.keys(alle))("%s", async (name) => {
    zaehler.voll = 0;
    zaehler.gezielt = 0;
    await alle[name]();
    // Gezählt, nicht behauptet: wer gezielt pflegen soll, pflegt gezielt und nie voll, wer
    // voll pflegen soll, voll, und wer nicht pflegen soll, gar nicht. Ein Fall darf vorher
    // andere Wege gehen (etwa erst bearbeiten, dann zurücksetzen) — die zählen mit, und
    // deshalb steht vor einem gezielten Weg kein voller.
    const art = VERTRAGSPFLEGE[name];
    if (art === "gezielt") {
      expect(zaehler.gezielt, "pflegt nicht gezielt").toBeGreaterThan(0);
      expect(zaehler.voll, "pflegt voll, obwohl eingeteilt als gezielt").toBe(0);
    } else if (art === "voll") expect(zaehler.voll, "pflegt nicht voll").toBeGreaterThan(0);
    else expect(zaehler.voll + zaehler.gezielt, "pflegt, obwohl eingeteilt als ohne Pflege").toBe(0);

    // Was die Oberfläche jetzt liest, ist dasselbe wie nach einem vollen Lauf: der findet
    // nichts mehr zu tun und ändert an keiner Tabelle etwas. Für einen gezielten Weg ist
    // das der Beweis, dass gezielt dasselbe ergibt wie voll.
    const ohne = await dienste.vertraege(HEUTE);
    const stand = abzug();
    expect(await vertraegePflegen(vertragspflegeDeps)).toEqual({ nachgezogen: 0, gesetzt: 0, entfernt: 0 });
    expect(abzug()).toEqual(stand);
    expect(await dienste.vertraege(HEUTE)).toEqual(ohne);
  });

  it("teilt jeden Schreibweg ein: pflegt, pflegt im Use-Case oder braucht es nicht", () => {
    const wege = [...SCHREIBEND, ...Object.keys(AUSGESCHLOSSEN)];
    const eingeteilt = [...Object.keys(PFLEGT), ...Object.keys(OHNE_PFLEGE), ...Object.keys(AUSSERHALB)];
    expect(eingeteilt.filter((n, i) => eingeteilt.indexOf(n) !== i), "doppelt eingeteilt").toEqual([]);
    // Was in AUSGESCHLOSSEN steht und weder abruft noch pflegt, schreibt keinen Bestand
    // der Verträge (Updater, Passphrase, Exporte, das Lesen für `/mcp`).
    const ohneBestand = Object.keys(AUSGESCHLOSSEN).filter((n) => !(n in AUSSERHALB));
    expect(wege.filter((n) => !eingeteilt.includes(n) && !ohneBestand.includes(n)), "neuer Schreibweg: pflegt er?").toEqual([]);
    expect(eingeteilt.filter((n) => !wege.includes(n)), "eingeteilt, aber kein Schreibweg").toEqual([]);
    expect(Object.keys(OHNE_PFLEGE_FAELLE).filter((n) => !(n in OHNE_PFLEGE))).toEqual([]);
    // Wer pflegt, hat eine Art (gezielt oder voll) und einen Fall — und umgekehrt.
    expect(Object.keys(PFLEGT).filter((n) => !(n in VERTRAGSPFLEGE)), "pflegt, aber ohne Art").toEqual([]);
    expect(Object.keys(VERTRAGSPFLEGE).filter((n) => !(n in PFLEGT)), "Art, aber kein Fall").toEqual([]);
  });
});
