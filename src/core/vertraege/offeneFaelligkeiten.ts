// Was von den Verträgen noch aussteht — die EINE Regel dafür, welche Fälligkeit offen ist.
//
// Zwei Stellen rechnen voraus: die Liquiditätsvorschau (`core/liquiditaet.ts`, „Reicht
// das Geld?") und die Vorschau der Übersicht („Was noch kommt", `vorschauAlleKonten`
// unten). Beide projizierten bis 2026-12-04 selbst, ab heute, und beide hatten denselben
// Fehler in zwei Richtungen: eine Rate, die schon gebucht war, stand noch einmal da, und
// eine, die sich verspätete, stand am Tag nach ihrem Termin gar nicht mehr da. Wer
// vorausrechnet, fragt deshalb hier (`offeneFaelligkeiten`) und projiziert nicht selbst —
// sonst gilt dieselbe Rate an einer Stelle als bezahlt und an der anderen als kommend.
//
// Eigene Datei neben `faelligkeit.ts` und nicht darin: sie fragt die Erkennung
// (`vertragZuordnung.ts`), und die hängt über die Umbuchungsverträge selbst an der
// Messung dort.
//
// Sie liegt bei den Verträgen und nicht bei der Buchung, wo `vorschauAlleKonten` bis
// dahin stand (`buchung/kontoregister.ts`): ob eine Fälligkeit erledigt ist, entscheidet
// die Zuordnung zum Vertrag, und die Buchung kennt keinen Vertrag über sich.

import type { Cent } from "../basis/geld";
import { addTage, parseIso, tageBis, tageImMonat, toIso } from "../basis/datum";
import type { Charakter, Zahlungsregel } from "../basis/zahlungsregel";
import { istAktiv, normalisiereIban, type Zahlungskonto } from "../konten/konto";
import type { Vormerkung } from "../konten/vormerkung";
import type { PlanRef } from "../buchung/istbuchung";
import { naechsteFaelligkeit, projiziereRegel, type Planbuchung } from "../buchung/projektion";
import type { Zahlungsspur } from "../buchung/zahlungsspur";
import { gebuchteFaelligkeiten, naechstgelegeneFaelligkeit } from "./faelligkeit";
import { umbuchungsregelFuer } from "./umbuchungErkennung";
import { passtZu, type Vertragserkennung } from "./vertragZuordnung";

/**
 * Der Vertrag, dem eine VORMERKUNG gehört — oder null.
 *
 * Eine Vormerkung ist keine Buchung und trägt keine Zuordnung (`konten/vormerkung.ts`);
 * gefragt wird deshalb die Erkennung selbst, mit denselben Merkmalen, an denen sie eine
 * gebuchte Zahlung erkennt (`passtZu`: Empfänger, Verwendungszweck, Betragsspanne,
 * Zeitraum, Fälligkeitsfenster, Konto). Betragsnähe und Tag allein ordnen nichts zu —
 * dieselbe Haltung wie überall, wo ein Betrag nur zufällig passen kann.
 *
 * Drei Dinge daran:
 *
 *   • **Genau EIN Vertrag muss sie erkennen.** Bei einer Buchung entscheidet `besser`
 *     zwischen mehreren Regeln, und ein Fehlgriff steht danach sichtbar an der Buchung,
 *     wo ihn jemand korrigiert. Diese Zurechnung steht nirgends: sie ist eine Rechnung
 *     der Vorschau, die niemand sieht und niemand korrigieren kann. Wo zwei Verträge
 *     passen, wird deshalb nicht gewählt, sondern nichts getan.
 *   • **`INFO` zählt nicht.** Die Bank bucht diese Zeile nicht, im Stand steckt sie
 *     nicht (`vormerkungslast`) — sie kann keine Rate erledigen.
 *   • **Fehlt das Datum, gilt heute.** Was die Bank schon kennt, ist näher als alles
 *     Datierte; die Merkmale mit Datum (Zeitraum, Fälligkeitsfenster) messen dann daran.
 *
 * Zwei Wege, je nachdem, was die Vormerkung trägt:
 *
 *   • **Ein Vertrag über die Gläubiger-ID** erkennt sich, wenn die Bank sie zur
 *     Vormerkung liefert (`Vormerkung.glaeubigerId`); sonst bleibt nur, was Empfänger
 *     und Zweck hergeben.
 *   • **Ein Umbuchungsvertrag** wird am Weg erkannt, nicht am Empfänger. Das Gegenkonto
 *     folgt aus der IBAN der Gegenseite, wenn es die eines EIGENEN Kontos ist
 *     (`umbuchung`); dann gilt dieselbe Regel wie für das abgehende Bein einer Buchung
 *     (`umbuchungsregelFuer`: Weg, genau der Betrag, Termin). Nennt die Bank keine IBAN
 *     oder gehört sie keinem eigenen Konto, ist es keine Umbuchung, und nichts wird
 *     geraten.
 *
 * Wo die Bank die Angabe nicht liefert, bleibt es, wie es war: die Rate geht an ihrem
 * Termin ein zweites Mal ab, bis die Bank sie bucht.
 */
export function vertragFuerVormerkung(
  erkennungen: readonly Vertragserkennung[],
  vormerkung: Vormerkung,
  heute: string,
  /** Die Verträge mit Weg und die eigenen Konten — nur damit lässt sich eine Umbuchung erkennen. */
  umbuchung?: { readonly regeln: readonly Zahlungsregel[]; readonly konten: readonly Zahlungskonto[] },
): string | null {
  if (vormerkung.buchungsstand === "INFO") return null;
  const gegenkontoId = eigenesGegenkonto(vormerkung, umbuchung?.konten);
  if (gegenkontoId && umbuchung) {
    return (
      umbuchungsregelFuer(umbuchung.regeln, {
        id: vormerkung.id,
        datum: vormerkung.datum ?? heute,
        betrag: vormerkung.betrag,
        gegenpartei: vormerkung.gegenpartei,
        kontoId: vormerkung.zahlungskontoId,
        gegenkontoId,
        charakter: "Umschichtung",
      })?.vertragId ?? null
    );
  }
  const spur: Zahlungsspur = {
    id: vormerkung.id,
    datum: vormerkung.datum ?? heute,
    betrag: vormerkung.betrag,
    gegenpartei: vormerkung.gegenpartei,
    verwendungszweck: vormerkung.verwendungszweck,
    glaeubigerId: vormerkung.glaeubigerId,
    kontoId: vormerkung.zahlungskontoId,
    // Wie bei einer Rohzeile im Import: es gibt noch keine Buchung und damit keinen
    // Charakter. `passtZu` braucht ihn nur, um Umschichtungen auszuschliessen.
    charakter: vormerkung.betrag < 0 ? "Aufwand" : "Ertrag",
  };
  const vertraege = new Set(erkennungen.filter((e) => passtZu(e, spur)).map((e) => e.vertragId));
  if (vertraege.size !== 1) return null;
  return [...vertraege][0];
}

/**
 * Das eigene Konto, auf das diese Vormerkung zielt — über die IBAN der Gegenseite.
 * Nur ein ANDERES eigenes Konto zählt: die eigene IBAN auf der Gegenseite sagt nichts.
 */
function eigenesGegenkonto(v: Vormerkung, konten: readonly Zahlungskonto[] | undefined): string | undefined {
  if (!v.gegenparteiIban || !konten) return undefined;
  const iban = normalisiereIban(v.gegenparteiIban);
  return konten.find((k) => k.iban && k.id !== v.zahlungskontoId && normalisiereIban(k.iban) === iban)?.id;
}

/** Woraus sich ergibt, welche Fälligkeiten schon erledigt sind. */
export interface Erledigungseingabe {
  readonly regeln: readonly Zahlungsregel[];
  readonly buchungen: readonly { readonly id: string; readonly datum: string; readonly betrag: Cent }[];
  /**
   * Welche Buchung welchem Vertrag zugeordnet ist (Buchung → Vertrag). Ohne die Angabe
   * erledigt keine Buchung etwas.
   */
  readonly vertragJeBuchung?: ReadonlyMap<string, string>;
  /**
   * Was die Bank kennt und noch nicht gebucht hat — wirksam nur zusammen mit
   * `erkennungen`. **Nur wer die Vormerkungen auch im STAND führt, gibt sie herein:**
   * eine Rate, die als Vormerkung schon abgezogen ist, darf an ihrem Termin nicht noch
   * einmal abgehen. Wer keinen Stand rechnet, lässt sie weg — dort kommt die Rate ja
   * noch.
   */
  readonly vormerkungen?: readonly Vormerkung[];
  /** Die Erkennungsregeln der Verträge, an denen eine Vormerkung erkannt wird. */
  readonly erkennungen?: readonly Vertragserkennung[];
  /**
   * Die eigenen Konten — nur damit erkennt sich eine geplante Umbuchung als Vormerkung:
   * ihr Gegenkonto folgt aus der IBAN der Gegenseite. Ohne sie erledigt eine Vormerkung
   * keinen Umbuchungsvertrag.
   */
  readonly konten?: readonly Zahlungskonto[];
  readonly heute: string;
}

/**
 * Je Regel die Fälligkeiten, die schon erledigt sind — gebucht, oder als Vormerkung
 * bereits bei der Bank.
 *
 * Gesucht wird über ALLE Buchungen und Vormerkungen und nicht je Konto: ein Vertrag,
 * dessen Rate einmal von einem anderen Konto ging, ist trotzdem bezahlt. Eine Vormerkung
 * zählt dabei wie eine Zahlung an ihrem Tag (ohne Datum: heute) und erledigt die
 * Fälligkeit, die ihr am nächsten liegt — dieselbe Messung wie für eine Buchung
 * (`gebuchteFaelligkeiten`), samt der Richtung: eine vorgemerkte Gutschrift erledigt
 * keine Rate.
 */
export function erledigteFaelligkeiten(e: Erledigungseingabe): Map<string, Set<string>> {
  const zahlungenJeVertrag = new Map<string, { datum: string; betrag: Cent }[]>();
  const merken = (vertragId: string, zahlung: { datum: string; betrag: Cent }) => {
    const liste = zahlungenJeVertrag.get(vertragId);
    if (liste) liste.push(zahlung);
    else zahlungenJeVertrag.set(vertragId, [zahlung]);
  };
  for (const b of e.buchungen) {
    const vertragId = e.vertragJeBuchung?.get(b.id);
    if (vertragId) merken(vertragId, b);
  }
  if (e.erkennungen?.length || e.konten?.length) {
    const umbuchung = e.konten ? { regeln: e.regeln, konten: e.konten } : undefined;
    for (const v of e.vormerkungen ?? []) {
      const vertragId = vertragFuerVormerkung(e.erkennungen ?? [], v, e.heute, umbuchung);
      if (vertragId) merken(vertragId, { datum: v.datum ?? e.heute, betrag: v.betrag });
    }
  }
  const jeRegel = new Map<string, Set<string>>();
  for (const r of e.regeln) {
    const zahlungen = r.vertragId ? zahlungenJeVertrag.get(r.vertragId) : undefined;
    if (zahlungen) jeRegel.set(r.id, gebuchteFaelligkeiten(r, zahlungen));
  }
  return jeRegel;
}

/**
 * Die überfällige Fälligkeit einer Regel — vor heute fällig und noch nicht erledigt —,
 * oder nichts.
 *
 * Bis 2026-12-04 kam so eine Rate in keiner Vorschau vor: projiziert wird ab heute, und
 * was davor lag, galt als geschehen. Geschehen ist es aber nur, wenn es gebucht ist. Eine
 * Abbuchung, die sich verspätet, verschwand am Tag nach ihrem Termin aus der Planung,
 * und der Stand sah bis zur Buchung um eine ganze Rate zu gut aus.
 *
 * **Die Grenze nach hinten ist ein halber Takt, und sie ist nicht gewählt, sondern
 * übernommen:** gefragt wird, welcher Fälligkeit eine Zahlung von HEUTE zugerechnet
 * würde (`naechstgelegeneFaelligkeit`, dieselbe Messung wie in `gebuchteFaelligkeiten`).
 * Liegt die vor heute und ist offen, steht sie noch aus. Liegt heute schon näher an der
 * folgenden, zählte jede Zahlung für die — die alte Fälligkeit könnte dann nie mehr als
 * erledigt gelten und bliebe für immer als überfällig stehen. Deshalb ist es auch
 * höchstens EINE je Regel.
 *
 * Dazu die Grenzen der Regel selbst: nichts vor ihrem Beginn (der Takt wird für die
 * Messung rückwärts verlängert, eine Fälligkeit gibt es dort aber nicht) und nichts nach
 * ihrem Ende.
 */
export function ueberfaelligeFaelligkeit(
  regel: Zahlungsregel,
  heute: string,
  erledigt?: ReadonlySet<string>,
): string | undefined {
  const { faelligkeit } = naechstgelegeneFaelligkeit(regel, heute, true);
  if (faelligkeit >= heute) return undefined;
  if (faelligkeit < regel.startdatum) return undefined;
  if (regel.vertragsende && faelligkeit > regel.vertragsende) return undefined;
  if (erledigt?.has(faelligkeit)) return undefined;
  return faelligkeit;
}

/** Eine Fälligkeit, die noch aussteht — an dem Tag, an dem die Vorschau sie ansetzt. */
export interface OffeneFaelligkeit extends Planbuchung {
  /**
   * Nur bei einer überfälligen: der Tag, an dem sie eigentlich fällig war. `datum` ist
   * dann HEUTE — der früheste Tag, an dem sie noch abgehen kann.
   */
  readonly ueberfaelligSeit?: string;
}

/**
 * Was von EINER Regel noch aussteht: die Fälligkeiten ab heute im Fenster
 * [heute, heute + monate), ohne die erledigten, und davor die überfällige, angesetzt
 * auf heute.
 *
 * `erledigt` sind die Fälligkeiten dieser Regel aus `erledigteFaelligkeiten`.
 */
export function offeneFaelligkeiten(
  regel: Zahlungsregel,
  heute: string,
  monate: number,
  erledigt?: ReadonlySet<string>,
): OffeneFaelligkeit[] {
  const kommend: OffeneFaelligkeit[] = projiziereRegel(regel, heute, monate).filter(
    (p) => !erledigt?.has(p.datum),
  );
  const ueberfaellig = ueberfaelligeFaelligkeit(regel, heute, erledigt);
  if (!ueberfaellig) return kommend;
  return [
    {
      regelId: regel.id,
      bezeichnung: regel.bezeichnung,
      datum: heute,
      betrag: regel.betrag,
      charakter: regel.charakter,
      ueberfaelligSeit: ueberfaellig,
    },
    ...kommend,
  ];
}

/** Eine Fälligkeit in der kontoübergreifenden Vorschau — mit dem Konto, auf dem sie liegt. */
export interface Vorschauzeile {
  /** Der Tag, an dem sie angesetzt ist — bei einer überfälligen heute. */
  readonly datum: string;
  readonly bezeichnung: string;
  readonly betrag: Cent;
  readonly charakter: Charakter;
  readonly kontoId: string;
  /**
   * Die Regel und ihre EIGENTLICHE Fälligkeit — auch bei einer überfälligen. Fehlt bei
   * einer Vormerkung, die keinem Vertrag zugerechnet wird: es gibt keine Regel dazu.
   */
  readonly planRef?: PlanRef;
  /** Nur bei einer überfälligen: seit wann sie aussteht. */
  readonly ueberfaelligSeit?: string;
  /**
   * Die Bank kennt diese Zahlung schon und hat sie noch nicht gebucht. `datum` und
   * `betrag` sind dann die der Vormerkung, nicht die der Regel — die Bank weiss es
   * genauer als die Rechnung.
   */
  readonly vorgemerkt?: true;
  /**
   * Das andere eigene Konto, wenn die Zeile eine Umbuchung ist — aus dem Vertrag oder, bei
   * einer Vormerkung, aus der IBAN der Gegenseite. Solches Geld verlässt den Haushalt nicht.
   */
  readonly gegenkontoId?: string;
}

export interface VorschauEingabe {
  readonly konten: readonly Zahlungskonto[];
  readonly regeln: readonly Zahlungsregel[];
  readonly buchungen: readonly { readonly id: string; readonly datum: string; readonly betrag: Cent }[];
  /** Buchung → Vertrag; daran hängt, welche Fälligkeit schon gebucht ist. */
  readonly vertragJeBuchung?: ReadonlyMap<string, string>;
  readonly heute: string;
  /** Wie weit die Vorschau reicht — der letzte Tag zählt mit. */
  readonly tage: number;
  /**
   * Was die Bank kennt und noch nicht gebucht hat — wirksam nur zusammen mit
   * `erkennungen`: ohne sie lässt sich keine Vormerkung einem Vertrag zurechnen, und
   * jede stünde als eigene Zeile da, neben der Rate, die sie meint.
   */
  readonly vormerkungen?: readonly Vormerkung[];
  /** Die Erkennungsregeln der Verträge — woran eine Vormerkung ihrem Vertrag zugerechnet wird. */
  readonly erkennungen?: readonly Vertragserkennung[];
}

/**
 * Was in den nächsten `tage` Tagen fällig wird — über ALLE Konten, chronologisch.
 *
 * Warum das nicht im Kontoauszug steht: der Auszug beantwortet „was ist passiert", und
 * dort stand die Vorschau bis 2026-08-27 als zweite Liste daneben, je Konto einzeln. Die
 * Frage, die man aber wirklich stellt, ist „was kommt noch auf mich zu" — und die ist
 * nicht die Frage eines Kontos. Wer sie im Auszug beantwortet bekommt, muss vier Konten
 * nacheinander aufmachen und im Kopf zusammenzählen.
 *
 * Einen laufenden Saldo gibt es hier nicht, und zwar nicht aus Bequemlichkeit — über
 * mehrere Konten hinweg gibt es keinen, den man fortschreiben könnte. Den Verlauf des
 * Stands rechnet die Liquiditätsvorschau.
 *
 * **Vormerkungen stehen als „vorgemerkt" in der Liste, erledigen aber nichts.** Anders
 * als in der Liquiditätsvorschau führt diese Liste keinen Stand, in dem eine vorgemerkte
 * Rate schon abgezogen wäre; der Stand, neben dem sie steht, kommt aus den Buchungen
 * (`staendeJeKlasse`), und dort ist die Vormerkung nicht enthalten. Nähme man eine Rate
 * deshalb aus der Liste, sobald die Bank sie vormerkt, verschwände sie ganz — das Geld
 * wäre im gezeigten Stand noch da und stünde nirgends mehr als abgehend. Sie bleibt
 * deshalb eine Zeile und zählt zur Summe; die Vormerkung ersetzt nur, WAS die Zeile sagt:
 * Tag und Betrag der Bank statt der der Regel. `erledigteFaelligkeiten` wird dafür
 * bewusst OHNE Vormerkungen gefragt.
 *
 * Zugerechnet wird mit derselben Regel wie in der Liquiditätsvorschau
 * (`vertragFuerVormerkung`, dann die nächstgelegene Fälligkeit des Vertrags). Findet sich
 * keine offene Fälligkeit dazu — kein Vertrag erkennt sie, zwei erkennen sie, die
 * Fälligkeit ist schon gebucht —, steht die Vormerkung als eigene Zeile da: sie IST eine
 * Zahlung, die vom Stand noch abgeht. Zwei Vormerkungen für dieselbe Fälligkeit ersetzen
 * sie nicht beide; die zweite steht für sich. `INFO` fehlt ganz: die Bank bucht sie nicht
 * (`vormerkungslast`).
 */
export function vorschauAlleKonten(e: VorschauEingabe): Vorschauzeile[] {
  const bis = toIso(addTage(parseIso(e.heute), e.tage));
  // Grosszügig projizieren, dann auf Tage schneiden: `projiziereRegel` rechnet in
  // Monaten, gefragt ist in Tagen.
  const monate = Math.ceil(e.tage / 28) + 1;
  // Ausdrücklich ohne Vormerkungen (Begründung oben): sonst gälte die Rate als erledigt, und
  // die Vormerkung fände sie nicht mehr — sie stünde ohne ihren Vertrag da.
  const erledigt = erledigteFaelligkeiten({ ...e, vormerkungen: undefined });
  // Stillgelegt heisst: keine kommenden Zahlungen mehr. Dieselbe Begründung wie in
  // `liquiditaetsvorschau` — was vorausschaut, lässt sie aus; was zurückblickt, behält sie.
  const gefuehrt = new Set(e.konten.filter(istAktiv).map((k) => k.id));

  const zeilen: Vorschauzeile[] = [];
    for (const r of e.regeln) {
    if (!r.kontoId || !gefuehrt.has(r.kontoId)) continue;
    for (const p of offeneFaelligkeiten(r, e.heute, monate, erledigt.get(r.id))) {
      if (p.datum > bis) continue;
      zeilen.push({
        datum: p.datum,
        bezeichnung: p.bezeichnung,
        betrag: p.betrag,
        charakter: p.charakter,
        kontoId: r.kontoId,
        planRef: { quelleId: r.id, faelligkeit: p.ueberfaelligSeit ?? p.datum },
        ...(p.ueberfaelligSeit ? { ueberfaelligSeit: p.ueberfaelligSeit } : {}),
        ...(r.charakter === "Umschichtung" && r.gegenkontoId ? { gegenkontoId: r.gegenkontoId } : {}),
      });
    }
  }
  vormerkungenEinsetzen(zeilen, e, gefuehrt, bis);
  // Nach Datum, bei Gleichstand nach Konto — damit zwei Läufe dieselbe Reihenfolge
  // liefern und nicht die der Regelliste, die sich beim Umbenennen ändert.
  return zeilen.sort(
    (a, b) =>
      a.datum.localeCompare(b.datum) ||
      a.kontoId.localeCompare(b.kontoId) ||
      a.bezeichnung.localeCompare(b.bezeichnung),
  );
}

/**
 * Legt die Vormerkungen in die Zeilen: eine zugerechnete ersetzt die offene Rate, die sie
 * meint, jede andere kommt als eigene Zeile dazu. Warum nichts herausfällt, steht an
 * `vorschauAlleKonten`.
 */
function vormerkungenEinsetzen(
  zeilen: Vorschauzeile[],
  e: VorschauEingabe,
  gefuehrt: ReadonlySet<string>,
  bis: string,
): void {
  const umbuchung = { regeln: e.regeln, konten: e.konten };
  // In fester Reihenfolge, damit bei zwei Vormerkungen für dieselbe Fälligkeit nicht die
  // Reihenfolge des Repositorys entscheidet, welche sie ersetzt.
  const vormerkungen = [...(e.vormerkungen ?? [])].sort((a, b) => a.id.localeCompare(b.id));
  for (const v of vormerkungen) {
    if (v.buchungsstand === "INFO" || !gefuehrt.has(v.zahlungskontoId)) continue;
    const tag = v.datum ?? e.heute;
    const vertragId = vertragFuerVormerkung(e.erkennungen ?? [], v, e.heute, umbuchung);
    const regel = vertragId ? e.regeln.find((r) => r.vertragId === vertragId) : undefined;
    const gemeint = regel ? gebuchteFaelligkeiten(regel, [{ datum: tag, betrag: v.betrag }]) : undefined;
    const i = regel
      ? zeilen.findIndex(
          (z) => !z.vorgemerkt && z.planRef?.quelleId === regel.id && gemeint?.has(z.planRef.faelligkeit),
        )
      : -1;
    if (i >= 0) {
      const rate = zeilen[i];
      zeilen[i] = {
        datum: tag,
        bezeichnung: rate.bezeichnung,
        betrag: v.betrag,
        charakter: rate.charakter,
        kontoId: v.zahlungskontoId,
        planRef: rate.planRef,
        vorgemerkt: true,
        ...(rate.gegenkontoId ? { gegenkontoId: rate.gegenkontoId } : {}),
      };
      if (!(tag <= bis)) zeilen.splice(i, 1);
      continue;
    }
    if (tag > bis) continue;
    const gegenkontoId = eigenesGegenkonto(v, e.konten);
    zeilen.push({
      datum: tag,
      bezeichnung: v.gegenpartei.trim() || v.verwendungszweck.trim(),
      betrag: v.betrag,
      charakter: v.betrag < 0 ? "Aufwand" : "Ertrag",
      kontoId: v.zahlungskontoId,
      vorgemerkt: true,
      ...(gegenkontoId ? { gegenkontoId } : {}),
    });
  }
}

/** Die nächste Zahlung einer Regel, die noch aussteht. */
export interface OffeneZahlung {
  /** Der Tag, an dem sie angesetzt ist — bei einer überfälligen heute, bei einer vorgemerkten der der Bank. */
  readonly datum: string;
  /** Der Betrag der Regel, bei einer vorgemerkten der der Bank. */
  readonly betrag: Cent;
  /** Nur bei einer überfälligen: der Tag, an dem sie eigentlich fällig war. */
  readonly ueberfaelligSeit?: string;
  /** Die Bank kennt sie schon und hat sie noch nicht gebucht. */
  readonly vorgemerkt?: true;
  /** Schon gebucht, mit einem Tag nach heute: Tag und Betrag sind die der Buchung. */
  readonly gebucht?: true;
}

/** Was über alle Regeln noch aussteht: je Regel die nächste Zahlung, und die Summe des Monats. */
export interface OffeneZahlungen {
  /** Regel-Id → ihre nächste offene Zahlung. Für eine Regel ohne Eintrag wird nichts erwartet. */
  readonly naechste: ReadonlyMap<string, OffeneZahlung>;
  /**
   * Σ der offenen Zahlungen bis zum Monatsletzten, negativ. Nur Regeln mit Charakter
   * Aufwand — dieselbe Auswahl wie die Fixkosten (`pflichtenJeMonat`), damit zwei Summen
   * nebeneinander dieselben Verträge meinen. Eine überfällige Rate zählt mit: sie geht noch ab.
   * Ebenso eine Buchung mit einem Tag nach heute, wie in der Monatsplanung; ihre Fälligkeit gilt
   * als erledigt, sie zählt also einmal. In „frei je Konto" ist sie dagegen kein Abzug: sie
   * steckt schon im Kontostand.
   */
  readonly bisMonatsende: Cent;
}

/**
 * So weit wird nach der nächsten offenen Zahlung gesucht. Der längste Takt ist ein Jahr, und
 * eine vorzeitig bezahlte Rate verschiebt die nächste offene um einen weiteren — zwei Jahre
 * genügen also, ausser bei einer Regel, die erst später beginnt (unten).
 */
const SUCHE_TAGE = 2 * 366;

/**
 * Je Regel die nächste offene Zahlung — gelesen aus `vorschauAlleKonten` und nicht daneben
 * gerechnet: Vertragsliste und Übersicht müssen für dieselbe Rate denselben Tag nennen,
 * auch wenn sie überfällig oder vorgemerkt ist.
 *
 * Deshalb gelten auch die Grenzen der Vorschau: eine Regel ohne Konto oder auf einem
 * stillgelegten hat hier keinen Eintrag, und eine Vormerkung, die kein Vertrag als seine
 * erkennt, zählt nicht.
 */
export function offeneZahlungen(e: Omit<VorschauEingabe, "tage">): OffeneZahlungen {
  const heute = parseIso(e.heute);
  const monatsletzter = toIso({ ...heute, d: tageImMonat(heute.y, heute.m) });
  const regelJeId = new Map(e.regeln.map((r) => [r.id, r]));
  const naechste = new Map<string, OffeneZahlung>();
  let bisMonatsende = 0;
  const regelJeVertrag = new Map(e.regeln.map((r) => [r.vertragId, r]));
  const vorausdatiert = e.buchungen.flatMap((b) => {
    const regel = b.datum > e.heute ? regelJeVertrag.get(e.vertragJeBuchung?.get(b.id)) : undefined;
    return regel ? [{ regel, datum: b.datum, betrag: b.betrag, gebucht: true as const }] : [];
  });
  const geplant = vorschauAlleKonten({ ...e, tage: SUCHE_TAGE }).flatMap((z) => {
    const regel = z.planRef && regelJeId.get(z.planRef.quelleId);
    return regel ? [{ regel, datum: z.datum, betrag: z.betrag, ueberfaelligSeit: z.ueberfaelligSeit, vorgemerkt: z.vorgemerkt, gebucht: undefined }] : [];
  });
  // Nach Datum: die erste je Regel ist ihre nächste.
  for (const z of [...geplant, ...vorausdatiert.map((v) => ({ ...v, ueberfaelligSeit: undefined, vorgemerkt: undefined }))].sort((a, b) => a.datum.localeCompare(b.datum))) {
    const { regel } = z;
    if (z.datum <= monatsletzter && regel.charakter === "Aufwand") bisMonatsende += z.betrag;
    // Eine Erstattung ist keine Zahlung des Vertrags.
    if (naechste.has(regel.id) || Math.sign(z.betrag) !== Math.sign(regel.betrag)) continue;
    naechste.set(regel.id, {
      datum: z.datum,
      betrag: z.betrag,
      ...(z.ueberfaelligSeit ? { ueberfaelligSeit: z.ueberfaelligSeit } : {}),
      ...(z.vorgemerkt ? { vorgemerkt: z.vorgemerkt } : {}),
      ...(z.gebucht ? { gebucht: z.gebucht } : {}),
    });
  }
  // Beginnt eine Regel erst nach dem Suchfenster, ist ihre erste Fälligkeit die nächste
  // offene; ohne das läse sich der Vertrag, als käme nichts mehr.
  const gefuehrt = new Set(e.konten.filter(istAktiv).map((k) => k.id));
  for (const r of e.regeln) {
    if (naechste.has(r.id) || !r.kontoId || !gefuehrt.has(r.kontoId)) continue;
    if (tageBis(e.heute, r.startdatum) <= SUCHE_TAGE) continue;
    const datum = naechsteFaelligkeit(r, e.heute);
    if (datum) naechste.set(r.id, { datum, betrag: r.betrag });
  }
  return { naechste, bisMonatsende };
}
