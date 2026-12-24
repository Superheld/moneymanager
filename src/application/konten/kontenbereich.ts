// Welche Konten ein Bereich benutzt — gewählt auf der Seite des Bereichs selbst.
//
// Das ist KEIN zweites Feld neben der Kontoklasse, sondern ein zweiter Ort, sie zu setzen:
// „dieses Konto ist ein Rücklagenkonto" im Bereich Rücklagen anzuhaken schreibt dieselbe
// Klasse wie die Auswahl am Konto. Ein Konto gehört damit weiter zu
// genau einem Bereich (Wurzel-`CLAUDE.md`, „Die Klasse ist das EINE Feld") — wer es hier
// dazunimmt, nimmt es dort weg, wo es bisher zählte.
//
// Bereiche gibt es nur dort, wo an der Klasse eine Grenze hängt: Rücklagen
// (`istRuecklagenkonto`) und Vorsorge (`istVorsorgekonto`). Budgets haben keine Konten.

import { FachlicherFehler, istRuecklagenkonto, istVorsorgekonto, type Zahlungskonto } from "../../core";
import type { ZahlungskontoRepository } from "../ports";

export type Kontenbereich = "ruecklage" | "vorsorge";

/** Zählt das Konto in diesem Bereich? Dieselben Grenzen wie in den Rechnungen. */
function gehoertDazu(konto: Zahlungskonto, bereich: Kontenbereich): boolean {
  return bereich === "ruecklage" ? istRuecklagenkonto(konto) : istVorsorgekonto(konto);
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

