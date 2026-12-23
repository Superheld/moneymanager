// Die Bankzugänge in der neuen Oberfläche: was dort steht, und das Wenige, was man ändern kann.
//
// **Gelesen wird nur, was die Seite zeigt.** `bankzugaenge` trägt je Zugang die Bankparameter
// und das ganze Profil der Bank, dazu den Anmeldenamen; hier kommen nur Namen und Tage heraus.
//
// **Geändert wird mit Kennung und Änderung**, nie mit dem ganzen Zugang: ein Abruf schreibt
// währenddessen Bankparameter und Profil fort, und eine seit Minuten offene Seite legte den
// alten Stand darüber.

import { FachlicherFehler } from "../../core";
import type { Bankprofil, Bankzugang } from "./abrufPort";
import { abrufstandLaden, type AbrufstandDeps } from "./abrufstand";
import type { BankzugangRepository } from "./bankzugangPort";

export interface Tanwahl {
  readonly id: number;
  readonly name: string;
}

export interface Bankzugangszeile {
  readonly id: string;
  readonly name: string;
  /** Die Namen der Konten, die daran hängen. */
  readonly konten: readonly string[];
  /** Bis zu diesem Tag ist jedes geführte Konto abgerufen; fehlt, wenn eines noch nie. */
  readonly abgerufenBis?: string;
  /** Seit wann die Bank auf eine Freigabe wartet (ISO); nur am Server. */
  readonly freigabeNoetigSeit?: string;
  /** Ob der Server ihn von selbst abrufen kann (nur über FinTS), und ob er soll. */
  readonly kannTaeglich: boolean;
  readonly taeglich: boolean;
  /** Was die Bank anbietet; leer, solange noch niemand angemeldet war. */
  readonly tanVerfahren: readonly Tanwahl[];
  readonly tanGewaehlt?: number;
}

export interface Bankzugangsaenderung {
  readonly tanVerfahrenId?: number;
  readonly taeglicherAbruf?: boolean;
}

/** Ein unlesbares Profil heisst „nichts bekannt“: es ist eine Bequemlichkeit, kein Bestand. */
function profilVon(z: Bankzugang): Bankprofil | null {
  if (!z.profil) return null;
  try {
    const p = JSON.parse(z.profil) as Bankprofil;
    return Array.isArray(p?.tanVerfahren) ? p : null;
  } catch {
    return null;
  }
}

export async function bankzugangsseiteLaden(heute: string, deps: AbrufstandDeps): Promise<Bankzugangszeile[]> {
  const [zugaenge, zuordnungen, konten, stand] = await Promise.all([
    deps.zugangRepo.alle(),
    deps.zuordnungRepo.alle(),
    deps.kontoRepo.alle(),
    abrufstandLaden(heute, deps),
  ]);
  const namen = new Map(konten.map((k) => [k.id, k.bezeichnung]));
  return zugaenge.map((z) => {
    const s = stand.zugaenge.find((x) => x.zugangId === z.id);
    return {
      id: z.id,
      name: z.bezeichnung,
      konten: zuordnungen.filter((x) => x.zugangId === z.id).flatMap((x) => namen.get(x.zahlungskontoId) ?? []),
      ...(s?.letzterAbrufBis ? { abgerufenBis: s.letzterAbrufBis } : {}),
      ...(s?.freigabeNoetigSeit ? { freigabeNoetigSeit: s.freigabeNoetigSeit } : {}),
      kannTaeglich: z.art === "fints",
      taeglich: z.taeglicherAbruf === true,
      tanVerfahren: (profilVon(z)?.tanVerfahren ?? []).map((v) => ({ id: v.id, name: v.name })),
      ...(z.tanVerfahrenId !== undefined ? { tanGewaehlt: z.tanVerfahrenId } : {}),
    };
  });
}

export async function bankzugangAendern(repo: BankzugangRepository, id: string, a: Bankzugangsaenderung): Promise<void> {
  const z = (await repo.alle()).find((x) => x.id === id);
  if (!z) throw new FachlicherFehler("bankzugang.unbekannt");
  let neu = z;
  if (a.taeglicherAbruf !== undefined) neu = { ...neu, taeglicherAbruf: a.taeglicherAbruf === true };
  if (a.tanVerfahrenId !== undefined) {
    // Nur, was die Bank anbietet: mit einem anderen meldete sich niemand mehr an.
    const verfahren = profilVon(z)?.tanVerfahren.find((v) => v.id === a.tanVerfahrenId);
    if (!verfahren) throw new FachlicherFehler("bankzugang.tanUnbekannt");
    // Das gemerkte Gerät gehört zum Verfahren; am neuen kennt die Bank es womöglich nicht.
    const medium = z.tanMedium !== undefined && verfahren.medien?.includes(z.tanMedium) ? z.tanMedium : undefined;
    neu = { ...neu, tanVerfahrenId: verfahren.id, tanMedium: medium };
  }
  if (neu !== z) await repo.speichern(neu);
}
