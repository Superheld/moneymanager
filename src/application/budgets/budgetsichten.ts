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

import { buchungszeile, zeilenkontext, type Buchungszeile, type Zeilenkontext } from "../buchung/buchungszeile";
import { vertragsBuchungenLaden, vertragsnamenLaden } from "../vertraege/vertragszuordnung";
import {
  betragImMonat,
  budgetBuchungen,
  gebundeneAnteile,
  budgetFortschreibung,
  budgetMonatsstand,
  budgetStand,
  elternBudget,
  herausgerechnet,
  kategorientraeger,
  verbrauchsFenster,
  verlaufsfenster,
  monatsFenster,
  uebertragEntnahmenAus,
  uebertragFortschreibung,
  type Budget,
  type Ruecklage,
  type Fortschreibungsmonat,
  type Zustaendigkeitssicht,
  type Budgetvorschlag,
  type Cent,
  type Kategorie,
  type Zahlungskonto,
} from "../../core";
import { budgetvorschlaegeLaden, ignorierteBudgetvorschlaege } from "./budgetvorschlaege";
import { belegungssicht, budgetname, zustaendigkeitssichtMit } from "../kontobelegung";
import { budgetbelegung, type Budgetbelegung } from "./budgetbelegung";
import { ruecklagenbestandLaden } from "../ruecklagen/ruecklagenbestand";
import type {
  BudgetRepository,
  EinstellungenRepository,
  KategorieRepository,
  LedgerPort,
  RuecklagenRepository,
  RuecklagenzuordnungRepository,
  UmsatzRepository,
  VertragRepository,
  VertragszuordnungRepository,
  ZahlungskontoRepository,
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
  /** ALLE Ausgabenkategorien in Baumordnung, jede mit ihrem Budget (`kategoriezeilen`). */
  readonly kategoriezeilen: readonly Kategoriezeile[];
  // Die geladene Sicht (`Zustaendigkeitssicht`) kam bis 2026-12-06 mit heraus, damit der
  // Bildschirm Verlauf und Buchungen eines Budgets selbst daraus rechnen konnte. Sie trägt
  // jede Buchung des Bestands, und im Server-Betrieb ging sie so bei jedem Öffnen über die
  // Leitung, obwohl der Bildschirm davon eine Handvoll Zahlen zeigt. Was er nachfragt,
  // rechnen jetzt eigene Use-Cases am Ort der Daten (`budgetmonatLaden`,
  // `budgetverlaufLaden`, `budgetzeilenLaden`) — aus derselben Sicht, mit denselben
  // Funktionen.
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
  const staende = budgetstaende(sicht, am);
  const uebertrag = uebertragstaende(sicht, am);
  return { staende, uebertrag, kategoriezeilen: kategoriezeilen(sicht, staende, am, uebertrag) };
}

/**
 * Was die Karte „Budgets" der Übersicht für EINEN Monat zeigt: die monatlichen Budgets und
 * die mit Übertrag, die in dem Monat schon begonnen haben.
 *
 * Für den laufenden Monat liefert `uebersichtLaden` dieselben Stände gleich mit; dieser
 * Aufruf ist für den Monatswechsel. Bis 2026-12-06 rechnete die Oberfläche ihn selbst aus
 * der mitgeschickten Sicht — im Server-Betrieb hiess das, bei jedem Öffnen der Übersicht
 * den ganzen Kontoauszug zu übertragen, damit ein Wechsel nicht nachladen muss. Jetzt
 * fragt der Wechsel nach, und gerechnet wird dort, wo die Daten liegen.
 */
export interface Budgetmonat {
  readonly staende: readonly Budgetstand[];
  readonly uebertrag: readonly Uebertragstand[];
}

export async function budgetmonatLaden(deps: BudgetsichtDeps, am: string): Promise<Budgetmonat> {
  const sicht = await budgetsichtLaden(deps);
  return { staende: budgetstaende(sicht, am), uebertrag: begonneneUebertragstaende(sicht, am) };
}

/**
 * Reine Baumordnung + Stände über eine fertige Sicht — getrennt, damit sie testbar ist.
 * Nur die MONATLICHEN: ein Budget mit Übertrag hat seinen eigenen Stand (`uebertragstaende`).
 */
export function budgetstaende(sicht: Zustaendigkeitssicht, am: string): Budgetstand[] {
  const { kategorien } = sicht;
  const budgets = sicht.budgets.filter((b) => b.art === "monatlich");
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
    .filter((b) => b.art === "uebertrag")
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
 * Dieselben Stände ohne die Budgets, die im Monat von `am` noch nicht begonnen haben —
 * für die Karte „Budgets" der Übersicht. Sie fragt „was ist in diesem Monat noch da",
 * auch für einen vergangenen Monat; ein Budget, das es damals nicht gab, stünde dort mit
 * lauter Nullen. Die Liste des Bereichs zeigt es dagegen (`uebertragstaende`), weil man
 * ein eben angelegtes dort wiederfinden muss.
 */
export function begonneneUebertragstaende(sicht: Zustaendigkeitssicht, am: string): Uebertragstand[] {
  const monat = am.slice(0, 7);
  return uebertragstaende(sicht, am).filter((s) => s.budget.start.slice(0, 7) <= monat);
}

/**
 * Welches Budget eine Kategorie trägt, so wie die Liste es sagt.
 *
 * Eine Rücklage ist hier kein Träger (bis 2026-12-01 war sie eine eigene Art): die Liste
 * ist eine Budgetübersicht, und eine Kategorie, die eine Rücklage trägt, hat für sie
 * schlicht kein Budget. Die Zeile nennt die Rücklage trotzdem, als Grund dafür
 * (`Kategoriezeile.ruecklage`); alles Weitere steht im Bereich Rücklagen.
 */
export type Zeilentraeger =
  /** Ein Budget. `eigen`: es hängt an DIESER Kategorie; sonst an einer darüber. */
  | { readonly art: "budget"; readonly budgetId: string; readonly name: string; readonly eigen: boolean }
  /** Ein Budget mit Übertrag (`Uebertragstand`). `eigen` wie beim Budget. */
  | { readonly art: "uebertrag"; readonly budgetId: string; readonly name: string; readonly eigen: boolean }
  | { readonly art: "niemand" };

/**
 * Eine Zeile der Budgetliste: eine Kategorie, ihr Budget und was auf ihr gegen ein Budget
 * zählt.
 *
 * Bis 2026-11-29 waren die BUDGETS die Zeilen, und was ein Dach nicht trägt, stand als
 * Halbsatz daran. Welche Kategorie zu welchem Budget gehört und für welche keines gilt,
 * war so nicht abzulesen. Jetzt ist die Kategorie die Zeile und das Budget eine Angabe
 * daran.
 *
 * Die Zeile zeigt NUR, was ein Budget misst (seit 2026-12-01). Vorher stand der ganze
 * Aufwand der Kategorie da, mit „davon Vertrag" und der Rücklage als Träger — eine
 * Kategorienübersicht. Geplant wird hier aber ein Budget, und dafür ist die Zahl, die
 * zählt, die, die ein Budget an dieser Stelle als Verbrauch zeigte.
 */
export interface Kategoriezeile {
  readonly kategorieId: string;
  readonly name: string;
  /** Tiefe im KATEGORIENbaum, 0 für eine Hauptkategorie. */
  readonly tiefe: number;
  readonly traeger: Zeilentraeger;
  /**
   * Die Rücklage, die an DIESER Kategorie hängt und sie am Stichtag trägt (seit
   * 2026-12-04). Ohne sie stünde die Zeile als „kein Budget" da und ohne Knopf, und man
   * fragte sich, warum man hier nichts anlegen darf: das ist der Grund. Die Zahl der
   * Zeile ändert sich dadurch nicht — sie zählt weiter nur, was gegen ein Budget zählt.
   */
  readonly ruecklage?: { readonly id: string; readonly name: string };
  /** Der Stand des Budgets, das an dieser Kategorie hängt — nur bei `eigen`. */
  readonly stand?: Budgetstand;
  /** Der Stand des Budgets mit Übertrag, das an dieser Kategorie hängt — nur bei `eigen`. */
  readonly uebertrag?: Uebertragstand;
  /** Der Rahmen des tragenden Budgets in diesem Monat: die Skala für den Balken einer Zeile, die zu ihm gehört. */
  readonly budgetRahmen?: Cent;
  /**
   * Kategorien darunter, die dieses Budget NICHT trägt — „ohne Tanken, Werkstatt": dort
   * hängt ein eigenes Budget oder eine Rücklage. Genannt wird die Kategorie, nicht wer
   * sie stattdessen trägt. Nur bei einem eigenen Budget.
   */
  readonly ohne?: readonly string[];
  /**
   * Was im Monat gegen ein Budget zählt oder zählen würde, samt allem darunter: Aufwand
   * ohne Vertragsraten und ohne das, was eine Rücklage trägt (`Kategorientraeger`).
   */
  readonly budgetwirksam: Cent;
  /** Davon trägt das Budget der Zeile — weniger, wenn darunter ein eigenes Budget hängt. */
  readonly getragen: Cent;
  /**
   * Lässt sich an dieser Kategorie ein Budget anlegen? Nicht, wo schon eines hängt, und
   * nicht an der Kategorie einer Rücklage selbst (`budget.kategorieHatRuecklage`) —
   * darunter schon.
   */
  readonly anlegbar: boolean;
}

/**
 * Die Liste in Baumordnung der Kategorien, Geschwister alphabetisch.
 *
 * Gezeigt wird jede Ausgabenkategorie — auch die ohne Ausgabe und ohne Budget: dass für
 * sie keines gilt, ist eine der Auskünfte der Liste. Eine Kategorie anderer Art steht
 * nur da, wenn in diesem Monat etwas auf ihr gegen ein Budget zählt oder eines sie
 * trägt; und was über einer gezeigten liegt, steht immer da, sonst hinge sie in der Luft.
 */
export function kategoriezeilen(
  sicht: Zustaendigkeitssicht,
  staende: readonly Budgetstand[],
  am: string,
  uebertrag: readonly Uebertragstand[] = [],
): Kategoriezeile[] {
  const { kategorien } = sicht;
  const { von, bis } = monatsFenster(am);
  const traeger = kategorientraeger(sicht, am, von, bis);
  const standZu = new Map(staende.map((s) => [s.budget.id, s]));
  const uebertragZu = new Map(uebertrag.map((u) => [u.budget.id, u]));
  const katName = new Map(kategorien.map((k) => [k.id, k.name]));
  const ruecklage = new Map((sicht.ruecklagen ?? []).map((r) => [r.id, r]));

  const zeigen = new Set<string>();
  const eltern = new Map(kategorien.map((k) => [k.id, k.elternId]));
  for (const k of kategorien) {
    const t = traeger.get(k.id);
    if (k.defaultCharakter !== "Aufwand" && !(t && (t.budgetwirksam !== 0 || t.traeger.art === "laufend" || t.traeger.art === "uebertrag"))) continue;
    for (let id: string | undefined = k.id; id && !zeigen.has(id); id = eltern.get(id)) zeigen.add(id);
  }
  const kinder = new Map<string | undefined, Kategorie[]>();
  for (const k of kategorien) {
    if (!zeigen.has(k.id)) continue;
    // Eine Kategorie, deren Elternteil es nicht (mehr) gibt, steht oben statt gar nicht.
    const e = k.elternId && zeigen.has(k.elternId) ? k.elternId : undefined;
    const liste = kinder.get(e);
    if (liste) liste.push(k);
    else kinder.set(e, [k]);
  }

  const zeilentraeger = (k: Kategorie): Zeilentraeger => {
    const t = traeger.get(k.id)?.traeger;
    if (t?.art === "laufend") {
      const b = standZu.get(t.budgetId);
      return { art: "budget", budgetId: t.budgetId, name: b?.kategorieName ?? "?", eigen: b?.budget.kategorieId === k.id };
    }
    if (t?.art === "uebertrag") {
      const u = uebertragZu.get(t.budgetId);
      return { art: "uebertrag", budgetId: t.budgetId, name: u?.name ?? "?", eigen: u?.budget.kategorieId === k.id };
    }
    return { art: "niemand" };
  };
  /** Die Rücklage, die an DIESER Kategorie hängt und sie am Stichtag trägt — falls es eine gibt. */
  const eigeneRuecklage = (k: Kategorie): Ruecklage | undefined => {
    const t = traeger.get(k.id)?.traeger;
    const ids = t?.art === "ruecklage" ? [t.ruecklageId] : t?.art === "wartet" ? t.kandidaten : [];
    return ids.map((id) => ruecklage.get(id)).find((r) => r?.kategorieId === k.id);
  };

  const raus: Kategoriezeile[] = [];
  // Je Zeile: hängt hier selbst jemand, der trägt — ein Budget oder eine Rücklage? Für
  // „ohne …" am Dach.
  const eigenerTraeger: boolean[] = [];
  const gehe = (elternId: string | undefined, tiefe: number): void => {
    const gruppe = [...(kinder.get(elternId) ?? [])].sort((a, b) => a.name.localeCompare(b.name));
    for (const k of gruppe) {
      const t = traeger.get(k.id);
      const zt = zeilentraeger(k);
      const stand = zt.art === "budget" && zt.eigen ? standZu.get(zt.budgetId) : undefined;
      const index = raus.length;
      const eigenesBudget = zt.art !== "niemand" && zt.eigen;
      const eigene = eigeneRuecklage(k);
      const mitRuecklage = !!eigene;
      eigenerTraeger.push(eigenesBudget || mitRuecklage);
      raus.push({
        kategorieId: k.id,
        name: katName.get(k.id) ?? "?",
        tiefe,
        traeger: zt,
        ...(eigene ? { ruecklage: { id: eigene.id, name: eigene.bezeichnung } } : {}),
        ...(stand ? { stand } : {}),
        ...(zt.art === "uebertrag" && zt.eigen ? { uebertrag: uebertragZu.get(zt.budgetId) } : {}),
        ...(zt.art === "budget" ? { budgetRahmen: standZu.get(zt.budgetId)?.monat.verfuegbar ?? 0 } : {}),
        ...(zt.art === "uebertrag" ? { budgetRahmen: uebertragZu.get(zt.budgetId)?.monat.verfuegbar ?? 0 } : {}),
        budgetwirksam: t?.budgetwirksam ?? 0,
        getragen: t?.getragen ?? 0,
        anlegbar: !eigenesBudget && !mitRuecklage,
      });
      gehe(k.id, tiefe + 1);
      if (stand) {
        // Was darunter einen EIGENEN anderen Träger hat — nur die oberste solche Stelle,
        // nicht noch einmal alles unter ihr.
        const ohne = raus.slice(index + 1).filter((_, j) =>
          eigenerTraeger[index + 1 + j] && eigenerTraegerDirektUnter(raus, eigenerTraeger, index, index + 1 + j),
        ).map((z) => z.name);
        if (ohne.length > 0) raus[index] = { ...raus[index]!, ohne };
      }
    }
  };
  gehe(undefined, 0);
  return raus;
}

/**
 * Liegt zwischen der Zeile `kopf` und der Zeile `i` keine weitere Stelle mit eigenem
 * Träger? Dann nimmt sie dem Budget an `kopf` selbst etwas ab — und nicht einem dazwischen.
 */
function eigenerTraegerDirektUnter(zeilen: readonly Kategoriezeile[], eigenerTraeger: readonly boolean[], kopf: number, i: number): boolean {
  let tiefe = zeilen[i]!.tiefe;
  for (let j = i - 1; j > kopf; j--) {
    const v = zeilen[j]!;
    if (v.tiefe >= tiefe) continue;
    tiefe = v.tiefe;
    if (eigenerTraeger[j]) return false;
  }
  return true;
}

/**
 * Die Buchungen hinter dem Verbrauch EINES Budgets, gleich welcher Art, im gezeigten Monat — als
 * `Buchungszeile`, dieselbe Form wie in der Analyse.
 *
 * Der MONAT: darüber steht die Aufrechnung dieses Monats. Wer die früheren
 * Monate sehen will, wählt sie — in der Übersicht über den Monatsumschalter, unter
 * Budgets über den Verlauf.
 *
 * Der Betrag kommt MIT Vorzeichen heraus: ein Verbrauchsposten zählt „positiv heisst
 * verbraucht", eine Buchungsliste zeigt die Richtung wie überall sonst. Die Ausgabe ist
 * also negativ, die Erstattung positiv.
 */
export function budgetzeilenImMonat(
  sicht: Zustaendigkeitssicht,
  budget: Budget,
  monat: Pick<Fortschreibungsmonat, "von" | "bis">,
  kontext: Zeilenkontext,
): readonly Buchungszeile[] {
  return budgetBuchungen(sicht, budget, monat.von, monat.bis).map((p) =>
    buchungszeile(p.buchung, -p.betrag, p.kategorieId, kontext),
  );
}

/**
 * Der Verlauf eines Budgets: die letzten `anzahl` Monate bis einschließlich des Monats
 * von `am`, jeder als Aufrechnung.
 *
 * Rein: geladen wird in `budgetverlaufLaden`, das die Oberfläche beim Aufklappen fragt.
 */
export function budgetVerlauf(
  sicht: Zustaendigkeitssicht,
  budget: Budget,
  am: string,
  anzahl = 12,
): Fortschreibungsmonat[] {
  const { vonMonat, bisMonat } = verlaufsfenster(am, anzahl);
  return budgetFortschreibung(sicht, budget, vonMonat, bisMonat);
}


/**
 * Der Verlauf eines Budgets mit Übertrag: Übertrag aus dem Vormonat, Betrag, Ausgaben,
 * Rest — gegen die Sicht des Bereichs gerechnet (dieselbe wie die Liste darüber). Die
 * Buchungen eines Monats liefert `budgetzeilenImMonat`, wie beim monatlichen Budget.
 */
export function uebertragVerlauf(sicht: Zustaendigkeitssicht, budget: Budget, am: string, anzahl = 12): Fortschreibungsmonat[] {
  const { vonMonat, bisMonat } = verlaufsfenster(am, anzahl);
  return uebertragFortschreibung(budget, uebertragEntnahmenAus(sicht).get(budget.id) ?? [], vonMonat, bisMonat);
}

// ---------------------------------------------------------------------------
// Was die Oberfläche zu EINEM Budget nachfragt — Verlauf und Buchungen eines Monats.
//
// Beides rechnet aus derselben Sicht wie die Liste (`budgetsichtLaden`) und mit denselben
// reinen Funktionen wie vorher; geändert hat sich nur, WO: am Ort der Daten, und über die
// Leitung geht nur das Ergebnis. Gibt es das Budget nicht mehr (in einem zweiten Fenster
// gelöscht), kommt eine leere Reihe zurück und kein Fehler — die Liste darüber verliert die
// Zeile beim nächsten Laden ohnehin.
// ---------------------------------------------------------------------------

/** Der Verlauf eines Budgets über `anzahl` Monate bis zum Monat von `am` — je Art seine Reihe. */
export async function budgetverlaufLaden(
  deps: BudgetsichtDeps,
  budgetId: string,
  am: string,
  anzahl = 12,
): Promise<Fortschreibungsmonat[]> {
  const sicht = await budgetsichtLaden(deps);
  const budget = sicht.budgets.find((b) => b.id === budgetId);
  if (!budget) return [];
  return budget.art === "uebertrag" ? uebertragVerlauf(sicht, budget, am, anzahl) : budgetVerlauf(sicht, budget, am, anzahl);
}

/** Was `budgetzeilenLaden` über die Sicht hinaus braucht: die Namen an jeder Zeile. */
export interface BudgetzeilenDeps extends BudgetsichtDeps {
  readonly kontoRepo: ZahlungskontoRepository;
  readonly vertragRepo: VertragRepository;
  readonly umsatzRepo: UmsatzRepository;
}

/**
 * Die Buchungen hinter dem Verbrauch EINES Budgets zwischen `von` und `bis` (der Monat
 * einer Aufrechnung) — `budgetzeilenImMonat`, mit dem Zeilenkontext dieses Bestands.
 */
export async function budgetzeilenLaden(
  deps: BudgetzeilenDeps,
  budgetId: string,
  von: string,
  bis: string,
): Promise<readonly Buchungszeile[]> {
  const [sicht, konten, umsaetze, vertragsnamen] = await Promise.all([
    budgetsichtLaden(deps),
    deps.kontoRepo.alle(),
    deps.umsatzRepo.alle(),
    vertragsnamenLaden(deps.zuordnungRepo, deps.vertragRepo),
  ]);
  const budget = sicht.budgets.find((b) => b.id === budgetId);
  if (!budget) return [];
  return budgetzeilenImMonat(sicht, budget, { von, bis }, zeilenkontext(umsaetze, konten, sicht.kategorien, vertragsnamen));
}

// ---------------------------------------------------------------------------
// Der Bereich „Budgets" — dieselbe Sicht plus das, was nur seine Masken brauchen.
// ---------------------------------------------------------------------------

export interface BudgetbereichDeps extends BudgetzeilenDeps {
  readonly einstellungenRepo: EinstellungenRepository;
}

export interface Budgetbereich extends Budgetuebersicht {
  /** Für den Kategorie-Wähler im Dialog. */
  readonly kategorien: readonly Kategorie[];
  /** Für die Konto-Spalte und die Kontoauswahl im Dialog. */
  readonly konten: readonly Zahlungskonto[];
  readonly kontoNamen: ReadonlyMap<string, string>;
  /** Rahmenvorschläge für Hauptkategorien ohne Budget. */
  readonly vorschlaege: readonly Budgetvorschlag[];
  /**
   * Gibt es überhaupt Buchungen? Ohne sie gibt es nichts, woraus sich ein Budget
   * vorschlagen liesse — der leere Bereich führt dann zuerst in den Import.
   */
  readonly hatBuchungen: boolean;
  /** Wo das Geld der Budgets mit Übertrag liegt — je Konto dieselbe Belegung wie im Kontoauszug. */
  readonly belegung: Budgetbelegung;
}

export async function budgetbereichLaden(
  deps: BudgetbereichDeps,
  heute: string,
): Promise<Budgetbereich> {
  const [sicht, konten, ruecklagen, ignoriert] = await Promise.all([
    budgetsichtLaden(deps),
    deps.kontoRepo.alle(),
    deps.ruecklagenRepo.alle(),
    ignorierteBudgetvorschlaege(deps.einstellungenRepo),
  ]);
  const uebersicht = budgetuebersichtAus(sicht, heute);
  const vorschlaege = await budgetvorschlaegeLaden(
    deps.ledger, deps.umsatzRepo, deps.kategorieRepo, deps.budgetRepo,
    heute.slice(0, 7), heute, ignoriert, deps.zuordnungRepo, gebundeneAnteile(sicht), ruecklagen,
  );
  // Mit den LAUFENDEN Rücklagen, wie `kontobelegungLaden`: dieselben Ansprüche, also
  // dieselben Zahlen wie im Kontoauszug und im Bereich Rücklagen.
  const belegung = belegungssicht({ konten, buchungen: sicht.buchungen, ruecklagen, sicht }, heute);
  return {
    ...uebersicht,
    belegung: budgetbelegung(belegung, konten, sicht.budgets),
    kategorien: sicht.kategorien,
    konten,
    kontoNamen: new Map(konten.map((k) => [k.id, k.bezeichnung])),
    vorschlaege,
    hatBuchungen: sicht.buchungen.length > 0,
  };
}

/**
 * Ein Budget entfernen. Eigener Use-Case statt `repo.loeschen` aus dem Screen heraus:
 * die UI soll das Repository gar nicht in der Hand haben — heute ist das Löschen ein
 * Einzeiler, morgen hängt eine Regel daran, und dann steht sie an EINER Stelle.
 */
export async function budgetLoeschen(repo: BudgetRepository, id: string): Promise<void> {
  await repo.loeschen(id);
}
