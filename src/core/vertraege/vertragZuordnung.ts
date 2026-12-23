// Vertragszuordnung — welche gebuchte Zahlung zu welchem Vertrag gehört.
//
// Bis hierher gab es diese Verbindung NICHT. Wer wissen wollte, ob eine Buchung zu einem
// Vertrag gehört, leitete es jedes Mal neu aus dem Empfängernamen ab
// (über `anbieterSchluessel`). Das reicht, um eine Pille an die Buchung zu hängen, und es
// reicht für nichts, was rechnet: zwei Verträge beim selben Anbieter sind nicht
// unterscheidbar, „Arnholt Plus" und eine Arnholt-Bestellung sehen gleich aus, und eine
// Korrektur von Hand hat nirgends Platz.
//
// Deshalb zwei getrennte Dinge:
//
//   • **Erkennung** (`Vertragserkennung`) — die REGEL eines Vertrags: woran seine
//     Zahlungen zu erkennen sind. Gehört zum Vertrag wie die Zahlungsregel, liegt aber
//     wie diese in einem eigenen Kontext: der Vertrag beschreibt Konditionen, die
//     Erkennung beschreibt Zuordnungspolitik. Sie ist einsehbar und änderbar — Beträge
//     steigen, ein Anbietername ändert sich, ein Zeitraum grenzt einen Vorgänger ab.
//
//   • **Zuordnung** (`Vertragszuordnung`) — das ERGEBNIS je Buchung, mit Herkunft.
//     `automatisch` schreibt der Abgleich und darf er jederzeit überschreiben;
//     `manuell` schreibt der Mensch und rührt der Abgleich nie an. Das ist die ganze
//     Reversibilität: eine manuelle Zuordnung löschen heißt „entscheide du wieder".
//
// Reine Funktionen, kein IO. Was daraus gespeichert wird, entscheidet die
// Anwendungsschicht (`application/vertragszuordnung`).

import { anbieterSchluessel } from "../basis/gegenpartei";
import type { Zahlungsspur } from "../buchung/zahlungsspur";
import { musterTrifft } from "../basis/muster";
import type { Cent } from "../basis/geld";
import type { Zahlungsregel } from "../basis/zahlungsregel";
import { umbuchungsregelFuer } from "./umbuchungErkennung";
import { spanneWeiten, type Regelvorlage } from "./regelvorlage";

/**
 * Woran EIN Merkmal ansetzt. Die Arten sind nicht austauschbar und sollen es auch nicht
 * sein: die Gläubiger-ID identifiziert den Einzieher eindeutig, der Empfängername ist
 * Text mit Unschärfe, der Verwendungszweck ist Freitext. In einer gemeinsamen Liste war
 * einem Eintrag nicht anzusehen, als was er gemeint war — und die Vorrangregel bei
 * mehreren Treffern hing damit an einer Vermutung statt an einer Angabe.
 *
 * **`verwendungszweck` ist ein NACHTRAG und bewusst nie vorbelegt.** An `Zahlungsspur`
 * stand lange, die Vertragserkennung nutze den Zweck nicht — „ein Vertrag hängt am
 * Empfänger, nicht am Text". Als Vorgabe stimmt das weiterhin, und `standardErkennung`
 * legt deshalb kein solches Merkmal an. Als Decke stimmt es nicht: bei einer Dauerüberweisung
 * an eine Privatperson steht im Empfängerfeld ein Name, der über den Vertrag nichts sagt,
 * und die einzige unterscheidende Angabe steht im Zweck. Wer das braucht, tippt es ein;
 * wer nicht, merkt von dieser Art nichts.
 */
export const MERKMALSARTEN = ["glaeubigerId", "empfaenger", "verwendungszweck"] as const;

export type Merkmalsart = (typeof MERKMALSARTEN)[number];

/**
 * Ist das eine bekannte Merkmalsart?
 *
 * Steht hier und nicht im Repository, damit eine NEUE Art nicht an zwei Stellen
 * nachgetragen werden muss. Genau das war der Fallstrick: der Leser in
 * `sqliteVertragZuordnungRepositories` zählte die Arten selbst auf und liess alles andere
 * weg — nicht mit einem Fehler, sondern stillschweigend. Ein von Hand eingetragenes
 * Merkmal einer neuen Art wäre gespeichert worden und beim nächsten Laden weg gewesen.
 */
export function istMerkmalsart(wert: unknown): wert is Merkmalsart {
  return typeof wert === "string" && (MERKMALSARTEN as readonly string[]).includes(wert);
}

/**
 * Ein Erkennungsmerkmal: Art plus Muster.
 *
 * `muster` darf `*` enthalten — beliebig viel Text an dieser Stelle. Das ist der
 * Unterschied zwischen „ich muss den Namen exakt treffen" und „alles von diesem
 * Anbieter": Abbuchungen tragen Vertragsnummern, Rechnungsnummern und Ortsangaben im
 * Empfängerfeld, und ohne Platzhalter bräuchte jede Schreibweise eine eigene Zeile.
 */
export interface Erkennungsmerkmal {
  readonly art: Merkmalsart;
  readonly muster: string;
  /**
   * Muss dieses Merkmal treffen, damit die Regel greift?
   *
   * Ohne das Flag sind alle Merkmale ODER-verknuepft, und dafür gibt es einen guten
   * Grund: derselbe Anbieter steht mal als „Vibora GmbH", mal als „VIBORA KD" im Auszug,
   * und beide Schreibweisen sollen greifen. Ein globaler Schalter „alles muss treffen"
   * hätte genau das kaputtgemacht — deshalb sitzt das UND am einzelnen Merkmal.
   *
   * **Der Fall, fuer den es das gibt: zwei Verträge beim selben Einzieher.** Zwei
   * Kfz-Policen derselben Versicherung tragen dieselbe Gläubiger-ID und denselben Namen;
   * das einzige Unterscheidende ist die Versicherungsnummer im Verwendungszweck. Sie als
   * weiteres ODER-Merkmal einzutragen half nichts — es verengte die Regel nicht, es
   * erweiterte sie. Beide Verträge trafen beide Zahlungen, und `besser` entschied das
   * Gleichstandsduell alphabetisch nach Vertrags-Id: deterministisch falsch.
   *
   * Vorgabe ist `undefined` und heisst „optional", damit jede bestehende Regel sich
   * verhält wie bisher. Wer nichts ankreuzt, merkt von dieser Möglichkeit nichts.
   */
  readonly pflicht?: boolean;
}

/**
 * Woran die Zahlungen EINES Vertrags zu erkennen sind.
 *
 * Alle Felder außer `merkmale` sind Einschränkungen: nicht gesetzt heißt „egal".
 * Die Merkmale allein sind bewusst NICHT genug — deshalb belegt `standardErkennung`
 * eine Betragsspanne vor. Ohne sie zöge ein Vertrag „Arnholt Plus" jede Arnholt-Bestellung
 * mit sich, und der Fehler fiele erst auf, wenn ein Budget nicht mehr stimmt.
 */
export interface Vertragserkennung {
  readonly vertragId: string;
  /**
   * ODER-verknüpft: ein Treffer genügt. Mehrere, weil ein Anbieter über die Zeit
   * verschiedene Namen im Auszug trägt und die Gläubiger-ID nur bei Lastschrift dabei ist.
   */
  readonly merkmale: readonly Erkennungsmerkmal[];
  /** Betragshöhe (positiv, ohne Vorzeichen), Untergrenze einschließlich. */
  readonly betragVon?: Cent;
  /** Betragshöhe (positiv, ohne Vorzeichen), Obergrenze einschließlich. */
  readonly betragBis?: Cent;
  /** Nur Buchungen ab diesem Tag (ISO, einschließlich). */
  readonly gueltigAb?: string;
  /** Nur Buchungen bis zu diesem Tag (ISO, einschließlich). */
  readonly gueltigBis?: string;
  /** Nur Buchungen über dieses Zahlungskonto. */
  readonly kontoId?: string;
  /**
   * Das FÄLLIGKEITSFENSTER: ein Zeitraum, der sich jedes Jahr bzw. jeden Monat
   * wiederholt. Zwei Paare, beide fuer sich optional, beide „nicht gesetzt heisst egal".
   *
   * Das ist ausdrücklich etwas anderes als `gueltigAb`/`gueltigBis`. Die beiden sind
   * feste Kalenderdaten und sagen, wie lange es den Vertrag GAB — sie grenzen einen
   * Vorgänger ab. Das Fenster sagt, wann im Jahr (oder im Monat) er FAELLIG ist, und
   * gilt in jedem Jahr aufs Neue.
   *
   * Zwei Paare und nicht ein kombiniertes „01.03.–10.03.", weil es zwei verschiedene
   * Fragen sind und ein Vertrag je nach Rhythmus die eine oder die andere braucht: eine
   * Jahrespolice wird im März fällig (Monat), ein Abo am Monatsanfang (Tag). Ein
   * einziges Feld hätte die monatliche Form gar nicht ausdruecken können, und ein
   * Format, das sich selbst auslegt („03-01" ist ein Datum, „01" ein Tag), wäre clever
   * und beim Lesen nicht mehr zu entscheiden.
   *
   * **Beide Paare wickeln um**: `von` größer als `bis` meint den Zeitraum über die
   * Grenze hinweg — `monatVon: 11, monatBis: 2` ist November bis Februar. Ohne das wäre
   * jeder Vertrag mit Faelligkeit um den Jahreswechsel nicht abbildbar, und das ist die
   * Hälfte aller Versicherungen.
   */
  /** Monat im Jahr, 1–12, einschließlich. Nur zusammen mit `monatBis` wirksam. */
  readonly monatVon?: number;
  readonly monatBis?: number;
  /** Tag im Monat, 1–31, einschließlich. Nur zusammen mit `tagBis` wirksam. */
  readonly tagVon?: number;
  readonly tagBis?: number;
}

/** Wer die Zuordnung gesetzt hat — und damit, wer sie ändern darf. */
export type Zuordnungsherkunft = "automatisch" | "manuell";

/**
 * Was für EINE Buchung gilt. `vertragId === null` ist kein fehlender Wert, sondern eine
 * Aussage: „diese Buchung gehört ausdrücklich zu keinem Vertrag". Nur so lässt sich ein
 * Fehlgriff der Automatik dauerhaft korrigieren — ohne die Aussage käme er beim nächsten
 * Abgleich zurück.
 */
export interface Vertragszuordnung {
  readonly istbuchungId: string;
  readonly vertragId: string | null;
  readonly herkunft: Zuordnungsherkunft;
}

/**
 * Die abgeleitete Betragsspanne um den Vertragsbetrag: nach unten weniger Luft als nach
 * oben, weil Preise steigen und selten fallen.
 */
export const SPANNE_UNTEN = 0.6;
export const SPANNE_OBEN = 1.8;

/**
 * Die Standardregel zu einem frisch erfassten Vertrag: Anbietername (normalisiert) und —
 * falls bekannt — die Gläubiger-ID als Schlüssel, dazu eine großzügige Betragsspanne um
 * den Vertragsbetrag.
 *
 * Die Spanne ist absichtlich weit und unsymmetrisch: nach oben mehr Luft als nach unten,
 * weil Preise steigen und selten fallen. Sie soll nicht die Zahlungen dieses Vertrags
 * aussortieren, sondern FREMDE Zahlungen an denselben Empfänger draußen halten.
 * `betrag` ist die Betragshöhe (positiv); 0 oder negativ ⇒ keine Spanne.
 *
 * **Der Name bekommt einen Stern**, und ohne den war die Regel praktisch wirkungslos.
 * `musterTrifft` vergleicht ein Muster OHNE Stern exakt — der Empfänger im Auszug trägt
 * aber fast nie nur den Anbieternamen: er trägt Produktnamen, Vertragsnummern,
 * Ortsangaben. Ein Anbieter, der mal unter seinem blossen Namen und mal mit Zusatz
 * bucht, wurde damit genau zur Hälfte erkannt, und der Rest sah aus wie „nicht
 * zugeordnet". Der Kommentar an `Erkennungsmerkmal` beschreibt genau diesen Fall als
 * den Grund, warum es Platzhalter gibt — die Standardregel hat ihn nur nie benutzt.
 *
 * Bewusst ein NACHgestellter Stern und keine Einschliessung: „alles, was mit diesem
 * Anbieter beginnt" ist die Form, in der Empfängerfelder aufgebaut sind (Name zuerst,
 * Zusatz dahinter). `*name*` fände zusätzlich jeden Text, in dem der Name irgendwo
 * vorkommt — und ein Vertrag soll fremde Zahlungen draussen halten, nicht einsammeln.
 */
export function standardErkennung(
  vertragId: string,
  anbieter: string,
  betrag: Cent,
  glaeubigerId?: string,
  vorlage?: Regelvorlage,
): Vertragserkennung {
  const merkmale: Erkennungsmerkmal[] = [];
  const name = anbieterSchluessel(anbieter.trim());
  if (name) merkmale.push({ art: "empfaenger", muster: `${name}*` });
  const id = glaeubigerId?.trim();
  if (id) merkmale.push({ art: "glaeubigerId", muster: id });
  const hoehe = Math.abs(betrag);
  return {
    vertragId,
    merkmale,
    ...spanneWeiten(
      {
        von: hoehe > 0 ? Math.round(hoehe * SPANNE_UNTEN) : undefined,
        bis: hoehe > 0 ? Math.round(hoehe * SPANNE_OBEN) : undefined,
      },
      vorlage && { von: vorlage.betragVon, bis: vorlage.betragBis },
    ),
    // Das Fälligkeitsfenster kommt ausschliesslich aus der Beobachtung — aus einem
    // einzelnen Betrag lässt sich kein Termin ableiten, und ein geratenes Fenster wäre
    // schlimmer als keins: es schnitte Zahlungen weg, ohne dass jemand es angegeben hat.
    monatVon: vorlage?.monatVon,
    monatBis: vorlage?.monatBis,
    tagVon: vorlage?.tagVon,
    tagBis: vorlage?.tagBis,
  };
}

/**
 * Die normalisierte Form des Empfängers EINER Zahlung, erst beim ersten Bedarf gerechnet
 * und danach für jede weitere Regel dieselbe.
 *
 * Der Abgleich prüft jede Zahlung des Bestands gegen jede Regel, und die meisten Regeln
 * treffen eine Zahlung nicht — dann braucht jede von ihnen die normalisierte Form. Je
 * Regel gerechnet, wüchse der teuerste Schritt des Abgleichs mit der Zahl der Verträge,
 * obwohl die Antwort nur am Empfänger hängt. Sie lebt nur so lange wie die Prüfung dieser
 * einen Zahlung und kann deshalb nicht veralten.
 */
type Empfaengerform = () => string;

function empfaengerform(s: Zahlungsspur): Empfaengerform {
  let form: string | undefined;
  return () => (form ??= anbieterSchluessel(s.gegenpartei.trim()));
}

/**
 * Trifft ein Merkmal auf diese Zahlung zu?
 *
 * Der Empfänger wird gegen ZWEI Formen geprüft: den Namen, wie er im Auszug steht, und
 * seine normalisierte Form (klein, ohne Rechtsform und Satzzeichen). Grund: beide Texte
 * begegnen einem an verschiedenen Stellen — im Kontoauszug steht „Vibora GmbH", in der
 * Vorschlagsbegründung „vibora". Wer eine der beiden Formen abtippt, soll einen Treffer
 * bekommen und nicht raten müssen, welche gemeint war.
 */
function merkmalTrifft(m: Erkennungsmerkmal, s: Zahlungsspur, normalisiert: Empfaengerform = empfaengerform(s)): boolean {
  const muster = m.muster.trim();
  if (!muster) return false;
  if (m.art === "glaeubigerId") return musterTrifft(muster, s.glaeubigerId?.trim() ?? "");
  // Der Zweck wird NUR gegen sich selbst geprüft, ohne Normalisierung: er ist Freitext
  // mit Vertrags- und Rechnungsnummern, und `anbieterSchluessel` würde genau die Ziffern
  // wegwerfen, wegen derer man ihn überhaupt heranzieht.
  if (m.art === "verwendungszweck") return musterTrifft(muster, s.verwendungszweck?.trim() ?? "");
  return musterTrifft(muster, s.gegenpartei.trim()) || musterTrifft(muster, normalisiert());
}

/**
 * Treffen die MERKMALE einer Regel auf diese Zahlung zu?
 *
 * Zwei Klassen nebeneinander, und die Aufteilung ist der ganze Punkt:
 *
 *   • **Pflichtmerkmale** müssen ALLE treffen. Sie verengen — jedes weitere macht die
 *     Regel schärfer.
 *   • **Die übrigen** sind untereinander ODER-verknüpft, ein Treffer genügt. Sie
 *     erweitern — sie fangen die Schreibweisen desselben Anbieters ein.
 *
 * Gibt es keine Pflichtmerkmale, verhält sich das exakt wie vorher; gibt es nur
 * Pflichtmerkmale, ist die Regel ein reines UND. **Der Sonderfall ist die zweite Zeile:
 * hat eine Regel Pflichtmerkmale und sonst keine, darf das nicht an einem leeren `some`
 * scheitern** — `[].some(…)` ist `false`, und eine Regel aus lauter Pflichtmerkmalen
 * träfe damit nie etwas. Genau das ist die Regelform, für die das Flag gebaut wurde.
 */
function merkmaleTreffen(e: Vertragserkennung, s: Zahlungsspur, normalisiert: Empfaengerform = empfaengerform(s)): boolean {
  const pflicht = e.merkmale.filter((m) => m.pflicht);
  const offen = e.merkmale.filter((m) => !m.pflicht);
  if (!pflicht.every((m) => merkmalTrifft(m, s, normalisiert))) return false;
  if (offen.length > 0) return offen.some((m) => merkmalTrifft(m, s, normalisiert));
  // Keine offenen Merkmale: die Pflichten allein entscheiden — sofern es welche gibt.
  // Eine Regel ganz ohne Merkmale trifft nichts, das war schon immer so.
  return pflicht.length > 0;
}

/**
 * Liegt `wert` im Fenster von `von` bis `bis` (beide einschließlich)?
 *
 * **Wickelt um**, wenn `von` größer als `bis` ist: `imFenster(1, 11, 2)` ist wahr, weil
 * November–Februar den Jahreswechsel überspannt. Ohne das wäre jeder Vertrag mit
 * Fälligkeit um Silvester nicht abbildbar.
 *
 * Beide Grenzen müssen gesetzt sein — ein halbes Fenster gibt es nicht. „ab März" ohne
 * Ende wäre bei einer Größe, die im Kreis läuft, nicht zu deuten: es hiesse entweder
 * „März bis Dezember" oder „März bis Februar", und beides ist eine Vermutung.
 */
function imFenster(wert: number, von: number | undefined, bis: number | undefined): boolean {
  if (von === undefined || bis === undefined) return true;
  return von <= bis ? wert >= von && wert <= bis : wert >= von || wert <= bis;
}

/**
 * Liegt die Zahlung im Fälligkeitsfenster der Regel?
 *
 * Liest Monat und Tag aus dem ISO-Datum per `slice` statt über `parseIso`: die beiden
 * Stellen stehen fest, und ein `Date`-Objekt brächte hier nur die Zeitzonenfrage mit,
 * die es sonst nirgends im Kern gibt.
 */
function imFaelligkeitsfenster(e: Vertragserkennung, datum: string): boolean {
  const monat = Number(datum.slice(5, 7));
  const tag = Number(datum.slice(8, 10));
  return imFenster(monat, e.monatVon, e.monatBis) && imFenster(tag, e.tagVon, e.tagBis);
}

/** Trifft die Erkennungsregel auf diese Zahlung zu? */
export function passtZu(e: Vertragserkennung, s: Zahlungsspur): boolean {
  return regelTrifft(e, s, empfaengerform(s));
}

/** `passtZu` für den Aufrufer, der dieselbe Zahlung gegen viele Regeln prüft (`vertragFuer`). */
function regelTrifft(e: Vertragserkennung, s: Zahlungsspur, normalisiert: Empfaengerform): boolean {
  // Eine Umschichtung ist nie eine Vertragszahlung — sie wechselt nur das eigene Konto.
  if (s.charakter === "Umschichtung") return false;

  if (!merkmaleTreffen(e, s, normalisiert)) return false;

  const hoehe = Math.abs(s.betrag);
  if (e.betragVon !== undefined && hoehe < e.betragVon) return false;
  if (e.betragBis !== undefined && hoehe > e.betragBis) return false;
  // String-Vergleich reicht: ISO-Daten sind in dieser Form sortierbar (siehe core/datum).
  if (e.gueltigAb && s.datum < e.gueltigAb) return false;
  if (e.gueltigBis && s.datum > e.gueltigBis) return false;
  // Das Fälligkeitsfenster steht NACH dem Zeitraum und vor dem Konto — es ist die
  // feinere Aussage über dieselbe Größe, und die Diagnose unten zählt in derselben
  // Reihenfolge, damit ihre Zahlen zu dieser Kette passen.
  if (!imFaelligkeitsfenster(e, s.datum)) return false;
  if (e.kontoId && s.kontoId !== e.kontoId) return false;
  return true;
}

/**
 * Warum trifft die Regel so wenig — oder gar nichts?
 *
 * Der Fall aus der Praxis: jemand tippt `*ard*` als Empfänger-Muster, sieht null Treffer
 * und schliesst daraus, dass Platzhalter nicht funktionieren. Sie tun es; was zuschlägt,
 * ist die Betragsspanne, die `standardErkennung` beim Anlegen mitgibt (0,6× bis 1,8× vom
 * Vertragsbetrag). Die Vorschau zeigte nur das Endergebnis und verschwieg, welcher Filter
 * es weggenommen hat.
 *
 * Diese Funktion legt die Kette offen: wie viele Zahlungen jede Stufe noch übrig lässt.
 * Sie rechnet in DERSELBEN Reihenfolge wie `passtZu`, damit die Zahlen zusammenpassen.
 */
export interface Erkennungsdiagnose {
  /** Zahlungen, die überhaupt in Frage kommen (keine Umschichtungen). */
  readonly grundmenge: number;
  /** … davon von mindestens einem Merkmal getroffen. */
  readonly nachMerkmalen: number;
  /** … davon innerhalb der Betragsspanne. */
  readonly nachBetrag: number;
  /** … davon innerhalb des Zeitraums. */
  readonly nachZeitraum: number;
  /** … davon im Fälligkeitsfenster (Monat/Tag, jahresunabhängig). */
  readonly nachFenster: number;
  /** … davon auf dem geforderten Konto. Das ist zugleich die Trefferzahl. */
  readonly nachKonto: number;
}

export function erkennungsDiagnose(
  e: Vertragserkennung,
  spuren: readonly Zahlungsspur[],
): Erkennungsdiagnose {
  const grund = spuren.filter((s) => s.charakter !== "Umschichtung");
  // Dieselbe Merkmalslogik wie in `passtZu` — Pflicht und ODER zusammengenommen. Eine
  // eigene Zählung hier hiesse, dass die Stufe „nach Merkmalen" etwas anderes meint als
  // der Filter, dessen Wirkung sie erklären soll.
  const nachMerkmalen = grund.filter((s) => merkmaleTreffen(e, s));
  const nachBetrag = nachMerkmalen.filter((s) => {
    const hoehe = Math.abs(s.betrag);
    if (e.betragVon !== undefined && hoehe < e.betragVon) return false;
    if (e.betragBis !== undefined && hoehe > e.betragBis) return false;
    return true;
  });
  const nachZeitraum = nachBetrag.filter((s) => {
    if (e.gueltigAb && s.datum < e.gueltigAb) return false;
    if (e.gueltigBis && s.datum > e.gueltigBis) return false;
    return true;
  });
  const nachFenster = nachZeitraum.filter((s) => imFaelligkeitsfenster(e, s.datum));
  const nachKonto = nachFenster.filter((s) => !e.kontoId || s.kontoId === e.kontoId);
  return {
    grundmenge: grund.length,
    nachMerkmalen: nachMerkmalen.length,
    nachBetrag: nachBetrag.length,
    nachZeitraum: nachZeitraum.length,
    nachFenster: nachFenster.length,
    nachKonto: nachKonto.length,
  };
}

/**
 * Was traegt JEDES EINZELNE Merkmal bei?
 *
 * Die Diagnose oben sagt, an welcher STUFE die Kette abreisst. Sie kann aber nicht sagen,
 * welches der Merkmale die Arbeit macht und welches nur danebensteht — und das ist der
 * haeufigste stille Fehler in einer Regel: sie traegt zwei Merkmale, eins davon hat noch
 * nie getroffen, und wenn die Quelle das Feld des anderen eines Tages nicht mehr liefert,
 * faellt der Vertrag ohne Vorwarnung aus. Genau so ist es passiert, als ein Abruf das
 * Format wechselte und die Glaeubiger-ID nicht mehr mitkam: die Regel trug daneben einen
 * Empfaengernamen, der nie gepasst hatte, und niemand konnte das sehen.
 *
 * Gezaehlt wird jedes Merkmal ALLEIN und ohne die Einschraenkungen dahinter (Betrag,
 * Zeitraum, Konto). Die Frage lautet „findet dieses Merkmal ueberhaupt etwas", nicht
 * „wieviel bleibt am Ende uebrig" — was die Einschraenkungen wegnehmen, sagt die Diagnose.
 * Deshalb ist die Summe der Zahlen hier auch NICHT die Trefferzahl: Merkmale sind
 * ODER-verknuepft, dieselbe Zahlung kann von mehreren getroffen werden.
 *
 * Nimmt die Merkmale und nicht die ganze Regel: in der Maske werden sie bearbeitet,
 * bevor daraus eine Regel wird.
 */
export interface Merkmalstreffer {
  readonly merkmal: Erkennungsmerkmal;
  /** Zahlungen, die dieses Merkmal fuer sich genommen trifft. */
  readonly trifft: number;
}

export function merkmalsTreffer(
  merkmale: readonly Erkennungsmerkmal[],
  spuren: readonly Zahlungsspur[],
): Merkmalstreffer[] {
  const grund = spuren.filter((s) => s.charakter !== "Umschichtung");
  return merkmale.map((m) => ({
    merkmal: m,
    trifft: grund.filter((s) => merkmalTrifft(m, s)).length,
  }));
}

/**
 * Welche Spanne würde ALLE Zahlungen fassen, die die Merkmale treffen?
 *
 * Der Grund, warum es das gibt: die Betragsspanne ist die Stufe, an der eine Regel am
 * häufigsten zu viel wegnimmt. `standardErkennung` leitet sie aus EINEM Betrag ab (0,6×
 * bis 1,8×), und das ist richtig für eine feste Rate und falsch für alles, was schwankt —
 * Verbrauchsabrechnungen, Fremdwährung, Abos mit wechselndem Umfang. Die Diagnose im
 * Dialog zeigt seit jeher, dass der Betrag die Engstelle ist; was sie nicht konnte, ist
 * sagen, welche Spanne stattdessen passen würde.
 *
 * Gerechnet wird über die Zahlungen, die die MERKMALE treffen — bewusst ohne die
 * Betragsspanne selbst, sonst käme immer die vorhandene wieder heraus. Zeitraum und Konto
 * bleiben drin: es sind ausdrückliche Eingrenzungen, und was jemand ausgeschlossen hat,
 * soll die Spanne nicht durch die Hintertür wieder hereinholen.
 *
 * `undefined`, wenn gar nichts zutrifft — dann ist der Betrag nicht das Problem, und ein
 * Vorschlag wäre eine Antwort auf eine ungestellte Frage.
 */
export function spannenVorschlag(
  e: Vertragserkennung,
  spuren: readonly Zahlungsspur[],
): { von: Cent; bis: Cent } | undefined {
  const passend = spuren.filter((s) => {
    if (s.charakter === "Umschichtung") return false;
    if (!merkmaleTreffen(e, s)) return false;
    if (e.gueltigAb && s.datum < e.gueltigAb) return false;
    if (e.gueltigBis && s.datum > e.gueltigBis) return false;
    // Das Fälligkeitsfenster bleibt drin, aus demselben Grund wie Zeitraum und Konto: es
    // ist eine ausdrückliche Eingrenzung, und was jemand ausgeschlossen hat, soll die
    // Spanne nicht durch die Hintertür wieder hereinholen.
    if (!imFaelligkeitsfenster(e, s.datum)) return false;
    if (e.kontoId && s.kontoId !== e.kontoId) return false;
    return true;
  });
  if (passend.length === 0) return undefined;

  const hoehen = passend.map((s) => Math.abs(s.betrag));
  const von = Math.min(...hoehen);
  const bis = Math.max(...hoehen);

  // Etwas Luft nach oben, keine nach unten. Dieselbe Unsymmetrie wie bei
  // `standardErkennung`, aus demselben Grund: Preise steigen und fallen selten, und eine
  // Spanne, die exakt am höchsten bisherigen Wert endet, lässt die nächste Erhöhung
  // durchfallen. Nach unten braucht es die Luft nicht — der kleinste beobachtete Wert IST
  // schon der kleinste.
  return { von, bis: Math.round(bis * 1.15) };
}

/**
 * Welcher Vertrag gewinnt, wenn mehrere Regeln auf dieselbe Zahlung passen?
 *
 * Der Fall ist real: zwei Handyverträge beim selben Anbieter, oder eine noch weite
 * Standardspanne neben einer von Hand verengten. Die Reihenfolge ist bewusst
 * DETERMINISTISCH und nicht „irgendeiner", damit ein Abgleich zweimal dasselbe Ergebnis
 * liefert und nicht bei jedem Lauf Zuordnungen umspringen:
 *
 *   1. **Mehr Pflichtmerkmale.** Beide Regeln passen ja bereits, ihre Pflichten sind also
 *      alle erfüllt — wer mehr davon gestellt hat, hat mehr verlangt und mehr bekommen.
 *      Das ist die stärkste Aussage in dieser Liste und steht deshalb oben: die Stufe
 *      darunter vergleicht, WOMIT getroffen wurde, diese, WIE VIEL erfüllt sein musste.
 *   2. Treffer über die Gläubiger-ID schlägt Treffer über den Namen — die ID
 *      identifiziert den Einzieher, der Name ist Text mit Unschärfe.
 *   3. Danach die engere Betragsspanne — wer sich festgelegt hat, meint es genauer.
 *   4. Dann ein gesetztes Fälligkeitsfenster gegen keines, aus demselben Grund wie die
 *      Spanne. Verglichen wird nur GESETZT gegen NICHT GESETZT und nicht die Weite:
 *      Monats- und Tagesfenster sind zwei verschiedene Größen, und sie gegeneinander
 *      aufzurechnen ergäbe eine Zahl, die nichts misst.
 *   5. Zuletzt die Vertrags-Id, rein damit das Ergebnis stabil ist.
 */
function besser(a: Vertragserkennung, b: Vertragserkennung, s: Zahlungsspur): boolean {
  const pflichten = (e: Vertragserkennung) => e.merkmale.filter((m) => m.pflicht).length;
  if (pflichten(a) !== pflichten(b)) return pflichten(a) > pflichten(b);

  const ueberId = (e: Vertragserkennung) =>
    e.merkmale.some((m) => m.art === "glaeubigerId" && merkmalTrifft(m, s));
  if (ueberId(a) !== ueberId(b)) return ueberId(a);

  const breite = (e: Vertragserkennung) =>
    e.betragVon !== undefined && e.betragBis !== undefined ? e.betragBis - e.betragVon : Infinity;
  if (breite(a) !== breite(b)) return breite(a) < breite(b);

  const hatFenster = (e: Vertragserkennung) =>
    (e.monatVon !== undefined && e.monatBis !== undefined) ||
    (e.tagVon !== undefined && e.tagBis !== undefined);
  if (hatFenster(a) !== hatFenster(b)) return hatFenster(a);

  return a.vertragId < b.vertragId;
}

/** Der Vertrag, dem diese Zahlung nach den Regeln gehört — oder null. */
export function vertragFuer(
  erkennungen: readonly Vertragserkennung[],
  s: Zahlungsspur,
): string | null {
  const normalisiert = empfaengerform(s);
  let gewinner: Vertragserkennung | undefined;
  for (const e of erkennungen) {
    if (!regelTrifft(e, s, normalisiert)) continue;
    if (!gewinner || besser(e, gewinner, s)) gewinner = e;
  }
  return gewinner?.vertragId ?? null;
}

/** Was ein Abgleich an der gespeicherten Zuordnung ändern will. */
export interface Zuordnungsabgleich {
  /** Zuordnungen, die neu geschrieben oder überschrieben werden. */
  readonly setzen: readonly Vertragszuordnung[];
  /** Buchungen, deren automatische Zuordnung wegfällt (Regel trifft nicht mehr). */
  readonly entfernen: readonly string[];
}

/**
 * Rechnet die automatischen Zuordnungen neu und vergleicht sie mit dem Bestand.
 *
 * Zwei Zusagen, an denen die Reversibilität hängt:
 *
 *   • **Manuelles bleibt.** Jede Buchung mit einer Zuordnung der Herkunft `manuell` wird
 *     übersprungen — auch die mit `vertragId: null` („gehört zu keinem Vertrag").
 *   • **Nur Deltas.** Was sich nicht ändert, steht nicht im Ergebnis. Ein Abgleich über
 *     5000 Buchungen soll nicht 5000 Schreibvorgänge auslösen, und ein zweiter Lauf
 *     direkt danach muss leer ausgehen — sonst ist er nicht idempotent.
 */
export function zuordnungAbgleich(
  erkennungen: readonly Vertragserkennung[],
  spuren: readonly Zahlungsspur[],
  bestand: readonly Vertragszuordnung[],
  /**
   * Die Umbuchungsregeln — Verträge mit sich selbst, die an keinem Empfänger hängen.
   *
   * Sie stehen als eigener Parameter da und nicht als weitere `Vertragserkennung`, weil
   * sie nach einer anderen Frage gehen: die Erkennung vergleicht NAMEN mit Unschärfe,
   * eine Umbuchung wird am WEG erkannt und trifft hart. Beides in eine Regelform zu
   * pressen hiesse, eine der beiden Fragen zu verbiegen.
   */
  umbuchungsregeln: readonly Zahlungsregel[] = [],
): Zuordnungsabgleich {
  const bisher = new Map(bestand.map((z) => [z.istbuchungId, z]));
  const setzen: Vertragszuordnung[] = [];
  const entfernen: string[] = [];

  for (const s of spuren) {
    const alt = bisher.get(s.id);
    if (alt?.herkunft === "manuell") continue;

    // Erst der Empfänger, dann der Weg. Die Reihenfolge zählt nur theoretisch — eine
    // Umschichtung trägt keinen Empfänger, an dem eine Erkennung greifen könnte —, aber
    // sie ist die richtige: eine erfasste Erkennungsregel ist eine Aussage über DIESE
    // Zahlung, die Umbuchungsregel eine über alle auf demselben Weg.
    const vertragId =
      vertragFuer(erkennungen, s) ?? umbuchungsregelFuer(umbuchungsregeln, s)?.vertragId ?? null;
    if (vertragId === null) {
      if (alt) entfernen.push(s.id);
      continue;
    }
    if (alt?.vertragId === vertragId) continue;
    setzen.push({ istbuchungId: s.id, vertragId, herkunft: "automatisch" });
  }

  return { setzen, entfernen };
}
