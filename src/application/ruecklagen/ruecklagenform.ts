// Was jemand über das Zurücklegen einträgt, als Rücklage: bis zu einem Ziel oder jeden Monat
// ein fester Betrag. Eine Stelle für das Anlegen, das Ändern und die Vorschau im Formular, damit
// vor dem Speichern dieselbe Zahl dasteht wie danach.

import { FachlicherFehler, istCent, monateZwischen, monatsRuecklage, ruecklagenstand, type Cent, type Ruecklage } from "../../core";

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
