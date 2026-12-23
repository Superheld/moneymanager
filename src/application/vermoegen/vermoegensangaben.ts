// Vermögenswerte, Schulden und Depots ändern, wie es die neue Oberfläche tut.
//
// Anders als in `vermoegenPflege.ts`, das weiter die alten Masken bedient, kommen Kennung und
// Änderung herein: gelesen wird der frische Stand, und was nicht genannt ist, bleibt. Angelegt
// wird mit dem ersten Wert in einem Zug; ohne ihn zählte der Eintrag nirgends mit.
//
// Ob etwas zur Vorsorge zählt, steht an drei Stellen, und daran ändert sich hier nichts: am
// Vermögenswert und am Depot als Verweis auf das Ziel, am Konto als Klasse.

import { FachlicherFehler, istCent, type Verbindlichkeitsart, type Vermoegensart } from "../../core";
import { bereichskontoSetzen } from "../konten/kontenbereich";
import type { VorsorgeRepository } from "../ports";
import {
  baueGegenstand,
  baueVerbindlichkeit,
  gegenstandHolen,
  pruefeStichtag,
  verbindlichkeitHolen,
  type BeobachtungEingabe,
  type DepotPflegeDeps,
  type VermoegenPflegeDeps,
} from "./vermoegenPflege";

interface MitZiel {
  readonly vorsorgeRepo: VorsorgeRepository;
}

/** Der Verweis, der „zählt zur Vorsorge" trägt. Ohne Ziel gibt es nichts, wozu etwas zählen könnte. */
async function zielId(repo: VorsorgeRepository, zaehlt: boolean): Promise<string | undefined> {
  if (!zaehlt) return undefined;
  const ziel = (await repo.ziele())[0];
  if (!ziel) throw new FachlicherFehler("vorsorge.unbekannt");
  return ziel.id;
}

// ── Vermögenswerte ───────────────────────────────────────────────────────────────────

export interface NeuerVermoegenswert extends Readonly<BeobachtungEingabe> {
  readonly name: string;
  readonly art: Vermoegensart;
  /** Fehlt es, zählt er nicht zur Vorsorge. */
  readonly vorsorge?: boolean;
}

export async function vermoegenswertErstellen(deps: VermoegenPflegeDeps & MitZiel, neu: NeuerVermoegenswert, heute: string, erfasstAm: string): Promise<string> {
  const id = crypto.randomUUID();
  const g = baueGegenstand({ bezeichnung: neu.name, art: neu.art, vorsorgezielId: await zielId(deps.vorsorgeRepo, neu.vorsorge === true) }, id, true);
  pruefeStichtag(neu.stichtag, heute);
  if (!istCent(neu.betrag) || neu.betrag < 0) throw new FachlicherFehler("vermoegen.wertUngueltig");
  await deps.vermoegenRepo.gegenstandAnlegen(g, { gegenstandId: id, stichtag: neu.stichtag, wert: neu.betrag }, erfasstAm);
  return id;
}

export interface Vermoegenswertaenderung {
  readonly name?: string;
  readonly art?: Vermoegensart;
  readonly vorsorge?: boolean;
}

export async function vermoegenswertAngabenAendern(deps: VermoegenPflegeDeps & MitZiel, id: string, aenderung: Vermoegenswertaenderung): Promise<void> {
  const bisher = await gegenstandHolen(deps.vermoegenRepo, id);
  await deps.vermoegenRepo.gegenstandSpeichern(
    baueGegenstand(
      {
        bezeichnung: aenderung.name ?? bisher.bezeichnung,
        art: aenderung.art ?? bisher.art,
        vorsorgezielId: aenderung.vorsorge === undefined ? bisher.vorsorgezielId : await zielId(deps.vorsorgeRepo, aenderung.vorsorge),
      },
      id,
      bisher.aktiv !== false,
    ),
  );
}

// ── Schulden ─────────────────────────────────────────────────────────────────────────

export interface NeueSchuld extends Readonly<BeobachtungEingabe> {
  readonly name: string;
  readonly art: Verbindlichkeitsart;
  readonly vertragId?: string;
  readonly gegenstandId?: string;
}

export async function schuldErstellen(deps: VermoegenPflegeDeps, neu: NeueSchuld, heute: string, erfasstAm: string): Promise<string> {
  const id = crypto.randomUUID();
  const v = await baueVerbindlichkeit(deps, { bezeichnung: neu.name, art: neu.art, vertragId: neu.vertragId, gegenstandId: neu.gegenstandId }, id, true);
  pruefeStichtag(neu.stichtag, heute);
  if (!istCent(neu.betrag) || neu.betrag < 0) throw new FachlicherFehler("vermoegen.restschuldUngueltig");
  await deps.vermoegenRepo.verbindlichkeitAnlegen(v, { verbindlichkeitId: id, stichtag: neu.stichtag, restschuld: neu.betrag }, erfasstAm);
  return id;
}

/** `null` löst einen Verweis, nicht genannt lässt ihn stehen. */
export interface Schuldaenderung {
  readonly name?: string;
  readonly art?: Verbindlichkeitsart;
  readonly vertragId?: string | null;
  readonly gegenstandId?: string | null;
}

export async function schuldAngabenAendern(deps: VermoegenPflegeDeps, id: string, aenderung: Schuldaenderung): Promise<void> {
  const bisher = await verbindlichkeitHolen(deps.vermoegenRepo, id);
  const verweis = (neu: string | null | undefined, alt: string | undefined) => (neu === undefined ? alt : (neu ?? undefined));
  await deps.vermoegenRepo.verbindlichkeitSpeichern(
    await baueVerbindlichkeit(
      deps,
      {
        bezeichnung: aenderung.name ?? bisher.bezeichnung,
        art: aenderung.art ?? bisher.art,
        vertragId: verweis(aenderung.vertragId, bisher.vertragId),
        gegenstandId: verweis(aenderung.gegenstandId, bisher.gegenstandId),
      },
      id,
      bisher.aktiv !== false,
    ),
  );
}

// ── Depots ───────────────────────────────────────────────────────────────────────────

/** Alles andere an einem Depot meldet die Bank. */
export interface Depotaenderung {
  readonly verrechnungskontoId?: string | null;
  readonly vorsorge?: boolean;
}

export async function depotAngabenAendern(deps: DepotPflegeDeps & MitZiel, id: string, aenderung: Depotaenderung): Promise<void> {
  const bisher = (await deps.depotRepo.alle()).find((d) => d.id === id);
  if (!bisher) throw new FachlicherFehler("vermoegen.unbekannt");
  const { verrechnungskontoId: konto, vorsorge } = aenderung;
  if (konto && !(await deps.kontoRepo.alle()).some((k) => k.id === konto)) throw new FachlicherFehler("vermoegen.verrechnungskontoUnbekannt");
  await deps.depotRepo.speichern({
    ...bisher,
    ...(konto === undefined ? {} : { verrechnungskontoId: konto ?? undefined }),
    ...(vorsorge === undefined ? {} : { vorsorgezielId: await zielId(deps.vorsorgeRepo, vorsorge) }),
  });
}

// ── Was zur Vorsorge zählt ───────────────────────────────────────────────────────────

export interface Vorsorgewahl {
  readonly art: "konto" | "depot" | "vermoegenswert";
  readonly id: string;
}

export async function vorsorgeZaehlt(deps: VermoegenPflegeDeps & DepotPflegeDeps & MitZiel, was: Vorsorgewahl, zaehlt: boolean): Promise<void> {
  if (was.art === "konto") await bereichskontoSetzen(deps.kontoRepo, "vorsorge", was.id, zaehlt);
  else if (was.art === "depot") await depotAngabenAendern(deps, was.id, { vorsorge: zaehlt });
  else await vermoegenswertAngabenAendern(deps, was.id, { vorsorge: zaehlt });
}
