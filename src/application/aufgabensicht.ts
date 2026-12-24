// „Zu erledigen": was auf eine Antwort wartet, über alle Konten.
//
// Drei Dinge: Buchungen mit dem Marker „ansehen", Zahlungen, die womöglich doppelt gebucht
// sind, und Zeilen aus einer Datei, die noch niemand verbucht hat. Die Regeln gibt es schon
// (`zuPruefen`, `ledgerVerdacht`, `inboxzeilen`); hier werden sie nur zusammengetragen, die
// Zeilen aus einer Datei nur gezählt (`entwuerfe.ts` liefert sie). **Verträge stehen nicht hier** (entschieden am 2026-12-23): ein Vertrag gilt
// als behalten, bis ihn jemand beendet, und danach fragt niemand.
//
// **Eine nicht angesehene Buchung zählt trotzdem schon** in der Kategorie, die ihr zugeordnet
// wurde (entschieden): der Marker sagt, dass niemand hingesehen hat, nicht, dass sie wartet.
//
// **Liste und Zahl aus derselben Funktion** (`aufgabenAus`): die Übersicht zeigt „n zu
// erledigen" und führt hierher, und dort müssen es dann auch n sein.
//
// **Liegt direkt in `src/application/`**, weil Buchungen, Belege und Dubletten zusammenkommen.

import type { IstBuchung } from "../core";
import { belegZuBuchung } from "./buchung/belegZuBuchung";
import { kurzzeile, type Kurzzeile } from "./buchung/kurzzeile";
import {
  freigegebenePaare,
  ledgerVerdacht,
  type Dublettenfreigabe,
  type Dublettenverdacht,
} from "./dubletten/dublettensicht";
import { inboxzeilen } from "./inboxsicht";
import type { Umsatz } from "./import";
import type {
  DublettenfreigabeRepository,
  ImportLaufRepository,
  KategorieRepository,
  LedgerPort,
  UmsatzRepository,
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
  /** Höchstens `DOPPELTE_HOECHSTENS` Paare; `treffer` zählt alle. */
  readonly doppelte: { readonly treffer: number; readonly paare: readonly DoppelteAufgabe[] };
  /** Zeilen aus einer Datei, die noch nicht verbucht sind. */
  readonly entwuerfe: number;
}

export interface Aufgabenbestand {
  readonly buchungen: readonly IstBuchung[];
  readonly umsaetze: readonly Umsatz[];
  readonly freigaben: readonly Dublettenfreigabe[];
  /** Wie viele Zeilen aus einer Datei noch auf das Verbuchen warten. */
  readonly entwuerfe: number;
}

interface Verdachtspaar {
  readonly a: IstBuchung;
  readonly b: IstBuchung;
  readonly urteil: Dublettenverdacht["urteil"];
}

/** Was zu erledigen ist, noch ohne Namen. */
export interface Aufgaben {
  readonly ansehen: readonly IstBuchung[];
  readonly doppelte: readonly Verdachtspaar[];
  readonly anzahl: number;
}

export function aufgabenAus(e: Aufgabenbestand): Aufgaben {
  const ansehen = e.buchungen.filter((b) => b.zuPruefen).reverse().sort((a, b) => b.datum.localeCompare(a.datum));
  const doppelte = verdachtspaare(e);
  return { ansehen, doppelte, anzahl: ansehen.length + doppelte.length + e.entwuerfe };
}

/** Der Verdacht steht an beiden Seiten; zu erledigen ist er einmal. */
function verdachtspaare(e: Omit<Aufgabenbestand, "entwuerfe">): Verdachtspaar[] {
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
  readonly laufRepo: ImportLaufRepository;
  readonly freigabeRepo: DublettenfreigabeRepository;
  readonly kontoRepo: ZahlungskontoRepository;
  readonly kategorieRepo: KategorieRepository;
}

/** Alles, was zu erledigen ist; `seite` blättert nur in den Buchungen. */
export async function aufgabenLaden(deps: AufgabenDeps, seite: Seitenwahl): Promise<Aufgabensicht> {
  seitePruefen(seite, AUFGABENSEITE_HOECHSTENS);
  const [buchungen, umsaetze, freigaben, entwuerfe, konten, kategorien] = await Promise.all([
    deps.ledger.alle(),
    deps.umsatzRepo.alle(),
    deps.freigabeRepo.alle(),
    inboxzeilen(deps).then((z) => z.length),
    deps.kontoRepo.alle(),
    deps.kategorieRepo.alle(),
  ]);
  const aufgaben = aufgabenAus({ buchungen, umsaetze, freigaben, entwuerfe });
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
    entwuerfe,
    buchungen: {
      treffer: aufgaben.ansehen.length,
      ab: seite.ab,
      zeilen: aufgaben.ansehen.slice(seite.ab, seite.ab + seite.anzahl).map(zeile),
    },
    doppelte: {
      treffer: aufgaben.doppelte.length,
      paare: aufgaben.doppelte.slice(0, DOPPELTE_HOECHSTENS).map(({ a, b, urteil }) => ({
        urteil,
        zeilen: [doppelteZeile(a), doppelteZeile(b)] as const,
      })),
    },
  };
}
