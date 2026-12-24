// Was die Bank geliefert hat, wird nie gelöscht (Entscheidung des Eigentümers, 2026-12-24).
//
// Die Bank ist die Quelle: eine Buchung von ihr wegzunehmen liesse den Kontostand von ihrem
// abweichen, und nachholen lässt sie sich nur, solange das Institut sie noch vorhält. Weg kann,
// was jemand von Hand angelegt oder aus einer Datei eingelesen hat.
//
// Gefragt wird hier und nicht in der Maske, vor dem ersten Schreiben: jeder Löschweg fragt hier,
// auch der eines Geräts am Server.

import { FachlicherFehler } from "../../core";
import { hatBankbeleg, type Umsatz } from "../import";
import type { BelegeNachBuchung, UmsatzRepository } from "../ports";

type Belege = Pick<BelegeNachBuchung, "zuBuchungen">;

/** Welche dieser Buchungen von der Bank kamen. */
export async function vonDerBank(umsatzRepo: Belege, ids: readonly string[]): Promise<ReadonlySet<string>> {
  return new Set((await umsatzRepo.zuBuchungen(ids)).filter(hatBankbeleg).flatMap((u) => (u.istbuchungId ? [u.istbuchungId] : [])));
}

/** Wirft, wenn eine davon von der Bank kam; dann ist noch nichts geschrieben. */
export async function bankbuchungenSchuetzen(umsatzRepo: Belege, ids: readonly string[]): Promise<void> {
  if ((await vonDerBank(umsatzRepo, ids)).size > 0) throw new FachlicherFehler("buchung.bankBleibt");
}

/**
 * Schreibt den Stand eines Belegs. An ihm hängt, dass eine Buchung von der Bank kam: löste er sich
 * von ihr, stünde sie ohne Herkunft da und liesse sich danach löschen.
 */
export async function belegstandSpeichern(umsatzRepo: UmsatzRepository & BelegeNachBuchung, u: Umsatz): Promise<void> {
  const bisher = await umsatzRepo.buchungVon(u.id);
  if (bisher && bisher !== u.istbuchungId) await bankbuchungenSchuetzen(umsatzRepo, [bisher]);
  await umsatzRepo.speichern(u);
}
