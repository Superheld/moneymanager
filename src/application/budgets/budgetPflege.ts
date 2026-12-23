// Ein Budget anlegen und ändern, wie es die neue Oberfläche tut.
//
// Zwei Unterschiede zu `budgetAnlegen`, das weiter die alte Maske bedient und dessen Regeln hier
// gelten: beim Ändern kommen Kennung und Änderung herein, gelesen wird der frische Stand, und
// was nicht genannt ist, bleibt. Und eine neue Kategorie entsteht zusammen mit ihrem Budget in
// EINER Transaktion: scheiterte das zweite, bliebe sonst eine Kategorie liegen, die niemand
// angelegt haben wollte.

import { artIm, beginntMitUebertrag, betragImMonat, ersterPlanmonat, FachlicherFehler, istAktiv, istCent, mitArtAb, type Budgetart, type Cent, type Kategorie } from "../../core";
import type { BudgetAnlegen, BudgetRepository, KategorieRepository, RuecklagenRepository, ZahlungskontoRepository } from "../ports";
import { budgetAnlegen } from "./budgetAnlegen";
import { namensschluessel } from "../kategorien/kategorienamen";

/** Ein Monat nach jedem Wechsel. */
const NACH_ALLEM = "9999-12";
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;

export interface NeuesBudget {
  /** Eine vorhandene Kategorie, oder der Name einer neuen. */
  readonly wofuer: { readonly kategorieId: string } | { readonly neu: string };
  readonly art: Budgetart;
  readonly betrag: Cent;
  readonly kontoId: string;
  /** Der erste Monat, „YYYY-MM"; er darf vergangen sein. */
  readonly abMonat: string;
  /** Nur bei `uebertrag`: was in dem Monat schon angespart war. Es kostet keinen Monat. */
  readonly angespart?: Cent;
}

export interface BudgetErstellenDeps {
  readonly budgetRepo: BudgetRepository & BudgetAnlegen;
  readonly kategorieRepo: KategorieRepository;
  readonly kontoRepo: ZahlungskontoRepository;
  readonly ruecklagenRepo: RuecklagenRepository;
}

/** Legt das Budget an, eine neue Kategorie mit ihm zusammen; gibt seine Kennung zurück. */
export async function budgetErstellen(deps: BudgetErstellenDeps, e: NeuesBudget): Promise<string> {
  // Kommt im Server-Betrieb von aussen.
  if (e.art !== "monatlich" && e.art !== "uebertrag") throw new Error("Ungültige Budgetart");
  if (!MONAT.test(e.abMonat)) throw new FachlicherFehler("startdatum.ungueltig");
  if (e.angespart !== undefined) {
    if (!istCent(e.angespart) || e.angespart < 0) throw new FachlicherFehler("budget.angespartUngueltig");
    if (e.angespart > 0 && e.art !== "uebertrag") throw new Error("Nur ein Budget mit Übertrag bringt etwas mit");
  }
  const [kategorien, konten] = await Promise.all([deps.kategorieRepo.alle(), deps.kontoRepo.alle()]);
  if (!konten.some((k) => k.id === e.kontoId && istAktiv(k))) throw new FachlicherFehler("konto.waehlen");

  let neue: Kategorie | undefined;
  let kategorieId: string;
  if ("neu" in e.wofuer) {
    const name = String(e.wofuer.neu).trim();
    if (!name) throw new FachlicherFehler("name.fehlt");
    // Ein zweites Gerät kann sie inzwischen angelegt haben; zwei gleiche will niemand.
    if (kategorien.some((k) => namensschluessel(k.name) === namensschluessel(name))) throw new FachlicherFehler("budget.kategorieGibtEs");
    neue = { id: crypto.randomUUID(), name, defaultCharakter: "Aufwand" };
    kategorieId = neue.id;
  } else {
    kategorieId = e.wofuer.kategorieId;
    const da = kategorien.find((k) => k.id === kategorieId);
    if (!da) throw new FachlicherFehler("kategorie.waehlen");
    if (da.defaultCharakter !== "Aufwand") throw new FachlicherFehler("budget.keineAusgabe");
  }

  const repo: BudgetRepository = { ...deps.budgetRepo, speichern: (b) => deps.budgetRepo.anlegen(b, neue) };
  const budget = await budgetAnlegen(
    repo,
    { kategorieId, art: e.art, kontoId: e.kontoId, betragProMonat: e.betrag, start: `${e.abMonat}-01`, abMonat: e.abMonat, anfangsbestand: e.angespart },
    undefined,
    deps.ruecklagenRepo,
  );
  return budget.id;
}

/** Nur was genannt ist, ändert sich. */
export interface Budgetaenderung {
  /** Je Monat, gültig ab einem Monat; die Beträge der anderen Monate bleiben. */
  readonly betrag?: { readonly cent: Cent; readonly abMonat: string };
  /**
   * Gültig ab einem Monat, bis zum nächsten Ändern; er darf vergangen sein. Ab da wird neu
   * gerechnet, die Monate davor bleiben (`Budget.artwechsel`).
   */
  readonly art?: { readonly art: Budgetart; readonly abMonat: string };
  /** `null`: auf keinem Konto, nur bei einem Budget mit Übertrag. */
  readonly kontoId?: string | null;
}

export async function budgetAendern(
  deps: { readonly budgetRepo: BudgetRepository; readonly kontoRepo: ZahlungskontoRepository },
  budgetId: string,
  { betrag, art, kontoId }: Budgetaenderung,
): Promise<void> {
  const [budgets, konten] = await Promise.all([deps.budgetRepo.alle(), deps.kontoRepo.alle()]);
  const b = budgets.find((x) => x.id === budgetId);
  if (!b) throw new FachlicherFehler("budget.unbekannt");
  let neu = b;
  // Vor dem Beginn sammelt es nicht: eine Änderung dort bliebe ohne Wirkung, und niemand sähe es.
  const zuFrueh = (monat: string) => beginntMitUebertrag(b) && monat < ersterPlanmonat(b);
  if (betrag !== undefined) {
    if (!istCent(betrag.cent) || betrag.cent <= 0) throw new FachlicherFehler("rahmen.groesserNull");
    if (!MONAT.test(betrag.abMonat)) throw new FachlicherFehler("startdatum.ungueltig");
    if (zuFrueh(betrag.abMonat)) throw new FachlicherFehler("budget.vorBeginn");
    // Ein Eintrag, der nichts ändert, stünde nur als Zeile unter den früheren Beträgen.
    if (betragImMonat(b, betrag.abMonat) !== betrag.cent) {
      const uebrige = b.betraege.filter((v) => v.abMonat !== betrag.abMonat);
      neu = { ...neu, betraege: [...uebrige, { abMonat: betrag.abMonat, betrag: betrag.cent }].sort((x, y) => x.abMonat.localeCompare(y.abMonat)) };
    }
  }
  if (art !== undefined) {
    // Kommt im Server-Betrieb von aussen.
    if (art.art !== "monatlich" && art.art !== "uebertrag") throw new Error("Ungültige Budgetart");
    if (!MONAT.test(art.abMonat)) throw new FachlicherFehler("startdatum.ungueltig");
    if (zuFrueh(art.abMonat)) throw new FachlicherFehler("budget.vorBeginn");
    neu = mitArtAb(neu, art.abMonat, art.art);
  }
  if (kontoId !== undefined && (kontoId ?? undefined) !== b.kontoId) {
    const geht = kontoId === null || konten.some((k) => k.id === kontoId && istAktiv(k));
    if (!geht) throw new FachlicherFehler("konto.waehlen");
    neu = { ...neu, kontoId: kontoId ?? undefined };
  }
  // Ein monatliches braucht ein Konto; gefragt ist die Art, bei der es bleibt.
  if ((art !== undefined || kontoId !== undefined) && !neu.kontoId && artIm(neu, NACH_ALLEM) === "monatlich") throw new FachlicherFehler("konto.waehlen");
  if (neu !== b) await deps.budgetRepo.speichern(neu);
}
