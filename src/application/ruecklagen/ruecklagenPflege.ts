// Use-Cases rund um die Rücklagen. Die Rücklage steht für sich: was zurückgelegt ist,
// ist eine Rechnung und kein eigenes Sparvehikel. Wo das Geld liegt, sagt `kontoId`, und
// der Abgleich passiert beim Anzeigen.
//
// Seit Paket 4 des Umbaus (ADR-0006) gibt es EINE Pflege für beide Sorten — die Rücklage,
// die weiterläuft (`fortlaufend`, bis Migration 81 das aufbauende Budget), und die, die
// abgeschlossen wird (`abschliessend`). Drei Regeln gelten für beide:
//
//   • **Die Kategorie ist Pflicht für eine Sparrate** — beim Anlegen und bei jedem
//     Speichern. Eine ohne Kategorie aus der Zeit davor bleibt gültig und rechnet wie
//     vorher, bis jemand sie bearbeitet (ADR-0006, „Konservativ gelöst"); erfunden wird
//     keine. **Ein Wertverlust braucht keine** (seit Migration 89): er steht für eine
//     Sache, und ihm gehört die Buchung ihres Kaufs (`Kaufangabe.buchungId`).
//   • **Ziel mit Frist ODER Rate**, nie beides. Die Rate ist eine Reihe mit dem Monat, ab
//     dem sie gilt — wie der Budgetbetrag: eine Änderung schreibt die Vergangenheit nicht um.
//   • **Die Sorte steht mit dem Anlegen fest.** Sie entscheidet, ob `findet_ab` leer
//     „ohne Anfang" oder „findet nichts" heisst, und wie der Stand eines Monats zählt; ein
//     Wechsel änderte vergangene Monate. Eine Rücklage, die nicht mehr weiterlaufen soll,
//     ist eine neue Frage — sie gehört ins Abschliessen (`ruecklageAbschliessen`), nicht
//     in diesen Dialog.

import { FachlicherFehler, freieRate, hatZiel, istCent, ruecklagengruppe, wertverlustplan, type Cent, type Kaufangabe, type Ruecklage, type Ruecklagenart, type Ruecklagengruppe } from "../../core";
import type { BudgetRepository, LedgerPort, RuecklagenAusbuchung, RuecklagenRepository } from "../ports";

/**
 * Darf an dieser Kategorie eine Rücklage hängen? Nicht an der eines MONATLICHEN Budgets:
 * dort gewinnt das Budget (`zustaendigkeit`), und die Rücklage fände nie etwas von selbst.
 * Wer beides will, nimmt eine Unterkategorie (Teil B des Entwurfs zu ADR-0006,
 * Abschnitt 5). Ein Altfall bleibt stehen, wie er ist — geprüft wird nur, wo eine
 * Kategorie neu gewählt wird.
 *
 * Optional, damit ein Aufrufer ohne Budgets (Tests der Formen) nicht eines mitbringen
 * muss; `dienste` gibt es immer mit.
 */
async function kategoriePruefen(budgetRepo: BudgetRepository | undefined, kategorieId: string | undefined): Promise<void> {
  if (!budgetRepo || !kategorieId) return;
  const budgets = await budgetRepo.alle();
  if (budgets.some((b) => b.art === "monatlich" && b.kategorieId === kategorieId)) {
    throw new FachlicherFehler("ruecklage.kategorieHatBudget");
  }
}

export interface RuecklagenEingabe {
  bezeichnung: string;
  /** Zielbetrag in Minor Units. Zusammen mit `fristMonate` oder gar nicht. */
  ziel?: Cent;
  fristMonate?: number;
  /** Freie Monatsrate in Minor Units — die Alternative zu Ziel und Frist. */
  rate?: Cent;
  /**
   * Ab welchem Monat (`YYYY-MM`) eine GEÄNDERTE Rate gilt — wie beim Budgetbetrag. Fehlt
   * er, der laufende Monat (bzw. der Monat des Beginns, wenn der später liegt). Beim
   * Anlegen gilt die Rate ab dem Beginn; dort wird er nicht gelesen.
   */
  rateAb?: string;
  beginn: string; // ISO
  /** Pflicht beim Anlegen und beim Speichern (Kopf der Datei). */
  kategorieId?: string;
  /** Zahlungskonto, auf dem die Rücklage tatsächlich liegt. */
  kontoId?: string;
  /** Die Sorte; nur beim Anlegen gelesen, Vorgabe `abschliessend`. */
  art?: Ruecklagenart;
  /**
   * Kauf und Nutzungsdauer des Gegenstands, den sie ersetzen soll (seit Migration 82) —
   * alle drei oder keins, nur bei einer, die abgeschlossen wird (`kaufPruefen`). Nur für
   * die Anzeige des Wertverlusts; gerechnet wird damit nichts.
   */
  /**
   * Wofür zurückgelegt wird (seit Migration 87) — gewählt, nicht abgeleitet. Anders als
   * die Sorte lässt sie sich ändern: gerechnet wird damit nichts. Fehlt sie, bleibt beim
   * Bearbeiten die bisherige, beim Anlegen gilt `sparrate`. Ein Wertverlust wird immer
   * abgeschlossen und braucht Kauf und Nutzungsdauer (`gruppePruefen`).
   */
  gruppe?: Ruecklagengruppe;
  kaufDatum?: string;
  /** Kaufpreis in Minor Units. */
  kaufPreis?: Cent;
  nutzungsdauerMonate?: number;
  /**
   * Die Buchung, mit der die Sache gekauft wurde (seit Migration 89) — nur an einem
   * Wertverlust. Sie gehört ihm dann: kein Budget zählt sie, ihr Monat kostet sie nicht
   * (`kaufbuchungPruefen`, `zustaendigkeit`). An einer Sparrate fällt sie weg.
   */
  kaufBuchungId?: string;
}

/**
 * Prüft Kauf und Nutzungsdauer und baut daraus die Angabe an der Rücklage.
 *
 * **Nur bei einer, die abgeschlossen wird** — konservativ entschieden (2026-11-22). Eine,
 * die abgeschlossen wird, steht für EINEN Gegenstand (je Gegenstand eine Rücklage,
 * ADR-0006); mit dem Kauf schliesst man sie ab und beginnt neu. Eine, die weiterläuft,
 * trägt eine Art von Ausgaben auf Dauer (Reparaturen) — ein Kaufdatum hätte dort keinen
 * Gegenstand, an dem es hängt, und der Wertverlust stiege nur bis zu einem Tag, nach dem
 * die Rücklage ohne Ende weiterläuft.
 */
function kaufPruefen(e: RuecklagenEingabe, art: Ruecklagenart): Kaufangabe | undefined {
  const datum = e.kaufDatum?.trim() || undefined;
  const preis = e.kaufPreis || undefined;
  const monate = e.nutzungsdauerMonate == null || Number.isNaN(e.nutzungsdauerMonate) ? undefined : Math.round(Number(e.nutzungsdauerMonate)) || undefined;
  if (datum == null && preis == null && monate == null) return undefined;
  if (datum == null || preis == null || monate == null) throw new FachlicherFehler("ruecklage.kaufUnvollstaendig");
  if (art !== "abschliessend") throw new FachlicherFehler("ruecklage.kaufNurAbschliessend");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) throw new FachlicherFehler("ruecklage.datumUngueltig");
  if (!(preis > 0) || !istCent(preis)) throw new FachlicherFehler("ruecklage.kaufpreisGroesserNull");
  if (!(monate > 0)) throw new FachlicherFehler("ruecklage.nutzungsdauerGroesserNull");
  return { datum, preis, nutzungsdauerMonate: monate, ...(e.kaufBuchungId ? { buchungId: e.kaufBuchungId } : {}) };
}

/**
 * Darf diese Buchung der Kauf eines Wertverlusts sein?
 *
 * Nur eine AUSGABE ohne Gegenbein: eine Umbuchung oder ein Geldeingang ist kein Kauf, und
 * die Zuständigkeit fragt für sie gar nicht erst. Und nur EINMAL: gehörte sie zwei
 * Wertverlusten, entschiede die Reihenfolge im Code, welcher sie trägt — auch einem
 * abgeschlossenen Zyklus einer anderen Rücklage gehört sie weiter.
 *
 * Geprüft wird nur, wenn sie sich ÄNDERT: eine Buchung, die inzwischen gelöscht ist,
 * soll das Speichern der übrigen Angaben nicht sperren.
 */
async function kaufbuchungPruefen(
  repo: RuecklagenRepository,
  ledger: LedgerPort | undefined,
  buchungId: string | undefined,
  vorher: Ruecklage | undefined,
): Promise<void> {
  if (!buchungId || buchungId === vorher?.kauf?.buchungId) return;
  if (ledger) {
    const buchung = (await ledger.alle()).find((b) => b.id === buchungId);
    if (!buchung) throw new FachlicherFehler("buchung.fehlt");
    if (buchung.charakter !== "Aufwand" || buchung.transferId != null || !(buchung.betrag < 0)) {
      throw new FachlicherFehler("ruecklage.kaufbuchungNurAusgabe");
    }
  }
  const [laufende, beendete, abschluesse] = await Promise.all([repo.alle(), repo.beendete(), repo.ausbuchungen()]);
  const vergeben =
    [...laufende, ...beendete].some((r) => r.id !== vorher?.id && r.kauf?.buchungId === buchungId) ||
    abschluesse.some((a) => a.ruecklageId !== vorher?.id && a.zyklusKaufBuchungId === buchungId);
  if (vergeben) throw new FachlicherFehler("ruecklage.kaufbuchungVergeben");
}

/**
 * Ein Wertverlust steht für EINE Sache: er wird abgeschlossen, und er misst am Kaufpreis —
 * ohne Kauf und Nutzungsdauer hätte er nichts, woran er misst.
 */
function gruppePruefen(gruppe: Ruecklagengruppe, art: Ruecklagenart, kauf: Kaufangabe | undefined): Ruecklagengruppe {
  if (gruppe !== "wertverlust") return "sparrate";
  if (art !== "abschliessend") throw new FachlicherFehler("ruecklage.wertverlustNurAbschliessend");
  if (!kauf) throw new FachlicherFehler("ruecklage.wertverlustOhneKauf");
  return "wertverlust";
}

/**
 * Prüft die Eingabe und baut die Rücklage; `id` erhält sie beim Bearbeiten.
 *
 * Die eigentliche Prüfung ist die auf GENAU EINE Form. Beides zugleich wäre keine
 * Doppelangabe, sondern ein Widerspruch: aus Ziel ÷ Frist ergäbe sich eine Rate, und
 * daneben stünde eine andere — welche gilt, entschiede dann die Reihenfolge im Code.
 */
function baue(roh: RuecklagenEingabe, id: string, plan?: Wertverlustvorgabe): Ruecklage {
  // Ein Wertverlust rechnet vom Wert zurück: Ziel und Frist folgen aus Wert, Stichtag und
  // Haltbarkeit (`wertverlustplan`), eine eigene Rate hat er nicht.
  const e: RuecklagenEingabe = plan ? { ...roh, ziel: plan.ziel || undefined, fristMonate: plan.ziel ? plan.fristMonate : undefined, rate: undefined } : roh;
  const bezeichnung = e.bezeichnung.trim();
  if (!bezeichnung) throw new FachlicherFehler("bezeichnung.fehlt");
  // Die Kategorie ist Pflicht für eine SPARRATE: über sie findet sie ihre Ausgaben. Ein
  // Wertverlust steht für eine Sache und findet nichts — ihm gehört die Buchung ihres Kaufs.
  if (!e.kategorieId && !plan) throw new FachlicherFehler("ruecklage.kategorieFehlt");

  // Runden VOR dem Prüfen: sonst besteht 0.4 die Schwelle und wird danach zu 0 — die
  // Rücklage teilt dann durch null, und aus Infinity wird an anderer Stelle NaN.
  const fristMonate = e.fristMonate == null ? undefined : Math.round(Number(e.fristMonate));
  const mitZiel = (e.ziel ?? 0) > 0 || (fristMonate ?? 0) > 0;
  const mitRate = (e.rate ?? 0) > 0;

  if (mitZiel && mitRate) throw new FachlicherFehler("ruecklage.zielOderRate");
  // Ohne beides nur ein Wertverlust, dessen Sache schon nichts mehr wert ist: er trägt
  // dann allein seinen Anfangsbestand und legt nichts mehr zurück.
  if (!mitZiel && !mitRate && !plan) throw new FachlicherFehler("ruecklage.zielOderRate");
  if (mitZiel) {
    if (!((e.ziel ?? 0) > 0) || !istCent(e.ziel as Cent)) throw new FachlicherFehler("ziel.groesserNull");
    if (!((fristMonate ?? 0) > 0)) throw new FachlicherFehler("frist.groesserNull");
  }
  if (mitRate && !istCent(e.rate as Cent)) throw new FachlicherFehler("rahmen.groesserNull");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.beginn)) throw new FachlicherFehler("beginn.ungueltig");
  if (e.rateAb != null && !/^\d{4}-\d{2}$/.test(e.rateAb)) throw new FachlicherFehler("ruecklage.rateAbUngueltig");

  return {
    id,
    bezeichnung,
    ziel: mitZiel ? e.ziel : undefined,
    fristMonate: mitZiel ? fristMonate : undefined,
    rate: mitRate ? e.rate : undefined,
    beginn: e.beginn,
    kategorieId: e.kategorieId,
    kontoId: e.kontoId || undefined,
    ...(plan?.anfangsbestand ? { anfangsbestand: plan.anfangsbestand } : {}),
  };
}

/** Was `wertverlustplan` einer Rücklage vorgibt. */
type Wertverlustvorgabe = ReturnType<typeof wertverlustplan>;

/**
 * Der Plan eines Wertverlusts, gerechnet auf den Beginn der Rücklage — `undefined` bei
 * einer Sparrate. Geprüft wird die Art dabei mit (`gruppePruefen`).
 */
function planFuer(e: RuecklagenEingabe, gruppe: Ruecklagengruppe, art: Ruecklagenart): { gruppe: Ruecklagengruppe; kauf: Kaufangabe | undefined; plan?: Wertverlustvorgabe } {
  const roh = kaufPruefen(e, art);
  const geprueft = gruppePruefen(gruppe, art, roh);
  // An einer Sparrate ruhen die Kaufangaben; die Buchung des Kaufs ruht nicht mit — sie
  // wirkt nur an einem Wertverlust, und eine ruhende Verknüpfung sähe niemand mehr.
  const kauf = roh && geprueft !== "wertverlust" ? { datum: roh.datum, preis: roh.preis, nutzungsdauerMonate: roh.nutzungsdauerMonate } : roh;
  if (geprueft !== "wertverlust" || !kauf) return { gruppe: geprueft, kauf };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.beginn)) throw new FachlicherFehler("beginn.ungueltig");
  return { gruppe: geprueft, kauf, plan: wertverlustplan(kauf, e.beginn) };
}

/**
 * Legt eine Rücklage an, in der gewählten Sorte (ohne Angabe `abschliessend`). Mit ihrer
 * Kategorie findet sie ihre Ausgaben ab ihrem Beginn — eine neue Rücklage hat keine
 * Vergangenheit, die sich verschieben könnte. Das gilt auch für eine, die weiterläuft:
 * „ohne Anfang" (`findet_ab` leer) haben nur die früheren aufbauenden Budgets, weil es
 * für sie vorher galt.
 *
 * Die freie Rate steht seit Migration 80 in der Reihe, nicht in `rate`: die erste Zeile
 * gilt ab dem Monat des Beginns.
 */
export async function ruecklageAnlegen(
  repo: RuecklagenRepository,
  e: RuecklagenEingabe,
  budgetRepo?: BudgetRepository,
  ledger?: LedgerPort,
): Promise<Ruecklage> {
  const w = planFuer(e, e.gruppe ?? "sparrate", e.art ?? "abschliessend");
  const gebaut = baue(e, crypto.randomUUID(), w.plan);
  await kaufbuchungPruefen(repo, ledger, w.kauf?.buchungId, undefined);
  await kategoriePruefen(budgetRepo, gebaut.kategorieId);
  const r: Ruecklage = {
    ...gebaut,
    rate: undefined,
    art: e.art ?? "abschliessend",
    kauf: w.kauf,
    gruppe: w.gruppe,
    findetAb: gebaut.beginn,
    raten: gebaut.rate ? [{ abMonat: gebaut.beginn.slice(0, 7), betrag: gebaut.rate }] : [],
  };
  await repo.speichern(r);
  if (gebaut.rate) await repo.rateSpeichern(r.id, { abMonat: gebaut.beginn.slice(0, 7), betrag: gebaut.rate });
  return r;
}

/**
 * Aktualisiert eine Rücklage (ID erhalten).
 *
 * Drei Dinge trägt die Eingabe nicht, und sie dürfen beim Bearbeiten nicht verloren gehen:
 *
 *   • `art` und `findetAb` kommen von der gespeicherten Rücklage. Ohne sie fiele ein
 *     gesetztes Fundfenster beim ersten Speichern auf leer, und die Rücklage fände
 *     nichts mehr — bei einer früheren aufbauenden fiele umgekehrt „ohne Anfang" weg.
 *     **Wird eine Kategorie NACHGETRAGEN** (ein Altfall ohne), findet sie ab `heute` —
 *     nicht ab ihrem Beginn, sonst änderte das Nachtragen vergangene Monate.
 *   • Die freie Rate ist eine Reihe. Eine geänderte Rate gilt ab `rateAb` (ohne Angabe
 *     der laufende Monat; nie vor dem Monat des Beginns); die Monate davor behalten ihre.
 *     Eine Rücklage ohne Reihe (vor Migration 80, oder nie mit Rate) bekommt ihre erste
 *     Zeile ab dem Monat des Beginns. `rate` bleibt danach leer: zwei Stellen für
 *     dieselbe Zahl wären zwei Wahrheiten.
 */
export async function ruecklageAktualisieren(
  repo: RuecklagenRepository,
  ruecklageId: string,
  e: RuecklagenEingabe,
  heute: string,
  budgetRepo?: BudgetRepository,
  ledger?: LedgerPort,
): Promise<Ruecklage> {
  const vorher = (await repo.alle()).find((r) => r.id === ruecklageId);
  // Ein Wertverlust wird bei JEDEM Speichern auf seinen Beginn neu gerechnet: Anfangsbestand,
  // Ziel und Frist folgen aus Wert, Stichtag und Haltbarkeit. Wer auf Sparrate stellt,
  // verliert den Anfangsbestand — er gehörte der Sache, nicht der Rate.
  const w = planFuer(e, e.gruppe ?? vorher?.gruppe ?? "sparrate", vorher?.art ?? "abschliessend");
  const gebaut = baue(e, ruecklageId, w.plan);
  await kaufbuchungPruefen(repo, ledger, w.kauf?.buchungId, vorher);
  if (gebaut.kategorieId !== vorher?.kategorieId) await kategoriePruefen(budgetRepo, gebaut.kategorieId);
  const reihe = vorher?.raten ?? [];
  const nachgetragen = !!gebaut.kategorieId && !vorher?.kategorieId;
  const findetAb = nachgetragen ? heute : vorher?.findetAb;

  let raten = reihe;
  if (gebaut.rate) {
    const beginnMonat = gebaut.beginn.slice(0, 7);
    const gewuenscht = e.rateAb ?? heute.slice(0, 7);
    const ab = gewuenscht > beginnMonat ? gewuenscht : beginnMonat;
    if (reihe.length === 0) {
      raten = [{ abMonat: beginnMonat, betrag: gebaut.rate }];
    } else if (freieRateIm(reihe, ab) !== gebaut.rate) {
      raten = [...reihe.filter((x) => x.abMonat !== ab), { abMonat: ab, betrag: gebaut.rate }].sort((a, b) =>
        a.abMonat.localeCompare(b.abMonat),
      );
    }
  }
  const r: Ruecklage = {
    ...gebaut,
    rate: undefined,
    art: vorher?.art ?? "abschliessend",
    kauf: w.kauf,
    gruppe: w.gruppe,
    findetAb,
    raten,
  };
  await repo.speichern(r);
  for (const x of raten) {
    if (!reihe.some((y) => y.abMonat === x.abMonat && y.betrag === x.betrag)) await repo.rateSpeichern(ruecklageId, x);
  }
  return r;
}

/** Die Rate der Reihe in `monat` — die jüngste, die nicht später gilt; davor die erste. */
function freieRateIm(reihe: readonly { abMonat: string; betrag: Cent }[], monat: string): Cent {
  let treffer = reihe[0]?.betrag ?? 0;
  for (const v of reihe) {
    if (v.abMonat > monat) break;
    treffer = v.betrag;
  }
  return treffer;
}

/**
 * Eine Version der Ratenreihe entfernen — aber nie die letzte, wie beim Budgetbetrag:
 * eine freie Rücklage ohne Rate hätte nichts, was sie zurücklegt.
 */
export async function ruecklageRateLoeschen(
  repo: RuecklagenRepository,
  ruecklageId: string,
  abMonat: string,
): Promise<void> {
  const r = (await repo.alle()).find((x) => x.id === ruecklageId);
  if (!r) throw new FachlicherFehler("ruecklage.unbekannt");
  if ((r.raten ?? []).length <= 1) throw new FachlicherFehler("ruecklage.letzteRate");
  await repo.rateLoeschen(ruecklageId, abMonat);
}

export interface AusbuchenEingabe {
  datum: string; // ISO
  /** Was tatsächlich ausgegeben wurde. Ohne Angabe der Soll-Stand. */
  betrag?: Cent;
  /** Die Buchung, mit der ausgegeben wurde. */
  istbuchungId?: string;
  /** Bei einer Rücklage mit Ziel: das Ziel für den nächsten Zyklus (Preise steigen). */
  ziel?: Cent;
  notiz?: string;
}

/**
 * Ausbuchen — die Rücklage ist gebraucht worden. Seit Paket 5 (ADR-0006) nur noch für eine
 * Rücklage OHNE Kategorie, aus der Zeit vor der Umstellung; eine mit Kategorie wird
 * abgeschlossen (`ruecklageAbschliessen.ts`).
 *
 * Was danach gilt, hängt an der Form der Rücklage, und das ist der Grund, warum es kein
 * eigenes Feld „wiederkehrend" gibt:
 *
 *   • MIT ZIEL UND FRIST beginnt sie von vorn. `beginn` wandert auf den Tag der Ausgabe,
 *     der Soll-Stand baut ab jetzt wieder von null auf. Was einmal ersetzt werden musste,
 *     muss es wieder — die Waschmaschine ist nicht die letzte.
 *   • OHNE ZIEL ist sie erledigt und verschwindet. Der Urlaub war einmal.
 *
 * GEBUCHT WIRD HIER NICHTS. Der Kauf ist eine ganz normale Ausgabe vom Konto, und weil
 * die Deckung gegen den realen Kontostand rechnet, fällt sie durch die Abbuchung von
 * selbst — eine zweite, kalkulatorische Buchung zeigte dieselbe Bewegung doppelt.
 *
 * Die VERKNÜPFUNG zur Buchung ist etwas anderes als eine Buchung: sie hält fest, WOFÜR
 * die Rücklage draufging, und sie nimmt die Ausgabe aus der Budgetbewertung. Eine
 * Neuanschaffung, für die man jahrelang zurückgelegt hat, ist keine Ausgabe, an der sich
 * ein Monatsbudget messen lassen müsste — sie würde jedes sprengen.
 */
export async function ruecklageAusbuchen(
  repo: RuecklagenRepository,
  ledger: LedgerPort,
  ruecklage: Ruecklage,
  e: AusbuchenEingabe,
): Promise<Ruecklage | null> {
  // Eine Rücklage, die weiterläuft, wird nie ausgebucht: sie trägt ihre Ausgaben über die
  // Kategorie und beginnt nie neu (bis Migration 81 war sie das aufbauende Budget, das
  // es auch nicht gab).
  if (ruecklage.art === "fortlaufend") throw new FachlicherFehler("ruecklage.laeuftWeiter");
  // Eine Rücklage MIT Kategorie hat ihre Ausgaben schon gefunden; sie wird abgeschlossen
  // (`ruecklageAbschliessen`), nicht mit einer Buchung ausgebucht. Verknüpfte man hier
  // eine Buchung ihrer Kategorie, zählte dieselbe Ausgabe nach der alten Regel UND über
  // die Kategorie — das Ausbuchen bleibt dem Altbestand ohne Kategorie (Paket 5, ADR-0006).
  // Ebenso ein Wertverlust, auch ohne Kategorie: er wird abgeschlossen, und was ihm
  // gehört, ist die Buchung seines Kaufs — nicht eine, die beim Ausbuchen verknüpft wird.
  if (ruecklage.kategorieId || ruecklagengruppe(ruecklage) === "wertverlust") throw new FachlicherFehler("ruecklage.abschliessenStattAusbuchen");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.datum)) throw new FachlicherFehler("ruecklage.datumUngueltig");
  if (e.ziel != null && !(e.ziel > 0)) throw new FachlicherFehler("ziel.groesserNull");

  const ausbuchung: RuecklagenAusbuchung = {
    id: crypto.randomUUID(),
    ruecklageId: ruecklage.id,
    datum: e.datum,
    betrag: e.betrag ?? 0,
    istbuchungId: e.istbuchungId,
    notiz: e.notiz,
    // Der Zyklus, der hier endet — festgehalten, bevor `beginn` unten überschrieben
    // wird. Ohne das wäre nach dem Ausbuchen weder die Rate der Monate davor noch der
    // Stand am Tag des Kaufs zu rechnen.
    zyklusBeginn: ruecklage.beginn,
    zyklusZiel: ruecklage.ziel,
    zyklusFrist: ruecklage.fristMonate,
    // Seit Migration 80 steht die freie Rate in der Reihe. Trägt die nur EINE Zeile, wird
    // sie hier festgehalten, wie vorher `rate` — die Geschichte rechnet ihr „angespart"
    // aus dem Abschluss allein. Mit mehreren Zeilen trägt die Reihe den Zyklus selbst
    // (`zyklen` in `core/ruecklagen/topf.ts`); eine einzelne Zahl wäre dann falsch.
    zyklusRate: hatZiel(ruecklage) ? undefined : (ruecklage.raten?.length ?? 0) > 1 ? undefined : freieRate(ruecklage) || undefined,
    zyklusAnfang: ruecklage.anfangsbestand,
  };
  // Zuerst die Aufzeichnung, dann der Zustandswechsel: bricht es dazwischen ab, steht
  // eine Ausbuchung ohne Folgen da. Andersherum wäre der Zyklus neu gestartet und
  // niemand wüsste, wofür.
  await repo.ausbuchungSpeichern(ausbuchung);

  // Die verknüpfte Buchung fällt aus der Budgetbewertung. Das ist der zweite Zweck der
  // Verknüpfung und nicht ein Nebeneffekt: eine Anschaffung, für die jahrelang
  // zurückgelegt wurde, spränge jeden Monatsrahmen, und der sagte danach nichts mehr
  // über das Verhalten aus, das er steuern soll.
  //
  // Gesetzt wird nur, was sich ändert: die Buchung wird gelesen und mit EINEM
  // geänderten Feld zurückgeschrieben. Ein Neuaufbau aus der Eingabe verlöre alles,
  // was hier nicht dasteht (Aufteilungen, Beleg-Hash, Marker).
  if (e.istbuchungId) {
    const buchung = (await ledger.alle()).find((b) => b.id === e.istbuchungId);
    if (buchung) await ledger.speichern({ ...buchung, budgetrelevant: false });
  }

  if (!hatZiel(ruecklage)) {
    // Beenden statt löschen: mit der Rücklage ginge ihre Ausbuchung per CASCADE mit,
    // und die ist die einzige Aufzeichnung, wofür sie draufging.
    await repo.speichern({ ...ruecklage, beendetAm: e.datum });
    return null;
  }

  const neu: Ruecklage = {
    ...ruecklage,
    beginn: e.datum,
    ziel: e.ziel ?? ruecklage.ziel,
    // Der Anfangsbestand gehörte dem Zyklus, der hier endet.
    anfangsbestand: undefined,
  };
  await repo.speichern(neu);
  return neu;
}

export async function ruecklageLoeschen(
  repo: RuecklagenRepository,
  ruecklageId: string,
): Promise<void> {
  await repo.loeschen(ruecklageId);
}
