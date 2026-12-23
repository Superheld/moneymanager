// „Zu erledigen": was auf eine Antwort wartet, über alle Konten.
//
// Drei Dinge: Buchungen mit dem Marker „ansehen", Verträge, deren Kündigungstermin naht, und
// Zahlungen, die womöglich doppelt gebucht sind. Jede Regel gibt es schon (`zuPruefen`,
// `kuendigungsterminNaht`, `ledgerVerdacht`); hier werden sie nur zusammengetragen.
//
// **Eine nicht angesehene Buchung zählt trotzdem schon** in der Kategorie, die ihr zugeordnet
// wurde (entschieden): der Marker sagt, dass niemand hingesehen hat, nicht, dass sie wartet.
//
// **Liste und Zahl aus derselben Funktion** (`aufgabenAus`): die Übersicht zeigt „n zu
// erledigen" und führt hierher, und dort müssen es dann auch n sein.
//
// **Liegt direkt in `src/application/`**, weil Buchungen, Belege, Dubletten und Verträge
// zusammenkommen.

import {
  kuendigungsterminNaht,
  naechsterKuendigungstermin,
  type IstBuchung,
  type Vertrag,
} from "../core";
import { belegZuBuchung } from "./buchung/belegZuBuchung";
import { kurzzeile, type Kurzzeile } from "./buchung/kurzzeile";
import {
  freigegebenePaare,
  ledgerVerdacht,
  type Dublettenfreigabe,
  type Dublettenverdacht,
} from "./dubletten/dublettensicht";
import type { Umsatz } from "./import";
import type {
  DublettenfreigabeRepository,
  KategorieRepository,
  LedgerPort,
  UmsatzRepository,
  VertragRepository,
  ZahlungskontoRepository,
} from "./ports";
import { seitePruefen, type Seitenwahl } from "./seitenwahl";

/** So viele Buchungen gibt eine Seite höchstens her; so bleibt die Antwort unter der Grenze. */
export const AUFGABENSEITE_HOECHSTENS = 20;
/** So viele Paare stehen auf einmal da; ist eines erledigt, rückt das nächste nach. */
export const DOPPELTE_HOECHSTENS = 5;

export interface Aufgabenzeile extends Kurzzeile {
  readonly kontoId: string;
  readonly kontoName: string;
}

/** Ein Vertrag, über den bald zu entscheiden ist. */
export interface Kuendigungsaufgabe {
  readonly vertragId: string;
  readonly name: string;
  /** Spätester Tag, an dem die Kündigung raus sein muss. */
  readonly kuendigenBis: string;
  /** Der Tag, zu dem der Vertrag dann endet. */
  readonly endeDatum: string;
}

/** Eine Seite eines Paares; `umsatzId` braucht `dublettenFreigeben` („es sind zwei"). */
export interface DoppelteZeile extends Aufgabenzeile {
  readonly umsatzId: string;
}

/** Zwei gebuchte Zeilen, die womöglich dieselbe Zahlung sind — BEIDE stecken im Kontostand. */
export interface DoppelteAufgabe {
  readonly urteil: Dublettenverdacht["urteil"];
  /** Die ältere zuerst. */
  readonly zeilen: readonly [DoppelteZeile, DoppelteZeile];
}

export interface Aufgabensicht {
  /** Alles zusammen — dieselbe Zahl wie in der Übersicht. */
  readonly anzahl: number;
  /** Die Buchungen zum Ansehen, neueste zuerst: eine Seite und wie viele es insgesamt sind. */
  readonly buchungen: { readonly treffer: number; readonly ab: number; readonly zeilen: readonly Aufgabenzeile[] };
  /** Nach Termin, der nächste zuerst. */
  readonly kuendigungen: readonly Kuendigungsaufgabe[];
  /** Höchstens `DOPPELTE_HOECHSTENS` Paare; `treffer` zählt alle. */
  readonly doppelte: { readonly treffer: number; readonly paare: readonly DoppelteAufgabe[] };
}

export interface Aufgabenbestand {
  readonly buchungen: readonly IstBuchung[];
  readonly umsaetze: readonly Umsatz[];
  readonly freigaben: readonly Dublettenfreigabe[];
  readonly vertraege: readonly Vertrag[];
}

interface Verdachtspaar {
  readonly a: IstBuchung;
  readonly b: IstBuchung;
  readonly urteil: Dublettenverdacht["urteil"];
}

/** Was zu erledigen ist, noch ohne Namen. */
export interface Aufgaben {
  readonly ansehen: readonly IstBuchung[];
  readonly kuendigungen: readonly Kuendigungsaufgabe[];
  readonly doppelte: readonly Verdachtspaar[];
  readonly anzahl: number;
}

export function aufgabenAus(e: Aufgabenbestand, heute: string): Aufgaben {
  const ansehen = e.buchungen.filter((b) => b.zuPruefen).reverse().sort((a, b) => b.datum.localeCompare(a.datum));
  const kuendigungen = e.vertraege
    .flatMap((v): Kuendigungsaufgabe[] => {
      const termin = kuendigungsterminNaht(v, heute) ? naechsterKuendigungstermin(v, heute) : null;
      return termin ? [{ vertragId: v.id, name: v.anbieter, ...termin }] : [];
    })
    .sort((a, b) => a.kuendigenBis.localeCompare(b.kuendigenBis) || a.name.localeCompare(b.name));
  const doppelte = verdachtspaare(e);
  return { ansehen, kuendigungen, doppelte, anzahl: ansehen.length + kuendigungen.length + doppelte.length };
}

/** Der Verdacht steht an beiden Seiten; zu erledigen ist er einmal. */
function verdachtspaare(e: Aufgabenbestand): Verdachtspaar[] {
  const jeId = new Map(e.buchungen.map((b) => [b.id, b]));
  const verdacht = ledgerVerdacht(e.umsaetze, new Set(jeId.keys()), freigegebenePaare(e.freigaben));
  const paare = new Map<string, Verdachtspaar>();
  for (const [id, v] of verdacht) {
    const eine = jeId.get(id);
    const andere = v.zwillingIstId ? jeId.get(v.zwillingIstId) : undefined;
    if (!eine || !andere) continue;
    const [a, b] = [eine, andere].sort((x, y) => x.datum.localeCompare(y.datum) || x.id.localeCompare(y.id));
    const schluessel = `${a.id}\u0000${b.id}`;
    if (!paare.has(schluessel)) paare.set(schluessel, { a, b, urteil: v.urteil });
  }
  return [...paare.values()].sort((x, y) => y.b.datum.localeCompare(x.b.datum) || x.a.id.localeCompare(y.a.id));
}

export interface AufgabenDeps {
  readonly ledger: LedgerPort;
  readonly umsatzRepo: UmsatzRepository;
  readonly freigabeRepo: DublettenfreigabeRepository;
  readonly vertragRepo: VertragRepository;
  readonly kontoRepo: ZahlungskontoRepository;
  readonly kategorieRepo: KategorieRepository;
}

/** Alles, was zu erledigen ist; `seite` blättert nur in den Buchungen. */
export async function aufgabenLaden(deps: AufgabenDeps, seite: Seitenwahl, heute: string): Promise<Aufgabensicht> {
  seitePruefen(seite, AUFGABENSEITE_HOECHSTENS);
  const [buchungen, umsaetze, freigaben, vertraege, konten, kategorien] = await Promise.all([
    deps.ledger.alle(),
    deps.umsatzRepo.alle(),
    deps.freigabeRepo.alle(),
    deps.vertragRepo.alle(),
    deps.kontoRepo.alle(),
    deps.kategorieRepo.alle(),
  ]);
  const aufgaben = aufgabenAus({ buchungen, umsaetze, freigaben, vertraege }, heute);
  const belege = belegZuBuchung(umsaetze);
  const kategorieNamen = new Map(kategorien.map((k) => [k.id, k.name]));
  const kontoNamen = new Map(konten.map((k) => [k.id, k.bezeichnung]));
  const zeile = (b: IstBuchung): Aufgabenzeile => ({
    ...kurzzeile(b, belege.get(b.id), kategorieNamen),
    kontoId: b.kontoId,
    kontoName: kontoNamen.get(b.kontoId) ?? "",
  });
  // Ein Verdacht entsteht nur zwischen Belegen, beide Seiten haben also einen.
  const doppelteZeile = (b: IstBuchung): DoppelteZeile => ({ ...zeile(b), umsatzId: belege.get(b.id)!.id });
  return {
    anzahl: aufgaben.anzahl,
    buchungen: {
      treffer: aufgaben.ansehen.length,
      ab: seite.ab,
      zeilen: aufgaben.ansehen.slice(seite.ab, seite.ab + seite.anzahl).map(zeile),
    },
    kuendigungen: aufgaben.kuendigungen,
    doppelte: {
      treffer: aufgaben.doppelte.length,
      paare: aufgaben.doppelte.slice(0, DOPPELTE_HOECHSTENS).map(({ a, b, urteil }) => ({
        urteil,
        zeilen: [doppelteZeile(a), doppelteZeile(b)] as const,
      })),
    },
  };
}
