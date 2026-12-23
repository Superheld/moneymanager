// Eine Rücklage anlegen und ändern, wie es die neue Oberfläche tut. Neben `ruecklagenPflege`,
// das weiter die alte Maske bedient: dort kommt beim Ändern jedes Feld herein, hier nur die
// Kennung und was sich ändert; gelesen wird der frische Stand, und was nicht genannt ist, bleibt.
//
// Wert und Haltbarkeit eines Wertverlusts, die Kategorie und der Wechsel zwischen Ziel und festem
// Betrag gehen hier nicht: sie bleiben der alten Maske.

import { FachlicherFehler, hatZiel, istAktiv, istAltbestand, istCent, laufendeZielaenderungen, monatsRuecklageIm, ruecklagengruppe, zielGesamt, zielmonat, type Cent } from "../../core";
import type { BudgetRepository, KategorieRepository, RuecklagenRepository, ZahlungskontoRepository } from "../ports";
import { formBauen, mitNeuemZiel, MONAT, type Ruecklagenform } from "./ruecklagenform";
import { ruecklageAnlegen } from "./ruecklagenPflege";

export interface NeueRuecklage {
  readonly name: string;
  readonly form: Ruecklagenform;
  /** Der erste Monat, „YYYY-MM"; er darf vergangen sein. */
  readonly seit: string;
  /** Was in dem Monat schon da war. Es kostet keinen Monat. */
  readonly angespart?: Cent;
  /** Fehlt es, liegt sie auf keinem Konto. */
  readonly kontoId?: string;
  /** Mit ihr trägt sie die Ausgaben dort von selbst, sonst nur, was ihr zugeordnet wird. */
  readonly kategorieId?: string;
}

export interface RuecklageErstellenDeps {
  readonly ruecklagenRepo: RuecklagenRepository;
  readonly kategorieRepo: KategorieRepository;
  readonly kontoRepo: ZahlungskontoRepository;
  readonly budgetRepo: BudgetRepository;
}

/** Gibt die Kennung zurück. */
export async function ruecklageErstellen(deps: RuecklageErstellenDeps, e: NeueRuecklage): Promise<string> {
  const form = formBauen(e.form, e.seit, e.angespart);
  const [konten, kategorien] = await Promise.all([deps.kontoRepo.alle(), deps.kategorieRepo.alle()]);
  if (e.kontoId !== undefined && !konten.some((k) => k.id === e.kontoId && istAktiv(k))) throw new FachlicherFehler("konto.waehlen");
  if (e.kategorieId !== undefined && kategorien.find((k) => k.id === e.kategorieId)?.defaultCharakter !== "Aufwand") throw new FachlicherFehler("kategorie.waehlen");
  const r = await ruecklageAnlegen(
    deps.ruecklagenRepo,
    { bezeichnung: e.name, gruppe: "sparrate", beginn: `${e.seit}-01`, ...form, anfangsbestand: e.angespart, kontoId: e.kontoId, kategorieId: e.kategorieId },
    deps.budgetRepo,
  );
  return r.id;
}

/** Nur was genannt ist, ändert sich. */
export interface Ruecklagenaenderung {
  readonly name?: string;
  /** Bei einem festen Betrag: je Monat, gültig ab einem Monat; davor bleibt jeder, wie er war. */
  readonly jeMonat?: { readonly cent: Cent; readonly abMonat: string };
  /**
   * Bei einem Ziel: das ganze Ziel und der Monat, in dem es da sein soll, gültig ab einem Monat.
   * Was bis dahin zurückgelegt ist, bleibt, und der Rest verteilt sich auf die Monate danach.
   *
   * Ohne `abMonat` gilt es seit dem Beginn, auch für die Monate, die schon vorbei sind: so
   * schickt es ein Gerät der Leitung 12, und so bleibt es für eine Rücklage, die noch ausgebucht
   * wird. Hat sich das Ziel schon einmal ab einem Monat geändert, geht das nicht mehr.
   */
  readonly ziel?: { readonly cent: Cent; readonly bis: string; readonly abMonat?: string };
  /** `null`: auf keinem Konto. */
  readonly kontoId?: string | null;
}

export async function ruecklageAendern(
  deps: Pick<RuecklageErstellenDeps, "ruecklagenRepo" | "kontoRepo">,
  ruecklageId: string,
  { name, jeMonat, ziel, kontoId }: Ruecklagenaenderung,
): Promise<void> {
  const [ruecklagen, konten] = await Promise.all([deps.ruecklagenRepo.alle(), deps.kontoRepo.alle()]);
  const r = ruecklagen.find((x) => x.id === ruecklageId);
  if (!r) throw new FachlicherFehler("ruecklage.unbekannt");
  const sparrate = ruecklagengruppe(r) !== "wertverlust";
  const beginn = r.beginn.slice(0, 7);
  let neu = r;
  const raten: { abMonat: string; betrag: Cent }[] = [];

  if (name !== undefined) {
    if (!name.trim()) throw new FachlicherFehler("name.fehlt");
    neu = { ...neu, bezeichnung: name.trim() };
  }
  if (kontoId !== undefined && (kontoId ?? undefined) !== r.kontoId) {
    if (kontoId !== null && !konten.some((k) => k.id === kontoId && istAktiv(k))) throw new FachlicherFehler("konto.waehlen");
    neu = { ...neu, kontoId: kontoId ?? undefined };
  }
  if (ziel !== undefined) {
    // Kommt im Server-Betrieb von aussen: die Oberfläche fragt nur, was zur Rücklage passt.
    if (!sparrate || !hatZiel(r)) throw new Error("Diese Rücklage hat kein Ziel, das sich so ändern lässt");
    if (ziel.abMonat !== undefined) {
      if (istAltbestand(r)) throw new Error("Das Ziel dieser Rücklage gilt seit ihrem Beginn");
      neu = mitNeuemZiel(neu, ziel.abMonat, { ziel: ziel.cent, bis: ziel.bis });
    } else if (ziel.cent !== zielGesamt(r) || ziel.bis !== zielmonat(r)) {
      if (laufendeZielaenderungen(r).length > 0) throw new FachlicherFehler("ruecklage.zielGeaendert");
      neu = { ...neu, ...formBauen({ ziel: ziel.cent, bis: ziel.bis }, beginn, r.anfangsbestand) };
    }
  }
  if (jeMonat !== undefined) {
    if (!sparrate || hatZiel(r)) throw new Error("Diese Rücklage hat keinen festen Betrag je Monat");
    if (!istCent(jeMonat.cent) || jeMonat.cent <= 0) throw new FachlicherFehler("rahmen.groesserNull");
    if (!MONAT.test(jeMonat.abMonat)) throw new FachlicherFehler("ruecklage.rateAbUngueltig");
    if (jeMonat.abMonat < beginn) throw new FachlicherFehler("ruecklage.rateVorBeginn");
    // Ein Eintrag, der nichts ändert, stünde nur als Zeile unter den früheren Beträgen.
    if (monatsRuecklageIm(r, jeMonat.abMonat) !== jeMonat.cent) {
      // Aus der Zeit vor der Reihe steht der Betrag noch an der Rücklage: er zieht zuerst um,
      // sonst gälte der neue auch für die Monate davor.
      if (!r.raten?.length && r.rate) {
        if (jeMonat.abMonat > beginn) raten.push({ abMonat: beginn, betrag: r.rate });
        neu = { ...neu, rate: undefined };
      }
      raten.push({ abMonat: jeMonat.abMonat, betrag: jeMonat.cent });
    }
  }
  // Zuerst die Raten: bricht es danach ab, gilt schon die Reihe, und `rate` liest niemand mehr.
  for (const x of raten) await deps.ruecklagenRepo.rateSpeichern(r.id, x);
  if (neu !== r) await deps.ruecklagenRepo.speichern(neu);
}
