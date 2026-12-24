// Was eine Datei brachte und noch nicht verbucht ist, für „Zu erledigen" in der neuen
// Oberfläche. Auswahl, Zählung und Dublettenverdacht sind die der Inbox (`inboxsicht.ts`);
// hier wird die Antwort auf das gekürzt, was eine Zeile zeigt, und geschrieben wird mit
// Kennungen (oder dem Filter) statt mit ganzen Belegen: die Seite kann seit Minuten offen sein,
// und ein zurückgeschickter Beleg legte seinen alten Stand über einen inzwischen verbuchten.

import { FachlicherFehler, type Cent } from "../core";
import { kategorisieren, umsaetzeVerwerfen, zurueckholen, type Umsatz } from "./import";
import { gefiltert, inboxLaden, inboxzeilen, inboxauswahl, laesstSichWeglegen, type Inboxfilter, type InboxDeps } from "./inboxsicht";
import type { KategorieRepository, ZahlungskontoRepository } from "./ports";
import { seitePruefen, type Seitenwahl } from "./seitenwahl";

/** So viele Zeilen gibt eine Seite höchstens her; so bleibt die Antwort unter der Grenze. */
export const ENTWURFSSEITE_HOECHSTENS = 20;

/** Der Verwendungszweck steht klein unter dem Namen; mehr sieht dort niemand. */
const ZWECK_ZEICHEN = 80;

export interface Entwurfszeile {
  readonly id: string;
  readonly name: string;
  readonly zweck: string;
  readonly datum: string;
  readonly betrag: Cent;
  readonly kontoName: string;
  /** Eine Umbuchung laut Datei: sie braucht keine Kategorie. */
  readonly umbuchung?: true;
  readonly kategorieId?: string;
  readonly kategorie?: string;
  /** Sie kann gebucht werden: sie trägt eine Kategorie oder ist eine Umbuchung. */
  readonly fertig: boolean;
  /** Auch die Bank hat sie gemeldet; dann lässt sie sich nicht weglegen. */
  readonly vonDerBank?: true;
  readonly verdacht?: {
    readonly sicher: boolean;
    /** Der Tag der anderen Zeile: daran findet man sie wieder. */
    readonly datum: string;
    /** Was mit der anderen Zeile ist. */
    readonly stand?: Umsatz["status"];
    /** Nur, wenn sie auf einem anderen Konto liegt. */
    readonly konto?: string;
  };
}

export interface Entwurfsseite {
  readonly zeilen: readonly Entwurfszeile[];
  /** Was zum Filter passt, über alle Seiten. */
  readonly treffer: number;
  readonly trefferOhneKategorie: number;
  /** Alles, ohne Filter: was noch eine Kategorie braucht, und was sich verbuchen lässt. */
  readonly offen: number;
  readonly fertig: number;
  readonly weggelegt: number;
  /** Wie viele sich weglegen lassen: vom Gefundenen, und von allem ohne Kategorie. */
  readonly weglegbar: { readonly treffer: number; readonly offen: number };
  /** Die Konten mit offenen Zeilen, zum Filtern. */
  readonly konten: readonly { readonly id: string; readonly name: string }[];
}

export interface EntwurfDeps extends InboxDeps {
  readonly kontoRepo: ZahlungskontoRepository;
  readonly kategorieRepo: KategorieRepository;
}

export async function entwuerfeLaden(deps: EntwurfDeps, filter: Inboxfilter, seite: Seitenwahl): Promise<Entwurfsseite> {
  seitePruefen(seite, ENTWURFSSEITE_HOECHSTENS);
  const [inbox, offene, konten, kategorien] = await Promise.all([
    inboxLaden(deps, filter, seite),
    inboxzeilen(deps),
    deps.kontoRepo.alle(),
    deps.kategorieRepo.alle(),
  ]);
  const kontoNamen = new Map(konten.map((k) => [k.id, k.bezeichnung]));
  const kategorieNamen = new Map(kategorien.map((k) => [k.id, k.name]));
  const mitZeilen = new Set(offene.map((u) => u.zahlungskontoId));
  return {
    treffer: inbox.treffer,
    trefferOhneKategorie: inbox.trefferOhneKategorie,
    offen: inbox.offen,
    fertig: inbox.fertig,
    weggelegt: inbox.weggelegt,
    weglegbar: {
      treffer: gefiltert(offene, filter).filter(laesstSichWeglegen).length,
      offen: offene.filter((u) => !u.vorschlag && laesstSichWeglegen(u)).length,
    },
    konten: konten.filter((k) => mitZeilen.has(k.id)).map((k) => ({ id: k.id, name: k.bezeichnung })),
    zeilen: inbox.zeilen.map(({ umsatz: u, verdacht: v }): Entwurfszeile => {
      const kategorieId = u.vorschlag?.kategorieId;
      const kategorie = kategorieId ? kategorieNamen.get(kategorieId) : undefined;
      return {
        id: u.id,
        name: u.gegenpartei,
        zweck: u.verwendungszweck.slice(0, ZWECK_ZEICHEN),
        datum: u.buchungstag,
        betrag: u.betrag,
        kontoName: kontoNamen.get(u.zahlungskontoId) ?? "",
        ...(u.vorschlag?.quelle === "umbuchung" ? { umbuchung: true as const } : {}),
        ...(kategorieId ? { kategorieId } : {}),
        ...(kategorie ? { kategorie } : {}),
        fertig: !!u.vorschlag,
        ...(laesstSichWeglegen(u) ? {} : { vonDerBank: true as const }),
        ...(v
          ? {
              verdacht: {
                sicher: v.urteil === "identisch",
                datum: v.zwillingDatum,
                ...(v.zwillingStatus ? { stand: v.zwillingStatus } : {}),
                ...(v.zwillingKontoId !== u.zahlungskontoId ? { konto: kontoNamen.get(v.zwillingKontoId) ?? "" } : {}),
              },
            }
          : {}),
      };
    }),
  };
}

/** Welche Zeilen gemeint sind: genannte, oder alles, was zum Filter passt. */
export type Entwurfsauswahl = { readonly ids: readonly string[] } | { readonly filter: Inboxfilter };

/** Die gemeinten Zeilen, soweit sie noch offen sind: ein anderes Gerät kann schneller gewesen sein. */
export async function entwuerfeAuswaehlen(deps: InboxDeps, auswahl: Entwurfsauswahl): Promise<Umsatz[]> {
  if ("filter" in auswahl) return inboxauswahl(deps, auswahl.filter);
  if (!Array.isArray(auswahl.ids) || auswahl.ids.some((id) => typeof id !== "string")) throw new Error("Ungültige Liste von Zeilen");
  const gemeint = new Set(auswahl.ids);
  return (await inboxzeilen(deps)).filter((u) => gemeint.has(u.id));
}

/**
 * Setzt die Kategorie (`null`: keine). Umbuchungen bleiben aussen vor, wie beim Sammelweg der
 * alten Inbox (`umsaetzeKategorisieren`): ihre Einordnung kommt aus der Datei. Zurück kommen die
 * geschriebenen Zeilen, damit sie im selben Zug verbucht werden können.
 */
export async function entwuerfeZuordnen(
  deps: InboxDeps & Pick<EntwurfDeps, "kategorieRepo">,
  auswahl: Entwurfsauswahl,
  kategorieId: string | null,
): Promise<Umsatz[]> {
  const kategorie = kategorieId === null ? undefined : (await deps.kategorieRepo.alle()).find((k) => k.id === kategorieId);
  if (kategorieId !== null && !kategorie) throw new FachlicherFehler("kategorie.waehlen");
  const neu = (await entwuerfeAuswaehlen(deps, auswahl))
    .filter((u) => u.vorschlag?.quelle !== "umbuchung")
    .map((u): Umsatz =>
      kategorie ? kategorisieren(u, { kategorieId: kategorie.id, charakter: kategorie.defaultCharakter, quelle: "manuell" }) : { ...u, vorschlag: undefined },
    );
  for (const u of neu) await deps.umsatzRepo.speichern(u);
  return neu;
}

/**
 * Legt die gemeinten Zeilen weg. Was auch die Bank gemeldet hat, bleibt: genannt ist es ein Fehler,
 * von einer Suche gefunden wird es übergangen, und die Seite nennt vorher die Zahl ohne sie.
 */
export async function entwuerfeWeglegen(deps: InboxDeps, auswahl: Entwurfsauswahl): Promise<number> {
  const zeilen = await entwuerfeAuswaehlen(deps, auswahl);
  if ("ids" in auswahl && !zeilen.every(laesstSichWeglegen)) throw new FachlicherFehler("import.umsatz.bankBleibt");
  return umsaetzeVerwerfen(deps.umsatzRepo, zeilen.filter(laesstSichWeglegen));
}

/** Holt eine weggelegte Zeile zurück; ist sie schon wieder offen, gibt es nichts zu tun. */
export async function entwurfZurueckholen(deps: InboxDeps, id: string): Promise<void> {
  const u = (await deps.umsatzRepo.alle()).find((x) => x.id === id);
  if (!u) throw new FachlicherFehler("import.umsatz.nichtWeggelegt", { status: "" });
  if (u.status !== "neu") await deps.umsatzRepo.speichern(zurueckholen(u));
}
