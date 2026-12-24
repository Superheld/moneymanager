// Was die Bank geliefert hat, wird nie gelöscht (Entscheidung des Eigentümers, 2026-12-24).
//
// Die Bank ist die Quelle: eine Buchung von ihr wegzunehmen liesse den Kontostand von ihrem
// abweichen, und nachholen lässt sie sich nur, solange das Institut sie noch vorhält. Weg kann,
// was jemand von Hand angelegt oder aus einer Datei eingelesen hat.
//
// Gefragt wird hier und nicht in der Maske, vor dem ersten Schreiben: jeder Löschweg fragt hier,
// auch der eines Geräts am Server.

import { FachlicherFehler } from "../../core";
import { stapelVerdacht } from "../dubletten/dublettensicht";
import { hatBankbeleg, zurueckholen, type Umsatz } from "../import";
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
 * Zeilen aus einer Datei, die auch die Bank gemeldet hat und die noch nicht gebucht sind. Ein Abruf
 * wird eins zu eins gebucht; ohne sie fehlte im Kontostand, was bei der Bank schon steht.
 *
 * Eine weggelegte zählt mit, ausser es gibt auf dem Konto eine gebuchte, die dieselbe sein kann:
 * dann hat jemand zwischen den beiden schon entschieden. `duplikat` sagt das von sich aus. Was
 * früher aus einem Abruf (`abruflaeufe`) verworfen wurde, bleibt es.
 */
export function nachzubuchen(umsaetze: readonly Umsatz[], kontoId: string, abruflaeufe: ReadonlySet<string>): Umsatz[] {
  const amKonto = umsaetze.filter((u) => u.zahlungskontoId === kontoId);
  const gemeldet = amKonto.filter((u) => hatBankbeleg(u) && !abruflaeufe.has(u.laufId));
  const weggelegt = gemeldet.filter((u) => u.status === "verworfen");
  const entschieden = stapelVerdacht(weggelegt, amKonto.filter((u) => u.status === "verbucht"));
  return [...gemeldet.filter((u) => u.status === "neu"), ...weggelegt.filter((u) => !entschieden.has(u.id)).map(zurueckholen)];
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
