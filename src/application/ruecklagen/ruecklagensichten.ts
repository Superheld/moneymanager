// Rücklagen-Sicht — die Rücklagen samt Deckungsrechnung.
//
// Die Deckung ist der Grund, warum das hier steht und nicht im Screen: `ruecklagenDeckung`
// vergleicht den bis heute angesparten Bedarf mit dem, was auf den Konten liegt, und
// braucht dafür die realen Kontostände über den ganzen Buchungsbestand. Drei Auswahlen
// über zwei Aggregate — genau die Sorte Rechnung, die in einer Oberfläche irgendwann
// leicht anders noch einmal auftaucht.

import {
  kategorieUnterbaum,
  ruecklagenKonten,
  realerKontostand,
  ruecklagenDeckung,
  ruecklagenfluss,
  zielwertGesamt,
  zyklusSoll,
  zyklusUngedeckt,
  hatGeschichte,
  istAltbestand,
  ruecklagenEntnahmenAus,
  monatsRuecklageIm,
  ruecklagengruppe,
  ruecklagenstand,
  wertverlustNeben,
  wertverlustplan,
  type Wertverlust,
  abschliessen,
  abschlussstaende,
  type Abschlussstand,
  type Ruecklagenentnahme,
  type Zustaendigkeitssicht,
  type Ruecklagengruppe,
  type Cent,
  type IstBuchung,
  type Kategorie,
  type Ruecklage,
  type RuecklagenDeckung,
  type Zahlungskonto,
} from "../../core";
import type {
  LedgerPort,
  RuecklagenAusbuchung,
  RuecklagenRepository,
  UmsatzRepository,
  VertragRepository,
  ZahlungskontoRepository,
  ZahlungsregelRepository,
} from "../ports";
import { spurenAus } from "../buchung/zahlungsspuren";
import { belegZuBuchung } from "../buchung/belegZuBuchung";
import { buchungsname } from "../buchung/buchungszeile";
import type { Umsatz } from "../import/umsatz";
import { anspruchsbestandLaden, uebertragAnspruecheAus, type BudgetanspruchDeps } from "../kontobelegung";
import { suchtreffer } from "./suchtreffer";
import { wartendeZuordnungen, type WartendeZuordnung } from "./wartendeZuordnungen";

/**
 * Die Budget-Seite gehört dazu, weil der Anspruch einer Rücklage um das sinkt, was sie über
 * ihre Kategorie gefunden hat — und das entscheidet dieselbe Zuständigkeit wie den
 * Verbrauch eines Budgets.
 */
export interface RuecklagenDeps extends BudgetanspruchDeps {
  readonly ruecklagenRepo: RuecklagenRepository;
  readonly ledger: LedgerPort;
  readonly kontoRepo: ZahlungskontoRepository;
  readonly regelRepo: ZahlungsregelRepository;
  readonly vertragRepo: VertragRepository;
  readonly umsatzRepo: UmsatzRepository;
}

/** Eine Buchung, wie sie in der Auswahl beim Ausbuchen steht. */
export interface Buchungswahl {
  readonly id: string;
  readonly datum: string;
  readonly betrag: Cent;
  /** Empfänger, sonst die Notiz — das, woran man die Zahlung wiedererkennt. */
  readonly bezeichnung: string;
  /** Die Kategorie der Buchung; fehlt bei einer geteilten oder noch nicht eingeordneten. */
  readonly kategorieId?: string;
}

/** Eine Ausgabe, die der Kauf eines Wertverlusts sein kann — mit dem, der sie schon hat. */
export interface Kaufbuchung extends Buchungswahl {
  /** Die Rücklage, deren Sache mit ihr gekauft wurde — laufend oder an einem Abschluss festgehalten. */
  readonly kaufVon?: string;
}

/** So viele Treffer zeigt die Suche nach der Buchung des Kaufs. */
const KAUFWAHL_ANZAHL = 8;

/**
 * Die Auswahl für die Buchung des Kaufs im Dialog EINES Wertverlusts: was zum Suchtext
 * passt, jüngste zuerst, die gewählte immer vorn.
 *
 * Eine Suche und keine Liste der jüngsten: der Kauf liegt beim Anlegen oft Jahre zurück,
 * und unter den letzten fünfzig Abflüssen fände ihn niemand. Jedes Wort des Suchtexts
 * muss treffen — im Namen, im Datum oder am Anfang des Betrags. Ohne Suchtext steht nur
 * die gewählte da. Was schon einem anderen Wertverlust gehört, steht nicht zur Wahl
 * (`kaufbuchungPruefen` wiese es ab).
 */
export function kaufbuchungswahl(
  sicht: { readonly kaufwahl: readonly Kaufbuchung[] },
  suche: string,
  ruecklageId: string | undefined,
  gewaehlt: string | undefined,
): Kaufbuchung[] {
  const frei = sicht.kaufwahl.filter((b) => !b.kaufVon || b.kaufVon === ruecklageId);
  const vorn = frei.filter((b) => b.id === gewaehlt);
  if (!suche.trim()) return vorn;
  const passt = suchtreffer(suche);
  const trifft = (b: Kaufbuchung) => passt({ name: b.bezeichnung, datum: b.datum, betrag: b.betrag });
  return [...vorn, ...frei.filter((b) => b.id !== gewaehlt && trifft(b)).slice(0, KAUFWAHL_ANZAHL)];
}

/** Eine Buchung in der Auswahl EINER Rücklage — mit der Auskunft, ob sie nahe liegt. */
export interface Buchungsvorschlag extends Buchungswahl {
  /** Liegt die Buchung in der Kategorie der Rücklage (oder darunter)? */
  readonly passt: boolean;
}

/**
 * Die Auswahl beim Ausbuchen EINER Rücklage: zuerst, was in ihrer Kategorie liegt, dann
 * die jüngsten Abflüsse.
 *
 * Seit Paket 5 nur noch für den Altbestand: ausgebucht wird nur eine Rücklage OHNE
 * Kategorie; eine mit Kategorie findet ihre Ausgaben selbst und wird ohne Buchungswahl
 * abgeschlossen (`ruecklageAbschliessen`). Die Sortierung nach der Kategorie bleibt
 * trotzdem stehen — sie schadet ohne Kategorie nicht, und die Tests der Regel tragen sie.
 *
 * Ohne Kategorie an der Rücklage ist die Liste dieselbe wie bisher.
 */
export function buchungswahlFuer(
  sicht: { readonly buchungswahl: readonly Buchungswahl[]; readonly kategorien: readonly Kategorie[] },
  ruecklage: Pick<Ruecklage, "kategorieId">,
): Buchungsvorschlag[] {
  const baum = ruecklage.kategorieId ? kategorieUnterbaum(sicht.kategorien, ruecklage.kategorieId) : new Set<string>();
  const alle = sicht.buchungswahl.map((b) => ({ ...b, passt: !!b.kategorieId && baum.has(b.kategorieId) }));
  // `buchungswahl` ist schon nach Datum sortiert, neueste zuerst; die Teilung erhält das.
  return [...alle.filter((b) => b.passt), ...alle.filter((b) => !b.passt)].slice(0, WAHL_ANZAHL);
}

/**
 * So viele Abflüsse stehen beim Ausbuchen zur Auswahl.
 *
 * Eine Auswahl über den ganzen Bestand wäre eine Liste, die niemand durchsieht; die
 * gesuchte Zahlung liegt in aller Regel wenige Tage zurück — oder in der Kategorie der
 * Rücklage, und die steht dann vorn (`buchungswahlFuer`).
 */
const WAHL_ANZAHL = 50;

/**
 * Eine Ausbuchung, wie die Geschichte sie zeigt.
 *
 * EINE Liste für beide Formen, und das ist die Entscheidung: eine Ausbuchung ist dasselbe
 * Ereignis, ob die Rücklage danach von vorn anfängt (mit Ziel) oder beendet ist (frei).
 * Die Fragen an sie sind dieselben — wann, wofür, wie viel war angespart, was war
 * ungedeckt —, und zwei Listen mit denselben Spalten trennten, was zusammengehört. Die
 * beendete Rücklage ist darin der Sonderfall: ihre letzte Ausbuchung trägt `beendet`.
 */
export interface Ausbuchungszeile {
  /** Die ID der Ausbuchung — bei einer beendeten Rücklage ohne Ausbuchung `beendet:<id>`. */
  readonly id: string;
  readonly ruecklageId: string;
  /** Leer nur, wenn die Rücklage fehlt; dann wählt die Oberfläche ein Wort. */
  readonly bezeichnung: string;
  /** Der Tag des Ausbuchens; bei einer beendeten Rücklage ist es der Tag des Endes. */
  readonly datum: string;
  /**
   * Was ausgegeben wurde, positiv. Mit verknüpfter Buchung ihr Betrag, sonst der
   * eingetragene — dieselbe Wahl wie in der Ergebnisrechnung, die das Ungedeckte gegen
   * die Buchung prüft. Zwei Beträge für denselben Kauf liefen sonst auseinander.
   */
  readonly ausgabe: Cent;
  /** Die verknüpfte Buchung, falls es sie noch gibt — der Weg in das Buchungsblatt. */
  readonly buchung?: IstBuchung;
  /** Empfänger, sonst Notiz oder Verwendungszweck der Buchung; leer ohne Buchung. */
  readonly buchungsname: string;
  /** Was im beendeten Zyklus angespart sein sollte; `null`, wenn er nicht festgehalten ist. */
  readonly angespart: Cent | null;
  /** Der Teil der Ausgabe über dem Angesparten; `null` wie oben — dann gilt sie als gedeckt. */
  readonly ungedeckt: Cent | null;
  /** Hat diese Ausbuchung die Rücklage beendet? */
  readonly beendet: boolean;
  /**
   * War es ein ABSCHLIESSEN (seit Paket 5): eine Rücklage mit Kategorie, ohne verknüpfte
   * Buchung und ohne eingetragenen Betrag. Dann ist `ausgabe` das, was sie im Zyklus über
   * ihre Kategorie getragen hat, `angespart` die Raten bis zum Vormonat, und `frei` sagt,
   * was auf dem Konto frei geworden ist.
   */
  readonly abschluss: boolean;
  /** Beim Abschliessen: was frei geworden ist (über null); sonst `null`. */
  readonly frei: Cent | null;
}

/**
 * Was die Geschichte braucht, um ein Abschliessen zu rechnen: die Rücklagen (laufende und
 * beendete, für ihre Ratenreihe) und was jede über ihre Kategorie getragen hat — dieselben
 * Entnahmen wie im Anspruch auf dem Konto.
 */
export interface Abschlussbestand {
  readonly ruecklagen: readonly Ruecklage[];
  readonly entnahmen: ReadonlyMap<string, readonly Ruecklagenentnahme[]>;
}

/**
 * Die Geschichte der Rücklagen: jede Ausbuchung, jüngste zuerst.
 *
 * `beendete` kommt aus einem eigenen Leseweg (`RuecklagenRepository.beendete`), weil
 * `alle()` beendete Rücklagen nicht ausliefert. Gebraucht wird er für zweierlei: um die
 * Ausbuchung zu kennzeichnen, mit der eine Rücklage endete — und damit eine beendete
 * Rücklage, zu der es keine Ausbuchung gibt, nicht unsichtbar bleibt. Über die App
 * entsteht das nicht (beendet wird nur durch Ausbuchen), aber `beendet_am` ist eine
 * Spalte, und was in ihr steht, soll auch irgendwo zu sehen sein.
 */
export function ruecklagenGeschichte(
  ausbuchungen: readonly RuecklagenAusbuchung[],
  beendete: readonly Ruecklage[],
  buchungen: readonly IstBuchung[],
  umsaetze: readonly Umsatz[],
  bestand?: Abschlussbestand,
): Ausbuchungszeile[] {
  const beendetIds = new Set(beendete.map((r) => r.id));
  // Welche Rücklage nicht ausgebucht, sondern abgeschlossen wird — und ab wann. Wurde ein
  // Altbestand auf Wunsch zum Sparziel gemacht, tragen seine früheren Ausbuchungen keinen
  // Abschluss nach: sie bleiben, was sie waren (`findetAb` ist der Tag der Umstellung).
  const ohneAusbuchen = new Map(
    (bestand?.ruecklagen ?? []).filter((r) => !istAltbestand(r)).map((r) => [r.id, r.findetAb] as const),
  );
  // Je Rücklage einmal: der Stand jedes ihrer Zyklen am Abschlusstag (`abschlussstaende`).
  const staende = new Map<string, ReadonlyMap<string, Abschlussstand>>();
  const standVon = (a: RuecklagenAusbuchung): Abschlussstand | undefined => {
    const r = bestand?.ruecklagen.find((x) => x.id === a.ruecklageId);
    if (!r || !bestand) return undefined;
    let je = staende.get(r.id);
    if (!je) {
      je = abschlussstaende(r, ausbuchungen, bestand.entnahmen.get(r.id) ?? []);
      staende.set(r.id, je);
    }
    return je.get(a.id);
  };
  const buchungJeId = new Map(buchungen.map((b) => [b.id, b]));
  const umsatzJeBuchung = belegZuBuchung(umsaetze);
  const sortiert = [...ausbuchungen].sort((a, b) => b.datum.localeCompare(a.datum) || b.id.localeCompare(a.id));

  // Die JÜNGSTE Ausbuchung einer beendeten Rücklage ist die, mit der sie endete. Eine
  // Rücklage mit Ziel, die später auf eine freie Rate umgestellt und dann ausgebucht
  // wurde, hat davor weitere — die haben sie nur neu beginnen lassen.
  const gesehen = new Set<string>();
  const zeilen = sortiert.map((a): Ausbuchungszeile => {
    const buchung = a.istbuchungId ? buchungJeId.get(a.istbuchungId) : undefined;
    const ausgabe = buchung ? Math.max(0, -buchung.betrag) : a.betrag;
    const beendet = beendetIds.has(a.ruecklageId) && !gesehen.has(a.ruecklageId);
    gesehen.add(a.ruecklageId);
    // Ein Abschliessen erkennt man an dem, was ihm fehlt: keine Buchung, kein Betrag, aber
    // ein festgehaltener Zyklus — an einer Rücklage, die abgeschlossen wird. Eine
    // Ausbuchung aus der Zeit davor trägt eine Buchung oder einen Betrag und wird gezeigt
    // wie bisher. Die Kategorie braucht es dafür nicht: ein Sparziel ohne sie und ein
    // Wertverlust werden abgeschlossen, nur der Altbestand nicht (`istAltbestand`).
    const abgeschlossen =
      !!a.kategorieId || (ohneAusbuchen.has(a.ruecklageId) && a.datum >= (ohneAusbuchen.get(a.ruecklageId) ?? ""));
    const stand = !a.istbuchungId && a.betrag === 0 && abgeschlossen && hatGeschichte(a) ? standVon(a) : undefined;
    if (stand) {
      return {
        id: a.id,
        ruecklageId: a.ruecklageId,
        bezeichnung: a.bezeichnung ?? "",
        datum: a.datum,
        ausgabe: stand.entnahmen,
        buchungsname: "",
        angespart: stand.raten,
        ungedeckt: Math.max(0, -stand.stand),
        beendet,
        abschluss: true,
        frei: Math.max(0, stand.stand),
      };
    }
    return {
      id: a.id,
      ruecklageId: a.ruecklageId,
      bezeichnung: a.bezeichnung ?? "",
      datum: a.datum,
      ausgabe,
      buchung,
      buchungsname: buchung ? buchungsname(buchung.notiz, umsatzJeBuchung.get(buchung.id)) : "",
      angespart: hatGeschichte(a) ? zyklusSoll(a, a.datum) : null,
      ungedeckt: zyklusUngedeckt(a, ausgabe),
      beendet,
      abschluss: false,
      frei: null,
    };
  });

  const ohneAusbuchung = beendete
    .filter((r) => !gesehen.has(r.id))
    .map((r): Ausbuchungszeile => ({
      id: `beendet:${r.id}`,
      ruecklageId: r.id,
      bezeichnung: r.bezeichnung,
      datum: r.beendetAm as string,
      ausgabe: 0,
      buchungsname: "",
      angespart: null,
      ungedeckt: null,
      beendet: true,
      abschluss: false,
      frei: null,
    }));

  return [...zeilen, ...ohneAusbuchung].sort((a, b) => b.datum.localeCompare(a.datum));
}

/** Was der Dialog zu einem Wertverlust vorrechnet, bevor er gespeichert ist. */
export interface Wertverlustvorschau {
  /** Was die Sache bis zum Beginn der Rücklage schon verloren hat — damit beginnt ihr Stand. */
  readonly anfangsbestand: Cent;
  /** Was sie ab dann im Monat verliert — die Rate. */
  readonly rate: Cent;
  /** Wie viele Monate sie ab dem Beginn noch hält. */
  readonly fristMonate: number;
}

/**
 * Rechnet vor, was aus Wert, Stichtag und Haltbarkeit folgt, wenn die Rücklage am Tag
 * `beginn` beginnt — dieselbe Rechnung, mit der sie gespeichert wird (`wertverlustplan`).
 * `null`, solange eine der Angaben fehlt oder unbrauchbar ist.
 */
export function wertverlustVorschau(preis: Cent | null | undefined, datum: string, nutzungsdauerMonate: number, beginn: string): Wertverlustvorschau | null {
  if (!preis || !(preis > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(datum) || !(nutzungsdauerMonate > 0)) return null;
  const plan = wertverlustplan({ datum, preis, nutzungsdauerMonate: Math.round(nutzungsdauerMonate) }, beginn);
  return {
    anfangsbestand: plan.anfangsbestand,
    rate: plan.fristMonate > 0 ? Math.round(plan.ziel / plan.fristMonate) : 0,
    fristMonate: plan.fristMonate,
  };
}

/**
 * Eine Rücklage, wie die Liste des Bereichs sie zeigt, jede Zahl schon gerechnet.
 */
export interface Ruecklagenzeile {
  readonly ruecklage: Ruecklage;
  /**
   * In welcher der beiden Gruppen des Bereichs sie steht — die gewählte, gespeicherte
   * Angabe der Rücklage (`ruecklagengruppe`, seit Migration 87). Gerechnet wird damit nichts.
   */
  readonly gruppe: Ruecklagengruppe;
  /** Der Name der Kategorie; fehlt bei einem Altfall ohne Kategorie. */
  readonly kategorieName?: string;
  /**
   * Was sie in diesem Monat zurücklegt: Ziel ÷ Frist bzw. die Rate (`monatsRuecklageIm`).
   */
  readonly rate: Cent;
  /** Der Stand heute, je Sorte gezählt (`ruecklagenstand`) — darf negativ sein. */
  readonly stand: Cent;
  /** Was auf dem Konto liegen sollte: der Stand über null (dieselbe Zahl wie in der Deckung). */
  readonly soll: Cent;
  /** Was davon auf dem Konto liegt; `null` ohne Konto. */
  readonly tatsaechlich: Cent | null;
  /** Der Name des Kontos; fehlt ohne Konto oder wenn es das Konto nicht mehr gibt. */
  readonly kontoName?: string;
  /**
   * Der Wertverlust des Gegenstands bis heute und was der Stand davon nicht deckt — nur,
   * wenn Kauf und Nutzungsdauer angegeben sind (Migration 82). Eine Anzeige neben dem
   * Stand; der Stand selbst bleibt, wie er ist.
   */
  readonly wertverlust?: Wertverlust;
}

export interface Ruecklagensicht {
  readonly ruecklagen: readonly Ruecklage[];
  /** Die eine Liste des Bereichs, nach Name. */
  readonly zeilen: readonly Ruecklagenzeile[];
  readonly konten: readonly Zahlungskonto[];
  readonly kategorien: readonly Kategorie[];
  readonly kontoNamen: ReadonlyMap<string, string>;
  /** Reicht das Ersparte für den bis heute aufgelaufenen Bedarf? Je Rücklage ein Posten. */
  readonly deckung: RuecklagenDeckung;
  /** Summe der monatlichen Raten beider Sorten (`ruecklagenfluss`). */
  readonly proMonat: Cent;
  /** Summe der Ziele — freie Rücklagen zählen nicht mit, sie haben keins. */
  readonly zielwert: Cent;
  /**
   * Was auf den Rücklagenkonten heute liegt (`ruecklagenKonten`: Klasse Rücklage oder
   * einer Rücklage zugeordnet): der KONTOSTAND, nicht die Deckung.
   */
  readonly ruecklagenStand: Cent;
  /**
   * Was bisher ausgebucht wurde, jüngste zuerst — laufende wie beendete Rücklagen
   * (`ruecklagenGeschichte`).
   */
  readonly geschichte: readonly Ausbuchungszeile[];
  /** Was auf eine Zuordnung wartet (`wartendeZuordnungen`). */
  readonly wartend: readonly WartendeZuordnung[];
}

/** Erster Tag des Folgemonats — die obere, ausschliessende Grenze des laufenden Monats. */
function monatDanach(heute: string): string {
  const [j, m] = heute.split("-").map(Number);
  const gesamt = j * 12 + m; // m ist 1-basiert, also schon der Folgemonat
  return `${String(Math.floor(gesamt / 12)).padStart(4, "0")}-${String((gesamt % 12) + 1).padStart(2, "0")}-01`;
}

export async function ruecklagenLaden(
  deps: RuecklagenDeps,
  heute: string,
): Promise<Ruecklagensicht> {
  const [ruecklagen, beendete, buchungen, konten, regeln, vertraege, ausbuchungen, umsaetze, budget, kategorien, vertragszuordnungen, ruecklagenzuordnungen] =
    await Promise.all([
      deps.ruecklagenRepo.alle(),
      deps.ruecklagenRepo.beendete(),
      deps.ledger.alle(),
      deps.kontoRepo.alle(),
      deps.regelRepo.alle(),
      deps.vertragRepo.alle(),
      deps.ruecklagenRepo.ausbuchungen(),
      deps.umsatzRepo.alle(),
      anspruchsbestandLaden(deps),
      deps.kategorieRepo.alle(),
      deps.zuordnungRepo.alle(),
      deps.ruecklagenzuordnungRepo.alle(),
    ]);
  const kontostaende = new Map(konten.map((k) => [k.id, realerKontostand(k, buchungen)]));
  // Das Ist über den LAUFENDEN Monat, weil Bedarf und Plan Monatsgrössen sind. Ein
  // Fenster über den ganzen Bestand daneben verglichen Jahre mit einem Monat.
  const fluss = ruecklagenfluss(
    buchungen,
    konten,
    ruecklagen,
    regeln,
    `${heute.slice(0, 7)}-01`,
    monatDanach(heute),
  );

  // Die Budgets mit Übertrag teilen sich die Konten mit den Rücklagen: ihre Ansprüche
  // gehen in die Verteilung ein, zählen aber in keiner Summe dieses Bereichs.
  const deckung = ruecklagenDeckung(ruecklagen, heute, kontostaende, budget.bestand, uebertragAnspruecheAus(budget.sicht, heute));
  const kontoNamen = new Map(konten.map((k) => [k.id, k.bezeichnung]));
  const kategorieNamen = new Map(kategorien.map((k) => [k.id, k.name]));
  const aufRuecklagenkonten = ruecklagenKonten(konten, ruecklagen);
  const zeilen = deckung.posten.map((p): Ruecklagenzeile => {
    const r = p.ruecklage;
    const stand = ruecklagenstand(r, ausbuchungen, budget.bestand.entnahmen?.get(r.id) ?? [], heute).stand;
    return {
      ruecklage: r,
      gruppe: ruecklagengruppe(r),
      kategorieName: r.kategorieId ? kategorieNamen.get(r.kategorieId) : undefined,
      rate: monatsRuecklageIm(r, heute.slice(0, 7)),
      stand,
      // Nur an einem Wertverlust: an einer Sparrate ruhen die Kaufangaben, falls welche da sind.
      ...(r.kauf && ruecklagengruppe(r) === "wertverlust" ? { wertverlust: wertverlustNeben(r.kauf, stand, heute) } : {}),
      soll: p.soll,
      tatsaechlich: p.tatsaechlich,
      kontoName: r.kontoId ? kontoNamen.get(r.kontoId) : undefined,
    };
  });

  const ruecklagenStand = [...aufRuecklagenkonten].reduce((s, id) => s + (kontostaende.get(id) ?? 0), 0);

  return {
    ruecklagen,
    zeilen,
    konten,
    kategorien,
    kontoNamen,
    deckung,
    proMonat: fluss.bedarf,
    zielwert: zielwertGesamt(ruecklagen),
    ruecklagenStand,
    geschichte: ruecklagenGeschichte(ausbuchungen, beendete, buchungen, umsaetze, {
      ruecklagen: [...ruecklagen, ...beendete],
      entnahmen: budget.bestand.entnahmen ?? new Map(),
    }),
    wartend: wartendeZuordnungen({
      buchungen, kategorien, budgets: budget.budgets, konten, zuordnungen: vertragszuordnungen, vertraege,
      ausbuchungen, ruecklagen, beendete, ruecklagenzuordnungen,
    }, umsaetze),
  };
}

/** Was ein Abschluss an einem Tag ergäbe — der Stand, den der Dialog vor dem Speichern zeigt. */
export interface Abschlussvorschau {
  /** Was der Zyklus bis zum Vormonat des Tages angespart hat. */
  readonly angespart: Cent;
  /** Was er bis einschliesslich des Tages über seine Kategorie getragen hat. */
  readonly getragen: Cent;
  /** Was frei würde, über null. */
  readonly frei: Cent;
  /** Was mehr getragen wurde, als da war — hat seinen Monat schon gekostet. */
  readonly ungedeckt: Cent;
}

/**
 * Der Stand einer Rücklage, wenn sie am Tag `am` abgeschlossen würde — dieselbe Rechnung
 * wie beim Speichern (`abschliessen` im Kern), gegen dieselbe Sicht wie die Liste.
 * Rein; geladen wird in `abschlussvorschauLaden`, das der Dialog bei jedem Datum fragt.
 */
export function abschlussvorschau(s: { readonly verlaufsicht: Zustaendigkeitssicht }, r: Ruecklage, am: string): Abschlussvorschau | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(am)) return null;
  const entnahmen = ruecklagenEntnahmenAus(s.verlaufsicht).get(r.id) ?? [];
  try {
    const a = abschliessen(r, (s.verlaufsicht.ausbuchungen ?? []).filter((x) => x.ruecklageId === r.id), entnahmen, am, "ende");
    return { angespart: a.raten, getragen: a.entnahmen, frei: a.frei, ungedeckt: a.ungedeckt };
  } catch {
    // Ein Tag, den es nicht gibt (`parseIso` wirft): der Dialog zeigt dann keinen Stand,
    // und beim Speichern sagt die Anwendungsgrenze, was falsch ist.
    return null;
  }
}

/**
 * Die Abflüsse, die sich beim Ausbuchen verknüpfen lassen — ALLE, neueste zuerst. Gekürzt
 * wird in `buchungswahlFuer`, nachdem die zur Rücklage passenden nach vorn geholt sind.
 * Vorher gekürzt fiele die gesuchte Zahlung heraus, sobald sie älter ist als die fünfzig
 * jüngsten.
 */
function buchungswahlAus(buchungen: readonly IstBuchung[], umsaetze: readonly Umsatz[]): Buchungswahl[] {
  // Eine von Hand erfasste Buchung hat keinen Beleg; ihr Name ist ihre Notiz.
  const notizen = new Map(buchungen.map((b) => [b.id, b.notiz]));
  return spurenAus(buchungen, umsaetze)
    // Nur Abflüsse: eine Rücklage wird ausgegeben, nicht eingenommen.
    .filter((sp) => sp.betrag < 0)
    .sort((a, b) => b.datum.localeCompare(a.datum))
    .map((sp) => ({
      id: sp.id,
      datum: sp.datum,
      betrag: sp.betrag,
      bezeichnung: sp.gegenpartei || sp.verwendungszweck || notizen.get(sp.id) || "",
      kategorieId: sp.kategorieId,
    }));
}

/**
 * Ausgaben, die der Kauf eines Wertverlusts sein können — jüngste zuerst, ALLE: gesucht
 * wird in `kaufbuchungswahl`. Ohne Umbuchungen und ohne Vertragszahlungen (die bleiben
 * Fixkosten, eine Wahl änderte an ihnen nichts). Jede trägt, wem sie als Kauf schon
 * gehört — laufend oder an einem Abschluss festgehalten.
 */
function kaufwahlAus(e: {
  buchungen: readonly IstBuchung[];
  umsaetze: readonly Umsatz[];
  ausbuchungen: readonly RuecklagenAusbuchung[];
  ruecklagen: readonly Ruecklage[];
  mitVertrag: ReadonlySet<string>;
}): Kaufbuchung[] {
  const kaufVon = new Map<string, string>();
  const notizen = new Map(e.buchungen.map((b) => [b.id, b.notiz]));
  for (const a of e.ausbuchungen) if (a.zyklusKaufBuchungId) kaufVon.set(a.zyklusKaufBuchungId, a.ruecklageId);
  for (const r of e.ruecklagen) if (r.kauf?.buchungId) kaufVon.set(r.kauf.buchungId, r.id);
  return spurenAus(e.buchungen.filter((b) => b.charakter === "Aufwand" && b.transferId == null && b.betrag < 0 && !e.mitVertrag.has(b.id)), e.umsaetze)
    .sort((a, b) => b.datum.localeCompare(a.datum))
    .map((sp) => ({
      id: sp.id,
      datum: sp.datum,
      betrag: sp.betrag,
      bezeichnung: sp.gegenpartei || sp.verwendungszweck || notizen.get(sp.id) || "",
      kategorieId: sp.kategorieId,
      ...(kaufVon.has(sp.id) ? { kaufVon: kaufVon.get(sp.id) } : {}),
    }));
}

// ---------------------------------------------------------------------------
// Was die Oberfläche zu EINER Rücklage nachfragt.
//
// Bis 2026-12-06 kam alles dafür mit `ruecklagenLaden` heraus (die Sicht, der
// Zeilenkontext, zwei Listen über fast alle Buchungen), und der Bildschirm rechnete
// selbst. Im Server-Betrieb hiess das: der ganze Kontoauszug über die Leitung, bei jedem
// Öffnen des Bereichs, für ein paar Zahlen. Jetzt fragt der Bildschirm, wenn er etwas
// zeigt, und gerechnet wird am Ort der Daten — mit denselben reinen Funktionen und gegen
// dieselbe Sicht wie die Liste (`anspruchsbestandLaden`). Eine Rücklage, die es nicht mehr
// gibt, liefert ein leeres Ergebnis, keinen Fehler: die Liste verliert sie beim nächsten
// Laden ohnehin.
// ---------------------------------------------------------------------------

/** Die Rücklage zur ID in der Sicht — laufend oder beendet, wie die Zuständigkeit sie kennt. */
function ruecklageIn(sicht: Zustaendigkeitssicht, id: string): Ruecklage | undefined {
  return (sicht.ruecklagen ?? []).find((r) => r.id === id);
}

/** Was ein Abschluss am Tag `am` ergäbe (`abschlussvorschau`) — der Dialog fragt bei jedem Datum. */
export async function abschlussvorschauLaden(
  deps: RuecklagenDeps,
  ruecklageId: string,
  am: string,
): Promise<Abschlussvorschau | null> {
  const { sicht } = await anspruchsbestandLaden(deps);
  const r = ruecklageIn(sicht, ruecklageId);
  return r ? abschlussvorschau({ verlaufsicht: sicht }, r, am) : null;
}

/** Die Auswahl beim Ausbuchen EINER Rücklage (`buchungswahlFuer`), höchstens fünfzig. */
export async function buchungswahlLaden(deps: RuecklagenDeps, ruecklageId: string): Promise<Buchungsvorschlag[]> {
  const [ruecklagen, buchungen, umsaetze, kategorien] = await Promise.all([
    deps.ruecklagenRepo.alle(),
    deps.ledger.alle(),
    deps.umsatzRepo.alle(),
    deps.kategorieRepo.alle(),
  ]);
  const r = ruecklagen.find((x) => x.id === ruecklageId);
  if (!r) return [];
  return buchungswahlFuer({ buchungswahl: buchungswahlAus(buchungen, umsaetze), kategorien }, r);
}

/**
 * Die Suche nach der Buchung des Kaufs im Dialog eines Wertverlusts (`kaufbuchungswahl`):
 * was zu `suche` passt, die gewählte immer vorn. `ruecklageId` fehlt beim Anlegen.
 */
export async function kaufsucheLaden(
  deps: RuecklagenDeps,
  suche: string,
  ruecklageId: string | undefined,
  gewaehlt: string | undefined,
): Promise<Kaufbuchung[]> {
  const [ruecklagen, beendete, ausbuchungen, buchungen, umsaetze, vertragszuordnungen] = await Promise.all([
    deps.ruecklagenRepo.alle(),
    deps.ruecklagenRepo.beendete(),
    deps.ruecklagenRepo.ausbuchungen(),
    deps.ledger.alle(),
    deps.umsatzRepo.alle(),
    deps.zuordnungRepo.alle(),
  ]);
  const mitVertrag = new Set(vertragszuordnungen.filter((z) => z.vertragId).map((z) => z.istbuchungId));
  const kaufwahl = kaufwahlAus({ buchungen, umsaetze, ausbuchungen, ruecklagen: [...ruecklagen, ...beendete], mitVertrag });
  return kaufbuchungswahl({ kaufwahl }, suche, ruecklageId, gewaehlt);
}
