// Die Seiten EINES Kontos in der neuen Oberfläche: der Stand und die Buchungen eines Monats.
// Je Seite ein Aufruf, und er trägt nur, was dort steht (die nächsten Wochen kommen erst auf
// Nachfrage, `kontowochenLaden` in `geldwochensicht.ts`).
//
// **Liegt direkt in `src/application/`**, weil der Stand Konten, Verträge, Rücklagen, Budgets
// und Depots zusammenzieht, wie `freiJeKonto.ts` und `kontensichten.ts`.

import {
  istAktiv,
  kontoRegister,
  realerKontostand,
  type Abzugsgruppe,
  type Cent,
  type ErwarteterEingang,
  type IstBuchung,
} from "../core";
import { belegZuBuchung } from "./buchung/belegZuBuchung";
import { zeilenname } from "./buchung/buchungszeile";
import { kurzzeile, type Kurzzeile } from "./buchung/kurzzeile";
import { depotJeKonto, depotsLaden } from "./depot/depotsichten";
import type { Kontozuordnung } from "./fints/bankzugangPort";
import { freibestandLaden, freiJeKontoAus, type FreiJeKontoDeps } from "./freiJeKonto";
import type { Umsatz } from "./import/umsatz";
import { registerfilter, type Registerfilter } from "./kontensichten";
import type {
  BelegeImUmfeld,
  BelegeNachBuchung,
  BuchungenNachKonto,
  DepotRepository,
  KategorieRepository,
  ZahlungskontoRepository,
} from "./ports";
import { seitePruefen, type Seitenwahl } from "./seitenwahl";

// ── Der Stand ────────────────────────────────────────────────────────────────────────

export interface DepotstandDeps {
  readonly depotRepo: DepotRepository;
  readonly kontozuordnungen: () => Promise<readonly Kontozuordnung[]>;
}

/** Was ein Depot zuletzt wert war, laut Bank. */
export interface Depotwertangabe {
  readonly wert: Cent;
  readonly stichtag: string;
}

/**
 * Konto → der jüngste Wert des Depots, das daran hängt. Ein Depot-Konto hat keine Buchungen,
 * sein gerechneter Stand sagt nichts; der Wert steht in der Reihe der Bank (wie in
 * `kontenLaden`).
 */
export async function depotwertJeKontoLaden(deps: DepotstandDeps): Promise<ReadonlyMap<string, Depotwertangabe>> {
  const [{ depots }, zuordnungen] = await Promise.all([depotsLaden({ depotRepo: deps.depotRepo }), deps.kontozuordnungen()]);
  const raus = new Map<string, Depotwertangabe>();
  for (const [kontoId, d] of depotJeKonto(depots, [...zuordnungen])) {
    if (d.aktuell) raus.set(kontoId, { wert: d.aktuell.gesamtwert, stichtag: d.aktuell.stichtag });
  }
  return raus;
}

/** Ein Konto in der Auswahl. */
export interface Kontowahl {
  readonly id: string;
  readonly name: string;
  readonly stillgelegt?: true;
}

/** frei = stand − Σ `gruppen` + `unterwegs` (`FreiesGeld` im Kern). */
export interface Kontoseite {
  readonly id: string;
  readonly name: string;
  readonly liquide: boolean;
  /** Der gebuchte Stand; bei einem Depot zählt stattdessen `depot`. */
  readonly stand: Cent;
  readonly depot?: Depotwertangabe;
  /** Der Bankzugang, an dem es hängt; fehlt bei einem Konto ohne Bank. */
  readonly zugangId?: string;
  /** Die Abzüge mit ihren Einzelposten; nur Gruppen, in denen etwas steht. */
  readonly gruppen: readonly Abzugsgruppe[];
  /** Eigenes Geld, das noch hierher umgebucht wird und schon verplant ist; meist 0. */
  readonly unterwegs: Cent;
  /** `null` bei einem stillgelegten Konto: ausgeben kann man davon nichts mehr. */
  readonly frei: Cent | null;
  /** Was bis `bis` noch hereinkommen soll; zählt nicht zu `frei`. */
  readonly erwartet: readonly ErwarteterEingang[];
}

export interface Kontostandsicht {
  /** Der Tag, bis zu dem `frei` gilt: das Ende des laufenden Monats. */
  readonly bis: string;
  /** Alle Konten für die Auswahl, die stillgelegten zuletzt. */
  readonly konten: readonly Kontowahl[];
  /** `null`, wenn es das gefragte Konto nicht gibt — die Auswahl steht trotzdem da. */
  readonly konto: Kontoseite | null;
}

export interface KontostandDeps extends FreiJeKontoDeps, DepotstandDeps {}

/** Der Stand eines Kontos. `kontoId` null: das erste der Auswahl, für den ersten Besuch. */
export async function kontostandLaden(deps: KontostandDeps, kontoId: string | null, heute: string): Promise<Kontostandsicht> {
  const [bestand, depotwerte, zuordnungen] = await Promise.all([freibestandLaden(deps), depotwertJeKontoLaden(deps), deps.kontozuordnungen()]);
  const frei = freiJeKontoAus(bestand, heute);
  const geordnet = [...bestand.konten.filter(istAktiv), ...bestand.konten.filter((k) => !istAktiv(k))];
  const konto = kontoId === null ? geordnet[0] : geordnet.find((k) => k.id === kontoId);
  return {
    bis: frei.bis,
    konten: geordnet.map((k) => ({ id: k.id, name: k.bezeichnung, ...(istAktiv(k) ? {} : { stillgelegt: true as const }) })),
    konto: konto ? einKonto() : null,
  };

  function einKonto(): Kontoseite {
    const k = konto!;
    const f = frei.konten.find((x) => x.kontoId === k.id);
    const depot = depotwerte.get(k.id);
    const zugangId = zuordnungen.find((z) => z.zahlungskontoId === k.id)?.zugangId;
    return {
      id: k.id,
      name: k.bezeichnung,
      liquide: f?.liquide ?? false,
      stand: f?.stand ?? realerKontostand(k, bestand.buchungen),
      ...(depot ? { depot } : {}),
      ...(zugangId ? { zugangId } : {}),
      gruppen: f?.gruppen ?? [],
      unterwegs: f?.unterwegs ?? 0,
      frei: f?.frei ?? null,
      erwartet: f?.erwartet ?? [],
    };
  }
}

// ── Die Buchungen eines Monats ───────────────────────────────────────────────────────

/** Der Filter der Seite — Art und Suche wie im Kontoauszug, mit derselben Regel. */
export type Monatsfilter = Pick<Registerfilter, "suche" | "art" | "waehrung" | "locale">;

/** So viele Zeilen gibt eine Seite höchstens her; so bleibt die Antwort unter der Grenze. */
export const MONATSSEITE_HOECHSTENS = 25;

export interface Kontomonat {
  readonly kontoId: string;
  /** „YYYY-MM". */
  readonly monat: string;
  /**
   * Der Stand vor der ersten und nach der letzten Buchung des Monats. Anfang plus ALLE
   * Buchungen des Monats ist das Ende; Filter und Suche ändern beide nicht.
   */
  readonly anfang: Cent;
  readonly ende: Cent;
  /** Der laufende Monat — `ende` ist dann der Stand heute. */
  readonly laufend: boolean;
  /** Gibt es davor etwas zu blättern: eine Buchung in einem früheren Monat? */
  readonly davor: boolean;
  /** Und danach: der laufende Monat oder eine schon gebuchte Zeile später? */
  readonly danach: boolean;
  /** Wie viele Buchungen der Monat hat, ohne Filter. */
  readonly gebucht: number;
  /** Wie viele zum Filter passen, über alle Seiten. */
  readonly treffer: number;
  readonly ab: number;
  /** Neueste zuerst. */
  readonly zeilen: readonly Kurzzeile[];
}

export interface KontomonatDeps {
  readonly kontoRepo: ZahlungskontoRepository;
  readonly kategorieRepo: KategorieRepository;
  readonly ledger: BuchungenNachKonto;
  readonly umsatzRepo: BelegeNachBuchung;
}

/**
 * Die Buchungen eines Kontos in einem Monat, eine Seite davon. `null`, wenn es das Konto
 * nicht gibt.
 *
 * Gelesen werden alle Buchungen DIESES Kontos (der Stand am Anfang läuft über jede davor),
 * aber nur die Belege des Monats: Namen und Suche brauchen keine anderen.
 */
export async function kontomonatLaden(
  deps: KontomonatDeps,
  kontoId: string,
  monat: string,
  filter: Monatsfilter,
  seite: Seitenwahl,
  heute: string,
): Promise<Kontomonat | null> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monat)) throw new Error(`Ungültiger Monat: ${monat}`);
  seitePruefen(seite, MONATSSEITE_HOECHSTENS);
  const [konten, buchungen, kategorien] = await Promise.all([
    deps.kontoRepo.alle(),
    deps.ledger.nachKonto(kontoId),
    deps.kategorieRepo.alle(),
  ]);
  const konto = konten.find((k) => k.id === kontoId);
  if (!konto) return null;

  const { gebucht } = kontoRegister(konto, buchungen, heute);
  const monatVon = (z: { readonly datum: string }) => z.datum.slice(0, 7);
  const davor = gebucht.filter((z) => monatVon(z) < monat);
  const imMonat = gebucht.filter((z) => monatVon(z) === monat);
  const anfang = davor.length > 0 ? davor[davor.length - 1].saldo : konto.saldo;

  const jeId = new Map(buchungen.map((b) => [b.id, b]));
  const eigene = imMonat.map((z) => jeId.get(z.istId!)!);
  const belege = belegZuBuchung(await deps.umsatzRepo.zuBuchungen(eigene.map((b) => b.id)));
  const kategorieNamen = new Map(kategorien.map((k) => [k.id, k.name]));
  const treffer = passende(eigene, belege, kategorieNamen, filter);

  const dieser = heute.slice(0, 7);
  return {
    kontoId,
    monat,
    anfang,
    ende: imMonat.length > 0 ? imMonat[imMonat.length - 1].saldo : anfang,
    laufend: monat === dieser,
    davor: davor.length > 0,
    danach: monat < dieser || gebucht.some((z) => monatVon(z) > monat),
    gebucht: imMonat.length,
    treffer: treffer.length,
    ab: seite.ab,
    zeilen: treffer.slice(seite.ab, seite.ab + seite.anzahl).map((b) => kurzzeile(b, belege.get(b.id), kategorieNamen)),
  };
}

/** Was zum Filter passt, neueste zuerst; `eigene` stehen in der Ordnung des Kontos. */
function passende(eigene: readonly IstBuchung[], belege: ReadonlyMap<string, Umsatz>, kategorieNamen: ReadonlyMap<string, string>, filter: Monatsfilter): IstBuchung[] {
  const passt = registerfilter({ ...filter, kategorie: "alle", nurDubletten: false });
  return eigene
    .filter((b) => passt({
      buchung: b,
      bezeichnung: zeilenname(b, belege.get(b.id)),
      verwendungszweck: belege.get(b.id)?.verwendungszweck ?? "",
      kategorieName: (b.kategorieId && kategorieNamen.get(b.kategorieId)) || "",
    }))
    .reverse();
}

// ── Suchen über alle Monate ──────────────────────────────────────────────────────────

/** Ohne Anfang und Ende: über einer Auswahl aus vielen Monaten sagte ein Kontostand nichts. */
export interface Kontofunde {
  readonly kontoId: string;
  readonly treffer: number;
  readonly ab: number;
  /** Neueste zuerst. */
  readonly zeilen: readonly Kurzzeile[];
}

/** Was auf einem Konto zur Suche passt, über alle Monate; eine Seite davon. `null`, wenn es das Konto nicht gibt. */
export async function kontosucheLaden(
  deps: Omit<KontomonatDeps, "umsatzRepo"> & { readonly umsatzRepo: BelegeImUmfeld },
  kontoId: string,
  filter: Monatsfilter,
  seite: Seitenwahl,
): Promise<Kontofunde | null> {
  seitePruefen(seite, MONATSSEITE_HOECHSTENS);
  const [konten, buchungen, kategorien, umsaetze] = await Promise.all([
    deps.kontoRepo.alle(),
    deps.ledger.nachKonto(kontoId),
    deps.kategorieRepo.alle(),
    deps.umsatzRepo.umfeldDesKontos(kontoId),
  ]);
  if (!konten.some((k) => k.id === kontoId)) return null;
  const belege = belegZuBuchung(umsaetze);
  const kategorieNamen = new Map(kategorien.map((k) => [k.id, k.name]));
  const treffer = passende(buchungen, belege, kategorieNamen, filter);
  return {
    kontoId,
    treffer: treffer.length,
    ab: seite.ab,
    zeilen: treffer.slice(seite.ab, seite.ab + seite.anzahl).map((b) => kurzzeile(b, belege.get(b.id), kategorieNamen)),
  };
}
