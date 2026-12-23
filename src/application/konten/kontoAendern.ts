// Ein Konto ändern: mit Kennung und Änderung. Was nicht genannt ist, bleibt, wie es ist.
//
// `kontoAnlegen` dient der alten Maske auch zum Bearbeiten und baut das Konto dafür neu: fehlt
// dort die Klasse, wird sie geraten, fehlt der Anfangsbestand, wird er 0, fehlen die Inhaber,
// sind sie weg. Der Anfangsbestand ist hier gar nicht zu ändern: an ihm hängt jeder frühere
// Stand, dafür gibt es das Abgleichen (`buchung/kontostandAnker.ts`).

import { FachlicherFehler, ibanGueltig, istAktiv, KONTOKLASSEN, KONTOTYPEN, type Kontoklasse, type Kontotyp } from "../../core";
import type { PersonRepository, ZahlungskontoRepository } from "../ports";

export interface Kontoaenderung {
  readonly name?: string;
  readonly typ?: Kontotyp;
  readonly klasse?: Kontoklasse;
  /** Leer nimmt sie weg. */
  readonly iban?: string;
  readonly inhaberIds?: readonly string[];
}

export async function kontoAendern(repo: ZahlungskontoRepository, id: string, a: Kontoaenderung): Promise<void> {
  const konto = (await repo.alle()).find((k) => k.id === id);
  if (!konto) throw new FachlicherFehler("konto.fehlt");
  let neu = konto;
  if (a.name !== undefined) {
    const name = a.name.trim();
    if (!name) throw new FachlicherFehler("bezeichnung.fehlt");
    neu = { ...neu, bezeichnung: name };
  }
  // Im Server-Betrieb kommt die Änderung von aussen: nur bekannte Werte.
  if (a.typ !== undefined) {
    if (!KONTOTYPEN.includes(a.typ)) throw new Error("Unbekannte Art eines Kontos");
    neu = { ...neu, typ: a.typ };
  }
  if (a.klasse !== undefined) {
    if (!KONTOKLASSEN.includes(a.klasse)) throw new FachlicherFehler("konto.wofuerFehlt");
    neu = { ...neu, klasse: a.klasse };
  }
  if (a.iban !== undefined) {
    const iban = a.iban.trim();
    if (iban && !ibanGueltig(iban)) throw new FachlicherFehler("iban.ungueltig");
    neu = { ...neu, iban: iban || undefined };
  }
  if (a.inhaberIds !== undefined) {
    if (!Array.isArray(a.inhaberIds) || a.inhaberIds.some((x) => typeof x !== "string")) throw new Error("Ungültige Inhaber");
    neu = { ...neu, inhaberIds: [...a.inhaberIds] };
  }
  if (neu !== konto) await repo.speichern(neu);
}

/**
 * Was die Maske dazu zeigt: die Angaben EINES Kontos und die Personen zur Wahl. `stammdaten`
 * trüge dafür jedes Konto samt Stand und den ganzen Kategorienbaum.
 */
export interface Kontoangaben {
  readonly id: string;
  readonly name: string;
  readonly typ: Kontotyp;
  readonly klasse: Kontoklasse;
  readonly iban?: string;
  readonly inhaberIds: readonly string[];
  readonly stillgelegt: boolean;
  readonly personen: readonly { readonly id: string; readonly name: string }[];
}

/** `null`, wenn es das Konto nicht mehr gibt. */
export async function kontoangabenLaden(
  deps: { readonly kontoRepo: ZahlungskontoRepository; readonly personRepo: PersonRepository },
  id: string,
): Promise<Kontoangaben | null> {
  const [konten, personen] = await Promise.all([deps.kontoRepo.alle(), deps.personRepo.alle()]);
  const k = konten.find((x) => x.id === id);
  if (!k) return null;
  return {
    id: k.id,
    name: k.bezeichnung,
    typ: k.typ,
    klasse: k.klasse,
    ...(k.iban ? { iban: k.iban } : {}),
    inhaberIds: k.inhaberIds,
    stillgelegt: !istAktiv(k),
    personen: personen.map((p) => ({ id: p.id, name: p.name })),
  };
}
