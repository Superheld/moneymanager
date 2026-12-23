// Verträge-Sicht — je Vertrag alles, was die Liste über ihn zeigt.
//
// Es sind viele kleine Ableitungen (nächste Fälligkeit, Kündigungstermin, wie viele
// Zahlungen zugeordnet sind, was er im Monat kostet), und jede einzelne wäre in einer
// Tabellenspalte harmlos. Zusammen sind sie das, was die Oberfläche wissen müsste, um
// die Fachlogik nachzubauen — also gehören sie hierher.
//
// **Die Sicht trägt, was die Liste zeigt** (seit 2026-12-07). Bis dahin kam jede
// zugeordnete Zahlung und jeder Zuordnungskandidat jedes Vertrags mit, und für die
// Erkennungsregel holte der Dialog alle Zahlungsspuren und alle Zuordnungen des Bestands,
// um Probe und Merkmalsvorschlag selbst zu rechnen. Jetzt trägt eine Zeile nur Zahlen;
// was erst auf eine Handlung aufgeht, fragt der Bildschirm nach: die Zahlungen und die
// Kandidaten EINES Vertrags seitenweise (`vertragszahlungenLaden`,
// `zuordnungsvorschlaegeLaden`), die Probe einer Regel (`erkennungsprobeLaden`, begrenzt
// auf die jüngsten Treffer) und den Merkmalsvorschlag eines Vertrags
// (`merkmalsvorschlagLaden`). Gerechnet wird mit denselben reinen Funktionen wie vorher;
// verglichen mit der Rechnung von vorher in `adapters/vertraegeNachfragen.test.ts`.
//
// **Laden liest nur** (seit 2026-12-07). Bis dahin zog `vertraegeLaden` zuerst Erkennungen
// nach und glich die Zuordnungen ab — ein Lesen, das schrieb. Das tut jetzt jeder
// Schreibweg, der etwas daran ändert (`vertraegePflegen` in `vertragszuordnung.ts`), und
// was hier ankommt, ist schon auf Stand. Geprüft in `adapters/vertragspflege.test.ts`:
// nach `vertraegeLaden` hat sich in keiner Tabelle etwas geändert.

import {
  beleglageFuer,
  belegspuren,
  erkennungsDiagnose,
  merkmaleAbleiten,
  merkmalsTreffer,
  kostenJeMonat,
  kuendigungsterminNaht,
  naechsteFaelligkeit,
  naechsterKuendigungstermin,
  offeneZahlungen,
  ruecklageProMonat,
  passtZu,
  spannenVorschlag,
  pflichtenJeMonat,
  ruecklagenbedarf,
  vertragLaeuft,
  zuordnungskandidaten,
  type Zuordnungskandidat,
  type Cent,
  type IstBuchung,
  type Kategorie,
  type Kuendigungstermin,
  type OffeneZahlung,
  type Person,
  type Vertrag,
  type Erkennungsdiagnose,
  type Merkmalskandidat,
  type Merkmalstreffer,
  type Vertragserkennung,
  type Vertragskandidat,
  type Vertragszuordnung,
  type Zahlungsspur,
  type Zahlungsregel,
  standardErkennung,
  vertragsstatus,
  type Regelvorlage,
  type Vertragsstatus,
} from "../../core";
import { ignorierteSchluessel, vertragsvorschlaege } from "./vertragsvorschlaege";
import { spurenAus } from "../buchung/zahlungsspuren";
import { seitePruefen, type Seitenwahl } from "../seitenwahl";
import type {
  EinstellungenRepository,
  KategorieRepository,
  LedgerPort,
  PersonRepository,
  UmsatzRepository,
  VertragRepository,
  VertragserkennungRepository,
  VertragszuordnungRepository,
  VormerkungRepository,
  ZahlungskontoRepository,
  ZahlungsregelRepository,
} from "../ports";

export interface VertragsichtDeps {
  readonly vertragRepo: VertragRepository;
  readonly regelRepo: ZahlungsregelRepository;
  readonly personRepo: PersonRepository;
  readonly kategorieRepo: KategorieRepository;
  readonly erkennungRepo: VertragserkennungRepository;
  readonly zuordnungRepo: VertragszuordnungRepository;
  readonly ledger: LedgerPort;
  readonly umsatzRepo: UmsatzRepository;
  readonly einstellungenRepo: EinstellungenRepository;
  /** Konten und Vormerkungen entscheiden mit, welche Zahlung noch offen ist (`offeneZahlungen`). */
  readonly kontoRepo: ZahlungskontoRepository;
  readonly vormerkungRepo: VormerkungRepository;
}

/**
 * Eine Buchung, die zu einem Vertrag gehören könnte — der Kandidat aus dem Kern, ergänzt
 * um das, woran ein Mensch ihn wiedererkennt.
 *
 * Empfänger und Verwendungszweck stehen am Beleg und nicht an der Buchung, der Kern
 * rechnet ohne sie (er sucht ja gerade NICHT nach dem Namen). Wer die Zeile bestätigen
 * soll, braucht sie trotzdem: Datum und Betrag allein sagen bei zwei gleich hohen
 * Zahlungen im selben Monat nicht, welche gemeint ist.
 */
export interface Zuordnungsvorschlag extends Zuordnungskandidat {
  /** Leer bei einer von Hand erfassten Buchung — sie hat keinen Beleg. */
  readonly gegenpartei: string;
  readonly verwendungszweck: string;
}

/** Ein Vertrag mit allem, was die Liste über ihn zeigt. */
export interface Vertragszeile {
  readonly vertrag: Vertrag;
  /** Aktiv, gekündigt oder beendet — zum Tag der Sicht abgeleitet (`vertragsstatus`). */
  readonly status: Vertragsstatus;
  /** Die Zahlung des Vertrags als Regel der Planung — fehlt, wenn er keine trägt. */
  readonly regel?: Zahlungsregel;
  /**
   * Nächste Fälligkeit aus der Regel — nicht aus dem Vertragsbeginn. Allein aus Takt und
   * heutigem Tag: ob sie schon gebucht oder die davor überfällig ist, sagt `offeneZahlung`.
   */
  readonly naechsteZahlung: string | null;
  /**
   * Die nächste Zahlung, die noch aussteht — dieselbe wie unter „Was noch kommt" in der
   * Übersicht (`offeneZahlungen`), samt „überfällig seit" und „vorgemerkt". Null, wenn
   * nichts mehr erwartet wird, der Vertrag kein Konto trägt oder das Konto stillgelegt ist.
   */
  readonly offeneZahlung: OffeneZahlung | null;
  /**
   * Die jüngste zugeordnete Buchung bis heute, vorzeichenbehaftet — auch eine Erstattung:
   * gefragt ist, wann zuletzt etwas gebucht wurde. Eine vorausdatierte zählt in `zahlungen`
   * mit, ist hier aber noch nicht geschehen.
   */
  readonly letzteBuchung: { readonly datum: string; readonly betrag: Cent } | null;
  readonly kuendigungstermin: Kuendigungstermin | null;
  /** Steht der Kündigungstermin nah genug, um zu handeln? */
  readonly kuendigungNaht: boolean;
  /**
   * Wie viele gebuchte Zahlungen der Abgleich diesem Vertrag zugeordnet hat.
   *
   * Steht als Spalte in der Tabelle, weil die Automatik sonst unsichtbar bliebe: eine
   * Null sagt „die Regel greift nicht" — falscher Anbietername, zu enge Betragsspanne,
   * oder es gibt schlicht noch keine Zahlung. Ohne diese Zahl merkt man den Fehlgriff
   * erst, wenn irgendwo eine Auswertung nicht stimmt.
   */
  readonly zahlungen: number;
  /** Was ein nicht-monatlicher Abfluss im Monat kostet, obwohl er nicht abgeht. */
  readonly ruecklage: Cent;
  /**
   * Was der Vertrag den Monat kostet oder einbringt, vorzeichenbehaftet — der Betrag der
   * Regel auf die Monate ihres Rhythmus verteilt (`kostenJeMonat`).
   *
   * Steht NEBEN dem Betrag je Fälligkeit und ersetzt ihn nicht: der eine sagt, was am
   * Stichtag vom Konto geht, der andere, was der Vertrag kostet. Null, wenn es keine
   * Regel gibt oder der Vertrag beendet ist — er kostet dann nichts mehr.
   */
  readonly jeMonat: Cent;
  /**
   * Wie viele noch unentschiedene Buchungen nach Kategorie, Richtung, Höhe und Termin zu
   * diesem Vertrag gehören könnten (`zuordnungskandidaten`) — die Zahl an der Pille der
   * Zeile. Die Buchungen selbst fragt der Bildschirm erst, wenn er sie zeigt
   * (`zuordnungsvorschlaegeLaden`).
   *
   * Ein VORSCHLAG und keine Zuordnung: die Sicht schreibt davon nichts. Gepflegt ist der
   * Bestand schon (nach jedem Schreiben, `vertraegePflegen`) — was hier zählt, hat die
   * Erkennungsregel also nicht gegriffen.
   */
  readonly kandidaten: number;
}

/**
 * Die Kennzahlen über der Liste — dieselbe erste Stufe wie in der Übersicht.
 *
 * Bis 2026-11-15 stand hier EINE Summe „pro Monat" über alle Regeln: Einnahmen,
 * Ausgaben und Umbuchungen in einer Zahl. Sie beantwortete keine Frage — ein Gehalt
 * machte sie positiv, eine Sparrate drückte sie, und was die Verträge KOSTEN, stand
 * nirgends. Jetzt sind es die drei Zahlen, aus denen die Übersicht „nach den Pflichten"
 * bildet, über die Verträge als Plan gerechnet.
 */
export interface Vertragskennzahlen {
  /**
   * Wie viele Verträge noch laufen — ein gekündigter zählt bis zu seinem Ende mit, ein
   * beendeter nicht. Die Anzahl über der Liste meint dieselbe Menge wie die Summen
   * daneben; mit den beendeten stünde dort eine Zahl, zu der die Fixkosten nicht gehören.
   */
  readonly laufend: number;
  /** Σ Kosten je Monat der laufenden Aufwands-Verträge, negativ. */
  readonly fixkostenJeMonat: Cent;
  /** Σ je Monat der laufenden Ertrags-Verträge. */
  readonly einnahmenJeMonat: Cent;
  /** Einnahmen minus Fixkosten. Umbuchungsverträge zählen in keines von beiden. */
  readonly nachPflichten: Cent;
  /**
   * Was von den Verträgen bis zum Monatsletzten noch abgeht, negativ — offene Zahlungen
   * an ihrem Tag, nicht der Rest der `fixkostenJeMonat`: ein Jahresbeitrag steht hier im
   * Monat seiner Fälligkeit ganz. Ohne Einnahmen und Umbuchungen, wie die Fixkosten.
   */
  readonly nochBisMonatsende: Cent;
  readonly baldKuendbar: number;
  readonly ruecklage: Cent;
}

export interface Vertragssicht {
  readonly zeilen: readonly Vertragszeile[];
  readonly kennzahlen: Vertragskennzahlen;
  readonly personen: readonly Person[];
  readonly personNamen: ReadonlyMap<string, string>;
  readonly kategorien: readonly Kategorie[];
  readonly regeln: readonly Zahlungsregel[];
  readonly vorschlaege: readonly Vertragskandidat[];
  /**
   * Gibt es überhaupt Buchungen? Der leere Bereich braucht die Antwort: ohne Buchungen
   * kann die Erkennung nichts vorschlagen, und der nächste Schritt ist der Import statt
   * des Anlegens von Hand.
   */
  readonly hatBuchungen: boolean;
}

export async function vertraegeLaden(
  deps: VertragsichtDeps,
  heute: string,
): Promise<Vertragssicht> {
  const [vertraege, regeln, personen, kategorien, zuordnungen, buchungen, ignoriert, konten, vormerkungen, erkennungen] =
    await Promise.all([
      deps.vertragRepo.alle(),
      deps.regelRepo.alle(),
      deps.personRepo.alle(),
      deps.kategorieRepo.alle(),
      deps.zuordnungRepo.alle(),
      deps.ledger.alle(),
      ignorierteSchluessel(deps.einstellungenRepo),
      deps.kontoRepo.alle(),
      deps.vormerkungRepo.alle(),
      deps.erkennungRepo.alle(),
    ]);

  const regelZuVertrag = regelnJeVertrag(regeln);
  const zahlungenJeVertrag = zahlungenJeVertragAus(zuordnungen, buchungen);
  const vertragJeBuchung = new Map<string, string>();
  for (const z of zuordnungen) if (z.vertragId) vertragJeBuchung.set(z.istbuchungId, z.vertragId);
  const offen = offeneZahlungen({ konten, regeln, buchungen, vertragJeBuchung, vormerkungen, erkennungen, heute });

  const zeilen = vertraege.map((vertrag): Vertragszeile => {
    const regel = regelZuVertrag.get(vertrag.id);
    const zahlungen = zahlungenJeVertrag.get(vertrag.id) ?? [];
    const letzte = zahlungen.find((b) => b.datum <= heute);
    return {
      vertrag,
      status: vertragsstatus(vertrag, heute),
      regel,
      naechsteZahlung: regel ? naechsteFaelligkeit(regel, heute) : null,
      offeneZahlung: (regel && offen.naechste.get(regel.id)) ?? null,
      letzteBuchung: letzte ? { datum: letzte.datum, betrag: letzte.betrag } : null,
      kuendigungstermin: naechsterKuendigungstermin(vertrag, heute),
      kuendigungNaht: kuendigungsterminNaht(vertrag, heute),
      zahlungen: zahlungen.length,
      ruecklage: regel ? ruecklageProMonat(regel) : 0,
      jeMonat: regel && vertragLaeuft(vertrag, heute) ? kostenJeMonat(regel) : 0,
      kandidaten: kandidatenFuer(vertrag, regel, buchungen, zuordnungen).length,
    };
  });

  return {
    zeilen,
    kennzahlen: kennzahlenAus(zeilen, offen.bisMonatsende, heute),
    personen,
    personNamen: new Map(personen.map((p) => [p.id, p.name])),
    kategorien,
    regeln,
    hatBuchungen: buchungen.length > 0,
    // Die Vorschläge lesen den gesamten Buchungsbestand — deshalb zuletzt.
    vorschlaege: await vertragsvorschlaege(
      deps.ledger, deps.umsatzRepo, deps.vertragRepo, heute, { ignoriert },
    ),
  };
}

/** Die Regel jedes Vertrags. Trüge einer zwei, gilt die zuletzt gelesene — wie schon immer. */
function regelnJeVertrag(regeln: readonly Zahlungsregel[]): Map<string, Zahlungsregel> {
  const raus = new Map<string, Zahlungsregel>();
  for (const r of regeln) if (r.vertragId) raus.set(r.vertragId, r);
  return raus;
}

/**
 * Die zugeordneten Zahlungen je Vertrag, neueste zuerst — dieselbe Ordnung wie überall
 * sonst, wo Buchungen stehen. Eine Zuordnung auf eine Buchung, die es nicht mehr gibt,
 * zählt nicht.
 */
function zahlungenJeVertragAus(
  zuordnungen: readonly Vertragszuordnung[],
  buchungen: readonly IstBuchung[],
): Map<string, IstBuchung[]> {
  const buchungJeId = new Map(buchungen.map((b) => [b.id, b]));
  const raus = new Map<string, IstBuchung[]>();
  for (const z of zuordnungen) {
    if (!z.vertragId) continue;
    const b = buchungJeId.get(z.istbuchungId);
    if (!b) continue;
    const liste = raus.get(z.vertragId) ?? [];
    liste.push(b);
    raus.set(z.vertragId, liste);
  }
  for (const liste of raus.values()) liste.sort((a, b) => b.datum.localeCompare(a.datum));
  return raus;
}

/**
 * Die Kandidaten eines Vertrags. Die Kategorie der Regel, ersatzweise die des Vertrags:
 * sie steht an beiden, und bei älteren Verträgen nur an einem. Auch ein beendeter Vertrag
 * bekommt Vorschläge: seine Zahlungen aus der Zeit, in der er lief, können genauso
 * unzugeordnet sein.
 */
function kandidatenFuer(
  vertrag: Vertrag,
  regel: Zahlungsregel | undefined,
  buchungen: readonly IstBuchung[],
  zuordnungen: readonly Vertragszuordnung[],
): Zuordnungskandidat[] {
  return regel ? zuordnungskandidaten(regel, buchungen, zuordnungen, regel.kategorieId ?? vertrag.kategorieId) : [];
}

function kennzahlenAus(zeilen: readonly Vertragszeile[], nochBisMonatsende: Cent, heute: string): Vertragskennzahlen {
  let baldKuendbar = 0;
  let laufend = 0;
  const eigeneRegeln: Zahlungsregel[] = [];
  for (const z of zeilen) {
    if (z.status !== "beendet") laufend++;
    // Ein beendeter Vertrag kostet nichts mehr und braucht keine Rücklage. Ein gekündigter
    // schon: er zahlt bis zu seinem Ende.
    if (z.regel && z.status !== "beendet") eigeneRegeln.push(z.regel);
    if (z.kuendigungNaht) baldKuendbar++;
  }
  const pflichten = pflichtenJeMonat(zeilen, heute);
  return {
    laufend,
    fixkostenJeMonat: pflichten.fixkosten,
    einnahmenJeMonat: pflichten.einnahmen,
    nachPflichten: pflichten.nachPflichten,
    nochBisMonatsende,
    baldKuendbar,
    ruecklage: ruecklagenbedarf(eigeneRegeln),
  };
}


/**
 * Die Probe aufs Exempel für eine Erkennungsregel, die gerade bearbeitet wird: welche
 * Zahlungen sie trifft — und, wenn keine, WO die Kette abreisst.
 *
 * Beides gehört zusammen und deshalb in EINE Funktion. Ohne die Diagnose war die
 * Vorschau bei null Treffern stumm: das Muster konnte passen und trotzdem verschwand
 * alles an der Betragsspanne, die `standardErkennung` beim Anlegen mitgibt. Wer dann
 * `*ard*` tippte und nichts sah, schloss daraus, dass Platzhalter nicht funktionieren.
 * Sie tun es — nur ein Filter dahinter räumte auf.
 */
export interface Erkennungsprobe {
  /**
   * Treffer, jüngste zuerst: beim Nachsteuern interessiert der aktuelle Stand. Aus
   * `erkennungsprobeLaden` höchstens `ERKENNUNGSPROBE_HOECHSTENS`.
   */
  readonly treffer: readonly Zahlungsspur[];
  /** Wie viele Zahlungen die Regel trifft — alle, nicht nur die in `treffer`. */
  readonly anzahl: number;
  readonly diagnose: Erkennungsdiagnose | null;
  /**
   * Je Merkmal, was es FUER SICH trifft — in der Reihenfolge, in der die Merkmale stehen.
   *
   * Gehoert in dieselbe Funktion wie Treffer und Diagnose, aus demselben Grund: es sind
   * drei Antworten auf dieselbe Frage („woran haengt diese Regel"), und wer sie getrennt
   * holt, holt sie irgendwann gegen verschiedene Staende. Anders als die Diagnose zaehlt
   * das hier OHNE Betrag, Zeitraum und Konto — siehe `merkmalsTreffer` im Kern.
   */
  readonly proMerkmal: readonly Merkmalstreffer[];
  /**
   * Welche Betragsspanne alle Zahlungen fassen würde, die die Merkmale treffen.
   *
   * Nur gesetzt, wenn die vorhandene Spanne tatsächlich etwas wegnimmt — sonst böte die
   * Oberfläche eine Handlung an, die nichts ändert. Das ist dieselbe Regel wie beim
   * `anfangsbestandVorschlag` im Kontoabgleich.
   */
  readonly spanne?: { von: Cent; bis: Cent };
}

/**
 * Die Vertrags-Id einer Regel, die es noch nicht gibt.
 *
 * Eine Erkennung braucht sie als Feld, ein Entwurf hat aber noch keinen Vertrag. Zum
 * Probieren spielt sie keine Rolle — `erkennungProbieren` fragt nur, welche Zahlungen die
 * Merkmale treffen. Beim Speichern setzt der Aufrufer die echte ein; dieser Wert erreicht
 * den Bestand nie.
 */
export const ENTWURF_VERTRAG_ID = "entwurf";

/**
 * Die Regel, die für einen noch nicht angelegten Vertrag ENTSTEHEN würde.
 *
 * Sie gibt es, damit die Maske beim Anlegen dasselbe zeigen kann, was `vertragAnlegen`
 * sonst still im Hintergrund schreibt. Bis 2026-09-13 erschien der Erkennungsabschnitt
 * erst beim Bearbeiten: wer einen Vertrag von Hand erfasste, bekam eine Regel
 * zugeschrieben, ohne sie je zu sehen — und kam erst nach dem Speichern und erneuten
 * Öffnen an sie heran.
 *
 * Dieselbe Funktion wie beim Speichern (`standardErkennung`), damit Vorschau und Ergebnis
 * nicht auseinanderlaufen können. Zwei Fassungen davon wären zwei Regeln, die zufällig
 * gleich aussehen, bis eine von beiden angefasst wird.
 */
export function erkennungsentwurf(
  anbieter: string,
  betrag: Cent,
  glaeubigerId?: string,
  vorlage?: Regelvorlage,
): Vertragserkennung {
  return standardErkennung(ENTWURF_VERTRAG_ID, anbieter, betrag, glaeubigerId, vorlage);
}

export function erkennungProbieren(
  regel: Vertragserkennung | null,
  spuren: readonly Zahlungsspur[],
): Erkennungsprobe {
  if (!regel || regel.merkmale.length === 0) return { treffer: [], anzahl: 0, diagnose: null, proMerkmal: [] };
  const diagnose = erkennungsDiagnose(regel, spuren);
  // Nur vorschlagen, wenn die Betragsstufe wirklich etwas wegnimmt. Bei einer Regel, die
  // ohnehin alles durchlässt, wäre der Vorschlag eine Antwort auf eine ungestellte Frage.
  const spanne = diagnose.nachBetrag < diagnose.nachMerkmalen
    ? spannenVorschlag(regel, spuren)
    : undefined;
  const treffer = spuren
    .filter((s) => passtZu(regel, s))
    .sort((a, b) => (a.datum < b.datum ? 1 : a.datum > b.datum ? -1 : 0));
  return {
    treffer,
    anzahl: treffer.length,
    diagnose,
    spanne,
    proMerkmal: merkmalsTreffer(regel.merkmale, spuren),
  };
}

/**
 * Was in die Merkmalsliste eines Vertrags gehoerte, aus seinen von Hand zugeordneten
 * Zahlungen abgeleitet.
 *
 * Die Gegenrichtung zu `erkennungProbieren`: dort wird eine getippte Regel gemessen, hier
 * kommt aus den Belegen ein Vorschlag. Beide rechnen ueber DENSELBEN Spuren und mit
 * derselben Messung — sonst stuende neben einem Vorschlag eine Trefferzahl, die nach dem
 * Uebernehmen eine andere waere.
 *
 * Rein und ohne IO; geladen wird in `merkmalsvorschlagLaden`. Probe und Vorschlag sind
 * seit 2026-12-07 zwei Nachfragen und lesen den Bestand je für sich, über dieselbe
 * Spurbildung (`spurenAus`). Solange im Dialog niemand speichert, ist es derselbe Stand.
 */
export interface Merkmalsvorschlag {
  /**
   * Wie viele Zahlungen von Hand diesem Vertrag zugeordnet sind.
   *
   * Steht daneben, weil `decktAb` allein nichts sagt: „deckt 3" ist bei vier Belegen fast
   * alles und bei dreissig fast nichts. Und die Null unterscheidet die beiden Faelle, die
   * in der Oberflaeche sonst gleich aussaehen — „noch nichts zugeordnet" ist eine
   * Anleitung, „nichts Gemeinsames gefunden" ein Befund.
   */
  readonly belege: number;
  readonly kandidaten: readonly Merkmalskandidat[];
  /**
   * Wie viele Zahlungen dem Vertrag zugeordnet sind, gleich welcher Herkunft — die Zahl an
   * der Zeile „Kategorie übertragen" im Dialog.
   *
   * Nicht die Trefferzahl der Probe: die sagt, was die Regel TRIFFT, der Abgleich
   * entscheidet mit `besser`, WEM eine Zahlung am Ende gehört. Eine Zahl, die knapp
   * danebenliegt, ist bei einer Massenänderung schlechter als keine.
   */
  readonly zugeordnet: number;
}

export function merkmaleVorschlagen(
  vertragId: string,
  spuren: readonly Zahlungsspur[],
  zuordnungen: readonly Vertragszuordnung[],
): Merkmalsvorschlag {
  const beleglage = beleglageFuer(vertragId, zuordnungen);
  return {
    // Ueber `belegspuren` und nicht ueber die Menge: eine Zuordnung kann auf eine Buchung
    // zeigen, die es nicht mehr gibt, und eine Umschichtung kann kein Kandidat decken.
    // Derselbe Zaehler wie in der Ableitung — sonst stuende ein Nenner da, den niemand
    // erreicht.
    belege: belegspuren(spuren, beleglage).length,
    kandidaten: merkmaleAbleiten(spuren, beleglage),
    zugeordnet: zuordnungen.filter((z) => z.vertragId === vertragId).length,
  };
}

// ---------------------------------------------------------------------------
// Die Nachfragen des Bildschirms (seit 2026-12-07)
//
// Was die Liste erst auf eine Handlung zeigt — die Zahlungen unter einer Zeile, die
// Kandidaten daneben, die Probe einer Regel im Dialog, der Merkmalsvorschlag —, rechnet je
// ein eigener Use-Case am Ort der Daten. Über die Tür geht nur das Ergebnis, im
// Server-Betrieb also nicht mehr jede Zahlungsspur des Bestands, sobald jemand einen
// Vertrag öffnet.
// ---------------------------------------------------------------------------

/** Eine Seite der Zahlungen eines Vertrags, neueste zuerst, mit der Zahl aller. */
export interface Vertragszahlungen {
  readonly zeilen: readonly IstBuchung[];
  readonly treffer: number;
}

/**
 * Die zugeordneten Zahlungen EINES Vertrags, seitenweise — für die Liste unter der
 * Vertragszeile.
 *
 * Die Zahl an der Zeile sagt „die Regel greift", diese Liste sagt WAS sie greift. Erst
 * daran sieht man einen Fehlgriff: eine fremde Zahlung an denselben Empfänger zählt genauso
 * mit und macht aus einer falschen Zuordnung eine gute Kennzahl.
 */
export async function vertragszahlungenLaden(
  deps: Pick<VertragsichtDeps, "ledger" | "zuordnungRepo">,
  vertragId: string,
  seite: Seitenwahl,
): Promise<Vertragszahlungen> {
  seitePruefen(seite);
  const [zuordnungen, buchungen] = await Promise.all([deps.zuordnungRepo.alle(), deps.ledger.alle()]);
  const alle = zahlungenJeVertragAus(zuordnungen, buchungen).get(vertragId) ?? [];
  return { zeilen: alle.slice(seite.ab, seite.ab + seite.anzahl), treffer: alle.length };
}

/** Eine Seite der Zuordnungskandidaten eines Vertrags, jüngste zuerst, mit der Zahl aller. */
export interface Zuordnungsvorschlaege {
  readonly zeilen: readonly Zuordnungsvorschlag[];
  readonly treffer: number;
}

/**
 * Was zu EINEM Vertrag gehören könnte und noch nicht entschieden ist, seitenweise — die
 * Liste „Könnte dazugehören" unter seinen Zahlungen. Wie viele es sind, trägt schon die
 * Vertragszeile (`kandidaten`); gezählt wird hier dieselbe Menge.
 */
export async function zuordnungsvorschlaegeLaden(
  deps: Pick<VertragsichtDeps, "vertragRepo" | "regelRepo" | "zuordnungRepo" | "ledger" | "umsatzRepo">,
  vertragId: string,
  seite: Seitenwahl,
): Promise<Zuordnungsvorschlaege> {
  seitePruefen(seite);
  const [vertraege, regeln, zuordnungen, buchungen, umsaetze] = await Promise.all([
    deps.vertragRepo.alle(),
    deps.regelRepo.alle(),
    deps.zuordnungRepo.alle(),
    deps.ledger.alle(),
    deps.umsatzRepo.alle(),
  ]);
  const vertrag = vertraege.find((v) => v.id === vertragId);
  if (!vertrag) return { zeilen: [], treffer: 0 };
  const alle = kandidatenFuer(vertrag, regelnJeVertrag(regeln).get(vertragId), buchungen, zuordnungen);
  const seiteDavon = alle.slice(seite.ab, seite.ab + seite.anzahl);
  // Über `spurenAus` und nicht über einen eigenen Join: dort steht, welcher Beleg für eine
  // Buchung spricht, wenn sie mehrere hat. Eine zweite Auswahl hier zeigte am Kandidaten
  // einen anderen Empfänger als die Erkennungsprobe desselben Vertrags.
  const spurJeBuchung = new Map(spurenAus(seiteDavon.map((k) => k.buchung), umsaetze).map((s) => [s.id, s]));
  return {
    zeilen: seiteDavon.map((k) => ({
      ...k,
      gegenpartei: spurJeBuchung.get(k.buchung.id)?.gegenpartei ?? "",
      verwendungszweck: spurJeBuchung.get(k.buchung.id)?.verwendungszweck ?? "",
    })),
    treffer: alle.length,
  };
}

/**
 * Wie viele Treffer die Probe einer Regel zeigt. Der Dialog nannte schon immer nur die
 * jüngsten und darunter, wie viele es mehr sind; die übrigen kommen nicht mehr mit.
 */
export const ERKENNUNGSPROBE_HOECHSTENS = 8;

/**
 * Die Probe einer Regel, die gerade im Dialog steht — gegen alle Zahlungsspuren des
 * Bestands. Zurück kommen die jüngsten Treffer (`ERKENNUNGSPROBE_HOECHSTENS`), ihre Zahl,
 * die Diagnose, die Treffer je Merkmal und die Spanne.
 *
 * Die Regel kommt im Server-Betrieb von aussen und wird deshalb auf ihre Form geprüft;
 * ihre Vertrags-Id spielt keine Rolle (beim Anlegen ist es `ENTWURF_VERTRAG_ID`).
 */
export async function erkennungsprobeLaden(
  deps: Pick<VertragsichtDeps, "ledger" | "umsatzRepo">,
  regel: Vertragserkennung | null,
): Promise<Erkennungsprobe> {
  if (regel !== null && (typeof regel !== "object" || !Array.isArray(regel.merkmale))) {
    throw new Error("Ungültige Erkennungsregel für die Probe");
  }
  const [buchungen, umsaetze] = await Promise.all([deps.ledger.alle(), deps.umsatzRepo.alle()]);
  const probe = erkennungProbieren(regel, spurenAus(buchungen, umsaetze));
  return { ...probe, treffer: probe.treffer.slice(0, ERKENNUNGSPROBE_HOECHSTENS) };
}

/**
 * Der Merkmalsvorschlag EINES Vertrags aus seinen Handzuordnungen, samt der Zahl seiner
 * zugeordneten Zahlungen — gerechnet über dieselben Spuren wie die Probe, damit neben
 * einem Vorschlag keine Trefferzahl steht, die nach dem Übernehmen eine andere wäre.
 */
export async function merkmalsvorschlagLaden(
  deps: Pick<VertragsichtDeps, "ledger" | "umsatzRepo" | "zuordnungRepo">,
  vertragId: string,
): Promise<Merkmalsvorschlag> {
  const [buchungen, umsaetze, zuordnungen] = await Promise.all([
    deps.ledger.alle(),
    deps.umsatzRepo.alle(),
    deps.zuordnungRepo.alle(),
  ]);
  return merkmaleVorschlagen(vertragId, spurenAus(buchungen, umsaetze), zuordnungen);
}
