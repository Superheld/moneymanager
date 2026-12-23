// Die Seiten der Budgets in der neuen Oberfläche: Stand, Details, das Blatt eines Budgets und
// was das Formular „Neues Budget" annimmt. Je Seite ein Aufruf, und er trägt nur, was dort steht.
//
// Keine Zahl entsteht hier: Stände, Verläufe und Buchungen kommen aus denselben Funktionen wie
// in Übersicht, Buchungsblatt und „frei je Konto" (`budgetstaende`, `uebertragstaende`,
// `budgetBuchungen`). Dass sie überall gleich sind, prüft `adapters/budgetseiten.test.ts`.

import {
  addMonate,
  artIm,
  ausgabenvorschlagFuer,
  betragImMonat,
  beginntMitUebertrag,
  budgetBuchungen,
  budgetFortschreibung,
  budgetKategorien,
  elternBudget,
  ersterPlanmonat,
  gebundeneAnteile,
  herausgerechnet,
  istAktiv,
  istLiquide,
  kategorieAnteile,
  kindBudgets,
  parseIso,
  toIso,
  ueblichesKonto,
  verlaufsfenster,
  type Artwechsel,
  type Budget,
  type Budgetart,
  type Budgetbetrag,
  type Cent,
  type IstBuchung,
  type Kategorie,
  type Verbrauchsposten,
} from "../../core";
import { belegZuBuchung } from "../buchung/belegZuBuchung";
import { kurzzeile, type Kurzzeile } from "../buchung/kurzzeile";
import { budgetname } from "../kontobelegung";
import type { BelegeNachBuchung, EinstellungenRepository, UmsatzRepository, ZahlungskontoRepository } from "../ports";
import { seitePruefen, type Seitenwahl } from "../seitenwahl";
import { ausgabenvorschlaegeAus, ohneVerworfene, vertraglichGebunden } from "./ausgabenvorschlaege";
import {
  budgetsichtLaden,
  budgetstaende,
  budgetVerlauf,
  uebertragstaende,
  type BudgetsichtDeps,
  type Budgetstand,
  type Uebertragstand,
} from "./budgetsichten";
import { ignorierteBudgetvorschlaege } from "./budgetvorschlaege";
import { ignorierteUebertragvorschlaege } from "./uebertragvorschlaege";

/** So viele Monate zeigt ein Verlauf, der laufende eingeschlossen. */
const VERLAUF_MONATE = 6;

const monatVon = (iso: string) => iso.slice(0, 7);
const namenVon = (kategorien: readonly Kategorie[]) => new Map(kategorien.map((k) => [k.id, k.name]));
const summe = <T>(liste: readonly T[], wert: (x: T) => Cent): Cent => liste.reduce((s, x) => s + wert(x), 0);

// ── Der Stand ────────────────────────────────────────────────────────────────────────

/** Ein Budget „Jeden Monat neu" in einem Monat. */
export interface Monatsbudget {
  readonly id: string;
  readonly name: string;
  /** 0, oder 1 und mehr für ein Budget unter einem anderen; die Liste steht in Baumordnung. */
  readonly tiefe: number;
  readonly verbraucht: Cent;
  readonly betrag: Cent;
  /** Nie negativ: ein überzogenes Budget hat nichts mehr offen (`verbraucht` > `betrag`). */
  readonly offen: Cent;
  /** „YYYY-MM", nur solange es noch nicht begonnen hat; bis dahin misst es nichts. */
  readonly beginnt?: string;
}

/** Ein Budget „Sammelt sich an" am Ende eines Monats (im laufenden: heute). */
export interface Sammelbudget {
  readonly id: string;
  readonly name: string;
  /** Nie negativ; was mehr ausgegeben wurde, als da war, steht in `imMinus`. */
  readonly angespart: Cent;
  readonly imMinus: Cent;
  readonly jeMonat: Cent;
  /** Was in diesem Monat ausgegeben wurde; negativ, wenn mehr zurückkam. */
  readonly ausgegeben: Cent;
  readonly beginnt?: string;
}

/** Wofür sich nach den bisherigen Ausgaben ein Budget lohnt. */
export interface Budgetidee {
  readonly kategorieId: string;
  readonly name: string;
  readonly art: Budgetart;
  readonly betrag: Cent;
}

export interface Budgetsstand {
  /** Σ `offen` der monatlichen — dieselbe Zahl wie „Budgets offen" in der Übersicht. */
  readonly offen: Cent;
  /** Σ `angespart`. */
  readonly angespart: Cent;
  readonly monatlich: readonly Monatsbudget[];
  readonly sammelnd: readonly Sammelbudget[];
  /** Das grösste zuerst, ohne die abgelehnten. */
  readonly ideen: readonly Budgetidee[];
}

const beginnt = (b: Budget, monat: string) => (ersterPlanmonat(b) > monat ? { beginnt: ersterPlanmonat(b) } : {});

function monatsbudget(s: Budgetstand, monat: string, namen: ReadonlyMap<string, string>): Monatsbudget {
  return {
    id: s.budget.id,
    name: budgetname(s.budget, namen),
    tiefe: s.tiefe,
    verbraucht: s.verbraucht,
    betrag: s.rahmen,
    offen: Math.max(0, s.rest),
    ...beginnt(s.budget, monat),
  };
}

function sammelbudget(s: Uebertragstand, monat: string): Sammelbudget {
  return {
    id: s.budget.id,
    name: s.name,
    angespart: Math.max(0, s.rest),
    imMinus: Math.max(0, -s.rest),
    jeMonat: s.proMonat,
    ausgegeben: s.monat.verbraucht,
    ...beginnt(s.budget, monat),
  };
}

export interface BudgetsstandDeps extends BudgetsichtDeps {
  readonly umsatzRepo: UmsatzRepository;
  readonly einstellungenRepo: EinstellungenRepository;
}

export async function budgetsstandLaden(deps: BudgetsstandDeps, heute: string): Promise<Budgetsstand> {
  const [sicht, umsaetze, ruecklagen, ohneMonatlich, ohneUebertrag] = await Promise.all([
    budgetsichtLaden(deps),
    deps.umsatzRepo.alle(),
    deps.ruecklagenRepo.alle(),
    ignorierteBudgetvorschlaege(deps.einstellungenRepo),
    ignorierteUebertragvorschlaege(deps.einstellungenRepo),
  ]);
  const monat = monatVon(heute);
  const namen = namenVon(sicht.kategorien);
  const monatlich = budgetstaende(sicht, heute).map((s) => monatsbudget(s, monat, namen));
  const sammelnd = uebertragstaende(sicht, heute).map((s) => sammelbudget(s, monat));
  const { buchungen, kategorien, budgets, vertragsBuchungen: zugeordnet } = sicht;
  const vorschlaege = ausgabenvorschlaegeAus({ buchungen, umsaetze, kategorien, budgets, zugeordnet, ruecklagen }, monat, heute, gebundeneAnteile(sicht));
  const idee = (art: Budgetart) => (v: { kategorieId: string; name: string; vorschlag: Cent }): Budgetidee => ({
    kategorieId: v.kategorieId, name: v.name, art, betrag: v.vorschlag,
  });
  return {
    offen: summe(monatlich, (b) => b.offen),
    angespart: summe(sammelnd, (b) => b.angespart),
    monatlich,
    sammelnd,
    ideen: [
      ...ohneVerworfene(vorschlaege.budgets, ohneMonatlich).map(idee("monatlich")),
      ...ohneVerworfene(vorschlaege.uebertrag, ohneUebertrag).map(idee("uebertrag")),
    ].sort((a, b) => b.betrag - a.betrag),
  };
}

// ── Details: ein Monat, und alle zusammen ────────────────────────────────────────────

export interface Budgetdetails {
  /** „YYYY-MM". */
  readonly monat: string;
  /** Gab es davor schon ein Budget? */
  readonly davor: boolean;
  readonly danach: boolean;
  /** Nur, was es in dem Monat schon gab. */
  readonly monatlich: readonly Monatsbudget[];
  readonly sammelnd: readonly Sammelbudget[];
  /**
   * Alle monatlichen zusammen, sechs Monate bis zum gezeigten; ohne die Monate vor dem ersten
   * Budget. Der letzte ist die Summe von `monatlich`.
   */
  readonly zusammen: readonly { readonly monat: string; readonly verbraucht: Cent; readonly betrag: Cent }[];
}

export async function budgetdetailsLaden(deps: BudgetsichtDeps, monat: string, heute: string): Promise<Budgetdetails> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monat)) throw new Error(`Ungültiger Monat: ${monat}`);
  const sicht = await budgetsichtLaden(deps);
  const dieser = monatVon(heute);
  const am = monat === dieser ? heute : `${monat}-01`;
  const namen = namenVon(sicht.kategorien);
  const { vonMonat, bisMonat } = verlaufsfenster(am, VERLAUF_MONATE);

  const zusammen = new Map<string, { monat: string; verbraucht: Cent; betrag: Cent }>();
  for (const b of sicht.budgets) {
    for (const m of budgetFortschreibung(sicht, b, vonMonat, bisMonat)) {
      if (m.ohnePlan) continue;
      const e = zusammen.get(m.monat) ?? { monat: m.monat, verbraucht: 0, betrag: 0 };
      zusammen.set(m.monat, { monat: m.monat, verbraucht: e.verbraucht + m.verbraucht, betrag: e.betrag + m.verfuegbar });
    }
  }
  const gabEs = (s: { readonly budget: Budget }) => ersterPlanmonat(s.budget) <= monat;
  return {
    monat,
    davor: sicht.budgets.some((b) => ersterPlanmonat(b) < monat),
    danach: monat < dieser,
    monatlich: budgetstaende(sicht, am).filter(gabEs).map((s) => monatsbudget(s, monat, namen)),
    sammelnd: uebertragstaende(sicht, am).filter(gabEs).map((s) => sammelbudget(s, monat)),
    zusammen: [...zusammen.values()].sort((a, b) => a.monat.localeCompare(b.monat)),
  };
}

// ── Das Blatt eines Budgets ──────────────────────────────────────────────────────────

/** So viele der übrigen Buchungen gibt eine Seite höchstens her; so bleibt die Antwort unter der Grenze. */
export const BUDGETSEITE_HOECHSTENS = 12;
/** So viele zum Abhaken stehen auf einmal da; sind sie abgehakt, rücken die nächsten nach. */
export const BUDGET_ANSEHEN_HOECHSTENS = 8;

/** Ein Konto zur Wahl. */
export interface Budgetkonto {
  readonly id: string;
  readonly name: string;
}

/** Ein Monat im Verlauf eines Budgets. */
export interface Budgetverlaufsmonat {
  readonly monat: string;
  /** Die Art, die in diesem Monat galt. */
  readonly art: Budgetart;
  /** Nur im ersten Monat: was da schon angespart war. */
  readonly schonDa?: Cent;
  /** Der Betrag dieses Monats; 0 vor dem Beginn. */
  readonly dazu: Cent;
  readonly ausgegeben: Cent;
  /** Was danach da war; negativ heisst drüber. */
  readonly danach: Cent;
  /** Vor dem Beginn: ausgegeben wurde, geplant war nichts. */
  readonly ohnePlan?: true;
}

export interface Budgetblatt {
  readonly id: string;
  readonly name: string;
  /** Die Art, die gerade gilt; vor dem Beginn die erste. */
  readonly art: Budgetart;
  /** Alle Arten mit dem Monat, ab dem sie gelten, die älteste zuerst; davor galt nichts anderes. */
  readonly arten: readonly Artwechsel[];
  /** Eine Änderung gilt nie vor diesem Monat: gesammelt wird erst ab dem Beginn. */
  readonly nichtVor?: string;
  /** Der Betrag je Monat, der gerade gilt; vor dem Beginn der erste. */
  readonly betrag: Cent;
  /** Ab wann eine Änderung gilt, wenn niemand etwas anderes sagt: ab dem laufenden Monat, nie vor dem Beginn. */
  readonly aenderbarAb: string;
  /** Der erste Monat des Budgets. */
  readonly beginn: string;
  /** Diesen Monat; bei „Sammelt sich an" das Angesparte. Nie negativ. */
  readonly offen: Cent;
  /** Drüber bzw. im Minus, sonst 0. */
  readonly ueber: Cent;
  readonly verbraucht: Cent;
  readonly kontoId?: string;
  /** Die geführten Konten zur Wahl, und das eingetragene, auch wenn es stillgelegt ist. */
  readonly konten: readonly Budgetkonto[];
  /** Was darunter ein eigenes Budget oder eine Rücklage hat und hier deshalb nicht zählt. */
  readonly ohne: readonly string[];
  /** Das Budget darüber: ohne dieses hier zählten seine Buchungen dort. */
  readonly dach?: string;
  /** Alle Beträge mit dem Monat, ab dem sie gelten, der älteste zuerst. */
  readonly betraege: readonly Budgetbetrag[];
  /** Der älteste zuerst, der letzte ist der laufende Monat. */
  readonly verlauf: readonly Budgetverlaufsmonat[];
  /** Buchungen dieses Monats, die noch niemand angesehen hat, neueste zuerst. */
  readonly ansehen: { readonly treffer: number; readonly zeilen: readonly Kurzzeile[] };
  /** Die übrigen dieses Monats: eine Seite davon. */
  readonly uebrige: { readonly treffer: number; readonly ab: number; readonly zeilen: readonly Kurzzeile[] };
}

export interface BudgetblattDeps extends BudgetsichtDeps {
  readonly kontoRepo: ZahlungskontoRepository;
  readonly umsatzRepo: BelegeNachBuchung;
}

/** `null`, wenn es das Budget nicht (mehr) gibt. */
export async function budgetblattLaden(deps: BudgetblattDeps, budgetId: string, seite: Seitenwahl, heute: string): Promise<Budgetblatt | null> {
  seitePruefen(seite, BUDGETSEITE_HOECHSTENS);
  const [sicht, konten] = await Promise.all([budgetsichtLaden(deps), deps.kontoRepo.alle()]);
  const b = sicht.budgets.find((x) => x.id === budgetId);
  if (!b) return null;
  const { kategorien, budgets } = sicht;
  const dieser = monatVon(heute);
  const beginn = ersterPlanmonat(b);
  const aenderbarAb = beginn > dieser ? beginn : dieser;
  const namen = namenVon(kategorien);
  const verlauf = budgetVerlauf(sicht, b, heute, VERLAUF_MONATE);
  // Fehlt nur an einem Budget mit Übertrag, das noch nicht begonnen hat.
  const jetzt = verlauf[verlauf.length - 1];
  const rest = jetzt?.rest ?? 0;
  const dach = elternBudget(b, budgets, kategorien);

  const alle = jetzt ? jeBuchung(budgetBuchungen(sicht, b, jetzt.von, jetzt.bis)) : [];
  const ansehen = alle.filter((z) => z.buchung.zuPruefen);
  const uebrige = alle.filter((z) => !z.buchung.zuPruefen);
  const oben = ansehen.slice(0, BUDGET_ANSEHEN_HOECHSTENS);
  const unten = uebrige.slice(seite.ab, seite.ab + seite.anzahl);
  const belege = belegZuBuchung(await deps.umsatzRepo.zuBuchungen([...oben, ...unten].map((z) => z.buchung.id)));
  // Mit dem Anteil dieses Budgets statt des Betrags der Buchung: die Liste ergibt den Verbrauch.
  const zeile = (z: Getragen): Kurzzeile => ({ ...kurzzeile(z.buchung, belege.get(z.buchung.id), namen), betrag: -z.betrag });

  return {
    id: b.id,
    name: budgetname(b, namen),
    art: artIm(b, aenderbarAb),
    arten: [{ abMonat: beginn, art: b.art }, ...(b.artwechsel ?? [])],
    ...(beginntMitUebertrag(b) ? { nichtVor: beginn } : {}),
    betrag: betragImMonat(b, aenderbarAb),
    aenderbarAb,
    beginn,
    offen: Math.max(0, rest),
    // Vor dem Beginn ist nichts geplant, und was ausgegeben wurde, ist nicht „drüber".
    ueber: beginn > dieser ? 0 : Math.max(0, -rest),
    verbraucht: jetzt?.verbraucht ?? 0,
    ...(b.kontoId ? { kontoId: b.kontoId } : {}),
    konten: konten.filter((k) => istAktiv(k) || k.id === b.kontoId).map((k) => ({ id: k.id, name: k.bezeichnung })),
    ohne: [
      ...kindBudgets(b, budgets, kategorien).map((x) => budgetname(x, namen)),
      ...(herausgerechnet(kategorien, budgets, sicht.ruecklagen ?? [], heute).ausBudget.get(b.id) ?? []).map((r) => r.bezeichnung),
    ],
    ...(dach ? { dach: budgetname(dach, namen) } : {}),
    betraege: b.betraege,
    verlauf: verlauf.map((m) => ({
      monat: m.monat,
      art: artIm(b, m.monat),
      ...(b.anfangsbestand && m.monat === monatVon(b.start) && m.uebertrag > 0 ? { schonDa: m.uebertrag } : {}),
      dazu: m.zufuehrung,
      ausgegeben: m.verbraucht,
      danach: m.rest,
      ...(m.ohnePlan ? { ohnePlan: true as const } : {}),
    })),
    ansehen: { treffer: ansehen.length, zeilen: oben.map(zeile) },
    uebrige: { treffer: uebrige.length, ab: seite.ab, zeilen: unten.map(zeile) },
  };
}

interface Getragen {
  readonly buchung: IstBuchung;
  /** Was die Buchung hier verbraucht; negativ bei einer Erstattung. */
  readonly betrag: Cent;
}

/** Eine Zeile je Buchung, neueste zuerst: zwei Teile derselben Buchung können im selben Budget liegen. */
function jeBuchung(posten: readonly Verbrauchsposten[]): Getragen[] {
  const je = new Map<string, Getragen>();
  for (const p of posten) je.set(p.buchung.id, { buchung: p.buchung, betrag: (je.get(p.buchung.id)?.betrag ?? 0) + p.betrag });
  return [...je.values()].reverse();
}

// ── Ein neues Budget: was die App dazu schon weiss ───────────────────────────────────

/** Warum an einer Kategorie kein neues Budget hängen kann. */
export type Budgethindernis =
  | { readonly art: "budget" }
  | { readonly art: "ruecklage"; readonly name: string }
  /** Dort geht kein Geld weg, das ein Budget messen könnte. */
  | { readonly art: "keineAusgabe" };

/** Eine Kategorie im Formular; `name` ist eindeutig, bei Gleichnamigen mit der Kategorie darüber. */
export interface Budgetkategorie {
  readonly id: string;
  readonly name: string;
  readonly hindernis?: Budgethindernis;
}

export interface Budgetwahl {
  readonly konten: readonly Budgetkonto[];
  /** Das Konto, von dem im letzten Jahr am häufigsten bezahlt wurde; ohne Buchungen das erste für den Alltag. */
  readonly kontoId?: string;
  readonly kategorien: readonly Budgetkategorie[];
}

const vorEinemJahr = (heute: string) => toIso(addMonate(parseIso(heute), -12));

/** Zwei Namen meinen dieselbe Kategorie, gleich wie sie gross geschrieben sind. */
export const namensschluessel = (name: string) => name.trim().toLocaleLowerCase("de");

export async function budgetwahlLaden(deps: BudgetsichtDeps & { readonly kontoRepo: ZahlungskontoRepository }, heute: string): Promise<Budgetwahl> {
  const [sicht, alleKonten, ruecklagen] = await Promise.all([budgetsichtLaden(deps), deps.kontoRepo.alle(), deps.ruecklagenRepo.alle()]);
  const { kategorien } = sicht;
  const konten = alleKonten.filter(istAktiv);
  const kontoId =
    ueblichesKonto(sicht.buchungen, (b) => !sicht.vertragsBuchungen.has(b.id), new Set(konten.map((k) => k.id)), vorEinemJahr(heute)) ??
    (konten.find(istLiquide) ?? konten[0])?.id;

  const mitBudget = new Set(sicht.budgets.map((b) => b.kategorieId));
  const mitRuecklage = new Map(ruecklagen.flatMap((r) => (r.kategorieId ? [[r.kategorieId, r.bezeichnung] as const] : [])));
  const hindernis = (k: Kategorie): Budgethindernis | undefined => {
    if (mitBudget.has(k.id)) return { art: "budget" };
    const name = mitRuecklage.get(k.id);
    if (name !== undefined) return { art: "ruecklage", name };
    return k.defaultCharakter === "Aufwand" ? undefined : { art: "keineAusgabe" };
  };
  const namen = namenVon(kategorien);
  const wieOft = new Map<string, number>();
  for (const k of kategorien) wieOft.set(namensschluessel(k.name), (wieOft.get(namensschluessel(k.name)) ?? 0) + 1);
  return {
    konten: konten.map((k) => ({ id: k.id, name: k.bezeichnung })),
    ...(kontoId ? { kontoId } : {}),
    kategorien: kategorien.map((k) => {
      const oben = k.elternId && namen.get(k.elternId);
      const h = hindernis(k);
      return { id: k.id, name: oben && wieOft.get(namensschluessel(k.name))! > 1 ? `${k.name} (${oben})` : k.name, ...(h ? { hindernis: h } : {}) };
    }),
  };
}

/** Was sich aus den bisherigen Ausgaben einer Kategorie für ein Budget annehmen lässt. */
export interface Budgetannahme {
  /** Der Schnitt der letzten Monate, gerundet, mit der Art, die zur Verteilung passt; fehlt, wenn es zu wenig gibt. */
  readonly schnitt?: { readonly art: Budgetart; readonly betrag: Cent };
  /** Von wo diese Kategorie im letzten Jahr am häufigsten bezahlt wurde. */
  readonly kontoId?: string;
  /** Das Budget darüber: es zählt diese Ausgaben danach nicht mehr mit. */
  readonly dach?: string;
}

export async function budgetannahmeLaden(
  deps: BudgetsichtDeps & { readonly kontoRepo: ZahlungskontoRepository; readonly umsatzRepo: UmsatzRepository },
  kategorieId: string,
  heute: string,
): Promise<Budgetannahme> {
  const [sicht, umsaetze, konten] = await Promise.all([budgetsichtLaden(deps), deps.umsatzRepo.alle(), deps.kontoRepo.alle()]);
  const { buchungen, kategorien } = sicht;
  if (!kategorien.some((k) => k.id === kategorieId)) return {};
  // Das Budget, als hinge es schon da: nur so ist, was gezählt wird, dasselbe wie danach.
  const neu: Budget = { id: "", kategorieId, betraege: [], art: "monatlich", start: heute };
  const alle = [...sicht.budgets, neu];
  const zaehlend = budgetKategorien(neu, alle, kategorien);
  const vertraglich = vertraglichGebunden({ buchungen, umsaetze, zugeordnet: sicht.vertragsBuchungen }, heute);
  const v = ausgabenvorschlagFuer(
    kategorieId, zaehlend, buchungen, kategorien, monatVon(heute), vertraglich, gebundeneAnteile(sicht, { ohneUebertrag: true }),
  );
  const kontoId = ueblichesKonto(
    buchungen,
    (b) => !vertraglich.has(b.id) && kategorieAnteile(b).some((a) => a.kategorieId !== undefined && zaehlend.has(a.kategorieId)),
    new Set(konten.filter(istAktiv).map((k) => k.id)),
    vorEinemJahr(heute),
  );
  const dach = elternBudget(neu, alle, kategorien);
  return {
    ...(v ? { schnitt: { art: v.art, betrag: v.vorschlag } } : {}),
    ...(kontoId ? { kontoId } : {}),
    ...(dach ? { dach: budgetname(dach, namenVon(kategorien)) } : {}),
  };
}
