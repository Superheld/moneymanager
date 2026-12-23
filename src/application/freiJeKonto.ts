// Was je Konto wirklich frei ist, geladen und fertig gerechnet.
//
// Die Regel und ihre Kanten stehen in `core/freiJeKonto.ts`; hier wird nur zusammengetragen.
// Stand und Ansprüche kommen aus `belegungssicht` — dieselbe Stelle, die Kontoauszug,
// Rücklagen und Budgets lesen, damit das Zurückgelegte überall dieselbe Zahl ist.
//
// **Liegt direkt in `src/application/`**, weil es Konten, Verträge, Rücklagen und Budgets
// zusammenzieht, wie `kontobelegung.ts`.

import {
  freiJeKonto,
  type Budget,
  type FreiJeKonto,
  type IstBuchung,
  type Kategorie,
  type Vertragserkennung,
  type Vormerkung,
  type Zahlungskonto,
  type Zahlungsregel,
  type Zustaendigkeitssicht,
} from "../core";
import { belegungssicht, budgetname, zustaendigkeitssichtMit, type KontobelegungDeps } from "./kontobelegung";
import type { VertragserkennungRepository, VormerkungRepository, ZahlungsregelRepository } from "./ports";
import { ruecklagenbestandLaden, type Ruecklagenbestand } from "./ruecklagen/ruecklagenbestand";

export interface FreiJeKontoDeps extends KontobelegungDeps {
  readonly regelRepo: ZahlungsregelRepository;
  readonly vormerkungRepo: VormerkungRepository;
  readonly erkennungRepo: VertragserkennungRepository;
}

/**
 * Der gelesene Bestand hinter der Rechnung. Getrennt von ihr, damit eine Seite, die neben
 * `frei` noch Budgets und Verträge zeigt (`uebersichtsstand.ts`), alles aus EINEM Lesen nimmt:
 * zweimal zu lesen kostete auf dem Server das Doppelte, und zwischen beiden könnte jemand
 * geschrieben haben.
 */
export interface Freibestand {
  readonly konten: readonly Zahlungskonto[];
  readonly buchungen: readonly IstBuchung[];
  readonly ruecklagenbestand: Ruecklagenbestand;
  readonly kategorien: readonly Kategorie[];
  readonly budgets: readonly Budget[];
  readonly regeln: readonly Zahlungsregel[];
  readonly vormerkungen: readonly Vormerkung[];
  readonly erkennungen: readonly Vertragserkennung[];
  readonly vertragJeBuchung: ReadonlyMap<string, string>;
  /** MIT den Rücklagen — dieselbe Sicht wie im Bereich Budgets (`budgetsichtLaden`). */
  readonly sicht: Zustaendigkeitssicht;
}

export async function freiJeKontoLaden(deps: FreiJeKontoDeps, heute: string): Promise<FreiJeKonto> {
  return freiJeKontoAus(await freibestandLaden(deps), heute);
}

export async function freibestandLaden(deps: FreiJeKontoDeps): Promise<Freibestand> {
  const [konten, buchungen, rb, kategorien, budgets, zuordnungen, regeln, vormerkungen, erkennungen] = await Promise.all([
    deps.kontoRepo.alle(),
    deps.ledger.alle(),
    ruecklagenbestandLaden(deps.ruecklagenRepo, deps.ruecklagenzuordnungRepo),
    deps.kategorieRepo.alle(),
    deps.budgetRepo.alle(),
    deps.zuordnungRepo.alle(),
    deps.regelRepo.alle(),
    deps.vormerkungRepo.alle(),
    deps.erkennungRepo.alle(),
  ]);
  const vertragJeBuchung = new Map<string, string>();
  for (const z of zuordnungen) if (z.vertragId) vertragJeBuchung.set(z.istbuchungId, z.vertragId);

  const sicht = zustaendigkeitssichtMit({ buchungen, kategorien, budgets, vertragsBuchungen: new Set(vertragJeBuchung.keys()) }, rb);
  return { konten, buchungen, ruecklagenbestand: rb, kategorien, budgets, regeln, vormerkungen, erkennungen, vertragJeBuchung, sicht };
}

export function freiJeKontoAus(bestand: Freibestand, heute: string): FreiJeKonto {
  const { konten, buchungen, ruecklagenbestand: rb, kategorien, budgets, regeln, vormerkungen, erkennungen, vertragJeBuchung, sicht } = bestand;
  const { jeKonto, namen } = belegungssicht({ konten, buchungen, ruecklagen: rb.ruecklagen, sicht }, heute);
  const kategorieNamen = new Map(kategorien.map((k) => [k.id, k.name]));
  return freiJeKonto({
    konten,
    buchungen,
    belegung: jeKonto,
    ruecklagen: rb.ruecklagen,
    sicht,
    regeln,
    vertragJeBuchung,
    vormerkungen,
    erkennungen,
    // Die Belegung nennt nur, was etwas beanspruchen kann; die monatlichen Budgets kommen dazu.
    namen: new Map([...namen, ...budgets.map((b) => [b.id, budgetname(b, kategorieNamen)] as const)]),
    heute,
  });
}
