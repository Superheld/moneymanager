// Budget-Sichten — die EINE Stelle, an der Budgetstände entstehen.
//
// Vorher rechnete jeder Screen selbst: er lud Ledger, Kategorien und Budgets aus den
// Repositories und rief `budgetStand` mit dem, was er gerade zur Hand hatte. Was dabei
// niemand hinschrieb, war die Vertragsregel — Vertragsraten zählen nicht gegen ein
// Budget. Die Folge stand auf der Übersicht: für „Familie & Kinder" zeigte die Karte
// oben null Verbrauch, die Liste zwanzig Zentimeter darunter den vollen Betrag über
// Rahmen. Beides aus denselben Daten, beides „richtig gerechnet".
//
// Seit 2026-08-19 gibt es die Rohteile nicht mehr einzeln: wer Budgetstände will, ruft
// hier an und bekommt sie fertig. Das ist der Grund, warum diese Datei existiert — nicht
// Bequemlichkeit, sondern die Unmöglichkeit, die Regel zu umgehen.
//
// Welche Buchungen zu einem Vertrag gehören, sagt die Spalte `vertrag_id` an der Buchung
// (über `VertragszuordnungRepository`) — eine erfasste Verknüpfung, keine Schätzung. Sie
// ersetzte eine Betragsheuristik, ohne deren Ergebnis zu ändern: getauscht wurde eine
// Vermutung gegen eine Tatsache, nicht das Verhalten.

import { vertragsBuchungenLaden } from "../vertraege/vertragszuordnung";
import {
  betragImMonat,
  artIm,
  budgetMonatsstand,
  budgetStand,
  elternBudget,
  herausgerechnet,
  verbrauchsFenster,
  verlaufsfenster,
  monatsFenster,
  uebertragEntnahmenAus,
  uebertragFortschreibung,
  verlaufBeiderArten,
  type Budget,
  type Fortschreibungsmonat,
  type Zustaendigkeitssicht,
  type Cent,
  type Kategorie,
} from "../../core";
import { budgetname, zustaendigkeitssichtMit } from "../kontobelegung";
import { ruecklagenbestandLaden } from "../ruecklagen/ruecklagenbestand";
import type {
  BudgetRepository,
  KategorieRepository,
  LedgerPort,
  RuecklagenRepository,
  RuecklagenzuordnungRepository,
  VertragszuordnungRepository,
} from "../ports";

export interface BudgetsichtDeps {
  readonly ledger: LedgerPort;
  readonly kategorieRepo: KategorieRepository;
  readonly budgetRepo: BudgetRepository;
  readonly zuordnungRepo: VertragszuordnungRepository;
  /**
   * Seit eine Rücklage ihre Ausgaben über die Kategorie findet, nimmt sie dem Budget
   * darüber ihre Buchungen ab — dieselbe Zuständigkeit wie in der Ergebnisrechnung.
   */
  readonly ruecklagenRepo: RuecklagenRepository;
  readonly ruecklagenzuordnungRepo: RuecklagenzuordnungRepository;
}

/** Ein Budget mit allem, was ein Screen darüber anzeigt. */
export interface Budgetstand {
  readonly budget: Budget;
  readonly kategorieName: string;
  /** Tiefe im Budgetbaum — 0 für freistehende, 1 für ein eingebettetes usw. */
  readonly tiefe: number;
  /**
   * Was in diesem Monat in das Budget geht — sein eigener Betrag. Unterbudgets ziehen
   * davon nichts ab (siehe `core/budgets/budget.ts`, Kopf). Hier und nicht in der
   * Oberfläche, weil welcher Betrag in einem Monat gilt eine Entscheidung ist und hinter
   * einen Use-Case gehört (`ui/CLAUDE.md`).
   */
  readonly proMonat: Cent;
  /** Rahmen und Verbrauch des Monats; `rest` ist ihre Differenz. */
  readonly rahmen: Cent;
  readonly verbraucht: Cent;
  readonly rest: Cent;
  /** Das Fenster, über das `verbraucht` zählt: der Monat. */
  readonly von: string;
  readonly bis: string;
  /**
   * Derselbe Stand als Aufrechnung DIESES Monats. `monat.rest === rest`, immer — siehe
   * `core/budgets/budgetverlauf`.
   */
  readonly monat: Fortschreibungsmonat;
  /**
   * Die Namen der Rücklagen, die diesem Budget heute Buchungen abnehmen, weil sie
   * darunter hängen (`herausgerechnet`). Ohne den Hinweis wäre der Verbrauch kleiner als
   * die Ausgaben der Kategorie, und nichts sagte warum. Fehlt, wenn nichts
   * herausgerechnet ist.
   */
  readonly abgezogen?: readonly string[];
}

/**
 * Ein Budget MIT ÜBERTRAG mit allem, was die Liste darüber zeigt — das Budget für
 * Unregelmässiges (Reparaturen): sein Rest verfällt am Monatsende nicht, er geht in den
 * nächsten Monat mit.
 *
 * Ein Budget der Art `uebertrag` mit eigener Rechnung (`core/budgets/uebertrag.ts`, seit
 * Migration 90). Von Migration 81 bis dahin war es eine Rücklage, die weiterläuft, und
 * dieser Stand übersetzte sie für die Liste.
 */
export interface Uebertragstand {
  readonly budget: Budget;
  /** Wie es in der Liste heisst: sein eigener Name, sonst der seiner Kategorie. */
  readonly name: string;
  readonly kategorieName: string;
  /** Was in diesem Monat dazukommt — der Betrag der Reihe. */
  readonly proMonat: Cent;
  /** Übertrag aus dem Vormonat + Rate − Ausgaben = Rest; dieselbe Form wie beim Budget. */
  readonly monat: Fortschreibungsmonat;
  /** `monat.rest` — was heute übrig ist und in den nächsten Monat mitgeht. */
  readonly rest: Cent;
}

export interface Budgetuebersicht {
  readonly staende: readonly Budgetstand[];
  /** Die Budgets mit Übertrag, nach Name (`uebertragstaende`). */
  readonly uebertrag: readonly Uebertragstand[];
}

/**
 * Die Sicht, gegen die jede Budgetrechnung läuft: Buchungen, Kategorien, Budgets, was zu
 * einem Vertrag gehört, und die Rücklagen samt ihren Zuordnungen (sie nehmen einem Budget
 * Buchungen ab). EINE Stelle, damit Liste, Monat, Verlauf und Buchungen eines Budgets aus
 * demselben Bestand gerechnet werden, auch wenn sie in getrennten Aufrufen kommen.
 */
export async function budgetsichtLaden(deps: BudgetsichtDeps): Promise<Zustaendigkeitssicht> {
  const [buchungen, kategorien, budgets, vertragsBuchungen, rb] = await Promise.all([
    deps.ledger.alle(),
    deps.kategorieRepo.alle(),
    deps.budgetRepo.alle(),
    vertragsBuchungenLaden(deps.zuordnungRepo),
    ruecklagenbestandLaden(deps.ruecklagenRepo, deps.ruecklagenzuordnungRepo),
  ]);
  return zustaendigkeitssichtMit({ buchungen, kategorien, budgets, vertragsBuchungen }, rb);
}

/**
 * Alle Budgetstände zum Stichtag `am`, in Baumordnung: ein eingebettetes Budget steht
 * unter seinem Dach, Geschwister alphabetisch nach Kategoriename.
 */
export async function budgetuebersichtLaden(
  deps: BudgetsichtDeps,
  am: string,
): Promise<Budgetuebersicht> {
  return budgetuebersichtAus(await budgetsichtLaden(deps), am);
}

function budgetuebersichtAus(sicht: Zustaendigkeitssicht, am: string): Budgetuebersicht {
  return { staende: budgetstaende(sicht, am), uebertrag: uebertragstaende(sicht, am) };
}

/**
 * Reine Baumordnung + Stände über eine fertige Sicht — getrennt, damit sie testbar ist.
 * Nur, was in dem Monat MONATLICH ist: ein Budget mit Übertrag hat seinen eigenen Stand (`uebertragstaende`).
 */
export function budgetstaende(sicht: Zustaendigkeitssicht, am: string): Budgetstand[] {
  const { kategorien } = sicht;
  const budgets = sicht.budgets.filter((b) => artIm(b, am.slice(0, 7)) === "monatlich");
  const name = new Map(kategorien.map((k: Kategorie) => [k.id, k.name]));

  const kinder = new Map<string | null, Budget[]>();
  for (const b of budgets) {
    const eltern = elternBudget(b, budgets, kategorien)?.id ?? null;
    const liste = kinder.get(eltern);
    if (liste) liste.push(b);
    else kinder.set(eltern, [b]);
  }

  const { ausBudget } = herausgerechnet(kategorien, sicht.budgets, sicht.ruecklagen ?? [], am);
  const raus: Budgetstand[] = [];
  const gehe = (elternId: string | null, tiefe: number) => {
    const gruppe = [...(kinder.get(elternId) ?? [])].sort((a, b) =>
      (name.get(a.kategorieId) ?? "").localeCompare(name.get(b.kategorieId) ?? ""),
    );
    for (const b of gruppe) {
      raus.push({
        budget: b,
        kategorieName: name.get(b.kategorieId) ?? "?",
        tiefe,
        proMonat: betragImMonat(b, am.slice(0, 7)),
        ...budgetStand(sicht, b, am),
        ...verbrauchsFenster(b, am),
        monat: budgetMonatsstand(sicht, b, am),
        ...(ausBudget.has(b.id) ? { abgezogen: (ausBudget.get(b.id) ?? []).map((r) => r.bezeichnung) } : {}),
      });
      gehe(b.id, tiefe + 1);
    }
  };
  gehe(null, 0);
  return raus;
}

/**
 * Die Budgets mit Übertrag zum Stichtag `am`, mit der Aufrechnung dieses Monats.
 *
 * Vor seinem Start hat eines keinen Monat; dann steht es mit lauter Nullen da statt gar
 * nicht, sonst verschwände ein eben angelegtes Budget, das erst nächsten Monat beginnt.
 */
export function uebertragstaende(sicht: Zustaendigkeitssicht, am: string): Uebertragstand[] {
  const kategorieNamen = new Map(sicht.kategorien.map((k) => [k.id, k.name]));
  const entnahmen = uebertragEntnahmenAus(sicht);
  const monat = am.slice(0, 7);
  const { von, bis } = monatsFenster(am);
  return sicht.budgets
    .filter((b) => artIm(b, monat) === "uebertrag")
    .map((b): Uebertragstand => {
      const m = uebertragFortschreibung(b, entnahmen.get(b.id) ?? [], monat, monat)[0]
        ?? { monat, von, bis, uebertrag: 0, zufuehrung: 0, verfuegbar: 0, verbraucht: 0, zurueck: 0, rest: 0 };
      return {
        budget: b,
        name: budgetname(b, kategorieNamen),
        kategorieName: kategorieNamen.get(b.kategorieId) ?? "?",
        proMonat: betragImMonat(b, monat),
        monat: m,
        rest: m.rest,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Der Verlauf eines Budgets: die letzten `anzahl` Monate bis einschließlich des Monats
 * von `am`, jeder als Aufrechnung nach der Art, die in ihm galt. Mit Übertrag heisst das:
 * Übertrag aus dem Vormonat, Betrag, Ausgaben, Rest.
 *
 * Rein: geladen wird in `budgetseiten.ts`.
 */
export function budgetVerlauf(
  sicht: Zustaendigkeitssicht,
  budget: Budget,
  am: string,
  anzahl = 12,
): Fortschreibungsmonat[] {
  const { vonMonat, bisMonat } = verlaufsfenster(am, anzahl);
  return verlaufBeiderArten(sicht, budget, vonMonat, bisMonat);
}

/**
 * Ein Budget entfernen. Eigener Use-Case statt `repo.loeschen` aus dem Screen heraus:
 * die UI soll das Repository gar nicht in der Hand haben — heute ist das Löschen ein
 * Einzeiler, morgen hängt eine Regel daran, und dann steht sie an EINER Stelle.
 */
export async function budgetLoeschen(repo: BudgetRepository, id: string): Promise<void> {
  await repo.loeschen(id);
}
