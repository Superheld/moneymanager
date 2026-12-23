// Zuständigkeit — wer einen Anteil einer Ausgabe trägt: ein monatliches Budget, ein Budget
// mit Übertrag, eine Rücklage, mehrere (dann wartet er auf eine Zuordnung) oder niemand.
//
// Seit Paket 3 des Umbaus fragen hier die Einordnung (`core/einordnung.ts`) UND der
// Verbrauch eines Budgets (`budgetBuchungen`) — EINE Antwort für beide, sonst rechnete der
// Verbrauch eines Dachs anders als das Ergebnis.
//
// Gefragt wird nur für Ausgaben, die keine Umbuchung, keine Umschichtung, kein Ertrag und
// keine Vertragszahlung sind: diese Schritte bleiben, wie sie sind, und kommen vorher.
//
// **Warum direkt in `src/core/` und in keinem der beiden Bereiche:** hier wird ABGEWOGEN — am
// selben Knoten gewinnt das Budget, darunter nimmt eine Rücklage dem Budget ihre Buchungen
// ab und umgekehrt. Das ist keine Eigenschaft des Budgets und keine der Rücklage, sondern
// eine Regel zwischen beiden. Bis 2026-11-16 stand sie in `ruecklagen/`, und die Rücklagen
// mussten dafür die Budgets kennen, während die Budgets für ihren Verbrauch bei den
// Rücklagen nachfragten — ein Kreis. Jetzt kennen die Budgets die Rücklagen (ein Budget
// zählt „ohne die Rücklage darunter"), die Rücklagen keine Budgets, und was beide
// gegeneinander abwägt, steht hier (`src/architektur.test.ts`, „Modulgrenzen").
//
// Aus demselben Grund steht hier die Sicht, über die gefragt wird
// (`Zustaendigkeitssicht`), und was aus ihr folgt: welche Anteile ein Budget oder eine
// Rücklage trägt (`getrageneBuchungen`), was jede Rücklage über ihre Kategorie gefunden
// hat (`ruecklagenEntnahmenAus`). Was nur die Rücklage betrifft — ihre Zuordnungen, an
// welchen Tagen sie findet, wer zur Wahl steht —, liegt in `ruecklagen/zuordnung.ts`.

import type { Cent } from "./basis/geld";
import { kategorieAnteile, type IstBuchung } from "./buchung/istbuchung";
import { artIm, type Budget } from "./budgets/budget";
import { traegtAm, type Budgetentnahme } from "./budgets/uebertrag";
import type { Kategorie } from "./kategorien/kategorie";
import { ruecklagengruppe, type Ruecklage, type Ruecklagenzyklus } from "./ruecklagen/ruecklage";
import type { Ruecklagenentnahme } from "./ruecklagen/topf";
import { findetAm, type Ruecklagenzuordnung } from "./ruecklagen/zuordnung";

/** Der Anteil, nach dem gefragt wird. */
export interface Anteilsfrage {
  readonly istbuchungId: string;
  readonly kategorieId?: string;
  readonly datum: string;
  /** Wie an der Buchung; fehlt es, ist sie budgetrelevant (Vorgabe 1). */
  readonly budgetrelevant?: boolean;
}

export type Zustaendig =
  /** Ein monatliches Budget trägt ihn: laufende Kosten. */
  | { readonly art: "laufend"; readonly budgetId: string }
  /**
   * Ein Budget mit Übertrag trägt ihn: er geht von dem ab, was sich dort angesammelt hat,
   * und kostet seinen Monat nur, soweit das nicht reicht (`budgets/uebertrag.ts`).
   */
  | { readonly art: "uebertrag"; readonly budgetId: string }
  /** Eine Rücklage trägt ihn: eine Entnahme nach der max-Regel. */
  | { readonly art: "ruecklage"; readonly ruecklageId: string }
  /**
   * Der KAUF der Sache, deren Wertverlust eine Rücklage ausgleicht (`Kaufangabe.buchungId`).
   * Keine Entnahme: der Stand der Rücklage sinkt nicht um ihn, und kein Budget zählt ihn —
   * die Sache kostet über die Raten, nicht im Monat des Kaufs. Deshalb eine eigene Art.
   */
  | { readonly art: "kauf"; readonly ruecklageId: string }
  /**
   * Eine Entnahme über eine ALTE Verknüpfung: eine Ausbuchung nennt die Buchung. Ihre
   * Kosten rechnet `altabschlussKosten`, nicht die max-Regel — deshalb eine eigene Art.
   */
  | { readonly art: "ausgebucht"; readonly ruecklageIds: readonly string[] }
  /** Mehrere Rücklagen kämen in Frage: bis jemand zuordnet, ungeplant und offen. */
  | { readonly art: "wartet"; readonly kandidaten: readonly string[] }
  | { readonly art: "ungeplant" };

/**
 * Baut die Zuständigkeit für einen Bestand; zurück kommt eine Funktion, weil die Vorarbeit
 * (wer hängt an welcher Kategorie) einmal anfällt und nicht je Anteil.
 *
 * `ruecklagen` sind ALLE, beendete eingeschlossen: eine beendete trägt ihre Kategorie bis
 * zu ihrem Ende, und ein Monat davor soll nicht anders aussehen, nur weil sie inzwischen
 * beendet ist. `budgets` sind beide Arten. Am selben Knoten geht ein Budget jeder
 * Rücklage vor: eine neue Rücklage darf dort nicht angelegt werden, und im Altfall
 * gewinnt das Budget. Das gilt für beide Arten — ein Budget mit Übertrag aber nur an den
 * Tagen, an denen es trägt (`traegtAm`); davor gilt, was ohne es gälte.
 *
 * Von Migration 81 bis 90 war das Budget mit Übertrag eine Rücklage, die weiterläuft, und
 * eine Buchung wartete, wenn neben ihr eine zweite Rücklage an der Kategorie hing. Seit
 * 90 trägt es dort allein, wie jedes Budget.
 *
 * Die Reihenfolge (Teil B des Entwurfs, Abschnitt 2):
 *
 *   0. Die Kauf-Buchung eines Wertverlusts (seit Migration 89) — an der Rücklage selbst
 *      oder an einem ihrer Abschlüsse festgehalten. Sie gilt der GANZEN Buchung und kommt
 *      vor allem anderen: wer sie im Dialog gewählt hat, hat gesagt, was sie ist.
 *   1. Ausdrückliche Zuordnung — erst die für die Kategorie des Anteils, dann die für die
 *      ganze Buchung. Eine Zeile ohne Rücklage heisst „ausdrücklich keine": weiter, aber
 *      ohne Rücklagen.
 *   2. `budgetrelevant = false`: mit alter Verknüpfung über eine Ausbuchung →
 *      `ausgebucht`, sonst `ungeplant` (eine von Hand aus den Budgets genommene Ausgabe
 *      kostet ihren Monat).
 *   3. Der nächste Vorfahr der Kategorie, an dem etwas hängt. Ein Budget gewinnt dort
 *      gegen jede Rücklage (siehe oben).
 *      Eine Rücklage hängt dort nur, wenn ihr Fenster den Tag enthält — sonst fällt der
 *      Anteil zum Dach durch, wie heute vor der Umstellung. Eine → `ruecklage`, mehrere
 *      → `wartet`.
 *   4. Sonst `ungeplant`.
 *
 * Beispiel: Freizeit > Urlaub, an Freizeit ein monatliches Budget, an Urlaub zwei
 * Rücklagen ab 01.01. Eine Urlaubsbuchung ohne Zuordnung wartet auf beide; mit Zuordnung
 * gehört sie der einen; am 20.12. des Vorjahres gehört sie dem Budget Freizeit.
 */
export function zustaendigkeit(
  kategorien: readonly Kategorie[],
  budgets: readonly Budget[],
  ruecklagen: readonly Ruecklage[],
  zuordnungen: readonly Ruecklagenzuordnung[],
  abschluesse: readonly Ruecklagenzyklus[],
): (anteil: Anteilsfrage) => Zustaendig {
  const eltern = new Map(kategorien.map((k) => [k.id, k.elternId]));
  const budgetAn = new Map<string, Budget>();
  for (const b of budgets) budgetAn.set(b.kategorieId, b);
  const ruecklagenAn = new Map<string, Ruecklage[]>();
  for (const r of ruecklagen) {
    if (!r.kategorieId) continue;
    const liste = ruecklagenAn.get(r.kategorieId);
    if (liste) liste.push(r);
    else ruecklagenAn.set(r.kategorieId, [r]);
  }
  const bekannt = new Set(ruecklagen.map((r) => r.id));
  // Buchung → der Wertverlust, dessen Sache mit ihr gekauft wurde. Die laufende Angabe
  // gilt nur an einem Wertverlust (an einer Sparrate ruhen die Kaufangaben); was ein
  // Abschluss festhält, galt damals und bleibt.
  const kaufVon = new Map<string, string>();
  for (const a of abschluesse) if (a.zyklusKaufBuchungId && bekannt.has(a.ruecklageId)) kaufVon.set(a.zyklusKaufBuchungId, a.ruecklageId);
  for (const r of ruecklagen) {
    if (r.kauf?.buchungId && ruecklagengruppe(r) === "wertverlust") kaufVon.set(r.kauf.buchungId, r.id);
  }
  const zuordnung = new Map<string, Ruecklagenzuordnung>();
  for (const z of zuordnungen) zuordnung.set(`${z.istbuchungId}\u0000${z.kategorieId ?? ""}`, z);
  const ausgebucht = new Map<string, string[]>();
  for (const a of abschluesse) {
    if (!a.istbuchungId) continue;
    const liste = ausgebucht.get(a.istbuchungId);
    if (liste) liste.push(a.ruecklageId);
    else ausgebucht.set(a.istbuchungId, [a.ruecklageId]);
  }

  return (anteil) => {
    const kauf = kaufVon.get(anteil.istbuchungId);
    if (kauf) return { art: "kauf", ruecklageId: kauf };
    const ausdruecklich =
      (anteil.kategorieId ? zuordnung.get(`${anteil.istbuchungId}\u0000${anteil.kategorieId}`) : undefined) ??
      zuordnung.get(`${anteil.istbuchungId}\u0000`);
    // Eine Zuordnung auf eine Rücklage, die es nicht (mehr) gibt, sagt nichts — CASCADE
    // räumt sie in der App ab, hier wird sie nur nicht geglaubt.
    if (ausdruecklich?.ruecklageId && bekannt.has(ausdruecklich.ruecklageId)) {
      return { art: "ruecklage", ruecklageId: ausdruecklich.ruecklageId };
    }
    const ohneRuecklagen = !!ausdruecklich && !ausdruecklich.ruecklageId;

    // Eine alte Verknüpfung gilt nur, solange die Buchung aus den Budgets genommen ist —
    // so fragte die Einordnung vor der Umstellung, und wer einen ausgebuchten Kauf von
    // Hand wieder budgetrelevant stellt, hat ihn damit zurück in seine Kategorie gelegt.
    if (anteil.budgetrelevant === false) {
      const alt = ausgebucht.get(anteil.istbuchungId);
      return alt ? { art: "ausgebucht", ruecklageIds: alt } : { art: "ungeplant" };
    }

    let knoten = anteil.kategorieId;
    // Der Zähler schützt gegen einen Zyklus im Baum, wie in `elternBudget`.
    for (let i = 0; knoten && i < 100; i++) {
      const budget = budgetAn.get(knoten);
      if (budget && traegtAm(budget, anteil.datum)) {
        // Die Art des MONATS: nach einem Wechsel tragen die Monate davor weiter wie zuvor.
        return { art: artIm(budget, anteil.datum.slice(0, 7)) === "monatlich" ? "laufend" : "uebertrag", budgetId: budget.id };
      }
      const kandidaten = ohneRuecklagen
        ? []
        : (ruecklagenAn.get(knoten) ?? []).filter((r) => findetAm(r, anteil.datum)).map((r) => r.id);
      if (kandidaten.length === 1) return { art: "ruecklage", ruecklageId: kandidaten[0] };
      if (kandidaten.length > 1) return { art: "wartet", kandidaten };
      knoten = eltern.get(knoten);
    }
    return { art: "ungeplant" };
  };
}

/** Was zwischen Budgets und Rücklagen herausgerechnet wird, je Seite. */
export interface Herausgerechnet {
  /** Budget-ID → die Rücklagen, die ihm Buchungen abnehmen (sie hängen darunter). */
  readonly ausBudget: ReadonlyMap<string, readonly Ruecklage[]>;
  /** Rücklagen-ID → die Budgets, die ihr Buchungen abnehmen (sie hängen darunter). */
  readonly ausRuecklage: ReadonlyMap<string, readonly Budget[]>;
}

/**
 * Wer wem Buchungen abnimmt, am Tag `am` — für den Hinweis „ohne …" an einem Budget (und
 * an einer Rücklage), aus dem etwas herausgerechnet ist.
 *
 * Dieselbe Regel wie `zustaendigkeit`, nur über Knoten statt über Anteile: was an einer
 * Kategorie hängt, trägt sie samt Unterkategorien, bis ein näherer Träger kommt. Hängt
 * unter einem Budget eine Rücklage, deren Fenster den Tag enthält, fehlen dem Budget ihre
 * Buchungen — und umgekehrt. Am selben Knoten gewinnt das Budget; dann nimmt niemand
 * jemandem etwas ab. Eine Rücklage, die an diesem Tag nichts findet (eine
 * abschliessende ohne `findet_ab`, eine beendete), nimmt auch nichts ab.
 *
 * Bis Migration 81 stand das als `abgezogen` an den Budgetständen und wurde aus dem
 * Budgetbaum gelesen (`nachArtGetrennt`); seither ist die eine Seite eine Rücklage, und
 * die Frage gehört der Zuständigkeit.
 */
export function herausgerechnet(
  kategorien: readonly Kategorie[],
  budgets: readonly Budget[],
  ruecklagen: readonly Ruecklage[],
  am: string,
): Herausgerechnet {
  const eltern = new Map(kategorien.map((k) => [k.id, k.elternId]));
  const budgetAn = new Map<string, Budget>();
  // Ein Budget mit Übertrag, das an diesem Tag noch nicht trägt, nimmt niemandem etwas ab.
  for (const b of budgets) if (traegtAm(b, am)) budgetAn.set(b.kategorieId, b);
  const ruecklagenAn = new Map<string, Ruecklage[]>();
  for (const r of ruecklagen) {
    if (!r.kategorieId || !findetAm(r, am)) continue;
    const liste = ruecklagenAn.get(r.kategorieId);
    if (liste) liste.push(r);
    else ruecklagenAn.set(r.kategorieId, [r]);
  }
  /** Der nächste Träger ÜBER dem Knoten (der Knoten selbst ausgenommen). */
  const darueber = (knoten: string): { budget?: Budget; ruecklagen?: Ruecklage[] } | undefined => {
    let k = eltern.get(knoten);
    for (let i = 0; k && i < 100; i++) {
      const b = budgetAn.get(k);
      if (b) return { budget: b };
      const rs = ruecklagenAn.get(k);
      if (rs) return { ruecklagen: rs };
      k = eltern.get(k);
    }
    return undefined;
  };

  const ausBudget = new Map<string, Ruecklage[]>();
  const ausRuecklage = new Map<string, Budget[]>();
  for (const [knoten, rs] of ruecklagenAn) {
    if (budgetAn.has(knoten)) continue;
    const t = darueber(knoten);
    if (t?.budget) ausBudget.set(t.budget.id, [...(ausBudget.get(t.budget.id) ?? []), ...rs]);
  }
  for (const b of budgetAn.values()) {
    const t = darueber(b.kategorieId);
    for (const r of t?.ruecklagen ?? []) ausRuecklage.set(r.id, [...(ausRuecklage.get(r.id) ?? []), b]);
  }
  return { ausBudget, ausRuecklage };
}

/**
 * Alles, was die Frage „wer trägt diesen Anteil?" für einen Bestand braucht — Buchungen,
 * Kategorien, Budgets, Rücklagen samt Zuordnungen und Ausbuchungen, und welche Buchungen
 * zu einem Vertrag gehören.
 *
 * Bis 2026-11-16 hiess sie `BudgetSicht` und stand bei den Budgets; über sie fragten aber auch
 * Stand, Anspruch und Verlauf jeder Rücklage. Sie gehört der Abwägung zwischen
 * beiden und steht deshalb hier.
 */
export interface Zustaendigkeitssicht {
  readonly buchungen: readonly IstBuchung[];
  readonly kategorien: readonly Kategorie[];
  /** ALLE Budgets — für das Herausrechnen der ineinanderliegenden. */
  readonly budgets: readonly Budget[];
  /**
   * IDs der Buchungen, die zu einem Vertrag gehören. Sie zählen NICHT gegen ein Budget
   * (Kopf von `budgets/budget.ts`). Pflichtfeld: eine leere Menge ist eine Aussage („keine Verträge
   * bekannt") und muss hingeschrieben werden, nicht durch Weglassen entstehen.
   */
  readonly vertragsBuchungen: ReadonlySet<string>;
  /**
   * ALLE Rücklagen, beendete eingeschlossen — wer eine Kategorie trägt, entscheidet seit
   * Paket 3 des Umbaus die Zuständigkeit (oben), dieselbe wie in
   * der Einordnung. Eine Rücklage auf einer Unterkategorie nimmt dem Budget darüber ab
   * ihrem Fundfenster ihre Buchungen weg, wie ein Unterbudget.
   *
   * Optional, und das ist eine Abwägung: ohne Rücklagen rechnet die Sicht genau wie vor
   * der Umstellung (die Budgets tragen ihre Kategorien allein). Der Monatsausblick lässt
   * sie bewusst weg (er rechnet unverändert); jede Sicht, die neben der Ergebnisrechnung
   * steht, gibt sie mit.
   */
  readonly ruecklagen?: readonly Ruecklage[];
  readonly ruecklagenzuordnungen?: readonly Ruecklagenzuordnung[];
  /** Die Ausbuchungen — ein ausgebuchter Kauf trägt keine Kategorie mehr. */
  readonly ausbuchungen?: readonly Ruecklagenzyklus[];
}

/** Ein Anteil einer Aufwandsbuchung und wer ihn trägt. */
interface GetragenerAnteil {
  readonly buchung: IstBuchung;
  readonly anteil: number;
  readonly kategorieId?: string;
  /** Wie an der Buchung, vorzeichenbehaftet. */
  readonly betrag: Cent;
  readonly traeger: Zustaendig;
}

const getragenJeSicht = new WeakMap<Zustaendigkeitssicht, readonly GetragenerAnteil[]>();

/**
 * Jeder Anteil jeder Aufwandsbuchung, die auf ein Budget oder eine Rücklage zählen kann,
 * und wer ihn trägt — EINMAL je Sicht gerechnet, weil Verbrauch, Stand und Anspruch jedes
 * Budgets und jeder Rücklage dieselbe Frage stellen.
 *
 * Ausgenommen wie bisher: alles ausser Aufwand und die Vertragsraten (Kopf von
 * `budgets/budget.ts`).
 * `budgetrelevant = false` fällt NICHT schon hier heraus, sondern in der Zuständigkeit —
 * dort entscheidet sich, ob eine ausdrückliche Zuordnung ihn trotzdem einer Rücklage gibt.
 * Einem Budget gibt sie ihn nie.
 */
function getrageneAnteile(sicht: Zustaendigkeitssicht): readonly GetragenerAnteil[] {
  const gemerkt = getragenJeSicht.get(sicht);
  if (gemerkt) return gemerkt;
  const traeger = zustaendigkeit(
    sicht.kategorien,
    sicht.budgets,
    sicht.ruecklagen ?? [],
    sicht.ruecklagenzuordnungen ?? [],
    sicht.ausbuchungen ?? [],
  );
  const raus: GetragenerAnteil[] = [];
  for (const b of sicht.buchungen) {
    if (b.charakter !== "Aufwand") continue;
    // Vertragsraten sind anderswo geplant und stehen im Ausblick in ihrer eigenen Zeile.
    if (sicht.vertragsBuchungen.has(b.id)) continue;
    // Über die Anteile, nicht über b.kategorieId: eine geteilte Buchung (S-7) belastet
    // ein Budget nur mit IHREM Teil, nicht mit dem vollen Betrag — und nicht gar nicht.
    kategorieAnteile(b).forEach((a, i) => {
      raus.push({
        buchung: b,
        anteil: i,
        kategorieId: a.kategorieId,
        betrag: a.betrag,
        traeger: traeger({ istbuchungId: b.id, kategorieId: a.kategorieId, datum: b.datum, budgetrelevant: b.budgetrelevant }),
      });
    });
  }
  getragenJeSicht.set(sicht, raus);
  return raus;
}

/** Trägt `id` (ein Budget oder eine Rücklage) den Anteil? */
function traegt(t: Zustaendig, id: string): boolean {
  return ((t.art === "laufend" || t.art === "uebertrag") && t.budgetId === id) || (t.art === "ruecklage" && t.ruecklageId === id);
}

/**
 * Die Anteile, die ein Budget mit Übertrag trägt — für seinen Stand, seine Kosten und
 * seinen Anspruch auf dem Konto. Dieselbe Auswahl wie der Verbrauch eines Budgets.
 */
export function uebertragEntnahmenAus(sicht: Zustaendigkeitssicht): Map<string, Budgetentnahme[]> {
  const raus = new Map<string, Budgetentnahme[]>();
  for (const x of getrageneAnteile(sicht)) {
    if (x.traeger.art !== "uebertrag") continue;
    const e = { datum: x.buchung.datum, betrag: x.betrag };
    const liste = raus.get(x.traeger.budgetId);
    if (liste) liste.push(e);
    else raus.set(x.traeger.budgetId, [e]);
  }
  return raus;
}

/**
 * Die Anteile, die eine Rücklage über die Zuständigkeit trägt — für ihren Stand und ihren
 * Anspruch auf dem Konto. Dieselbe Auswahl wie der Verbrauch eines Budgets.
 */
export function ruecklagenEntnahmenAus(sicht: Zustaendigkeitssicht): Map<string, Ruecklagenentnahme[]> {
  const raus = new Map<string, Ruecklagenentnahme[]>();
  for (const x of getrageneAnteile(sicht)) {
    if (x.traeger.art !== "ruecklage") continue;
    const e = { datum: x.buchung.datum, betrag: x.betrag };
    const liste = raus.get(x.traeger.ruecklageId);
    if (liste) liste.push(e);
    else raus.set(x.traeger.ruecklageId, [e]);
  }
  return raus;
}

/**
 * Die Anteile (`buchungId#index`), die schon gebunden sind: eine Rücklage oder ein Budget
 * mit Übertrag trägt sie, sie sind der Kauf eines Wertverlusts, oder sie warten auf eine
 * Zuordnung — für die Ausgabenvorschläge (`budgets/ausgabenvorschlaege.ts`), die sie auslassen:
 * was so getragen wird, soll weder ein neues Budget messen noch eine zweite Rücklage.
 *
 * `ohneUebertrag` lässt die Budgets mit Übertrag heraus: wer UNTER einem solchen ein eigenes
 * Budget anlegt, nimmt ihm diese Ausgaben ab, und dann sind sie gerade das, was zu messen ist.
 */
export function gebundeneAnteile(sicht: Zustaendigkeitssicht, { ohneUebertrag = false } = {}): Set<string> {
  const raus = new Set<string>();
  for (const x of getrageneAnteile(sicht)) {
    const t = x.traeger;
    if (t.art === "ruecklage" || (t.art === "uebertrag" && !ohneUebertrag) || t.art === "kauf" || t.art === "wartet") raus.add(`${x.buchung.id}#${x.anteil}`);
  }
  return raus;
}

/** Ein Verbrauchsposten: welche Buchung mit welchem Teilbetrag auf ein Budget oder eine Rücklage zählt. */
export interface Verbrauchsposten {
  readonly buchung: IstBuchung;
  /**
   * Index des Anteils innerhalb der Buchung. Zusammen mit `buchung.id` der Schlüssel,
   * an dem der Monatsausblick erkennt, welche Anteile schon von einem Budget getragen
   * werden — der Rest gehört unter „Sonstiges". Ohne ihn wäre ein Anteil, den kein
   * Budget nimmt, unsichtbar, und die Ist-Spalte summierte nicht mehr auf.
   */
  readonly anteil: number;
  /** Die Kategorie DES ANTEILS — bei geteilten Buchungen nicht die der Buchung. */
  readonly kategorieId?: string;
  /** Beitrag zum Verbrauch, POSITIV (eine Erstattung ist entsprechend negativ). */
  readonly betrag: Cent;
}

/**
 * Die Anteile im Fenster [von, bis), die `id` trägt — ein Budget oder eine Rücklage. Die
 * eine Auswahl hinter dem Verbrauch eines Budgets und dem, was eine Rücklage im
 * Monatsausblick getragen hat.
 */
export function getrageneBuchungen(
  sicht: Zustaendigkeitssicht,
  id: string,
  von: string,
  bis: string,
): Verbrauchsposten[] {
  // Wer den Anteil trägt, sagt die Zuständigkeit — dieselbe Frage wie in der Einordnung.
  // Ein eingebettetes Budget oder eine Rücklage darunter nimmt dem Dach seine Kategorien
  // ab (`budgetKategorien` beschreibt dasselbe für Budgets allein); die eine teure
  // Anschaffung, für die zurückgelegt wurde, trägt kein Budget (`budgetrelevant`).
  const raus: Verbrauchsposten[] = [];
  for (const x of getrageneAnteile(sicht)) {
    if (x.buchung.datum < von || x.buchung.datum >= bis) continue;
    if (!x.kategorieId || !traegt(x.traeger, id)) continue;
    raus.push({ buchung: x.buchung, anteil: x.anteil, kategorieId: x.kategorieId, betrag: -x.betrag });
  }
  return raus.sort((x, y) => x.buchung.datum.localeCompare(y.buchung.datum));
}


/** Eine Kategorie in der Budgetliste: ihr Träger und was in ihrem Monat gegen ein Budget zählt. */
export interface Kategorientraeger {
  /**
   * Wer eine Ausgabe dieser Kategorie am Stichtag trüge, wenn sonst nichts über sie
   * gesagt ist — keine ausdrückliche Zuordnung, kein Vertrag, budgetrelevant. `laufend`,
   * `uebertrag`, `ruecklage`, `wartet` oder `ungeplant`; die übrigen Arten hängen an einer einzelnen
   * Buchung und kommen hier nicht vor.
   */
  readonly traeger: Zustaendig;
  /**
   * Der Aufwand im Fenster, der gegen ein Budget zählt oder zählen WÜRDE, hinge hier
   * eines — die Kategorie samt allem darunter; positiv, Erstattungen abgezogen. Nicht
   * dabei ist, was kein Budget je misst: Vertragsraten, was eine Rücklage trägt (auch
   * der Kauf eines Wertverlusts und was auf eine Zuordnung wartet) und was von Hand aus
   * den Budgets genommen ist (`budgetrelevant`).
   */
  readonly budgetwirksam: Cent;
  /** Davon trägt das Budget in `traeger` — der Rest liegt bei einem Budget darunter oder bei keinem. */
  readonly getragen: Cent;
}

/**
 * Zählt der Anteil gegen ein Budget — oder zählte er, wenn an seiner Kategorie eines
 * hinge? Die Frage der Budgetliste an jede Ausgabe, auch die ohne Budget: nur so ist die
 * Zahl an einer Zeile ohne Budget dieselbe, die ein dort angelegtes Budget als Verbrauch
 * zeigte.
 */
function budgetwirksam(x: GetragenerAnteil): boolean {
  const art = x.traeger.art;
  if (art === "laufend" || art === "uebertrag") return true;
  // `ungeplant` heisst zweierlei: niemand trägt die Kategorie — oder die Buchung ist von
  // Hand aus den Budgets genommen. Die zweite zählte auch mit Budget nicht.
  return art === "ungeplant" && x.buchung.budgetrelevant !== false;
}

/**
 * Für JEDE Kategorie: wer sie trägt und was im Fenster [von, bis) auf ihr gegen ein
 * Budget zählt. Die Gegenrichtung zu `getrageneBuchungen`: dort fragt ein Budget nach
 * seinen Buchungen, hier fragt die Kategorie, wem sie gehört.
 *
 * Warum es das braucht: der Bereich Budgets zeigte nur die Budgets, und was ein Dach
 * NICHT trägt (ein Unterbudget darunter), stand als Halbsatz an seiner Zeile oder gar
 * nicht. Wofür überhaupt kein Budget gilt, sah man nirgends.
 *
 * Bis 2026-12-01 kam hier der GANZE Aufwand der Kategorie heraus, daneben eigens die
 * Vertragsraten, und die Liste zeigte „x ausgegeben, davon Vertrag y". Das ist die
 * Auskunft einer Kategorienübersicht; die Budgetliste plant, und dafür zählt nur, was
 * ein Budget misst. Was Verträge und Rücklagen tragen, steht in ihren Bereichen.
 *
 * Der Träger kommt aus derselben `zustaendigkeit` wie jede Rechnung — gefragt mit einer
 * Buchung, die es nicht gibt, damit keine Zuordnung und kein Kauf greift. Eine zweite
 * Regel „wem gehört die Kategorie" neben der ersten liefe auseinander.
 */
export function kategorientraeger(
  sicht: Zustaendigkeitssicht,
  am: string,
  von: string,
  bis: string,
): Map<string, Kategorientraeger> {
  const frage = zustaendigkeit(
    sicht.kategorien,
    sicht.budgets,
    sicht.ruecklagen ?? [],
    sicht.ruecklagenzuordnungen ?? [],
    sicht.ausbuchungen ?? [],
  );
  const eltern = new Map(sicht.kategorien.map((k) => [k.id, k.elternId]));
  const raus = new Map<string, { traeger: Zustaendig; budgetwirksam: number; getragen: number }>();
  for (const k of sicht.kategorien) {
    raus.set(k.id, { traeger: frage({ istbuchungId: "", kategorieId: k.id, datum: am }), budgetwirksam: 0, getragen: 0 });
  }
  // Die Vertragsraten fehlen schon in `getrageneAnteile` (kein Budget misst sie).
  for (const x of getrageneAnteile(sicht)) {
    if (!x.kategorieId || x.buchung.datum < von || x.buchung.datum >= bis) continue;
    if (!budgetwirksam(x)) continue;
    // Die Kategorie und alles über ihr — ein Betrag zählt in jeder dieser Zeilen.
    const gesehen = new Set<string>();
    for (let id: string | undefined = x.kategorieId; id && !gesehen.has(id); id = eltern.get(id)) {
      gesehen.add(id);
      const z = raus.get(id);
      if (!z) continue;
      z.budgetwirksam -= x.betrag;
      const t = z.traeger;
      if ((t.art === "laufend" || t.art === "uebertrag") && traegt(x.traeger, t.budgetId)) z.getragen -= x.betrag;
    }
  }
  return raus;
}
