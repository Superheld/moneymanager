// Das Ziel einer Rücklage und seine Änderungen: welcher Betrag in welchem Monat zurückgelegt
// wird. Die EINE Stelle dafür; Soll, Stand, Kosten, Verlauf, Ansprüche und die Vorschau im
// Formular fragen alle hier.
//
// `Ruecklage.ziel` und `fristMonate` sagen, womit sie BEGONNEN hat. Eine Änderung gilt ab einem
// Monat und steht als Reihe daneben (`zielaenderungen`), aus demselben Grund wie die freie Rate:
// sie darf die Monate davor nicht umschreiben. Was bis dahin zurückgelegt ist, bleibt, und nur
// der Rest verteilt sich auf die übrigen Monate.
//
// Beispiel: 1200 in 12 Monaten ab Januar, also 100 im Monat. Im Juli wird das Ziel 1800, das Ende
// bleibt: 600 sind da, 1200 fehlen, sechs Monate sind übrig, also ab Juli 200 im Monat.

import { addMonate, parseIso, toIso } from "../basis/datum";
import type { Cent } from "../basis/geld";
import type { Ruecklage } from "./ruecklage";

/** Ein Ziel, wie es jemand einträgt. */
export interface Zielvorgabe {
  /** ALLES, was am Ende zurückgelegt sein soll, den Anfangsbestand eingeschlossen. */
  readonly ziel: Cent;
  /** Der Monat (`YYYY-MM`), an dessen Erstem es da ist; die letzte Rate liegt im Monat davor. */
  readonly bis: string;
}

/**
 * Ein geändertes Ziel und der Monat, ab dem es gilt. Der Endmonat steht als Monat da und nicht
 * als Zahl von Monaten: er ist, was eingetragen wurde, und hängt an keinem anderen Feld.
 */
export interface Zielaenderung extends Zielvorgabe {
  readonly abMonat: string;
}

/** Was die Rechnung braucht; eine Rücklage und ein Zyklus bringen es beide mit. */
export interface Zielangaben {
  /** Der erste Monat. */
  readonly beginn: string;
  /** Was die Raten vom Beginn an bringen sollten, OHNE den Anfangsbestand. */
  readonly ziel: Cent;
  readonly fristMonate: number;
  readonly anfang?: Cent;
  /** Nur die nach dem Beginn, aufsteigend. */
  readonly aenderungen?: readonly Zielaenderung[];
}

/** Ein Stück, in dem jeden Monat gleich viel zurückgelegt wird. */
interface Zielabschnitt {
  readonly abMonat: string;
  /** Was die Raten davor schon gebracht haben. */
  readonly sockel: Cent;
  /** Was sie ab hier noch bringen; 0, wenn das Ziel schon erreicht ist. Nie negativ. */
  readonly rest: Cent;
  /** Auf so viele Monate verteilt. */
  readonly monate: number;
}

const monatVon = (iso: string): string => iso.slice(0, 7);
export const monatPlus = (monat: string, n: number): string => monatVon(toIso(addMonate(parseIso(`${monat}-01`), n)));

export function monatsabstand(von: string, bis: string): number {
  const [vj, vm] = von.split("-").map(Number);
  const [bj, bm] = bis.split("-").map(Number);
  return bj * 12 + bm - (vj * 12 + vm);
}

/**
 * Anteilig aus dem Rest und auf ihn gedeckelt, nicht Rate mal Monate: sonst fehlte am Ende, was
 * die gerundete Rate liegen lässt. Ein neuer Abschnitt beginnt mit dem, was wirklich da ist,
 * deshalb steht auch nach mehreren Änderungen am Ende auf den Cent das Ziel.
 */
function standNach(a: Zielabschnitt, monat: string): Cent {
  const n = Math.max(0, monatsabstand(a.abMonat, monat) + 1);
  return a.sockel + Math.min(Math.round((a.rest * n) / a.monate), a.rest);
}

/** Der Abschnitt, in dem `monat` liegt; vor dem Beginn der erste. */
function abschnittIm(z: Zielangaben, monat: string): Zielabschnitt {
  let abschnitt: Zielabschnitt = { abMonat: z.beginn, sockel: 0, rest: z.ziel, monate: z.fristMonate };
  for (const a of z.aenderungen ?? []) {
    if (a.abMonat > monat) break;
    const sockel = standNach(abschnitt, monatPlus(a.abMonat, -1));
    abschnitt = {
      abMonat: a.abMonat,
      sockel,
      rest: Math.max(0, a.ziel - (z.anfang ?? 0) - sockel),
      // Ohne Rest ist der Endmonat gleich; er darf dann auch schon vorbei sein.
      monate: Math.max(1, monatsabstand(a.abMonat, a.bis)),
    };
  }
  return abschnitt;
}

/** Was die Raten bis einschliesslich `monat` gebracht haben, ohne den Anfangsbestand. */
export function zielratenBis(z: Zielangaben, monat: string): Cent {
  return standNach(abschnittIm(z, monat), monat);
}

/** Ist das Ziel, das in `monat` gilt, schon vor ihm zurückgelegt? */
export function zielDaVor(z: Zielangaben, monat: string): boolean {
  const a = abschnittIm(z, monat);
  return standNach(a, monatPlus(monat, -1)) >= a.sockel + a.rest;
}

/** Der gerundete Betrag je Monat, der in `monat` gilt; 0, sobald das Ziel da ist. */
export function zielrateIm(z: Zielangaben, monat: string): Cent {
  const a = abschnittIm(z, monat);
  return zielDaVor(z, monat) ? 0 : Math.round(a.rest / a.monate);
}

// ── An der Rücklage ──────────────────────────────────────────────────────────────────

/**
 * Die Änderungen des LAUFENDEN Zyklus. Die Reihe trägt auch die der abgeschlossenen, damit deren
 * Monate weiter kosten, was sie gekostet haben; welche wohin gehört, sagt der Monat (`zyklen`).
 */
export function laufendeZielaenderungen(r: Pick<Ruecklage, "beginn" | "zielaenderungen">): readonly Zielaenderung[] {
  return (r.zielaenderungen ?? []).filter((a) => a.abMonat > monatVon(r.beginn));
}

/** Nur für eine Rücklage mit Ziel und Frist (`hatZiel`). */
export function zielangaben(r: Ruecklage): Zielangaben {
  return {
    beginn: monatVon(r.beginn),
    ziel: r.ziel as Cent,
    fristMonate: r.fristMonate as number,
    anfang: r.anfangsbestand,
    aenderungen: laufendeZielaenderungen(r),
  };
}

/**
 * Jedes Ziel des laufenden Zyklus mit dem Monat, ab dem es gilt; das erste ist das vom Beginn.
 * Nur für eine Rücklage mit Ziel und Frist.
 */
export function zielreihe(r: Ruecklage): readonly [Zielaenderung, ...Zielaenderung[]] {
  const beginn = monatVon(r.beginn);
  return [
    { abMonat: beginn, ziel: (r.anfangsbestand ?? 0) + (r.ziel as Cent), bis: monatPlus(beginn, r.fristMonate as number) },
    ...laufendeZielaenderungen(r),
  ];
}

/** Das Ziel, das in `monat` gilt; davor das vom Beginn. */
export function zielIm(r: Ruecklage, monat: string): Zielvorgabe {
  const reihe = zielreihe(r);
  let treffer = reihe[0];
  for (const a of reihe) if (a.abMonat <= monat) treffer = a;
  return treffer;
}

/** Das Ziel, auf das sie zuletzt hinausläuft, auch wenn es erst später gilt. */
export function letztesZiel(r: Ruecklage): Zielvorgabe {
  const reihe = zielreihe(r);
  return reihe[reihe.length - 1]!;
}

/**
 * Dieselbe Rücklage, mit diesem Ziel ab `abMonat`. Die Monate davor bleiben, wie sie sind; eine
 * spätere Änderung fällt weg, denn „ab" heisst von da an. Ab dem Beginn gibt es kein Davor: dann
 * ist es das Ziel, mit dem sie begonnen hat.
 */
export function mitZielAb(r: Ruecklage, abMonat: string, { ziel, bis }: Zielvorgabe): Ruecklage {
  const beginn = monatVon(r.beginn);
  const alle = r.zielaenderungen ?? [];
  if (abMonat <= beginn) {
    const [start, ...spaeter] = zielreihe(r);
    if (spaeter.length === 0 && start.ziel === ziel && start.bis === bis) return r;
    return { ...r, ziel: ziel - (r.anfangsbestand ?? 0), fristMonate: monatsabstand(beginn, bis), zielaenderungen: alle.filter((a) => a.abMonat <= beginn) };
  }
  const davor = alle.filter((a) => a.abMonat < abMonat);
  const galt = zielIm({ ...r, zielaenderungen: davor }, abMonat);
  const gleich = galt.ziel === ziel && galt.bis === bis;
  if (gleich && davor.length === alle.length) return r;
  return { ...r, zielaenderungen: gleich ? davor : [...davor, { abMonat, ziel, bis }] };
}
