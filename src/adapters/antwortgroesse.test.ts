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
import { sqliteVertragserkennungRepository } from "./persistence/sqliteVertragZuordnungRepositories";
import { kodieren } from "./leitung/kodierung";
import { ERLAUBT } from "./leitung/aufrufe";
import { GROESSE_ALTLAST, GROESSE_AUSNAHMEN } from "../architektur.altlast";
import { SCHREIBEND } from "../testwerkzeug/schreibwege";
import { HERKUNFTSSEITE_HOECHSTENS, ENTWURFSSEITE_HOECHSTENS, AUFGABENSEITE_HOECHSTENS, AUSGABENSEITE_HOECHSTENS, BUDGETSEITE_HOECHSTENS, RUECKLAGENSEITE_HOECHSTENS, KOMMT_SEITE_HOECHSTENS, MONATSSEITE_HOECHSTENS, type IstBuchung, type Merkmalskonfiguration, type Vertragserkennung } from "../application";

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
  einstellungen: () => [],
  experimente: () => [],
  konfigurationPlan: () => [JSON.stringify({ fassung: 1, kategorien: [] })],
  stammdaten: () => [],
  kontoangaben: () => ["konto-giro"],
  abrufstand: () => [HEUTE],
  bankzugaenge: () => [],
  bankzugangsseite: () => [HEUTE],
  bankkontenwahl: () => ["zugang-giro", [{ schluessel: "probe" }]],
  sicherungsstand: () => [],
  kontoloeschung: () => ["konto-giro"],
  abschlussvorschau: () => ["rue-fall-reise", HEUTE],
  buchungswahl: () => ["rue-fall-kueche"],
  kaufsuche: () => ["0", undefined, undefined],
  analysekosten: () => ["12", HEUTE],
  zuordnungsvorschlaege: () => [VERTRAG, VERTRAGSSEITE],
  erkennungsprobe: (k) => [k.erkennung],
  merkmalsvorschlag: () => [VERTRAG],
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
  // Die Seiten der Oberfläche, mit der grössten Seite, die sie hergeben.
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
  budgetjahr: () => [2026, HEUTE],
  budgetdetails: () => ["2026-05", HEUTE],
  budgetbedarf: () => [HEUTE],
  budgetliste: () => [HEUTE],
  budgetblatt: () => ["budget-lebensmittel", { ab: 0, anzahl: BUDGETSEITE_HOECHSTENS }, HEUTE],
  budgetwahl: () => [HEUTE],
  budgetannahme: () => ["kat-lebensmittel", HEUTE],
  ruecklagenseite: () => [HEUTE],
  ruecklagenjahr: () => [2026, HEUTE],
  ruecklagenmonat: () => ["2026-05", HEUTE],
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
  // Der Spielstand hat keinen Verdacht zwischen zwei GEBUCHTEN Zeilen (seine Zwillinge
  // liegen im Eingang), die Antwort ist hier also leer. Sie trägt höchstens zwei Seiten,
  // egal wie gross der Bestand ist; dass sie die richtigen trägt, prüft
  // `application/kontensichten.test.ts`.
  dublettenvergleich: (k) => [k.buchung.id],
  kontoabgleich: () => ["konto-giro"],
  kontolaeufe: () => ["konto-giro", { ab: 0, anzahl: HERKUNFTSSEITE_HOECHSTENS }],
  kontolauf: (k) => ["konto-giro", k.lauf, { ab: 0, anzahl: HERKUNFTSSEITE_HOECHSTENS }],
  paarungskandidaten: (k) => [k.buchung.id],
  buchungsbearbeitung: (k) => [k.buchung.id],
  buchungsverlauf: (k) => [k.buchung.id],
  eintragskonten: () => [],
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
  return [...buchungen].sort((a, b) => a.id.localeCompare(b.id))[0];
}

/** Die Kategorie, unter der im Mai am meisten ohne Budget stand. */
async function meisteUngeplant(): Promise<string | null> {
  const { zeilen } = await dienste.ohneBudget("2026-05", HEUTE);
  if (zeilen.length === 0) throw new Error("Der Spielstand trägt nichts Ungeplantes mehr.");
  return zeilen[0].kategorieId;
}

async function groessterLauf(): Promise<string> {
  const { zeilen } = await dienste.kontolaeufe("konto-giro", { ab: 0, anzahl: HERKUNFTSSEITE_HOECHSTENS });
  if (!zeilen.some((l) => l.neue > 0)) throw new Error("Der Spielstand trägt keinen Lauf mehr für das Girokonto.");
  return [...zeilen].sort((a, b) => b.neue - a.neue)[0].id;
}

/** Die gespeicherte Erkennungsregel eines Vertrags. */
async function erkennungVon(vertragId: string): Promise<Vertragserkennung> {
  const gefunden = (await sqliteVertragserkennungRepository.alle()).find((e) => e.vertragId === vertragId);
  if (!gefunden) throw new Error(`Der Spielstand trägt keine Erkennungsregel für ${vertragId} mehr.`);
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
    expect(kurz.get("uebersichtsstand")!).toBeGreaterThan(1024);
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

  it("die Grenze hält etwas auf: Kategorienbaum und der Stand der Übersicht zusammen liegen darüber", () => {
    expect(kurz.get("kategorienliste")!).toBeGreaterThan(ANTWORT_GRENZE / 2);
    expect(kurz.get("kategorienliste")! + kurz.get("uebersichtsstand")!).toBeGreaterThan(ANTWORT_GRENZE);
    // Und jede für sich darunter — sonst hätte der Umbau nichts gebracht.
    expect(kurz.get("kategorienliste")!).toBeLessThanOrEqual(ANTWORT_GRENZE);
    expect(lang.get("uebersichtsstand")!).toBeLessThanOrEqual(ANTWORT_GRENZE);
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
