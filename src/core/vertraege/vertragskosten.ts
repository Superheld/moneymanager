// Was die Verträge kosten, Zahlung für Zahlung: was abging und was noch abgeht.
//
// Eine Rechnung für den laufenden Monat („was geht noch ab?") und für die zwölf Monate eines
// Jahres, damit derselbe Monat an beiden Stellen dieselbe Summe trägt. Nach AUSZAHLUNG, nicht
// nach Kosten (`core/CLAUDE.md`): ein Jahresbeitrag steht ganz in seinem Monat.
//
// - **Zurück zählt, was gebucht ist**, nicht der Plan: ein Vertrag kann früher anders gekostet
//   haben, und eine ausgefallene Rate hat nichts gekostet.
// - **Nach vorn zählt, was `vorschauAlleKonten` erwartet** (überfällig heisst: heute), dazu
//   Buchungen mit einem Tag nach heute. Doppelt steht nichts: eine Buchung am Vertrag erledigt
//   dessen Fälligkeit.
// - **Nur Ausgaben**, dieselbe Auswahl wie die Fixkosten (`pflichtenJeMonat`). Eine Einnahme
//   mindert nichts, und eine Umbuchung kostet nichts. Eine Erstattung an einem solchen Vertrag
//   zählt mit und senkt die Summe.

import type { Cent } from "../basis/geld";
import { addMonate, addTage, monateZwischen, parseIso, tageBis, toIso } from "../basis/datum";
import { RHYTHMUS_MONATE, type Charakter, type Rhythmus, type Zahlungsregel } from "../basis/zahlungsregel";
import { naechsteFaelligkeit } from "../buchung/projektion";
import { gebuchteFaelligkeiten } from "./faelligkeit";
import { vorschauAlleKonten, type VorschauEingabe } from "./offeneFaelligkeiten";

export interface Vertragskosten {
  /** Eindeutig: die Buchung, sonst Vertrag und Fälligkeit. */
  readonly id: string;
  readonly vertragId: string;
  readonly datum: string;
  /** Was es kostet; negativ bei einer Erstattung. */
  readonly kosten: Cent;
  /** Noch nicht abgegangen. */
  readonly offen: boolean;
  /** `datum` ist dann heute. */
  readonly ueberfaelligSeit?: string;
  readonly vorgemerkt?: true;
}

export interface Kosteneingabe extends Omit<VorschauEingabe, "tage" | "buchungen"> {
  readonly buchungen: readonly { readonly id: string; readonly datum: string; readonly betrag: Cent; readonly charakter: Charakter }[];
}

/** Die Zahlungen aller Verträge von `von` bis `bis` (beide Tage zählen), nach Tag. */
export function vertragskosten(e: Kosteneingabe, von: string, bis: string): Vertragskosten[] {
  const regeln = new Map(e.regeln.map((r) => [r.id, r]));
  const charakter = new Map(e.regeln.map((r) => [r.vertragId, r.charakter]));
  const raus: Vertragskosten[] = [];
  for (const b of e.buchungen) {
    const vertragId = e.vertragJeBuchung?.get(b.id);
    // Ein Vertrag ohne Zahlung (Altbestand) sagt nicht, was er ist; dann sagt es die Buchung.
    if (!vertragId || b.datum < von || b.datum > bis || (charakter.get(vertragId) ?? b.charakter) !== "Aufwand") continue;
    raus.push({ id: b.id, vertragId, datum: b.datum, kosten: -b.betrag, offen: b.datum > e.heute });
  }
  if (bis >= e.heute) {
    for (const z of vorschauAlleKonten({ ...e, tage: tageBis(e.heute, bis) })) {
      const regel = z.planRef && regeln.get(z.planRef.quelleId);
      if (!z.planRef || !regel?.vertragId || regel.charakter !== "Aufwand" || z.datum < von) continue;
      raus.push({
        id: `${regel.id}@${z.planRef.faelligkeit}`,
        vertragId: regel.vertragId,
        datum: z.datum,
        kosten: -z.betrag,
        offen: true,
        ...(z.ueberfaelligSeit ? { ueberfaelligSeit: z.ueberfaelligSeit } : {}),
        ...(z.vorgemerkt ? { vorgemerkt: true as const } : {}),
      });
    }
  }
  return raus.sort((a, b) => a.datum.localeCompare(b.datum) || a.id.localeCompare(b.id));
}

// ── Der Takt, vom nächsten Termin aus gesehen ────────────────────────────────────────

/** Die nächste Fälligkeit, die noch niemand bezahlt hat: eine früh bezahlte ist erledigt. */
export function naechsterTermin(
  regel: Zahlungsregel,
  zahlungen: readonly { readonly datum: string; readonly betrag: Cent }[],
  heute: string,
): string | null {
  const bezahlt = gebuchteFaelligkeiten(regel, zahlungen);
  let termin = naechsteFaelligkeit(regel, heute);
  while (termin && bezahlt.has(termin)) termin = naechsteFaelligkeit(regel, toIso(addTage(parseIso(termin), 1)));
  return termin;
}

/**
 * Die erste Zahlung, wenn die nächste an diesem Tag sein soll: dieselbe Reihe, so weit
 * zurück, wie der Vertrag schon läuft (`bisher`).
 *
 * Setzte man den Beginn einfach auf den neuen Tag, verlöre der Plan alles davor. Nicht jeder
 * Monat hat jeden Tag: ein Beginn am 28. Februar meint nicht den 31. März. Genommen wird nur
 * ein Tag, von dem aus der Takt wirklich auf `naechste` trifft.
 */
export function ersteZahlungFuer(naechste: string, rhythmus: Rhythmus, bisher: string): string {
  const schritt = RHYTHMUS_MONATE[rhythmus];
  const ziel = parseIso(naechste);
  for (let k = Math.floor(monateZwischen(bisher, naechste) / schritt); k > 0; k--) {
    const erste = addMonate(ziel, -k * schritt);
    if (toIso(addMonate(erste, k * schritt)) === naechste) return toIso(erste);
  }
  return naechste;
}

/**
 * `Vertragszahlung.turnusSeit` nach einem Speichern: der Tag des Wechsels, wenn sich der Turnus
 * wirklich ändert, sonst, was schon dastand.
 *
 * `naechste` ist die nächste Zahlung, wenn jemand sie dabei nennt. Liegt die Fälligkeit davor
 * noch in der Zukunft, gilt sie als Tag des Wechsels: sie zu überspringen heisst, dass sie
 * erledigt ist, und eine früh gebuchte Rate muss sie dann begleichen dürfen. Beispiel: die
 * Jahresrate vom 10. ist am 3. gebucht, am 5. stellt jemand um und nennt den 10. des nächsten
 * Jahres.
 *
 * Ohne `heute` (ein Gerät, das den Tag noch nicht mitschickt) bleibt, was dastand.
 */
export function turnusSeitFuer(
  bisher: { readonly rhythmus: Rhythmus; readonly turnusSeit?: string } | undefined,
  rhythmus: Rhythmus,
  heute: string | undefined,
  naechste?: string,
): string | undefined {
  if (!bisher || !heute || bisher.rhythmus === rhythmus) return bisher?.turnusSeit;
  if (!naechste) return heute;
  const davor = toIso(addMonate(parseIso(naechste), -RHYTHMUS_MONATE[rhythmus]));
  return davor > heute ? davor : heute;
}
