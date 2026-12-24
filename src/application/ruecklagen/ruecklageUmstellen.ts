// Was an einer Rücklage seltener wechselt: die Sache, die sie ersetzt, ihre Kategorie, Ziel oder
// fester Betrag, und das Ausbuchen einer von früher. Kennung und Änderung kommen herein, gelesen
// wird der frische Stand, und was nicht genannt ist, bleibt.
//
// Gerechnet und geprüft wird in `ruecklagenPflege`, unverändert: jede dieser Änderungen ist
// dort EIN Speichern der ganzen Rücklage. Diese Datei setzt nur zusammen, was gleich bleibt.

import { FachlicherFehler, hatZiel, istAktiv, istCent, monatsRuecklageIm, ruecklagengruppe, type Cent, type Ruecklage } from "../../core";
import type { LedgerPort } from "../ports";
import { ruecklageAendern, type RuecklageErstellenDeps } from "./ruecklageAendern";
import { formBauen, type Ruecklagenform } from "./ruecklagenform";
import { ruecklageAktualisieren, ruecklageAnlegen, ruecklageAusbuchen, type RuecklagenEingabe } from "./ruecklagenPflege";

export interface RuecklageUmstellenDeps extends RuecklageErstellenDeps {
  readonly ledger: LedgerPort;
}

/** Die Sache, für deren Ersatz zurückgelegt wird. */
export interface Ersatzsache {
  readonly wert: Cent;
  /** Der Tag, zu dem der Wert gilt; am Kauftag ist er der Kaufpreis. */
  readonly am: string;
  /** So viele Monate hält sie ab dem Tag. */
  readonly haelt: number;
  /** Die Buchung ihres Kaufs: sie zählt dann in kein Budget und kostet ihren Monat nicht mehr. */
  readonly buchungId?: string;
}

export interface NeuerErsatz {
  readonly name: string;
  readonly sache: Ersatzsache;
  readonly kontoId?: string;
}

/** Nur was genannt ist, ändert sich; die Sache ändert sich als Ganzes. */
export interface Ersatzaenderung {
  readonly name?: string;
  /** `null`: auf keinem Konto. */
  readonly kontoId?: string | null;
  readonly sache?: Ersatzsache;
}

const kaufangaben = (s: Ersatzsache): Pick<RuecklagenEingabe, "kaufDatum" | "kaufPreis" | "nutzungsdauerMonate" | "kaufBuchungId"> => ({
  kaufDatum: s.am,
  kaufPreis: s.wert,
  nutzungsdauerMonate: s.haelt,
  kaufBuchungId: s.buchungId,
});

/** Die Rücklage, wie `ruecklageAktualisieren` sie unverändert zurückbekäme. */
function eingabeAus(r: Ruecklage, heute: string): RuecklagenEingabe {
  const [beginn, dieser] = [r.beginn.slice(0, 7), heute.slice(0, 7)];
  const ab = beginn > dieser ? beginn : dieser;
  const fest = ruecklagengruppe(r) !== "wertverlust" && !hatZiel(r);
  return {
    bezeichnung: r.bezeichnung,
    ziel: r.ziel,
    fristMonate: r.fristMonate,
    ...(fest ? { rate: monatsRuecklageIm(r, ab), rateAb: ab } : {}),
    beginn: r.beginn,
    kategorieId: r.kategorieId,
    kontoId: r.kontoId,
    gruppe: ruecklagengruppe(r),
    ...(r.kauf ? kaufangaben({ wert: r.kauf.preis, am: r.kauf.datum, haelt: r.kauf.nutzungsdauerMonate, buchungId: r.kauf.buchungId }) : {}),
  };
}

async function lesen(deps: Pick<RuecklageUmstellenDeps, "ruecklagenRepo">, id: string): Promise<Ruecklage> {
  const r = (await deps.ruecklagenRepo.alle()).find((x) => x.id === id);
  if (!r) throw new FachlicherFehler("ruecklage.unbekannt");
  return r;
}

async function speichern(deps: RuecklageUmstellenDeps, r: Ruecklage, anders: Partial<RuecklagenEingabe>, heute: string): Promise<void> {
  await ruecklageAktualisieren(deps.ruecklagenRepo, r.id, { ...eingabeAus(r, heute), ...anders }, heute, deps.budgetRepo, deps.ledger);
}

async function kontoPruefen(deps: Pick<RuecklageUmstellenDeps, "kontoRepo">, id: string): Promise<void> {
  if (!(await deps.kontoRepo.alle()).some((k) => k.id === id && istAktiv(k))) throw new FachlicherFehler("konto.waehlen");
}

/** Sie beginnt heute, mit dem, was die Sache bis dahin schon verloren hat. Gibt die Kennung zurück. */
export async function ersatzErstellen(deps: RuecklageUmstellenDeps, e: NeuerErsatz, heute: string): Promise<string> {
  if (e.kontoId !== undefined) await kontoPruefen(deps, e.kontoId);
  const r = await ruecklageAnlegen(
    deps.ruecklagenRepo,
    { bezeichnung: e.name, gruppe: "wertverlust", beginn: heute, kontoId: e.kontoId, ...kaufangaben(e.sache) },
    deps.budgetRepo,
    deps.ledger,
  );
  return r.id;
}

export async function ersatzAendern(deps: RuecklageUmstellenDeps, id: string, { name, kontoId, sache }: Ersatzaenderung, heute: string): Promise<void> {
  // Ohne neue Angaben zur Sache wird nichts neu gerechnet.
  if (!sache) return ruecklageAendern(deps, id, { name, kontoId });
  const r = await lesen(deps, id);
  if (ruecklagengruppe(r) !== "wertverlust") throw new Error("Diese Rücklage ersetzt keine Sache");
  if (kontoId && kontoId !== r.kontoId) await kontoPruefen(deps, kontoId);
  await speichern(
    deps,
    r,
    { ...(name !== undefined ? { bezeichnung: name } : {}), ...(kontoId !== undefined ? { kontoId: kontoId ?? undefined } : {}), ...kaufangaben(sache) },
    heute,
  );
}

/**
 * Welche Ausgaben sie von selbst trägt; `null`: keine, nur was ihr zugeordnet wird. Eine andere
 * gilt für dieselbe Zeit wie die bisherige, also auch für vergangene Monate, eine nachgetragene
 * erst ab heute. Bei einem Ersatz lässt sich eine von früher nur lösen.
 */
export async function ruecklageKategorieAendern(deps: RuecklageUmstellenDeps, id: string, kategorieId: string | null, heute: string): Promise<void> {
  const r = await lesen(deps, id);
  if (kategorieId === (r.kategorieId ?? null)) return;
  if (kategorieId !== null) {
    const passt = (await deps.kategorieRepo.alle()).find((k) => k.id === kategorieId)?.defaultCharakter === "Aufwand";
    if (!passt || ruecklagengruppe(r) === "wertverlust") throw new FachlicherFehler("kategorie.waehlen");
  }
  await speichern(deps, r, { kategorieId: kategorieId ?? undefined }, heute);
}

/**
 * Vom Ziel zum festen Betrag oder umgekehrt, seit ihrem Beginn. Hat sich das Ziel schon einmal ab
 * einem Monat geändert, weist `ruecklageAktualisieren` es ab.
 */
export async function ruecklageFormAendern(deps: RuecklageUmstellenDeps, id: string, form: Ruecklagenform, heute: string): Promise<void> {
  const r = await lesen(deps, id);
  if (ruecklagengruppe(r) === "wertverlust" || hatZiel(r) === "ziel" in form) throw new Error("Diese Rücklage lässt sich so nicht umstellen");
  const beginn = r.beginn.slice(0, 7);
  await speichern(deps, r, { ziel: undefined, fristMonate: undefined, rate: undefined, ...formBauen(form, beginn, r.anfangsbestand), rateAb: beginn }, heute);
}

/** Eine von früher wird ab heute ein gewöhnliches Sparziel: Buchungen lassen sich zuordnen, und am Ende wird sie abgeschlossen. */
export async function ruecklageAlsSparziel(deps: RuecklageUmstellenDeps, id: string, heute: string): Promise<void> {
  await speichern(deps, await lesen(deps, id), { alsSparzielFuehren: true }, heute);
}

export interface Ausbuchung {
  readonly datum: string;
  /** Die Buchung, mit der das Geld ausgegeben wurde; mit ihr zählt ihr Betrag. */
  readonly buchungId?: string;
  /** Ohne Buchung: was ausgegeben wurde. */
  readonly betrag?: Cent;
  /** Mit Ziel: das für das nächste Mal. */
  readonly ziel?: Cent;
}

/** Nur für eine von früher. Mit Ziel beginnt sie danach von vorn, sonst ist sie erledigt. */
export async function altruecklageAusbuchen(
  deps: Pick<RuecklageUmstellenDeps, "ruecklagenRepo" | "ledger">,
  id: string,
  e: Ausbuchung,
): Promise<void> {
  if (e.betrag !== undefined && (!istCent(e.betrag) || e.betrag <= 0)) throw new FachlicherFehler("betrag.groesserNull");
  if (e.ziel !== undefined && !istCent(e.ziel)) throw new FachlicherFehler("ziel.groesserNull");
  await ruecklageAusbuchen(deps.ruecklagenRepo, deps.ledger, await lesen(deps, id), { datum: e.datum, betrag: e.betrag, istbuchungId: e.buchungId, ziel: e.ziel });
}
