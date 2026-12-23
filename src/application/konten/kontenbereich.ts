// Welche Konten ein Bereich benutzt — gewählt auf der Seite des Bereichs selbst.
//
// Das ist KEIN zweites Feld neben der Kontoklasse, sondern ein zweiter Ort, sie zu setzen:
// „dieses Konto ist ein Rücklagenkonto" im Bereich Rücklagen anzuhaken schreibt dieselbe
// Klasse wie das Auswahlfeld in der Kontenverwaltung. Ein Konto gehört damit weiter zu
// genau einem Bereich (Wurzel-`CLAUDE.md`, „Die Klasse ist das EINE Feld") — wer es hier
// dazunimmt, nimmt es dort weg, wo es bisher zählte.
//
// Bereiche gibt es nur dort, wo an der Klasse eine Grenze hängt: Rücklagen
// (`istRuecklagenkonto`) und Vorsorge (`istVorsorgekonto`). Budgets haben keine Konten.

import {
  FachlicherFehler,
  istAktiv,
  istRuecklagenkonto,
  istVorsorgekonto,
  type Kontoklasse,
  type Zahlungskonto,
} from "../../core";
import type { ZahlungskontoRepository } from "../ports";

export type Kontenbereich = "ruecklage" | "vorsorge";

/** Zählt das Konto in diesem Bereich? Dieselben Grenzen wie in den Rechnungen. */
function gehoertDazu(konto: Zahlungskonto, bereich: Kontenbereich): boolean {
  return bereich === "ruecklage" ? istRuecklagenkonto(konto) : istVorsorgekonto(konto);
}

export interface Bereichskonto {
  readonly id: string;
  readonly bezeichnung: string;
  /** Wozu es heute gehört. */
  readonly klasse: Kontoklasse;
  readonly gehoertDazu: boolean;
}

/** Die geführten Konten mit der Auskunft, ob der Bereich sie benutzt. Stillgelegte fehlen: mit ihnen tut man nichts mehr. */
export function bereichskonten(konten: readonly Zahlungskonto[], bereich: Kontenbereich): Bereichskonto[] {
  return konten.filter(istAktiv).map((k) => ({
    id: k.id,
    bezeichnung: k.bezeichnung,
    klasse: k.klasse,
    gehoertDazu: gehoertDazu(k, bereich),
  }));
}

export async function bereichskontenLaden(repo: ZahlungskontoRepository, bereich: Kontenbereich): Promise<Bereichskonto[]> {
  return bereichskonten(await repo.alle(), bereich);
}

/**
 * Setzt EIN Konto, wie `bereichskontenSetzen` es für die ganze Auswahl tut (dort stehen die
 * Regeln, welche Klasse es bekommt). Mit seiner Kennung statt einer Liste: eine Liste, die
 * seit Minuten offen ist, nähme ein anderes Konto wieder heraus. Was sonst am Konto steht, bleibt.
 */
export async function bereichskontoSetzen(repo: ZahlungskontoRepository, bereich: Kontenbereich, kontoId: string, dazu: boolean): Promise<void> {
  const konto = (await repo.alle()).find((k) => k.id === kontoId);
  if (!konto) throw new FachlicherFehler("konto.fehlt");
  if (gehoertDazu(konto, bereich) !== dazu) await repo.speichern({ ...konto, klasse: dazu ? bereich : "liquide" });
}

/**
 * Setzt, welche Konten der Bereich benutzt: `kontoIds` sind danach genau seine Konten
 * unter den geführten.
 *
 * Dazugenommen bekommt ein Konto die Klasse des Bereichs. Weggenommen fällt es auf
 * `liquide` — die harmlosere Vorgabe (`klasseVorschlag`), und die einzige, die sicher in
 * KEINEM der beiden Bereiche zählt: ein Depot fiele mit seinem Vorschlag `investment`
 * sonst gleich wieder in die Vorsorge. Ein Konto, das schon dazugehört, bleibt, wie es
 * ist — auch ein Investmentkonto in der Vorsorge wird nicht umbenannt.
 */
export async function bereichskontenSetzen(
  repo: ZahlungskontoRepository,
  bereich: Kontenbereich,
  kontoIds: readonly string[],
): Promise<void> {
  const konten = await repo.alle();
  const gewaehlt = new Set(kontoIds);
  for (const id of gewaehlt) {
    if (!konten.some((k) => k.id === id)) throw new FachlicherFehler("konto.fehlt");
  }
  for (const k of konten.filter(istAktiv)) {
    const dazu = gehoertDazu(k, bereich);
    if (gewaehlt.has(k.id) === dazu) continue;
    await repo.speichern({ ...k, klasse: dazu ? "liquide" : bereich });
  }
}
