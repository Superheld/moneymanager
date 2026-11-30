// Ein Budget MIT ÜBERTRAG anlegen, ändern, löschen — das Budget für Unregelmässiges.
//
// Gespeichert ist es eine Rücklage, die weiterläuft (`Uebertragstand` in `budgetsichten`).
// Diese Datei übersetzt deshalb nur: die Eingabe des Budget-Dialogs (Kategorie, Konto,
// Betrag im Monat, gilt ab) in die Eingabe einer Rücklage, und ruft deren Use-Cases. Was
// eine Rücklage prüft (kein Budget an derselben Kategorie, Betrag über null, die Reihe der
// Raten), gilt damit unverändert — eine zweite Fassung dieser Regeln gäbe es sonst hier.
//
// Budgets stehen in der Rangfolge über den Rücklagen und dürfen sie rufen; umgekehrt kennt
// keine Rücklage diese Datei.

import { FachlicherFehler, ruecklagenart, type Cent, type Ruecklage } from "../../core";
import type { BudgetRepository, KategorieRepository, RuecklagenRepository } from "../ports";
import { ruecklageAktualisieren, ruecklageAnlegen, ruecklageLoeschen, ruecklageRateLoeschen } from "../ruecklagen/ruecklagenPflege";

export interface UebertragsbudgetEingabe {
  kategorieId: string;
  /** Das Konto, auf dem das Angesammelte liegt — darf fehlen, wie bei jeder Rücklage. */
  kontoId?: string;
  /** Was jeden Monat dazukommt, in Minor Units. */
  betragProMonat: Cent;
  /** ISO-Datum, ab dem es zählt — nur beim Anlegen gelesen. */
  start: string;
  /** Ab welchem Monat (`YYYY-MM`) ein GEÄNDERTER Betrag gilt — nur beim Bearbeiten gelesen. */
  abMonat: string;
}

export interface UebertragsbudgetDeps {
  readonly ruecklagenRepo: RuecklagenRepository;
  readonly budgetRepo: BudgetRepository;
  readonly kategorieRepo: KategorieRepository;
}

/** Die laufende Rücklage hinter einem Budget mit Übertrag — oder der Fehler, dass es keins ist. */
async function finde(repo: RuecklagenRepository, id: string): Promise<Ruecklage> {
  const r = (await repo.alle()).find((x) => x.id === id);
  if (!r || ruecklagenart(r) !== "fortlaufend") throw new FachlicherFehler("budget.unbekannt");
  return r;
}

/**
 * Legt an (ohne `id`) oder ändert.
 *
 * Beim Anlegen heisst es wie seine Kategorie: ein Budget hat keinen eigenen Namen, und die
 * Rücklage dahinter braucht einen. Beim Ändern bleibt der Name, den es hat — ein Bestand
 * aus der Zeit als Rücklage trägt oft einen eigenen („Reparaturen Auto"), und der steht
 * weiter in der Liste.
 */
export async function uebertragsbudgetSpeichern(
  deps: UebertragsbudgetDeps,
  e: UebertragsbudgetEingabe,
  heute: string,
  id?: string,
): Promise<Ruecklage> {
  if (!e.kategorieId) throw new FachlicherFehler("kategorie.waehlen");
  if (!id) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.start)) throw new FachlicherFehler("startdatum.ungueltig");
    const kategorie = (await deps.kategorieRepo.alle()).find((k) => k.id === e.kategorieId);
    if (!kategorie) throw new FachlicherFehler("kategorie.waehlen");
    return ruecklageAnlegen(
      deps.ruecklagenRepo,
      {
        bezeichnung: kategorie.name,
        rate: e.betragProMonat,
        // Zum Ersten, wie beim monatlichen Budget: der Monat zählt ganz oder gar nicht.
        beginn: `${e.start.slice(0, 7)}-01`,
        kategorieId: e.kategorieId,
        kontoId: e.kontoId || undefined,
        art: "fortlaufend",
        gruppe: "sparrate",
      },
      deps.budgetRepo,
    );
  }
  if (!/^\d{4}-\d{2}$/.test(e.abMonat)) throw new FachlicherFehler("startdatum.ungueltig");
  const vorher = await finde(deps.ruecklagenRepo, id);
  return ruecklageAktualisieren(
    deps.ruecklagenRepo,
    id,
    {
      bezeichnung: vorher.bezeichnung,
      rate: e.betragProMonat,
      rateAb: e.abMonat,
      beginn: vorher.beginn,
      kategorieId: e.kategorieId,
      kontoId: e.kontoId || undefined,
    },
    heute,
    deps.budgetRepo,
  );
}

/** Einen Betrag der Reihe entfernen — nie den letzten (`ruecklageRateLoeschen`). */
export async function uebertragsbudgetBetragLoeschen(repo: RuecklagenRepository, id: string, abMonat: string): Promise<void> {
  await finde(repo, id);
  await ruecklageRateLoeschen(repo, id, abMonat);
}

export async function uebertragsbudgetLoeschen(repo: RuecklagenRepository, id: string): Promise<void> {
  await finde(repo, id);
  await ruecklageLoeschen(repo, id);
}
