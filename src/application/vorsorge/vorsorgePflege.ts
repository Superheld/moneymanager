// Die Annahmen der Vorsorge ändern, wie es die neue Oberfläche tut.
//
// Anders als `vorsorgezielFestlegen`, das weiter die alte Maske und das Anlegen bedient:
// Kennung und Änderung kommen herein, gelesen wird der frische Stand, und was nicht genannt
// ist, bleibt. Und die Änderung nennt ihren Monat, statt immer ab dem laufenden zu gelten.

import { annahmeIm, FachlicherFehler, type Vorsorgezielannahme } from "../../core";
import type { VorsorgeRepository } from "../ports";
import { annahmenPruefen, type VorsorgezielEingabe } from "./vorsorge";

const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Nur was genannt ist, ändert sich, ab `abMonat` und bis zum nächsten Eintrag der Reihe. */
export type Vorsorgeaenderung = { readonly abMonat: string } & Partial<Readonly<Omit<VorsorgezielEingabe, "bezeichnung">>>;

async function reiheVon(repo: VorsorgeRepository, zielId: string): Promise<Vorsorgezielannahme[]> {
  const reihe = (await repo.annahmen()).filter((a) => a.zielId === zielId);
  if (reihe.length === 0) throw new FachlicherFehler("vorsorge.unbekannt");
  return reihe;
}

const FELDER = ["zielMonat", "wunschMonatlich", "renteMonatlich", "entnahmeMonate", "renditeBp"] as const;

export async function vorsorgeAendern(deps: { readonly vorsorgeRepo: VorsorgeRepository }, zielId: string, aenderung: Vorsorgeaenderung): Promise<void> {
  const { abMonat, ...genannt } = aenderung;
  if (!MONAT.test(abMonat)) throw new FachlicherFehler("startdatum.ungueltig");
  annahmenPruefen(genannt);
  const gilt = annahmeIm(await reiheVon(deps.vorsorgeRepo, zielId), abMonat);
  // Davor hat das Ziel nichts verlangt; rückwirkend soll es das auch nicht.
  if (!gilt) throw new FachlicherFehler("vorsorge.vorBeginn");
  const neu: Vorsorgezielannahme = {
    zielId,
    abMonat,
    zielMonat: genannt.zielMonat ?? gilt.zielMonat,
    wunschMonatlich: genannt.wunschMonatlich ?? gilt.wunschMonatlich,
    renteMonatlich: genannt.renteMonatlich ?? gilt.renteMonatlich,
    entnahmeMonate: genannt.entnahmeJahre === undefined ? gilt.entnahmeMonate : genannt.entnahmeJahre * 12,
    renditeBp: genannt.renditeBp ?? gilt.renditeBp,
  };
  // Ein Eintrag, der nichts ändert, stünde nur als Zeile unter den früheren.
  if (FELDER.some((f) => neu[f] !== gilt[f])) await deps.vorsorgeRepo.annahmeSpeichern(neu);
}

/** Gilt in `monat` noch etwas, wenn der Eintrag `abMonat` weg ist? Sonst stünde das Ziel ohne Annahmen da. */
export const entfernbar = (reihe: readonly Vorsorgezielannahme[], abMonat: string, monat: string): boolean =>
  annahmeIm(
    reihe.filter((a) => a.abMonat !== abMonat),
    monat,
  ) !== undefined;

export async function vorsorgeAnnahmeLoeschen(
  deps: { readonly vorsorgeRepo: VorsorgeRepository },
  zielId: string,
  abMonat: string,
  heute: string,
): Promise<void> {
  if (!entfernbar(await reiheVon(deps.vorsorgeRepo, zielId), abMonat, heute.slice(0, 7))) throw new FachlicherFehler("vorsorge.letzteAnnahme");
  await deps.vorsorgeRepo.annahmeLoeschen(zielId, abMonat);
}
