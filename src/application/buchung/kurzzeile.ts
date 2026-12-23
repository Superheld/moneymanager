// Eine Buchung als Zeile der neuen Oberfläche: nur, was die Zeile zeigt.
//
// Anders als `Buchungszeile` trägt sie nicht die ganze Buchung. Dort braucht sie der alte
// Dialog, und die Sammelbearbeitung schreibt sie zurück; hier genügt die Kennung, weil jeder
// weitere Aufruf mit ihr fragt und der Ort der Daten den frischen Stand liest. Über die
// Leitung geht damit nur, was auf dem Bildschirm steht.

import type { Cent, IstBuchung } from "../../core";
import type { Umsatz } from "../import/umsatz";
import { zeilenname } from "./buchungszeile";

/** Die Angaben ohne Fragezeichen stehen immer; die übrigen nur, wenn sie zutreffen. */
export interface Kurzzeile {
  readonly id: string;
  readonly datum: string;
  /** Wer: eigene Notiz, sonst Empfänger, sonst Verwendungszweck. Leer, wenn es nichts davon gibt. */
  readonly name: string;
  /**
   * `null` heisst: keine Kategorie, die Oberfläche schreibt „ungeplant" — ausser bei einer
   * Umbuchung (sie braucht keine) und bei einer aufgeteilten (die Teile haben ihre eigenen).
   */
  readonly kategorie: string | null;
  /** Vorzeichenbehaftet. */
  readonly betrag: Cent;
  readonly umbuchung?: true;
  readonly aufgeteilt?: true;
  /** Trägt den Marker „ansehen". */
  readonly ansehen?: true;
}

export function kurzzeile(b: IstBuchung, umsatz: Umsatz | undefined, kategorieNamen: ReadonlyMap<string, string>): Kurzzeile {
  return {
    id: b.id,
    datum: b.datum,
    name: zeilenname(b, umsatz),
    kategorie: (b.kategorieId && kategorieNamen.get(b.kategorieId)) || null,
    betrag: b.betrag,
    // Dieselbe Frage wie im Filter „Umbuchungen" (`registerfilter`).
    ...(b.gegenkontoId ? { umbuchung: true as const } : {}),
    ...(b.aufteilungen?.length ? { aufgeteilt: true as const } : {}),
    ...(b.zuPruefen ? { ansehen: true as const } : {}),
  };
}
