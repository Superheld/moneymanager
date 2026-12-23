// Use-Cases rund um die Rücklagen. Die Rücklage steht für sich: was zurückgelegt ist,
// ist eine Rechnung und kein eigenes Sparvehikel. Wo das Geld liegt, sagt `kontoId`, und
// der Abgleich passiert beim Anzeigen.
//
// Jede Rücklage wird abgeschlossen. Von Paket 4 des Umbaus (ADR-0006) bis Migration 90
// pflegte diese Datei auch die Rücklage, die weiterläuft; sie ist seither ein Budget mit
// Übertrag und wird im Bereich Budgets angelegt. Zwei Regeln:
//
//   • **Die Kategorie ist Pflicht für eine Sparrate** — beim Anlegen und bei jedem
//     Speichern. Eine ohne Kategorie aus der Zeit davor bleibt gültig und rechnet wie
//     vorher, bis jemand sie bearbeitet (ADR-0006, „Konservativ gelöst"); erfunden wird
//     keine. **Ein Wertverlust braucht keine** (seit Migration 89): er steht für eine
//     Sache, und ihm gehört die Buchung ihres Kaufs (`Kaufangabe.buchungId`).
//   • **Ziel mit Frist ODER Rate**, nie beides. Die Rate ist eine Reihe mit dem Monat, ab
//     dem sie gilt — wie der Budgetbetrag: eine Änderung schreibt die Vergangenheit nicht um.

import { FachlicherFehler, freieRate, hatZiel, istAltbestand, istCent, laufendeZielaenderungen, monatPlus, ruecklagengruppe, wertverlustplan, zielIm, type Cent, type Kaufangabe, type Ruecklage, type Ruecklagengruppe } from "../../core";
import type { BudgetRepository, LedgerPort, RuecklagenAusbuchung, RuecklagenRepository } from "../ports";
import { mitNeuemZiel } from "./ruecklagenform";

/**
 * Darf an dieser Kategorie eine Rücklage hängen? Nicht an der eines Budgets, gleich welcher Art:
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
  if (budgets.some((b) => b.kategorieId === kategorieId)) {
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
  /**
   * Ab welchem Monat (`YYYY-MM`) ein GEÄNDERTES Ziel oder eine geänderte Frist gilt
   * (`zielFortfuehren`). Fehlt er, gelten sie seit dem Beginn. Beim Anlegen nicht gelesen.
   */
  zielAb?: string;
  beginn: string; // ISO
  /** Pflicht beim Anlegen und beim Speichern (Kopf der Datei). */
  kategorieId?: string;
  /** Zahlungskonto, auf dem die Rücklage tatsächlich liegt. */
  kontoId?: string;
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
  /**
   * Nur beim ANLEGEN einer Sparrate: was am Beginn schon da ist. Es kostet keinen Monat
   * (`Ruecklage.anfangsbestand`); `ziel` ist dann nur, was die Raten noch bringen sollen.
   * Beim Bearbeiten bleibt der gespeicherte.
   */
  anfangsbestand?: Cent;
  /**
   * Der Altbestand (ohne Kategorie, ohne Fundfenster) wird auf ausdrücklichen Wunsch ein
   * Sparziel ohne Kategorie: das Speichern setzt `findetAb` auf `heute`. Nur beim
   * BEARBEITEN eines Altbestands; sonst weist `ruecklageAktualisieren` es ab. Ohne die
   * Angabe bleibt der Altbestand, was er ist — es wird nie still umgestellt.
   */
  alsSparzielFuehren?: boolean;
}

/**
 * Prüft Kauf und Nutzungsdauer und baut daraus die Angabe an der Rücklage.
 *
 * Eine Rücklage steht für EINEN Gegenstand (je Gegenstand eine Rücklage, ADR-0006); mit
 * dem Kauf schliesst man sie ab und beginnt neu.
 */
function kaufPruefen(e: RuecklagenEingabe): Kaufangabe | undefined {
  const datum = e.kaufDatum?.trim() || undefined;
  const preis = e.kaufPreis || undefined;
  const monate = e.nutzungsdauerMonate == null || Number.isNaN(e.nutzungsdauerMonate) ? undefined : Math.round(Number(e.nutzungsdauerMonate)) || undefined;
  if (datum == null && preis == null && monate == null) return undefined;
  if (datum == null || preis == null || monate == null) throw new FachlicherFehler("ruecklage.kaufUnvollstaendig");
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
function gruppePruefen(gruppe: Ruecklagengruppe, kauf: Kaufangabe | undefined): Ruecklagengruppe {
  if (gruppe !== "wertverlust") return "sparrate";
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
  // Die Kategorie ist FREIWILLIG (seit 2026-12-01). Mit ihr findet eine Sparrate die
  // Ausgaben dort von selbst; ohne sie trägt sie, was man ihr an der Buchung zuordnet.
  // Ein Wertverlust findet nichts — ihm gehört die Buchung seines Kaufs.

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
function planFuer(e: RuecklagenEingabe, gruppe: Ruecklagengruppe): { gruppe: Ruecklagengruppe; kauf: Kaufangabe | undefined; plan?: Wertverlustvorgabe } {
  const roh = kaufPruefen(e);
  const geprueft = gruppePruefen(gruppe, roh);
  // An einer Sparrate ruhen die Kaufangaben; die Buchung des Kaufs ruht nicht mit — sie
  // wirkt nur an einem Wertverlust, und eine ruhende Verknüpfung sähe niemand mehr.
  const kauf = roh && geprueft !== "wertverlust" ? { datum: roh.datum, preis: roh.preis, nutzungsdauerMonate: roh.nutzungsdauerMonate } : roh;
  if (geprueft !== "wertverlust" || !kauf) return { gruppe: geprueft, kauf };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.beginn)) throw new FachlicherFehler("beginn.ungueltig");
  return { gruppe: geprueft, kauf, plan: wertverlustplan(kauf, e.beginn) };
}

/**
 * Legt eine Rücklage an. Mit ihrer Kategorie findet sie ihre Ausgaben ab ihrem Beginn —
 * eine neue Rücklage hat keine Vergangenheit, die sich verschieben könnte.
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
  const w = planFuer(e, e.gruppe ?? "sparrate");
  const gebaut = baue(e, crypto.randomUUID(), w.plan);
  await kaufbuchungPruefen(repo, ledger, w.kauf?.buchungId, undefined);
  await kategoriePruefen(budgetRepo, gebaut.kategorieId);
  if (e.anfangsbestand != null && (!istCent(e.anfangsbestand) || e.anfangsbestand < 0)) throw new FachlicherFehler("ruecklage.angespartUngueltig");
  const r: Ruecklage = {
    ...gebaut,
    ...(w.gruppe === "sparrate" && e.anfangsbestand ? { anfangsbestand: e.anfangsbestand } : {}),
    rate: undefined,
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
 * Das Ziel beim Bearbeiten: was davon seit dem Beginn gilt und was ab einem Monat.
 *
 * Eine Änderung mit `zielAb` lässt die Monate davor, wie sie sind (`mitNeuemZiel`). Ohne ihn —
 * ein Gerät der Leitung 12, eine Rücklage zum Ausbuchen — gilt das Ziel wie früher seit dem
 * Beginn. Ein neuer Beginn und ein Wechsel der Form oder Art rechnen ohnehin alles neu, dann ebenso.
 *
 * **Hat sich das Ziel schon einmal ab einem Monat geändert, geht nur noch der erste Weg.** Ein
 * anderer Beginn, ein fester Betrag, ein Wertverlust oder ein Ziel seit dem Beginn schrieben die
 * Monate um, die die Reihe gerade festhält; das wird abgewiesen statt still getan.
 */
function zielFortfuehren(vorher: Ruecklage | undefined, neu: Ruecklage, zielAb: string | undefined): Ruecklage {
  if (!vorher) return neu;
  const beginn = neu.beginn.slice(0, 7);
  const alterBeginn = vorher.beginn.slice(0, 7);
  const reihe = vorher.zielaenderungen ?? [];
  const bleibt: Ruecklage = { ...neu, ...(reihe.length > 0 ? { zielaenderungen: reihe } : {}) };
  const gleicheForm = beginn === alterBeginn && [neu, vorher].every((r) => ruecklagengruppe(r) === "sparrate" && hatZiel(r));

  if (gleicheForm && zielAb !== undefined && !istAltbestand(vorher)) {
    const ab = zielAb > beginn ? zielAb : beginn;
    const alt: Ruecklage = { ...bleibt, ziel: vorher.ziel, fristMonate: vorher.fristMonate };
    const vorgabe = { ziel: (neu.anfangsbestand ?? 0) + (neu.ziel as Cent), bis: monatPlus(beginn, neu.fristMonate as number) };
    const gilt = zielIm(alt, ab);
    return gilt.ziel === vorgabe.ziel && gilt.bis === vorgabe.bis ? alt : mitNeuemZiel(alt, ab, vorgabe);
  }
  const betroffen = laufendeZielaenderungen(vorher).length > 0 || reihe.some((a) => a.abMonat > beginn);
  const unveraendert = gleicheForm && neu.ziel === vorher.ziel && neu.fristMonate === vorher.fristMonate;
  if (betroffen && !unveraendert) throw new FachlicherFehler("ruecklage.zielGeaendert");
  return bleibt;
}

/**
 * Aktualisiert eine Rücklage (ID erhalten).
 *
 * Vier Dinge trägt die Eingabe nicht, und sie dürfen beim Bearbeiten nicht verloren gehen:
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
 *   • Die Änderungen des Ziels sind auch eine Reihe (`zielFortfuehren`).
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
  // verliert den Anfangsbestand — er gehörte der Sache, nicht der Rate. Der einer Sparrate ist
  // eingetragen und bleibt: ein Speichern, das ihn nicht nennt, nähme ihn sonst still weg.
  const w = planFuer(e, e.gruppe ?? vorher?.gruppe ?? "sparrate");
  const gebaut = baue(e, ruecklageId, w.plan);
  await kaufbuchungPruefen(repo, ledger, w.kauf?.buchungId, vorher);
  if (gebaut.kategorieId !== vorher?.kategorieId) await kategoriePruefen(budgetRepo, gebaut.kategorieId);
  const reihe = vorher?.raten ?? [];
  const nachgetragen = !!gebaut.kategorieId && !vorher?.kategorieId;
  // Die Umstellung des Altbestands ist eine Entscheidung des Nutzers, keine Folge des
  // Speichers: ohne Kategorie erfände ihm ein Fundfenster still das Abschliessen statt
  // des Ausbuchens. Ab `heute` und nicht ab dem Beginn, damit kein vergangener Monat
  // anders rechnet; Ausbuchungen und Stand bleiben, wie sie sind (`ruecklagenGeschichte`).
  if (e.alsSparzielFuehren && !(vorher && istAltbestand(vorher))) throw new FachlicherFehler("ruecklage.keinAltbestand");
  const findetAb = nachgetragen || e.alsSparzielFuehren ? heute : vorher?.findetAb;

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
  const mitgebracht = w.gruppe === "sparrate" && vorher && ruecklagengruppe(vorher) === "sparrate" ? vorher.anfangsbestand : undefined;
  const r = zielFortfuehren(
    vorher,
    {
      ...gebaut,
      ...(mitgebracht ? { anfangsbestand: mitgebracht } : {}),
      rate: undefined,
      kauf: w.kauf,
      gruppe: w.gruppe,
      findetAb,
      raten,
    },
    e.zielAb,
  );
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
  // Eine Rücklage MIT Kategorie hat ihre Ausgaben schon gefunden; sie wird abgeschlossen
  // (`ruecklageAbschliessen`), nicht mit einer Buchung ausgebucht. Verknüpfte man hier
  // eine Buchung ihrer Kategorie, zählte dieselbe Ausgabe nach der alten Regel UND über
  // die Kategorie — das Ausbuchen bleibt dem Altbestand (Paket 5, ADR-0006).
  // Ebenso ein Sparziel ohne Kategorie (es trägt, was ihm zugeordnet ist) und ein
  // Wertverlust: ihm gehört die Buchung seines Kaufs — nicht eine, die hier verknüpft wird.
  if (!istAltbestand(ruecklage)) throw new FachlicherFehler("ruecklage.abschliessenStattAusbuchen");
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
