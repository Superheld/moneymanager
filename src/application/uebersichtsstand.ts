// Die Seite „Stand" der Übersicht in der neuen Oberfläche: wie viel ist frei, was ist zu tun,
// was ist zuletzt passiert und was kommt noch. Ein Aufruf, ein Lesen des Bestands, und nur, was die Seite zeigt —
// `uebersichtLaden` trägt daneben drei Monatsergebnisse und die Vorschau über 90 Tage.
//
// Keine Zahl entsteht hier: frei kommt aus `freiJeKonto`, der Rest der Budgets aus
// `budgetstaende`, das Kommende aus `kommtNochAus`, die Aufgaben aus `aufgabenAus`.
// Es sind dieselben Funktionen wie auf den Seiten Konto, Budgets, Verträge und „Zu erledigen";
// dass die Zahlen dort gleich sind, prüft `adapters/kontoseiten.test.ts` am Spielstand.

import { einrichtungsstand, type Cent, type EinrichtungsschrittId } from "../core";
import { aufgabenAus, type AufgabenDeps } from "./aufgabensicht";
import { inboxzeilen } from "./inboxsicht";
import { belegZuBuchung } from "./buchung/belegZuBuchung";
import { budgetstaende } from "./budgets/budgetsichten";
import { freibestandLaden, freiJeKontoAus, type FreiJeKontoDeps } from "./freiJeKonto";
import { ERSTER_BLICK, kommtNochAus, zuletztGebucht, type Geldzeile, type Kommtmonat, type Kommtzeile } from "./kommtNoch";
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
  /** Der letzte Tag, bis zu dem `frei` und `kommt` reichen: das Ende des laufenden Monats. */
  readonly bis: string;
  /**
   * Über alle liquiden Konten. Das kann mehr sein als die Summe ihrer `frei`: eine geplante
   * Umbuchung zwischen zweien geht bei einem ab und nimmt beiden zusammen nichts weg.
   */
  readonly frei: Cent;
  /** Wie viel unter „Zu erledigen" steht. */
  readonly aufgaben: number;
  /** Was die App als Nächstes wissen muss, damit die Zahlen stimmen; fehlt, wenn nichts mehr fehlt. */
  readonly fehlt?: EinrichtungsschrittId;
  /** Die jüngsten Buchungen über alle Konten, neueste zuerst, höchstens `ERSTER_BLICK`. */
  readonly zuletzt: readonly Geldzeile[];
  /** Was bis `bis` noch kommt: die nächsten `ERSTER_BLICK` Zeilen, die Summen über alle. */
  readonly kommt: Kommtmonat & {
    readonly zeilen: readonly Kommtzeile[];
    /** Wie viele Zeilen die ganze Liste danach noch hat: der nächste Monat. */
    readonly danach: number;
  };
  readonly konten: readonly Standkonto[];
  readonly budgets: readonly Standbudget[];
}

export interface UebersichtsstandDeps
  extends FreiJeKontoDeps, DepotstandDeps, Pick<AufgabenDeps, "umsatzRepo" | "freigabeRepo" | "laufRepo"> {}

export async function uebersichtsstandLaden(deps: UebersichtsstandDeps, heute: string): Promise<Uebersichtsstand> {
  const [bestand, umsaetze, freigaben, entwuerfe, depotwerte] = await Promise.all([
    freibestandLaden(deps),
    deps.umsatzRepo.alle(),
    deps.freigabeRepo.alle(),
    inboxzeilen(deps).then((z) => z.length),
    depotwertJeKontoLaden(deps),
  ]);
  const { naechster } = einrichtungsstand({
    kontenAnzahl: bestand.konten.length,
    buchungen: bestand.buchungen,
    regeln: bestand.regeln,
    budgets: bestand.budgets,
    ruecklagenAnzahl: bestand.ruecklagenbestand.ruecklagen.length,
    heute,
  });
  const frei = freiJeKontoAus(bestand, heute);
  const belege = belegZuBuchung(umsaetze);
  const { monate, zeilen } = kommtNochAus(bestand, belege, heute);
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
    aufgaben: aufgabenAus({ buchungen: bestand.buchungen, umsaetze, freigaben, entwuerfe }).anzahl,
    ...(naechster ? { fehlt: naechster.id } : {}),
    zuletzt: zuletztGebucht(bestand, belege, heute),
    kommt: { ...monate[0], zeilen: zeilen.slice(0, Math.min(ERSTER_BLICK, monate[0].anzahl)), danach: monate[1].anzahl },
    konten: frei.konten.map((k): Standkonto => {
      const depot = depotwerte.get(k.kontoId);
      return { id: k.kontoId, name: k.bezeichnung, liquide: k.liquide, stand: k.stand, ...(depot ? { depot } : {}), frei: k.frei };
    }),
    budgets,
  };
}
