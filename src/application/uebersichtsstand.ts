// Die Seite „Stand" der Übersicht in der neuen Oberfläche: wie viel ist frei, was ist offen,
// was ist zu tun. Ein Aufruf, ein Lesen des Bestands, und nur, was die Seite zeigt —
// `uebersichtLaden` trägt daneben drei Monatsergebnisse und die Vorschau.
//
// Keine Zahl entsteht hier: frei kommt aus `freiJeKonto`, der Rest der Budgets aus
// `budgetstaende`, die offenen Verträge aus `offeneZahlungen`, die Aufgaben aus `aufgabenAus`.
// Es sind dieselben Funktionen wie auf den Seiten Konto, Budgets, Verträge und „Zu erledigen";
// dass die Zahlen dort gleich sind, prüft `adapters/kontoseiten.test.ts` am Spielstand.

import { offeneZahlungen, type Cent } from "../core";
import { aufgabenAus, type AufgabenDeps } from "./aufgabensicht";
import { budgetstaende } from "./budgets/budgetsichten";
import { freibestandLaden, freiJeKontoAus, type FreiJeKontoDeps } from "./freiJeKonto";
import { budgetname } from "./kontobelegung";
import { depotwertJeKontoLaden, type DepotstandDeps, type Depotwertangabe } from "./kontoseiten";

/** Ein geführtes Konto in der Übersicht. */
export interface Standkonto {
  readonly id: string;
  readonly name: string;
  readonly liquide: boolean;
  /** Der gebuchte Stand; bei einem Depot zählt stattdessen `depot`. */
  readonly stand: Cent;
  readonly depot?: Depotwertangabe;
  readonly frei: Cent;
}

/** Ein monatliches Budget im laufenden Monat. */
export interface Standbudget {
  readonly id: string;
  readonly name: string;
  /** 0, oder 1 und mehr für ein Budget unter einem anderen; die Liste steht in Baumordnung. */
  readonly tiefe: number;
  readonly verbraucht: Cent;
  readonly betrag: Cent;
  /** Nie negativ: ein überzogenes Budget hat nichts mehr offen (`verbraucht` > `betrag`). */
  readonly offen: Cent;
}

export interface Uebersichtsstand {
  /** Der letzte Tag, bis zu dem `frei` und `offen` gelten: das Ende des laufenden Monats. */
  readonly bis: string;
  /**
   * Über alle liquiden Konten. Das kann mehr sein als die Summe ihrer `frei`: eine geplante
   * Umbuchung zwischen zweien geht bei einem ab und nimmt beiden zusammen nichts weg.
   */
  readonly frei: Cent;
  /** Wie viel unter „Zu erledigen" steht. */
  readonly aufgaben: number;
  readonly offen: {
    /** Was aus Verträgen noch abgeht, positiv; von jedem geführten Konto, ohne Umbuchungen. */
    readonly vertraege: Cent;
    /** Σ `offen` der Budgets unten. */
    readonly budgets: Cent;
  };
  readonly konten: readonly Standkonto[];
  readonly budgets: readonly Standbudget[];
}

export interface UebersichtsstandDeps
  extends FreiJeKontoDeps, DepotstandDeps, Pick<AufgabenDeps, "umsatzRepo" | "freigabeRepo" | "vertragRepo"> {}

export async function uebersichtsstandLaden(deps: UebersichtsstandDeps, heute: string): Promise<Uebersichtsstand> {
  const [bestand, umsaetze, freigaben, vertraege, depotwerte] = await Promise.all([
    freibestandLaden(deps),
    deps.umsatzRepo.alle(),
    deps.freigabeRepo.alle(),
    deps.vertragRepo.alle(),
    depotwertJeKontoLaden(deps),
  ]);
  const frei = freiJeKontoAus(bestand, heute);
  const kategorieNamen = new Map(bestand.kategorien.map((k) => [k.id, k.name]));
  const budgets = budgetstaende(bestand.sicht, heute).map((s): Standbudget => ({
    id: s.budget.id,
    name: budgetname(s.budget, kategorieNamen),
    tiefe: s.tiefe,
    verbraucht: s.verbraucht,
    betrag: s.rahmen,
    offen: Math.max(0, s.rest),
  }));
  return {
    bis: frei.bis,
    frei: frei.summe.frei,
    aufgaben: aufgabenAus({ buchungen: bestand.buchungen, umsaetze, freigaben, vertraege }, heute).anzahl,
    offen: {
      vertraege: Math.abs(offeneZahlungen({ ...bestand, heute }).bisMonatsende),
      budgets: budgets.reduce((s, b) => s + b.offen, 0),
    },
    konten: frei.konten.map((k): Standkonto => {
      const depot = depotwerte.get(k.kontoId);
      return { id: k.kontoId, name: k.bezeichnung, liquide: k.liquide, stand: k.stand, ...(depot ? { depot } : {}), frei: k.frei };
    }),
    budgets,
  };
}
