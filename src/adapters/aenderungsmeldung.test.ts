// Der Wächter über die Änderungsmeldung: jeder Schreibweg meldet mindestens, was er ändert.
//
// Die Meldung (`application/aenderungsmeldung.ts`) entscheidet, was ein Bildschirm nach
// einem Schreiben neu fragt. Meldet ein Weg zu wenig, zeigt ein Bildschirm danach einen
// alten Stand und sagt es niemandem — der teuerste Fehler, den diese Meldung haben kann.
// Deshalb wird nicht behauptet, sondern verglichen: jeder Weg aus `SCHREIBEND` läuft gegen
// den Spielstand, der Bestand wird vorher und nachher Tabelle für Tabelle abgezogen, und aus
// dem Unterschied folgt, was die Meldung mindestens sagen muss (`erwartet`):
//
//   • eine Tabelle, die sich ändert, nennt ihren Bereich (`TABELLEN`);
//   • eine Buchung, die neu, weg oder anders ist, steht mit ihrem Konto da, mit der
//     Reichweite, die ihre geänderten Spalten verlangen (`SPALTEN_LAGE`, `SPALTEN_ZEILE`, der
//     Rest ist Einordnung); ebenso, wenn sich ihre Aufteilung, ihr Journal, ihre Rücklage
//     oder ein Beleg an ihr geändert hat;
//   • ein Konto, dessen Anfangsbestand sich ändert, steht mit „lage" da.
//
// Gefragt wird die Meldung so, wie die Tür und der Server sie fragen (`meldungZu` am
// Versprechen des Aufrufs). Mehr zu melden, ist erlaubt — „alle" ist nie falsch, nur teuer.
// Wo ein Weg einzeln mitschreibt (`buchungen: "mitschrift"`), darf er im gewöhnlichen Fall
// aber nicht auf „alle" ausweichen: sonst lüde der Kontoauszug wieder alles neu, und
// niemand merkte es.
//
// Die Fremdschlüssel sind hier AN, anders als sonst im Test (`persistence/CLAUDE.md`): eine
// Löschung, die per CASCADE etwas mitnimmt, soll im Unterschied stehen, so wie in der App.

import { beforeAll, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import { meldungZu, SCHREIBWEGE } from "./aenderungen";
import { SCHREIBEND } from "../testwerkzeug/schreibwege";
import { AENDERUNGSBEREICHE, type Aenderungsbereich, type Aenderungsmeldung, type IstBuchung, type Reichweite } from "../application";
import { zuruecksetzen, type Umsatz } from "../application/import";
import { sqliteUmsatzRepository } from "./persistence/sqliteImportRepositories";
import { sqliteRuecklagenRepository } from "./persistence/sqliteRuecklagenRepository";
import { sqliteKategorieRepository } from "./persistence/sqliteStammdatenRepositories";

/** Fester Stichtag, wie im Wächter über den Spielstand (`seed.test.ts`). */
const STICHTAG = new Date(2026, 5, 15);
const HEUTE = "2026-06-15";
const INBOX_FILTER = { kontoId: "alle", status: "alle", suche: "" } as const;

let SQL: Awaited<ReturnType<typeof initSqlJs>>;
let db: Database;

beforeAll(async () => {
  const require = createRequire(import.meta.url);
  SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
});

function spielstand(): void {
  db = new SQL.Database();
  for (const m of MIGRATIONS) for (const sql of m.sql) db.run(sql);
  seedEinspielen(db, STICHTAG);
  db.run("PRAGMA foreign_keys = ON");
  halter.setzen(pluginApi(db));
}

function zeilen(sql: string): Record<string, unknown>[] {
  const stmt = db.prepare(sql);
  const raus: Record<string, unknown>[] = [];
  while (stmt.step()) raus.push(stmt.getAsObject());
  stmt.free();
  return raus;
}

// --- Was sich geändert hat ----------------------------------------------------

/**
 * Jede Tabelle mit dem Bereich, dem sie gehört. Die Tabellen der Buchung stehen nicht hier:
 * aus ihnen folgen Buchungen, Konten und Reichweite (`erwartet`). Eine Tabelle, die in
 * keiner der beiden Listen steht, macht den Test rot — sonst liefe eine neue still ungeprüft.
 */
const TABELLEN: Readonly<Record<string, Aenderungsbereich>> = {
  person: "stammdaten",
  kategorie: "kategorien",
  zahlungskonto: "konten",
  kontostand_anker: "konten",
  umsatz_roh: "import",
  umsatz_verarbeitung: "import",
  import_lauf: "import",
  dubletten_freigabe: "import",
  vormerkung: "fints",
  bankzugang: "fints",
  bankkonto_zuordnung: "fints",
  depot: "depot",
  depotwert: "depot",
  depotposition: "depot",
  vertrag: "vertraege",
  vertrag_erkennung: "vertraege",
  klassifikator_modell: "klassifikator",
  merkmal_ausschluss: "klassifikator",
  trainingslauf: "klassifikator",
  ruecklage: "ruecklagen",
  ruecklage_ausbuchung: "ruecklagen",
  ruecklage_rate: "ruecklagen",
  ruecklage_zielaenderung: "ruecklagen",
  budget: "budgets",
  budget_betrag: "budgets",
  budget_artwechsel: "budgets",
  vermoegensgegenstand: "vermoegen",
  vermoegenswert: "vermoegen",
  verbindlichkeit: "vermoegen",
  verbindlichkeit_stand: "vermoegen",
  vorsorgeziel: "vermoegen",
  vorsorgeziel_annahme: "vermoegen",
  einstellung: "einstellungen",
};
/** Tabellen, aus denen Buchungen folgen, nicht Bereiche. */
const BUCHUNGSTABELLEN = ["ist_buchung", "ist_buchung_aufteilung", "buchung_journal", "ruecklage_zuordnung"];
/** Tabellen der Desktop-App, die nur der Server benutzt — kein Schreibweg der App fasst sie an. */
const NUR_SERVER = ["geraet", "geraet_passkey", "server_geheimnis", "server_zeitplan", "server_zeitplan_zugang"];

/** Spalten einer Buchung, die Saldo und Reihenfolge verschieben. */
const SPALTEN_LAGE = ["konto_id", "datum", "betrag"];
/** Spalten, die nur die Zeile zeigt; alle übrigen sind Einordnung. */
const SPALTEN_ZEILE = ["notiz", "zu_pruefen", "kategorie_herkunft", "roh_hash"];

type Abzug = Record<string, Map<string, string>>;

/** Je Tabelle: Schlüssel → Zeile. Der Schlüssel ist, was eine Zeile über einen Schreibweg hinweg wiedererkennt. */
function abzug(): Abzug {
  const raus: Abzug = {};
  const tabellen = zeilen("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").map((z) => String(z.name));
  for (const t of tabellen) {
    const m = new Map<string, string>();
    if (t === "ist_buchung_aufteilung") {
      // Eine Aufteilung bekommt bei jedem Speichern neue Kennungen; verglichen wird je Buchung, was sie sagt.
      const je = new Map<string, string[]>();
      for (const z of zeilen("SELECT istbuchung_id, kategorie_id, betrag, notiz FROM ist_buchung_aufteilung")) {
        const id = String(z.istbuchung_id);
        je.set(id, [...(je.get(id) ?? []), JSON.stringify([z.kategorie_id, z.betrag, z.notiz])]);
      }
      for (const [id, teile] of je) m.set(id, JSON.stringify(teile.sort()));
    } else if (t === "buchung_journal" || t === "ruecklage_zuordnung") {
      const je = new Map<string, string[]>();
      for (const z of zeilen(`SELECT * FROM ${t}`)) {
        const id = String(z.istbuchung_id);
        je.set(id, [...(je.get(id) ?? []), JSON.stringify(z)]);
      }
      for (const [id, inhalt] of je) m.set(id, JSON.stringify(inhalt.sort()));
    } else {
      for (const z of zeilen(`SELECT * FROM "${t}"`)) {
        const schluessel = t === "ist_buchung" || "id" in z ? String(z.id) : JSON.stringify(z);
        m.set(schluessel, JSON.stringify(z));
      }
    }
    raus[t] = m;
  }
  return raus;
}

/** Schlüssel, deren Zeile neu, weg oder anders ist. */
function geaendert(a: Map<string, string>, b: Map<string, string>): string[] {
  return [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k));
}

const STUFE: Record<Reichweite, number> = { zeile: 1, einordnung: 2, lage: 3 };
const hoeher = (a: Reichweite | null, b: Reichweite) => (!a || STUFE[b] > STUFE[a] ? b : a);

interface Erwartung {
  bereiche: Set<Aenderungsbereich>;
  /** Buchung → mindestens diese Reichweite. */
  buchungen: Map<string, Reichweite>;
  /** Konto → mindestens diese Reichweite. */
  konten: Map<string, Reichweite>;
  unbekannt: string[];
  leer: boolean;
}

/** Was die Meldung mindestens sagen muss, damit kein Bildschirm einen alten Stand zeigt. */
function erwartet(vorher: Abzug, nachher: Abzug): Erwartung {
  const e: Erwartung = { bereiche: new Set(), buchungen: new Map(), konten: new Map(), unbekannt: [], leer: true };
  const buchung = (id: string | null | undefined, r: Reichweite) => {
    if (!id) return;
    const alt = vorher.ist_buchung.get(id);
    const neu = nachher.ist_buchung.get(id);
    // Eine Buchung, die es weder vorher noch nachher gab, zeigt niemand.
    if (!alt && !neu) return;
    e.buchungen.set(id, hoeher(e.buchungen.get(id) ?? null, r));
    for (const z of [alt, neu]) if (z) konto(String(JSON.parse(z).konto_id), r);
  };
  const konto = (id: string, r: Reichweite) => e.konten.set(id, hoeher(e.konten.get(id) ?? null, r));

  for (const t of Object.keys({ ...vorher, ...nachher })) {
    const schluessel = geaendert(vorher[t] ?? new Map(), nachher[t] ?? new Map());
    if (schluessel.length === 0) continue;
    e.leer = false;
    if (NUR_SERVER.includes(t)) continue;
    if (!BUCHUNGSTABELLEN.includes(t) && !(t in TABELLEN)) {
      e.unbekannt.push(t);
      continue;
    }
    if (t in TABELLEN) e.bereiche.add(TABELLEN[t]);
    for (const k of schluessel) {
      const alt = vorher[t]?.get(k);
      const neu = nachher[t]?.get(k);
      const a = alt ? JSON.parse(alt) : undefined;
      const n = neu ? JSON.parse(neu) : undefined;
      if (t === "ist_buchung") {
        if (!a || !n) buchung(k, "lage");
        else {
          const spalten = Object.keys(n).filter((s) => JSON.stringify(a[s]) !== JSON.stringify(n[s]));
          buchung(
            k,
            spalten.some((s) => SPALTEN_LAGE.includes(s)) ? "lage"
              : spalten.some((s) => !SPALTEN_ZEILE.includes(s)) ? "einordnung" : "zeile",
          );
        }
      } else if (t === "ist_buchung_aufteilung" || t === "ruecklage_zuordnung") buchung(k, "einordnung");
      else if (t === "buchung_journal") buchung(k, "zeile");
      else if (t === "umsatz_verarbeitung") {
        // Ein Beleg an einer Buchung: der Name der Zeile, und der Dublettenvergleich dahinter.
        buchung(a?.istbuchung_id, "zeile");
        buchung(n?.istbuchung_id, "zeile");
      } else if (t === "umsatz_roh") {
        for (const id of [a?.id, n?.id]) buchung(belegBuchung(vorher, nachher, id), "zeile");
      } else if (t === "dubletten_freigabe") {
        for (const id of [a?.umsatz_a, a?.umsatz_b, n?.umsatz_a, n?.umsatz_b]) buchung(belegBuchung(vorher, nachher, id), "zeile");
      } else if (t === "zahlungskonto" && a && n && a.kontostand !== n.kontostand) konto(k, "lage");
    }
  }
  return e;
}

/** Die Buchung, an der ein Beleg vorher oder nachher hing. */
function belegBuchung(vorher: Abzug, nachher: Abzug, umsatzId: unknown): string | undefined {
  for (const a of [nachher, vorher]) {
    for (const z of a.umsatz_verarbeitung.values()) {
      const v = JSON.parse(z);
      if (v.umsatz_id === umsatzId && v.istbuchung_id) return String(v.istbuchung_id);
    }
  }
  return undefined;
}

/** Was an der Meldung fehlt, gemessen an der Erwartung — leer, wenn sie genügt. */
function fehlt(m: Aenderungsmeldung, e: Erwartung): string[] {
  const raus: string[] = [];
  for (const b of e.bereiche) if (!m.bereiche.includes(b)) raus.push(`Bereich ${b}`);
  for (const [id, r] of e.buchungen) {
    if (m.buchungen !== "alle" && !m.buchungen.includes(id)) raus.push(`Buchung ${id}`);
    if (!m.reichweite || STUFE[m.reichweite] < STUFE[r]) raus.push(`Reichweite ${r} (Buchung ${id}, gemeldet ${m.reichweite})`);
  }
  for (const [id, r] of e.konten) {
    if (m.konten !== "alle" && !m.konten.includes(id)) raus.push(`Konto ${id}`);
    if (!m.reichweite || STUFE[m.reichweite] < STUFE[r]) raus.push(`Reichweite ${r} (Konto ${id}, gemeldet ${m.reichweite})`);
  }
  return raus;
}

// --- Die Fälle ------------------------------------------------------------------

async function buchung(id: string): Promise<IstBuchung> {
  const b = await dienste.buchungLaden(id);
  if (!b) throw new Error(`Buchung ${id} fehlt im Spielstand`);
  return b;
}
/** Eine gebuchte Zeile mit Beleg, die keine Umbuchung ist, auf dem Girokonto. */
function gebuchtMitBeleg(n = 0): string {
  const z = zeilen(
    `SELECT b.id FROM ist_buchung b JOIN umsatz_verarbeitung v ON v.istbuchung_id = b.id
     WHERE b.konto_id = 'konto-giro' AND b.transfer_id IS NULL AND b.quelle = 'import' ORDER BY b.id LIMIT 1 OFFSET ${n}`,
  );
  return String(z[0].id);
}
/** Dieselbe Frage, aber nichts kam von der Bank: was sie geliefert hat, löscht kein Weg. */
async function ausDatei(n = 0): Promise<string> {
  db.run("UPDATE import_lauf SET quelle = 'finanzguru' WHERE quelle = 'fints'");
  return gebuchtMitBeleg(n);
}
async function belegVon(buchungId: string): Promise<Umsatz> {
  const u = (await sqliteUmsatzRepository.alle()).find((x) => x.istbuchungId === buchungId);
  if (!u) throw new Error(`Kein Beleg an ${buchungId}`);
  return u;
}
async function offen(): Promise<Umsatz[]> {
  return (await sqliteUmsatzRepository.alle()).filter((u) => u.status === "neu");
}
/** Was in der Inbox wartet: `offen` nennt auch Zeilen eines Bankabrufs, die nicht dorthin gehören. */
async function entwuerfe() {
  return (await dienste.entwuerfe(INBOX_FILTER, { ab: 0, anzahl: 20 })).zeilen;
}
function vertragsbeleg(): string {
  return String(zeilen("SELECT id FROM ist_buchung WHERE vertrag_id = 'vertrag-miete' ORDER BY datum DESC LIMIT 1")[0].id);
}

/**
 * Ein Fall: was vorher stehen muss (nicht gemessen), dann der Aufruf, dessen Versprechen
 * die Meldung trägt.
 */
interface Fall {
  vorher?: () => Promise<unknown>;
  aufruf: (v: never) => Promise<unknown>;
  /** Der Weg ändert am Spielstand nichts (er legt nur an, was fehlt) — dann gibt es nichts zu vergleichen. */
  ohneWirkung?: true;
}
const fall = <V,>(vorher: () => Promise<V>, aufruf: (v: V) => Promise<unknown>): Fall => ({ vorher, aufruf: aufruf as (v: never) => Promise<unknown> });
const direkt = (aufruf: () => Promise<unknown>): Fall => ({ aufruf });

const KESSELMANN = {
  anbieter: "Kesselmann", beginn: "2025-12-01", verlaengerung: "keine", betrag: 2390, rhythmus: "monatlich",
  charakter: "Aufwand", kontoId: "konto-giro", ersteZahlung: "2026-01-07",
} as const;

const FAELLE: Readonly<Record<string, Fall>> = {
  budgetLoeschen: direkt(() => dienste.budgetLoeschen("budget-freizeit")),
  budgetBetragLoeschen: fall(
    async () => String(zeilen("SELECT ab_monat FROM budget_betrag WHERE budget_id = 'budget-lebensmittel' ORDER BY ab_monat DESC")[0].ab_monat),
    (ab) => dienste.budgetBetragLoeschen("budget-lebensmittel", ab),
  ),
  budgetAnlegen: direkt(() => dienste.budgetAnlegen({ kategorieId: "kat-steuern", betragProMonat: 5000, start: "2026-06-01", abMonat: "2026-06", kontoId: "konto-giro" })),
  budgetErstellen: direkt(() => dienste.budgetErstellen({ wofuer: { neu: "Ohlert" }, art: "monatlich", betrag: 5000, kontoId: "konto-giro", abMonat: "2026-06" })),
  budgetAendern: direkt(() => dienste.budgetAendern("budget-freizeit", { betrag: { cent: 21000, abMonat: "2026-06" }, art: { art: "uebertrag", abMonat: "2026-06" }, kontoId: "konto-tagesgeld" })),
  vertragErstellen: direkt(() => dienste.vertragErstellen({ name: "Ohlert", art: "ausgabe", betrag: 1300, rhythmus: "monatlich", naechste: "2026-07-05", kontoId: "konto-giro" }, HEUTE)),
  vertragAendern: direkt(() => dienste.vertragAendern("vertrag-internet", { betrag: 4900, ende: "2026-12-31" }, HEUTE)),
  budgetvorschlagVerwerfen: direkt(() => dienste.budgetvorschlagVerwerfen("kat-sport")),
  regionSetzen: direkt(() => dienste.regionSetzen("en-US")),
  experimentSetzen: direkt(() => dienste.experimentSetzen("training", true)),
  konfigurationImport: direkt(() => dienste.konfigurationImport(JSON.stringify({
    fassung: 1, erzeugt: HEUTE, kategorien: [{ id: "kat-probe", name: "Ohlert-Probe", elternId: null, defaultCharakter: "Aufwand" }],
  }))),
  personAnlegen: direkt(() => dienste.personAnlegen({ name: "Vibora" })),
  kontoAnlegen: direkt(() => dienste.kontoAnlegen({ bezeichnung: "Kasse", typ: "Bargeld" })),
  kontoAendern: direkt(() => dienste.kontoAendern("konto-giro", { name: "Umbenannt" })),
  bereichskontenSetzen: direkt(() => dienste.bereichskontenSetzen("ruecklage", ["konto-tagesgeld", "konto-sparen"])),
  kategorieAnlegen: direkt(() => dienste.kategorieAnlegen({ name: "Probe", defaultCharakter: "Aufwand" })),
  kategorieAendern: direkt(() => dienste.kategorieAendern("kat-sport", { name: "Bewegung", elternId: null })),
  standardkategorienAnlegen: { aufruf: () => dienste.standardkategorienAnlegen(), ohneWirkung: true },
  bankzugangSpeichern: fall(async () => (await dienste.bankzugaenge())[0], (z) => dienste.bankzugangSpeichern({ ...z, bezeichnung: "Umbenannt" })),
  bankzugangAendern: direkt(() => dienste.bankzugangAendern("zugang-giro", { taeglicherAbruf: true })),
  bankkontenUebernehmen: direkt(() => dienste.bankkontenUebernehmen("zugang-giro", [{ schluessel: "neu|", neu: { name: "Probekonto", klasse: "ruecklage" } }])),
  umsatzformatSetzen: direkt(() => dienste.umsatzformatSetzen("zugang-giro", "99999901/1002004", "MT940")),
  bankzugangLoeschen: direkt(() => dienste.bankzugangLoeschen("zugang-giro")),
  kontozuordnungSpeichern: fall(async () => (await dienste.kontozuordnungen())[0], (z) => dienste.kontozuordnungSpeichern({ ...z, letzterAbrufBis: "2026-06-01" })),
  kontozuordnungLoeschen: direkt(() => dienste.kontozuordnungLoeschen("zugang-giro", "99999901/1002004")),
  personLoeschen: direkt(() => dienste.personLoeschen("person-1")),
  kategorieLoeschen: direkt(() => dienste.kategorieLoeschen("kat-sport")),
  kontoLoeschen: fall(async () => (await dienste.kontoAnlegen({ bezeichnung: "Leer", typ: "Giro" })).id, (id) => dienste.kontoLoeschen(id)),
  kontoStilllegen: direkt(() => dienste.kontoStilllegen("konto-sparen")),
  kontoWiederaufnehmen: direkt(() => dienste.kontoWiederaufnehmen("konto-alt")),
  kontoVollstaendigLoeschen: fall(async () => { await ausDatei(); await dienste.kontoStilllegen("konto-tagesgeld"); }, () => dienste.kontoVollstaendigLoeschen("konto-tagesgeld")),
  vorsorgezielFestlegen: direkt(() => dienste.vorsorgezielFestlegen({
    bezeichnung: "Ruhestand", zielMonat: "2050-01", wunschMonatlich: 200000, renteMonatlich: 100000, entnahmeJahre: 25, renditeBp: 300,
  }, HEUTE)),
  vorsorgezielLoeschen: direkt(() => dienste.vorsorgezielLoeschen()),
  vorsorgeAendern: direkt(() => dienste.vorsorgeAendern("vorsorge-1", { abMonat: "2026-06", renditeBp: 100 })),
  vorsorgeAnnahmeLoeschen: direkt(() => dienste.vorsorgeAnnahmeLoeschen("vorsorge-1", "2026-03", HEUTE)),
  depotAendern: direkt(() => dienste.depotAendern("depot-1", { verrechnungskontoId: "konto-giro" })),
  depotAngabenAendern: direkt(() => dienste.depotAngabenAendern("depot-1", { verrechnungskontoId: "konto-giro" })),
  vermoegenswertErstellen: direkt(() => dienste.vermoegenswertErstellen({ name: "Werkhof", art: "immobilie", stichtag: HEUTE, betrag: 100 }, HEUTE)),
  vermoegenswertAngabenAendern: direkt(() => dienste.vermoegenswertAngabenAendern("gegenstand-fahrzeug", { name: "Transporter" })),
  schuldErstellen: direkt(() => dienste.schuldErstellen({ name: "Darlehen", art: "privat", stichtag: HEUTE, betrag: 100 }, HEUTE)),
  schuldAngabenAendern: direkt(() => dienste.schuldAngabenAendern("schuld-privat", { name: "Darlehen" })),
  vorsorgeZaehlt: direkt(() => dienste.vorsorgeZaehlt({ art: "konto", id: "konto-giro" }, true)),
  vermoegenswertAnlegen: direkt(() => dienste.vermoegenswertAnlegen({ bezeichnung: "Werkhof", art: "immobilie" })),
  vermoegenswertAendern: direkt(() => dienste.vermoegenswertAendern("gegenstand-fahrzeug", { bezeichnung: "Transporter", art: "fahrzeug" })),
  vermoegenswertFuehren: direkt(() => dienste.vermoegenswertFuehren("gegenstand-fahrzeug", false)),
  vermoegenswertLoeschen: direkt(() => dienste.vermoegenswertLoeschen("gegenstand-beteiligung")),
  wertEintragen: direkt(() => dienste.wertEintragen("gegenstand-fahrzeug", { stichtag: "2026-06-01", betrag: 1000000 }, HEUTE)),
  wertEntfernen: direkt(() => dienste.wertEntfernen("gegenstand-versicherung", "2022-06-01")),
  schuldAnlegen: direkt(() => dienste.schuldAnlegen({ bezeichnung: "Darlehen", art: "privat" })),
  schuldAendern: direkt(() => dienste.schuldAendern("schuld-privat", { bezeichnung: "Umbenannt", art: "privat" })),
  schuldFuehren: direkt(() => dienste.schuldFuehren("schuld-privat", false)),
  schuldLoeschen: direkt(() => dienste.schuldLoeschen("schuld-privat")),
  restschuldEintragen: direkt(() => dienste.restschuldEintragen("schuld-ratenkredit", { stichtag: "2026-06-01", betrag: 500000 }, HEUTE)),
  restschuldEntfernen: direkt(() => dienste.restschuldEntfernen("schuld-ratenkredit", "2022-12-01")),
  uebertragvorschlagVerwerfen: direkt(() => dienste.uebertragvorschlagVerwerfen("kat-sport")),
  ruecklageAnlegen: direkt(() => dienste.ruecklageAnlegen({
    bezeichnung: "Werkbank", ziel: 60000, fristMonate: 12, beginn: "2026-06-01", kategorieId: "kat-haushalt", kontoId: "konto-tagesgeld",
  })),
  ruecklageAktualisieren: fall(
    async () => (await sqliteRuecklagenRepository.alle()).find((r) => r.id === "rue-fall-reise")!,
    (r) => dienste.ruecklageAktualisieren(r.id, {
      bezeichnung: "Umbenannt", ziel: r.ziel, fristMonate: r.fristMonate, rate: r.ziel ? undefined : r.rate,
      beginn: r.beginn, kategorieId: r.kategorieId, kontoId: r.kontoId,
    }, HEUTE),
  ),
  ruecklageErstellen: direkt(() => dienste.ruecklageErstellen({ name: "Ohlert", form: { ziel: 60000, bis: "2026-12" }, seit: "2026-03", angespart: 10000, kontoId: "konto-tagesgeld" })),
  ruecklageAendern: direkt(() => dienste.ruecklageAendern("rue-fall-lager", { name: "Lager", jeMonat: { cent: 4000, abMonat: "2026-06" }, kontoId: null })),
  ersatzErstellen: direkt(() => dienste.ersatzErstellen({ name: "Werkbank", sache: { wert: 60000, am: "2025-06-01", haelt: 60 } }, HEUTE)),
  ersatzAendern: direkt(() => dienste.ersatzAendern("rue-fall-fernseher", { sache: { wert: 90000, am: "2024-06-15", haelt: 48 } }, HEUTE)),
  ruecklageKategorieAendern: direkt(() => dienste.ruecklageKategorieAendern("rue-fall-lager", null, HEUTE)),
  ruecklageFormAendern: direkt(() => dienste.ruecklageFormAendern("rue-fall-lager", { ziel: 60000, bis: "2027-01" }, HEUTE)),
  ruecklageAlsSparziel: direkt(() => dienste.ruecklageAlsSparziel("rue-fall-kueche", HEUTE)),
  altruecklageAusbuchen: fall(async () => gebuchtMitBeleg(2), (kauf) => dienste.altruecklageAusbuchen("rue-fall-kueche", { datum: HEUTE, buchungId: kauf })),
  ruecklageRateLoeschen: fall(
    async () => db.run("INSERT INTO ruecklage_rate (ruecklage_id, ab_monat, betrag) VALUES ('rue-fall-lager', '2026-05', 4000)"),
    () => dienste.ruecklageRateLoeschen("rue-fall-lager", "2026-05"),
  ),
  ruecklageZuordnen: direkt(() => dienste.ruecklageZuordnen({ istbuchungId: "buchung-fall-05", kategorieId: "kat-sport", ruecklageId: "rue-fall-rennrad" })),
  ruecklageAbschliessen: direkt(() => dienste.ruecklageAbschliessen("rue-fall-reise", { datum: HEUTE, folge: "ende" }, HEUTE)),
  ruecklageAusbuchen: fall(
    // Ausgebucht wird nur noch der Altbestand (ohne Kategorie und ohne Fundfenster).
    async () => ({
      r: (await sqliteRuecklagenRepository.alle()).find((r) => r.id === "rue-fall-kueche")!,
      kauf: gebuchtMitBeleg(2),
    }),
    ({ r, kauf }) => dienste.ruecklageAusbuchen(r, { datum: HEUTE, istbuchungId: kauf }),
  ),
  ruecklageLoeschen: direkt(() => dienste.ruecklageLoeschen("rue-fall-rennrad")),
  vertragAnlegen: direkt(() => dienste.vertragAnlegen(KESSELMANN)),
  vertragAktualisieren: fall(async () => (await dienste.vertragAnlegen(KESSELMANN)).vertrag.id, (id) => dienste.vertragAktualisieren(id, { ...KESSELMANN, betrag: 2490 }, HEUTE)),
  vertragLoeschen: direkt(() => dienste.vertragLoeschen("vertrag-internet")),
  vertragsvorschlagIgnorieren: direkt(() => dienste.vertragsvorschlagIgnorieren("probe")),
  vertragskategorieUebertragen: fall(
    async () => db.run(`UPDATE ist_buchung SET kategorie_id = 'kat-sport' WHERE id = '${vertragsbeleg()}'`),
    () => dienste.vertragskategorieUebertragen("vertrag-miete"),
  ),
  vertragserkennungSpeichern: fall(
    async () => (await dienste.vertragserkennungen()).find((e) => e.vertragId === "vertrag-internet")!,
    (regel) => dienste.vertragserkennungSpeichern({ ...regel, merkmale: [{ art: "empfaenger", muster: "Niemand" }] }),
  ),
  vertragsregelAendern: direkt(() => dienste.vertragsregelAendern("vertrag-internet", { merkmale: [{ art: "empfaenger", muster: "Niemand" }] })),
  importUebernehmen: direkt(() => dienste.importUebernehmen({
    quelle: "csv", zeitpunkt: `${HEUTE}T10:00:00`, konten: [{ quelleKey: "giro", kontoId: "konto-giro" }],
    rohUmsaetze: [{ buchungstag: "2026-06-12", betrag: -2390, waehrung: "EUR", gegenpartei: "Kesselmann", verwendungszweck: "", kontoName: "giro", quelle: "csv" }],
  } as unknown as Parameters<typeof dienste.importUebernehmen>[0])),
  umsatzSpeichern: fall(async () => belegVon(await ausDatei()), (u) => dienste.umsatzSpeichern(zuruecksetzen(u))),
  umsaetzeSammelKategorisieren: fall(
    async () => ({ u: (await offen())[0], k: (await sqliteKategorieRepository.alle()).find((k) => k.id === "kat-sport")! }),
    ({ u, k }) => dienste.umsaetzeSammelKategorisieren([u], k),
  ),
  umsaetzeSammelVerwerfen: fall(async () => (await offen())[0], (u) => dienste.umsaetzeSammelVerwerfen([u])),
  umsaetzeBuchen: fall(
    async () => (await offen()).find((u) => u.vorschlag)!,
    (u) => dienste.umsaetzeBuchen([u]),
  ),
  inboxVerbuchen: direkt(() => dienste.inboxVerbuchen()),
  inboxRestVerwerfen: fall(
    // Der Eingang des Spielstands trägt überall einen Vorschlag; verworfen wird nur, was keinen hat.
    () => sqliteUmsatzRepository.anlegen({
      id: "u-rest", laufId: "lauf-fg-1", zahlungskontoId: "konto-giro", buchungstag: "2026-06-11", betrag: -990, waehrung: "EUR",
      gegenpartei: "Halvern", verwendungszweck: "", rohHash: "h-rest", status: "neu",
    }),
    () => dienste.inboxRestVerwerfen(INBOX_FILTER),
  ),
  entwuerfeVerbuchen: fall(async () => (await entwuerfe()).find((u) => u.fertig)!, (u) => dienste.entwuerfeVerbuchen([u.id])),
  entwuerfeZuordnen: fall(async () => (await entwuerfe())[0], (u) => dienste.entwuerfeZuordnen({ ids: [u.id] }, "kat-sport", { verbuchen: true })),
  entwuerfeWeglegen: fall(async () => (await entwuerfe())[0], (u) => dienste.entwuerfeWeglegen({ ids: [u.id] })),
  entwurfZurueckholen: fall(
    async () => { const u = (await entwuerfe())[0]; await dienste.entwuerfeWeglegen({ ids: [u.id] }); return u; },
    (u) => dienste.entwurfZurueckholen(u.id),
  ),
  modellTrainieren: fall(async () => (await dienste.merkmalskonfiguration()).konfiguration, (k) => dienste.modellTrainieren(k)),
  herkunftUmschalten: direkt(() => dienste.herkunftUmschalten("betrag", false)),
  wortSperren: direkt(() => dienste.wortSperren("probe")),
  wortFreigeben: fall(() => dienste.wortSperren("probe"), () => dienste.wortFreigeben("probe")),
  grundausstattungZurueck: fall(() => dienste.wortSperren("probe"), () => dienste.grundausstattungZurueck()),
  kategorieAbgleichAnwenden: fall(
    async () => {
      await dienste.modellTrainieren((await dienste.merkmalskonfiguration()).konfiguration);
      // Eine automatisch kategorisierte Zeile, die das Modell anders sähe.
      db.run(`UPDATE ist_buchung SET kategorie_id = 'kat-steuern' WHERE id = '${gebuchtMitBeleg(1)}'`);
      return (await dienste.kategorieAbgleichVorschau()).kennung;
    },
    (kennung) => dienste.kategorieAbgleichAnwenden(kennung),
  ),
  kontostandFesthalten: direkt(() => dienste.kontostandFesthalten({ kontoId: "konto-giro", datum: "2026-06-10", betrag: 123400 })),
  anfangsbestandAbgleichen: fall(
    () => dienste.kontostandFesthalten({ kontoId: "konto-bar", datum: "2026-06-10", betrag: 4321 }),
    () => dienste.anfangsbestandAbgleichen("konto-bar"),
  ),
  dublettenFreigeben: fall(
    async () => [await belegVon(gebuchtMitBeleg(0)), await belegVon(gebuchtMitBeleg(1))],
    ([a, b]) => dienste.dublettenFreigeben(a.id, b.id),
  ),
  dublettenFreigabeAufheben: fall(
    async () => {
      const [a, b] = [await belegVon(gebuchtMitBeleg(0)), await belegVon(gebuchtMitBeleg(1))];
      await dienste.dublettenFreigeben(a.id, b.id);
      return [a, b];
    },
    ([a, b]) => dienste.dublettenFreigabeAufheben(a.id, b.id),
  ),
  umbuchungErfassen: direkt(() => dienste.umbuchungErfassen({ vonKontoId: "konto-giro", nachKontoId: "konto-sparen", datum: "2026-06-04", betrag: 5000 })),
  buchungenSammelbearbeiten: fall(
    async () => ({ b: await buchung(gebuchtMitBeleg()), k: await sqliteKategorieRepository.alle() }),
    ({ b, k }) => dienste.buchungenSammelbearbeiten([b], { kategorieId: "kat-steuern" }, k),
  ),
  kategorieSetzen: fall(
    async () => {
      const ids = [gebuchtMitBeleg(0), gebuchtMitBeleg(1)];
      await dienste.pruefmarkerSetzen(ids[0], true);
      return ids;
    },
    (ids) => dienste.kategorieSetzen(ids, "kat-steuern"),
  ),
  buchungenLoeschen: fall(
    async () => [await buchung(await ausDatei(0)), await buchung(await ausDatei(1))],
    (b) => dienste.buchungenLoeschen(b, new Set()),
  ),
  buchungErfassen: direkt(() => dienste.buchungErfassen({ kontoId: "konto-bar", datum: "2026-06-04", betrag: -1500, charakter: "Aufwand" })),
  buchungBearbeiten: fall(async () => buchung(gebuchtMitBeleg()), (b) => dienste.buchungBearbeiten(b, { datum: b.datum, betrag: -9990, charakter: b.charakter })),
  buchungLoeschen: fall(() => ausDatei(), (id) => dienste.buchungLoeschen(id)),
  pruefmarkerSetzen: direkt(() => dienste.pruefmarkerSetzen(gebuchtMitBeleg(), true)),
  buchungenAbhaken: fall(
    async () => {
      const ids = [gebuchtMitBeleg(0), gebuchtMitBeleg(1)];
      for (const id of ids) await dienste.pruefmarkerSetzen(id, true);
      return ids;
    },
    (ids) => dienste.buchungenAbhaken(ids),
  ),
  umbuchungLoeschen: direkt(() => dienste.umbuchungLoeschen("transfer-18")),
  bankzeileVerwerfen: fall(() => ausDatei(), (id) => dienste.bankzeileVerwerfen(id)),
  buchungSplitten: fall(async () => buchung(gebuchtMitBeleg()), (b) => dienste.buchungSplitten(b, [
    { betrag: b.betrag - Math.trunc(b.betrag / 2), kategorieId: "kat-steuern" },
    { betrag: Math.trunc(b.betrag / 2), kategorieId: "kat-haushalt" },
  ])),
  splitAufheben: fall(
    async () => {
      const b = await buchung(gebuchtMitBeleg());
      await dienste.buchungSplitten(b, [
        { betrag: b.betrag - Math.trunc(b.betrag / 2), kategorieId: "kat-steuern" },
        { betrag: Math.trunc(b.betrag / 2), kategorieId: "kat-haushalt" },
      ]);
      return buchung(b.id);
    },
    (b) => dienste.splitAufheben(b),
  ),
  buchungenPaaren: fall(
    async () => {
      await dienste.paarungLoesen("transfer-18");
      return [await buchung("buchung-0007"), await buchung("buchung-0008")];
    },
    ([a, b]) => dienste.buchungenPaaren(a, b),
  ),
  gegenbeinErzeugen: fall(
    () => dienste.buchungErfassen({ kontoId: "konto-bar", datum: "2026-06-04", betrag: -1500, charakter: "Aufwand" }),
    (b) => dienste.gegenbeinErzeugen(b, "konto-sparen"),
  ),
  umbuchungsBeinBearbeiten: fall(async () => buchung("buchung-0007"), (b) => dienste.umbuchungsBeinBearbeiten(b, { datum: "2026-06-13" })),
  vertragZuordnenVonHand: direkt(() => dienste.vertragZuordnenVonHand(gebuchtMitBeleg(), "vertrag-internet")),
  vertraegeSammelZuordnen: direkt(() => dienste.vertraegeSammelZuordnen([vertragsbeleg()], { art: "keiner" })),
  vertragZuordnungZuruecksetzen: fall(
    async () => {
      const id = vertragsbeleg();
      await dienste.vertragZuordnenVonHand(id, null);
      return id;
    },
    (id) => dienste.vertragZuordnungZuruecksetzen(id),
  ),
  paarungLoesen: direkt(() => dienste.paarungLoesen("transfer-18")),
  buchungZuruecksetzen: fall(
    async () => {
      // Zurück geht nur, was seine Entstehung im Journal hat — der Spielstand schreibt keins.
      const b = await dienste.buchungErfassen({ kontoId: "konto-bar", datum: "2026-06-04", betrag: -1500, charakter: "Aufwand" });
      await dienste.buchungBearbeiten(b, { datum: b.datum, betrag: -9990, charakter: b.charakter });
      return buchung(b.id);
    },
    (b) => dienste.buchungZuruecksetzen(b),
  ),
  buchungAendern: direkt(() => dienste.buchungAendern(gebuchtMitBeleg(), { kontoId: "konto-kk", kategorieId: "kat-steuern" })),
  buchungAufteilen: fall(async () => buchung(gebuchtMitBeleg()), (b) => dienste.buchungAufteilen(b.id, [
    { betrag: Math.abs(b.betrag) - 100, kategorieId: "kat-steuern" },
    { betrag: 100, kategorieId: "kat-haushalt" },
  ])),
  buchungsaufteilungAufheben: fall(
    async () => {
      const b = await buchung(gebuchtMitBeleg());
      await dienste.buchungAufteilen(b.id, [{ betrag: Math.abs(b.betrag) - 100, kategorieId: "kat-steuern" }, { betrag: 100, kategorieId: "kat-haushalt" }]);
      return b.id;
    },
    (id) => dienste.buchungsaufteilungAufheben(id),
  ),
  buchungUmbuchen: fall(
    () => dienste.buchungErfassen({ kontoId: "konto-bar", datum: "2026-06-04", betrag: -1500, charakter: "Aufwand" }),
    (b) => dienste.buchungUmbuchen(b.id, { kontoId: "konto-sparen" }),
  ),
  umbuchungLoesen: direkt(() => dienste.umbuchungLoesen("buchung-0007")),
  buchungEntfernen: fall(() => ausDatei(), (id) => dienste.buchungEntfernen(id)),
  buchungsaenderungenZuruecknehmen: fall(
    async () => {
      const b = await dienste.buchungErfassen({ kontoId: "konto-bar", datum: "2026-06-04", betrag: -1500, charakter: "Aufwand" });
      await dienste.buchungAendern(b.id, { betrag: -9990 });
      return b.id;
    },
    (id) => dienste.buchungsaenderungenZuruecknehmen(id),
  ),
  appStarten: { aufruf: () => dienste.appStarten(), ohneWirkung: true },
  letztesKontoMerken: direkt(() => dienste.letztesKontoMerken("konto-kk")),
};

/**
 * Wege, die nur die Zeile selbst ändern, mit ihrer Reichweite — damit „nur die Zeile" auch
 * „nur die Zeile" bleibt: meldete einer davon mehr, lüde der Kontoauszug wieder ganz.
 */
const GENAU: Readonly<Record<string, { fall: Fall; reichweite: Reichweite }>> = {
  "Notiz über den Sammeldialog": {
    fall: fall(
      async () => ({ b: await buchung(gebuchtMitBeleg()), k: await sqliteKategorieRepository.alle() }),
      ({ b, k }) => dienste.buchungenSammelbearbeiten([b], { notiz: "Neu" }, k),
    ),
    reichweite: "zeile",
  },
  "Notiz im Buchungsdialog": {
    fall: fall(async () => buchung(gebuchtMitBeleg()), (b) => dienste.buchungBearbeiten(b, {
      datum: b.datum, betrag: b.betrag, charakter: b.charakter, kategorieId: b.kategorieId, notiz: "Neu",
    })),
    reichweite: "zeile",
  },
  "Prüf-Marker": { fall: direkt(() => dienste.pruefmarkerSetzen(gebuchtMitBeleg(), true)), reichweite: "zeile" },
  // Die zweite trägt keinen Marker mehr: sie wird nicht geschrieben und deshalb nicht gemeldet.
  "Abhaken": {
    fall: fall(() => dienste.pruefmarkerSetzen(gebuchtMitBeleg(), true), () => dienste.buchungenAbhaken([gebuchtMitBeleg(), gebuchtMitBeleg(1)])),
    reichweite: "zeile",
  },
  "Kategorie im Buchungsdialog": {
    fall: fall(async () => buchung(gebuchtMitBeleg()), (b) => dienste.buchungBearbeiten(b, {
      datum: b.datum, betrag: b.betrag, charakter: b.charakter, kategorieId: "kat-steuern", notiz: b.notiz,
    })),
    reichweite: "einordnung",
  },
  "Kategorie zuordnen": { fall: direkt(() => dienste.kategorieSetzen([gebuchtMitBeleg()], "kat-steuern")), reichweite: "einordnung" },
  "Vertrag von Hand": { fall: direkt(() => dienste.vertragZuordnenVonHand(gebuchtMitBeleg(), "vertrag-internet")), reichweite: "einordnung" },
  "Betrag im Buchungsdialog": {
    fall: fall(async () => buchung(gebuchtMitBeleg()), (b) => dienste.buchungBearbeiten(b, { datum: b.datum, betrag: -9990, charakter: b.charakter })),
    reichweite: "lage",
  },
};

/** Spielt einen Fall durch: Meldung und Erwartung. */
async function durchspielen(name: string, f: Fall): Promise<{ m: Aenderungsmeldung; e: Erwartung }> {
  spielstand();
  const v = await f.vorher?.();
  const davor = abzug();
  const versprechen = (f.aufruf as (v: unknown) => Promise<unknown>)(v);
  await versprechen;
  const meldung = meldungZu(name, versprechen);
  if (!meldung) throw new Error(`${name} meldet nichts`);
  return { m: await meldung, e: erwartet(davor, abzug()) };
}

describe("Die Änderungsmeldung jedes Schreibwegs", () => {
  it("jeder Schreibweg hat einen Eintrag in SCHREIBWEGE und einen Fall — und umgekehrt", () => {
    const ausserhalb = ["bankAbrufen", "bankAbrufenMit", "bankzugangPruefen", "bankzugangPruefenMit"];
    expect(SCHREIBEND.filter((n) => !(n in SCHREIBWEGE)), "neuer Schreibweg ohne Meldung").toEqual([]);
    expect(Object.keys(SCHREIBWEGE).filter((n) => !SCHREIBEND.includes(n) && !ausserhalb.includes(n))).toEqual([]);
    expect(SCHREIBEND.filter((n) => !(n in FAELLE)), "Schreibweg ohne Fall").toEqual([]);
    for (const w of Object.values(SCHREIBWEGE)) for (const b of w.bereiche) expect(AENDERUNGSBEREICHE).toContain(b);
  });

  it.each(Object.keys(FAELLE))("%s meldet mindestens, was er ändert", async (name) => {
    const f = FAELLE[name];
    const { m, e } = await durchspielen(name, f);
    expect(e.unbekannt, "Tabelle ohne Bereich in TABELLEN").toEqual([]);
    // Ein Fall, der nichts ändert, bewiese nichts.
    if (!f.ohneWirkung) expect(e.leer, "der Fall ändert nichts am Spielstand").toBe(false);
    expect(fehlt(m, e)).toEqual([]);
    // Wer einzeln mitschreibt, weicht im gewöhnlichen Fall nicht auf „alle" aus.
    if (SCHREIBWEGE[name].buchungen === "mitschrift") {
      expect(m.buchungen, "meldet alle Buchungen, obwohl er sie mitschreibt").not.toBe("alle");
      expect(m.konten).not.toBe("alle");
    }
  });

  it.each(Object.keys(GENAU))("%s meldet genau seine Reichweite und nur die eine Buchung", async (label) => {
    const { fall: f, reichweite } = GENAU[label];
    const name = label.startsWith("Notiz über") ? "buchungenSammelbearbeiten"
      : label === "Prüf-Marker" ? "pruefmarkerSetzen"
      : label === "Abhaken" ? "buchungenAbhaken"
      : label === "Kategorie zuordnen" ? "kategorieSetzen"
      : label === "Vertrag von Hand" ? "vertragZuordnenVonHand" : "buchungBearbeiten";
    const { m, e } = await durchspielen(name, f);
    expect(fehlt(m, e)).toEqual([]);
    expect(m.reichweite).toBe(reichweite);
    expect(m.buchungen).toEqual([gebuchtMitBeleg()]);
    expect(m.konten).toEqual(["konto-giro"]);
    expect(m.bereiche).toEqual([]);
  });
});
