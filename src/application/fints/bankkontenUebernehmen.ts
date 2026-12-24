// Nach dem Anmelden: was mit den Konten geschieht, die die Bank meldet. In der alten
// Oberfläche steht dieser Ablauf im Dialog (`KontoAnlegenModal`), samt der Frage, welches
// Konto schon dasselbe ist.
//
// **Erst alles prüfen, dann schreiben**: scheiterte das zweite von drei Konten an einer
// Angabe, stünde das erste schon da, und ein zweiter Versuch legte es noch einmal an.
//
// **Der Kontostand der Bank wird NICHT als Anfangsbestand übernommen.** Der Stand ist
// Anfangsbestand plus Buchungen; wer den heutigen Saldo einträgt und danach die letzten
// Monate holt, zählt sie doppelt. Den Stand meldet der erste Abruf, abgeglichen wird danach.

import { FachlicherFehler, ibanGueltig, istAktiv, KONTOKLASSEN, normalisiereIban, type Kontoklasse } from "../../core";
import { letzterBelegtagLaden } from "../import/letzterBelegtag";
import { kontoAnlegen } from "../konten/kontoAnlegen";
import { typAusName } from "../konten/typAusName";
import type { UmsatzRepository, ZahlungskontoRepository } from "../ports";
import type { BankzugangRepository, Formatwahl, KontozuordnungRepository } from "./bankzugangPort";

/** Ein Konto, wie die Bank es meldet; mehr braucht die Zuordnung nicht. */
export interface GemeldetesKonto {
  readonly schluessel: string;
  readonly iban?: string;
}

export interface Bankkontenwahl {
  /** Geführte Konten, die noch an keiner Bank hängen. */
  readonly konten: readonly { readonly id: string; readonly name: string }[];
  /** Schlüssel der Bank → unser Konto mit derselben IBAN. */
  readonly vorschlag: Readonly<Record<string, string>>;
  /** Schlüssel der Bank → Name des Kontos, mit dem es schon verbunden ist. */
  readonly verbunden: Readonly<Record<string, string>>;
}

export interface BankkontenDeps {
  readonly zugangRepo: BankzugangRepository;
  readonly zuordnungRepo: KontozuordnungRepository;
  readonly kontoRepo: ZahlungskontoRepository;
}

/**
 * Was zur Wahl steht. Ein stillgelegtes Konto nie: es bekäme über den Abruf neue Buchungen,
 * während es überall sonst als beendet gilt.
 */
export async function bankkontenwahlLaden(
  deps: Omit<BankkontenDeps, "zugangRepo">,
  zugangId: string,
  gemeldet: readonly GemeldetesKonto[],
): Promise<Bankkontenwahl> {
  if (!Array.isArray(gemeldet)) throw new Error("Ungültige Liste von Konten");
  const [zuordnungen, alle] = await Promise.all([deps.zuordnungRepo.alle(), deps.kontoRepo.alle()]);
  const vergeben = new Set(zuordnungen.map((z) => z.zahlungskontoId));
  const frei = alle.filter((k) => istAktiv(k) && !vergeben.has(k.id));
  const vorschlag: Record<string, string> = {};
  const verbunden: Record<string, string> = {};
  for (const g of gemeldet) {
    const z = zuordnungen.find((x) => x.zugangId === zugangId && x.schluessel === g.schluessel);
    if (z) {
      verbunden[g.schluessel] = alle.find((k) => k.id === z.zahlungskontoId)?.bezeichnung ?? "";
      continue;
    }
    const iban = g.iban && normalisiereIban(g.iban);
    const treffer = iban ? frei.find((k) => k.iban && normalisiereIban(k.iban) === iban) : undefined;
    // Zwei Konten der Bank dürfen nicht auf dasselbe zeigen.
    if (treffer && !Object.values(vorschlag).includes(treffer.id)) vorschlag[g.schluessel] = treffer.id;
  }
  return { konten: frei.map((k) => ({ id: k.id, name: k.bezeichnung })), vorschlag, verbunden };
}

/** Ein Konto der Bank übernehmen: mit einem vorhandenen verbinden (`kontoId`) oder neu anlegen. */
export interface Bankkontouebernahme {
  readonly schluessel: string;
  readonly kontoId?: string;
  readonly neu?: { readonly name: string; readonly klasse: Kontoklasse; readonly iban?: string };
}

/** Übernimmt sie alle und liefert die Kennungen unserer Konten, in derselben Reihenfolge. */
export async function bankkontenUebernehmen(
  deps: BankkontenDeps & { readonly umsatzRepo: UmsatzRepository },
  zugangId: string,
  uebernahmen: readonly Bankkontouebernahme[],
): Promise<string[]> {
  if (!Array.isArray(uebernahmen)) throw new Error("Ungültige Übernahme");
  if (!(await deps.zugangRepo.alle()).some((z) => z.id === zugangId)) throw new FachlicherFehler("bankzugang.unbekannt");
  const wahl = await bankkontenwahlLaden(deps, zugangId, uebernahmen);
  const ziele = new Set<string>();
  const gesehen = new Set<string>();
  for (const u of uebernahmen) {
    if (typeof u.schluessel !== "string" || !u.schluessel || gesehen.has(u.schluessel) || u.schluessel in wahl.verbunden) {
      throw new FachlicherFehler("bankzugang.schonVerbunden");
    }
    gesehen.add(u.schluessel);
    if (u.kontoId !== undefined) {
      if (!wahl.konten.some((k) => k.id === u.kontoId) || ziele.has(u.kontoId)) throw new FachlicherFehler("bankzugang.kontoVergeben");
      ziele.add(u.kontoId);
    } else {
      if (!u.neu?.name?.trim()) throw new FachlicherFehler("bezeichnung.fehlt");
      if (!KONTOKLASSEN.includes(u.neu.klasse)) throw new FachlicherFehler("konto.wofuerFehlt");
      if (u.neu.iban && !ibanGueltig(u.neu.iban)) throw new FachlicherFehler("iban.ungueltig");
    }
  }
  const kontoIds: string[] = [];
  for (const { schluessel, kontoId, neu } of uebernahmen) {
    const id = kontoId ?? (await kontoAnlegen(deps.kontoRepo, { bezeichnung: neu!.name, typ: typAusName(neu!.name), klasse: neu!.klasse, iban: neu!.iban })).id;
    // Trägt das Konto schon Buchungen aus einer Datei, beginnt der erste Abruf an ihrem letzten
    // Tag: sonst holte er Monate, die längst da sind, und jede Zeile wäre ein Dublettenverdacht.
    const letzterAbrufBis = kontoId ? await letzterBelegtagLaden(deps.umsatzRepo, id) : undefined;
    await deps.zuordnungRepo.speichern({ zugangId, schluessel, zahlungskontoId: id, ...(letzterAbrufBis ? { letzterAbrufBis } : {}) });
    kontoIds.push(id);
  }
  return kontoIds;
}

const FORMATE: readonly Formatwahl[] = ["automatisch", "CAMT", "MT940"];

/** Das Umsatzformat eines Kontos festlegen. Mit Kennung und Wert: der Stand des Abrufs bleibt. */
export async function umsatzformatSetzen(repo: KontozuordnungRepository, zugangId: string, schluessel: string, formatwahl: Formatwahl): Promise<void> {
  if (!FORMATE.includes(formatwahl)) throw new Error("Unbekanntes Umsatzformat");
  const z = (await repo.nachZugang(zugangId)).find((x) => x.schluessel === schluessel);
  if (!z) throw new FachlicherFehler("bankzugang.unbekannt");
  await repo.speichern({ ...z, formatwahl });
}
