// Woran die App die Buchungen EINES Vertrags erkennt: die Regel lesen und ändern, wie es die neue
// Oberfläche tut. Geändert wird nur, was genannt ist; `null` nimmt eine Grenze weg.
//
// Was eine Regel trifft, sagt `erkennungsprobe`, was die von Hand zugeordneten Buchungen
// gemeinsam haben, `merkmalsvorschlag` (`vertragssichten.ts`); beides rechnet unverändert dort.

import { FachlicherFehler, istAktiv, istCent, MERKMALSARTEN, type Cent, type Erkennungsmerkmal, type Vertragserkennung } from "../../core";
import type { VertragRepository, VertragserkennungRepository, ZahlungskontoRepository } from "../ports";

export interface Vertragsregel {
  readonly regel: Vertragserkennung;
  /** Die geführten Konten zur Wahl, und das eingetragene, auch wenn es stillgelegt ist. */
  readonly konten: readonly { readonly id: string; readonly name: string }[];
}

export interface VertragsregelDeps {
  readonly vertragRepo: VertragRepository;
  readonly erkennungRepo: VertragserkennungRepository;
  readonly kontoRepo: ZahlungskontoRepository;
}

const GRENZEN = ["betragVon", "betragBis", "gueltigAb", "gueltigBis", "kontoId", "monatVon", "monatBis", "tagVon", "tagBis"] as const;
type Grenze = (typeof GRENZEN)[number];

/** Nur was genannt ist, ändert sich; die Merkmale kommen als ganze Liste. */
export type Regelaenderung = { readonly merkmale?: readonly Erkennungsmerkmal[] } & { readonly [G in Grenze]?: NonNullable<Vertragserkennung[G]> | null };

async function regelLesen(deps: VertragsregelDeps, vertragId: string): Promise<Vertragserkennung> {
  const [vertraege, regeln] = await Promise.all([deps.vertragRepo.alle(), deps.erkennungRepo.alle()]);
  const v = vertraege.find((x) => x.id === vertragId);
  if (!v) throw new FachlicherFehler("vertrag.unbekannt");
  // Eine Umbuchung erkennt die App am Weg, am Betrag und am Tag.
  if (v.zahlung?.charakter === "Umschichtung") throw new Error("Eine Umbuchung hat keine Merkmale");
  return regeln.find((r) => r.vertragId === vertragId) ?? { vertragId, merkmale: [] };
}

export async function vertragsregelLaden(deps: VertragsregelDeps, vertragId: string): Promise<Vertragsregel> {
  const [regel, konten] = await Promise.all([regelLesen(deps, vertragId), deps.kontoRepo.alle()]);
  return { regel, konten: konten.filter((k) => istAktiv(k) || k.id === regel.kontoId).map((k) => ({ id: k.id, name: k.bezeichnung })) };
}

/** Die Regel mit der Änderung darin. Auch für die Probe vor dem Speichern: beide müssen dieselbe meinen. */
export function mitRegelaenderung(regel: Vertragserkennung, a: Regelaenderung): Vertragserkennung {
  const grenzen = Object.fromEntries(GRENZEN.filter((g) => a[g] !== undefined).map((g) => [g, a[g] ?? undefined]));
  const neu: Vertragserkennung = { ...regel, ...grenzen };
  if (a.merkmale === undefined) return neu;
  // Ein leeres Muster träfe nichts und stünde nur da.
  const merkmale = a.merkmale.map((m) => ({ art: m.art, muster: m.muster.trim(), ...(m.pflicht ? { pflicht: true } : {}) })).filter((m) => m.muster);
  return { ...neu, merkmale };
}

export async function vertragsregelAendern(deps: VertragsregelDeps, vertragId: string, a: Regelaenderung): Promise<void> {
  const neu = mitRegelaenderung(await regelLesen(deps, vertragId), a);
  pruefen(neu);
  if (a.kontoId && !(await deps.kontoRepo.alle()).some((k) => k.id === a.kontoId)) throw new FachlicherFehler("konto.waehlen");
  await deps.erkennungRepo.speichern(neu);
}

/** Alles hier kommt im Server-Betrieb von aussen. */
function pruefen(r: Vertragserkennung): void {
  if (r.merkmale.some((m) => !MERKMALSARTEN.includes(m.art))) throw new Error("Unbekannte Art eines Merkmals");
  const betrag = (c: Cent | undefined) => c === undefined || (istCent(c) && c >= 0);
  if (!betrag(r.betragVon) || !betrag(r.betragBis)) throw new FachlicherFehler("betrag.groesserNull");
  if (r.betragVon !== undefined && r.betragBis !== undefined && r.betragVon > r.betragBis) throw new FachlicherFehler("vertrag.spanneVerdreht");
  for (const d of [r.gueltigAb, r.gueltigBis]) if (d !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new FachlicherFehler("datum.ungueltig");
  const inGrenzen = (x: number | undefined, hoechstens: number) => x === undefined || (Number.isInteger(x) && x >= 1 && x <= hoechstens);
  if (![r.monatVon, r.monatBis].every((m) => inGrenzen(m, 12)) || ![r.tagVon, r.tagBis].every((t) => inGrenzen(t, 31))) throw new Error("Ungültiger Tag oder Monat");
  // Ein halbes Fenster gilt nicht (`core/vertraege/CLAUDE.md`); gespeichert sähe es aus, als gälte es.
  if ((r.monatVon === undefined) !== (r.monatBis === undefined) || (r.tagVon === undefined) !== (r.tagBis === undefined)) throw new FachlicherFehler("vertrag.fensterHalb");
}
