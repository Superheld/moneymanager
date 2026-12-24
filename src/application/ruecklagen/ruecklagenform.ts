// Was jemand über das Zurücklegen einträgt, als Rücklage: bis zu einem Ziel oder jeden Monat
// ein fester Betrag. Eine Stelle für das Anlegen, das Ändern und die Vorschau im Formular, damit
// vor dem Speichern dieselbe Zahl dasteht wie danach.

import {
  FachlicherFehler,
  hatZiel,
  istCent,
  letztesZiel,
  mitZielAb,
  monateZwischen,
  monatsabstand,
  monatsRuecklage,
  monatsRuecklageIm,
  ruecklagenstand,
  zielIm,
  zurueckgelegtVor,
  type Cent,
  type Ruecklage,
  type Zielaenderung,
  type Zielvorgabe,
} from "../../core";

export const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;

export type Ruecklagenform =
  /** `ziel` ist alles, was am Ende da sein soll, das Angesparte vom Anfang eingeschlossen; `bis` der Monat, in dem es da ist. */
  | { readonly ziel: Cent; readonly bis: string }
  | { readonly jeMonat: Cent };

/** Das Ziel der Raten und ihre Frist, oder die Rate; geprüft. */
export function formBauen(form: Ruecklagenform, seit: string, angespart: Cent = 0): Pick<Ruecklage, "ziel" | "fristMonate" | "rate"> {
  if (!MONAT.test(seit)) throw new FachlicherFehler("beginn.ungueltig");
  if (!istCent(angespart) || angespart < 0) throw new FachlicherFehler("ruecklage.angespartUngueltig");
  if ("jeMonat" in form) {
    if (!istCent(form.jeMonat) || form.jeMonat <= 0) throw new FachlicherFehler("rahmen.groesserNull");
    return { rate: form.jeMonat };
  }
  if (!istCent(form.ziel) || form.ziel <= 0) throw new FachlicherFehler("ziel.groesserNull");
  if (!MONAT.test(form.bis) || form.bis <= seit) throw new FachlicherFehler("ruecklage.bisVorBeginn");
  if (form.ziel <= angespart) throw new FachlicherFehler("ruecklage.zielSchonDa");
  return { ziel: form.ziel - angespart, fristMonate: monateZwischen(`${seit}-01`, `${form.bis}-01`) };
}

/** Was das Formular vor dem Speichern dazu sagt. */
export interface Ruecklagenplan {
  readonly jeMonat: Cent;
  /** Was heute dann da wäre; 0 vor dem Beginn. */
  readonly heute: Cent;
}

export interface Planeingabe {
  readonly form: Ruecklagenform;
  readonly seit: string;
  readonly angespart?: Cent;
  /** Was seit dem Beginn schon entnommen ist. */
  readonly ausgegeben?: Cent;
}

/** `null`, solange die Angaben keine Rücklage ergeben; warum, sagt das Speichern. */
export function ruecklagenplan({ form, seit, angespart, ausgegeben = 0 }: Planeingabe, heute: string): Ruecklagenplan | null {
  try {
    const r: Ruecklage = { id: "", bezeichnung: "", beginn: `${seit}-01`, ...formBauen(form, seit, angespart), anfangsbestand: angespart };
    return { jeMonat: monatsRuecklage(r), heute: ruecklagenstand(r, [], [], heute).stand - ausgegeben };
  } catch {
    return null;
  }
}

/**
 * Dieselbe Rücklage mit einem anderen Ziel ab `abMonat`; geprüft. Was bis dahin zurückgelegt
 * ist, bleibt, und nur der Rest verteilt sich (`mitZielAb`). Ist schon so viel da, ist sie
 * fertig, und der Endmonat ist gleich; sonst muss nach `abMonat` ein Monat übrig sein.
 */
export function mitNeuemZiel(r: Ruecklage, abMonat: string, neu: Zielvorgabe): Ruecklage {
  const beginn = r.beginn.slice(0, 7);
  if (!MONAT.test(abMonat)) throw new FachlicherFehler("ruecklage.rateAbUngueltig");
  if (abMonat < beginn) throw new FachlicherFehler("ruecklage.rateVorBeginn");
  if (abMonat === beginn) {
    formBauen(neu, beginn, r.anfangsbestand);
  } else {
    if (!istCent(neu.ziel) || neu.ziel <= 0) throw new FachlicherFehler("ziel.groesserNull");
    if (!MONAT.test(neu.bis)) throw new FachlicherFehler("ruecklage.rateAbUngueltig");
    if (neu.bis <= abMonat && neu.ziel > zurueckgelegtVor(r, abMonat)) throw new FachlicherFehler("ruecklage.bisVorGiltAb");
  }
  return mitZielAb(r, abMonat, neu);
}

/** Was eine Änderung des Ziels bewirkt, bevor sie gespeichert ist. */
export interface Zielaenderungsplan {
  /** Was am Ersten des Monats, ab dem sie gilt, schon zurückgelegt ist. */
  readonly bleibt: Cent;
  /** Ab dann; 0, wenn das Ziel damit schon erreicht ist. */
  readonly jeMonat: Cent;
  /** Was damit heute zurückgelegt wäre; anders als bisher nur, wenn sie für vergangene Monate gilt. */
  readonly heute: Cent;
}

/** `ziele` ist die Reihe des Blatts, das erste das vom Beginn. `null`, solange es so nicht geht. */
export function zielaenderungsplan(
  { ziele, angespart }: { readonly ziele: readonly Zielaenderung[]; readonly angespart?: Cent },
  abMonat: string,
  neu: Zielvorgabe,
  heute: string,
): Zielaenderungsplan | null {
  const [start, ...zielaenderungen] = ziele;
  if (!start) return null;
  try {
    const bisher: Ruecklage = { id: "", bezeichnung: "", beginn: `${start.abMonat}-01`, ...formBauen(start, start.abMonat, angespart), anfangsbestand: angespart, zielaenderungen };
    const r = mitNeuemZiel(bisher, abMonat, neu);
    return { bleibt: zurueckgelegtVor(r, abMonat), jeMonat: monatsRuecklageIm(r, abMonat), heute: zurueckgelegtVor(r, heute.slice(0, 7)) };
  } catch {
    return null;
  }
}

/**
 * Ziel und Frist, wie `ruecklagenPflege` sie nimmt: ohne das am Anfang Angesparte, die Frist ab dem
 * Beginn. Mit `monat` das Ziel, das dann gilt, sonst das letzte. Leer ohne Ziel.
 */
export function zielfelder(r: Ruecklage, monat?: string): { readonly ziel?: Cent; readonly fristMonate?: number } {
  if (!hatZiel(r)) return { ziel: r.ziel, fristMonate: r.fristMonate };
  const { ziel, bis } = monat === undefined ? letztesZiel(r) : zielIm(r, monat);
  return { ziel: ziel - (r.anfangsbestand ?? 0), fristMonate: monatsabstand(r.beginn.slice(0, 7), bis) };
}
