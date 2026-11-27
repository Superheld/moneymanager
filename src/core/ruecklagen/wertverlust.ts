// Der Wertverlust eines Gegenstands, den eine Rücklage ersetzen soll — nur zum ANZEIGEN.
//
// Der Fall: ein Fernseher, vor zwei Jahren gekauft, hält fünf Jahre. Die Rücklage dafür
// wurde erst später angelegt, ihr Stand beginnt bei null. Daneben soll stehen, wie viel
// der Fernseher bis heute an Wert verloren hat — das ist, was die Rücklage ausgleichen
// soll, und ihr Stand allein sagt das nicht.
//
// **Gerechnet wird damit nichts anderes.** Stand, Raten, Kosten, Ergebnis und
// Kontobelegung lesen `Ruecklage.kauf` nicht; die Umstellungsprobe hält das fest.
//
// **Linear und auf null**, mehr nicht: vom Kaufdatum bis Kaufdatum + Nutzungsdauer steigt
// der Wertverlust gleichmässig von 0 auf den Kaufpreis. Ein Restwert, eine schnellere
// Abnutzung am Anfang oder ein Wiederverkaufswert wären Annahmen, die niemand getroffen
// hat.
//
// **In ganzen Monaten**: der Wertverlust wächst mit jedem vollen Monat seit dem Kauf um
// Kaufpreis ÷ Nutzungsdauer. So steht nach genau zwei von fünf Jahren genau zwei Fünftel
// da, und eine Zahl, die jeden Tag um ein paar Cent springt, sagte nicht mehr.

import { parseIso, tageImMonat } from "../basis/datum";
import type { Cent } from "../basis/geld";
import type { Kaufangabe } from "./ruecklage";

/** Wie viele VOLLE Monate von `von` bis `bis` vergangen sind; 0, wenn `bis` davor liegt. */
function volleMonate(von: string, bis: string): number {
  if (bis < von) return 0;
  const a = parseIso(von);
  const b = parseIso(bis);
  const monate = (b.y - a.y) * 12 + (b.m - a.m);
  // Ein Monat ist voll, wenn der Tag des Kaufs erreicht ist. Endet der Monat früher (Kauf am
  // 31., dann Februar), gilt sein letzter Tag — wie `addMonate`.
  const voll = b.d >= Math.min(a.d, tageImMonat(b.y, b.m));
  return Math.max(0, voll ? monate : monate - 1);
}

/**
 * Der Wertverlust am Tag `am`, positiv, in Cent: Kaufpreis × volle Monate seit dem Kauf ÷
 * Nutzungsdauer, nie mehr als der Kaufpreis, vor dem Kauf 0.
 *
 * Beispiel: Kaufpreis 120000 Cent am 15.03.2024, 60 Monate → am 15.03.2026 (24 volle
 * Monate) zwei Fünftel, 48000 Cent.
 */
export function wertverlustAm(kauf: Kaufangabe, am: string): Cent {
  if (!(kauf.nutzungsdauerMonate > 0) || !(kauf.preis > 0)) return 0;
  const monate = Math.min(volleMonate(kauf.datum, am), kauf.nutzungsdauerMonate);
  return Math.round((kauf.preis * monate) / kauf.nutzungsdauerMonate);
}

/** Ein Punkt der Linie im Verlauf: der Wertverlust am Ende eines Monats. */
export interface Wertverlustpunkt {
  readonly monat: string;
  readonly betrag: Cent;
}

/**
 * Der Wertverlust Monat für Monat in [`vonMonat`, `bisMonat`], ab dem Monat des Kaufs —
 * auch vor dem Beginn der Rücklage, denn verloren hat der Gegenstand seit dem Kauf. Je
 * Monat am letzten Tag (wie der Stand am Monatsende im Verlauf), im Monat von `heute` am
 * Tag `heute`, damit der letzte Punkt die Zahl der Liste ist.
 */
export function wertverlustVerlauf(kauf: Kaufangabe, vonMonat: string, bisMonat: string, heute: string): Wertverlustpunkt[] {
  const kaufmonat = kauf.datum.slice(0, 7);
  const raus: Wertverlustpunkt[] = [];
  let { y, m } = parseIso(`${vonMonat > kaufmonat ? vonMonat : kaufmonat}-01`);
  for (let i = 0; i < 1200; i++) {
    const monat = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
    if (monat > bisMonat) break;
    const letzter = `${monat}-${String(tageImMonat(y, m)).padStart(2, "0")}`;
    const am = heute.slice(0, 7) === monat ? heute : letzter;
    raus.push({ monat, betrag: wertverlustAm(kauf, am) });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return raus;
}

/** Womit ein Wertverlust rechnet, der am Tag `beginn` als Rücklage beginnt (`wertverlustplan`). */
export interface Wertverlustplan {
  /** Was die Sache vor dem Beginn der Rücklage schon verloren hat — ihr Anfangsbestand. */
  readonly anfangsbestand: Cent;
  /** Was sie ab dem Beginn noch verliert — das Ziel der Raten; 0, wenn sie schon nichts mehr wert ist. */
  readonly ziel: Cent;
  /** Wie viele Monate sie ab dem Beginn noch hält — die Frist der Raten. */
  readonly fristMonate: number;
}

/**
 * Ein Wertverlust rechnet VOM WERT ZURÜCK: aus Wert, Stichtag und Haltbarkeit (`Kaufangabe`
 * — am Kauftag ist der Wert der Kaufpreis) folgt, womit die Rücklage beginnt und was sie
 * ab dann zurücklegt.
 *
 * Beispiel: 1.200 am 15.03.2024, hält 60 Monate; die Rücklage beginnt am 20.11.2026
 * (32 volle Monate später). Verloren sind 640 — der Anfangsbestand —, es bleiben 560 über
 * 28 Monate, also 20 im Monat wie von Anfang an.
 *
 * Der Anfangsbestand kostet keinen Monat (`Ruecklage.anfangsbestand`): was vor dem Beginn
 * verloren ging, steht als Stand da und ändert keinen vergangenen Monat. Liegt der
 * Stichtag am oder nach dem Beginn, ist er null, und Ziel und Frist sind Wert und Haltbarkeit.
 */
export function wertverlustplan(kauf: Kaufangabe, beginn: string): Wertverlustplan {
  const vergangen = Math.max(0, Math.min(volleMonate(kauf.datum, beginn), kauf.nutzungsdauerMonate));
  const anfangsbestand = wertverlustAm(kauf, beginn);
  return { anfangsbestand, ziel: kauf.preis - anfangsbestand, fristMonate: kauf.nutzungsdauerMonate - vergangen };
}

/** Was eine Zeile der Liste neben dem Stand zeigt. */
export interface Wertverlust {
  /** Der Wertverlust bis heute, positiv. */
  readonly bisHeute: Cent;
  /** Um wie viel der Stand darunter liegt; 0, wenn er reicht. */
  readonly fehlt: Cent;
  /** Der Kaufpreis — die ganze Länge des Balkens, an dem Stand und Wertverlust stehen. */
  readonly kaufpreis: Cent;
  /**
   * Was ein Verkauf der Sache bringen müsste, damit er zusammen mit dem Zurückgelegten den
   * Kaufpreis wieder ergibt: Kaufpreis − Stand, nie unter null. Ein Stand im Minus zählt
   * als null — er ist nichts, was beim Ersetzen zur Verfügung stünde, und sein Minus hat
   * seinen Monat schon gekostet.
   */
  readonly verkaufNoetig: Cent;
}

/** Wertverlust bis `am`, was der Stand davon nicht deckt, und was ein Verkauf bringen müsste. */
export function wertverlustNeben(kauf: Kaufangabe, stand: Cent, am: string): Wertverlust {
  const bisHeute = wertverlustAm(kauf, am);
  return {
    bisHeute,
    fehlt: Math.max(0, bisHeute - stand),
    kaufpreis: kauf.preis,
    verkaufNoetig: Math.max(0, kauf.preis - Math.max(0, stand)),
  };
}
