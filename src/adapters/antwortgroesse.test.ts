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
// **Und eine feste Obergrenze** (seit 2026-12-13, `ANTWORT_GRENZE`). Nicht zu wachsen
// reicht nicht: `konten` wuchs nicht und trug trotzdem den ganzen Kategorienbaum, nach
// jeder Änderung neu, neben der Liste, die sich geändert hatte. Jede lesende Antwort bleibt
// deshalb in beiden Beständen unter der Grenze, ausser sie steht mit einem Satz Grund in
// `GROESSE_AUSNAHMEN` (`architektur.altlast.ts`); eine Ausnahme, die darunter liegt, ist rot.
// Die Grenze ist so gewählt, dass Kategorienbaum und Kontoliste zusammen darüber liegen —
// das prüft der Test selbst, sonst hielte sie nichts auf.
//
// **Welche Aufrufe.** Jeder Name aus `ERLAUBT` (`leitung/aufrufe.ts`) steht unten entweder
// als lesend (mit Argumenten gegen den Spielstand) oder als schreibend. Ein neuer Aufruf
// macht den Test rot, bis er eingeteilt ist; sonst entginge er der Messung still.

import { beforeAll, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type Database } from "sql.js";
import { nahtSetzen, type Datenbanknaht } from "./persistence/naht";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import { kodieren } from "./leitung/kodierung";
import { ERLAUBT } from "./leitung/aufrufe";
import { GROESSE_ALTLAST, GROESSE_AUSNAHMEN } from "../architektur.altlast";
import { SCHREIBEND } from "../testwerkzeug/schreibwege";
import { HERKUNFTSSEITE_HOECHSTENS, ENTWURFSSEITE_HOECHSTENS, AUFGABENSEITE_HOECHSTENS, AUSGABENSEITE_HOECHSTENS, BUDGETSEITE_HOECHSTENS, RUECKLAGENSEITE_HOECHSTENS, KOMMT_SEITE_HOECHSTENS, MONATSSEITE_HOECHSTENS, type IstBuchung, type Merkmalskonfiguration, type Vertragserkennung } from "../application";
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

/**
 * Die feste Obergrenze einer lesenden Antwort, kodiert, in beiden Beständen: 8 KiB. Darunter
 * passt eine Liste, wie ein Bildschirm sie beim Öffnen zeigt, oder der Kategorienbaum
 * allein — beide zusammen nicht (geprüft unten). Wer darüber liegt, steht in
 * `GROESSE_AUSNAHMEN` oder fragt nach, was er erst auf eine Handlung zeigt.
 */
const ANTWORT_GRENZE = 8 * 1024;

/** Was ein lesender Aufruf an Argumenten braucht, aus dem gerade eingespielten Bestand. */
interface Kontext {
  buchung: IstBuchung;
  /** Ein offener Entwurf mit Dublettenverdacht — der Buchungsdialog fragt nach beiden. */
  entwurf: Umsatz;
  konfiguration: Merkmalskonfiguration;
  /** Die Kategorie mit dem meisten Ungeplanten — die Befunde klappen sie bis zu den Buchungen auf. */
  ungeplant: string | null;
  /** Der Lauf, der dem Girokonto am meisten brachte. */
  lauf: string;
  /** Die gespeicherte Regel eines monatlichen Vertrags — der Dialog probiert sie. */
  erkennung: Vertragserkennung;
  /** Das jüngste Training und sein häufigstes Verwechslungspaar — die Karte klappt es auf. */
  pruefung: { laufId: string; paar: { tatsaechlich: string; vorhergesagt: string } };
}

/** Der Filter des Kontoauszugs ohne Eingabe, wie die Oberfläche ihn schickt. */
const AUSZUG_FILTER = { suche: "", art: "alle", kategorie: "alle", nurDubletten: false, waehrung: { code: "EUR", skala: 2 }, locale: "de-DE" } as const;
/** Der Filter der Inbox ohne Eingabe, wie die Oberfläche ihn schickt. */
const INBOX_FILTER = { kontoId: "alle", status: "alle", suche: "" } as const;
/** Eine Seite, wie die Oberfläche sie holt. */
const SEITE = { ab: 0, anzahl: 100 };
/**
 * Eine Seite unter einer Vertragszeile — kleiner als die Zahlungen eines monatlichen
 * Vertrags schon im kurzen Bestand, sonst mässe der Vergleich die Länge der Liste und
 * nicht die Grenze der Seite.
 */
const VERTRAGSSEITE = { ab: 0, anzahl: 10 };
/** Ein monatlicher Vertrag des Spielstands, in beiden Beständen mit Zahlungen jeden Monat. */
const VERTRAG = "vertrag-miete";
/** Der Filter der Wortliste ohne Eingabe, wie die Werkbank ihn schickt. */
const WORTFILTER = { suche: "", zustand: "", herkunft: "", mitStandard: false } as const;
/** Eine Seite der Wortliste, wie die Werkbank sie holt. */
const WORTSEITE = { ab: 0, anzahl: 50 };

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
  kontoangaben: () => ["konto-giro"],
  bereichskontenLaden: () => ["ruecklage"],
  abrufstand: () => [HEUTE],
  bankzugaenge: () => [],
  bankzugangsseite: () => [HEUTE],
  bankkontenwahl: () => ["zugang-giro", [{ schluessel: "probe" }]],
  sicherungsstand: () => [],
  kontozuordnungen: () => [],
  kontozuordnungenNachZugang: () => ["zugang-1"],
  kontoloeschung: () => ["konto-giro"],
  // Der jüngste Belegtag eines Kontos: ein Datum, egal wie lange es schon gebucht ist.
  letzterBelegtag: () => ["konto-giro"],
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
  vertragszahlungen: () => [VERTRAG, VERTRAGSSEITE],
  zuordnungsvorschlaege: () => [VERTRAG, VERTRAGSSEITE],
  erkennungsprobe: (k) => [k.erkennung],
  merkmalsvorschlag: () => [VERTRAG],
  // Die Inbox hängt an dem, was ein Dateiimport brachte und noch offen ist, nicht an der
  // Länge des Bestands; der Verdacht darin rechnet trotzdem über den ganzen Bestand.
  inbox: () => [INBOX_FILTER, SEITE],
  weggelegte: () => [SEITE],
  entwuerfe: () => [INBOX_FILTER, { ab: 0, anzahl: ENTWURFSSEITE_HOECHSTENS }],
  merkmalskonfiguration: () => [],
  // Die Werkbank des Trainings (seit Leitung 8): Zahlen über das Material, eine Seite der
  // Wörter, das Modell ohne Gewichte, die Läufe ohne Vorhersagen. Gemessen NACH zwei
  // Trainings (`messen`), sonst stünde für Modell und Läufe nur „nichts da“.
  trainingsdaten: (k) => [k.konfiguration],
  wortbestand: () => [WORTFILTER, null, WORTSEITE],
  // Eine Seite mit EINER Zeile: das Paar hat schon im kurzen Bestand eine, sonst mässe der
  // Vergleich die Länge der Liste und nicht die Grenze der Seite (wie `VERTRAGSSEITE`).
  verwechslungszeilen: (k) => [k.pruefung.laufId, k.pruefung.paar, { ab: 0, anzahl: 1 }],
  modellStand: (k) => [k.konfiguration],
  laufhistorie: () => [],
  merkmalswirkung: (k) => [k.konfiguration],
  kategorieAbgleichVorschau: () => [],
  // Eine Frage über EINE Zahlung; die Felder sind erfunden, die Antwort hängt am Modell.
  merkmaleZuBuchung: () => [{ gegenpartei: "Kesselmann", verwendungszweck: "Probe", betrag: -1200 }],
  konten: () => [],
  // Was nur das gewählte Konto betrifft (seit Leitung 10): Vormerkungen, Depot.
  kontodetail: () => ["konto-giro"],
  // Die Seiten der neuen Oberfläche, mit der grössten Seite, die sie hergeben.
  uebersichtsstand: () => [HEUTE],
  kommtNoch: () => [{ ab: 0, anzahl: KOMMT_SEITE_HOECHSTENS }, HEUTE],
  monatsplan: () => [HEUTE],
  kontostand: () => ["konto-giro", HEUTE],
  kontomonat: () => ["konto-giro", "2026-05", AUSZUG_FILTER, { ab: 0, anzahl: MONATSSEITE_HOECHSTENS }, HEUTE],
  // Ein Buchstabe, der überall vorkommt: beide Bestände füllen die Seite.
  kontosuche: () => ["konto-giro", { ...AUSZUG_FILTER, suche: "e" }, { ab: 0, anzahl: MONATSSEITE_HOECHSTENS }],
  kontowochen: () => ["konto-giro", HEUTE],
  ausgabenmonat: () => ["2026-05", HEUTE],
  // Die Kategorie mit den meisten Buchungen, mit der grössten Seite.
  ausgabenblatt: () => ["kat-lebensmittel", "2026-05", { ab: 0, anzahl: AUSGABENSEITE_HOECHSTENS }, HEUTE],
  ohneBudget: () => ["2026-05", HEUTE],
  ohneBudgetBlatt: (k) => [k.ungeplant, "2026-05", { ab: 0, anzahl: AUSGABENSEITE_HOECHSTENS }, HEUTE],
  ausgabenverlauf: () => ["12", HEUTE],
  geldausblick: () => [null, HEUTE],
  aufgaben: () => [{ ab: 0, anzahl: AUFGABENSEITE_HOECHSTENS }, HEUTE],
  buchungsblatt: (k) => [k.buchung.id, HEUTE],
  budgetsstand: () => [HEUTE],
  budgetdetails: () => ["2026-05", HEUTE],
  budgetblatt: () => ["budget-lebensmittel", { ab: 0, anzahl: BUDGETSEITE_HOECHSTENS }, HEUTE],
  budgetwahl: () => [HEUTE],
  budgetannahme: () => ["kat-lebensmittel", HEUTE],
  ruecklagenseite: () => [HEUTE],
  ruecklagendetails: () => [HEUTE],
  ruecklageblatt: () => ["rue-fall-reise", { ab: 0, anzahl: RUECKLAGENSEITE_HOECHSTENS }, HEUTE],
  ruecklagenformular: () => [],
  ruecklagengeschichte: () => [],
  zuordenbareBuchungen: () => ["rue-fall-teleskop", ""],
  vorsorgeueberblick: () => [HEUTE],
  vorsorgedetails: () => [HEUTE],
  vermoegensstand: () => [HEUTE],
  vermoegensdetails: () => [],
  // Über zwölf Monate; „jahre" wächst mit dem Zeitraum, um eine Zeile je Jahr.
  vermoegensverlauf: () => ["12", HEUTE],
  vermoegensblatt: () => ["schuld", "schuld-ratenkredit", HEUTE],
  vermoegenswahl: () => ["schuld-ratenkredit", HEUTE],
  depotblatt: () => ["depot-1", HEUTE],
  depotverlauf: () => ["depot-1", "12", HEUTE],
  vorsorgewahl: () => [HEUTE],
  vertragsstand: () => [HEUTE],
  vertragsjahr: () => [2026, HEUTE],
  vertragsmonat: () => ["2026-05", HEUTE],
  vertragsuebersicht: () => [HEUTE],
  // Eine Seite, die schon im kurzen Bestand voll ist (wie `VERTRAGSSEITE`).
  vertragsblatt: () => [VERTRAG, VERTRAGSSEITE, HEUTE],
  vertragswahl: () => [HEUTE],
  vertragsregel: () => [VERTRAG],
  vertragsannahme: () => ["Steenbeck", null, HEUTE],
  // Der Kategorienbaum allein, für die Auswahlfelder des Kontoauszugs (seit Leitung 10).
  kategorienliste: () => [],
  // Die erste Seite: eine Seite, egal wie lange das Konto schon gebucht ist.
  kontoauszug: () => ["konto-giro", AUSZUG_FILTER, SEITE, HEUTE],
  kontoauszugzeilen: (k) => [k.buchung.kontoId, [k.buchung.id], AUSZUG_FILTER, HEUTE],
  // Der Spielstand hat keinen Verdacht zwischen zwei GEBUCHTEN Zeilen (seine Zwillinge
  // liegen im Eingang), die Antwort ist hier also leer. Sie trägt höchstens zwei Seiten,
  // egal wie gross der Bestand ist; dass sie die richtigen trägt, prüft
  // `application/kontensichten.test.ts`.
  dublettenvergleich: (k) => [k.buchung.id],
  abgleich: () => [],
  kontoabgleich: () => ["konto-giro"],
  herkunftszeilen: () => ["konto-giro", { status: "alle" }, SEITE],
  herkunftslaeufe: () => ["konto-giro", undefined, SEITE],
  kontolaeufe: () => ["konto-giro", { ab: 0, anzahl: HERKUNFTSSEITE_HOECHSTENS }],
  kontolauf: (k) => ["konto-giro", k.lauf, { ab: 0, anzahl: HERKUNFTSSEITE_HOECHSTENS }],
  // Der Dialog fragt für EINE Zeile; hier für eine Buchung und einen Entwurf zugleich, so
  // wie aus einem Entwurf heraus die gebuchte Zeile des Zwillings geöffnet wird.
  buchungsdetail: (k) => [{ istId: k.buchung.id, umsatzId: k.entwurf.id }],
  gegenbeinkandidaten: (k) => [k.entwurf.id, "konto-tagesgeld"],
  paarungskandidaten: (k) => [k.buchung.id],
  buchungshistorie: (k) => [k.buchung],
  buchungsbearbeitung: (k) => [k.buchung.id],
  buchungsverlauf: (k) => [k.buchung.id],
  eintragskonten: () => [],
  letztesKonto: () => [],
};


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
  const konfiguration = (await dienste.merkmalskonfiguration()).konfiguration;
  // Der Spielstand trägt kein Modell und keinen Lauf. Zweimal trainiert, damit das zweite
  // Training einen Vergleich mit dem vorigen trägt; gemessen wird seine Antwort mit (unter
  // ihrem Namen), obwohl es ein schreibender Aufruf ist: sie trägt Protokoll, Matrix und
  // Paare, und die Prüfmenge wächst mit dem Bestand.
  await dienste.modellTrainieren(konfiguration);
  const training = await dienste.modellTrainieren(konfiguration);
  const verwechslung = training.verwechslung;
  if (!verwechslung?.paare.length) throw new Error("Der Spielstand trägt kein Verwechslungspaar mehr.");
  const kontext: Kontext = {
    buchung: await ersteBuchung(),
    entwurf: await entwurfMitZwilling(),
    konfiguration,
    ungeplant: await meisteUngeplant(),
    lauf: await groessterLauf(),
    erkennung: await erkennungVon(VERTRAG),
    pruefung: { laufId: verwechslung.laufId, paar: verwechslung.paare[0] },
  };
  const raus = new Map<string, number>([["modellTrainieren", Buffer.byteLength(kodieren(training))]]);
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

async function groessterLauf(): Promise<string> {
  const { zeilen } = await dienste.kontolaeufe("konto-giro", { ab: 0, anzahl: HERKUNFTSSEITE_HOECHSTENS });
  if (!zeilen.some((l) => l.neue > 0)) throw new Error("Der Spielstand trägt keinen Lauf mehr für das Girokonto.");
  return [...zeilen].sort((a, b) => b.neue - a.neue)[0].id;
}

/** Die gespeicherte Erkennungsregel eines Vertrags. */
async function erkennungVon(vertragId: string): Promise<Vertragserkennung> {
  const gefunden = (await dienste.vertragserkennungen()).find((e) => e.vertragId === vertragId);
  if (!gefunden) throw new Error(`Der Spielstand trägt keine Erkennungsregel für ${vertragId} mehr.`);
  return gefunden;
}

/** Der offene Entwurf des Spielstands, dessen Zwilling schon verbucht ist (Paar A). */
async function entwurfMitZwilling(): Promise<Umsatz> {
  const { zeilen } = await dienste.inbox({ ...INBOX_FILTER, suche: "Aukamp" }, SEITE);
  const gefunden = zeilen.find((z) => z.umsatz.gegenpartei === "Aukamp")?.umsatz;
  if (!gefunden) throw new Error("Der Spielstand trägt den Entwurf mit Zwilling nicht mehr (Paar A in seedDaten.ts).");
  return gefunden;
}

const waechstZuViel = (kurz: number, lang: number) => lang > kurz * (1 + TOLERANZ.anteil) + TOLERANZ.bytes;

let kurz: Map<string, number>;
let lang: Map<string, number>;
let kurzBestand: number;
let langBestand: number;

beforeAll(async () => {
  // Die Sicherungen liegen neben der Datenbank; hier genügen erfundene Tage.
  nahtSetzen({ sicherung: { auflisten: async () => ["2026-06-14", HEUTE] } } as unknown as Datenbanknaht);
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

  // Seit die Altlast leer ist (2026-12-07), steht kein Aufruf mehr da, an dem sich zeigen
  // liesse, dass der Vergleich ein Wachsen erkennt. Der Beleg ist deshalb der ganze
  // Buchungsbestand, der nicht über die Leitung geht: an ihm MUSS die Regel anschlagen.
  it("sieht überhaupt etwas — die Bestände unterscheiden sich, der Vergleich schlägt an, die Antworten sind nicht leer", () => {
    expect(langBestand).toBeGreaterThan(kurzBestand * 2);
    expect(waechstZuViel(kurzBestand, langBestand)).toBe(true);
    expect(kurz.get("uebersicht")!).toBeGreaterThan(1024);
    // Und die Werkbank trägt nach dem Training etwas: Modell, Läufe, eine Seite Wörter, eine Matrix.
    for (const n of ["modellStand", "laufhistorie", "wortbestand", "verwechslungszeilen", "modellTrainieren"]) {
      expect(kurz.get(n)!, n).toBeGreaterThan(140);
    }
  });

  it("die Antwort eines Trainings wächst nicht mit dem Bestand", () => {
    expect(waechstZuViel(kurz.get("modellTrainieren")!, lang.get("modellTrainieren")!), `${kurz.get("modellTrainieren")} → ${lang.get("modellTrainieren")} Bytes`).toBe(false);
  });

  it("keine lesende Antwort wächst mit dem Bestand, ausser der Altlast", () => {
    const geduldet = new Set(GROESSE_ALTLAST.flatMap((g) => g.aufrufe));
    const zuGross = Object.keys(LESEND)
      .filter((n) => !geduldet.has(n) && waechstZuViel(kurz.get(n)!, lang.get(n)!))
      .map((n) => `${n}: ${kurz.get(n)} → ${lang.get(n)} Bytes`);
    expect(zuGross).toEqual([]);
  });

  it("die Grenze hält etwas auf: Kategorienbaum und Kontoliste zusammen liegen darüber", () => {
    // Die Form von `konten` bis Leitung 10, nur mit den beiden Teilen, die es heute getrennt gibt.
    expect(kurz.get("kategorienliste")!).toBeGreaterThan(ANTWORT_GRENZE / 2);
    expect(kurz.get("kategorienliste")! + kurz.get("konten")!).toBeGreaterThan(ANTWORT_GRENZE);
    // Und jede für sich darunter — sonst hätte der Umbau nichts gebracht.
    expect(kurz.get("kategorienliste")!).toBeLessThanOrEqual(ANTWORT_GRENZE);
    expect(lang.get("konten")!).toBeLessThanOrEqual(ANTWORT_GRENZE);
  });

  it("keine lesende Antwort liegt über der Grenze, ausser den Ausnahmen", () => {
    const ausgenommen = new Set(GROESSE_AUSNAHMEN.map((a) => a.aufruf));
    const zuGross = Object.keys(LESEND)
      .filter((n) => !ausgenommen.has(n) && Math.max(kurz.get(n)!, lang.get(n)!) > ANTWORT_GRENZE)
      .map((n) => `${n}: ${kurz.get(n)} / ${lang.get(n)} Bytes`);
    expect(zuGross, "zu gross: nachfragen statt mitschicken, oder mit Grund in GROESSE_AUSNAHMEN").toEqual([]);
  });

  it("die Ausnahmen liegen wirklich darüber, je einmal und mit Grund", () => {
    const alle = GROESSE_AUSNAHMEN.map((a) => a.aufruf);
    expect(alle.filter((n, i) => alle.indexOf(n) !== i)).toEqual([]);
    expect(alle.filter((n) => !(n in LESEND))).toEqual([]);
    expect(alle.filter((n) => Math.max(kurz.get(n)!, lang.get(n)!) <= ANTWORT_GRENZE), "liegt darunter: aus GROESSE_AUSNAHMEN streichen").toEqual([]);
    for (const a of GROESSE_AUSNAHMEN) expect(a.warum.length, a.aufruf).toBeGreaterThan(30);
  });

  it("die Altlast enthält nur, was wirklich noch wächst, und jeden Aufruf einmal", () => {
    const alle = GROESSE_ALTLAST.flatMap((g) => g.aufrufe);
    expect(alle.filter((n, i) => alle.indexOf(n) !== i)).toEqual([]);
    expect(alle.filter((n) => !(n in LESEND))).toEqual([]);
    expect(alle.filter((n) => !waechstZuViel(kurz.get(n)!, lang.get(n)!))).toEqual([]);
  });
});
