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
  ruecklagenAnteile,
  budgetFortschreibung,
  budgetMonatsstand,
  budgetStand,
  elternBudget,
  herausgerechnet,
  kategorientraeger,
  verbrauchsFenster,
  verlaufsfenster,
  monatsFenster,
  planrateIm,
  ruecklagenart,
  ruecklagenEntnahmenAus,
  ruecklagenFortschreibung,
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
import { zustaendigkeitssichtMit } from "../kontobelegung";
import { ruecklagenbestandLaden } from "../ruecklagen/ruecklagenbestand";
import { ruecklagenVerlauf, ruecklagenzeilenImMonat } from "../ruecklagen/ruecklagensichten";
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
 * Gespeichert und gerechnet ist es eine Rücklage, die weiterläuft (Sorte `fortlaufend`,
 * seit Migration 81) — das frühere aufbauende Budget. Seit 2026-11-30 steht es wieder im
 * Bereich Budgets und heisst dort Budget: für den Nutzer ist es eines, nur eben nicht
 * monatlich. Umgezogen ist, WO es steht und wie es heisst; Tabelle und Rechnung sind
 * dieselben geblieben, und kein vergangener Monat trägt eine andere Zahl.
 */
export interface Uebertragstand {
  readonly ruecklage: Ruecklage;
  readonly kategorieName: string;
  /** Was in diesem Monat dazukommt — die Rate der Reihe. */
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
  /** ALLE Ausgabenkategorien in Baumordnung, jede mit ihrem Träger (`kategoriezeilen`). */
  readonly kategoriezeilen: readonly Kategoriezeile[];
  /**
   * Die geladene Sicht — nur für Nachfragen wie `budgetBuchungenZu`. Sie mit
   * herauszugeben ist bewusst: der Screen soll die Einzelposten eines aufgeklappten
   * Budgets holen können, ohne alles neu zu laden, aber weiterhin nicht selbst über
   * die Auswahl entscheiden.
   */
  readonly sicht: Zustaendigkeitssicht;
}

/**
 * Alle Budgetstände zum Stichtag `am`, in Baumordnung: ein eingebettetes Budget steht
 * unter seinem Dach, Geschwister alphabetisch nach Kategoriename.
 */
export async function budgetuebersichtLaden(
  deps: BudgetsichtDeps,
  am: string,
): Promise<Budgetuebersicht> {
  const [buchungen, kategorien, budgets, vertragsBuchungen, rb] = await Promise.all([
    deps.ledger.alle(),
    deps.kategorieRepo.alle(),
    deps.budgetRepo.alle(),
    vertragsBuchungenLaden(deps.zuordnungRepo),
    ruecklagenbestandLaden(deps.ruecklagenRepo, deps.ruecklagenzuordnungRepo),
  ]);
  const sicht = zustaendigkeitssichtMit({ buchungen, kategorien, budgets, vertragsBuchungen }, rb);
  const staende = budgetstaende(sicht, am);
  const uebertrag = uebertragstaende(sicht, rb.ruecklagen, am);
  return { staende, uebertrag, kategoriezeilen: kategoriezeilen(sicht, staende, am, uebertrag), sicht };
}

/** Reine Baumordnung + Stände über eine fertige Sicht — getrennt, damit sie testbar ist. */
export function budgetstaende(sicht: Zustaendigkeitssicht, am: string): Budgetstand[] {
  const { budgets, kategorien } = sicht;
  const name = new Map(kategorien.map((k: Kategorie) => [k.id, k.name]));

  const kinder = new Map<string | null, Budget[]>();
  for (const b of budgets) {
    const eltern = elternBudget(b, budgets, kategorien)?.id ?? null;
    const liste = kinder.get(eltern);
    if (liste) liste.push(b);
    else kinder.set(eltern, [b]);
  }

  const { ausBudget } = herausgerechnet(kategorien, budgets, sicht.ruecklagen ?? [], am);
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
 * Die Budgets mit Übertrag zum Stichtag `am`: jede LAUFENDE Rücklage der Sorte
 * `fortlaufend`, mit der Aufrechnung dieses Monats.
 *
 * `laufende` kommt eigens herein, weil die Sicht auch die beendeten trägt (sie tragen ihre
 * Kategorie bis zu ihrem Ende) — ein beendetes Budget steht nicht in der Liste. Vor ihrem
 * Beginn hat eine keinen Monat; dann steht sie mit lauter Nullen da statt gar nicht, sonst
 * verschwände ein eben angelegtes Budget, das erst nächsten Monat beginnt.
 */
export function uebertragstaende(
  sicht: Zustaendigkeitssicht,
  laufende: readonly Ruecklage[],
  am: string,
): Uebertragstand[] {
  const name = new Map(sicht.kategorien.map((k) => [k.id, k.name]));
  const entnahmen = ruecklagenEntnahmenAus(sicht);
  const monat = am.slice(0, 7);
  const { von, bis } = monatsFenster(am);
  return laufende
    .filter((r) => ruecklagenart(r) === "fortlaufend")
    .map((r): Uebertragstand => {
      const m = ruecklagenFortschreibung(r, sicht.ausbuchungen ?? [], entnahmen.get(r.id) ?? [], monat, monat)[0]
        ?? { monat, von, bis, uebertrag: 0, zufuehrung: 0, verfuegbar: 0, verbraucht: 0, rest: 0 };
      return {
        ruecklage: r,
        kategorieName: r.kategorieId ? name.get(r.kategorieId) ?? "?" : "?",
        proMonat: planrateIm(r, monat),
        monat: m,
        rest: m.rest,
      };
    })
    .sort((a, b) => a.ruecklage.bezeichnung.localeCompare(b.ruecklage.bezeichnung));
}

/** Wer eine Kategorie trägt, so wie die Liste es sagt. */
export type Zeilentraeger =
  /** Ein Budget. `eigen`: es hängt an DIESER Kategorie; sonst an einer darüber. */
  | { readonly art: "budget"; readonly budgetId: string; readonly name: string; readonly eigen: boolean }
  /** Eine Rücklage — oder mehrere, dann wartet eine Ausgabe hier auf eine Zuordnung. */
  | { readonly art: "ruecklage"; readonly ruecklageIds: readonly string[]; readonly namen: readonly string[]; readonly eigen: boolean }
  /** Ein Budget mit Übertrag (`Uebertragstand`). `eigen` wie beim Budget. */
  | { readonly art: "uebertrag"; readonly ruecklageId: string; readonly name: string; readonly eigen: boolean }
  | { readonly art: "niemand" };

/**
 * Eine Zeile der Liste „alle Kategorien, und wer sie trägt" im Bereich Budgets.
 *
 * Bis 2026-11-29 waren die BUDGETS die Zeilen, und was ein Dach nicht trägt, stand als
 * Halbsatz daran. Welche Kategorie zu welchem Budget gehört, welche eine Rücklage hat und
 * für welche gar nichts gilt, war so nicht abzulesen. Jetzt ist die Kategorie die Zeile
 * und der Träger eine Angabe daran.
 */
export interface Kategoriezeile {
  readonly kategorieId: string;
  readonly name: string;
  /** Tiefe im KATEGORIENbaum, 0 für eine Hauptkategorie. */
  readonly tiefe: number;
  readonly traeger: Zeilentraeger;
  /** Der Stand des Budgets, das an dieser Kategorie hängt — nur bei `eigen`. */
  readonly stand?: Budgetstand;
  /** Der Stand des Budgets mit Übertrag, das an dieser Kategorie hängt — nur bei `eigen`. */
  readonly uebertrag?: Uebertragstand;
  /** Der Rahmen des tragenden Budgets in diesem Monat: die Skala für den Balken einer Zeile, die zu ihm gehört. */
  readonly budgetRahmen?: Cent;
  /** Kategorien darunter, an denen ein anderer Träger hängt — „ohne Tanken, Werkstatt". Nur bei einem eigenen Budget. */
  readonly ohne?: readonly string[];
  /** Aufwand des Monats, samt allem darunter. */
  readonly ausgegeben: Cent;
  /** Davon trägt der Träger der Zeile. */
  readonly getragen: Cent;
  /** Davon Vertragsraten. */
  readonly vertraglich: Cent;
}

/**
 * Die Liste in Baumordnung der Kategorien, Geschwister alphabetisch.
 *
 * Gezeigt wird jede Ausgabenkategorie — auch die ohne Ausgabe und ohne Träger: dass für
 * sie nichts gilt, ist eine der Auskünfte der Liste. Eine Kategorie anderer Art steht
 * nur da, wenn in diesem Monat Aufwand auf ihr liegt oder etwas an ihr hängt; und was
 * über einer gezeigten liegt, steht immer da, sonst hinge sie in der Luft.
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
  const uebertragZu = new Map(uebertrag.map((u) => [u.ruecklage.id, u]));
  const katName = new Map(kategorien.map((k) => [k.id, k.name]));
  const ruecklage = new Map((sicht.ruecklagen ?? []).map((r) => [r.id, r]));

  const zeigen = new Set<string>();
  const eltern = new Map(kategorien.map((k) => [k.id, k.elternId]));
  for (const k of kategorien) {
    const t = traeger.get(k.id);
    if (k.defaultCharakter !== "Aufwand" && !(t && (t.ausgegeben !== 0 || t.traeger.art !== "ungeplant"))) continue;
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
    const ids = t?.art === "ruecklage" ? [t.ruecklageId] : t?.art === "wartet" ? t.kandidaten : [];
    if (ids.length === 0) return { art: "niemand" };
    // Genau EIN Träger, und er ist ein Budget mit Übertrag. Warten mehrere, bleibt es bei
    // „Rücklage": dann ist erst zu klären, wer trägt.
    const u = t?.art === "ruecklage" ? uebertragZu.get(t.ruecklageId) : undefined;
    if (u) return { art: "uebertrag", ruecklageId: u.ruecklage.id, name: u.ruecklage.bezeichnung, eigen: u.ruecklage.kategorieId === k.id };
    return {
      art: "ruecklage",
      ruecklageIds: ids,
      namen: ids.map((id) => ruecklage.get(id)?.bezeichnung ?? "?"),
      eigen: ids.some((id) => ruecklage.get(id)?.kategorieId === k.id),
    };
  };

  const raus: Kategoriezeile[] = [];
  const gehe = (elternId: string | undefined, tiefe: number): void => {
    const gruppe = [...(kinder.get(elternId) ?? [])].sort((a, b) => a.name.localeCompare(b.name));
    for (const k of gruppe) {
      const t = traeger.get(k.id);
      const zt = zeilentraeger(k);
      const stand = zt.art === "budget" && zt.eigen ? standZu.get(zt.budgetId) : undefined;
      const index = raus.length;
      raus.push({
        kategorieId: k.id,
        name: katName.get(k.id) ?? "?",
        tiefe,
        traeger: zt,
        ...(stand ? { stand } : {}),
        ...(zt.art === "uebertrag" && zt.eigen ? { uebertrag: uebertragZu.get(zt.ruecklageId) } : {}),
        ...(zt.art === "budget" ? { budgetRahmen: standZu.get(zt.budgetId)?.monat.verfuegbar ?? 0 } : {}),
        ...(zt.art === "uebertrag" ? { budgetRahmen: uebertragZu.get(zt.ruecklageId)?.monat.verfuegbar ?? 0 } : {}),
        ausgegeben: t?.ausgegeben ?? 0,
        getragen: t?.getragen ?? 0,
        vertraglich: t?.vertraglich ?? 0,
      });
      gehe(k.id, tiefe + 1);
      if (stand) {
        // Was darunter einen EIGENEN anderen Träger hat — nur die oberste solche Stelle,
        // nicht noch einmal alles unter ihr.
        const ohne = raus.slice(index + 1).filter((z) =>
          z.traeger.art !== "niemand" && z.traeger.eigen && eigenerTraegerDirektUnter(raus, index, z),
        ).map((z) => z.name);
        if (ohne.length > 0) raus[index] = { ...raus[index]!, ohne };
      }
    }
  };
  gehe(undefined, 0);
  return raus;
}

/**
 * Liegt zwischen der Zeile `kopf` und `z` keine weitere Stelle mit eigenem Träger? Dann
 * nimmt `z` dem Budget an `kopf` selbst etwas ab — und nicht einem Budget dazwischen.
 */
function eigenerTraegerDirektUnter(zeilen: readonly Kategoriezeile[], kopf: number, z: Kategoriezeile): boolean {
  const i = zeilen.indexOf(z);
  let tiefe = z.tiefe;
  for (let j = i - 1; j > kopf; j--) {
    const v = zeilen[j]!;
    if (v.tiefe >= tiefe) continue;
    tiefe = v.tiefe;
    if (v.traeger.art !== "niemand" && v.traeger.eigen) return false;
  }
  return true;
}

/**
 * Die Buchungen hinter dem Verbrauch EINES Budgets im gezeigten Monat — als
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
export function budgetzeilenZu(
  sicht: Zustaendigkeitssicht,
  stand: Budgetstand,
  kontext: Zeilenkontext,
): readonly Buchungszeile[] {
  return budgetzeilenImMonat(sicht, stand.budget, stand.monat, kontext);
}

/** Dieselbe Auswahl für einen beliebigen Monat des Verlaufs. */
export function budgetzeilenImMonat(
  sicht: Zustaendigkeitssicht,
  budget: Budget,
  monat: Fortschreibungsmonat,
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
 * Rein und ohne Ladevorgang — der Bereich hat seine Sicht schon, und ein Nachladen je
 * aufgeklappter Zeile rechnete gegen einen womöglich anderen Bestand als die Zeile selbst.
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
 * Der Verlauf eines Budgets mit Übertrag — derselbe wie der einer Rücklage, gegen die
 * Sicht des Bereichs Budgets gerechnet (dieselbe wie die Liste darüber).
 */
export function uebertragVerlauf(sicht: Zustaendigkeitssicht, r: Ruecklage, am: string, anzahl = 12): Fortschreibungsmonat[] {
  return ruecklagenVerlauf({ verlaufsicht: sicht }, r, am, anzahl);
}

/** Die Buchungen, die ein Budget mit Übertrag in einem Monat seines Verlaufs getragen hat. */
export function uebertragzeilenImMonat(
  sicht: Zustaendigkeitssicht,
  r: Ruecklage,
  monat: Fortschreibungsmonat,
  kontext: Zeilenkontext,
): readonly Buchungszeile[] {
  return ruecklagenzeilenImMonat({ verlaufsicht: sicht, zeilenkontext: kontext }, r, monat);
}

// ---------------------------------------------------------------------------
// Der Bereich „Budgets" — dieselbe Sicht plus das, was nur seine Masken brauchen.
// ---------------------------------------------------------------------------

export interface BudgetbereichDeps extends BudgetsichtDeps {
  readonly kontoRepo: ZahlungskontoRepository;
  readonly vertragRepo: VertragRepository;
  readonly umsatzRepo: UmsatzRepository;
  readonly einstellungenRepo: EinstellungenRepository;
}

export interface Budgetbereich extends Budgetuebersicht {
  /** Für den Kategorie-Wähler im Dialog. */
  readonly kategorien: readonly Kategorie[];
  /** Für die Konto-Spalte und die Kontoauswahl im Dialog. */
  readonly konten: readonly Zahlungskonto[];
  readonly kontoNamen: ReadonlyMap<string, string>;
  /** Was die Buchungszeilen eines aufgeklappten Monats brauchen (`budgetzeilenImMonat`). */
  readonly zeilenkontext: Zeilenkontext;
  /** Rahmenvorschläge für Hauptkategorien ohne Budget. */
  readonly vorschlaege: readonly Budgetvorschlag[];
  /**
   * Gibt es überhaupt Buchungen? Ohne sie gibt es nichts, woraus sich ein Budget
   * vorschlagen liesse — der leere Bereich führt dann zuerst in den Import.
   */
  readonly hatBuchungen: boolean;
}

export async function budgetbereichLaden(
  deps: BudgetbereichDeps,
  heute: string,
): Promise<Budgetbereich> {
  const [uebersicht, konten, ruecklagen, ignoriert, umsaetze, vertragsnamen] = await Promise.all([
    budgetuebersichtLaden(deps, heute),
    deps.kontoRepo.alle(),
    deps.ruecklagenRepo.alle(),
    ignorierteBudgetvorschlaege(deps.einstellungenRepo),
    deps.umsatzRepo.alle(),
    vertragsnamenLaden(deps.zuordnungRepo, deps.vertragRepo),
  ]);
  const vorschlaege = await budgetvorschlaegeLaden(
    deps.ledger, deps.umsatzRepo, deps.kategorieRepo, deps.budgetRepo,
    heute.slice(0, 7), heute, ignoriert, deps.zuordnungRepo, ruecklagenAnteile(uebersicht.sicht), ruecklagen,
  );
  return {
    ...uebersicht,
    kategorien: uebersicht.sicht.kategorien,
    konten,
    kontoNamen: new Map(konten.map((k) => [k.id, k.bezeichnung])),
    zeilenkontext: zeilenkontext(umsaetze, konten, uebersicht.sicht.kategorien, vertragsnamen),
    vorschlaege,
    hatBuchungen: uebersicht.sicht.buchungen.length > 0,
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
