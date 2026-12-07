// Eine Buchung zu ihrer ID — für den Dialog, der aus einer Zeile der Übersicht aufgeht.
//
// Die Monatskarten nennen eine Buchung nur über ihre ID (`ErgebnisPosten.istId`). Bis
// 2026-12-06 suchte die Oberfläche sie in der mitgeschickten Sicht, die dafür jede Buchung
// des Bestands trug; im Server-Betrieb ging so bei jedem Öffnen der Übersicht der ganze
// Kontoauszug über die Leitung, für einen Dialog, der vielleicht nie aufgeht. Jetzt fragt
// der Klick nach, und über die Leitung geht die eine Buchung.

import type { IstBuchung } from "../../core";
import type { LedgerPort } from "../ports";

/**
 * Die Buchung mit der ID `id`, oder `null`, wenn es sie nicht mehr gibt — eine Zeile,
 * deren Buchung inzwischen gelöscht ist, soll keinen leeren Dialog öffnen.
 */
export async function buchungLaden(ledger: LedgerPort, id: string): Promise<IstBuchung | null> {
  return (await ledger.alle()).find((b) => b.id === id) ?? null;
}
