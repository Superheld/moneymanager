// Konto-Register — die kontozentrische Sicht (wie ein Kontoauszug): die gebuchten
// Ist-Buchungen eines Kontos mit laufendem Saldo aus dem Anfangsbestand. Reine Funktion,
// kein IO.
//
// **Die Vorschau der kommenden Fälligkeiten stand bis 2026-12-04 mit hier** (`geplant`,
// `vorschauAlleKonten`) und liegt jetzt bei den Verträgen
// (`vertraege/offeneFaelligkeiten.ts`). Welche Fälligkeit noch offen ist, entscheidet
// die Zuordnung einer Buchung zu ihrem Vertrag — und die Buchung kennt keinen Vertrag
// über sich. Hier konnte die Vorschau deshalb nur ab heute projizieren, und eine Rate,
// die schon gebucht war, stand noch einmal als kommend da. Der Kontoauszug zeigte sie
// seit 2026-08-27 ohnehin nicht mehr.

import type { Cent } from "../basis/geld";
import { addTage, parseIso, toIso } from "../basis/datum";
import type { Charakter } from "../basis/zahlungsregel";
import type { Zahlungskonto } from "../konten/konto";
import type { IstBuchung } from "./istbuchung";

/** Eine Zeile im Konto-Register — eine gebuchte Ist-Buchung. */
export interface RegisterZeile {
  readonly datum: string; // ISO
  readonly bezeichnung: string;
  readonly betrag: Cent; // vorzeichenbehaftet
  readonly charakter: Charakter;
  readonly kategorieId?: string;
  /** Laufender Saldo NACH dieser Zeile. */
  readonly saldo: Cent;
  /**
   * Die Buchung ist gebucht, ihr Buchungstag liegt aber NACH `heute`. Das gibt es wirklich — manche Banken vergeben den Buchungstag von morgen
   * fuer eine heute veranlasste Ueberweisung und fuehren sie schon im Saldo. Solche
   * Zeilen stehen deshalb im Register und in seinem Stand: sie sind keine Vorhersage,
   * sie sind passiert.
   *
   * Ohne dieses Merkmal sehen sie im Auszug aus wie jede andere gebuchte Zeile und
   * stehen oberhalb des „heute"-Trenners, obwohl ihr Datum dahinter liegt.
   */
  readonly zukuenftig?: boolean;
  readonly istId?: string;
  readonly quelle?: IstBuchung["quelle"];
  /** Bei Umbuchung: die beiden Beine verknüpfende ID bzw. das Gegenkonto. */
  readonly transferId?: string;
  readonly gegenkontoId?: string;
}

export interface KontoRegister {
  readonly gebucht: RegisterZeile[]; // chronologisch; laufender Saldo ab Anfangsbestand
  /** Realer Stand jetzt = Anfangsbestand + Σ gebuchte Ist. */
  readonly standHeute: Cent;
}

/**
 * Baut das Register für EIN Konto: alle Ist-Buchungen dieses Kontos, chronologisch, mit
 * laufendem Saldo ab `konto.saldo`. `heute` entscheidet nur, welche Zeile als
 * `zukuenftig` markiert ist.
 */
export function kontoRegister(
  konto: Zahlungskonto,
  ist: readonly IstBuchung[],
  heute: string,
): KontoRegister {

  // --- Gebuchtes Ist dieses Kontos, chronologisch ---
  const eigeneIst = ist
    .filter((b) => b.kontoId === konto.id)
    .sort((a, b) => a.datum.localeCompare(b.datum));

  let saldo = konto.saldo;
  const gebucht: RegisterZeile[] = eigeneIst.map((b) => {
    // Rückfalllinie gegen Float-Kontamination aus Altbeständen: der eigentliche
    // Schutz sitzt an der Anwendungsgrenze (istCent). Bei sauberen Minor Units
    // ist das Runden wirkungslos, bei kaputten hält es die Summe wenigstens
    // in Cent statt in Binär-Gleitkomma abzudriften.
    saldo = Math.round(saldo + b.betrag);
    const standardBez = b.gegenkontoId ? "Umbuchung" : "Buchung";
    return {
      datum: b.datum,
      zukuenftig: b.datum > heute,
      bezeichnung: b.notiz ?? standardBez,
      betrag: b.betrag,
      charakter: b.charakter,
      kategorieId: b.kategorieId,
      saldo,
      istId: b.id,
      quelle: b.quelle,
      transferId: b.transferId,
      gegenkontoId: b.gegenkontoId,
    };
  });
  return { gebucht, standHeute: saldo };
}

/** Datum X Tage ab heute (ISO) — Helfer für die Fenster-Beschriftung in der UI. */
export function fensterEnde(heute: string, tage: number): string {
  return toIso(addTage(parseIso(heute), tage));
}
