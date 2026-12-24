// Was der Bereich Vermögen zu zeigen hat — fertig gerechnet.
//
// Die Sicht führt zusammen, was sonst an vier Stellen liegt: Konten (aus Buchungen),
// Depots (von der Bank gemeldet), Vermögenswerte und Schulden (von Hand eingetragen).
// Gerechnet wird im Kern (`nettovermoegen`); hier wird geholt, sortiert und benannt.
//
// Die Grenze zur Übersicht: deren Karte „Was da ist" zeigt die KONTEN je Klasse und wem
// ihr Geld gehört. Hier steht alles, was jemand besitzt und schuldet — auch das, was auf
// keinem Konto liegt.

import { type Cent, type VermoegensEingabe } from "../../core";
import type {
  DepotRepository,
  LedgerPort,
  VermoegenRepository,
  VertragRepository,
  ZahlungskontoRepository,
} from "../ports";

export interface VermoegenDeps {
  readonly vermoegenRepo: VermoegenRepository;
  readonly kontoRepo: ZahlungskontoRepository;
  readonly ledger: LedgerPort;
  readonly depotRepo: DepotRepository;
  readonly vertragRepo: VertragRepository;
  /**
   * Welches Konto an welchem Bankzugang hängt — nur gebraucht, um ein Konto zu
   * erkennen, dessen Stand ein abgerufenes Depot IST (siehe `vermoegenLaden`).
   */
  readonly kontozuordnungen?: () => Promise<
    readonly { zugangId: string; schluessel: string; zahlungskontoId: string }[]
  >;
}

/** Eine Beobachtung, wie die Oberfläche sie zeigt: Wert bzw. Restschuld zum Stichtag. */
export interface Beobachtungszeile {
  readonly stichtag: string;
  readonly betrag: Cent;
}

/** Was die Rechnung braucht und nicht der Bereich Vermögen allein. */
export type VermoegensbestandDeps = Omit<VermoegenDeps, "vertragRepo">;

/**
 * Der Bestand, über den `nettovermoegen` rechnet — an EINER Stelle geholt, weil die
 * Vorsorge (`../vorsorge/vorsorge.ts`) gegen dieselbe Auswahl rechnen muss. Holte sie
 * sich Konten und Depots selbst, zählte früher oder später eines davon dort anders.
 */
export async function vermoegensbestandLaden(deps: VermoegensbestandDeps): Promise<VermoegensEingabe> {
  const [gegenstaende, werte, verbindlichkeiten, staende, alleKonten, buchungen, depots, depotwerte, zuordnungen] =
    await Promise.all([
      deps.vermoegenRepo.gegenstaende(),
      deps.vermoegenRepo.werte(),
      deps.vermoegenRepo.verbindlichkeiten(),
      deps.vermoegenRepo.staende(),
      deps.kontoRepo.alle(),
      deps.ledger.alle(),
      deps.depotRepo.alle(),
      deps.depotRepo.werte(),
      deps.kontozuordnungen?.() ?? Promise.resolve([]),
    ]);

  // Ein Konto, an dem ein abgerufenes Depot hängt, zeigt im Kontenbereich den Depotwert
  // statt seines eigenen Stands (`depotJeKonto`). Zählte es hier trotzdem mit, stünde
  // dasselbe Vermögen einmal unter „Konten" und einmal unter „Depots". Es zählt als
  // Depot: das ist die Zahl, die die Bank gemeldet hat.
  const mitDepot = new Set(
    zuordnungen
      .filter((z) => depots.some((d) => d.zugangId === z.zugangId && d.schluessel === z.schluessel))
      .map((z) => z.zahlungskontoId),
  );
  const konten = alleKonten.filter((k) => !mitDepot.has(k.id));

  return { konten, buchungen, depots, depotwerte, gegenstaende, werte, verbindlichkeiten, staende };
}

