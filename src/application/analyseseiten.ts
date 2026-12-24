// Die Seiten der Analyse in der neuen Oberfläche: was ein Monat je Kategorie gekostet hat, eine
// Kategorie, und wie die Monate davor ausgingen. Der Blick nach vorn steht in
// `geldwochensicht.ts` und `monatsplan.ts`.
//
// **Zwei Fragen, zwei Wörter.** „Ausgegeben" ist, was gebucht ist: je Kategorie, auch Verträge,
// jede Zahlung in ihrem Monat. „Gekostet" ist die Ergebnisrechnung: ein Jahresbeitrag auf seine
// Monate verteilt, Rücklagen mit dem, was zurückgelegt wurde. Nur daraus ergibt sich „übrig", und
// es ist dieselbe Zahl wie unter „Übrig geblieben" in der Übersicht. Hiesse beides „ausgegeben",
// stünden für denselben Monat zwei Beträge unter einem Namen.
//
// **Der laufende Monat steht nicht im Verlauf.** Die Übersicht rechnet ihn nach Fälligkeit
// (`monatsplan`), diese Rechnung nach Monatsanteilen: es wären zwei „übrig" für einen Monat, und
// halb gebucht sähe er neben den ganzen aus wie ein schlechter.
//
// **Liegt direkt in `src/application/`** aus demselben Grund wie `analysesichten.ts`.

import {
  addMonate,
  ausgabenposten,
  ausgabenreihen,
  einordnen,
  einordnungskontext,
  ersterVollerMonat,
  fruehesterMonat,
  hatGeschichte,
  istDerArt,
  monatsErgebnis,
  monatsKosten,
  parseIso,
  ruecklagenrateFehlt,
  toIso,
  ungeplantNachKategorie,
  PLANUNGSZEILEN,
  type Cent,
  type IstBuchung,
  type Planungsart,
} from "../core";
import { belegZuBuchung } from "./buchung/belegZuBuchung";
import { kurzzeile, type Kurzzeile } from "./buchung/kurzzeile";
import { budgethindernis } from "./budgets/budgetseiten";
import { freibestandLaden, type FreiJeKontoDeps } from "./freiJeKonto";
import { ergebnisbestandLaden, type MonatsplanDeps } from "./monatsplan";
import type { BelegeNachBuchung, KategorieRepository, LedgerPort } from "./ports";
import { seitePruefen, type Seitenwahl } from "./seitenwahl";

/** So viele Monate vor dem gezeigten bilden den Schnitt; mit ihm sind es sechs Säulen. */
const VERGLEICHSMONATE = 5;

const monatVon = (iso: string) => iso.slice(0, 7);
const versetzt = (monat: string, um: number) => monatVon(toIso({ ...addMonate(parseIso(`${monat}-01`), um), d: 1 }));
const summe = (werte: readonly Cent[]): Cent => werte.reduce((s, w) => s + w, 0);
const mittel = (werte: readonly Cent[]): Cent => (werte.length > 0 ? Math.round(summe(werte) / werte.length) || 0 : 0);

// ── Ausgaben: ein Monat je Kategorie ─────────────────────────────────────────────────

/** Ein Betrag gegen den Schnitt der Monate davor; positiv ist ausgegeben. */
export interface Ausgabenvergleich {
  readonly betrag: Cent;
  readonly schnitt: Cent;
}

export interface Ausgabenzeile extends Ausgabenvergleich {
  /** `null`: ohne Kategorie, `name` ist dann leer. */
  readonly kategorieId: string | null;
  readonly name: string;
}

interface Monatsrahmen {
  /** „YYYY-MM". */
  readonly monat: string;
  readonly laufend: boolean;
  /** Über so viele Monate davor geht der Schnitt; 0 heisst, es gibt noch keinen. */
  readonly vergleich: number;
}

export interface Ausgabenmonat extends Monatsrahmen {
  /** Gibt es davor schon Buchungen? */
  readonly davor: boolean;
  /** Σ der Zeilen: alles Ausgegebene des Monats. */
  readonly gesamt: Ausgabenvergleich;
  /** Je oberster Kategorie, das meiste zuerst; auch, wofür diesmal nichts ausgegeben wurde. */
  readonly zeilen: readonly Ausgabenzeile[];
}

export interface AusgabenDeps {
  readonly ledger: LedgerPort;
  readonly kategorieRepo: KategorieRepository;
}

/** Bis heute: eine Buchung mit einem Tag danach ist noch nicht passiert, wie in der Übersicht. */
async function ausgabenbestand(deps: AusgabenDeps, heute: string) {
  const [alle, kategorien] = await Promise.all([deps.ledger.alle(), deps.kategorieRepo.alle()]);
  return { buchungen: alle.filter((b) => b.datum <= heute), kategorien };
}

/** Der gezeigte Monat und davor die, mit denen er sich vergleichen lässt: nur ganz erfasste. */
function fenster(buchungen: readonly IstBuchung[], monat: string, heute: string): Monatsrahmen & { readonly monate: readonly string[] } {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monat)) throw new Error(`Ungültiger Monat: ${monat}`);
  const erster = ersterVollerMonat(buchungen);
  const davor = Array.from({ length: VERGLEICHSMONATE }, (_, i) => versetzt(monat, i - VERGLEICHSMONATE)).filter((m) => erster && m >= monatVon(erster));
  return { monat, laufend: monat === monatVon(heute), vergleich: davor.length, monate: [...davor, monat] };
}

const vergleich = (werte: readonly Cent[]): Ausgabenvergleich => ({ betrag: werte[werte.length - 1], schnitt: mittel(werte.slice(0, -1)) });

const nachGroesse = (a: Ausgabenzeile, b: Ausgabenzeile) => b.betrag - a.betrag || b.schnitt - a.schnitt || a.name.localeCompare(b.name);

export async function ausgabenmonatLaden(deps: AusgabenDeps, monat: string, heute: string): Promise<Ausgabenmonat> {
  const { buchungen, kategorien } = await ausgabenbestand(deps, heute);
  const { monate, ...rahmen } = fenster(buchungen, monat, heute);
  const reihen = ausgabenreihen(buchungen, kategorien, monate);
  const namen = new Map(kategorien.map((k) => [k.id, k.name]));
  const erste = fruehesterMonat(buchungen);
  return {
    ...rahmen,
    davor: erste !== undefined && monatVon(erste) < monat,
    gesamt: vergleich(monate.map((_, i) => summe(reihen.map((r) => r.monate[i])))),
    zeilen: reihen
      .map((r): Ausgabenzeile => ({ kategorieId: r.kategorieId, name: (r.kategorieId && namen.get(r.kategorieId)) || "", ...vergleich(r.monate) }))
      .filter((z) => z.betrag !== 0 || z.schnitt !== 0)
      .sort(nachGroesse),
  };
}

// ── Eine Kategorie ───────────────────────────────────────────────────────────────────

/** So viele Buchungen gibt eine Seite höchstens her. */
export const AUSGABENSEITE_HOECHSTENS = 20;

export interface Unterkategorie extends Ausgabenzeile {
  readonly kategorieId: string;
  /** Direkt auf der Kategorie gebucht, die das Blatt zeigt: darunter gibt es nichts zu öffnen. */
  readonly direkt?: true;
}

/** Eine Kategorie samt allem darunter. */
export interface Ausgabenblatt extends Monatsrahmen, Ausgabenvergleich {
  readonly name: string;
  /** Die Monate des Schnitts und zuletzt der gezeigte. */
  readonly verlauf: readonly { readonly monat: string; readonly betrag: Cent }[];
  /** Ihre Summe ist `betrag`. Leer, wenn es darunter nichts aufzuteilen gibt. */
  readonly unter: readonly Unterkategorie[];
  /** Die Buchungen des Monats, neueste zuerst; ihre Summe ist `betrag`. */
  readonly treffer: number;
  readonly zeilen: readonly Kurzzeile[];
}

/** `kategorieId` `null` zeigt, was keine Kategorie hat. `null` zurück: die Kategorie gibt es nicht mehr. */
export async function ausgabenblattLaden(
  deps: AusgabenDeps & { readonly umsatzRepo: BelegeNachBuchung },
  kategorieId: string | null,
  monat: string,
  seite: Seitenwahl,
  heute: string,
): Promise<Ausgabenblatt | null> {
  seitePruefen(seite, AUSGABENSEITE_HOECHSTENS);
  const { buchungen, kategorien } = await ausgabenbestand(deps, heute);
  const namen = new Map(kategorien.map((k) => [k.id, k.name]));
  if (kategorieId !== null && !namen.has(kategorieId)) return null;
  const { monate, ...rahmen } = fenster(buchungen, monat, heute);
  const reihen = ausgabenreihen(buchungen, kategorien, monate, kategorieId);
  const jeMonat = monate.map((_, i) => summe(reihen.map((r) => r.monate[i])));
  const unter = reihen
    .flatMap((r): Unterkategorie[] =>
      r.kategorieId === null ? [] : [{ kategorieId: r.kategorieId, name: namen.get(r.kategorieId) ?? "", ...vergleich(r.monate), ...(r.kategorieId === kategorieId ? { direkt: true as const } : {}) }],
    )
    .filter((z) => z.betrag !== 0 || z.schnitt !== 0)
    .sort(nachGroesse);
  const posten = ausgabenposten(buchungen, kategorien, monat, kategorieId);
  const gezeigt = posten.slice(seite.ab, seite.ab + seite.anzahl);
  const belege = belegZuBuchung(await deps.umsatzRepo.zuBuchungen(gezeigt.map((p) => p.buchung.id)));
  return {
    ...rahmen,
    ...vergleich(jeMonat),
    name: (kategorieId && namen.get(kategorieId)) || "",
    verlauf: monate.map((m, i) => ({ monat: m, betrag: jeMonat[i] })),
    // Eine einzige wiederholte nur die Zahl darüber.
    unter: unter.length > 1 ? unter : [],
    treffer: posten.length,
    // Mit dem Teil, der hierher gehört, statt des Betrags der Buchung: die Liste ergibt die Summe.
    zeilen: gezeigt.map((p) => ({ ...kurzzeile(p.buchung, belege.get(p.buchung.id), namen), betrag: -p.betrag || 0 })),
  };
}

// ── Ohne Budget ──────────────────────────────────────────────────────────────────────

/** Eine Kategorie mit dem, was darin weder ein Vertrag noch ein Budget noch eine Rücklage trägt. */
interface Ungeplantes {
  /** `null`: ohne Kategorie, `name` ist dann leer. */
  readonly kategorieId: string | null;
  readonly name: string;
  /** Positiv ist ausgegeben. */
  readonly betrag: Cent;
  /** Etwas davon könnte aus einer von mehreren Rücklagen kommen; gewählt wird an der Buchung. */
  readonly wartet?: true;
}

export interface OhneBudget {
  readonly monat: string;
  /** Σ der Zeilen; für einen abgeschlossenen Monat dieselbe Zahl wie „Ungeplant" im Verlauf. */
  readonly betrag: Cent;
  /** Das meiste zuerst. */
  readonly zeilen: readonly Ungeplantes[];
}

/** Aus der Einordnung wie jede andere Rechnung; eine Buchung mit einem Tag nach heute zählt noch nicht. */
async function ungeplantes(deps: FreiJeKontoDeps, monat: string, heute: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monat)) throw new Error(`Ungültiger Monat: ${monat}`);
  const bestand = await freibestandLaden(deps);
  const imMonat = bestand.buchungen.filter((b) => b.datum.slice(0, 7) === monat && b.datum <= heute);
  const einordnungen = einordnen(imMonat, einordnungskontext({ ...bestand, ...bestand.ruecklagenbestand }));
  return { bestand, je: ungeplantNachKategorie(einordnungen, bestand.kategorien, `${monat}-01`, `${monat}-01`) };
}

const wartet = (u: { readonly wartend: number } | undefined) => (u && u.wartend > 0 ? { wartet: true as const } : {});

export async function ohneBudgetLaden(deps: FreiJeKontoDeps, monat: string, heute: string): Promise<OhneBudget> {
  const { je } = await ungeplantes(deps, monat, heute);
  return {
    monat,
    betrag: summe(je.map((u) => u.summe)),
    zeilen: je.map((u) => ({ kategorieId: u.kategorieId ?? null, name: u.kategorieId ? u.name : "", betrag: u.summe, ...wartet(u) })),
  };
}

export interface OhneBudgetBlatt extends Ungeplantes {
  /** An dieser Kategorie kann ein neues Budget hängen. */
  readonly budgetMoeglich: boolean;
  readonly treffer: number;
  /** Neueste zuerst, mit dem Teil, der hierher gehört: die Liste ergibt die Summe. */
  readonly zeilen: readonly Kurzzeile[];
}

/** Die Buchungen dahinter, eine Seite. `null`: die Kategorie gibt es nicht mehr. */
export async function ohneBudgetBlattLaden(
  deps: FreiJeKontoDeps & { readonly umsatzRepo: BelegeNachBuchung },
  kategorieId: string | null,
  monat: string,
  seite: Seitenwahl,
  heute: string,
): Promise<OhneBudgetBlatt | null> {
  seitePruefen(seite, AUSGABENSEITE_HOECHSTENS);
  const { bestand, je } = await ungeplantes(deps, monat, heute);
  const kategorie = bestand.kategorien.find((k) => k.id === kategorieId);
  if (kategorieId !== null && !kategorie) return null;
  const u = je.find((x) => (x.kategorieId ?? null) === kategorieId);
  // Zwei Teile derselben Buchung in einer Kategorie sind eine Zeile.
  const jeBuchung = new Map<string, { readonly buchung: IstBuchung; readonly betrag: Cent }>();
  for (const { buchung, betrag } of u?.anteile ?? []) jeBuchung.set(buchung.id, { buchung, betrag: betrag + (jeBuchung.get(buchung.id)?.betrag ?? 0) });
  const alle = [...jeBuchung.values()];
  const gezeigt = alle.slice(seite.ab, seite.ab + seite.anzahl);
  const belege = belegZuBuchung(await deps.umsatzRepo.zuBuchungen(gezeigt.map((p) => p.buchung.id)));
  const namen = new Map(bestand.kategorien.map((k) => [k.id, k.name]));
  return {
    kategorieId,
    name: kategorie?.name ?? "",
    betrag: u?.summe ?? 0,
    ...wartet(u),
    budgetMoeglich: !!kategorie && !budgethindernis(bestand.budgets, bestand.ruecklagenbestand.ruecklagen)(kategorie),
    treffer: alle.length,
    zeilen: gezeigt.map((p) => ({ ...kurzzeile(p.buchung, belege.get(p.buchung.id), namen), betrag: p.betrag })),
  };
}

// ── Verlauf: was die Monate gekostet haben ───────────────────────────────────────────

/** Sechs oder zwölf Monate, oder alles nach Kalenderjahren. */
export const VERLAUFSSPANNEN = ["6", "12", "jahre"] as const;
export type Verlaufsspanne = (typeof VERLAUFSSPANNEN)[number];

export type Verlaufsart = Exclude<Planungsart, "einnahmen">;

/** `uebrig` ist `eingenommen` minus `gekostet`, und das ist die Summe von `kosten`. */
export interface Verlaufswerte {
  readonly eingenommen: Cent;
  readonly gekostet: Cent;
  readonly uebrig: Cent;
}

/** Ein Monat, oder ein Kalenderjahr als Summe seiner Monate. */
export interface Verlaufsabschnitt extends Verlaufswerte {
  /** „YYYY-MM" bzw. „YYYY". */
  readonly id: string;
  /** Der erste und der letzte Monat darin. */
  readonly von: string;
  readonly bis: string;
  /** Woraus die Kosten bestehen, ohne die leeren; `mitTilgung`: ein Teil davon tilgt eine Schuld. */
  readonly kosten: readonly { readonly art: Verlaufsart; readonly betrag: Cent; readonly mitTilgung?: true }[];
}

export interface Ausgabenverlauf {
  readonly spanne: Verlaufsspanne;
  /** Der älteste zuerst; leer vor dem ersten ganzen Monat. */
  readonly abschnitte: readonly Verlaufsabschnitt[];
  /** Je Monat, über alle gezeigten; so viele waren es. */
  readonly schnitt: Verlaufswerte;
  readonly monate: number;
  /** Einem der Monate fehlt, was für eine abgeschlossene Rücklage zurückgelegt wurde. */
  readonly ratenFehlen: boolean;
}

export async function verlaufLaden(deps: MonatsplanDeps, spanne: Verlaufsspanne, heute: string): Promise<Ausgabenverlauf> {
  if (!VERLAUFSSPANNEN.includes(spanne)) throw new Error(`Unbekannte Spanne: ${String(spanne)}`);
  const { basis, bestand } = await ergebnisbestandLaden(deps, heute);
  const letzter = versetzt(monatVon(heute), -1);
  const erster = monatVon(ersterVollerMonat(bestand.buchungen) ?? heute);
  const fruehester = spanne === "jahre" ? erster : [erster, versetzt(letzter, 1 - Number(spanne))].sort()[1];
  const monate: string[] = [];
  for (let m = fruehester; m <= letzter; m = versetzt(m, 1)) monate.push(m);

  const ergebnisse = new Map(monate.map((m) => [m, monatsErgebnis(basis, `${m}-01`)]));
  const abschnitt = (id: string, teile: readonly string[]): Verlaufsabschnitt => {
    const e = teile.map((m) => ergebnisse.get(m)!);
    return {
      id,
      von: teile[0],
      bis: teile[teile.length - 1],
      eingenommen: summe(e.map((x) => istDerArt(x, "einnahmen"))),
      gekostet: summe(e.map(monatsKosten)),
      uebrig: summe(e.map((x) => x.ergebnis.ist ?? 0)),
      kosten: PLANUNGSZEILEN.flatMap((art) => {
        const betrag = art === "einnahmen" ? 0 : -summe(e.map((x) => istDerArt(x, art)));
        if (art === "einnahmen" || betrag === 0) return [];
        const mitTilgung = art === "vertraege" && e.some((x) => x.zeilen.some((z) => z.id === "tilgung" && z.ist));
        return [{ art, betrag, ...(mitTilgung ? { mitTilgung: true as const } : {}) }];
      }),
    };
  };
  const schluessel = spanne === "jahre" ? (m: string) => m.slice(0, 4) : (m: string) => m;
  const abschnitte = [...new Set(monate.map(schluessel))].map((id) => abschnitt(id, monate.filter((m) => schluessel(m) === id)));

  // Ohne Geschichte ist nicht bekannt, was vor dem Ausbuchen zurückgelegt wurde (`analyseLaden`).
  const ohneGeschichte = bestand.ruecklagenbestand.ausbuchungen.filter((a) => !hatGeschichte(a)).map((a) => a.datum);
  const alle = [...ergebnisse.values()];
  const eingenommen = mittel(alle.map((x) => istDerArt(x, "einnahmen")));
  const gekostet = mittel(alle.map(monatsKosten));
  return {
    spanne,
    abschnitte,
    // Aus den beiden gerundeten, damit die drei Zahlen nebeneinander aufgehen.
    schnitt: { eingenommen, gekostet, uebrig: eingenommen - gekostet },
    monate: monate.length,
    ratenFehlen: monate.some((m) => ruecklagenrateFehlt(m, ohneGeschichte)),
  };
}
