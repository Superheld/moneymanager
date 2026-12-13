// Was jede Rechnung über Rücklagen gemeinsam lesen muss — EIN Ladeweg.
//
// Seit Paket 3 des Umbaus findet eine Rücklage ihre Ausgaben über die Kategorie, und wer
// eine Buchung trägt, entscheidet die Zuständigkeit (`core/ruecklagen/zustaendigkeit.ts`).
// Die braucht vier Dinge: die laufenden Rücklagen, die beendeten (eine beendete trägt ihre
// Kategorie bis zu ihrem Ende), die Ausbuchungen (alte Verknüpfungen) und die
// ausdrücklichen Zuordnungen. Fehlte einer Sicht davon eines, zeigte sie für dieselbe
// Buchung eine andere Einordnung als die Ergebnisrechnung — deshalb lädt jede es hier.

import type { Ruecklage, Ruecklagenzuordnung, Ruecklagenzyklus } from "../../core";
import type {
  RuecklagenRepository,
  RuecklagenzuordnungRepository,
  RuecklagenzuordnungenNachBuchung,
} from "../ports";

export interface Ruecklagenbestand {
  /** Die laufenden (`alle()`). */
  readonly ruecklagen: readonly Ruecklage[];
  /** Die beendeten (`beendete()`), über ihren eigenen Weg. */
  readonly beendete: readonly Ruecklage[];
  readonly ausbuchungen: readonly Ruecklagenzyklus[];
  readonly ruecklagenzuordnungen: readonly Ruecklagenzuordnung[];
}

export async function ruecklagenbestandLaden(
  ruecklagenRepo: RuecklagenRepository,
  zuordnungRepo: RuecklagenzuordnungRepository,
): Promise<Ruecklagenbestand> {
  const [ruecklagen, beendete, ausbuchungen, ruecklagenzuordnungen] = await Promise.all([
    ruecklagenRepo.alle(),
    ruecklagenRepo.beendete(),
    ruecklagenRepo.ausbuchungen(),
    zuordnungRepo.alle(),
  ]);
  return { ruecklagen, beendete, ausbuchungen, ruecklagenzuordnungen };
}

/**
 * Derselbe Bestand für die Einordnung EINZELNER Buchungen — die Zuordnungen nur für sie.
 *
 * Die Zuständigkeit liest eine Zuordnung allein über die Buchung, zu der sie gehört
 * (`zustaendigkeit`: Schlüssel Buchung und Anteil), die Rücklagenwahl ebenso
 * (`ruecklagenwahlJeBuchung`). Wer nur diese Buchungen einordnet, bekommt mit ihren
 * Zuordnungen dasselbe wie mit allen. Rücklagen und Ausbuchungen bleiben ganz: sie sind
 * Stammbestand, und eine Ausbuchung nennt die Buchung, die sie trägt, von ihrer Seite aus.
 */
export async function ruecklagenbestandZuBuchungenLaden(
  ruecklagenRepo: RuecklagenRepository,
  zuordnungRepo: RuecklagenzuordnungenNachBuchung,
  istbuchungIds: readonly string[],
): Promise<Ruecklagenbestand> {
  const [ruecklagen, beendete, ausbuchungen, ruecklagenzuordnungen] = await Promise.all([
    ruecklagenRepo.alle(),
    ruecklagenRepo.beendete(),
    ruecklagenRepo.ausbuchungen(),
    istbuchungIds.length > 0 ? zuordnungRepo.zuBuchungen(istbuchungIds) : Promise.resolve([]),
  ]);
  return { ruecklagen, beendete, ausbuchungen, ruecklagenzuordnungen };
}

/** Alle Rücklagen, beendete eingeschlossen — so, wie die Zuständigkeit sie erwartet. */
export function alleRuecklagen(b: Pick<Ruecklagenbestand, "ruecklagen" | "beendete">): Ruecklage[] {
  return [...b.ruecklagen, ...b.beendete];
}
