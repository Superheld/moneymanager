// Wie frisch ist, was die Bank uns zuletzt gesagt hat — je Zugang.
//
// Die Übersicht rechnet mit dem Kontostand, und der ist nur so aktuell wie der letzte
// Abruf. Wer nach Wochen hereinkommt, sieht dort Zahlen, die plausibel aussehen und es
// nicht sind. Bis 2026-11-08 meldete das die Karte „Da ist etwas zu tun" über `veraltet`;
// die Karte ist entfallen, das Feld wird derzeit nirgends angezeigt.
//
// Zwei Entscheidungen, die man kennen muss:
//
//  • **Das ÄLTESTE Konto eines Zugangs bestimmt seinen Stand**, nicht das jüngste. Ein
//    Abruf holt alle Konten eines Zugangs zusammen; bleibt eines zurück (Fehler bei
//    genau diesem Konto), ist der Zugang eben nicht aktuell.
//  • **Stillgelegte Konten zählen nicht.** Sie werden ohnehin nicht abgerufen; ein
//    Zugang, an dem nur noch ein stillgelegtes Konto hängt, würde sonst für immer als
//    veraltet gemeldet — eine Warnung, die man nicht abstellen kann.

import { istAktiv, tageBis } from "../../core";
import type { ZahlungskontoRepository } from "../ports";
import type { BankzugangRepository, KontozuordnungRepository } from "./bankzugangPort";

/**
 * Ab wie vielen Tagen ohne Abruf der Zugang als veraltet gilt.
 *
 * Kurz genug, dass er nach einer Pause sicher auftaucht; lang genug, dass er bei
 * gewöhnlicher Nutzung nicht dauernd dasteht — eine Warnung, die immer leuchtet, liest
 * niemand mehr.
 */
export const ABRUF_VERALTET_TAGE = 7;

export interface Zugangsstand {
  readonly zugangId: string;
  readonly bezeichnung: string;
  /** Bis wohin das am weitesten zurückliegende aktive Konto abgerufen ist; fehlt, wenn nie. */
  readonly letzterAbrufBis?: string;
  readonly veraltet: boolean;
  /**
   * Seit wann die Bank für diesen Zugang eine Freigabe verlangt, die niemand geben konnte
   * (ISO-Zeitpunkt) — der nächtliche Abruf des Servers hat sie gefragt und keinen
   * gefunden. Fehlt, wenn nichts offen ist, und immer in der Desktop-App: nur der Server
   * ruft ohne Menschen ab (`server/CLAUDE.md`, „Der tägliche Abruf").
   */
  readonly freigabeNoetigSeit?: string;
}

export interface Abrufstand {
  /** Ob es überhaupt einen Zugang gibt — davon hängt ab, ob ein Abrufen-Knopf Sinn hat. */
  readonly hatZugang: boolean;
  /** Je Zugang mit mindestens einem aktiven Konto. */
  readonly zugaenge: readonly Zugangsstand[];
}

/** Was der Server über offene Freigaben weiss. Ein Leser, kein Schreiber: geschrieben wird nur dort. */
export interface FreigabenLeser {
  offene(): Promise<readonly { readonly zugangId: string; readonly seit: string }[]>;
}

export interface AbrufstandDeps {
  readonly zugangRepo: BankzugangRepository;
  readonly zuordnungRepo: KontozuordnungRepository;
  readonly kontoRepo: ZahlungskontoRepository;
  /** Optional: ohne ihn gibt es keine Freigaben zu zeigen. */
  readonly freigaben?: FreigabenLeser;
}

export async function abrufstandLaden(heute: string, deps: AbrufstandDeps): Promise<Abrufstand> {
  const [zugaenge, zuordnungen, konten, offene] = await Promise.all([
    deps.zugangRepo.alle(),
    deps.zuordnungRepo.alle(),
    deps.kontoRepo.alle(),
    deps.freigaben ? deps.freigaben.offene() : Promise.resolve([]),
  ]);
  const freigabeSeit = new Map(offene.map((f) => [f.zugangId, f.seit]));
  const aktiv = new Set(konten.filter(istAktiv).map((k) => k.id));

  const staende: Zugangsstand[] = [];
  for (const zugang of zugaenge) {
    const eigene = zuordnungen.filter((z) => z.zugangId === zugang.id && aktiv.has(z.zahlungskontoId));
    // Ohne aktives Konto gibt es nichts, was veralten könnte — etwa ein Zugang, der nur
    // ein Depot führt. Abrufen lässt er sich trotzdem, deshalb zählt er bei `hatZugang`.
    if (eigene.length === 0) continue;

    // Ein Konto ohne Datum wurde noch nie abgerufen; es ist älter als jedes andere.
    const nieAbgerufen = eigene.some((z) => !z.letzterAbrufBis);
    const aeltester = nieAbgerufen
      ? undefined
      : eigene.map((z) => z.letzterAbrufBis as string).sort()[0];

    staende.push({
      zugangId: zugang.id,
      bezeichnung: zugang.bezeichnung,
      letzterAbrufBis: aeltester,
      veraltet: aeltester === undefined || tageBis(aeltester, heute) >= ABRUF_VERALTET_TAGE,
      ...(freigabeSeit.has(zugang.id) ? { freigabeNoetigSeit: freigabeSeit.get(zugang.id) } : {}),
    });
  }
  return { hatZugang: zugaenge.length > 0, zugaenge: staende };
}
