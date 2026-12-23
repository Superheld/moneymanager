// Die Fälligkeit einer Regel, die einem Datum am nächsten liegt.
//
// Eigene Datei, weil zwei Stellen dieselbe Messung brauchen und keine der anderen gehört:
// der Zuordnungsvorschlag (`zuordnungsvorschlag.ts`) fragt „könnte diese Buchung
// dazugehören?", die Erkennung eines Umbuchungsvertrags (`umbuchungErkennung.ts`) fragt
// „gehört sie dazu?". Zwei Rechnungen dafür gäben an einem Monatsletzten zwei Antworten.

import { addMonate, monateZwischen, parseIso, tageBis, toIso } from "../basis/datum";
import { RHYTHMUS_MONATE, type Zahlungsregel } from "../basis/zahlungsregel";

/**
 * Die Fälligkeit der Regel, die `datum` am nächsten liegt, samt Abstand in Tagen.
 *
 * `rueckwaerts` verlängert den Takt auch VOR die erste Fälligkeit. Ohne das gibt es dort
 * keine (k ≥ 0): eine Buchung vor dem Start misst sich an der ersten — kurz davor kann
 * sie eine vorgezogene Abbuchung sein, lange davor fällt sie am Abstand heraus. Das ist
 * für eine Zahlung an einen Anbieter richtig. Ein Umbuchungsvertrag wird dagegen oft erst
 * erfasst, wenn der Dauerauftrag längst läuft, und soll die Umbuchungen davor finden;
 * dort zählt, ob die Buchung im TAKT liegt, nicht ob der Vertrag schon eingetragen war.
 */
export function naechstgelegeneFaelligkeit(
  regel: Zahlungsregel,
  datum: string,
  rueckwaerts = false,
): { faelligkeit: string; tage: number } {
  const schritt = RHYTHMUS_MONATE[regel.rhythmus];
  const start = parseIso(regel.startdatum);
  // Aus dem ORIGINAL-Startdatum + k·Schritt, nie iterativ: sonst klebt ein Vertrag ab dem
  // 31. nach dem Februar am 28. (dieselbe Regel wie in `projiziereRegel`). Der Zyklus um
  // das Buchungsdatum herum und seine beiden Nachbarn genügen — weiter weg liegt keine
  // Fälligkeit näher.
  const roh = Math.round(monateZwischen(regel.startdatum, datum) / schritt);
  const k0 = rueckwaerts ? roh : Math.max(0, roh);
  let beste = { faelligkeit: regel.startdatum, tage: tageBis(regel.startdatum, datum) };
  for (const k of [k0 - 1, k0, k0 + 1]) {
    if (k === 0 || (k < 0 && !rueckwaerts)) continue; // k = 0 ist der Startwert oben
    const faelligkeit = toIso(addMonate(start, k * schritt));
    const tage = tageBis(faelligkeit, datum);
    if (Math.abs(tage) < Math.abs(beste.tage)) beste = { faelligkeit, tage };
  }
  return beste;
}

/**
 * Wie viele Tage vor ihrem Termin eine Zahlung eine Fälligkeit höchstens begleicht: ein
 * halbes Vierteljahr.
 *
 * Ohne die Grenze genügte „näher an dieser als an der davor", und das ist beim Jahrestakt
 * ein halbes Jahr. Nach einem Wechsel von monatlich auf jährlich galt so die letzte
 * Monatsrate als die Jahresrate des nächsten Jahres, und die Zahlung fehlte in jeder
 * Vorschau. Eine vorgezogene Abbuchung kommt Tage oder Wochen früher, nicht Monate.
 *
 * Der Wert ist die Hälfte des längsten Vierteljahrs (92 Tage): im monatlichen und im
 * vierteljährlichen Takt greift die Grenze damit nie. Was näher liegt, kann auch hier eine
 * Rate des alten Turnus sein; das entscheidet `Zahlungsregel.turnusSeit`, wo es gesetzt ist.
 */
const HOECHSTENS_VORAUS_TAGE = 46;

/**
 * Die Fälligkeiten einer Regel, zu denen schon eine Zahlung gebucht ist.
 *
 * `zahlungen` sind die Buchungen, die dem Vertrag der Regel ZUGEORDNET sind — die Auswahl
 * trifft, wer aufruft. Die Zuordnung ist die Aussage, die jemand (oder die Erkennung)
 * getroffen hat; ein Betrag, der zufällig passt, ist keine. Hier wird nur noch gemessen,
 * WELCHE Fälligkeit eine solche Zahlung erledigt: die, die ihr am nächsten liegt —
 * dieselbe Messung wie im Zuordnungsvorschlag und in der Erkennung der Umbuchungen.
 *
 * Fünf Dinge daran:
 *
 *   • **Nur die Richtung der Regel zählt.** Eine Erstattung gehört zum Vertrag, ist aber
 *     keine Rate — sie erledigt keine Fälligkeit.
 *   • **Der Takt gilt auch rückwärts** (`rueckwaerts`). Sonst mässe sich jede Zahlung
 *     vor der ersten Fälligkeit an dieser, gleich wie weit sie zurückliegt — und eine
 *     Regel, deren Beginn jemand nach vorn gesetzt hat, gälte als bezahlt, bevor sie
 *     anfängt. Rückwärts verlängert liegt die nächste Fälligkeit nie weiter weg als
 *     einen halben Takt; was dabei vor dem Beginn landet, gibt es in keiner Projektion.
 *   • **Im Voraus zählt sie nur bis `HOECHSTENS_VORAUS_TAGE`.** Kommt sie früher,
 *     begleicht sie nichts.
 *   • **Bis zum Wechsel des Turnus nur, was bis dahin fällig war** (`turnusSeit`). Eine Rate
 *     des alten Turnus ist keine des neuen, auch wenn dessen erste schon am nächsten Tag
 *     folgt. Fälligkeiten bis zum Wechsel begleicht sie weiter: wer den Turnus erst umstellt,
 *     wenn die erste neue Rate schon gebucht ist, hat sie damit bezahlt.
 *   • **Eine Zahlung, die mehr als einen halben Takt zu spät kommt, begleicht ihre
 *     Fälligkeit nicht mehr.** Sie zählt für die FOLGENDE, sobald sie nah genug an ihr
 *     liegt. Das ist die Grenze der Messung, nicht ihr Fehler: an der Buchung steht der
 *     Vertrag, nicht der Termin, für den gezahlt wurde.
 */
export function gebuchteFaelligkeiten(
  regel: Zahlungsregel,
  zahlungen: readonly { readonly datum: string; readonly betrag: number }[],
): Set<string> {
  const gebucht = new Set<string>();
  for (const z of zahlungen) {
    if (Math.sign(z.betrag) !== Math.sign(regel.betrag)) continue;
    const { faelligkeit, tage } = naechstgelegeneFaelligkeit(regel, z.datum, true);
    if (tage < -HOECHSTENS_VORAUS_TAGE) continue;
    if (regel.turnusSeit && z.datum <= regel.turnusSeit && faelligkeit > regel.turnusSeit) continue;
    gebucht.add(faelligkeit);
  }
  return gebucht;
}
