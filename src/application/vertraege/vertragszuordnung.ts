// Use-Cases rund um die Frage „welche Buchung gehört zu welchem Vertrag?".
//
// Der Kern (`core/vertragZuordnung`) rechnet; hier wird geladen, geschrieben und
// entschieden, WANN gerechnet wird. Der Abgleich ist bewusst EIN Lauf über den ganzen
// Bestand statt einer Rechnung je geänderter Buchung:
//
//   • Was eine Zuordnung entscheidet, ändert sich an vielen Stellen (Bankabruf,
//     Dateiimport, manuelle Erfassung, beide Beine einer Umbuchung, der Vertrag selbst,
//     seine Regel) — eine Rechnung je Stelle, die nur die eigene Zeile ansieht, wäre an
//     jeder dieser Stellen eine eigene Fassung derselben Regel.
//   • Ein neu erfasster Vertrag muss RÜCKWIRKEND greifen. Sonst trüge nur das, was nach
//     dem Anlegen gebucht wurde, seine Zuordnung, und der Bestand bliebe für immer blind.
//   • Er ist idempotent und schreibt nur Deltas, kostet also nichts, wenn nichts zu tun ist.
//
// **Wann er läuft: nach jedem Schreiben, das ihn betrifft, nicht beim Lesen** (seit
// 2026-12-07, `vertraegePflegen`). Bis dahin lief er am Anfang von `vertraegeLaden` — jedes
// Öffnen des Bereichs schrieb, und alle anderen Bereiche sahen eine neue Buchung erst dann
// an ihrem Vertrag, wenn jemand die Verträge geöffnet hatte. Im Server-Betrieb war es
// schlimmer: ein Schreiben leert den Lesespeicher, ein Lesen, das schreibt, leerte ihn bei
// jedem Blick. Welche Schreibwege pflegen, steht in `adapters/dienste.ts` und ist in
// `adapters/vertragspflege.test.ts` je Weg geprüft.
//
// **Seit 2026-12-13 gibt es den Lauf auch für einzelne Buchungen** (`buchungenPflegen`).
// Es ist DIESELBE Regel (`zuordnungAbgleich`), nur über die Spuren der Buchungen, die ein
// Schreibweg geändert hat: die Zuordnung einer Buchung hängt an keiner anderen (Begründung
// an der Funktion). Der Grund ist der Server: dort liest jeder volle Lauf den ganzen
// Bestand kalt, weil ein Schreiben den Lesespeicher leert, und das Speichern einer
// einzigen Buchung wartete darauf. Der volle Lauf bleibt, wo er gebraucht wird — wenn sich
// ein Vertrag, seine Zahlung oder seine Regel ändert, beim Start und nach einem Import.

import {
  istUmbuchungsregel,
  standardErkennung,
  zuordnungAbgleich,
  type Cent,
  type Regelvorlage,
  type Vertrag,
  type Vertragszuordnung,
  type Zuordnungsabgleich,
} from "../../core";
import type {
  BelegeNachBuchung,
  BuchungenNachId,
  LedgerPort,
  UmsatzRepository,
  VertragRepository,
  VertragserkennungRepository,
  VertragszuordnungRepository,
  ZahlungsregelRepository,
  ZuordnungenNachBuchung,
} from "../ports";
import { spurenAus, zahlungsspuren } from "../buchung/zahlungsspuren";

export interface AbgleichDeps {
  readonly ledger: LedgerPort;
  readonly umsatzRepo: UmsatzRepository;
  readonly erkennungRepo: VertragserkennungRepository;
  readonly zuordnungRepo: VertragszuordnungRepository;
  /**
   * Die Zahlungsregeln — gebraucht für die Umbuchungsverträge, die an keinem Empfänger
   * hängen und deshalb keine Erkennungsregel haben können.
   *
   * Optional, damit ein Aufrufer ohne Umbuchungsverträge nichts laden muss, was er nicht
   * braucht. Fehlt es, fällt genau dieser Zweig weg — alles andere gleicht wie bisher ab.
   */
  readonly regelRepo?: ZahlungsregelRepository;
}

export interface AbgleichErgebnis {
  /** Buchungen, die (neu oder anders) einem Vertrag zugeordnet wurden. */
  readonly gesetzt: number;
  /** Buchungen, deren automatische Zuordnung wegfiel. */
  readonly entfernt: number;
}

/**
 * Rechnet die automatischen Zuordnungen neu und schreibt die Unterschiede.
 * Manuelle Zuordnungen bleiben unangetastet (siehe `zuordnungAbgleich`).
 */
export async function zuordnungenAbgleichen(deps: AbgleichDeps): Promise<AbgleichErgebnis> {
  const [spuren, erkennungen, bestand, regeln] = await Promise.all([
    zahlungsspuren(deps.ledger, deps.umsatzRepo),
    deps.erkennungRepo.alle(),
    deps.zuordnungRepo.alle(),
    deps.regelRepo?.alle() ?? Promise.resolve([]),
  ]);

  return abgleichSchreiben(deps.zuordnungRepo, zuordnungAbgleich(
    erkennungen,
    spuren,
    bestand,
    regeln.filter(istUmbuchungsregel),
  ));
}

async function abgleichSchreiben(
  repo: VertragszuordnungRepository,
  { setzen, entfernen }: Zuordnungsabgleich,
): Promise<AbgleichErgebnis> {
  for (const z of setzen) await repo.speichern(z);
  for (const id of entfernen) await repo.loeschen(id);
  return { gesetzt: setzen.length, entfernt: entfernen.length };
}

/**
 * Ab wie vielen betroffenen Buchungen die Pflege den vollen Weg nimmt statt des gezielten.
 *
 * Gezielt heisst: je Buchung über ihre Id lesen. Bei einer Handvoll ist das der ganze
 * Gewinn; bei einem Import über viele Zeilen liest es in Teilen fast so viel wie der volle
 * Weg und kostet dazu je Teil eine eigene Abfrage. Die Grenze ist eine Abwägung, keine
 * Messung — weit über dem, was ein Dialog schreibt, weit unter einem Import.
 */
export const GEZIELT_HOECHSTENS = 200;

/** Was die gezielte Pflege liest: dieselben Bestände wie der volle Abgleich, nur nach Id. */
export interface GezieltePflegeDeps {
  readonly ledger: BuchungenNachId;
  readonly umsatzRepo: BelegeNachBuchung;
  readonly zuordnungRepo: VertragszuordnungRepository & ZuordnungenNachBuchung;
  readonly erkennungRepo: VertragserkennungRepository;
  readonly regelRepo: ZahlungsregelRepository;
}

/**
 * Pflegt die Zuordnungen NUR dieser Buchungen — nach einem Schreibweg, der nur sie
 * geändert hat (eine Buchung bearbeitet, geteilt, gepaart, ein Beleg zurückgesetzt).
 *
 * **Warum das genügt.** Die Zuordnung einer Buchung (`zuordnungAbgleich`) hängt an ihrer
 * eigenen Spur — Datum, Betrag, Konto, Gegenkonto, Charakter, dazu Empfänger, Zweck und
 * Gläubiger-ID ihres Belegs —, an den Erkennungsregeln, an den Umbuchungsregeln und an
 * ihrer eigenen bisherigen Zuordnung. An KEINER anderen Buchung: das Fälligkeitsfenster
 * prüft das Datum dieser Zahlung gegen ein festes Fenster, die Umbuchungsregel ihren
 * Termin gegen die Fälligkeiten der Regel, und keine Regel zählt, wie viele Zahlungen
 * sie schon hat („eine je Periode" gibt es nicht). Eine Buchung kann deshalb keine
 * andere verdrängen, und wer genau die geänderten Buchungen abgleicht, kommt auf
 * denselben Bestand wie der volle Lauf. Was ein Schreibweg an ANDEREN Buchungen mit
 * ändert (das Gegenbein beim Paaren), steht in der Liste, die er übergibt
 * (`adapters/dienste.ts` schreibt dafür mit, was an Ledger und Belegen geschrieben wird).
 *
 * **Ohne `erkennungenNachziehen`.** Es legt nur für einen Vertrag ohne Regel eine an, und
 * einen solchen hinterlässt nach einer vollen Pflege nur ein Schreibweg an Verträgen oder
 * Regeln — und der pflegt selbst voll. Eine Buchung zu ändern macht keinen Vertrag regellos.
 *
 * Eine gelöschte Buchung fehlt beim Lesen und braucht nichts: ihre Zuordnung stand an
 * ihr selbst und ist mit ihr weg.
 *
 * Liest Buchungen, Belege und Zuordnungen nur für diese Ids, Regeln und Umbuchungsregeln
 * ganz (sie sind klein). Mehr als `GEZIELT_HOECHSTENS` Ids werden in Teilen gelesen; den
 * Vorrang des vollen Wegs ab dieser Grenze entscheidet der Aufrufer.
 */
export async function buchungenPflegen(
  deps: GezieltePflegeDeps,
  buchungIds: readonly string[],
): Promise<AbgleichErgebnis> {
  const ids = [...new Set(buchungIds)];
  if (ids.length === 0) return { gesetzt: 0, entfernt: 0 };
  const [erkennungen, regeln] = await Promise.all([deps.erkennungRepo.alle(), deps.regelRepo.alle()]);
  const umbuchungsregeln = regeln.filter(istUmbuchungsregel);

  let gesetzt = 0;
  let entfernt = 0;
  for (let ab = 0; ab < ids.length; ab += GEZIELT_HOECHSTENS) {
    const teil = ids.slice(ab, ab + GEZIELT_HOECHSTENS);
    const [buchungen, umsaetze, bestand] = await Promise.all([
      deps.ledger.nachIds(teil),
      deps.umsatzRepo.zuBuchungen(teil),
      deps.zuordnungRepo.zuBuchungen(teil),
    ]);
    const ergebnis = await abgleichSchreiben(
      deps.zuordnungRepo,
      zuordnungAbgleich(erkennungen, spurenAus(buchungen, umsaetze), bestand, umbuchungsregeln),
    );
    gesetzt += ergebnis.gesetzt;
    entfernt += ergebnis.entfernt;
  }
  return { gesetzt, entfernt };
}

/** Was eine Pflege braucht: der Abgleich und dazu die Verträge, denen eine Regel fehlen kann. */
export interface PflegeDeps extends AbgleichDeps {
  readonly vertragRepo: VertragRepository;
  readonly regelRepo: ZahlungsregelRepository;
}

export interface Pflegeergebnis extends AbgleichErgebnis {
  /** Erkennungsregeln, die neu angelegt wurden (`erkennungenNachziehen`). */
  readonly nachgezogen: number;
}

/**
 * Bringt Erkennungen und Zuordnungen auf den Stand des Bestands: erst fehlende Regeln
 * nachziehen, dann die automatischen Zuordnungen abgleichen.
 *
 * Die Reihenfolge zählt: eine nachgezogene Regel soll im selben Lauf schon greifen. Ein
 * zweiter Lauf direkt danach geht leer aus — das prüft `adapters/vertragspflege.test.ts`,
 * und darauf verlässt sich jeder Leser, seit `vertraegeLaden` nicht mehr selbst pflegt.
 */
export async function vertraegePflegen(deps: PflegeDeps): Promise<Pflegeergebnis> {
  const nachgezogen = await erkennungenNachziehen(deps.vertragRepo, deps.regelRepo, deps.erkennungRepo, deps);
  const abgleich = await zuordnungenAbgleichen(deps);
  return { nachgezogen, ...abgleich };
}

/**
 * Buchungs-ID → Anbietername des Vertrags, dem sie gehört.
 *
 * Die Zuordnung steht seit jeher an der Buchung, sichtbar war sie aber nur im
 * Buchungsdialog — man musste eine Zeile öffnen, um zu erfahren, ob sie zu einem Vertrag
 * gehört. In jeder Liste sah eine Vertragszahlung damit aus wie jede andere Ausgabe, und
 * die Frage „wovon ist das eigentlich der Vertrag" war nur einzeln zu beantworten.
 *
 * Der NAME und nicht bloss ein Ja/Nein: „gehört zu einem Vertrag" ist die uninteressante
 * Hälfte der Auskunft. Welcher, sagt in einer Liste alles — und es kostet dieselbe
 * Abfrage.
 *
 * Ausdrücklich NUR eindeutige Zuordnungen: eine Zeile mit `vertragId: null` ist die
 * Aussage „gehört zu keinem Vertrag" (siehe `Vertragszuordnung`) und trägt hier nichts.
 */
export interface Vertragsbindung {
  /** Buchungs-ID → Anbietername des Vertrags. */
  readonly namen: ReadonlyMap<string, string>;
  /** Buchungs-ID → Vertrags-ID. Dieselbe Menge, nur mit dem Schlüssel statt dem Namen. */
  readonly vertragIds: ReadonlyMap<string, string>;
}

/**
 * Beide Sichten auf die Vertragszuordnung aus EINEM Laden.
 *
 * Zwei Karten, die verschieden zählen, was zu einem Vertrag gehört, wären zwei
 * Wahrheiten — deshalb entsteht die Menge hier einmal, und wer den Namen braucht und
 * wer den Schlüssel, nimmt sich seine Karte daraus.
 */
export async function vertragsbindungLaden(
  zuordnungRepo: VertragszuordnungRepository,
  vertragRepo: VertragRepository,
): Promise<Vertragsbindung> {
  const [zuordnungen, vertraege] = await Promise.all([zuordnungRepo.alle(), vertragRepo.alle()]);
  return vertragsbindung(zuordnungen, vertraege);
}

/**
 * Dasselbe aus schon geladenen Zuordnungen und Verträgen — für einen Leser, der beide
 * ohnehin braucht (der Kontoauszug für die Einordnung) und sie nicht zweimal lesen soll.
 */
export function vertragsbindung(
  zuordnungen: readonly Vertragszuordnung[],
  vertraege: readonly Vertrag[],
): Vertragsbindung {
  const anbieter = new Map(vertraege.map((v) => [v.id, v.anbieter]));
  const namen = new Map<string, string>();
  const vertragIds = new Map<string, string>();
  for (const z of zuordnungen) {
    if (!z.vertragId) continue;
    const name = anbieter.get(z.vertragId);
    // Ein Verweis ins Leere wird ÜBERGANGEN und nicht als leere Pille gezeigt: eine
    // Markierung ohne Namen behauptet etwas und sagt nichts. Er faellt damit auch aus
    // der Auswertung — richtig so, denn der Vertrag dahinter existiert nicht mehr.
    if (!name) continue;
    namen.set(z.istbuchungId, name);
    vertragIds.set(z.istbuchungId, z.vertragId);
  }
  return { namen, vertragIds };
}

export async function vertragsnamenLaden(
  zuordnungRepo: VertragszuordnungRepository,
  vertragRepo: VertragRepository,
): Promise<ReadonlyMap<string, string>> {
  return (await vertragsbindungLaden(zuordnungRepo, vertragRepo)).namen;
}

/**
 * Zuordnung von Hand setzen: diese Buchung gehört zu diesem Vertrag. `vertragId: null`
 * heißt „gehört ausdrücklich zu keinem Vertrag" — beides überlebt jeden Abgleich.
 */
export async function zuordnungVonHand(
  repo: VertragszuordnungRepository,
  istbuchungId: string,
  vertragId: string | null,
): Promise<Vertragszuordnung> {
  const z: Vertragszuordnung = { istbuchungId, vertragId, herkunft: "manuell" };
  await repo.speichern(z);
  return z;
}

/**
 * Wohin eine Sammelzuordnung zeigt.
 *
 * Drei Werte und nicht zwei, weil es drei Zustände gibt (siehe `src/core/vertraege/CLAUDE.md`, „Zuordnungen
 * stehen an der Buchung"): einem Vertrag zugeordnet, ausdrücklich KEINEM zugeordnet, und
 * noch nie entschieden. Der mittlere ist kein fehlender Wert — er ist die Aussage, ohne
 * die ein korrigierter Fehlgriff der Automatik beim nächsten Abgleich zurückkäme.
 *
 * Als getaggte Auswahl und nicht als `string | null | undefined`: dort meint `null`
 * bereits „keiner", und ein zweites Nichts danebenzustellen ist die Sorte Unterscheidung,
 * die beim Lesen kippt.
 */
export type Sammelziel =
  | { readonly art: "vertrag"; readonly vertragId: string }
  | { readonly art: "keiner" }
  | { readonly art: "automatik" };

/**
 * Dieselbe Entscheidung für viele Buchungen auf einmal.
 *
 * Sie liegt hier und nicht in der Oberfläche, obwohl es eine Schleife ist: was für eine
 * Buchung gilt, gilt für dreissig — aber WELCHE der drei Aussagen ein Ziel bedeutet, ist
 * eine Entscheidung, und die gehört hinter einen Use-Case. In der Oberfläche stünde sie
 * beim nächsten Aufrufer neu erfunden da.
 *
 * Kein Abgleich hier drin: eine Handzuordnung rührt `zuordnungenAbgleichen` ohnehin nicht
 * an. `automatik` gibt die Buchung an die Regel zurück — die Pflege danach übernimmt der
 * Schreibweg (`adapters/dienste.ts`), wie bei jedem anderen Schreiben, das sie betrifft.
 */
export async function zuordnungenVonHand(
  repo: VertragszuordnungRepository,
  istbuchungIds: readonly string[],
  ziel: Sammelziel,
): Promise<number> {
  for (const id of istbuchungIds) {
    if (ziel.art === "automatik") await repo.loeschen(id);
    else await repo.speichern({
      istbuchungId: id,
      vertragId: ziel.art === "vertrag" ? ziel.vertragId : null,
      herkunft: "manuell",
    });
  }
  return istbuchungIds.length;
}

/**
 * Die Handentscheidung zurücknehmen: der Eintrag verschwindet, und mit der Pflege danach
 * entscheidet wieder die Regel. Der Rückweg, ohne den „manuell" eine
 * Einbahnstraße wäre.
 */
export async function zuordnungZuruecksetzen(
  repo: VertragszuordnungRepository,
  istbuchungId: string,
): Promise<void> {
  await repo.loeschen(istbuchungId);
}

/**
 * Legt die Standard-Erkennungsregel für einen Vertrag an — aber nur, wenn es noch keine
 * gibt. Eine vorhandene Regel bleibt unberührt, auch wenn der Vertrag geändert wird:
 * sie kann von Hand nachgesteuert worden sein (engere Betragsspanne, zusätzlicher
 * Schlüssel, Zeitraum), und ein Namenswechsel im Vertrag darf das nicht wegwischen.
 */
export async function erkennungSicherstellen(
  repo: VertragserkennungRepository,
  vertragId: string,
  anbieter: string,
  betrag: Cent,
  glaeubigerId?: string,
  vorlage?: Regelvorlage,
): Promise<void> {
  const vorhanden = (await repo.alle()).some((e) => e.vertragId === vertragId);
  if (vorhanden) return;
  await repo.speichern(standardErkennung(vertragId, anbieter, betrag, glaeubigerId, vorlage));
}

/**
 * Woher die Gläubiger-ID für eine nachgezogene Regel kommt.
 *
 * Sie steht am BELEG, nicht am Vertrag — `erkennungenNachziehen` sah bis 2026-09-05 nur
 * Verträge, Zahlungsregeln und Erkennungen und konnte sie deshalb gar nicht kennen. Jede
 * so entstandene Regel trug allein ein Namensmerkmal, obwohl an den zugeordneten
 * Zahlungen der präzisere Schlüssel stand.
 *
 * Optional, weil ein Aufrufer ohne diese Repositories weiterhin auskommen soll —
 * dieselbe Überlegung wie bei `regelRepo` in `AbgleichDeps`. Fehlt sie, entsteht die
 * Regel wie bisher aus Name und Betrag.
 */
export interface BelegQuelle {
  readonly ledger: LedgerPort;
  readonly umsatzRepo: UmsatzRepository;
  readonly zuordnungRepo: VertragszuordnungRepository;
}

/**
 * Je Vertrag die Gläubiger-ID seiner von Hand zugeordneten Zahlungen.
 *
 * **Nur `manuell`**, und das ist dieselbe Regel wie bei der Merkmalsableitung: eine
 * Zuordnung, die eine Regel selbst getroffen hat, ist deren Ergebnis und taugt nicht als
 * Beleg für sie. Hier gäbe es zwar noch keine Regel, die den Kreis schliessen könnte —
 * aber die Ausnahme wäre genau die Zeile, die beim nächsten Umbau stehenbleibt.
 *
 * Die ERSTE gefundene gewinnt. Mehrere verschiedene IDs an einem Vertrag hiessen, dass
 * dort zwei Einzieher zusammenliegen; welcher gemeint ist, kann diese Funktion nicht
 * entscheiden, und eine geratene Wahl wäre schlechter als der Name allein.
 */
async function glaeubigerIdJeVertrag(belege?: BelegQuelle): Promise<Map<string, string>> {
  const raus = new Map<string, string>();
  if (!belege) return raus;
  const [spuren, zuordnungen] = await Promise.all([
    zahlungsspuren(belege.ledger, belege.umsatzRepo),
    belege.zuordnungRepo.alle(),
  ]);
  const idVon = new Map(spuren.map((s) => [s.id, s.glaeubigerId]));
  for (const z of zuordnungen) {
    // `vertragId` leer bei gesetzter Herkunft heisst „gehoert ausdruecklich zu KEINEM
    // Vertrag" — ein Nein von Hand. Es traegt zu keiner Regel etwas bei.
    if (z.herkunft !== "manuell" || !z.vertragId || raus.has(z.vertragId)) continue;
    const id = idVon.get(z.istbuchungId)?.trim();
    if (id) raus.set(z.vertragId, id);
  }
  return raus;
}

/**
 * Zieht fehlende Erkennungsregeln nach: jeder Vertrag ohne Regel bekommt die
 * Standardregel aus seinem Anbieternamen und dem Betrag seiner Zahlungsregel.
 *
 * Warum es das gibt: Verträge sind älter als die Zuordnung. Ohne diesen Schritt trüge
 * der gesamte Bestand keine Regel und damit keine einzige Zuordnung — die Automatik
 * begänne erst beim nächsten neu erfassten Vertrag zu wirken. Läuft danach folgenlos
 * mit, weil `erkennungSicherstellen` Vorhandenes nicht anfasst; sie ist damit zugleich
 * die Selbstheilung für einen Vertrag, der auf irgendeinem Weg ohne Regel entstand.
 *
 * Liefert die Zahl der neu angelegten Regeln — Null heißt „nichts zu tun".
 */
export async function erkennungenNachziehen(
  vertragRepo: VertragRepository,
  regelRepo: ZahlungsregelRepository,
  erkennungRepo: VertragserkennungRepository,
  belege?: BelegQuelle,
): Promise<number> {
  const [vertraege, regeln, erkennungen] = await Promise.all([
    vertragRepo.alle(),
    regelRepo.alle(),
    erkennungRepo.alle(),
  ]);
  const hat = new Set(erkennungen.map((e) => e.vertragId));
  // Ein UMBUCHUNGSVERTRAG bekommt keine. Er wird am WEG erkannt (Konto → Gegenkonto an
  // seiner Zahlungsregel, siehe `umbuchungErkennung`), nicht am Empfaenger: bei einer
  // Zahlung zwischen zwei eigenen Konten steht dort je nach Bank die eigene IBAN, der
  // eigene Name oder gar nichts. Die Standardregel aus dem Anbieternamen kann dort also
  // nie treffen — sie waere eine Regel, die per Konstruktion nichts tut, und seit die
  // Maske je Merkmal „trifft nie" meldet, sieht man sie auch noch: eine Warnung an
  // einer Einstellung, die voellig richtig ist.
  const fehlend = vertraege.filter((v) => !hat.has(v.id) && v.art !== "umbuchung");
  // Die Belege nur, wenn es etwas nachzuziehen gibt: sie sind der ganze Bestand, und die
  // Pflege läuft nach jedem Schreiben, das sie betrifft — meist mit nichts zu tun.
  if (fehlend.length === 0) return 0;
  const glaeubigerIds = await glaeubigerIdJeVertrag(belege);
  const betragVon = new Map<string, Cent>();
  for (const r of regeln) if (r.vertragId) betragVon.set(r.vertragId, r.betrag);

  let angelegt = 0;
  for (const v of fehlend) {
    // Ohne Zahlungsregel gibt es keinen Betrag — dann eben eine Regel ohne Spanne.
    await erkennungRepo.speichern(
      standardErkennung(v.id, v.anbieter, betragVon.get(v.id) ?? 0, glaeubigerIds.get(v.id)),
    );
    angelegt++;
  }
  return angelegt;
}

/**
 * Räumt beim Löschen eines Vertrags hinter ihm auf: seine Regel und alle Zuordnungen,
 * die auf ihn zeigen — auch die manuellen. Bliebe eine stehen, zeigte sie ins Leere und
 * die Buchung trüge dauerhaft die Kennzeichnung eines Vertrags, den es nicht mehr gibt.
 */
export async function vertragszuordnungenAbraeumen(
  erkennungRepo: VertragserkennungRepository,
  zuordnungRepo: VertragszuordnungRepository,
  vertragId: string,
): Promise<void> {
  await erkennungRepo.loeschen(vertragId);
  const betroffen = (await zuordnungRepo.alle()).filter((z) => z.vertragId === vertragId);
  for (const z of betroffen) await zuordnungRepo.loeschen(z.istbuchungId);
}

/**
 * Die IDs aller Buchungen, die an einem Vertrag hängen.
 *
 * `vertragId === null` ist eine Aussage („gehört zu keinem Vertrag") und kein fehlender
 * Wert — solche Zeilen zählen normal gegen ihr Budget.
 *
 * Hier und nicht bei den Budgets, obwohl die es zuerst brauchten: die Frage gehört dem
 * Vertrag, und die Rücklagen brauchen dieselbe Menge für ihre Sicht
 * (`ruecklagen/geldJeKonto.ts`). Rücklagen kennen keine Budgets
 * (`src/architektur.test.ts`, „Modulgrenzen").
 */
export async function vertragsBuchungenLaden(
  repo: VertragszuordnungRepository,
): Promise<Set<string>> {
  return vertragsBuchungenAus(await repo.alle());
}

/** Dasselbe aus schon geladenen Zuordnungen. */
export function vertragsBuchungenAus(zuordnungen: readonly Vertragszuordnung[]): Set<string> {
  return new Set(zuordnungen.filter((z) => z.vertragId).map((z) => z.istbuchungId));
}
