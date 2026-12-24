// Übersicht, Details: der laufende Monat bis zu seinem Ende (`core/monatsplanung.ts`).
//
// Ein eigener kleiner Aufruf neben `analysekosten`: der rechnet über zwölf Monate zurück und
// fragt nach Kosten, dieser über einen nach vorn und fragt nach Fälligkeit. Gelesen wird
// derselbe Bestand wie für `frei` (`freibestandLaden`), dazu Vorsorge und Schulden.
//
// **Liegt direkt in `src/application/`** aus demselben Grund wie `uebersicht.ts`.

import { ergebnisbasis, monatsplanung, type Ergebnisbasis, type Monatsplanung } from "../core";
import { freibestandLaden, type Freibestand, type FreiJeKontoDeps } from "./freiJeKonto";
import { vermoegensbestandLaden } from "./vermoegen/vermoegensichten";
import { ergebnisvorsorgeLaden, type VorsorgeDeps } from "./vorsorge/vorsorge";

export interface MonatsplanDeps extends FreiJeKontoDeps {
  readonly vorsorge: VorsorgeDeps;
}

/** Die Eingabe der Ergebnisrechnung mit dem Bestand dahinter, aus einem Lesen; auch der Verlauf der Analyse rechnet damit. */
export async function ergebnisbestandLaden(deps: MonatsplanDeps, heute: string): Promise<{ readonly basis: Ergebnisbasis; readonly bestand: Freibestand }> {
  // Auch das Vermögen hinter der Vorsorge liest jede Buchung; einmal gelesen genügt für beide.
  const gelesen = deps.ledger.alle();
  const ledger = { ...deps.ledger, alle: () => gelesen };
  const vermoegen = vermoegensbestandLaden({ ...deps.vorsorge, ledger });
  const [bestand, { verbindlichkeiten, staende }, vorsorge] = await Promise.all([
    freibestandLaden({ ...deps, ledger }),
    vermoegen,
    ergebnisvorsorgeLaden(deps.vorsorge, vermoegen),
  ]);
  const { konten, buchungen, ruecklagenbestand, kategorien, budgets, regeln, vertragJeBuchung } = bestand;
  const basis = ergebnisbasis({
    ...ruecklagenbestand,
    regeln,
    budgets,
    ist: buchungen,
    kategorien,
    konten,
    vertragJeBuchung,
    heute,
    vorsorge,
    schulden: { verbindlichkeiten, staende },
  });
  return { basis, bestand };
}

export async function monatsplanLaden(deps: MonatsplanDeps, heute: string): Promise<Monatsplanung> {
  const { basis, bestand } = await ergebnisbestandLaden(deps, heute);
  return monatsplanung(basis, bestand);
}
