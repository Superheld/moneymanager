// Was sich einer Rücklage zuordnen lässt, von ihr aus gesucht. Ohne Kategorie ist das ihr
// einziger Weg zu ihren Buchungen; mit einer trägt sie so etwas, das woanders einsortiert ist.
//
// Zur Wahl steht genau, was `ruecklageZuordnen` annimmt, ausser dem, was schon jemand
// ausdrücklich zugeordnet hat: diese Entscheidung ändert man an der Buchung.

import { elternkarte, fremdeRuecklagen, kategorieAnteile, nimmtZuordnungenAn, type Cent } from "../../core";
import { belegZuBuchung } from "../buchung/belegZuBuchung";
import { buchungsname } from "../buchung/buchungszeile";
import { anspruchsbestandLaden, type BudgetanspruchDeps } from "../kontobelegung";
import type { UmsatzRepository } from "../ports";
import { suchtreffer } from "./suchtreffer";

/** So viele stehen auf einmal da; wer mehr sucht, tippt mehr. */
const HOECHSTENS = 8;

/** Eine Buchung oder ihr Teil unter einer Kategorie; zugeordnet wird mit Kennung und Kategorie. */
export interface Zuordenbar {
  readonly buchungId: string;
  readonly kategorieId: string;
  readonly kategorie: string;
  readonly datum: string;
  readonly name: string;
  readonly betrag: Cent;
}

/** Die jüngste zuerst; ohne Suchtext die letzten. */
export async function zuordenbareLaden(
  deps: BudgetanspruchDeps & { readonly umsatzRepo: UmsatzRepository },
  ruecklageId: string,
  suche: string,
): Promise<readonly Zuordenbar[]> {
  const [{ sicht, ruecklagenbestand }, umsaetze] = await Promise.all([anspruchsbestandLaden(deps), deps.umsatzRepo.alle()]);
  const r = ruecklagenbestand.ruecklagen.find((x) => x.id === ruecklageId);
  if (!r || !nimmtZuordnungenAn(r)) return [];
  const eltern = elternkarte(sicht.kategorien);
  const namen = new Map(sicht.kategorien.map((k) => [k.id, k.name]));
  const entschieden = new Set((sicht.ruecklagenzuordnungen ?? []).map((z) => `${z.istbuchungId} ${z.kategorieId ?? ""}`));
  const belege = belegZuBuchung(umsaetze);
  const passt = suchtreffer(String(suche));
  const raus: Zuordenbar[] = [];
  for (const b of [...sicht.buchungen].sort((x, y) => y.datum.localeCompare(x.datum))) {
    if (b.charakter !== "Aufwand" || b.transferId || sicht.vertragsBuchungen.has(b.id) || entschieden.has(`${b.id} `)) continue;
    const name = buchungsname(b.notiz, belege.get(b.id));
    if (!passt({ name, datum: b.datum, betrag: b.betrag })) continue;
    const je = new Map<string, Cent>();
    for (const a of kategorieAnteile(b)) if (a.kategorieId) je.set(a.kategorieId, (je.get(a.kategorieId) ?? 0) + a.betrag);
    for (const [kategorieId, betrag] of je) {
      // An ihrer eigenen Kategorie trägt sie von selbst; hängen mehrere daran, steht die Buchung
      // unter „aus welcher Rücklage?".
      if (entschieden.has(`${b.id} ${kategorieId}`) || fremdeRuecklagen(eltern, [r], kategorieId, b.datum).length === 0) continue;
      raus.push({ buchungId: b.id, kategorieId, kategorie: namen.get(kategorieId) ?? "", datum: b.datum, name, betrag });
      if (raus.length === HOECHSTENS) return raus;
    }
  }
  return raus;
}
