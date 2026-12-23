// Was eine Rücklage von sich aus über ihre Kategorie und ihre Zuordnungen weiss — ohne
// Blick auf ein Budget.
//
// Die Abwägung zwischen beiden („trägt diese Buchung das Budget oder die Rücklage?")
// steht bereichsübergreifend in `../zustaendigkeit.ts`, weil sie keinem der beiden Bereiche
// gehört. Hier bleibt, was nur die Rücklage betrifft: welche Zuordnungen es gibt, an
// welchen Tagen sie ihre Kategorie trägt und welche Rücklagen zur Wahl stehen. Rücklagen
// kennen keine Budgets (`src/architektur.test.ts`, „Modulgrenzen").

import type { Elternkarte } from "../kategorien/kategorie";
import { ruecklagengruppe, type Ruecklage } from "./ruecklage";

/**
 * Eine ausdrückliche Zuordnung: welche Rücklage einen Anteil einer Buchung trägt (seit
 * Migration 79, Tabelle `ruecklage_zuordnung`).
 *
 * Gebraucht wird sie, wo die Kategorie nicht entscheidet: wenn mehrere Rücklagen an ihr
 * hängen, wenn die Ausgabe in einer fremden Kategorie liegt — und für ein Sparziel OHNE
 * Kategorie ist sie der einzige Weg (`nimmtZuordnungenAn`). Der Anteil wird über seine KATEGORIE benannt und nicht über
 * seinen Index: die Aufteilungen bekommen bei jedem Speichern neue IDs, die Kategorie
 * bleibt. Ändert jemand sie, passt die Zuordnung zu keinem Anteil mehr, und die Buchung
 * wird neu eingeordnet — eine neue Kategorie ist eine neue Frage.
 */
export interface Ruecklagenzuordnung {
  readonly istbuchungId: string;
  /** Der Anteil mit dieser Kategorie; fehlt sie, gilt die Zuordnung der ganzen Buchung. */
  readonly kategorieId?: string;
  /** Fehlt sie, heisst das „ausdrücklich keine Rücklage" — nicht „noch offen". */
  readonly ruecklageId?: string;
}

/**
 * Trägt die Rücklage ihre Kategorie an diesem Tag?
 *
 * Nur in ihrem Fenster [`findetAb`, `beendetAm`]. Fehlt `findetAb`, findet sie gar nichts
 * über die Kategorie (eine Rücklage von Hand vor der Umstellung).
 */
export function findetAm(r: Ruecklage, datum: string): boolean {
  if (!r.kategorieId) return false;
  if (r.beendetAm && datum > r.beendetAm) return false;
  return !!r.findetAb && datum >= r.findetAb;
}

/**
 * Altbestand: eine Sparrate ohne Kategorie UND ohne Fundfenster — von Hand angelegt, bevor
 * Rücklagen ihre Ausgaben fanden (vor Migration 79). Sie rechnet wie damals: sie findet
 * nichts, nimmt keine Zuordnung an und wird mit einer Buchung AUSGEBUCHT statt
 * abgeschlossen. Trägt jemand eine Kategorie nach, bekommt sie ihr Fundfenster und ist
 * keiner mehr.
 *
 * Am Fundfenster und nicht an der Kategorie allein hängt es, seit die Kategorie freiwillig
 * ist: ein Sparziel ohne Kategorie, das heute angelegt wird, bekommt sein Fundfenster ab
 * Beginn — es trägt ab dann, was man ihm zuordnet. Ein Wertverlust ist nie Altbestand
 * (Migration 89): er braucht keine Kategorie und wird immer abgeschlossen.
 */
export function istAltbestand(r: Pick<Ruecklage, "kategorieId" | "findetAb" | "gruppe" | "kauf">): boolean {
  return !r.kategorieId && !r.findetAb && ruecklagengruppe(r) !== "wertverlust";
}

/**
 * Darf dieser Rücklage ein Anteil ausdrücklich zugeordnet werden?
 *
 * Mit Kategorie immer. Ohne Kategorie nur ein Sparziel, das kein Altbestand ist: es
 * trägt GENAU das, was man ihm zuordnet (die Kamera — eine Buchung; ein Vorhaben quer
 * über Kategorien — mehrere). Der Altbestand findet über seine Ausbuchung, eine Zuordnung
 * wäre dort eine zweite, stille Regel daneben. Einem Wertverlust ohne Kategorie gehört
 * die Buchung seines Kaufs und sonst nichts.
 */
export function nimmtZuordnungenAn(r: Pick<Ruecklage, "kategorieId" | "findetAb" | "gruppe" | "kauf">): boolean {
  if (r.kategorieId) return true;
  return ruecklagengruppe(r) !== "wertverlust" && !!r.findetAb;
}

/**
 * Die Rücklagen, denen ein Anteil mit dieser Kategorie zugeordnet werden darf: jede, die
 * an der Kategorie oder an einem ihrer Vorfahren hängt — an der Kategorie samt ihren
 * Unterkategorien, wie sie auch von selbst findet. Nächste Ebene zuerst.
 *
 * Eine Rücklage ohne Kategorie steht nie darin: sie hängt an keinem Knoten. Ein Sparziel
 * ohne Kategorie steht für JEDEN Anteil unter den weiteren (`fremdeRuecklagen`). Beendete
 * gehören nicht dazu — ihnen wird nichts mehr zugeordnet.
 *
 * Die eine Stelle für die Prüfung an der Anwendungsgrenze (`ruecklageZuordnen`) und für
 * die Auswahl im Buchungsdialog: was man sieht, ist genau das, was sich speichern lässt.
 *
 * Nimmt die Elternkarte und nicht die Kategorien: gefragt wird je Anteil jeder Buchung, und
 * so kann keine Fassung den Baum hier drin je Frage neu lesen.
 */
export function waehlbareRuecklagen(
  eltern: Elternkarte,
  ruecklagen: readonly Ruecklage[],
  kategorieId: string | undefined,
): Ruecklage[] {
  if (!kategorieId) return [];
  const raus: Ruecklage[] = [];
  let knoten: string | undefined = kategorieId;
  for (let i = 0; knoten && i < 100; i++) {
    for (const r of ruecklagen) if (!r.beendetAm && r.kategorieId === knoten) raus.push(r);
    knoten = eltern.get(knoten);
  }
  return raus;
}

/**
 * Die Rücklagen, denen ein Anteil AUSSERHALB ihrer Kategorie zugeordnet werden darf (seit
 * 2026-11-22, Nachtrag zu ADR-0006): jede, die noch läuft, Zuordnungen annimmt
 * (`nimmtZuordnungenAn` — auch ein Sparziel ohne Kategorie, seit 2026-12-01) und nicht
 * schon über `waehlbareRuecklagen` zur Wahl steht — und deren laufender Zyklus am Tag der
 * Buchung schon begonnen hat. Nach Name.
 *
 * Der Fall dahinter: Fernseher und Rechner stehen beide unter „Elektronik", der Kauf des
 * Fernsehers soll aber die Rücklage „Fernseher" belasten und nicht, was an „Elektronik"
 * hängt. Die Zuordnung gewinnt in `zustaendigkeit` ohnehin vor allem anderen; gesperrt
 * war bis dahin nur die Wahl.
 *
 * Zwei Grenzen, beide konservativ (eine dritte — nur was abgeschlossen wird — ist mit
 * Migration 90 gegenstandslos: was weiterläuft, ist ein Budget mit Übertrag und steht
 * hier gar nicht zur Wahl):
 *
 *   • **Nicht vor ihrem Beginn.** Eine Entnahme vor dem Beginn des laufenden Zyklus zählt
 *     in keinem Zyklus (`imFenster` in `topf.ts`): die Einordnung führte sie als Entnahme,
 *     und kosten würde sie nirgends — der Monat sähe besser aus, als er war.
 *   • **Kein Altbestand und kein Wertverlust ohne Kategorie** (`nimmtZuordnungenAn`).
 */
export function fremdeRuecklagen(
  eltern: Elternkarte,
  ruecklagen: readonly Ruecklage[],
  kategorieId: string | undefined,
  datum: string,
): Ruecklage[] {
  const eigene = new Set(waehlbareRuecklagen(eltern, ruecklagen, kategorieId).map((r) => r.id));
  return ruecklagen
    .filter((r) => !r.beendetAm && nimmtZuordnungenAn(r))
    .filter((r) => !eigene.has(r.id) && r.beginn <= datum)
    .sort((a, b) => a.bezeichnung.localeCompare(b.bezeichnung));
}
