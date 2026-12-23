// Einen Vertrag anlegen, ändern, beenden und behalten, wie es die neue Oberfläche tut.
//
// Zwei Unterschiede zu `vertragAnlegen`, das weiter die alte Maske bedient: beim Ändern kommen
// Kennung und Änderung herein, gelesen wird der frische Stand, und was nicht genannt ist,
// bleibt. Und beim Anlegen kommt nur, was im Formular steht: was die Buchungen über die Zahlung
// sagen (seit wann, die Gläubiger-ID, Betragsspanne und Fenster für die Erkennung), liest der
// Ort der Daten selbst nach.

import {
  ersteZahlungFuer,
  FachlicherFehler,
  istAktiv,
  istCent,
  parseIso,
  RHYTHMUS_MONATE,
  turnusSeitFuer,
  type Cent,
  type Charakter,
  type Rhythmus,
  type Vertrag,
  type Vertragszahlung,
} from "../../core";
import { spurenAus } from "../buchung/zahlungsspuren";
import { vorzeichenbehaftet } from "../buchung/vorzeichen";
import type { KategorieRepository, LedgerPort, UmsatzRepository, VertragRepository, ZahlungskontoRepository } from "../ports";
import { vertragAnlegen, type VertragZuordnungsDeps } from "./vertragAnlegen";
import { naechsteNach, vertragsspur, type Zahlungsart } from "./vertragsseiten";

const CHARAKTER: Readonly<Record<Zahlungsart, Charakter>> = { ausgabe: "Aufwand", einnahme: "Ertrag", umbuchung: "Umschichtung" };

/** Wie sich der Vertrag kündigen lässt. Monate als ganze Zahl; `null` leert. */
export interface Kuendigungsangaben {
  /** Der erste Tag des Vertrags: von ihm aus zählen die Monate. */
  readonly seit?: string;
  readonly mindestMonate?: number | null;
  readonly fristMonate?: number | null;
  readonly verlaengerungMonate?: number | null;
  readonly erinnern?: boolean;
}

export interface NeuerVertrag {
  readonly name: string;
  readonly art: Zahlungsart;
  /** Je Zahlung, ohne Vorzeichen. */
  readonly betrag: Cent;
  readonly rhythmus: Rhythmus;
  readonly naechste: string;
  readonly kontoId: string;
  /** Nur bei einer Umbuchung: das Konto, auf das das Geld geht. */
  readonly nachKontoId?: string;
  readonly kategorieId?: string;
  readonly kuendigung?: Kuendigungsangaben;
  /** Der angenommene Vorschlag (`Vertragsidee.schluessel`). */
  readonly vorschlag?: string;
}

/** Nur was genannt ist, ändert sich. */
export interface Vertragsaenderung {
  readonly name?: string;
  readonly betrag?: Cent;
  readonly rhythmus?: Rhythmus;
  /** Die nächste Zahlung; die davor bleiben im selben Abstand geplant. */
  readonly naechste?: string;
  readonly kontoId?: string;
  readonly nachKontoId?: string;
  /** `null`: ohne Kategorie. */
  readonly kategorieId?: string | null;
  /** Der letzte Tag des Vertrags; `null`: er läuft doch weiter. */
  readonly ende?: string | null;
  readonly kuendigung?: Kuendigungsangaben;
}

export interface VertragPflegeDeps {
  readonly vertragRepo: VertragRepository;
  readonly kontoRepo: ZahlungskontoRepository;
  readonly kategorieRepo: KategorieRepository;
}

/** Alles hier kommt im Server-Betrieb von aussen. */
function tagPruefen(iso: unknown, fehler: string): void {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new FachlicherFehler(fehler);
  try {
    parseIso(iso);
  } catch {
    throw new FachlicherFehler(fehler);
  }
}

function betragPruefen(betrag: Cent): void {
  if (!istCent(betrag) || betrag <= 0) throw new FachlicherFehler("betrag.groesserNull");
}

function turnusPruefen(rhythmus: Rhythmus): void {
  if (!Object.keys(RHYTHMUS_MONATE).includes(rhythmus)) throw new Error(`Ungültiger Turnus: ${String(rhythmus)}`);
}

function namePruefen(name: string): string {
  const sauber = String(name).trim();
  if (!sauber) throw new FachlicherFehler("name.fehlt");
  return sauber;
}

/** Länger läuft kein Vertrag; eine Null zu viel fiele sonst erst am Kündigungstermin auf. */
const MONATE_HOECHSTENS = 600;

function kuendigungPruefen(k: Kuendigungsangaben): void {
  if (k.seit !== undefined) tagPruefen(k.seit, "beginn.ungueltig");
  for (const m of [k.mindestMonate, k.fristMonate, k.verlaengerungMonate]) {
    if (m != null && (!Number.isInteger(m) || m < 0 || m > MONATE_HOECHSTENS)) throw new FachlicherFehler("vertrag.monate");
  }
}

/** Ein geführtes Konto, und bei einer Umbuchung zwei verschiedene. `bisher` darf stehen bleiben, auch stillgelegt. */
async function kontenPruefen(repo: ZahlungskontoRepository, gewaehlt: readonly (string | undefined)[], bisher: readonly (string | undefined)[] = []): Promise<void> {
  const konten = await repo.alle();
  for (const id of gewaehlt) {
    if (!id || (!bisher.includes(id) && !konten.some((k) => k.id === id && istAktiv(k)))) throw new FachlicherFehler("konto.waehlen");
  }
  if (new Set(gewaehlt).size !== gewaehlt.length) throw new FachlicherFehler("konten.verschieden");
}

async function kategoriePruefen(repo: KategorieRepository, id: string | null | undefined): Promise<void> {
  if (id && !(await repo.alle()).some((k) => k.id === id)) throw new FachlicherFehler("kategorie.waehlen");
}

export interface VertragErstellenDeps extends VertragPflegeDeps {
  readonly ledger: LedgerPort;
  readonly umsatzRepo: UmsatzRepository;
  readonly zuordnung: VertragZuordnungsDeps;
}

const gleicherName = (a: string, b: string) => a.trim().toLocaleLowerCase("de") === b.trim().toLocaleLowerCase("de");

/** Legt den Vertrag samt seiner Erkennung an; gibt seine Kennung zurück. */
export async function vertragErstellen(deps: VertragErstellenDeps, e: NeuerVertrag, heute: string): Promise<string> {
  const name = namePruefen(e.name);
  const charakter = CHARAKTER[e.art];
  if (!charakter) throw new Error(`Ungültige Art: ${String(e.art)}`);
  betragPruefen(e.betrag);
  turnusPruefen(e.rhythmus);
  tagPruefen(e.naechste, "datum.ungueltig");
  if (e.kuendigung) kuendigungPruefen(e.kuendigung);
  await kontenPruefen(deps.kontoRepo, e.art === "umbuchung" ? [e.kontoId, e.nachKontoId] : [e.kontoId]);
  await kategoriePruefen(deps.kategorieRepo, e.kategorieId);
  // Ein beendeter darf so heissen: wer zum selben Anbieter zurückgeht, hat einen zweiten Vertrag.
  if ((await deps.vertragRepo.alle()).some((v) => gleicherName(v.anbieter, name) && !(v.ende && v.ende < heute))) {
    throw new FachlicherFehler("vertrag.nameGibtEs");
  }

  const [buchungen, umsaetze] = await Promise.all([deps.ledger.alle(), deps.umsatzRepo.alle()]);
  const spur = e.art === "umbuchung" ? undefined : vertragsspur(spurenAus(buchungen, umsaetze), name, e.vorschlag, heute);
  const passt = spur?.art === e.art ? spur : undefined;
  // Liegt der nächste Termin im Takt der bisherigen Zahlungen, beginnt der Vertrag mit ihnen.
  const erste = passt && naechsteNach(passt, e.rhythmus, heute) === e.naechste ? passt.erste : e.naechste;
  const { vertrag } = await vertragAnlegen(
    deps.vertragRepo,
    {
      anbieter: name,
      beginn: e.kuendigung?.seit ?? (erste < heute ? erste : heute),
      ersteZahlung: erste,
      mindestlaufzeitMonate: e.kuendigung?.mindestMonate ?? undefined,
      kuendigungsfristMonate: e.kuendigung?.fristMonate ?? undefined,
      // „Automatisch" ohne Monate heisst: nichts eingetragen (`naechsterKuendigungstermin`).
      verlaengerung: "automatisch",
      verlaengerungMonate: e.kuendigung?.verlaengerungMonate ?? undefined,
      art: e.art === "umbuchung" ? "umbuchung" : e.kuendigung?.erinnern === false ? "dauervertrag" : "abo",
      betrag: e.betrag,
      rhythmus: e.rhythmus,
      charakter,
      kontoId: e.kontoId,
      gegenkontoId: e.nachKontoId,
      kategorieId: e.kategorieId,
      glaeubigerId: passt?.kandidat?.glaeubigerId,
      vorlage: passt?.kandidat?.vorlage,
    },
    deps.zuordnung,
  );
  return vertrag.id;
}

async function vertragLesen(repo: VertragRepository, id: string): Promise<Vertrag> {
  const v = (await repo.alle()).find((x) => x.id === id);
  if (!v) throw new FachlicherFehler("vertrag.unbekannt");
  return v;
}

/** `heute` ist der Tag, an dem ein anderer Turnus gilt (`turnusSeitFuer`); ein älteres Gerät schickt ihn nicht. */
export async function vertragAendern(deps: VertragPflegeDeps, vertragId: string, a: Vertragsaenderung, heute: string | undefined): Promise<void> {
  if (heute !== undefined) tagPruefen(heute, "datum.ungueltig");
  const v = await vertragLesen(deps.vertragRepo, vertragId);
  await kategoriePruefen(deps.kategorieRepo, a.kategorieId);
  const neu: Vertrag = {
    ...v,
    ...(a.name !== undefined ? { anbieter: namePruefen(a.name) } : {}),
    ...(a.kategorieId !== undefined ? { kategorieId: a.kategorieId ?? undefined } : {}),
    ...(a.ende !== undefined ? { ende: a.ende ?? undefined } : {}),
    ...(a.kuendigung ? kuendigungAus(a.kuendigung, v) : {}),
    zahlung: await zahlungAus(deps, v, a, heute),
  };
  if (neu.ende !== v.ende && neu.ende !== undefined) tagPruefen(neu.ende, "ende.ungueltig");
  if (neu.ende !== undefined && neu.ende < neu.beginn) throw new FachlicherFehler("ende.vorBeginn");
  await deps.vertragRepo.speichern(neu);
}

function kuendigungAus(k: Kuendigungsangaben, v: Vertrag): Partial<Vertrag> {
  kuendigungPruefen(k);
  return {
    ...(k.seit !== undefined ? { beginn: k.seit } : {}),
    ...(k.mindestMonate !== undefined ? { mindestlaufzeitMonate: k.mindestMonate ?? undefined } : {}),
    ...(k.fristMonate !== undefined ? { kuendigungsfristMonate: k.fristMonate ?? undefined } : {}),
    // Monate eintragen heisst: er verlängert sich. Leeren lässt die alte Angabe stehen, denn
    // „keine" ist etwas, das jemand gewählt hat, ein leeres Feld nicht.
    ...(k.verlaengerungMonate !== undefined
      ? { verlaengerungMonate: k.verlaengerungMonate ?? undefined, ...(k.verlaengerungMonate ? { verlaengerung: "automatisch" as const } : {}) }
      : {}),
    // Eine Umbuchung bleibt eine: an ihr hängt, dass sie am Weg erkannt wird.
    ...(k.erinnern !== undefined && v.art !== "umbuchung" ? { art: k.erinnern ? ("abo" as const) : ("dauervertrag" as const) } : {}),
  };
}

async function zahlungAus(deps: VertragPflegeDeps, v: Vertrag, a: Vertragsaenderung, heute: string | undefined): Promise<Vertragszahlung | undefined> {
  const { betrag, rhythmus, naechste, kontoId, nachKontoId } = a;
  if ([betrag, rhythmus, naechste, kontoId, nachKontoId].every((x) => x === undefined)) return v.zahlung;
  if (betrag !== undefined) betragPruefen(betrag);
  if (rhythmus !== undefined) turnusPruefen(rhythmus);
  if (naechste !== undefined) tagPruefen(naechste, "datum.ungueltig");
  const da = v.zahlung;
  const umbuchung = da?.charakter === "Umschichtung";
  if (kontoId !== undefined || nachKontoId !== undefined) {
    const konten = [kontoId ?? da?.kontoId, ...(umbuchung ? [nachKontoId ?? da?.gegenkontoId] : [])];
    await kontenPruefen(deps.kontoRepo, konten, [da?.kontoId, da?.gegenkontoId]);
  }
  if (!da) {
    // Altbestand: die Zahlung gibt es nur ganz.
    if (betrag === undefined) throw new FachlicherFehler("betrag.groesserNull");
    if (rhythmus === undefined || naechste === undefined) throw new FachlicherFehler("datum.ungueltig");
    const kategorie = (await deps.kategorieRepo.alle()).find((k) => k.id === (a.kategorieId ?? v.kategorieId));
    const charakter = kategorie?.defaultCharakter === "Ertrag" ? "Ertrag" : "Aufwand";
    return { betrag: vorzeichenbehaftet(betrag, charakter), rhythmus, ersteZahlung: naechste, charakter, kontoId };
  }
  const turnus = rhythmus ?? da.rhythmus;
  return {
    ...da,
    ...(betrag !== undefined ? { betrag: vorzeichenbehaftet(betrag, da.charakter) } : {}),
    rhythmus: turnus,
    turnusSeit: turnusSeitFuer(da, turnus, heute, naechste),
    ...(naechste !== undefined ? { ersteZahlung: ersteZahlungFuer(naechste, turnus, da.ersteZahlung) } : {}),
    ...(kontoId !== undefined ? { kontoId } : {}),
    ...(umbuchung && nachKontoId !== undefined ? { gegenkontoId: nachKontoId } : {}),
  };
}

/**
 * „Behalten": zu diesem Kündigungstermin erinnert die App nicht mehr, zum nächsten wieder.
 * `termin` ist der, der dastand (`Kuendigungsaufgabe.endeDatum`). Rechnete ihn erst der Ort der
 * Daten, gälte ein Blatt von gestern für einen Termin, den niemand gesehen hat.
 */
export async function vertragBehalten(repo: VertragRepository, vertragId: string, termin: string): Promise<void> {
  tagPruefen(termin, "datum.ungueltig");
  const v = await vertragLesen(repo, vertragId);
  await repo.speichern({ ...v, behaltenZum: termin });
}
