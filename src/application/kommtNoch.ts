// Der erste Blick: was ist zuletzt passiert, und was kommt bis zum Monatsende noch?
//
// **„Kommt noch" sind drei Dinge**: offene Fälligkeiten der Verträge, was die Bank vorgemerkt
// hat (beides aus `vorschauAlleKonten`, wo eine Vormerkung die Rate ersetzt, die sie meint),
// und Buchungen mit einem Tag nach heute. Die letzten sind schon gebucht und stecken im
// Kontostand, passiert sind sie aber noch nicht; unter „Zuletzt gebucht" stünde sonst eine
// Zahlung von nächster Woche ganz oben. Doppelt steht nichts: eine Buchung am Vertrag erledigt
// dessen Fälligkeit, auch wenn sie vorausdatiert ist.
//
// **Eine Umbuchung zwischen eigenen Konten ist EINE Zeile ohne Vorzeichen** und zählt in keine
// Summe. Zwei Zeilen, eine mit Minus und eine mit Plus, sähen aus wie eine Ausgabe und eine
// Einnahme; ganz weg darf sie nicht, sonst fehlt die Erklärung, warum auf einem Konto weniger
// liegt.
//
// **Liegt direkt in `src/application/`**, weil Buchung, Beleg, Vertrag und Konto
// zusammenkommen, wie `uebersichtsstand.ts`.

import {
  addMonate,
  parseIso,
  tageBis,
  tageImMonat,
  toIso,
  vorschauAlleKonten,
  type Cent,
  type IstBuchung,
  type VorschauEingabe,
  type Vorschauzeile,
} from "../core";
import { belegZuBuchung } from "./buchung/belegZuBuchung";
import { zeilenname } from "./buchung/buchungszeile";
import type { Umsatz } from "./import/umsatz";
import type {
  BelegeNachBuchung,
  LedgerPort,
  VertragserkennungRepository,
  VertragszuordnungRepository,
  VormerkungRepository,
  ZahlungskontoRepository,
  ZahlungsregelRepository,
} from "./ports";
import { seitePruefen, type Seitenwahl } from "./seitenwahl";

/** So viele Zeilen zeigt die Übersicht je Abschnitt. */
export const ERSTER_BLICK = 5;
/** So viele gibt eine Seite der ganzen Liste höchstens her; so bleibt sie unter der Grenze. */
export const KOMMT_SEITE_HOECHSTENS = 25;

/** Eine Bewegung, wie die Übersicht sie zeigt. */
export interface Geldzeile {
  /** Eindeutig in ihrer Liste; bei `zuletzt` die Kennung der Buchung. */
  readonly id: string;
  readonly datum: string;
  /** Wer. Leer, wenn die Buchung nichts davon trägt. */
  readonly name: string;
  readonly kontoName: string;
  /** Vorzeichenbehaftet; bei einer Umbuchung positiv, denn es kommt nichts dazu und geht nichts weg. */
  readonly betrag: Cent;
  /** Nur bei einer Umbuchung zwischen eigenen Konten: wohin; `kontoName` ist dann, woher. */
  readonly nach?: string;
}

/** Eine Bewegung, die noch bevorsteht. */
export interface Kommtzeile extends Geldzeile {
  /** `datum` ist dann heute: der früheste Tag, an dem sie noch abgehen kann. */
  readonly ueberfaelligSeit?: string;
  /** Die Bank kennt sie schon; Tag und Betrag sind ihre. */
  readonly vorgemerkt?: true;
  /** Schon gebucht, mit einem Tag nach heute: die Kennung der Buchung. */
  readonly buchungId?: string;
}

/** Was in einem Monat noch kommt, als Summe. Umbuchungen zählen nicht mit. */
export interface Kommtmonat {
  /** Der letzte Tag des Monats. */
  readonly bis: string;
  readonly anzahl: number;
  /** Negativ oder null. */
  readonly abgaenge: Cent;
  readonly eingaenge: Cent;
  /** Wie viele Umbuchungen unter den Zeilen sind. */
  readonly umbuchungen: number;
}

export interface KommtNoch {
  /** Der laufende Monat und der nächste. */
  readonly monate: readonly [Kommtmonat, Kommtmonat];
  /** Beide Monate, nach Tag; dem laufenden gehören die ersten `monate[0].anzahl`. */
  readonly zeilen: readonly Kommtzeile[];
}

export type Kommtbestand = Omit<VorschauEingabe, "heute" | "tage" | "buchungen"> & { readonly buchungen: readonly IstBuchung[] };

/**
 * Ohne das ankommende Bein einer Umbuchung, deren abgehendes auch gebucht ist. Fehlt das
 * abgehende (nur eine Seite ist erfasst), bleibt das ankommende stehen.
 */
function jedeUmbuchungEinmal(buchungen: readonly IstBuchung[]): IstBuchung[] {
  const abgehend = new Set(buchungen.flatMap((b) => (b.transferId && b.betrag < 0 ? [b.transferId] : [])));
  return buchungen.filter((b) => b.betrag < 0 || !b.transferId || !abgehend.has(b.transferId));
}

function wegUndBetrag(
  z: { readonly kontoId: string; readonly gegenkontoId?: string; readonly betrag: Cent },
  kontoNamen: ReadonlyMap<string, string>,
): Pick<Geldzeile, "kontoName" | "betrag" | "nach"> {
  const name = (id: string) => kontoNamen.get(id) ?? "";
  if (!z.gegenkontoId) return { kontoName: name(z.kontoId), betrag: z.betrag };
  const [von, nach] = z.betrag < 0 ? [z.kontoId, z.gegenkontoId] : [z.gegenkontoId, z.kontoId];
  return { kontoName: name(von), betrag: Math.abs(z.betrag), nach: name(nach) };
}

function geldzeile(b: IstBuchung, beleg: Umsatz | undefined, kontoNamen: ReadonlyMap<string, string>): Geldzeile {
  return { id: b.id, datum: b.datum, name: zeilenname(b, beleg), ...wegUndBetrag(b, kontoNamen) };
}

const namenVon = (konten: Kommtbestand["konten"]) => new Map(konten.map((k) => [k.id, k.bezeichnung]));

/** Die jüngsten Buchungen bis heute über alle Konten, neueste zuerst. */
export function zuletztGebucht(
  { konten, buchungen }: Pick<Kommtbestand, "konten" | "buchungen">,
  belege: ReadonlyMap<string, Umsatz>,
  heute: string,
): Geldzeile[] {
  const kontoNamen = namenVon(konten);
  return (
    jedeUmbuchungEinmal(buchungen)
      .filter((b) => b.datum <= heute)
      // Gleicher Tag: die zuletzt gebuchte zuerst, wie in „Zu erledigen".
      .reverse()
      .sort((a, b) => b.datum.localeCompare(a.datum))
      .slice(0, ERSTER_BLICK)
      .map((b) => geldzeile(b, belege.get(b.id), kontoNamen))
  );
}

/** Das Ende des laufenden und des nächsten Monats. */
function monatsenden(heute: string): [string, string] {
  const { y, m } = parseIso(heute);
  const naechster = addMonate({ y, m, d: 1 }, 1);
  return [toIso({ y, m, d: tageImMonat(y, m) }), toIso({ ...naechster, d: tageImMonat(naechster.y, naechster.m) })];
}

function vorausdatierte(buchungen: readonly IstBuchung[], heute: string): IstBuchung[] {
  const [, bis] = monatsenden(heute);
  return jedeUmbuchungEinmal(buchungen).filter((b) => b.datum > heute && b.datum <= bis);
}

/** Merkt auch die Bank des Zielkontos eine Umbuchung vor, steht sie beim abgebenden schon da. */
function ohneAnkunft(zeilen: readonly Vorschauzeile[]): Vorschauzeile[] {
  const abgehend = (z: Vorschauzeile) =>
    zeilen.some((a) => a.kontoId === z.gegenkontoId && a.gegenkontoId === z.kontoId && a.betrag === -z.betrag);
  return zeilen.filter((z) => !(z.gegenkontoId && z.betrag > 0 && abgehend(z)));
}

export function kommtNochAus(bestand: Kommtbestand, belege: ReadonlyMap<string, Umsatz>, heute: string): KommtNoch {
  const [ende, danach] = monatsenden(heute);
  const kontoNamen = namenVon(bestand.konten);
  let ohneRegel = 0;
  const geplant = ohneAnkunft(vorschauAlleKonten({ ...bestand, heute, tage: tageBis(heute, danach) })).map((z): Kommtzeile => ({
    id: z.planRef ? `${z.planRef.quelleId}@${z.planRef.faelligkeit}` : `vorgemerkt-${ohneRegel++}`,
    datum: z.datum,
    name: z.bezeichnung,
    ...wegUndBetrag(z, kontoNamen),
    ...(z.ueberfaelligSeit ? { ueberfaelligSeit: z.ueberfaelligSeit } : {}),
    ...(z.vorgemerkt ? { vorgemerkt: true as const } : {}),
  }));
  const gebucht = vorausdatierte(bestand.buchungen, heute).map((b): Kommtzeile => ({ ...geldzeile(b, belege.get(b.id), kontoNamen), buchungId: b.id }));
  const zeilen = [...geplant, ...gebucht].sort(
    (a, b) =>
      a.datum.localeCompare(b.datum) ||
      // Überfälliges vor dem, was heute ohnehin dran ist.
      Number(!a.ueberfaelligSeit) - Number(!b.ueberfaelligSeit) ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  );
  return {
    monate: [kommtmonat(zeilen.filter((z) => z.datum <= ende), ende), kommtmonat(zeilen.filter((z) => z.datum > ende), danach)],
    zeilen,
  };
}

function kommtmonat(zeilen: readonly Kommtzeile[], bis: string): Kommtmonat {
  const echt = zeilen.filter((z) => z.nach === undefined);
  const summe = (liste: readonly Kommtzeile[]) => liste.reduce((s, z) => s + z.betrag, 0);
  return {
    bis,
    anzahl: zeilen.length,
    abgaenge: summe(echt.filter((z) => z.betrag < 0)),
    eingaenge: summe(echt.filter((z) => z.betrag > 0)),
    umbuchungen: zeilen.length - echt.length,
  };
}

// ── Die ganze Liste ──────────────────────────────────────────────────────────────────

/** Eine Seite davon. Die Summen gelten immer für alle Zeilen, nicht für die geholten. */
export interface KommtNochSeite extends KommtNoch {
  readonly treffer: number;
  readonly ab: number;
}

export interface KommtNochDeps {
  readonly kontoRepo: ZahlungskontoRepository;
  readonly ledger: LedgerPort;
  readonly zuordnungRepo: VertragszuordnungRepository;
  readonly regelRepo: ZahlungsregelRepository;
  readonly vormerkungRepo: VormerkungRepository;
  readonly erkennungRepo: VertragserkennungRepository;
  readonly umsatzRepo: BelegeNachBuchung;
}

export async function kommtNochLaden(deps: KommtNochDeps, seite: Seitenwahl, heute: string): Promise<KommtNochSeite> {
  seitePruefen(seite, KOMMT_SEITE_HOECHSTENS);
  const [konten, buchungen, zuordnungen, regeln, vormerkungen, erkennungen] = await Promise.all([
    deps.kontoRepo.alle(),
    deps.ledger.alle(),
    deps.zuordnungRepo.alle(),
    deps.regelRepo.alle(),
    deps.vormerkungRepo.alle(),
    deps.erkennungRepo.alle(),
  ]);
  const vertragJeBuchung = new Map<string, string>();
  for (const z of zuordnungen) if (z.vertragId) vertragJeBuchung.set(z.istbuchungId, z.vertragId);
  const belege = belegZuBuchung(await deps.umsatzRepo.zuBuchungen(vorausdatierte(buchungen, heute).map((b) => b.id)));
  const alles = kommtNochAus({ konten, buchungen, regeln, vertragJeBuchung, vormerkungen, erkennungen }, belege, heute);
  return { ...alles, treffer: alles.zeilen.length, ab: seite.ab, zeilen: alles.zeilen.slice(seite.ab, seite.ab + seite.anzahl) };
}
