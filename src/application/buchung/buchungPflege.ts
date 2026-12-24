// Eine Buchung ändern, wie es die neue Oberfläche tut: hinein kommen Kennung und Änderung,
// gelesen wird der frische Stand, und was nicht genannt ist, bleibt.
//
// Die Regeln stehen in den Use-Cases, die auch die alte Maske ruft (`buchungErfassen`,
// `buchungSplitten`, `umbuchungAusBuchung`, `buchungshistorie`). Hier kommt dazu, was dort nur die
// Maske hielt: dass Tag und Betrag auf einem Konto an der Bank feststehen, dass der Beleg mit
// umzieht, und welchen Weg eine Zeile beim Löschen nimmt. Eine Regel, die nur ein Bildschirm
// kennt, gilt für den nächsten nicht.

import { FachlicherFehler, istGeteilt, type Cent, type IstBuchung } from "../../core";
import { ABRUF_QUELLEN, zuruecksetzen } from "../import";
import { bankzeileVerwerfen } from "../import/bankzeileVerwerfen";
import type {
  BelegeNachBuchung,
  BuchungenNachId,
  JournalRepository,
  KategorieRepository,
  LaeufeNachId,
  LedgerPort,
  UmsatzRepository,
  ZahlungskontoRepository,
} from "../ports";
import { belegZuBuchung } from "./belegZuBuchung";
import { buchungBearbeiten, buchungLoeschen } from "./buchungErfassen";
import { buchungZuruecksetzen } from "./buchungshistorie";
import { buchungSplitten, splitAufheben, type AufteilungEingabe } from "./buchungSplitten";
import { buchungenPaaren, gegenbeinErzeugen, paarungLoesen, umbuchungsBeinBearbeiten } from "./umbuchungAusBuchung";
import { umbuchungLoeschen } from "./umbuchungErfassen";

type Ledger = LedgerPort & BuchungenNachId;
type Belege = UmsatzRepository & BelegeNachBuchung;

async function holen(ledger: BuchungenNachId, id: string): Promise<IstBuchung> {
  // Kommt im Server-Betrieb von aussen.
  if (typeof id !== "string") throw new Error("Ungültige Buchung");
  const [b] = await ledger.nachIds([id]);
  if (!b) throw new FachlicherFehler("buchung.fehlt", { id });
  return b;
}

/** Was sich ändern soll; was fehlt, bleibt. */
export interface Buchungsaenderung {
  readonly datum?: string;
  /** Vorzeichenbehaftet: negativ ist abgeflossen. */
  readonly betrag?: Cent;
  readonly kontoId?: string;
  /** `null`: ausdrücklich keine. */
  readonly kategorieId?: string | null;
  /** Leer nimmt sie weg. */
  readonly notiz?: string;
}

export interface BuchungAendernDeps {
  readonly ledger: Ledger;
  readonly umsatzRepo: Belege;
  readonly kategorieRepo: KategorieRepository;
  readonly kontoRepo: ZahlungskontoRepository;
  /** Konten an einer Bank: dort sind Tag und Betrag Tatsachen. */
  readonly onlineKonten: () => Promise<ReadonlySet<string>>;
}

export async function buchungAendern(deps: BuchungAendernDeps, id: string, a: Buchungsaenderung): Promise<void> {
  const b = await holen(deps.ledger, id);
  const datum = a.datum ?? b.datum;
  const betrag = a.betrag ?? b.betrag;
  const kontoId = a.kontoId ?? b.kontoId;
  const kategorieId = a.kategorieId === undefined ? b.kategorieId : (a.kategorieId ?? undefined);
  const notiz = a.notiz ?? b.notiz;
  const wechselt = { betrag: betrag !== b.betrag, konto: kontoId !== b.kontoId, kategorie: kategorieId !== b.kategorieId };

  if (wechselt.betrag || datum !== b.datum) {
    const online = await deps.onlineKonten();
    if (online.has(b.kontoId) || online.has(kontoId)) throw new FachlicherFehler("buchung.vonDerBank");
  }
  if (b.transferId) {
    if (wechselt.konto) throw new FachlicherFehler("konten.kontoWechselGepaart");
    if (wechselt.kategorie) throw new FachlicherFehler("kategorie.umbuchung");
    if (wechselt.betrag) throw new FachlicherFehler("umbuchung.betragFest");
    await umbuchungsBeinBearbeiten(deps.ledger, b, { datum, notiz });
    return;
  }
  // Die Teile müssen den Betrag genau treffen, und eine Kategorie daneben wäre eine zweite Wahrheit.
  if (istGeteilt(b) && (wechselt.betrag || wechselt.kategorie)) throw new FachlicherFehler("split.erstAufheben");
  if (wechselt.konto && !(await deps.kontoRepo.alle()).some((k) => k.id === kontoId)) throw new FachlicherFehler("konto.fehlt");

  const charakter = await charakterNach(deps.kategorieRepo, b, betrag, kategorieId);
  // Wer sagt, wofür eine Zahlung war, hat sie angesehen (wie `kategorieSetzen`).
  const original = wechselt.kategorie ? { ...b, zuPruefen: undefined } : b;
  await buchungBearbeiten(deps.ledger, original, { datum, betrag, kontoId, notiz, kategorieId, charakter });
  // Das Konto am Beleg war die Vermutung des Imports. Bliebe es stehen, vergliche die Suche nach
  // Doppelten weiter mit dem alten Konto.
  if (wechselt.konto) {
    const beleg = belegZuBuchung(await deps.umsatzRepo.zuBuchungen([id])).get(id);
    if (beleg && beleg.zahlungskontoId !== kontoId) await deps.umsatzRepo.speichern({ ...beleg, zahlungskontoId: kontoId });
  }
}

/**
 * Er folgt der Kategorie; eine Umschichtung kommt aus der Umbuchung und bleibt. Ohne Kategorie
 * folgt er der Richtung, wie beim Import, und nur, wenn die sich ändert.
 */
async function charakterNach(kategorieRepo: KategorieRepository, b: IstBuchung, betrag: Cent, kategorieId: string | undefined): Promise<IstBuchung["charakter"]> {
  if (kategorieId && kategorieId !== b.kategorieId) {
    const kategorie = (await kategorieRepo.alle()).find((k) => k.id === kategorieId);
    if (!kategorie) throw new FachlicherFehler("kategorie.unbekannt");
    return b.charakter === "Umschichtung" ? b.charakter : kategorie.defaultCharakter;
  }
  if (b.charakter !== "Umschichtung" && !kategorieId && betrag < 0 !== b.betrag < 0) return betrag < 0 ? "Aufwand" : "Ertrag";
  return b.charakter;
}

/** Teilt auf mehrere Kategorien auf; eine schon aufgeteilte bekommt die neuen Teile. */
export async function buchungAufteilen(ledger: Ledger, id: string, teile: readonly AufteilungEingabe[]): Promise<void> {
  if (!Array.isArray(teile)) throw new Error("Ungültige Teile");
  await buchungSplitten(ledger, await holen(ledger, id), teile);
}

export async function buchungsaufteilungAufheben(ledger: Ledger, id: string): Promise<void> {
  const b = await holen(ledger, id);
  if (istGeteilt(b)) await splitAufheben(ledger, b);
}

/** Die andere Seite einer Umbuchung: eine Buchung, die es schon gibt, oder ein Konto, auf dem sie entsteht. */
export type Gegenseite = { readonly buchungId: string } | { readonly kontoId: string };

export async function buchungUmbuchen(
  deps: { readonly ledger: Ledger; readonly onlineKonten: () => Promise<ReadonlySet<string>> },
  id: string,
  mit: Gegenseite,
): Promise<void> {
  const b = await holen(deps.ledger, id);
  const andere = "buchungId" in mit ? await holen(deps.ledger, mit.buchungId) : null;
  // Teile, die an einer Umbuchung stehen blieben, zählten weiter in ihre Kategorien.
  if (istGeteilt(b) || (andere && istGeteilt(andere))) throw new FachlicherFehler("split.erstAufheben");
  if (andere) await buchungenPaaren(deps.ledger, b, andere);
  else if ("kontoId" in mit) await gegenbeinErzeugen(deps.ledger, b, mit.kontoId, await deps.onlineKonten());
}

/** Beide Buchungen bleiben und stehen danach einzeln da. */
export async function umbuchungLoesen(ledger: Ledger, id: string): Promise<void> {
  const b = await holen(ledger, id);
  if (b.transferId) await paarungLoesen(ledger, b.transferId);
}

/**
 * Nimmt eine Buchung weg, auf dem Weg ihrer Herkunft: was die Bank geliefert hat, wird verworfen,
 * sonst holte es der nächste Abruf zurück; eine Umbuchung geht mit beiden Seiten; was aus einer
 * Datei kam, steht danach wieder im Eingang.
 *
 * `nurDiese`: eine von zwei gleichen. Dann bleibt die andere Seite einer Umbuchung stehen, über
 * sie hat niemand etwas gesagt.
 */
export async function buchungEntfernen(
  deps: { readonly ledger: Ledger; readonly umsatzRepo: Belege; readonly laufRepo: LaeufeNachId },
  id: string,
  nurDiese = false,
): Promise<void> {
  const b = await holen(deps.ledger, id);
  if (await kamVonDerBank(deps, id)) {
    await bankzeileVerwerfen(deps, id);
    return;
  }
  const paar = nurDiese ? undefined : b.transferId;
  const weg = paar ? (await deps.ledger.alle()).filter((x) => x.transferId === paar).map((x) => x.id) : [id];
  const belege = belegZuBuchung(await deps.umsatzRepo.zuBuchungen(weg));
  if (paar) await umbuchungLoeschen(deps.ledger, paar);
  else await buchungLoeschen(deps.ledger, id);
  for (const u of belege.values()) await deps.umsatzRepo.speichern(zuruecksetzen(u));
}

/** Dieselbe Frage wie im Kontoauszug: stammt ein Beleg von ihr aus einem Abruf? */
export async function kamVonDerBank(deps: { readonly umsatzRepo: BelegeNachBuchung; readonly laufRepo: LaeufeNachId }, id: string): Promise<boolean> {
  const belege = await deps.umsatzRepo.zuBuchungen([id]);
  if (belege.length === 0) return false;
  return (await deps.laufRepo.nachIds(belege.map((u) => u.laufId))).some((l) => ABRUF_QUELLEN.has(l.quelle));
}

/** Zurück auf den Stand, in dem sie entstanden ist. */
export async function buchungsaenderungenZuruecknehmen(ledger: Ledger, journal: JournalRepository, id: string): Promise<void> {
  await buchungZuruecksetzen(ledger, journal, await holen(ledger, id));
}
