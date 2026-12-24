// Eine Buchung mit dem, was dazugehört — das Blatt der neuen Oberfläche, nur zum Lesen.
//
// Neben `buchungsdetailLaden` und nicht statt dessen: jener trägt die Auswahlen der alten
// Maske (Konten, Kategorienbaum, Verträge), den Dublettenverdacht und den Beleg. Hier steht
// nur, was das Blatt zeigt.
//
// **Liegt direkt in `src/application/`**, weil Konto, Budget und Vertrag zusammenkommen.

import { addTage, artIm, budgetBuchungen, budgetStand, parseIso, toIso, type Budget, type Cent, type IstBuchung, type Zustaendigkeitssicht } from "../core";
import { belegZuBuchung } from "./buchung/belegZuBuchung";
import { kurzzeile, type Kurzzeile } from "./buchung/kurzzeile";
import { budgetsichtLaden, budgetstaende, uebertragstaende, type BudgetsichtDeps } from "./budgets/budgetsichten";
import { buchungsverdacht } from "./buchungsdetail";
import { freigegebenePaare } from "./dubletten/dublettensicht";
import { budgetname } from "./kontobelegung";
import type {
  BelegeImUmfeld,
  BelegeNachBuchung,
  BuchungenNachEmpfaenger,
  BuchungenNachId,
  BuchungenVorhanden,
  DublettenfreigabeRepository,
  VertragRepository,
  ZahlungskontoRepository,
  ZuordnungenNachBuchung,
} from "./ports";

/** So viele weitere Buchungen vom selben Empfänger stehen auf dem Blatt. */
export const WEITERE_HOECHSTENS = 5;

export interface Blattbudget {
  readonly id: string;
  readonly name: string;
  readonly art: Budget["art"];
  /**
   * Was HEUTE noch da ist, nie negativ — auch auf dem Blatt einer alten Buchung, damit hier
   * dieselbe Zahl steht wie in Übersicht und Budgets. Mit Übertrag: das Angesparte.
   */
  readonly offen: Cent;
}

export interface Buchungsblatt extends Kurzzeile {
  readonly kontoId: string;
  readonly kontoName: string;
  /** Fürs Ändern der Kategorie; fehlt, wenn es keine gibt. */
  readonly kategorieId?: string;
  /** Nur bei einer aufgeteilten Buchung: die Teile. */
  readonly teile?: readonly { readonly kategorie: string | null; readonly betrag: Cent; readonly notiz?: string }[];
  /** Nur bei einer Umbuchung: das andere Konto. */
  readonly gegenkonto?: { readonly id: string; readonly name: string };
  /**
   * Wogegen die Buchung zählt: keines (Einnahme, Umbuchung, Vertrag, ungeplant oder aus einer
   * Rücklage bezahlt), sonst eines — bei einer aufgeteilten auch mehrere.
   */
  readonly budgets: readonly Blattbudget[];
  readonly vertrag?: { readonly id: string; readonly name: string };
  /** Vielleicht steht dieselbe Zahlung noch einmal da; den Vergleich holt `dublettenvergleich`. */
  readonly doppelt?: true;
  /**
   * Nur bei einer Ausgabe, die noch niemand angesehen hat: die Kategorien, für die es ein
   * monatliches Budget gibt, in deren Reihenfolge. Dorthin geht das meiste; das Blatt schlägt
   * sie vor. Von hier und nicht aus einem eigenen Aufruf, weil das Blatt auch bei den Rücklagen
   * aufgeht, und die kennen keine Budgets.
   */
  readonly geplanteKategorien?: readonly string[];
  /**
   * Die jüngsten anderen Buchungen mit demselben Empfänger im Beleg, über alle Konten. Leer
   * auch bei einer Buchung von Hand: sie hat keinen Beleg und damit keinen Empfänger.
   */
  readonly weitere: readonly Kurzzeile[];
}

export interface BuchungsblattDeps extends BudgetsichtDeps {
  readonly ledger: BudgetsichtDeps["ledger"] & BuchungenNachId & BuchungenNachEmpfaenger & BuchungenVorhanden;
  readonly zuordnungRepo: BudgetsichtDeps["zuordnungRepo"] & ZuordnungenNachBuchung;
  readonly umsatzRepo: BelegeNachBuchung & BelegeImUmfeld;
  readonly freigabeRepo: DublettenfreigabeRepository;
  readonly vertragRepo: VertragRepository;
  readonly kontoRepo: ZahlungskontoRepository;
}

/** `null`, wenn es die Buchung nicht (mehr) gibt. */
export async function buchungsblattLaden(deps: BuchungsblattDeps, istId: string, heute: string): Promise<Buchungsblatt | null> {
  const [[buchung], belege, zuordnungen, konten, kategorien, vertraege] = await Promise.all([
    deps.ledger.nachIds([istId]),
    deps.umsatzRepo.zuBuchungen([istId]),
    deps.zuordnungRepo.zuBuchungen([istId]),
    deps.kontoRepo.alle(),
    deps.kategorieRepo.alle(),
    deps.vertragRepo.alle(),
  ]);
  if (!buchung) return null;
  const vertragId = zuordnungen.find((z) => z.istbuchungId === istId)?.vertragId;
  const vertrag = vertragId ? vertraege.find((v) => v.id === vertragId) : undefined;
  const beleg = belegZuBuchung(belege).get(istId);
  // Nur Ausgaben ohne Vertrag zählen gegen ein Budget (`zustaendigkeit.ts`); für alles andere
  // muss der Bestand nicht gelesen werden, ausser das Blatt fragt noch nach der Kategorie.
  const zaehlt = buchung.charakter === "Aufwand";
  const fragt = !!buchung.zuPruefen && buchung.betrag < 0 && !buchung.gegenkontoId && !buchung.aufteilungen?.length;
  const [sicht, andere, doppelt] = await Promise.all([
    (zaehlt || fragt) && !vertragId ? budgetsichtLaden(deps) : null,
    beleg?.gegenpartei ? deps.ledger.vomEmpfaenger(beleg.gegenpartei, istId, WEITERE_HOECHSTENS) : [],
    beleg ? istDoppelt(deps, istId) : false,
  ]);
  const andereBelege = belegZuBuchung(await deps.umsatzRepo.zuBuchungen(andere.map((b) => b.id)));

  const kategorieNamen = new Map(kategorien.map((k) => [k.id, k.name]));
  const kontoName = (id: string) => konten.find((k) => k.id === id)?.bezeichnung ?? "";
  return {
    ...kurzzeile(buchung, beleg, kategorieNamen),
    kontoId: buchung.kontoId,
    kontoName: kontoName(buchung.kontoId),
    ...(buchung.kategorieId ? { kategorieId: buchung.kategorieId } : {}),
    ...(buchung.aufteilungen?.length
      ? { teile: buchung.aufteilungen.map((a) => ({ kategorie: kategorieNamen.get(a.kategorieId) ?? null, betrag: a.betrag, ...(a.notiz ? { notiz: a.notiz } : {}) })) }
      : {}),
    ...(buchung.gegenkontoId ? { gegenkonto: { id: buchung.gegenkontoId, name: kontoName(buchung.gegenkontoId) } } : {}),
    budgets: sicht && zaehlt ? budgetsZu(sicht, buchung, kategorieNamen, heute) : [],
    ...(vertrag ? { vertrag: { id: vertrag.id, name: vertrag.anbieter } } : {}),
    ...(doppelt ? { doppelt: true as const } : {}),
    ...(sicht && fragt ? { geplanteKategorien: budgetstaende(sicht, heute).map((s) => s.budget.kategorieId) } : {}),
    weitere: andere.map((b) => kurzzeile(b, andereBelege.get(b.id), kategorieNamen)),
  };
}

/** Dasselbe Urteil wie im Kontoauszug und in „Zu erledigen". */
async function istDoppelt(deps: BuchungsblattDeps, istId: string): Promise<boolean> {
  const [umfeld, freigaben] = await Promise.all([deps.umsatzRepo.umfeldDerBuchungen([istId]), deps.freigabeRepo.alle()]);
  return !!(await buchungsverdacht(deps, istId, umfeld, freigegebenePaare(freigaben)))?.zwillingIstId;
}

/** Die Budgets, die einen Anteil der Buchung tragen — dieselbe Auswahl wie hinter ihrem Verbrauch. */
function budgetsZu(sicht: Zustaendigkeitssicht, b: IstBuchung, kategorieNamen: ReadonlyMap<string, string>, heute: string): Blattbudget[] {
  const danach = toIso(addTage(parseIso(b.datum), 1));
  return sicht.budgets
    .filter((x) => budgetBuchungen(sicht, x, b.datum, danach).some((p) => p.buchung.id === b.id))
    .map((x) => ({
      id: x.id,
      name: budgetname(x, kategorieNamen),
      art: artIm(x, heute.slice(0, 7)),
      offen: Math.max(
        0,
        artIm(x, heute.slice(0, 7)) === "uebertrag"
          ? uebertragstaende(sicht, heute).find((s) => s.budget.id === x.id)?.rest ?? 0
          : budgetStand(sicht, x, heute).rest,
      ),
    }));
}
