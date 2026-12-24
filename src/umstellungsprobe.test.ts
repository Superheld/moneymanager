// Die Probe der Umstellung auf „eine Rücklage" (ADR-0006, Pakete 3 und 4).
//
// Die Zusage der Umstellung ist eine einzige: **kein vergangener Monat trägt danach eine
// andere Zahl.** Eine Zusage dieser Art lässt sich nicht an Beispielen belegen, die man
// nach dem Umbau aufschreibt — die sagen nur, was der neue Code tut. Deshalb steht die
// Erwartung in `umstellungsprobe.erwartet.json`, und die ist VOR der Umstellung entstanden:
// mit dem Code von `fdfd44c`, auf denselben Beständen, die hier gerechnet werden. Diese
// Datei rechnet sie nach der Umstellung noch einmal und vergleicht jede Zahl.
//
// Was festgehalten ist, je Bestand:
//
//   • die Ergebnisrechnung JEDES Monats eines langen Fensters — jede Zeile, jeder Posten
//     (Plan, Ist, Entnahme, Status), die drei Stufen, die Hochrechnung und die
//     Überleitung;
//   • die Einordnung jedes Anteils jeder Buchung;
//   • Kontobelegung und Deckung an mehreren Stichtagen, dazu der Stand jedes Budgets.
//
// Die Bestände: der Spielstand (vier Rücklagen und ein aufbauendes Budget an derselben
// Kategorie — der härteste Fall, den die App von selbst erzeugt) und zwei eigens gebaute.
//
// **Seit Paket 4 (Migration 81) kennt der Code kein aufbauendes Budget mehr.** Ein Bestand
// von davor lässt sich deshalb nur so rechnen, wie Migration 81 ihn hinterlässt: das
// aufbauende Budget als Rücklage, die weiterläuft, mit derselben Id. Gerechnet wird je
// Bestand:
//
//   • wie er vor Migration 80 dastand, überführt wie von Migration 81;
//   • wie Migration 80 und danach 81 ihn hinterlassen (die freie Rate in der Reihe,
//     `findet_ab` am Tag der Umstellung);
//   • beim Spielstand zusätzlich mit der ECHTEN Migrations-SQL von 80 und 81 und so, wie
//     ihn der Spielstand heute schreibt.
//
// Alle Läufe müssen dieselben Zahlen tragen — der Tag der Umstellung liegt nach allen
// Buchungen.
//
// **Angepasst ist nur der LESEWEG, nie die Erwartung.** Die Erwartung hält die Form von
// davor fest: Posten eines aufbauenden Budgets mit `budgetId` und ohne Bezeichnung,
// Ansprüche mit der Art `budget`, in der Deckung die Rücklagen über die Kategorie als
// eigene Liste. `inAlterForm` bringt das Ergebnis des neuen Codes in genau diese Form,
// und zwar nur für die Rücklagen, die frühere aufbauende Budgets sind; gerechnet wird
// dabei nichts, was der neue Code nicht selbst rechnet.
//
// **Seit Migration 90 ist das frühere aufbauende Budget wieder ein Budget** (Art
// `uebertrag`), mit eigener Rechnung im Bereich Budgets. Die Probe rechnet deshalb jeden
// Bestand so, wie die Kette 81 → 90 ihn hinterlässt, und beim Spielstand mit der echten
// SQL beider Migrationen. Zwei Dinge hat der Umbau mit Absicht geändert, und nur für
// diese beiden stellt der Leseweg die Form von davor wieder her (`ergebnisInAlterForm`,
// `deckungInAlterForm`):
//
//   • Das Budget mit Übertrag steht in der Ergebnisrechnung in der Zeile der Budgets
//     statt bei den Rücklagen. Die Probe stellt seine Posten zurück und verschiebt die
//     Summen der beiden Zeilen und der Stufe „nach Alltag" um genau diese Posten. Jeder
//     Posten selbst, das Ergebnis, die Hochrechnung und die Überleitung werden unverändert
//     verglichen.
//   • Die Deckung der Rücklagen zählt die Budgets mit Übertrag nicht mehr mit. Die Probe
//     zählt ihre Ansprüche wieder dazu, um die Summen von damals zu vergleichen.
//
// Dazu lässt der Leseweg EIN Feld weg, das es damals nicht gab: `zurueck` am Posten eines
// monatlichen Budgets (`ohneRueckfluss`). Es ist eine Angabe neben dem Ist, keine andere
// Zahl dafür.
//
// Die Erwartung neu schreiben hiesse, die Zusage aufzugeben. Erzeugt wurde sie auf dem
// alten Stand (`PROBE_SCHREIBEN=1` in der Fassung von `fdfd44c`); diese Fassung kann sie
// nicht mehr schreiben.

import { beforeAll, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import {
  budgetStand,
  ergebnisbasis,
  monatsErgebnis,
  realerKontostand,
  uebertragEntnahmenAus,
  ruecklagenDeckung,
  uebertragStand,
  uebertragZugefuehrtBis,
  type Anspruch,
  type Budget,
  type Zustaendigkeitssicht,
  type Einordnung,
  type ErgebnisPosten,
  type ErgebnisZeile,
  type IstBuchung,
  type Kategorie,
  type MonatsErgebnis,
  type Ruecklage,
  type Ruecklagenzyklus,
  type Zahlungskonto,
  type Zahlungsregel,
} from "./core";
import { anspruchsbestand, belegungssicht, uebertragAnspruecheAus } from "./application/kontobelegung";
import { MIGRATIONS } from "./adapters/persistence/migrations";
import { seedEinspielen } from "./testwerkzeug/seedDaten";
import { pluginApi } from "./testwerkzeug/harness";
import { sqliteLedgerRepository } from "./adapters/persistence/sqliteLedgerRepository";
import { sqliteKategorieRepository, sqliteZahlungskontoRepository } from "./adapters/persistence/sqliteStammdatenRepositories";
import { sqliteBudgetRepository } from "./adapters/persistence/sqliteBudgetRepository";
import { sqliteRuecklagenRepository } from "./adapters/persistence/sqliteRuecklagenRepository";
import { sqliteZahlungsregelRepository } from "./adapters/persistence/sqliteZahlungsregelRepository";
import { sqliteVertragszuordnungRepository } from "./adapters/persistence/sqliteVertragZuordnungRepositories";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./adapters/persistence/db", () => ({ getDb: async () => halter.lesen() }));

const ERWARTUNG = new URL("./umstellungsprobe.erwartet.json", import.meta.url);

/** Ein Bestand, wie die Rechnung ihn liest — seit Migration 90. */
interface Bestand {
  readonly regeln: readonly Zahlungsregel[];
  /** Die Budgets, beide Arten. */
  readonly budgets: readonly Budget[];
  /** Die laufenden Rücklagen (`RuecklagenRepository.alle()`). */
  readonly ruecklagen: readonly Ruecklage[];
  /** Die beendeten (`RuecklagenRepository.beendete()`). */
  readonly beendete: readonly Ruecklage[];
  readonly ausbuchungen: readonly Ruecklagenzyklus[];
  readonly ist: readonly IstBuchung[];
  readonly kategorien: readonly Kategorie[];
  readonly konten: readonly Zahlungskonto[];
  readonly vertragJeBuchung: ReadonlyMap<string, string>;
  readonly heute: string;
  /**
   * In welcher Reihenfolge die Budgets VOR Migration 81 standen, aufbauende eingeschlossen
   * — die Liste der Budgetstände in der Erwartung folgt ihr. Fehlt sie, erst die
   * monatlichen, dann die mit Übertrag (im Spielstand war das aufbauende Budget zuletzt
   * angelegt).
   */
  readonly budgetreihenfolge?: readonly string[];
}

/** Ein Budget, wie es VOR Migration 81 aussah — mit der zweiten Art. */
type AltBudget = Omit<Budget, "art" | "kontoId"> & { readonly art: "monatlich" | "aufbauend"; readonly kontoId: string };

/** Ein Bestand von VOR Migration 81. */
type AltBestand = Omit<Bestand, "budgets" | "budgetreihenfolge"> & { readonly budgets: readonly AltBudget[] };

interface Fenster {
  readonly monate: readonly string[];
  readonly stichtage: readonly string[];
}

function monateAb(von: string, anzahl: number): string[] {
  const [j, m] = von.split("-").map(Number);
  return Array.from({ length: anzahl }, (_, i) => {
    const n = j * 12 + (m - 1) + i;
    return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
  });
}

/**
 * Ein Bestand von vor Migration 81 so, wie die Migrationen 81 und 90 ihn hinterlassen —
 * dieselben Regeln wie ihre SQL: aus dem aufbauenden Budget wird (über die Rücklage, die
 * weiterlief) ein Budget mit Übertrag mit derselben Id, ohne Tragebeginn und ohne eigenen
 * Namen (es hiess wie seine Kategorie), Start = Start des Budgets (sonst der erste
 * Betragsmonat), Konto nur, wenn es das Konto gibt, die Betragsreihe unverändert.
 */
function ueberfuehrt(alt: AltBestand): Bestand {
  const konten = new Set(alt.konten.map((k) => k.id));
  return {
    ...alt,
    budgets: alt.budgets.map((b): Budget =>
      b.art === "monatlich"
        ? { ...b, art: "monatlich" }
        : { ...b, art: "uebertrag", start: b.start ?? `${b.betraege[0].abMonat}-01`, kontoId: konten.has(b.kontoId) ? b.kontoId : undefined },
    ),
    budgetreihenfolge: alt.budgets.map((b) => b.id),
  };
}

/** Die Ids der früheren aufbauenden Budgets: die Budgets mit Übertrag. */
function fruehereBudgets(b: Bestand): Set<string> {
  return new Set(b.budgets.filter((x) => x.art === "uebertrag").map((x) => x.id));
}

/** Die Einordnung eines Anteils, in einer Form, die vor und nach der Umstellung dasselbe sagt. */
function einordnungKurz(x: Einordnung): string {
  const art = x.art as string;
  const traeger =
    art === "laufend"
      ? `laufend:${x.budgetId}`
      : art === "uebertrag"
        ? `ruecklage:${x.budgetId}`
        : art === "ruecklage"
          ? `ruecklage:${x.ruecklageId ?? "ausgebucht"}`
          : art;
  return `${x.buchung.id}#${x.anteil}=${traeger}`;
}

const summe = (werte: readonly number[]): number => werte.reduce((s, w) => s + w, 0);

/**
 * Ein Monat der Ergebnisrechnung in der Form von vor Migration 90: die Posten der Budgets
 * mit Übertrag stehen wieder in der Zeile der Rücklagen (`abschreibungen`) — zwischen den
 * abgeschlossenen Zyklen und den laufenden Rücklagen, nach Plan sortiert, wie die Zeile
 * damals gebaut wurde. Die Summen der beiden Zeilen und der Stufe „nach Alltag" wandern um
 * genau diese Posten mit; am Posten selbst fällt nur die Marke `uebertrag` weg.
 */
function ergebnisInAlterForm(roh: MonatsErgebnis): MonatsErgebnis {
  const m = ohneRueckfluss(roh);
  const laufend = m.zeilen.find((z) => z.id === "laufend");
  const verschoben = (laufend?.posten ?? []).filter((p) => p.uebertrag).map(({ uebertrag: _u, ...p }): ErgebnisPosten => p);
  if (verschoben.length === 0) return m;
  const plan = summe(verschoben.map((p) => p.plan));
  const ist = summe(verschoben.map((p) => p.ist ?? 0));
  const um = (z: { plan: number; ist: number | null }, vz: 1 | -1) => ({ plan: z.plan + vz * plan, ist: z.ist == null ? null : z.ist + vz * ist });

  const alt = m.zeilen.find((z) => z.id === "abschreibungen");
  const zyklen = (alt?.posten ?? []).filter((p) => p.schluessel.startsWith("zyklus:"));
  const uebrige = (alt?.posten ?? []).filter((p) => !p.schluessel.startsWith("zyklus:"));
  const abschreibungen: ErgebnisZeile = {
    id: "abschreibungen",
    ...um(alt ?? { plan: 0, ist: m.zukunft ? null : 0 }, 1),
    posten: [...zyklen, ...verschoben, ...uebrige].sort((a, b) => a.plan - b.plan),
  };
  const zeilen = m.zeilen
    .filter((z) => z.id !== "abschreibungen")
    .map((z): ErgebnisZeile => (z.id === "laufend" ? { ...z, ...um(z, -1), posten: z.posten.filter((p) => !p.uebertrag) } : z));
  // Die Zeile steht nach „ungeplant" bzw., wenn es die nicht gibt, nach den Budgets.
  const nach = zeilen.some((z) => z.id === "ungeplant") ? "ungeplant" : "laufend";
  const stelle = zeilen.findIndex((z) => z.id === nach) + 1;
  return { ...m, zeilen: [...zeilen.slice(0, stelle), abschreibungen, ...zeilen.slice(stelle)], nachAlltag: um(m.nachAlltag, -1) };
}

/**
 * Ohne die Angaben, die nur anzeigen (seit 2026-12-04). `zurueck` weist aus, was im Monat
 * zurückkam: `ist` daneben bleibt netto und wird unverändert verglichen. Ein Posten
 * `ohneRate` ist eine laufende Rücklage, die im Monat nichts zurücklegt — er steht da,
 * damit sie nicht fehlt, und trägt weder Plan noch Ist zu einer Summe bei. Die Erwartung
 * von damals kennt beides nicht; es hier wegzulassen ändert keine Zahl, die sie festhält.
 */
function ohneRueckfluss(m: MonatsErgebnis): MonatsErgebnis {
  return {
    ...m,
    zeilen: m.zeilen.map((z): ErgebnisZeile => ({
      ...z,
      posten: z.posten.filter((p) => !p.ohneRate).map(({ zurueck: _z, ...p }): ErgebnisPosten => p),
    })),
  };
}

/** Alles, was die Probe festhält — Buchungsobjekte als ihre ID, sonst roh. */
function rechnen(b: Bestand, f: Fenster): unknown {
  const fruehere = fruehereBudgets(b);
  const eingabe = {
    regeln: b.regeln,
    budgets: b.budgets,
    ruecklagen: b.ruecklagen,
    beendete: b.beendete,
    ausbuchungen: b.ausbuchungen,
    ruecklagenzuordnungen: [],
    ist: b.ist,
    kategorien: b.kategorien,
    konten: b.konten,
    vertragJeBuchung: b.vertragJeBuchung,
    heute: b.heute,
  };
  const basis = ergebnisbasis(eingabe);
  const sicht: Zustaendigkeitssicht = {
    buchungen: b.ist,
    kategorien: b.kategorien,
    budgets: b.budgets,
    vertragsBuchungen: new Set(b.vertragJeBuchung.keys()),
    ruecklagen: [...b.ruecklagen, ...b.beendete],
    ruecklagenzuordnungen: [],
    ausbuchungen: b.ausbuchungen,
  };
  const bestand = anspruchsbestand(sicht);
  const staende = new Map(b.konten.map((k) => [k.id, realerKontostand(k, [...b.ist])]));
  const budgetJeId = new Map(b.budgets.map((x) => [x.id, x]));
  const reihenfolge = b.budgetreihenfolge ?? [...b.budgets.filter((x) => x.art === "monatlich").map((x) => x.id), ...fruehere];
  const getragen = uebertragEntnahmenAus(sicht);

  const roh = {
    ergebnis: f.monate.map((m) => ergebnisInAlterForm(monatsErgebnis(basis, `${m}-01`))),
    einordnung: basis.einordnungen.map(einordnungKurz),
    belegung: f.stichtage.map((am) => ({
      am,
      jeKonto: [...belegungssicht({ konten: b.konten, buchungen: [...b.ist], ruecklagen: b.ruecklagen, sicht }, am).jeKonto.values()].map(
        (k) => ({ ...k, posten: k.posten.map((p) => ({ art: fruehere.has(p.id) ? "budget" : "ruecklage", ...p })) }),
      ),
    })),
    deckung: f.stichtage.map((am) => {
      const weitere = uebertragAnspruecheAus(sicht, am);
      const d = ruecklagenDeckung(b.ruecklagen, am, staende, bestand, weitere);
      // Die Budgets mit Übertrag standen als eigene Liste da („über die Kategorie"): ihre
      // Posten der Kontobelegung, in deren Reihenfolge. Dieselbe Belegung, nur ausgewählt.
      const ueberKategorie = [...belegungssicht({ konten: b.konten, buchungen: [...b.ist], ruecklagen: b.ruecklagen, sicht }, am).jeKonto.values()].flatMap((k) =>
        k.posten.filter((p) => fruehere.has(p.id)).map((p) => ({ art: "budget", ...p })),
      );
      return {
        am,
        ...deckungInAlterForm(d, b, getragen, weitere, ueberKategorie, am),
        posten: d.posten.map((p) => ({ id: p.ruecklage.id, soll: p.soll, tatsaechlich: p.tatsaechlich })),
        ueberKategorie,
      };
    }),
    // Der Stand eines Budgets mit Übertrag: zugeführt bis zum Monat (der laufende zählt
    // mit), Ausgaben bis Monatsende — `budgetStand` für das aufbauende Budget rechnete
    // genau das (Teil C des Entwurfs).
    budgetstaende: f.stichtage.flatMap((am) =>
      reihenfolge.map((id) => {
        const budget = budgetJeId.get(id) as Budget;
        if (budget.art === "monatlich") return { am, id, ...budgetStand(sicht, budget, am) };
        const rahmen = uebertragZugefuehrtBis(budget, am.slice(0, 7));
        const rest = uebertragStand(budget, getragen.get(id) ?? [], am);
        return { am, id, rahmen, verbraucht: rahmen - rest, rest };
      }),
    ),
  };
  return JSON.parse(
    JSON.stringify(roh, (schluessel, wert) => (schluessel === "buchung" && wert && typeof wert === "object" ? wert.id : wert)),
  );
}

/**
 * Die Summen der Deckung in der Form von vor Migration 90, als die Budgets mit Übertrag
 * (damals Rücklagen, die weiterliefen) mitzählten: ihr Stand über null zum Soll, mit
 * Konto auch zum Soll mit Konto, und was die Kontobelegung ihnen zuteilt zum Tatsächlichen.
 * Der Grad nach derselben Formel wie in `ruecklagenDeckung`.
 */
function deckungInAlterForm(
  d: ReturnType<typeof ruecklagenDeckung>,
  b: Bestand,
  getragen: ReadonlyMap<string, readonly { datum: string; betrag: number }[]>,
  weitere: readonly Anspruch[],
  ueberKategorie: readonly { id: string; gedeckt: number }[],
  am: string,
) {
  const uebertrag = b.budgets.filter((x) => x.art === "uebertrag");
  const soll = d.soll + summe(uebertrag.map((x) => Math.max(0, uebertragStand(x, getragen.get(x.id) ?? [], am))));
  const sollMitKonto = d.sollMitKonto + summe(weitere.map((a) => a.betrag));
  const tatsaechlich = d.tatsaechlich + summe(ueberKategorie.map((p) => p.gedeckt));
  const alle = [...b.ruecklagen, ...uebertrag];
  // Ohne `weitere` und `teiltMit` (seit 2026-12-01): sie sagen, mit wem die Rücklagen ein
  // Konto teilen, und die alte Form kannte sie nicht — dort zählten die Budgets mit.
  return {
    posten: d.posten,
    soll,
    sollMitKonto,
    tatsaechlich,
    grad: sollMitKonto > 0 ? Math.round((tatsaechlich / sollMitKonto) * 100) : 100,
    nurRechnung: alle.length > 0 && alle.every((x) => !x.kontoId),
  };
}

// ------------------------------------------------------------------ Bestand A
//
// Mehrere Rücklagen und ein aufbauendes Budget an derselben Kategorie, verschachtelte
// Budgets (ein aufbauendes Dach über einem monatlichen, ein monatliches über einem
// aufbauenden), eine Erstattung, eine geteilte Buchung, eine Buchung vor dem Start des
// aufbauenden Budgets, Vertrag, Umbuchung und eine von Hand aus den Budgets genommene
// Ausgabe ohne Ausbuchung.

function konten(): Zahlungskonto[] {
  return [
    { id: "giro", bezeichnung: "Giro", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 500000 },
    { id: "tagesgeld", bezeichnung: "Tagesgeld", typ: "Tagesgeld", klasse: "ruecklage", inhaberIds: [], saldo: 300000 },
    { id: "sparen", bezeichnung: "Sparen", typ: "Tagesgeld", klasse: "sparen", inhaberIds: [], saldo: 120000 },
  ];
}

/** Ein kleiner, fester Würfel — derselbe Bestand bei jedem Lauf. */
function wuerfel(saat: number): () => number {
  let s = saat >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function bestandA(): AltBestand {
  const kategorien: Kategorie[] = [
    { id: "k-wohnen", name: "Wohnen", defaultCharakter: "Aufwand" },
    { id: "k-geraete", name: "Geraete", elternId: "k-wohnen", defaultCharakter: "Aufwand" },
    { id: "k-garten", name: "Garten", elternId: "k-wohnen", defaultCharakter: "Aufwand" },
    { id: "k-alltag", name: "Alltag", defaultCharakter: "Aufwand" },
    { id: "k-markt", name: "Markt", elternId: "k-alltag", defaultCharakter: "Aufwand" },
    { id: "k-lohn", name: "Lohn", defaultCharakter: "Ertrag" },
    { id: "k-umbuchen", name: "Umbuchen", defaultCharakter: "Umschichtung" },
  ];
  const budgets: AltBudget[] = [
    { id: "b-wohnen", kategorieId: "k-wohnen", kontoId: "giro", art: "monatlich", start: "2024-01-01", betraege: [{ abMonat: "2024-01", betrag: 20000 }, { abMonat: "2025-03", betrag: 25000 }] },
    { id: "b-geraete", kategorieId: "k-geraete", kontoId: "tagesgeld", art: "aufbauend", start: "2024-02-15", betraege: [{ abMonat: "2024-02", betrag: 8000 }, { abMonat: "2025-01", betrag: 10000 }] },
    { id: "b-alltag", kategorieId: "k-alltag", kontoId: "giro", art: "aufbauend", start: "2024-01-01", betraege: [{ abMonat: "2024-01", betrag: 5000 }] },
    { id: "b-markt", kategorieId: "k-markt", kontoId: "giro", art: "monatlich", start: "2024-01-01", betraege: [{ abMonat: "2024-01", betrag: 30000 }] },
  ];
  const ruecklagen: Ruecklage[] = [
    { id: "r-ziel", bezeichnung: "Lindqvist", ziel: 120000, fristMonate: 24, beginn: "2024-03-10", kategorieId: "k-geraete", kontoId: "tagesgeld" },
    { id: "r-frei", bezeichnung: "Moorbeck", rate: 4000, beginn: "2024-05-01", kategorieId: "k-geraete", kontoId: "tagesgeld" },
    { id: "r-garten", bezeichnung: "Hasselrot", rate: 2500, beginn: "2024-01-20", kategorieId: "k-garten", kontoId: "sparen" },
    { id: "r-ohne", bezeichnung: "Querfurt", ziel: 50000, fristMonate: 10, beginn: "2025-01-05" },
  ];
  const zufall = wuerfel(161120);
  const ist: IstBuchung[] = [];
  let n = 0;
  const buchen = (datum: string, betrag: number, kategorieId: string | undefined, mehr: Partial<IstBuchung> = {}) => {
    ist.push({ id: `a${++n}`, datum, betrag, kontoId: "giro", kategorieId, charakter: "Aufwand", quelle: "manuell", ...mehr });
  };
  const vertragJeBuchung = new Map<string, string>();
  // Vor dem Start des aufbauenden Budgets an seiner Kategorie: eine Entnahme, die nichts
  // kostet (der bekannte Befund, nachgebildet).
  buchen("2024-01-20", -6400, "k-geraete");
  for (const m of monateAb("2024-01", 26)) {
    const tag = (t: number) => `${m}-${String(t).padStart(2, "0")}`;
    buchen(tag(1), 310000, "k-lohn", { charakter: "Ertrag" });
    buchen(tag(3), -95000, "k-wohnen");
    vertragJeBuchung.set(`a${n}`, "v-miete");
    buchen(tag(5), -Math.round(5000 + zufall() * 20000), "k-wohnen");
    buchen(tag(8), -Math.round(10000 + zufall() * 25000), "k-markt");
    buchen(tag(12), -Math.round(1000 + zufall() * 8000), "k-alltag");
    if (zufall() < 0.45) buchen(tag(14), -Math.round(2000 + zufall() * 30000), "k-geraete");
    if (zufall() < 0.35) buchen(tag(17), -Math.round(1000 + zufall() * 6000), "k-garten");
    // Die Umbuchung aufs Tagesgeld, zwei Beine.
    ist.push({ id: `u${m}a`, datum: tag(20), betrag: -15000, kontoId: "giro", kategorieId: "k-umbuchen", charakter: "Umschichtung", quelle: "manuell", transferId: `t${m}`, gegenkontoId: "tagesgeld" });
    ist.push({ id: `u${m}b`, datum: tag(20), betrag: 15000, kontoId: "tagesgeld", kategorieId: "k-umbuchen", charakter: "Umschichtung", quelle: "manuell", transferId: `t${m}`, gegenkontoId: "giro" });
  }
  // Ein grosser Kauf, der das aufbauende Budget überzieht, und eine Erstattung darauf.
  buchen("2024-09-09", -95000, "k-geraete");
  buchen("2024-10-02", 12000, "k-geraete");
  buchen("2025-04-11", 3500, "k-garten");
  // Eine geteilte Buchung über zwei Budgets.
  buchen("2025-06-21", -35000, undefined, { aufteilungen: [{ kategorieId: "k-geraete", betrag: -30000 }, { kategorieId: "k-markt", betrag: -5000 }] });
  // Von Hand aus den Budgets genommen, ohne dass eine Rücklage ausgebucht wurde: ungeplant.
  buchen("2025-08-13", -42000, "k-wohnen", { budgetrelevant: false });
  buchen("2025-11-28", -18000, "k-geraete", { kontoId: "tagesgeld" });

  const regeln: Zahlungsregel[] = [
    { id: "rg-lohn", bezeichnung: "Lohn", betrag: 310000, rhythmus: "monatlich", startdatum: "2024-01-01", charakter: "Ertrag", kontoId: "giro", vertragId: "v-lohn" } as Zahlungsregel,
    { id: "rg-miete", bezeichnung: "Miete", betrag: -95000, rhythmus: "monatlich", startdatum: "2024-01-03", charakter: "Aufwand", kontoId: "giro", vertragId: "v-miete" } as Zahlungsregel,
  ];
  return {
    regeln,
    budgets,
    ruecklagen,
    beendete: [],
    ausbuchungen: [],
    ist,
    kategorien,
    konten: konten(),
    vertragJeBuchung,
    heute: "2026-02-20",
  };
}

const FENSTER_A: Fenster = {
  monate: monateAb("2023-11", 31),
  stichtage: ["2024-01-01", "2024-03-09", "2024-09-30", "2024-12-31", "2025-06-15", "2026-02-20"],
};

// ------------------------------------------------------------------ Bestand B
//
// Abgeschlossene Zyklen: Kauf vor, im und nach dem Abschlussmonat, mit und ohne
// Geschichte, ein Zyklus ohne Kauf, eine beendete Rücklage, ein Kauf in zwei Ausbuchungen
// (der bekannte Befund: zweimal ungedeckt), ein verknüpfter Kauf, der wieder
// budgetrelevant ist, und ein aufbauendes Budget daneben.

function bestandB(): AltBestand {
  const kategorien: Kategorie[] = [
    { id: "k-technik", name: "Technik", defaultCharakter: "Aufwand" },
    { id: "k-reise", name: "Reise", defaultCharakter: "Aufwand" },
    { id: "k-sonst", name: "Sonst", defaultCharakter: "Aufwand" },
    { id: "k-lohn", name: "Lohn", defaultCharakter: "Ertrag" },
  ];
  const budgets: AltBudget[] = [
    { id: "b-reise", kategorieId: "k-reise", kontoId: "tagesgeld", art: "aufbauend", start: "2024-03-01", betraege: [{ abMonat: "2024-03", betrag: 6000 }] },
    { id: "b-sonst", kategorieId: "k-sonst", kontoId: "giro", art: "monatlich", start: "2024-01-01", betraege: [{ abMonat: "2024-01", betrag: 15000 }] },
  ];
  const ruecklagen: Ruecklage[] = [
    { id: "r-tv", bezeichnung: "Wendhorst", ziel: 90000, fristMonate: 18, beginn: "2025-06-12", kategorieId: "k-technik", kontoId: "tagesgeld" },
    { id: "r-rad", bezeichnung: "Ilsabek", ziel: 40000, fristMonate: 10, beginn: "2025-09-03", kategorieId: "k-technik", kontoId: "tagesgeld" },
    { id: "r-doppel", bezeichnung: "Kronsfeld", ziel: 30000, fristMonate: 6, beginn: "2025-04-01", kontoId: "giro" },
    { id: "r-rel", bezeichnung: "Ostendal", rate: 2000, beginn: "2025-03-01", kategorieId: "k-technik" },
    { id: "r-laeuft", bezeichnung: "Brakholm", rate: 3000, beginn: "2024-02-01", kategorieId: "k-sonst", kontoId: "tagesgeld" },
  ];
  const beendete: Ruecklage[] = [
    { id: "r-reise", bezeichnung: "Sandvoss", rate: 5000, beginn: "2024-08-01", beendetAm: "2025-10-20", kategorieId: "k-reise", kontoId: "tagesgeld" },
  ];
  const zyklus = (id: string, r: Ruecklage, datum: string, mehr: Partial<Ruecklagenzyklus>): Ruecklagenzyklus => ({
    id, ruecklageId: r.id, bezeichnung: r.bezeichnung, kategorieId: r.kategorieId, datum, ...mehr,
  });
  const [tv, rad, doppel, rel] = ruecklagen;
  const ausbuchungen: Ruecklagenzyklus[] = [
    // Ein Zyklus mit Geschichte, ohne Kauf.
    zyklus("a-tv0", tv, "2024-01-05", { zyklusBeginn: "2023-03-01", zyklusZiel: 60000, zyklusFrist: 12 }),
    // Kauf VOR dem Abschlussmonat, überzogen.
    zyklus("a-tv1", tv, "2025-06-12", { zyklusBeginn: "2024-01-05", zyklusZiel: 60000, zyklusFrist: 12, istbuchungId: "kauf-tv1" }),
    // Ohne Geschichte (von vor Migration 76), mit Kauf: gilt als gedeckt.
    zyklus("a-rad0", rad, "2024-06-01", { istbuchungId: "kauf-rad0" }),
    // Kauf IM Abschlussmonat.
    zyklus("a-rad1", rad, "2025-09-03", { zyklusBeginn: "2024-06-01", zyklusZiel: 30000, zyklusFrist: 10, istbuchungId: "kauf-rad1" }),
    // Ein Kauf in zwei Ausbuchungen.
    zyklus("a-d1", doppel, "2025-02-10", { zyklusBeginn: "2024-09-01", zyklusZiel: 20000, zyklusFrist: 5, istbuchungId: "kauf-d" }),
    zyklus("a-d2", doppel, "2025-04-01", { zyklusBeginn: "2025-02-10", zyklusZiel: 20000, zyklusFrist: 5, istbuchungId: "kauf-d" }),
    // Der Kauf ist wieder budgetrelevant: er bleibt bei der Kategorie.
    zyklus("a-rel", rel, "2025-03-01", { zyklusBeginn: "2024-07-01", zyklusRate: 2000, istbuchungId: "kauf-rel" }),
    // Beendet, Kauf NACH dem Abschluss.
    zyklus("a-reise", beendete[0], "2025-10-20", { zyklusBeginn: "2024-08-01", zyklusRate: 5000, istbuchungId: "kauf-reise" }),
  ];
  const zufall = wuerfel(77013);
  const ist: IstBuchung[] = [];
  let n = 0;
  const buchen = (datum: string, betrag: number, kategorieId: string | undefined, mehr: Partial<IstBuchung> = {}) => {
    ist.push({ id: `b${++n}`, datum, betrag, kontoId: "giro", kategorieId, charakter: "Aufwand", quelle: "manuell", ...mehr });
  };
  for (const m of monateAb("2023-06", 31)) {
    const tag = (t: number) => `${m}-${String(t).padStart(2, "0")}`;
    buchen(tag(1), 280000, "k-lohn", { charakter: "Ertrag" });
    buchen(tag(6), -Math.round(4000 + zufall() * 15000), "k-sonst");
    if (zufall() < 0.4) buchen(tag(11), -Math.round(3000 + zufall() * 20000), "k-technik");
    if (zufall() < 0.4) buchen(tag(16), -Math.round(3000 + zufall() * 12000), "k-reise");
  }
  const kauf = (id: string, datum: string, betrag: number, kategorieId: string, budgetrelevant = false) =>
    ist.push({ id, datum, betrag, kontoId: "giro", kategorieId, charakter: "Aufwand", quelle: "manuell", budgetrelevant });
  kauf("kauf-tv1", "2025-05-28", -80000, "k-technik");
  kauf("kauf-rad0", "2024-05-30", -20000, "k-technik");
  kauf("kauf-rad1", "2025-09-03", -45000, "k-technik");
  kauf("kauf-d", "2025-03-15", -26000, "k-technik");
  kauf("kauf-rel", "2025-02-20", -9000, "k-technik", true);
  kauf("kauf-reise", "2025-11-02", -70000, "k-reise");
  return {
    regeln: [],
    budgets,
    ruecklagen,
    beendete,
    ausbuchungen,
    ist,
    kategorien,
    konten: konten(),
    vertragJeBuchung: new Map(),
    heute: "2026-01-15",
  };
}

const FENSTER_B: Fenster = {
  monate: monateAb("2023-01", 40),
  stichtage: ["2024-01-04", "2024-06-01", "2025-02-28", "2025-06-12", "2025-10-21", "2026-01-15"],
};
// ------------------------------------------------------------------ Bestand C: der Spielstand

const STICHTAG = new Date(2026, 5, 15);
const HEUTE_SEED = "2026-06-15";
const FENSTER_C: Fenster = {
  monate: monateAb("2024-10", 24),
  stichtage: ["2024-12-31", "2025-06-30", "2026-01-31", "2026-06-15"],
};

/**
 * Die Fälle des Rücklagen-Umbaus, die der Spielstand seit Paket 5 trägt
 * (`ruecklagenFaelle` in `seedDaten.ts`): Rücklagen, ihre Buchungen, Abschlüsse und
 * Ausbuchungen, ein Budget, ein Konto und die Zuordnungen. Aus demselben Grund wie oben
 * nicht Teil des Bestands, an dem die Erwartung entstand — herausgenommen über ihre Ids,
 * die alle `fall` tragen. Die Zuordnungen gehen ganz: der Spielstand davor hatte keine.
 */
function neueFaelleEntfernen(db: Database): void {
  db.run("DELETE FROM ruecklage_zuordnung");
  db.run("DELETE FROM ruecklage_ausbuchung WHERE ruecklage_id LIKE 'rue-fall-%'");
  db.run("DELETE FROM ruecklage_rate WHERE ruecklage_id LIKE 'rue-fall-%'");
  db.run("DELETE FROM ruecklage WHERE id LIKE 'rue-fall-%'");
  db.run("DELETE FROM budget_betrag WHERE budget_id LIKE 'budget-fall-%'");
  db.run("DELETE FROM budget WHERE id LIKE 'budget-fall-%'");
  db.run("DELETE FROM ist_buchung WHERE id LIKE 'buchung-fall-%'");
  db.run("DELETE FROM kontostand_anker WHERE konto_id LIKE 'konto-fall-%'");
  db.run("DELETE FROM zahlungskonto WHERE id LIKE 'konto-fall-%'");
}

/** Das Budget mit Übertrag, das im Spielstand das frühere aufbauende Budget ist. */
const FRUEHERES_BUDGET = "budget-anschaffung";

let SQL: SqlJsStatic;
beforeAll(async () => {
  const require = createRequire(import.meta.url);
  SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
});

/**
 * Migrationen NACH dem Umbau, die nur Spalten anlegen, die der Spielstand beschreibt —
 * sie laufen in `alterSpielstand` mit, damit der Spielstand von heute sich auch in ein
 * älteres Schema einspielen lässt. Was sie anlegen, liest keine Rechnung, die hier
 * verglichen wird; eine Migration, die Daten umbaut, gehört NICHT hierher.
 *
 *   • 82 — Kauf und Nutzungsdauer an der Rücklage, nur für die Anzeige des Wertverlusts.
 *   • 83 — Vorsorgeziel und Verrechnungskonto am Depot. Ihr UPDATE trifft hier nichts: sie
 *     läuft vor dem Einspielen, es gibt noch kein Depot. Die Probe rechnet über kein Depot.
 *   • 84 — die Zahlung am Vertrag. Der Spielstand schreibt sie dorthin; die Tabelle
 *     `zahlungsregel` ist hier noch leer und fällt. Überführt wird in der Probe nichts,
 *     das prüft `migrations.test.ts`.
 *   • 88 — der Anfangsbestand einer Rücklage und seine Spalte am Abschluss, beide leer.
 *   • 89 — die Kauf-Buchung eines Wertverlusts und ihre Spalte am Abschluss, beide leer.
 *   • 87 — die Art der Rücklage (Wertverlust oder Sparrate) als Spalte. Ihr UPDATE trifft
 *     hier nichts: die Kaufangaben schreibt der Spielstand erst danach, samt der Art.
 *   • 98 — was ein Budget beim Start mitbrachte und die Wechsel seiner Art, beides leer.
 *   • 102 — die Änderungen am Ziel einer Rücklage, leer.
 *   • 99 — für welchen Kündigungstermin ein Vertrag behalten wird, leer.
 *   • 100 — der Tag, an dem ein Vertrag den Turnus gewechselt hat, leer.
 *   • 85/86 — das Vertragsende statt des gespeicherten Status. Der Spielstand schreibt
 *     keinen Status mehr; die Probe rechnet über keinen gekündigten Vertrag.
 */
const NUR_SCHEMA_DANACH = new Set([82, 83, 84, 85, 86, 87, 88, 89, 98, 99, 100, 102]);

function migrationen(db: Database, filter: (version: number) => boolean): void {
  for (const m of MIGRATIONS.filter((x) => filter(x.version))) for (const sql of m.sql) db.run(sql);
}

/**
 * Der Spielstand, wie er VOR Paket 4 aussah, in einer Datenbank, die bis einschliesslich
 * `bis` migriert ist: was seither dazukam, ist weg, und das frühere aufbauende Budget
 * trägt wieder die Art `aufbauend` — mit dem Start, der Kategorie, dem Konto und der
 * Reihe, die der Spielstand heute dem Budget mit Übertrag gibt. Daraus machen die
 * Migrationen 81 und 90 genau das Budget, das der Spielstand heute schreibt.
 *
 * Die beiden Spalten, die Migration 90 am Budget anlegt, stehen schon vor dem Einspielen
 * da (`spalten90`): der Spielstand von heute schreibt sie. Ihr Datenumbau läuft später,
 * an seiner Stelle in der Kette (`daten90`).
 *
 * Dazu das Schema ab Migration 83 (Verrechnungskonto und Vorsorgeziel am Depot): der
 * Spielstand von heute schreibt in diese Spalten, und ohne sie liesse er sich nicht
 * einspielen. Die Probe rechnet über kein Depot; was 83 anlegt, berührt ihre Zahlen nicht.
 */
function alterSpielstand(bis: number): Database {
  const db = new SQL.Database();
  migrationen(db, (v) => v <= bis || NUR_SCHEMA_DANACH.has(v));
  spalten90(db);
  seedEinspielen(db, STICHTAG);
  neueFaelleEntfernen(db);
  db.run("UPDATE budget SET art = 'aufbauend' WHERE id = ?", [FRUEHERES_BUDGET]);
  return db;
}

const SQL_90 = MIGRATIONS.find((m) => m.version === 90)!.sql;
const legtSpalteAn = (sql: string) => sql.trimStart().startsWith("ALTER TABLE");

/** Nur das Schema von Migration 90: die beiden Spalten am Budget. */
function spalten90(db: Database): void {
  for (const sql of SQL_90.filter(legtSpalteAn)) db.run(sql);
}

/** Der Datenumbau von Migration 90, mit ihrer echten SQL — die Spalten stehen schon. */
function daten90(db: Database): void {
  for (const sql of SQL_90.filter((s) => !legtSpalteAn(s))) db.run(sql);
}

/**
 * Die Regeln des Spielstands, wie sie VOR Migration 84 hiessen. Damals war eine Regel eine
 * eigene Zeile mit eigener Id und eigenem Namen, und der Jahresbeitrag hing an keinem
 * Vertrag; heute wird sie aus dem Vertrag gebaut und trägt dessen Id und Anbieter. Die
 * Erwartung hält die alte Form fest (Schlüssel `regel-…@datum`, Bezeichnung), deshalb
 * übersetzt der LESEWEG zurück — an Betrag, Rhythmus, Datum und Konto ändert er nichts.
 */
const REGEL_VOR_84: Record<string, { id: string; bezeichnung: string; ohneVertrag?: true }> = {
  "vertrag-miete": { id: "regel-miete", bezeichnung: "Miete" },
  "vertrag-gehalt": { id: "regel-gehalt", bezeichnung: "Bezuege" },
  "vertrag-internet": { id: "regel-internet", bezeichnung: "Internet" },
  "vertrag-versicherung": { id: "regel-versicherung", bezeichnung: "Versicherung" },
  "vertrag-beitrag": { id: "regel-beitrag", bezeichnung: "Jahresbeitrag", ohneVertrag: true },
  "vertrag-sparrate": { id: "regel-sparrate", bezeichnung: "Sparrate" },
};

function regelInAlterForm(r: Zahlungsregel): Zahlungsregel {
  const alt = REGEL_VOR_84[r.id];
  if (!alt) return r;
  return { ...r, id: alt.id, bezeichnung: alt.bezeichnung, vertragId: alt.ohneVertrag ? undefined : r.vertragId };
}

async function bestandAus(db: Database): Promise<Bestand> {
  // Auch hier und nicht nur in `alterSpielstand`: der Spielstand, „wie er heute
  // geschrieben wird", kommt ohne den Umweg dorthin.
  neueFaelleEntfernen(db);
  halter.setzen(pluginApi(db));
  const [regeln, budgets, ruecklagen, beendete, ausbuchungen, ist, kategorien, kontenListe, zuordnungen] = await Promise.all([
    sqliteZahlungsregelRepository.alle(),
    sqliteBudgetRepository.alle(),
    sqliteRuecklagenRepository.alle(),
    sqliteRuecklagenRepository.beendete(),
    sqliteRuecklagenRepository.ausbuchungen(),
    sqliteLedgerRepository.alle(),
    sqliteKategorieRepository.alle(),
    sqliteZahlungskontoRepository.alle(),
    sqliteVertragszuordnungRepository.alle(),
  ]);
  const vertragJeBuchung = new Map<string, string>();
  for (const z of zuordnungen) if (z.vertragId) vertragJeBuchung.set(z.istbuchungId, z.vertragId);
  return {
    regeln: regeln.map(regelInAlterForm),
    budgets,
    ruecklagen,
    beendete,
    ausbuchungen,
    ist,
    kategorien,
    konten: kontenListe,
    vertragJeBuchung,
    heute: HEUTE_SEED,
  };
}

// ------------------------------------------------------------------ der Vergleich

/**
 * Ein Bestand so, wie Migration 80 ihn hinterlässt: die freie Rate in der Reihe, `rate`
 * leer, und eine laufende Rücklage von Hand mit Kategorie findet ab dem Tag der Umstellung.
 */
function migriert80(b: AltBestand, umstellung: string): AltBestand {
  const umstellen = (r: Ruecklage, beendet: boolean): Ruecklage => {
    const mitZiel = (r.ziel ?? 0) > 0 && (r.fristMonate ?? 0) > 0;
    const frei = !mitZiel && (r.rate ?? 0) > 0;
    return {
      ...r,
      rate: frei ? undefined : r.rate,
      raten: frei ? [{ abMonat: r.beginn.slice(0, 7), betrag: r.rate as number }] : r.raten,
      findetAb: !beendet && r.kategorieId && !r.findetAb ? umstellung : r.findetAb,
    };
  };
  return { ...b, ruecklagen: b.ruecklagen.map((r) => umstellen(r, false)), beendete: b.beendete.map((r) => umstellen(r, true)) };
}

type Erwartung = Record<string, unknown>;
/**
 * Den Monatsausblick (`ausblick`) hält die Datei noch fest; seine Rechnung ist 2026-12-24 mit der
 * alten Oberfläche weggefallen, und niemand kann ihn mehr dagegen halten.
 */
const erwartung: Erwartung = Object.fromEntries(
  Object.entries(JSON.parse(readFileSync(ERWARTUNG, "utf8")) as Record<string, Record<string, unknown>>).map(([name, { ausblick: _weg, ...rest }]) => [name, rest]),
);

describe("Probe der Umstellung: vergangene Monate tragen dieselben Zahlen", () => {
  const faelle: [string, () => AltBestand, Fenster, string][] = [
    ["A", bestandA, FENSTER_A, "2026-02-20"],
    ["B", bestandB, FENSTER_B, "2026-01-15"],
  ];
  for (const [name, bauen, fenster, umstellung] of faelle) {
    it(`Bestand ${name}, wie er vor Migration 80 dastand — überführt wie von Migration 81 und 90`, () => {
      expect(rechnen(ueberfuehrt(bauen()), fenster)).toEqual(erwartung[name]);
    });
    it(`Bestand ${name}, wie Migration 80, 81 und 90 ihn hinterlassen`, () => {
      expect(rechnen(ueberfuehrt(migriert80(bauen(), umstellung)), fenster)).toEqual(erwartung[name]);
    });
  }

  it("Spielstand von vor Migration 80, mit Migration 81 und 90 überführt", async () => {
    const db = alterSpielstand(79);
    migrationen(db, (v) => v === 81);
    daten90(db);
    expect(rechnen(await bestandAus(db), FENSTER_C)).toEqual(erwartung.C);
  });

  it("Spielstand nach Migration 80, 81 und 90", async () => {
    const db = alterSpielstand(79);
    migrationen(db, (v) => v === 80 || v === 81);
    // Zwischenstand nach 81: das aufbauende Budget ist eine Rücklage, die weiterläuft.
    expect(db.exec("SELECT art, findet_ab FROM ruecklage WHERE id = ?", [FRUEHERES_BUDGET])[0].values).toEqual([["fortlaufend", null]]);
    daten90(db);
    const b = await bestandAus(db);
    // Der Tag der Umstellung ist der echte heutige; er liegt nach jeder Buchung des
    // Spielstands. Ein Fundfenster bekommt jede Rücklage; das frühere Budget ist wieder
    // ein Budget, mit derselben Id, und trägt „ohne Anfang".
    expect(b.ruecklagen.every((r) => !!r.findetAb && r.findetAb > HEUTE_SEED)).toBe(true);
    expect(b.ruecklagen.map((r) => r.id)).not.toContain(FRUEHERES_BUDGET);
    const budget = b.budgets.find((x) => x.id === FRUEHERES_BUDGET);
    expect(budget).toMatchObject({ art: "uebertrag" });
    expect(budget?.traegtAb).toBeUndefined();
    expect(budget?.bezeichnung).toBeUndefined();
    expect(db.exec("SELECT COUNT(*) FROM ruecklage_rate WHERE ruecklage_id = ?", [FRUEHERES_BUDGET])[0].values).toEqual([[0]]);
    expect(rechnen(b, FENSTER_C)).toEqual(erwartung.C);
  });

  it("Spielstand, wie er heute geschrieben wird", async () => {
    const db = new SQL.Database();
    migrationen(db, () => true);
    seedEinspielen(db, STICHTAG);
    expect(rechnen(await bestandAus(db), FENSTER_C)).toEqual(erwartung.C);
  });
});
