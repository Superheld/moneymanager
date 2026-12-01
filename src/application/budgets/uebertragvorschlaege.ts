// Vorschläge für ein Budget mit Übertrag — die zweite Hälfte der Ausgabenvorschläge und
// ihr Merkzettel.
//
// Eine Kategorie, in der nur selten etwas anfällt, dann aber viel (die Jahresversicherung,
// die Reparatur), bekommt keinen Monatsrahmen vorgeschlagen, sondern ein Budget mit
// Übertrag. Der Vorschlag ist dreimal umgezogen: bis 2026-11-16 stand er im Bereich
// Budgets mit der Art „Rücklage", bis 2026-11-30 im Bereich Rücklagen, seither wieder
// hier — und seit Migration 90 legt er auch wirklich ein Budget an.
//
// Eingestuft wird an EINER Stelle für beide Arten (`../ausgabenvorschlaege.ts`), damit
// keine Kategorie in beiden Listen oder in keiner steht. Hier bleibt, was verworfen ist.
//
// Der MERKZETTEL hat zwei Schlüssel, und das ist Absicht. Geschrieben wird nur der eigene;
// er heisst weiter `ruecklagenvorschlag.ignoriert`, weil er so im Bestand steht. Gelesen
// wird dazu der der monatlichen Vorschläge: bis zur ersten Trennung verwarf man auch
// diesen Vorschlag über „kein Budget", und was dort steht, soll nicht wieder auftauchen.

import { ignorierenVermerken, ignorierteLesen } from "../einstellungen";
import { gebundeneAnteile, type Uebertragvorschlag } from "../../core";
import { ausgabenvorschlaegeLaden, ohneVerworfene, SCHLUESSEL_BUDGETVORSCHLAG_IGNORIERT } from "../ausgabenvorschlaege";
import { anspruchsbestandLaden, type BudgetanspruchDeps } from "../kontobelegung";
import type { EinstellungenRepository, UmsatzRepository } from "../ports";

const SCHLUESSEL_IGNORIERT = "ruecklagenvorschlag.ignoriert";

export interface UebertragvorschlagDeps extends BudgetanspruchDeps {
  readonly umsatzRepo: UmsatzRepository;
  readonly einstellungenRepo: EinstellungenRepository;
}

/** Was verworfen ist — der eigene Merkzettel und der alte der monatlichen Vorschläge. */
export async function ignorierteUebertragvorschlaege(
  repo: EinstellungenRepository,
): Promise<Set<string>> {
  const [eigene, alte] = await Promise.all([
    ignorierteLesen(repo, SCHLUESSEL_IGNORIERT),
    ignorierteLesen(repo, SCHLUESSEL_BUDGETVORSCHLAG_IGNORIERT),
  ]);
  return new Set([...eigene, ...alte]);
}

/** Merkt sich, dass hier kein Budget mit Übertrag gewünscht ist. Die monatlichen Vorschläge berührt das nicht. */
export async function uebertragvorschlagIgnorieren(
  repo: EinstellungenRepository,
  kategorieId: string,
): Promise<void> {
  await ignorierenVermerken(repo, SCHLUESSEL_IGNORIERT, kategorieId);
}

/**
 * Vorschläge für Hauptkategorien, an denen weder ein Budget noch eine Rücklage hängt,
 * ohne die verworfenen. Die schon gebundenen Anteile kommen aus derselben Sicht wie die
 * Liste des Bereichs (`zustaendigkeitssichtMit`).
 */
export async function uebertragvorschlaegeLaden(
  deps: UebertragvorschlagDeps,
  heute: string,
): Promise<Uebertragvorschlag[]> {
  const [{ sicht }, ruecklagen, ignoriert] = await Promise.all([
    anspruchsbestandLaden(deps),
    deps.ruecklagenRepo.alle(),
    ignorierteUebertragvorschlaege(deps.einstellungenRepo),
  ]);
  const { uebertrag: vorschlaege } = await ausgabenvorschlaegeLaden(
    deps, heute.slice(0, 7), heute, gebundeneAnteile(sicht), ruecklagen,
  );
  return ohneVerworfene(vorschlaege, ignoriert);
}
