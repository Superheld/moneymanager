// Historie — rückblickende Aggregation der Ist-Buchungen (Gegenstück zur zukunfts-reinen
// Projektion). Rein, ohne IO. Bündelt verbuchte Beträge je Monat nach Charakter und führt
// den realen Saldo (Σ Anfangsbestände + kumulierte Ist) über die Zeit mit.

import { addMonate, parseIso, toIso } from "../basis/datum";
import type { Cent } from "../basis/geld";
import type { Charakter } from "../basis/zahlungsregel";
import { kategorieAnteile, type IstBuchung } from "./istbuchung";
import type { Kategorie } from "../kategorien/kategorie";
import { istLiquide, liquideMittel, type Zahlungskonto } from "../konten/konto";

export interface MonatsIst {
  /** „YYYY-MM". */
  readonly label: string;
  readonly jahr: number;
  readonly monat: number; // 1–12
  /**
   * Σ Buchungen mit Charakter `Ertrag`, vorzeichenbehaftet.
   *
   * NICHT „≥ 0": eine Rückbuchung auf einer Ertragskategorie ist ein Abfluss und zieht
   * hier ab. Die Zusicherung stand früher hier und war falsch.
   */
  readonly einnahmen: Cent;
  /**
   * Σ Buchungen mit Charakter `Aufwand`, vorzeichenbehaftet.
   *
   * Auch hier stand einmal „≤ 0", und auch das war falsch: eine Erstattung ist ein
   * Aufwand mit POSITIVEM Betrag (siehe `core/CLAUDE.md`) und macht diese Summe kleiner.
   * Genau so ist es gewollt — sie entlastet die Kategorie, in der die Ausgabe stattfand.
   * Wer die Zusicherung erzwingen wollte (`Math.min(0, …)`), verlöre den Rückfluss aus
   * der Rechnung, und der Saldo liefe von dem der Bank weg.
   *
   * Eine falsche Zusicherung im Kommentar ist dabei kein Schönheitsfehler: der nächste,
   * der hier eine Prüfung oder eine Anzeige baut, verlässt sich darauf.
   */
  readonly ausgaben: Cent;
  /** Σ Umschichtungen des Monats (vorzeichenbehaftet). */
  readonly umschichtung: Cent;
  /** einnahmen + ausgaben (ohne Umschichtung) — das erfolgswirksame Netto. */
  readonly netto: Cent;
  /** Realer Gesamt-Saldo am Monatsende (Σ Anfangsbestände + alle Ist bis einschließlich Monat). */
  readonly saldo: Cent;
}

const monatVon = (iso: string) => iso.slice(0, 7); // „YYYY-MM"

/**
 * Monatsreihe von `vonIso` bis einschließlich `bisIso` (beide „YYYY-MM-01"). Leere Monate
 * erscheinen mit Nullwerten; der Saldo läuft auch über buchungsfreie Monate korrekt weiter.
 */
export function istMonatsverlauf(
  konten: readonly Zahlungskonto[],
  buchungen: readonly IstBuchung[],
  vonIso: string,
  bisIso: string,
): MonatsIst[] {
  const von = parseIso(vonIso);
  const bis = parseIso(bisIso);

  // Monatsweise Flüsse nach Charakter.
  const proMonat = new Map<string, { ein: Cent; aus: Cent; um: Cent }>();
  // Saldo-Sockel: Anfangsbestände + alle Ist VOR dem Fenster.
  let lauf: Cent = liquideMittel([...konten]);

  // Buchungen nicht verfügbarer Konten bleiben ebenfalls draußen — und zwar mit DERSELBEN
  // Regel, aus der der Sockel entsteht. Das ist keine Feinheit: der Sockel enthält den
  // Anfangsbestand nur der liquiden Konten, und liefe danach die Bewegung eines
  // Depotkontos darüber, zeigte die Kurve einen Saldo, den es nie gab.
  //
  // Ein Konto, das die Buchung nennt, aber in der Liste fehlt, wird MITGEZÄHLT: die
  // Kontenliste ist hier eine Filterregel und keine Vollständigkeitszusage, und eine
  // Buchung stillschweigend zu verlieren wäre der schlechtere Fehler.
  const nichtLiquide = new Set(konten.filter((k) => !istLiquide(k)).map((k) => k.id));
  const vonLabel = `${von.y}-${String(von.m).padStart(2, "0")}`;
  for (const b of buchungen) {
    if (nichtLiquide.has(b.kontoId)) continue;
    const key = monatVon(b.datum);
    if (key < vonLabel) {
      lauf += b.betrag;
      continue;
    }
    const e = proMonat.get(key) ?? { ein: 0, aus: 0, um: 0 };
    if (b.charakter === "Ertrag") e.ein += b.betrag;
    else if (b.charakter === "Aufwand") e.aus += b.betrag;
    else e.um += b.betrag;
    proMonat.set(key, e);
  }

  const reihe: MonatsIst[] = [];
  let cursor = { y: von.y, m: von.m, d: 1 };
  while (cursor.y < bis.y || (cursor.y === bis.y && cursor.m <= bis.m)) {
    const label = `${cursor.y}-${String(cursor.m).padStart(2, "0")}`;
    const f = proMonat.get(label) ?? { ein: 0, aus: 0, um: 0 };
    lauf += f.ein + f.aus + f.um;
    reihe.push({
      label,
      jahr: cursor.y,
      monat: cursor.m,
      einnahmen: f.ein,
      ausgaben: f.aus,
      umschichtung: f.um,
      netto: f.ein + f.aus,
      saldo: lauf,
    });
    cursor = addMonate(cursor, 1);
  }
  return reihe;
}

export interface KategorieSumme {
  /** undefined = unkategorisiert. */
  readonly kategorieId?: string;
  readonly name: string;
  /** Name der Hauptgruppe (Elternkategorie), falls vorhanden. */
  readonly elternName?: string;
  readonly charakter: Charakter;
  /** Vorzeichenbehaftete Summe (Ausgaben negativ). */
  readonly summe: Cent;
  readonly anzahl: number;
}

const OHNE = "__ohne__";

/**
 * Summiert die Ist-Buchungen im Fenster [vonIso, bisIso] (monatsgenau, inklusive) je
 * Kategorie. Sortiert nach Betrag (Magnitude) absteigend — das Größte oben. Charakter und
 * Namen werden über den Kategorie-Katalog aufgelöst; ohne Kategorie zählt separat.
 */
export function kategorieAggregat(
  buchungen: readonly IstBuchung[],
  vonIso: string,
  bisIso: string,
  kategorien: readonly Kategorie[],
): KategorieSumme[] {
  const byId = new Map(kategorien.map((k) => [k.id, k]));
  const vonLabel = vonIso.slice(0, 7);
  const bisLabel = bisIso.slice(0, 7);

  const map = new Map<string, { summe: Cent; anzahl: number; charakter: Charakter }>();
  for (const b of buchungen) {
    const key = monatVon(b.datum);
    if (key < vonLabel || key > bisLabel) continue;
    // Eine geteilte Buchung (S-7) erscheint in jeder ihrer Kategorien mit ihrem Teil.
    // `anzahl` zählt sie dabei in jeder mit — sie IST dort ein Posten; die Summe über
    // alle Zeilen bleibt trotzdem der Buchungsbetrag.
    for (const a of kategorieAnteile(b)) {
      const id = a.kategorieId ?? OHNE;
      const e = map.get(id) ?? { summe: 0, anzahl: 0, charakter: b.charakter };
      e.summe += a.betrag;
      e.anzahl++;
      map.set(id, e);
    }
  }

  return [...map.entries()]
    .map(([id, e]): KategorieSumme => {
      const kat = id === OHNE ? undefined : byId.get(id);
      const eltern = kat?.elternId ? byId.get(kat.elternId) : undefined;
      return {
        kategorieId: kat?.id,
        name: kat?.name ?? "—",
        elternName: eltern?.name,
        charakter: kat?.defaultCharakter ?? e.charakter,
        summe: e.summe,
        anzahl: e.anzahl,
      };
    })
    .sort((a, b) => Math.abs(b.summe) - Math.abs(a.summe));
}

/** Eine Hauptgruppe mit ihren Unterkategorien. */
export interface GruppenSumme {
  /** undefined = die Sammelzeile „ohne Kategorie". */
  readonly kategorieId?: string;
  readonly name: string;
  readonly charakter: Charakter;
  /** Summe der Gruppe inklusive aller Kinder. */
  readonly summe: Cent;
  readonly anzahl: number;
  readonly kinder: readonly KategorieSumme[];
}

/**
 * Fasst ein Kategorie-Aggregat zu Hauptgruppen zusammen.
 *
 * Eine Kategorie ohne Elternteil IST ihre eigene Hauptgruppe — sie erscheint als Gruppe
 * ohne Kinder, nicht als Kind von irgendetwas. Buchungen, die direkt auf einer
 * Hauptgruppe liegen (statt auf einer ihrer Unterkategorien), gehen in deren Summe ein
 * und erscheinen zusätzlich als eigenes Kind; sonst zeigte die aufgeklappte Gruppe
 * weniger an, als ihre Zeile behauptet.
 *
 * Sortiert nach Betrag (größter zuerst), Kinder ebenso — wie das flache Aggregat.
 */
export function nachHauptgruppe(
  items: readonly KategorieSumme[],
  kategorien: readonly Kategorie[],
): GruppenSumme[] {
  const byId = new Map(kategorien.map((k) => [k.id, k]));
  const gruppen = new Map<string, { name: string; charakter: Charakter; summe: Cent; anzahl: number; kinder: KategorieSumme[]; id?: string }>();

  for (const item of items) {
    const kat = item.kategorieId ? byId.get(item.kategorieId) : undefined;
    const eltern = kat?.elternId ? byId.get(kat.elternId) : undefined;
    const gruppeId = eltern?.id ?? item.kategorieId ?? OHNE;
    const gruppeName = eltern?.name ?? item.name;

    const e = gruppen.get(gruppeId) ?? {
      id: gruppeId === OHNE ? undefined : gruppeId,
      name: gruppeName,
      charakter: eltern?.defaultCharakter ?? item.charakter,
      summe: 0,
      anzahl: 0,
      kinder: [],
    };
    e.summe += item.summe;
    e.anzahl += item.anzahl;
    // Auch die Gruppe selbst erscheint als Kind, wenn direkt auf sie gebucht wurde —
    // sonst summieren die sichtbaren Kinder auf weniger als die Gruppenzeile.
    e.kinder.push(item);
    gruppen.set(gruppeId, e);
  }

  return [...gruppen.values()]
    .map((g): GruppenSumme => ({
      kategorieId: g.id,
      name: g.name,
      charakter: g.charakter,
      summe: g.summe,
      anzahl: g.anzahl,
      kinder: [...g.kinder].sort((a, b) => Math.abs(b.summe) - Math.abs(a.summe)),
    }))
    .sort((a, b) => Math.abs(b.summe) - Math.abs(a.summe));
}

/**
 * Interne Umbuchung (Geld zwischen eigenen Konten) — gehört NICHT in eine Ausgaben-/
 * Einnahmen-Auswertung.
 *
 * **Erkennung ist allein die `transferId`**, also ein verknüpftes Gegenbein. Das ist
 * keine technische Abkürzung, sondern die Fachlichkeit: eine Umbuchung ohne Gegenbuchung
 * gibt es nicht. Liegt das Gegenkonto nicht im Bestand, hat das Geld den erfassten
 * Bereich verlassen — und das ist ein Abfluss, keine Verschiebung.
 *
 * Bis 2026-08-29 gab es einen zweiten Weg: „Umschichtung ohne Kategorie". Er fing
 * einseitige Umschichtungen, die der Import damals noch erzeugte. Beides ist weg — der
 * Import erzeugt sie nicht mehr (`application/buchung/umsatzVerbuchen`, Schritt 2), und
 * Migration 63 hat die vorhandenen auf ihre Richtung umgestellt.
 *
 * Was der zweite Weg nebenbei kostete: er unterschied „ungepaart" von „gewollt" allein an
 * der Kategorie. Damit war jede Umschichtung, der jemand eine Kategorie gab, plötzlich
 * eine Ausgabe — und jede, der er sie wegnahm, verschwand aus der Auswertung. Eine
 * Zuordnung, die über Sichtbarkeit entscheidet, ist zwei Dinge zugleich.
 *
 * Eine „Umschichtung MIT Kategorie" (Sparen & Anlegen) fällt weiterhin nur dann heraus,
 * wenn sie ein Gegenbein hat — sonst ist sie eine Zahlung wie jede andere.
 *
 * **Was das NICHT leistet, und das ist die offene Stelle:** ob eine Umbuchung intern ist,
 * hängt vom betrachteten Kontokreis ab. Innerhalb einer Auswahl von Konten kann dieselbe Zahlung
 * ein Transfer sein und aus Sicht der Gruppe ein Abfluss. Diese Funktion kennt den Kreis
 * nicht — sie beantwortet nur „ist es ein Transfer zwischen zwei erfassten Konten". Wer
 * gruppenweise auswertet, muss zusätzlich prüfen, ob BEIDE Beine im Kreis liegen.
 */
export function istInterneUmbuchung(b: IstBuchung): boolean {
  return b.transferId != null;
}

/**
 * Einzelne Ist-Buchungen einer Kategorie im Fenster [vonIso, bisIso] (monatsgenau,
 * inklusive), neueste zuerst. Für die Detail-Ansicht beim Klick auf eine Kategorie.
 */
export function buchungenDerKategorie(
  buchungen: readonly IstBuchung[],
  kategorieId: string,
  vonIso: string,
  bisIso: string,
): IstBuchung[] {
  const vonL = vonIso.slice(0, 7);
  const bisL = bisIso.slice(0, 7);
  return buchungen
    .filter(
      (b) =>
        monatVon(b.datum) >= vonL &&
        monatVon(b.datum) <= bisL &&
        kategorieAnteile(b).some((a) => a.kategorieId === kategorieId),
    )
    .sort((a, b) => b.datum.localeCompare(a.datum));
}

/**
 * Der Betrag, mit dem eine Buchung auf EINE Kategorie wirkt — bei einer geteilten Buchung
 * ihr Teil, sonst der volle Betrag. Für Detaillisten, die sonst den Gesamtbetrag zeigten
 * und damit mehr, als in dieser Kategorie steckt.
 */
export function betragInKategorie(b: IstBuchung, kategorieId: string): Cent {
  return kategorieAnteile(b).reduce((s, a) => (a.kategorieId === kategorieId ? s + a.betrag : s), 0);
}

/** Frühester Buchungsmonat als „YYYY-MM-01", oder undefined bei leerer Liste. */
export function fruehesterMonat(buchungen: readonly IstBuchung[]): string | undefined {
  if (buchungen.length === 0) return undefined;
  let min = buchungen[0].datum;
  for (const b of buchungen) if (b.datum < min) min = b.datum;
  return monatVon(min) + "-01";
}

/**
 * Der erste VOLLE Monat mit Buchungen als „YYYY-MM-01". Liegt die erste Buchung nicht am
 * Ersten, ist ihr Monat vermutlich nur zum Teil erfasst und taugt für keinen Schnitt.
 */
export function ersterVollerMonat(buchungen: readonly Pick<IstBuchung, "datum">[]): string | undefined {
  // Der TAG der frühesten Buchung, nicht ihr Monat: genau daran hängt es.
  let erste: string | undefined;
  for (const b of buchungen) if (erste === undefined || b.datum < erste) erste = b.datum;
  if (!erste) return undefined;
  const tag = parseIso(erste);
  return toIso(tag.d === 1 ? tag : { ...addMonate({ ...tag, d: 1 }, 1), d: 1 });
}

/** Eine Kategorie über die Monate eines Fensters — die Zeile der Kategorienauswertung. */
export interface KategorieReihe {
  /** undefined = unkategorisiert. */
  readonly kategorieId?: string;
  readonly name: string;
  readonly elternName?: string;
  readonly charakter: Charakter;
  /** Je Monat des Fensters, in derselben Reihenfolge wie die übergebenen Monate. */
  readonly monate: readonly Cent[];
  readonly summe: Cent;
  readonly anzahl: number;
  /** Summe geteilt durch die Zahl der Monate im Fenster — auch der leeren. */
  readonly schnitt: Cent;
  /** Anteil an allen Zeilen desselben Charakters, 0…1. */
  readonly anteil: number;
  /**
   * Die letzten drei abgeschlossenen Monate gegen die abgeschlossenen davor, als
   * Veränderung (0,2 = um ein Fünftel mehr). `null`, wo das nichts aussagt: weniger als
   * sechs abgeschlossene Monate, ein Schnitt davor von null, oder ein Richtungswechsel.
   */
  readonly trend: number | null;
}

/**
 * Die Kategorien eines Fensters Monat für Monat — für die Kategorienauswertung der
 * Analyse (seit 2026-11-11).
 *
 * `kategorieAggregat` beantwortet „wie viel ging wohin"; das hier „wie hat sich das
 * entwickelt". Dieselben Regeln: geteilte Buchungen mit ihrem Teil, ohne Kategorie als
 * eigene Zeile, sortiert nach Grösse.
 *
 * **Der Trend rechnet nur über ABGESCHLOSSENE Monate** (`abgeschlossenBis`). Der laufende
 * Monat ist halb gebucht; nähme man ihn mit, sähe jede Kategorie am Monatsanfang aus, als
 * ginge sie zurück. Und er braucht sechs davon: drei gegen weniger als drei verglichen ist
 * ein Vergleich zweier Zufälle.
 *
 * `nachGruppe` bündelt jede Kategorie in ihre Hauptgruppe — dieselbe Ebene wie
 * `nachHauptgruppe`, nur gleich beim Summieren.
 */
export function kategorieReihen(
  buchungen: readonly IstBuchung[],
  kategorien: readonly Kategorie[],
  monate: readonly string[],
  optionen: { abgeschlossenBis?: string; nachGruppe?: boolean } = {},
): KategorieReihe[] {
  const byId = new Map(kategorien.map((k) => [k.id, k]));
  const index = new Map(monate.map((m, i) => [m, i]));
  const map = new Map<string, { monate: Cent[]; anzahl: number; charakter: Charakter }>();

  for (const b of buchungen) {
    const i = index.get(monatVon(b.datum));
    if (i == null) continue;
    for (const a of kategorieAnteile(b)) {
      const kat = a.kategorieId ? byId.get(a.kategorieId) : undefined;
      const id = optionen.nachGruppe && kat?.elternId ? kat.elternId : (a.kategorieId ?? OHNE);
      const e = map.get(id) ?? { monate: monate.map(() => 0), anzahl: 0, charakter: b.charakter };
      e.monate[i] += a.betrag;
      e.anzahl++;
      map.set(id, e);
    }
  }

  const abgeschlossen = monate
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => optionen.abgeschlossenBis == null || m <= optionen.abgeschlossenBis)
    .map(({ i }) => i);

  const zeilen = [...map.entries()].map(([id, e]) => {
    const kat = id === OHNE ? undefined : byId.get(id);
    const eltern = kat?.elternId ? byId.get(kat.elternId) : undefined;
    const summe = e.monate.reduce((s, v) => s + v, 0);
    return {
      kategorieId: kat?.id,
      name: kat?.name ?? "—",
      elternName: eltern?.name,
      charakter: kat?.defaultCharakter ?? e.charakter,
      monate: e.monate,
      summe,
      anzahl: e.anzahl,
      schnitt: monate.length > 0 ? Math.round(summe / monate.length) : 0,
      trend: trendAus(abgeschlossen.map((i) => e.monate[i])),
    };
  });

  const jeCharakter = new Map<Charakter, Cent>();
  for (const z of zeilen) jeCharakter.set(z.charakter, (jeCharakter.get(z.charakter) ?? 0) + z.summe);

  return zeilen
    .map((z): KategorieReihe => {
      const gesamt = jeCharakter.get(z.charakter) ?? 0;
      return { ...z, anteil: gesamt === 0 ? 0 : z.summe / gesamt };
    })
    .sort((a, b) => Math.abs(b.summe) - Math.abs(a.summe));
}

function trendAus(werte: readonly Cent[]): number | null {
  if (werte.length < 6) return null;
  const letzte = werte.slice(-3);
  const davor = werte.slice(0, -3);
  const oeLetzte = letzte.reduce((s, v) => s + v, 0) / letzte.length;
  const oeDavor = davor.reduce((s, v) => s + v, 0) / davor.length;
  if (oeDavor === 0) return null;
  // Ein Richtungswechsel (aus Ausgaben werden Erstattungen) ist keine Veränderung um
  // einen Prozentsatz, sondern eine andere Aussage.
  if (oeLetzte !== 0 && Math.sign(oeLetzte) !== Math.sign(oeDavor)) return null;
  return oeLetzte / oeDavor - 1;
}
