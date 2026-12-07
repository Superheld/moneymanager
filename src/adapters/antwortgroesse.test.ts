// Der Grössenwächter: keine Antwort eines lesenden Aufrufs wächst mit dem Bestand.
//
// Die zweite Hälfte der Regel „Die Oberfläche zeigt nur an" (`adapters/ui/CLAUDE.md`). Die
// erste prüft `architektur.test.ts`: was die Oberfläche aus `application/` holt. Diese hier
// prüft, was über die Tür kommt. Im Server-Betrieb geht jede Antwort über die Leitung, und
// eine Antwort, die mit dem Bestand wächst, wird mit jedem Monat langsamer — der Server
// kodiert sie, das Handy lädt und packt sie aus, oft für Teile, die nie aufgehen.
//
// **Wie gemessen wird.** Derselbe Spielstand zweimal, einmal über `MESSUNG.kurz` Monate,
// einmal über `MESSUNG.lang`: dieselben Konten, Verträge und Fälle, nur dreimal so lange
// gebucht. Jeder lesende Aufruf läuft gegen beide, gemessen wird die kodierte Antwort, so
// wie sie über die Leitung ginge (`kodieren`). Wächst sie um mehr als die Toleranz, ist er
// rot — es sei denn, er steht in `GROESSE_ALTLAST` (`architektur.altlast.ts`).
//
// **Welche Aufrufe.** Jeder Name aus `ERLAUBT` (`leitung/aufrufe.ts`) steht unten entweder
// als lesend (mit Argumenten gegen den Spielstand) oder als schreibend. Ein neuer Aufruf
// macht den Test rot, bis er eingeteilt ist; sonst entginge er der Messung still.

import { beforeAll, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type Database } from "sql.js";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import { kodieren } from "./leitung/kodierung";
import { ERLAUBT } from "./leitung/aufrufe";
import { GROESSE_ALTLAST } from "../architektur.altlast";
import type { IstBuchung, Merkmalskonfiguration } from "../application";
import type { Umsatz } from "../application/import";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

/** Fester Stichtag, wie im Wächter über den Spielstand (`seed.test.ts`). */
const STICHTAG = new Date(2026, 5, 15);
const HEUTE = "2026-06-15";

/** Zwei Bestände, die sich nur darin unterscheiden, wie lange sie schon laufen. */
const MESSUNG = { kurz: 18, lang: 54 };

/**
 * Wie viel eine Antwort zwischen den beiden Beständen wachsen darf: ein Zehntel und ein
 * Kilobyte. Ein Bestand über dreimal so viele Monate bringt dreimal so viele Buchungen; eine
 * Antwort, die mitwächst, liegt weit darüber. Die Toleranz fängt, was gleich gross bleiben
 * SOLL und doch leicht schwankt — andere Datumsangaben, ein Monat mehr im Verlauf eines
 * Fensters.
 */
const TOLERANZ = { anteil: 0.1, bytes: 1024 };

/** Was ein lesender Aufruf an Argumenten braucht, aus dem gerade eingespielten Bestand. */
interface Kontext {
  buchung: IstBuchung;
  /** Ein offener Entwurf mit Dublettenverdacht — der Buchungsdialog fragt nach beiden. */
  entwurf: Umsatz;
  konfiguration: Merkmalskonfiguration;
  /** Die Kategorie mit dem meisten Ungeplanten — die Befunde klappen sie bis zu den Buchungen auf. */
  ungeplant: string | null;
}

/** Der Filter des Kontoauszugs ohne Eingabe, wie die Oberfläche ihn schickt. */
const AUSZUG_FILTER = { suche: "", art: "alle", kategorie: "alle", nurDubletten: false, waehrung: { code: "EUR", skala: 2 }, locale: "de-DE" } as const;
/** Eine Seite, wie die Oberfläche sie holt. */
const SEITE = { ab: 0, anzahl: 100 };

/**
 * Jeder lesende Aufruf mit seinen Argumenten. Die Ids stammen aus dem Spielstand und gibt
 * es in beiden Beständen.
 */
const LESEND: Readonly<Record<string, (k: Kontext) => unknown[]>> = {
  budgetuebersicht: () => [HEUTE],
  uebersicht: () => [HEUTE],
  budgetmonat: () => [HEUTE],
  budgetverlauf: () => ["budget-freizeit", HEUTE],
  budgetzeilen: () => ["budget-freizeit", "2026-05-01", "2026-05-31"],
  buchungLaden: (k) => [k.buchung.id],
  einrichtung: () => [HEUTE],
  budgetbereich: () => [HEUTE],
  einstellungen: () => [],
  experimente: () => [],
  konfigurationPlan: () => [JSON.stringify({ fassung: 1, kategorien: [] })],
  stammdaten: () => [],
  bereichskontenLaden: () => ["ruecklage"],
  abrufstand: () => [HEUTE],
  bankzugaenge: () => [],
  kontozuordnungen: () => [],
  kontozuordnungenNachZugang: () => ["zugang-1"],
  kontoloeschung: () => ["konto-giro"],
  umsaetze: () => [],
  depots: () => [],
  vermoegen: () => [HEUTE],
  vorsorge: () => [HEUTE],
  ruecklagen: () => [HEUTE],
  ruecklageVerlauf: () => ["rue-fall-reise", HEUTE],
  ruecklagezeilen: () => ["rue-fall-reise", "2026-05-01", "2026-05-31"],
  abschlussvorschau: () => ["rue-fall-reise", HEUTE],
  buchungswahl: () => ["rue-fall-kueche"],
  kaufsuche: () => ["0", undefined, undefined],
  uebertragvorschlaege: () => [HEUTE],
  kontobelegung: () => [HEUTE],
  geldJeKonto: () => [HEUTE],
  // Die Analyse fragt je Register mit Zeitraum (seit Leitung 5). Gemessen über einen
  // FESTEN Zeitraum („12"): über „alles" wächst eine Antwort mit dem Zeitraum, nicht mit
  // dem Bestand — das ist die Frage, die gestellt wurde.
  analysekopf: () => [HEUTE],
  analyseverlauf: () => ["12", HEUTE],
  analysekosten: () => ["12", HEUTE],
  analyseaufschluesselung: () => ["2026-05-01", "2026-05-01"],
  // Die Buchungen einer Kategorie über ein Fenster, das weiter zurückreicht als jeder
  // Bestand: im langen stehen dreimal so viele darin, die Antwort bleibt trotzdem begrenzt
  // (`buchungsausschnitt`) — dafür eine Kategorie, die schon im kurzen mehr Buchungen hat,
  // als die Liste zeigt.
  analysebuchungen: () => ["kat-lebensmittel", "2020-01-01", "2026-06-01"],
  // Unter „Ungeplant" über das Fenster der Befunde („12"): so fragt die Oberfläche. Über
  // ein längeres wüchse die Antwort, bis die Grenze greift — mit dem Zeitraum.
  analyseungeplant: (k) => [k.ungeplant, "2025-07-01", "2026-06-01"],
  analysekategorien: () => ["12", HEUTE],
  analyseausblick: () => [HEUTE],
  analyseplanrechnung: () => [HEUTE],
  analysebefunde: () => ["12", HEUTE],
  // Die Wahl der Monate wächst mit dem Bestand, um einen kurzen Schlüssel je Monat.
  analysebericht: () => ["monat", null, HEUTE],
  depotentwicklung: () => ["12", HEUTE],
  vertraege: () => [HEUTE],
  vertragsliste: () => [],
  vertragserkennungen: () => [],
  vertragszuordnungen: () => [],
  spuren: () => [],
  kategorisierung: () => [],
  offeneUmsaetze: () => [],
  importLaeufe: () => [],
  merkmalskonfiguration: () => [],
  trainingsdaten: (k) => [k.konfiguration],
  modellStand: (k) => [k.konfiguration],
  laufhistorie: () => [],
  merkmalswirkung: (k) => [k.konfiguration],
  kategorieAbgleichVorschau: () => [],
  // Eine Frage über EINE Zahlung; die Felder sind erfunden, die Antwort hängt am Modell.
  merkmaleZuBuchung: () => [{ gegenpartei: "Kesselmann", verwendungszweck: "Probe", betrag: -1200 }],
  konten: () => [],
  // Die erste Seite: eine Seite, egal wie lange das Konto schon gebucht ist.
  kontoauszug: () => ["konto-giro", AUSZUG_FILTER, SEITE, HEUTE],
  // Der Spielstand hat keinen Verdacht zwischen zwei GEBUCHTEN Zeilen (seine Zwillinge
  // liegen im Eingang), die Antwort ist hier also leer. Sie trägt höchstens zwei Seiten,
  // egal wie gross der Bestand ist; dass sie die richtigen trägt, prüft
  // `application/kontensichten.test.ts`.
  dublettenvergleich: (k) => [k.buchung.id],
  abgleich: () => [],
  herkunftszeilen: () => ["konto-giro", { status: "alle" }, SEITE],
  herkunftslaeufe: () => ["konto-giro", undefined, SEITE],
  // Der Dialog fragt für EINE Zeile; hier für eine Buchung und einen Entwurf zugleich, so
  // wie aus einem Entwurf heraus die gebuchte Zeile des Zwillings geöffnet wird.
  buchungsdetail: (k) => [{ istId: k.buchung.id, umsatzId: k.entwurf.id }],
  gegenbeinkandidaten: (k) => [k.entwurf.id, "konto-tagesgeld"],
  paarungskandidaten: (k) => [k.buchung.id],
  buchungshistorie: (k) => [k.buchung],
  letztesKonto: () => [],
};

/** Was schreibt — oder, wie `appStarten`, beim Lesen anlegt, was fehlt. Gemessen wird es nicht. */
const SCHREIBEND: readonly string[] = [
  "budgetLoeschen",
  "budgetBetragLoeschen",
  "budgetAnlegen",
  "budgetvorschlagVerwerfen",
  "regionSetzen",
  "experimentSetzen",
  "konfigurationImport",
  "personAnlegen",
  "kontoAnlegen",
  "bereichskontenSetzen",
  "kategorieAnlegen",
  "standardkategorienAnlegen",
  "bankzugangSpeichern",
  "bankzugangLoeschen",
  "kontozuordnungSpeichern",
  "kontozuordnungLoeschen",
  "personLoeschen",
  "kategorieLoeschen",
  "kontoLoeschen",
  "kontoStilllegen",
  "kontoWiederaufnehmen",
  "kontoVollstaendigLoeschen",
  "vorsorgezielFestlegen",
  "vorsorgezielLoeschen",
  "depotAendern",
  "vermoegenswertAnlegen",
  "vermoegenswertAendern",
  "vermoegenswertFuehren",
  "vermoegenswertLoeschen",
  "wertEintragen",
  "wertEntfernen",
  "schuldAnlegen",
  "schuldAendern",
  "schuldFuehren",
  "schuldLoeschen",
  "restschuldEintragen",
  "restschuldEntfernen",
  "uebertragvorschlagVerwerfen",
  "ruecklageAnlegen",
  "ruecklageAktualisieren",
  "ruecklageRateLoeschen",
  "ruecklageZuordnen",
  "ruecklageAbschliessen",
  "ruecklageAusbuchen",
  "ruecklageLoeschen",
  "vertragAnlegen",
  "vertragAktualisieren",
  "vertragLoeschen",
  "vertragsvorschlagIgnorieren",
  "vertragszuordnungenAbgleichen",
  "vertragskategorieUebertragen",
  "vertragserkennungSpeichern",
  "importUebernehmen",
  "umsatzSpeichern",
  "umsaetzeSammelKategorisieren",
  "umsaetzeSammelVerwerfen",
  "umsaetzeBuchen",
  "modellTrainieren",
  "herkunftUmschalten",
  "wortSperren",
  "wortFreigeben",
  "grundausstattungZurueck",
  "kategorieAbgleichAnwenden",
  "kontostandFesthalten",
  "anfangsbestandAbgleichen",
  "dublettenFreigeben",
  "dublettenFreigabeAufheben",
  "umbuchungErfassen",
  "buchungenSammelbearbeiten",
  "buchungenLoeschen",
  "buchungErfassen",
  "buchungBearbeiten",
  "buchungLoeschen",
  "pruefmarkerSetzen",
  "umbuchungLoeschen",
  "bankzeileVerwerfen",
  "buchungSplitten",
  "splitAufheben",
  "buchungenPaaren",
  "gegenbeinErzeugen",
  "umbuchungsBeinBearbeiten",
  "vertragZuordnenVonHand",
  "vertraegeSammelZuordnen",
  "vertragZuordnungZuruecksetzen",
  "paarungLoesen",
  "buchungZuruecksetzen",
  "appStarten",
  "letztesKontoMerken",
];

let SQL: Awaited<ReturnType<typeof initSqlJs>>;

function bestand(monate: number): Database {
  const db = new SQL.Database();
  for (const m of MIGRATIONS) for (const sql of m.sql) db.run(sql);
  seedEinspielen(db, STICHTAG, monate);
  return db;
}

/** Die Grösse jeder lesenden Antwort in Bytes, gegen einen Bestand über `monate` Monate. */
async function messen(monate: number): Promise<Map<string, number>> {
  halter.setzen(pluginApi(bestand(monate)));
  const kontext: Kontext = {
    buchung: await ersteBuchung(),
    entwurf: await entwurfMitZwilling(),
    konfiguration: (await dienste.merkmalskonfiguration()).konfiguration,
    ungeplant: await meisteUngeplant(),
  };
  const raus = new Map<string, number>();
  for (const [name, argumente] of Object.entries(LESEND)) {
    const aufruf = Reflect.get(dienste, name) as (...a: unknown[]) => Promise<unknown>;
    raus.set(name, Buffer.byteLength(kodieren(await aufruf(...argumente(kontext)))));
  }
  return raus;
}

/** Eine Buchung des Bestands, für die Aufrufe über EINE Buchung. */
async function ersteBuchung(): Promise<IstBuchung> {
  const { buchungen } = await dienste.buchungsbestand();
  const aelteste = [...buchungen].sort((a, b) => a.id.localeCompare(b.id))[0];
  return (await dienste.buchungLaden(aelteste.id)) as IstBuchung;
}

/** Die Kategorie mit den meisten Buchungen unter „Ungeplant" im letzten Jahr. */
async function meisteUngeplant(): Promise<string | null> {
  const { ungeplant } = await dienste.analysebefunde("12", HEUTE);
  if (ungeplant.length === 0) throw new Error("Der Spielstand trägt nichts Ungeplantes mehr.");
  return [...ungeplant].sort((a, b) => b.anzahl - a.anzahl)[0].kategorieId ?? null;
}

/** Der offene Entwurf des Spielstands, dessen Zwilling schon verbucht ist (Paar A). */
async function entwurfMitZwilling(): Promise<Umsatz> {
  const offen = await dienste.offeneUmsaetze();
  const gefunden = offen.find((u) => u.gegenpartei === "Aukamp");
  if (!gefunden) throw new Error("Der Spielstand trägt den Entwurf mit Zwilling nicht mehr (Paar A in seedDaten.ts).");
  return gefunden;
}

const waechstZuViel = (kurz: number, lang: number) => lang > kurz * (1 + TOLERANZ.anteil) + TOLERANZ.bytes;

let kurz: Map<string, number>;
let lang: Map<string, number>;
let kurzBestand: number;
let langBestand: number;

beforeAll(async () => {
  const require = createRequire(import.meta.url);
  SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
  kurz = await messen(MESSUNG.kurz);
  kurzBestand = Buffer.byteLength(kodieren(await dienste.buchungsbestand()));
  lang = await messen(MESSUNG.lang);
  langBestand = Buffer.byteLength(kodieren(await dienste.buchungsbestand()));
}, 120_000);

describe("Die Grösse der Antworten", () => {
  it("teilt jeden Aufruf der Leitung ein: lesend oder schreibend, nie beides, keinen fremden", () => {
    const eingeteilt = [...Object.keys(LESEND), ...SCHREIBEND];
    expect(eingeteilt.filter((n, i) => eingeteilt.indexOf(n) !== i)).toEqual([]);
    expect(ERLAUBT.filter((n) => !eingeteilt.includes(n)), "neuer Aufruf: lesend (mit Argumenten) oder schreibend?").toEqual([]);
    expect(eingeteilt.filter((n) => !ERLAUBT.includes(n))).toEqual([]);
  });

  it("sieht überhaupt etwas — die Bestände unterscheiden sich, die Antworten sind nicht leer", () => {
    // Gemessen an dem, was nicht über die Leitung geht: dem ganzen Buchungsbestand.
    expect(langBestand).toBeGreaterThan(kurzBestand * 2);
    expect(kurz.get("uebersicht")!).toBeGreaterThan(1024);
  });

  it("keine lesende Antwort wächst mit dem Bestand, ausser der Altlast", () => {
    const geduldet = new Set(GROESSE_ALTLAST.flatMap((g) => g.aufrufe));
    const zuGross = Object.keys(LESEND)
      .filter((n) => !geduldet.has(n) && waechstZuViel(kurz.get(n)!, lang.get(n)!))
      .map((n) => `${n}: ${kurz.get(n)} → ${lang.get(n)} Bytes`);
    expect(zuGross).toEqual([]);
  });

  it("die Altlast enthält nur, was wirklich noch wächst, und jeden Aufruf einmal", () => {
    const alle = GROESSE_ALTLAST.flatMap((g) => g.aufrufe);
    expect(alle.filter((n, i) => alle.indexOf(n) !== i)).toEqual([]);
    expect(alle.filter((n) => !(n in LESEND))).toEqual([]);
    expect(alle.filter((n) => !waechstZuViel(kurz.get(n)!, lang.get(n)!))).toEqual([]);
  });
});
