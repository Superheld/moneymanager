// Was man mit EINER Buchung tun kann, und was dafür zur Wahl steht — das Blatt der neuen
// Oberfläche fragt es erst, wenn jemand ändern will oder „Mehr“ aufklappt.
//
// Gerechnet wird in `buchungsdetailLaden`; hier steht nur der
// Zuschnitt: Kennung und Name statt ganzer Konten, Verträge und Belege, und ohne den
// Kategorienbaum (`kategorienliste`).
//
// **Liegt direkt in `src/application/`**, weil Verträge und Rücklagen über der Buchung liegen.

import { FachlicherFehler, istAktiv, unterschiede, waehlbareKonten, type Cent, type IstBuchung, type Journalart, type Vergleichsfeld } from "../core";
import { ABRUF_QUELLEN, hatBankbeleg } from "./import";
import { zeilenname } from "./buchung/buchungszeile";
import { historieLaden, type Rueckwegstand } from "./buchung/buchungshistorie";
import { buchungsdetailLaden, type BuchungsdetailDeps } from "./buchungsdetail";
import type { Buchungseinordnung } from "./einordnungssicht";
import type { BuchungenNachId, JournalRepository, KategorieRepository, ZahlungskontoRepository } from "./ports";
import type { Ruecklagenwahl } from "./ruecklagen/ruecklageZuordnen";

export interface Benannt {
  readonly id: string;
  readonly name: string;
}

export interface Buchungsbearbeitung {
  readonly id: string;
  readonly datum: string;
  readonly betrag: Cent;
  readonly kontoId: string;
  readonly kategorieId?: string;
  /** Die eigene Bezeichnung; ohne sie steht `sonst` da. */
  readonly notiz?: string;
  /** Wie die Buchung ohne eigene Bezeichnung heisst: Empfänger, sonst Verwendungszweck. */
  readonly sonst: string;
  readonly ansehen?: true;
  /** Die Konten zur Wahl. `anDerBank`: dort stehen Tag und Betrag fest. */
  readonly konten: readonly (Benannt & { readonly anDerBank?: true })[];
  /** Nur bei einer aufgeteilten Buchung; die Beträge tragen das Vorzeichen der Buchung. */
  readonly teile?: readonly { readonly kategorieId: string; readonly betrag: Cent; readonly notiz?: string }[];
  /** Nur bei einer Umbuchung: ihre andere Seite. */
  readonly gegenbuchung?: Benannt & { readonly konto: string; /** Sie bleibt, auch wenn diese hier gelöscht wird. */ readonly vonDerBank?: true };
  /** Wo eine Gegenseite entstehen darf: nicht an der Bank, die meldet ihre selbst. */
  readonly gegenkonten: readonly Benannt[];
  /** Fehlt an der ankommenden Seite einer Umbuchung: ein Vertrag beschreibt, was abgeht. */
  readonly vertrag?: {
    readonly gewaehlt?: Benannt;
    /** Von Hand entschieden, auch „kein Vertrag"; sonst entscheidet die App. */
    readonly vonHand: boolean;
    readonly wahl: readonly Benannt[];
  };
  /** Je Teil, für den es eine Rücklage zu wählen gibt. */
  readonly ruecklagen: readonly (Ruecklagenwahl & { readonly kategorie: string })[];
  /** Jemand hat gesagt, dass sie nicht doppelt ist: zwischen diesen beiden Belegen. */
  readonly nichtDoppelt?: { readonly umsatzA: string; readonly umsatzB: string };
  /** Was in der Zeile stand, aus der sie entstanden ist. Fehlt bei einer Buchung von Hand. */
  readonly beleg?: { readonly empfaenger: string; readonly zweck: string; readonly am?: string; readonly datei?: string };
  /** Als was sie zählt und warum, je Teil einmal; dieselbe Einordnung, mit der die Übersicht rechnet. */
  readonly einordnung: readonly Buchungseinordnung[];
  /** Dann lässt sie sich nicht löschen, und Tag und Betrag stehen fest. */
  readonly vonDerBank: boolean;
  /** Nach dem Löschen steht wieder etwas im Eingang. */
  readonly zurueckInDenEingang: boolean;
}

/** `null`, wenn es die Buchung nicht (mehr) gibt. */
export async function buchungsbearbeitungLaden(deps: BuchungsdetailDeps, istId: string): Promise<Buchungsbearbeitung | null> {
  const d = await buchungsdetailLaden(deps, { istId });
  const b = d.buchung;
  if (!b) return null;
  const kategorieName = (id: string) => d.kategorien.find((k) => k.id === id)?.name ?? "";
  const kontoName = (id: string) => d.konten.find((k) => k.id === id)?.bezeichnung ?? "";
  const vonDerBank = !!d.beleg && hatBankbeleg(d.beleg);
  // Kam sie zuerst aus einer Datei und dann von der Bank, zählt hier der Abruf.
  const geholt = d.beleg?.belege?.find((x) => ABRUF_QUELLEN.has(x.quelle))?.zeitpunkt ?? d.lauf?.zeitpunkt;
  const gegen = d.gegenbuchung;
  const gegenBank = !!gegen && d.belege.some((u) => u.istbuchungId === gegen.id && hatBankbeleg(u));
  return {
    id: b.id,
    datum: b.datum,
    betrag: b.betrag,
    kontoId: b.kontoId,
    ...(b.kategorieId ? { kategorieId: b.kategorieId } : {}),
    ...(b.notiz ? { notiz: b.notiz } : {}),
    sonst: zeilenname({ ...b, notiz: undefined }, d.beleg),
    ...(b.zuPruefen ? { ansehen: true as const } : {}),
    konten: waehlbareKonten(d.konten, b.kontoId).map((k) => ({ id: k.id, name: k.bezeichnung, ...(d.onlineKonten.has(k.id) ? { anDerBank: true as const } : {}) })),
    ...(b.aufteilungen?.length ? { teile: b.aufteilungen.map((a) => ({ kategorieId: a.kategorieId, betrag: a.betrag, ...(a.notiz ? { notiz: a.notiz } : {}) })) } : {}),
    ...(gegen ? { gegenbuchung: { id: gegen.id, name: zeilenname(gegen, undefined), konto: kontoName(gegen.kontoId), ...(gegenBank ? { vonDerBank: true as const } : {}) } } : {}),
    gegenkonten: d.konten.filter((k) => k.id !== b.kontoId && istAktiv(k) && !d.onlineKonten.has(k.id)).map((k) => ({ id: k.id, name: k.bezeichnung })),
    ...(b.transferId && b.betrag > 0
      ? {}
      : {
          vertrag: {
            ...(d.vertrag ? { gewaehlt: { id: d.vertrag.id, name: d.vertrag.anbieter } } : {}),
            vonHand: d.zuordnung?.herkunft === "manuell",
            wahl: d.vertraege.map((v) => ({ id: v.id, name: v.anbieter })),
          },
        }),
    ruecklagen: d.ruecklagenwahl.map((w) => ({ ...w, kategorie: kategorieName(w.kategorieId) })),
    ...(d.freigabe ? { nichtDoppelt: { umsatzA: d.freigabe.umsatzA, umsatzB: d.freigabe.umsatzB } } : {}),
    ...(d.beleg
      ? {
          beleg: {
            empfaenger: d.beleg.gegenpartei ?? "",
            zweck: d.beleg.verwendungszweck ?? "",
            ...(geholt ? { am: geholt.slice(0, 10) } : {}),
            ...(!vonDerBank && d.lauf?.dateiname ? { datei: d.lauf.dateiname } : {}),
          },
        }
      : {}),
    einordnung: d.einordnung,
    vonDerBank,
    zurueckInDenEingang: !vonDerBank && (gegenBank ? !!d.beleg : d.belege.length > 0),
  };
}

/** Die Konten, auf denen man von Hand einträgt: geführte ohne Bankzugang. An der Bank meldet sie, was dort steht. */
export async function eintragskontenLaden(kontoRepo: ZahlungskontoRepository, onlineKonten: () => Promise<ReadonlySet<string>>): Promise<readonly Benannt[]> {
  const [konten, online] = await Promise.all([kontoRepo.alle(), onlineKonten()]);
  return konten.filter((k) => istAktiv(k) && !online.has(k.id)).map((k) => ({ id: k.id, name: k.bezeichnung }));
}

/** Die Felder, die jemandem etwas sagen: ohne die Herkunft der Kategorie und die Kennung des Paars. */
type Verlaufsfeld = Exclude<Vergleichsfeld, "kategorieHerkunft" | "transferId">;
const VERLAUFSFELDER: ReadonlySet<Vergleichsfeld> = new Set<Verlaufsfeld>(["datum", "betrag", "kontoId", "kategorieId", "charakter", "notiz", "aufteilungen", "gegenkontoId", "zuPruefen"]);
const istVerlaufsfeld = (f: Vergleichsfeld): f is Verlaufsfeld => VERLAUFSFELDER.has(f);

/** Der Stand einer Buchung zum Lesen: Namen statt Kennungen. */
export interface Buchungsstand {
  readonly datum: string;
  readonly betrag: Cent;
  readonly charakter: IstBuchung["charakter"];
  readonly kontoId: string;
  readonly kategorieId?: string;
  readonly gegenkontoId?: string;
  readonly notiz?: string;
  /** Wie viele Teile. */
  readonly aufteilungen: number;
  readonly zuPruefen: boolean;
}

export interface Buchungsverlauf {
  /** Jüngster zuerst. `felder`: was sich dabei geändert hat. */
  readonly eintraege: readonly { readonly id: string; readonly zeitpunkt: string; readonly art: Journalart; readonly felder: readonly Verlaufsfeld[] }[];
  /** Was heute anders ist als bei der Entstehung; fehlt ohne Unterschied. */
  readonly seitdem?: { readonly felder: readonly Verlaufsfeld[]; readonly damals: Buchungsstand; readonly heute: Buchungsstand };
  readonly rueckweg: Rueckwegstand;
}

export async function buchungsverlaufLaden(
  deps: { readonly ledger: BuchungenNachId; readonly journal: JournalRepository; readonly kontoRepo: ZahlungskontoRepository; readonly kategorieRepo: KategorieRepository },
  istId: string,
): Promise<Buchungsverlauf> {
  const [[buchung], konten, kategorien] = await Promise.all([deps.ledger.nachIds([istId]), deps.kontoRepo.alle(), deps.kategorieRepo.alle()]);
  if (!buchung) throw new FachlicherFehler("buchung.fehlt", { id: istId });
  const { eintraege, urzustand, abweichungen, rueckweg } = await historieLaden(deps.journal, buchung);
  const konto = (id?: string) => (id ? konten.find((k) => k.id === id)?.bezeichnung : undefined);
  const stand = (b: IstBuchung): Buchungsstand => ({
    datum: b.datum,
    betrag: b.betrag,
    charakter: b.charakter,
    kontoId: konto(b.kontoId) ?? "",
    kategorieId: b.kategorieId && kategorien.find((k) => k.id === b.kategorieId)?.name,
    gegenkontoId: konto(b.gegenkontoId),
    notiz: b.notiz,
    aufteilungen: b.aufteilungen?.length ?? 0,
    zuPruefen: !!b.zuPruefen,
  });
  const felder = abweichungen.filter(istVerlaufsfeld);
  return {
    eintraege: [...eintraege].reverse().map((e) => ({
      id: e.id,
      zeitpunkt: e.zeitpunkt,
      art: e.art,
      felder: e.vorher && e.nachher ? unterschiede(e.vorher, e.nachher).filter(istVerlaufsfeld) : [],
    })),
    ...(urzustand && felder.length > 0 ? { seitdem: { felder, damals: stand(urzustand), heute: stand(buchung) } } : {}),
    rueckweg,
  };
}
