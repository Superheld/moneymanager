// Die Nachfragen der Werkbank — je Karte des Trainings ein Ergebnis, gerechnet am Ort der
// Daten (seit 2026-12-07).
//
// Bis dahin holte die Werkbank mit `trainingsdaten` das ganze Trainingsmaterial: jedes
// Lernbeispiel mit seinen Merkmalen, das ganze Vokabular mit der Verteilung jedes Wortes,
// jedes verworfene Wort. Daraus rechnete die Oberfläche den Wortbestand, seine Kopfzahlen,
// die Verwechslungsmatrix eines Trainings und die Übergänge eines Abgleichs selbst; ein
// Training schickte Material und Bewertung samt jeder Vorhersage mit. Im Server-Betrieb ging
// das alles über die Leitung, und es wächst mit dem Bestand. Jetzt fragt jede Karte nach,
// was sie zeigt (Regel in `adapters/ui/CLAUDE.md`, „Die Oberfläche zeigt nur an"):
//
// - die Daten: `materialsicht` — die Zahlen über das Material, ohne die Beispiele selbst;
// - die Wörter: `wortbestandLaden` — eine Seite des Wortbestands, gefiltert und sortiert
//   über alle Zeilen, mit den Kopfzahlen;
// - das Modell: `modellzustandsicht` (ohne die Gewichte), `trainingssicht` (Matrix und
//   Verwechslungspaare fertig), `verwechslungszeilen` (die Zeilen hinter einem Paar,
//   seitenweise, aus der Prüfung, die am Ort der Daten liegen bleibt), `laufzeilen` (ohne
//   die Vorhersagen je Prüfzeile);
// - der Abgleich: `abgleichsvorschau` in `kategorieAbgleich.ts`.
//
// Gerechnet wird mit denselben reinen Funktionen wie vorher (`merkmalsbestand`,
// `bestandszahlen`, `verwechslungsmatrix`); `adapters/trainingNachfragen.test.ts` vergleicht
// die Antworten mit der Rechnung von vorher.

import {
  FachlicherFehler,
  MERKMALSHERKUENFTE,
  verwechslungsmatrix,
  type Fehltreffer,
  type Matrixzeile,
  type Merkmalsherkunft,
  type Merkmalskonfiguration,
  type Trainingslauf,
  type Verwechslung,
} from "../../core";
import type {
  LedgerPort,
  MerkmalskonfigurationRepository,
  Modellstand,
  UmsatzRepository,
} from "../ports";
import { seitePruefen, type Seitenwahl } from "../seitenwahl";
import type { Laufvergleichsicht, Messprotokoll, Modellzustand, TrainingsErgebnis } from "./klassifikatorTraining";
import { bestandszahlen, merkmalsbestand, type Wortzeile, type Wortzustand } from "./merkmalsbestand";
import { konfigurationLesen } from "./merkmalskonfiguration";
import { trainingsmaterial, type Ausschlussgrund, type Materialbefund } from "./trainingsmaterial";

// ---------------------------------------------------------------------------
// 1 · Die Daten
// ---------------------------------------------------------------------------

/** Was die Karte „Trainingsdaten" zeigt: die Zahlen über das Material, nicht das Material. */
export interface Materialsicht {
  /** Alle gebuchten Zahlungen, die betrachtet wurden. */
  readonly gesamt: number;
  /** Wie viele davon als Lernbeispiel taugen. */
  readonly beispiele: number;
  readonly ausgeschlossen: Readonly<Record<Ausschlussgrund, number>>;
  readonly kategorien: number;
  /** Kategorien mit sehr wenigen Beispielen — höchstens so viele, wie es Kategorien gibt. */
  readonly duenneKategorien: readonly { readonly kategorieId: string; readonly anzahl: number }[];
  readonly vokabular: { readonly groesse: number; readonly einmalige: number };
}

export function materialsicht(m: Materialbefund): Materialsicht {
  return {
    gesamt: m.gesamt,
    beispiele: m.beispiele.length,
    ausgeschlossen: m.ausgeschlossen,
    kategorien: m.kategorien,
    duenneKategorien: m.duenneKategorien,
    vokabular: { groesse: m.vokabular.groesse, einmalige: m.vokabular.einmalige },
  };
}

/** Lädt den Bestand und liefert die Zahlen über das Material. */
export async function materialsichtLaden(
  ledger: LedgerPort,
  umsatzRepo: UmsatzRepository,
  konfiguration?: Merkmalskonfiguration,
): Promise<Materialsicht> {
  return materialsicht(await trainingsmaterial(ledger, umsatzRepo, konfiguration));
}

// ---------------------------------------------------------------------------
// 2 · Die Wörter
// ---------------------------------------------------------------------------

/** Wonach der Wortbestand gefiltert wird — die Felder über der Liste. */
export interface Wortfilter {
  /** Teil des Wortes, wie es dasteht, oder seiner Listenform. Gross/klein egal. */
  readonly suche: string;
  /** Leer: jeder Zustand. */
  readonly zustand: Wortzustand | "";
  /** Leer: jede Herkunft. */
  readonly herkunft: Merkmalsherkunft | "";
  /**
   * Ob die mitgelieferte Grundausstattung mit in der Liste steht. Ein mitgeliefertes Wort,
   * das im Bestand VORKOMMT, steht immer da: es wirkt auf die eigenen Daten, und das ist
   * eine Entscheidung wie jede andere. Ausgeblendet wird nur, was nichts tut.
   */
  readonly mitStandard: boolean;
}

/** Die Spalten, nach denen die Liste sortiert werden kann. */
export const WORTSPALTEN = ["anzeige", "zustand", "belege", "kategorien", "trennkraft", "haeufigsteKategorieId"] as const;
export type Wortspalte = (typeof WORTSPALTEN)[number];

/** Nach welcher Spalte, in welcher Richtung. Fehlt sie, gilt die Grundordnung (häufigste zuerst). */
export interface Wortsortierung {
  readonly spalte: Wortspalte;
  readonly richtung: "auf" | "ab";
}

/** Eine Seite des Wortbestands und was über der Liste steht. */
export interface Wortausschnitt {
  readonly zeilen: readonly Wortzeile[];
  /** Zeilen, die zum Filter passen — über alle Seiten. */
  readonly treffer: number;
  /** Zeilen im ganzen Bestand, ohne Filter. */
  readonly gesamt: number;
  /** Je Zustand, über den ganzen Bestand — die Kopfzahlen. */
  readonly zahlen: Readonly<Record<Wortzustand, number>>;
  /**
   * Die grösste Trennkraft unter den TREFFERN, nicht im Bestand: der Balken misst gegen
   * sie. Wer auf eine Herkunft filtert, will dort vergleichen; an einem bestandsweiten
   * Maximum lägen alle Balken beieinander.
   */
  readonly maxTrennkraft: number;
}

const ZUSTAENDE: readonly Wortzustand[] = ["genutzt", "gesperrt", "strukturell"];

/** Der Filter kommt von aussen (im Server-Betrieb über die Leitung) und wird geprüft. */
function filterPruefen(f: Wortfilter, s: Wortsortierung | null): void {
  if (typeof f.suche !== "string" || typeof f.mitStandard !== "boolean") throw new Error("Ungültiger Wortfilter");
  if (f.zustand !== "" && !ZUSTAENDE.includes(f.zustand)) throw new Error(`Unbekannter Zustand: ${f.zustand}`);
  if (f.herkunft !== "" && !MERKMALSHERKUENFTE.includes(f.herkunft)) throw new Error(`Unbekannte Herkunft: ${f.herkunft}`);
  if (s && (!WORTSPALTEN.includes(s.spalte) || (s.richtung !== "auf" && s.richtung !== "ab"))) {
    throw new Error("Ungültige Sortierung");
  }
}

/**
 * Vergleicht zwei Werte einer Spalte so, wie die Tabelle es tat, als sie selbst sortierte:
 * Zahlen nach Grösse, alles andere als Text, Ziffern darin als Zahl, Gross/klein egal.
 */
function vergleichen(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a ?? "").localeCompare(String(b ?? ""), undefined, { numeric: true, sensitivity: "base" });
}

/**
 * Filtert, sortiert und schneidet den Wortbestand. Rein — die Ladung steckt in
 * `wortbestandLaden`.
 *
 * Die Sortierung ist stabil über der Grundordnung von `merkmalsbestand` (häufigste zuerst,
 * dann alphabetisch): bei Gleichstand bleibt die Reihenfolge zwischen zwei Seiten dieselbe,
 * sonst wanderte eine Zeile beim Nachladen von einer Seite auf die nächste.
 */
export function wortausschnitt(
  alle: readonly Wortzeile[],
  filter: Wortfilter,
  sortierung: Wortsortierung | null,
  seite: Seitenwahl,
): Wortausschnitt {
  const suchbegriff = filter.suche.trim().toLowerCase();
  const treffer = alle.filter(
    (z) =>
      (filter.mitStandard || z.quelle !== "standard" || z.belege > 0) &&
      (!filter.zustand || z.zustand === filter.zustand) &&
      (!filter.herkunft || z.herkunft === filter.herkunft) &&
      (!suchbegriff || z.anzeige.includes(suchbegriff) || z.wort.includes(suchbegriff)),
  );
  const geordnet = sortierung
    ? treffer.slice().sort((a, b) => {
        const v = vergleichen(a[sortierung.spalte], b[sortierung.spalte]);
        return sortierung.richtung === "auf" ? v : -v;
      })
    : treffer;
  return {
    zeilen: geordnet.slice(seite.ab, seite.ab + seite.anzahl),
    treffer: treffer.length,
    gesamt: alle.length,
    zahlen: bestandszahlen(alle),
    maxTrennkraft: treffer.reduce((m, z) => Math.max(m, z.trennkraft), 0),
  };
}

/**
 * Eine Seite des Wortbestands — über das Material, wie es die gespeicherte Konfiguration
 * ergibt. Die Konfiguration wird hier gelesen und nicht mitgeschickt: die Liste braucht
 * von jedem Ausschluss auch, woher er stammt, und das weiss nur der Ort der Daten.
 */
export async function wortbestandLaden(
  deps: { ledger: LedgerPort; umsatzRepo: UmsatzRepository; merkmalRepo: MerkmalskonfigurationRepository },
  filter: Wortfilter,
  sortierung: Wortsortierung | null,
  seite: Seitenwahl,
): Promise<Wortausschnitt> {
  seitePruefen(seite);
  filterPruefen(filter, sortierung);
  const stand = await konfigurationLesen(deps.merkmalRepo);
  const material = await trainingsmaterial(deps.ledger, deps.umsatzRepo, stand.konfiguration);
  return wortausschnitt(merkmalsbestand(material, stand.ausschluesse), filter, sortierung, seite);
}

// ---------------------------------------------------------------------------
// 3 · Das Modell
// ---------------------------------------------------------------------------

/** Was die Werkbank vom gespeicherten Modell zeigt — ohne seine Gewichte. */
export interface Modellstandsicht {
  readonly trainiertAm: string;
  readonly genauigkeit?: number;
  /** Aus wie vielen Beispielen es gelernt hat. */
  readonly beispiele: number;
}

/** `Modellzustand` ohne die Gewichte des Modells: die zeigt keine Karte. */
export interface Modellzustandsicht extends Omit<Modellzustand, "stand"> {
  readonly stand: Modellstandsicht | null;
}

function modellstandsicht(s: Modellstand): Modellstandsicht {
  return { trainiertAm: s.trainiertAm, genauigkeit: s.genauigkeit, beispiele: s.modell.beispiele };
}

export function modellzustandsicht(z: Modellzustand): Modellzustandsicht {
  return { ...z, stand: z.stand ? modellstandsicht(z.stand) : null };
}

/** Wie viele Verwechslungspaare die Karte aufführt — die häufigsten. */
export const PAARE_HOECHSTENS = 15;
/** Wie viele gekippte Zeilen der Vergleich mit dem vorigen Lauf nennt. */
export const GEKIPPT_HOECHSTENS = 25;

/** Was die Karte „Verwechslungen" zeigt. */
export interface Verwechslungssicht {
  /** Der Lauf, aus dessen Prüfung die Zahlen stammen — mit ihm fragt die Karte nach den Zeilen eines Paars. */
  readonly laufId: string;
  /** Geprüfte Beispiele. */
  readonly gesamt: number;
  readonly richtig: number;
  /** Belegte Zellen abseits der Diagonale. */
  readonly zellen: number;
  readonly matrix: { readonly kategorien: readonly string[]; readonly zeilen: readonly Matrixzeile[] };
  /** Die häufigsten Paare, höchstens `PAARE_HOECHSTENS`; `anzahl` zählt die Zeilen dahinter. */
  readonly paare: readonly Verwechslung[];
}

/** Was ein Training der Werkbank zurückgibt — ohne Material, ohne die Vorhersagen je Zeile. */
export interface Trainingssicht {
  readonly stand: Modellstandsicht;
  readonly grundlinie?: { readonly kategorieId: string; readonly genauigkeit: number };
  readonly protokoll?: Messprotokoll;
  /** `gekippt` höchstens `GEKIPPT_HOECHSTENS`; wie viele es sind, sagen `gewonnen` und `verloren`. */
  readonly vergleich?: Laufvergleichsicht;
  /** Fehlt, wenn zu wenig Material für eine Messung da war. */
  readonly verwechslung?: Verwechslungssicht;
}

/**
 * Formt das Ergebnis eines Trainings zu dem, was die Karte zeigt. Die Zeilen hinter einem
 * Paar kommen nicht mit: sie wachsen mit der Prüfmenge und damit mit dem Bestand, und
 * aufgeklappt wird oft keines. Die Karte fragt sie nach (`verwechslungszeilen`).
 */
export function trainingssicht(e: TrainingsErgebnis, laufId: string): Trainingssicht {
  const b = e.bewertung;
  return {
    stand: modellstandsicht(e.stand),
    grundlinie: e.grundlinie,
    protokoll: e.protokoll,
    vergleich: e.vergleich && { ...e.vergleich, gekippt: e.vergleich.gekippt.slice(0, GEKIPPT_HOECHSTENS) },
    verwechslung: b && {
      laufId,
      gesamt: b.gesamt,
      richtig: b.richtig,
      zellen: b.verwechslungen.length,
      matrix: verwechslungsmatrix(b),
      paare: b.verwechslungen.slice(0, PAARE_HOECHSTENS),
    },
  };
}

/**
 * Die Prüfung des jüngsten Trainings, wie sie am Ort der Daten liegen bleibt: die Bewertung
 * mit jedem Fehlgriff und, je Wort, seine Verteilung im Bestand. Gespeichert wird sie nicht
 * — sie hängt am Modell, das sie gemessen hat, und ein Training ist schnell wiederholt —,
 * sondern im Prozess gehalten (`adapters/dienste.ts`). Ein neues Training ersetzt sie, ein
 * Neustart nimmt sie mit; die Zeilen eines Paars gibt es danach erst nach dem nächsten.
 */
export interface Pruefbefund {
  readonly laufId: string;
  readonly fehltreffer: readonly Fehltreffer[];
  readonly verteilungJe: ReadonlyMap<string, readonly { readonly kategorieId: string; readonly anzahl: number }[]>;
}

export function pruefbefund(e: TrainingsErgebnis, laufId: string): Pruefbefund | null {
  if (!e.bewertung) return null;
  return {
    laufId,
    fehltreffer: e.bewertung.fehltreffer,
    verteilungJe: new Map(e.material.vokabular.merkmale.map((m) => [m.merkmal, m.verteilung])),
  };
}

/** Ein Fehlgriff samt der Verteilung seiner Wörter im Bestand — „woher hat das Wort sein Gewicht". */
export interface Fehlgriff extends Fehltreffer {
  /** Je Merkmal der Erklärung, das im Vokabular steht: wohin sich seine Belege verteilen. */
  readonly verteilung: ReadonlyMap<string, readonly { readonly kategorieId: string; readonly anzahl: number }[]>;
}

/** Eine Seite der Zeilen hinter einem Verwechslungspaar. */
export interface Verwechslungszeilen {
  readonly zeilen: readonly Fehlgriff[];
  readonly treffer: number;
}

/**
 * Die Zeilen hinter EINEM Paar, seitenweise. Gehört die Frage zu einem anderen Lauf als
 * dem, dessen Prüfung vorliegt (ein neueres Training, auch von einem anderen Gerät, oder
 * ein Neustart dazwischen), sagt der Fehler das — Zeilen eines anderen Modells unter den
 * Zahlen dieses wären eine falsche Auskunft.
 */
export function verwechslungszeilen(
  befund: Pruefbefund | null,
  laufId: string,
  paar: { readonly tatsaechlich: string; readonly vorhergesagt: string },
  seite: Seitenwahl,
): Verwechslungszeilen {
  seitePruefen(seite);
  if (!befund || befund.laufId !== laufId) throw new FachlicherFehler("training.pruefungVorbei");
  const alle = befund.fehltreffer.filter((f) => f.tatsaechlich === paar.tatsaechlich && f.vorhergesagt === paar.vorhergesagt);
  return {
    zeilen: alle.slice(seite.ab, seite.ab + seite.anzahl).map((f) => ({
      ...f,
      verteilung: new Map(
        f.erklaerung.posten.flatMap((p) => {
          const verteilt = befund.verteilungJe.get(p.merkmal);
          return verteilt ? [[p.merkmal, verteilt] as const] : [];
        }),
      ),
    })),
    treffer: alle.length,
  };
}

/** Ein aufgezeichneter Lauf, wie die Tabelle „Läufe" ihn zeigt — ohne Vorhersagen und Konfiguration. */
export type Laufzeile = Pick<Trainingslauf, "id" | "zeitpunkt" | "beispiele" | "kennzahlen">;

export function laufzeilen(laeufe: readonly Trainingslauf[]): Laufzeile[] {
  return laeufe.map((l) => ({ id: l.id, zeitpunkt: l.zeitpunkt, beispiele: l.beispiele, kennzahlen: l.kennzahlen }));
}
