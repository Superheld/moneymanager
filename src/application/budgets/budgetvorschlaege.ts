// Budgetvorschläge — die Hälfte der Ausgabenvorschläge für ein MONATLICHES Budget und der
// Merkzettel der weggeklickten.
//
// Geladen und eingestuft wird in `./ausgabenvorschlaege.ts`, zusammen mit den Budgets mit
// Übertrag: eine Kategorie, in der nur selten etwas anfällt, steht nicht hier, sondern in
// der Karte darunter (`./uebertragvorschlaege.ts`). Bis 2026-11-16 kam sie hier mit einer
// zweiten Art heraus und öffnete einen anderen Dialog — wer ein Budget erwartete, fand
// danach keins.
//
// Der Merkzettel `budgetvorschlag.ignoriert` ist älter als die Trennung der beiden Listen.
// Was darin steht, wurde womöglich für die andere verworfen; `uebertragvorschlaege` liest
// ihn deshalb mit, schreibt aber nur seinen eigenen. Der Schlüssel steht darum beim Laden
// (`./ausgabenvorschlaege.ts`), nicht hier.

import { ignorierenVermerken, ignorierteLesen } from "../einstellungen";
import type { Budgetvorschlag, Ruecklage } from "../../core";
import { ausgabenvorschlaegeLaden, ohneVerworfene, SCHLUESSEL_BUDGETVORSCHLAG_IGNORIERT } from "./ausgabenvorschlaege";
import type {
  BudgetRepository,
  EinstellungenRepository,
  KategorieRepository,
  LedgerPort,
  UmsatzRepository,
  VertragszuordnungRepository,
} from "../ports";

export async function ignorierteBudgetvorschlaege(
  repo: EinstellungenRepository,
): Promise<Set<string>> {
  return ignorierteLesen(repo, SCHLUESSEL_BUDGETVORSCHLAG_IGNORIERT);
}

export async function budgetvorschlagIgnorieren(
  repo: EinstellungenRepository,
  kategorieId: string,
): Promise<void> {
  await ignorierenVermerken(repo, SCHLUESSEL_BUDGETVORSCHLAG_IGNORIERT, kategorieId);
}

/**
 * Budgetvorschläge für Hauptkategorien ohne Budget und ohne Rücklage.
 *
 * `bisMonat` ist „YYYY-MM" — der letzte Monat des Auswertungsfensters. `heute` braucht
 * nur die Vertragserkennung, um laufende von beendeten Verträgen zu trennen.
 */
export async function budgetvorschlaegeLaden(
  ledger: LedgerPort,
  umsatzRepo: UmsatzRepository,
  kategorieRepo: KategorieRepository,
  budgetRepo: BudgetRepository,
  bisMonat: string,
  heute: string,
  ignoriert: ReadonlySet<string> = new Set(),
  /** Die erfassten Buchung↔Vertrag-Verknüpfungen; ohne sie zählen nur die Kandidaten. */
  zuordnungRepo?: VertragszuordnungRepository,
  /** Die Anteile, die eine Rücklage trägt oder die warten (`gebundeneAnteile`). */
  vonRuecklagen: ReadonlySet<string> = new Set(),
  /** Die laufenden Rücklagen: an ihrer Kategorie wird kein Budget vorgeschlagen. */
  ruecklagen: readonly Pick<Ruecklage, "kategorieId">[] = [],
): Promise<Budgetvorschlag[]> {
  const { budgets } = await ausgabenvorschlaegeLaden(
    { ledger, umsatzRepo, kategorieRepo, budgetRepo, zuordnungRepo },
    bisMonat, heute, vonRuecklagen, ruecklagen,
  );
  return ohneVerworfene(budgets, ignoriert);
}
