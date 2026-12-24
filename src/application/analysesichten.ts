// Analyse-Sichten — die Kosten je Monat und die Liquiditätsvorschau.
//
// Zwei Sorten Funktion: `analyseLaden` holt den Bestand EINMAL, und die reinen Funktionen
// rechnen daraus die jeweilige Sicht. Eine Sicht kann so nicht versehentlich eine andere
// Buchungsmenge nehmen als die Zahl daneben. Was die Seiten der Analyse sonst zeigen
// (Ausgaben je Kategorie, Verlauf), steht in `analyseseiten.ts`.

import {
  addMonate,
  istLiquide,
  liquiditaetsvorschau,
  type Kontovorschau,
  type Vormerkung,
  ergebnisbasis,
  hatGeschichte,
  type Ruecklagenzyklus,
  ergebnisKennzahlen,
  KOSTENZEILEN,
  monatsErgebnis,
  monatsKosten,
  ruecklagenrateFehlt,
  zeilenIst,
  type ErgebnisKennzahlen,
  type ErgebnisVorsorge,
  type KostenZeileId,
  type ErgebnisSchulden,
  type Ruecklage,
  type Ruecklagenzuordnung,
  fruehesterMonat,
  monateImFenster,
  parseIso,
  toIso,
  type Budget,
  type Cent,
  type IstBuchung,
  type Vertragserkennung,
  type Zahlungsregel,
  type Kategorie,
  type Zahlungskonto,
} from "../core";
import { ruecklagenbestandLaden } from "./ruecklagen/ruecklagenbestand";
import { vermoegensbestandLaden } from "./vermoegen/vermoegensichten";
import { ergebnisvorsorgeLaden, type VorsorgeDeps } from "./vorsorge/vorsorge";
import type {
  BudgetRepository,
  KategorieRepository,
  LedgerPort,
  RuecklagenRepository,
  RuecklagenzuordnungRepository,
  VertragszuordnungRepository,
  VormerkungRepository,
  VertragserkennungRepository,
  ZahlungskontoRepository,
  ZahlungsregelRepository,
} from "./ports";

/** Wie weit zurück ausgewertet wird. */
export type Zeitraum = "12" | "24" | "jahr" | "alles";

export interface AnalyseDeps {
  readonly ledger: LedgerPort;
  readonly kontoRepo: ZahlungskontoRepository;
  readonly kategorieRepo: KategorieRepository;
  readonly zuordnungRepo: VertragszuordnungRepository;
  readonly budgetRepo: BudgetRepository;
  readonly regelRepo: ZahlungsregelRepository;
  /** Für die Kostensicht: Rücklagen kosten ihre Rate, und ihre Ausbuchungen begrenzen den Rückblick. */
  readonly ruecklagenRepo: RuecklagenRepository;
  /** Für die Einordnung: die ausdrücklichen Zuordnungen zu einer Rücklage. */
  readonly ruecklagenzuordnungRepo: RuecklagenzuordnungRepository;
  /** Für „Reicht das Geld?": was die Bank schon kennt, ist vom Stand faktisch weg. */
  readonly vormerkungRepo: VormerkungRepository;
  /**
   * Für „Reicht das Geld?": an den Erkennungsregeln wird eine Vormerkung ihrem Vertrag
   * zugerechnet — die Rate steckt dann schon im Stand und geht nicht noch einmal ab.
   */
  readonly erkennungRepo: VertragserkennungRepository;
  /** Für die Kostensicht: mit Vorsorgeziel kostet ein Monat dessen Rate, nicht die Überweisung. */
  readonly vorsorge: VorsorgeDeps;
}

export interface Analysebasis {
  readonly buchungen: readonly IstBuchung[];
  readonly konten: readonly Zahlungskonto[];
  readonly kategorien: readonly Kategorie[];
  readonly budgets: readonly Budget[];
  readonly regeln: readonly Zahlungsregel[];
  readonly ruecklagen: readonly Ruecklage[];
  /** Die beendeten Rücklagen — eine beendete trägt ihre Kategorie bis zu ihrem Ende. */
  readonly beendete: readonly Ruecklage[];
  /** Die ausdrücklichen Zuordnungen zu einer Rücklage. */
  readonly ruecklagenzuordnungen: readonly Ruecklagenzuordnung[];
  /**
   * Die Tage aller Ausbuchungen — auch von Rücklagen, die es nicht mehr gibt. Nur die
   * Daten, weil die Kostensicht nur eines daraus liest: vor welchem Monat ihr eine Rate
   * fehlt (`ruecklagenrateFehlt`).
   */
  readonly ausbuchungsdaten: readonly string[];
  /** Die Ausbuchungen selbst — aus ihnen kommen die Raten vergangener Zyklen. */
  readonly ausbuchungen: readonly Ruecklagenzyklus[];
  /**
   * Buchungs-ID → Vertrags-ID, so wie die ERGEBNISRECHNUNG sie liest: jede Zuordnung mit
   * Vertrag, auch wenn der Vertrag dahinter fehlt.
   *
   * Es ist dieselbe Karte, die die Übersicht ihrer Ergebnisrechnung gibt (`uebersichtLaden`):
   * derselbe Monat muss in Übersicht und Analyse dieselbe Zahl tragen.
   */
  readonly vertragJeBuchung: ReadonlyMap<string, string>;
  /** Was die Bank kennt und noch nicht gebucht hat — der Startpunkt der Liquiditätsvorschau. */
  readonly vormerkungen: readonly Vormerkung[];
  /**
   * Die Erkennungsregeln der Verträge — woran die Liquiditätsvorschau eine Vormerkung
   * ihrem Vertrag zurechnet. Fehlen sie (in Tests, die eine Basis von Hand bauen),
   * erledigt keine Vormerkung eine Fälligkeit.
   */
  readonly erkennungen?: readonly Vertragserkennung[];
  /**
   * Das Vorsorgeziel für die Kostensicht, `undefined` ohne Ziel — dieselbe Angabe, die
   * die Übersicht ihrer Ergebnisrechnung gibt, damit derselbe Monat dort und hier
   * dieselbe Zahl trägt.
   */
  readonly vorsorge?: ErgebnisVorsorge;
  /** Die Schulden für die Teilung der Kreditraten — dieselbe Angabe wie in der Übersicht. */
  readonly schulden?: ErgebnisSchulden;
}

export async function analyseLaden(deps: AnalyseDeps): Promise<Analysebasis> {
  const bestand = vermoegensbestandLaden(deps.vorsorge);
  const [buchungen, konten, kategorien, budgets, regeln, rb, zuordnungen, vormerkungen, erkennungen, vorsorge] =
    await Promise.all([
      deps.ledger.alle(),
      deps.kontoRepo.alle(),
      deps.kategorieRepo.alle(),
      deps.budgetRepo.alle(),
      deps.regelRepo.alle(),
      ruecklagenbestandLaden(deps.ruecklagenRepo, deps.ruecklagenzuordnungRepo),
      deps.zuordnungRepo.alle(),
      deps.vormerkungRepo.alle(),
      deps.erkennungRepo.alle(),
      ergebnisvorsorgeLaden(deps.vorsorge, bestand),
    ]);
  const { verbindlichkeiten, staende } = await bestand;
  const { ruecklagen, beendete, ausbuchungen, ruecklagenzuordnungen } = rb;
  const vertragJeBuchung = new Map<string, string>();
  for (const z of zuordnungen) if (z.vertragId) vertragJeBuchung.set(z.istbuchungId, z.vertragId);
  return {
    buchungen,
    konten,
    kategorien,
    budgets,
    regeln,
    ruecklagen,
    beendete,
    ruecklagenzuordnungen,
    // Nur Ausbuchungen OHNE festgehaltenen Zyklus lassen Monate unvollständig: seit
    // Migration 76 kennt jede neue ihre Geschichte, und die Rate davor wird gerechnet.
    ausbuchungsdaten: ausbuchungen.filter((a) => !hatGeschichte(a)).map((a) => a.datum),
    ausbuchungen,
    vertragJeBuchung,
    vormerkungen,
    erkennungen,
    vorsorge,
    schulden: { verbindlichkeiten, staende },
  };
}

/** Das Fenster [von, bis] eines Zeitraums, bezogen auf den laufenden Monat. */
export function analyseFenster(
  basis: Pick<Analysebasis, "buchungen">,
  zeitraum: Zeitraum,
  heute: string,
): { von: string; bis: string } {
  const bisYmd = { ...parseIso(heute), d: 1 };
  const bis = toIso(bisYmd);
  if (zeitraum === "jahr") return { von: `${bisYmd.y}-01-01`, bis };
  if (zeitraum === "alles") return { von: fruehesterMonat(basis.buchungen) ?? bis, bis };
  return { von: toIso(addMonate(bisYmd, zeitraum === "24" ? -23 : -11)), bis };
}

// ---------------------------------------------------------------- Kostensicht

/**
 * Die Eingabe der Ergebnisrechnung aus der Analysebasis — dieselbe Eingabe wie
 * die Monatskarten der Übersicht (`uebersichtLaden`): derselbe Monat muss überall dieselben
 * Kosten tragen. Die Übersicht fragt den Kern nur anders (nach Fälligkeit), nicht mit anderen Daten.
 */
function kostenbasis(basis: Analysebasis, heute: string) {
  return ergebnisbasis({
    regeln: basis.regeln,
    budgets: basis.budgets,
    ruecklagen: basis.ruecklagen,
    beendete: basis.beendete,
    ausbuchungen: basis.ausbuchungen,
    ruecklagenzuordnungen: basis.ruecklagenzuordnungen,
    ist: basis.buchungen,
    kategorien: basis.kategorien,
    konten: basis.konten,
    vertragJeBuchung: basis.vertragJeBuchung,
    heute,
    // Mit Vorsorgeziel kostet der Monat dessen Sparrate — nicht die Überweisung.
    vorsorge: basis.vorsorge,
    // Und mit einer Schuld am Vertrag ist nur der Zins Kosten unter „Verträge".
    schulden: basis.schulden,
  });
}
//
// Die zweite FRAGE des Verlaufs. `analyseVerlauf` oben sagt, wofür Geld vom Konto ging
// (Auszahlung); das hier sagt, was der Monat gekostet hat (Kosten). Die Begriffe stehen
// in `core/CLAUDE.md` unter „Auszahlung und Kosten" — jede Zahl gehört in genau eine der
// beiden Sichten, und deshalb sind es zwei Use-Cases und nicht einer mit Schalter.

/** Ein Monat der Kostensicht. */
export interface KostenMonat {
  /** „YYYY-MM". */
  readonly monat: string;
  /** Der laufende Monat: sein Ist ist ein Zwischenstand (siehe `analyseKostenverlauf`). */
  readonly laufend: boolean;
  readonly einnahmen: Cent;
  /**
   * Je Kostenart, POSITIV (die negierte Zeile). Kann in einem Monat mit Erstattungen
   * unter null fallen — das ist richtig und bleibt so stehen; wer daraus eine Fläche
   * zeichnet, muss selbst bei null abschneiden.
   */
  readonly kosten: Readonly<Record<KostenZeileId, Cent>>;
  readonly kostenGesamt: Cent;
  /** „Bleibt wirklich frei", vorzeichenbehaftet. */
  readonly ergebnis: Cent;
  /** Diesem Monat fehlt die Rate einer später ausgebuchten Rücklage (`ruecklagenrateFehlt`). */
  readonly ruecklagenUnvollstaendig: boolean;
}

export interface Kostenverlauf {
  /** Älteste zuerst, wie `analyseVerlauf`. */
  readonly monate: readonly KostenMonat[];
  /** Über die ABGESCHLOSSENEN Monate des Fensters. */
  readonly kennzahlen: ErgebnisKennzahlen;
  /** Trifft die Einschränkung mindestens einen gezeigten Monat? */
  readonly ruecklagenUnvollstaendig: boolean;
}

/**
 * Die Ergebnisrechnung je Monat des Fensters — „Was hat der Monat gekostet?".
 *
 * Gerechnet wird über ALLE Konten, mit derselben Eingabe wie die Monatskarten der
 * Übersicht (`uebersichtLaden`). Dieselbe Zahl wie dort unter „bisher" trägt der laufende
 * Monat aber nur ohne Vertrag mit längerem Rhythmus: die Übersicht stellt Verträge nach
 * Fälligkeit in den Monat (`ErgebnisOptionen`), hier stehen sie anteilig — ein Rückblick
 * fragt, was die Monate gekostet haben. Die Ausgabensicht daneben rechnet über die liquiden Konten; das ist
 * kein Widerspruch, sondern der Unterschied der Fragen — Kosten hängen nicht daran, von
 * wo bezahlt wurde.
 *
 * **Der LAUFENDE Monat erscheint, zählt aber in keine Kennzahl.** Zwei Gründe, einer je
 * Hälfte der Entscheidung:
 *
 *   • Er ERSCHEINT, weil die Ausgabensicht ihn auch zeigt und die Übersicht ihn zeigt.
 *     Fehlte er hier, verlöre der Verlauf beim Wechsel der Frage einen Monat, und die
 *     Zahl aus der Übersicht wäre in der Analyse nicht wiederzufinden. Er ist markiert
 *     (`laufend`), weil sein Ist ein Zwischenstand ist.
 *   • Er ZÄHLT NICHT, weil er schief ist, und zwar in eine Richtung: Rücklagen und
 *     aufbauende Budgets stehen schon mit der vollen Monatsrate da, das Gehalt vom
 *     Monatsende aber noch nicht. Im Durchschnitt drückte er das Ergebnis, in den Quoten
 *     stünde eine ganze Rate gegen halbe Einnahmen. Dieselbe Überlegung wie bei
 *     `analyseAusblick`, wo er deshalb ganz als Plan läuft — nur ist die Antwort hier eine
 *     andere, weil ein Rückblick keinen Plan zeigt.
 *
 * **BEKANNTE GRENZE: ausgebuchte Rücklagen.** Eine Rücklage kennt ihren Stand nur für den
 * laufenden Zyklus (`sollRuecklage` ab `beginn`). Nach dem Ausbuchen beginnt sie neu oder
 * ist gelöscht — und die Monate DAVOR zeigen für sie keine Rate mehr, obwohl damals
 * zurückgelegt wurde. Deren Kosten stehen zu niedrig, ihr Ergebnis zu hoch. Die Sicht
 * rechnet das nicht schön, sie sagt es: `ruecklagenUnvollstaendig` je Monat und für das
 * Fenster, und die Oberfläche schreibt es offen neben die Zahlen. Beheben liesse es sich
 * nur mit einer Geschichte der Zyklen; die gibt es nicht.
 *
 * Künftige Monate kommen nicht vor: das Fenster endet beim laufenden Monat.
 */
export function analyseKostenverlauf(basis: Analysebasis, von: string, bis: string, heute: string): Kostenverlauf {
  const rechenbasis = kostenbasis(basis, heute);
  const start = { ...parseIso(von), d: 1 };
  const ergebnisse = Array.from({ length: monateImFenster(von, bis) }, (_, i) =>
    monatsErgebnis(rechenbasis, toIso(addMonate(start, i))),
  ).filter((m) => !m.zukunft);

  const monate = ergebnisse.map((m): KostenMonat => {
    const kosten = {} as Record<KostenZeileId, Cent>;
    for (const id of KOSTENZEILEN) kosten[id] = -zeilenIst(m, id) || 0;
    return {
      monat: m.label,
      laufend: m.laufend,
      einnahmen: zeilenIst(m, "einnahmen"),
      kosten,
      kostenGesamt: monatsKosten(m),
      ergebnis: m.ergebnis.ist ?? 0,
      ruecklagenUnvollstaendig: ruecklagenrateFehlt(m.label, basis.ausbuchungsdaten),
    };
  });

  return {
    monate,
    kennzahlen: ergebnisKennzahlen(ergebnisse.filter((m) => !m.laufend)),
    ruecklagenUnvollstaendig: monate.some((m) => m.ruecklagenUnvollstaendig),
  };
}

// ---------------------------------------------------------------- Reicht das Geld?

/**
 * Wie weit die Liquiditätsvorschau rechnet. Dieselbe Spanne wie die Vorschau der
 * Übersicht („Was noch kommt"): darüber hinaus trägt die erwartete Linie nicht mehr —
 * sie verteilt Budgets gleichmässig, und nach einem Quartal ist das Annahme auf Annahme.
 */
export const LIQUIDITAET_TAGE = 90;

/**
 * Die Kontovorschauen der liquiden, aktiven Konten — was hineingeht, für jede Sicht
 * darauf gleich: „Reicht das Geld?" unten und die Wochen (`geldwochensicht.ts`).
 */
export function liquideVorschauen(basis: Vorschaubasis, heute: string, tage: number): Kontovorschau[] {
  return kontovorschauen(basis, istLiquide, heute, tage);
}

/** Was eine Vorschau von der Analysebasis liest — mehr muss niemand dafür laden. */
export type Vorschaubasis = Pick<
  Analysebasis,
  "konten" | "buchungen" | "regeln" | "vertragJeBuchung" | "kategorien" | "budgets" | "vormerkungen" | "erkennungen"
>;

/**
 * Dieselbe Vorschau für die Konten, die `auswahl` nimmt — `kontowochenLaden` zeigt auch ein
 * Konto, das nicht liquide ist, und soll dafür keine zweite Rechnung haben.
 */
export function kontovorschauen(
  basis: Vorschaubasis,
  auswahl: (k: Zahlungskonto) => boolean,
  heute: string,
  tage: number,
): Kontovorschau[] {
  return liquiditaetsvorschau({
    konten: basis.konten.filter(auswahl),
    buchungen: basis.buchungen,
    regeln: basis.regeln,
    // Die Zuordnung zum Vertrag entscheidet, welche Rate schon gebucht ist — der Stand
    // trägt sie dann bereits, und die Vorschau zieht sie nicht noch einmal ab.
    vertragJeBuchung: basis.vertragJeBuchung,
    // Dieselbe Budgetsicht wie überall: was einem Vertrag gehört, zählt in kein Budget —
    // sonst zöge die erwartete Linie eine Rate zweimal ab, einmal datiert und einmal
    // als Budgetverbrauch.
    budgetsicht: {
      buchungen: basis.buchungen,
      kategorien: basis.kategorien,
      budgets: basis.budgets,
      vertragsBuchungen: new Set(basis.vertragJeBuchung.keys()),
      // Ohne Rücklagen, wie schon immer: ein Budget mit Übertrag darunter nimmt einem
      // monatlichen seine Buchungen ab (es steht in `budgets`), eine Rücklage hier nicht.
    },
    vormerkungen: basis.vormerkungen,
    // Eine Rate, die als Vormerkung schon im Startwert steckt, erkennt die Vorschau an
    // den Merkmalen ihres Vertrags — dieselben, an denen er seine Buchungen erkennt.
    erkennungen: basis.erkennungen,
    heute,
    tage,
  });
}

// ---------------------------------------------------------------- Die Nachfrage
//
// Die Oberfläche fragt mit einem Zeitraum nach und bekommt das Ergebnis fertig; die Basis
// bleibt am Ort der Daten (`adapters/ui/CLAUDE.md`, „Die Oberfläche zeigt nur an").

/** Die Werte, die ein Zeitraum annehmen kann — geprüft, weil er im Server-Betrieb von aussen kommt. */
const ZEITRAEUME: readonly Zeitraum[] = ["12", "24", "jahr", "alles"];

function zeitraumPruefen(zeitraum: Zeitraum): void {
  if (!ZEITRAEUME.includes(zeitraum)) throw new Error(`Unbekannter Zeitraum: ${String(zeitraum)}`);
}

/** Das Fenster, über das eine Antwort gerechnet ist — Monatsmarken wie `analyseFenster`. */
export interface Analysefenster {
  /** Der Erste des ersten Monats. */
  readonly von: string;
  /** Der Erste des letzten Monats. */
  readonly bis: string;
}

/** Was der Monat gekostet hat (`analyseKostenverlauf`), mit seinem Fenster. */
export interface Kostensicht extends Kostenverlauf, Analysefenster {}

export async function analysekostenLaden(deps: AnalyseDeps, zeitraum: Zeitraum, heute: string): Promise<Kostensicht> {
  zeitraumPruefen(zeitraum);
  const basis = await analyseLaden(deps);
  const { von, bis } = analyseFenster(basis, zeitraum, heute);
  return { von, bis, ...analyseKostenverlauf(basis, von, bis, heute) };
}
