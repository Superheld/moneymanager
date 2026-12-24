// Wo die zweite Seite einer Umbuchung stecken kann — gefragt für EINE Zeile.
//
// Das Buchungsblatt bietet an zwei Stellen eine Gegenseite an: im Entwurf, der eine
// Umschichtung werden soll (`gegenbeinkandidatenLaden`), und an einer gebuchten Zeile, die
// zur Umbuchung gemacht wird (`paarungskandidatenLaden`, S-1). Bis 2026-12-07 rechnete die
// Oberfläche beides selbst, aus der Liste aller Buchungen und aller offenen Entwürfe, die
// ihr `buchungsdetail` dafür mitschickte — im Server-Betrieb ging damit bei jedem Öffnen
// eines Buchungsblatts der ganze Bestand über die Leitung. Jetzt fragt der Dialog, wenn er
// die Wahl zeigt, und bekommt die Kandidaten.
//
// Die Regeln sind dieselben wie vorher und stehen, wo sie standen: `passtAlsGegenbein`
// (Entwürfe, das Fenster der Paarung beim Verbuchen) und `paarungsKandidaten` (gebuchte
// Zeilen, das grosszügigere Vorschlagsfenster). Warum es zwei Fenster sind, steht im Kopf
// von `ui/bausteine/useGegenbeinwahl.ts`.

import { type IstBuchung } from "../../core";
import type { LedgerPort, UmsatzRepository } from "../ports";
import { belegZuBuchung } from "./belegZuBuchung";
import { paarungsKandidaten } from "./umbuchungAusBuchung";

/**
 * Höchstens so viele Kandidaten je Liste, die nächsten zuerst.
 *
 * Beide Regeln begrenzen schon über das Datum (wenige Tage um die Zeile) und den genauen
 * Gegenbetrag; im Gebrauch bleibt eine Liste damit kurz. Die Obergrenze ist das Netz für
 * den Fall, dass das nicht reicht — dieselbe Summe dutzendfach in zwei Wochen —: eine
 * Antwort, die mit dem Bestand wächst, soll es auch dann nicht geben, und wer unter zwanzig
 * gleichen Zeilen die richtige nicht findet, findet sie unter hundert auch nicht.
 */
export const MAX_GEGENBEINKANDIDATEN = 20;

/** Eine gebuchte Zeile, die das Gegenbein werden kann — mit dem, woran man sie erkennt. */
export interface Paarungskandidat {
  readonly buchung: IstBuchung;
  /** Der Empfänger aus dem Beleg, sonst die eigene Bezeichnung, sonst leer. */
  readonly bezeichnung: string;
}

/**
 * Die Gegenbuchungen, die zu einer gebuchten Zeile passen (S-1b), nach Nähe sortiert.
 * Leer, wenn es die Buchung nicht (mehr) gibt oder sie schon gepaart ist.
 */
export async function paarungskandidatenLaden(
  deps: { readonly ledger: LedgerPort; readonly umsatzRepo: UmsatzRepository },
  istId: string,
): Promise<readonly Paarungskandidat[]> {
  const [umsaetze, buchungen] = await Promise.all([deps.umsatzRepo.alle(), deps.ledger.alle()]);
  const buchung = buchungen.find((b) => b.id === istId);
  if (!buchung) return [];
  const beleg = belegZuBuchung(umsaetze);
  return paarungsKandidaten(buchungen, buchung)
    .slice(0, MAX_GEGENBEINKANDIDATEN)
    .map((k) => ({ buchung: k, bezeichnung: beleg.get(k.id)?.gegenpartei || k.notiz || "" }));
}
