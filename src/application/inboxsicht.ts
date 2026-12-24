// Die Review-Inbox — was ein Dateiimport hereinbrachte und noch auf die Durchsicht wartet.
//
// Bis 2026-12-07 holte der Bildschirm `umsaetze()`, also jede je eingelesene Zeile des
// Bestands, und rechnete daraus selbst: welche Zeilen offen sind, den Dublettenverdacht des
// Stapels gegen den ganzen Bestand (`stapelVerdacht`) und die Begründung eines Vorschlags
// des Modells (`vorschlagsbefundFuer`, dafür auch noch die Quellen der Kategorisierungskette
// samt Modell). Im Server-Betrieb ging dabei bei jedem Öffnen der ganze Bestand über die
// Leitung. Jetzt rechnet diese Sicht am Ort der Daten, und zurück kommt eine Seite der
// Inbox mit dem Befund je Zeile (Regel in `adapters/ui/CLAUDE.md`, „Die Oberfläche zeigt
// nur an").
//
// **Seitenweise, obwohl die Inbox nicht mit dem Bestand wächst.** Sie hängt an dem, was
// noch nicht durchgesehen ist — aber ein einziger Import über Jahre bringt Tausende Zeilen
// auf einmal herein. Gefiltert und gezählt wird über die ganze Inbox, geliefert wird ein
// Ausschnitt (`seitenwahl.ts`).
//
// **Der Verdacht rechnet über den ganzen Stapel, nicht über die Seite.** `stapelVerdacht`
// vergibt jede Bestandszeile höchstens einmal (1:1-Regel); über eine Seite gerechnet zeigte
// eine Zeile je nach Seitengrenze auf einen anderen Zwilling.
//
// **Liegt direkt in `src/application/`, weil sie bereichsübergreifend zusammenzieht:** die
// Belege und Läufe (`import`), den Dublettenverdacht (`dubletten`) und die
// Kategorisierungskette (`klassifikator`). Der Bildschirm dazu (`ui/review/`) steht auf der
// Stufe der Sichten.

import type { Kandidat } from "../core";
import { ABRUF_QUELLEN, hatBankbeleg, umsaetzeVerwerfen, type Umsatz } from "./import";
import { stapelVerdacht, type Dublettenverdacht } from "./dubletten/dublettensicht";
import { vorschlagsbefundFuer, type Vorschlagskontext } from "./klassifikator/vorschlag";
import { kategorisierungsquellen, type QuellenDeps } from "./klassifikator/kategorisierungsquellen";
import type { ImportLaufRepository, UmsatzRepository } from "./ports";
import { seitePruefen, type Seitenwahl } from "./seitenwahl";

/** Welche Zeilen die Inbox zeigt: alle, nur die ohne Kategorie, nur die mit. */
export type Inboxstatus = "alle" | "offen" | "fertig";

const STATUS: ReadonlySet<string> = new Set<Inboxstatus>(["alle", "offen", "fertig"]);

export interface Inboxfilter {
  /** Ein Konto oder `"alle"`. */
  readonly kontoId: string;
  readonly status: Inboxstatus;
  /** Teil von Empfänger oder Verwendungszweck, ohne Rücksicht auf Gross- und Kleinschreibung. */
  readonly suche: string;
}

/**
 * Was die Dublettenprüfung zu einer Zeile der Inbox sagt — samt dem Stand des Zwillings
 * (verbucht, offen, weggelegt): „das habe ich schon einmal weggelegt" ist beim Durchsehen
 * genau die Auskunft, die man braucht.
 */
export interface Inboxverdacht extends Dublettenverdacht {
  readonly zwillingStatus?: Umsatz["status"];
}

/**
 * Warum das Modell diese Kategorie vorschlägt — nur, wenn es sie heute noch vorschlägt.
 *
 * Neu gerechnet bei jedem Laden statt beim Import gespeichert: die Begründung hängt am
 * aktuellen Modell und an der aktuellen Merkmalskonfiguration, und ein gespeicherter Satz
 * von vorgestern erklärte einen Vorschlag, den es so nicht mehr gäbe. Liefert die
 * Neurechnung eine andere Kategorie als die Zeile trägt, gibt es keine Begründung — sie
 * erklärte sonst etwas anderes, als dasteht.
 */
export interface Vorschlagsbegruendung {
  /** Sicherheit des Modells (0…1). */
  readonly sicherheit: number;
  /**
   * Was den Abstand zur Zweitbesten machte: höchstens drei Merkmale, die zur Gewinnerin
   * zogen. Rohe Gewichte der Gewinnerin allein sagten nicht, was den Ausschlag gab
   * (`core/klassifikator/erklaerung.ts`).
   */
  readonly ausschlag: readonly string[];
  /** Die Grundneigung zog mit und steht als weiterer Grund hinter `ausschlag` (zusammen höchstens drei). */
  readonly grundneigung: boolean;
  /** Die besten Kandidaten mit Wahrscheinlichkeit; fehlt, wenn das Modell keine Erklärung lieferte. */
  readonly kandidaten?: readonly Kandidat[];
}

export interface Inboxzeile {
  /** Der Entwurf selbst — die Schreibwege der Inbox nehmen ihn so zurück. */
  readonly umsatz: Umsatz;
  readonly verdacht?: Inboxverdacht;
  readonly begruendung?: Vorschlagsbegruendung;
}

/** Ein Ausschnitt der Inbox, mit den Zahlen über die ganze. */
export interface Inboxseite {
  readonly zeilen: readonly Inboxzeile[];
  /** Wie viele Zeilen zum Filter passen — über alle Seiten. */
  readonly treffer: number;
  /** Davon ohne Kategorie: was „Rest weglegen" träfe. */
  readonly trefferOhneKategorie: number;
  /** Die ganze Inbox, ohne Filter: ohne Kategorie … */
  readonly offen: number;
  /** … und mit — was „Verbuchen" bucht. */
  readonly fertig: number;
  /** Wie viele Zeilen weggelegt sind (der Rückweg, `weggelegteLaden`). */
  readonly weggelegt: number;
}

/** Ein Ausschnitt der weggelegten Zeilen, jüngste zuerst. */
export interface Weggelegtseite {
  readonly zeilen: readonly Umsatz[];
  readonly treffer: number;
}

export interface InboxDeps {
  readonly umsatzRepo: UmsatzRepository;
  readonly laufRepo: ImportLaufRepository;
}

/** Was die Begründung eines Vorschlags zusätzlich braucht: die Quellen der Kette. Ohne sie fehlt sie. */
export interface InboxsichtDeps extends InboxDeps {
  readonly kette?: QuellenDeps;
}

/** Die Läufe aus einem Bankabruf — deren Zeilen gehören nicht in die Inbox. */
async function abrufLaeufe(deps: InboxDeps): Promise<ReadonlySet<string>> {
  const laeufe = await deps.laufRepo.alle();
  return new Set(laeufe.filter((l) => ABRUF_QUELLEN.has(l.quelle)).map((l) => l.id));
}

/**
 * Alle Zeilen der Inbox: offen, und nicht aus einem Bankabruf.
 *
 * Die Inbox ist der Ort für den gelegentlichen DATEI-Import: ein Stapel, den man am Stück
 * durchsieht. Was per Bankabruf hereinkommt, steht seit 2026-08-18 beim Konto selbst.
 * Reihenfolge wie im Repository (nach Buchungstag) — eine Seite folgt so auf die vorige.
 */
export async function inboxzeilen(deps: InboxDeps): Promise<Umsatz[]> {
  const [offene, abruf] = await Promise.all([deps.umsatzRepo.offene(), abrufLaeufe(deps)]);
  return offene.filter((u) => !abruf.has(u.laufId));
}

/** Eine Filterangabe kommt von aussen (im Server-Betrieb über die Leitung) und wird geprüft. */
function filterPruefen(f: Inboxfilter): void {
  if (typeof f.kontoId !== "string" || typeof f.suche !== "string" || !STATUS.has(f.status)) {
    throw new Error(`Ungültiger Filter der Inbox: Status ${String(f.status)}`);
  }
}

function passt(u: Umsatz, f: Inboxfilter): boolean {
  const q = f.suche.trim().toLowerCase();
  if (f.kontoId !== "alle" && u.zahlungskontoId !== f.kontoId) return false;
  if (f.status === "offen" && u.vorschlag) return false;
  if (f.status === "fertig" && !u.vorschlag) return false;
  if (q && !`${u.gegenpartei} ${u.verwendungszweck}`.toLowerCase().includes(q)) return false;
  return true;
}

/** Was von diesen Zeilen zum Filter passt. */
export function gefiltert(zeilen: readonly Umsatz[], filter: Inboxfilter): Umsatz[] {
  filterPruefen(filter);
  return zeilen.filter((u) => passt(u, filter));
}

/** Die ganze Inbox unter einem Filter, nicht nur eine Seite davon. */
export async function inboxauswahl(deps: InboxDeps, filter: Inboxfilter): Promise<Umsatz[]> {
  return gefiltert(await inboxzeilen(deps), filter);
}

/**
 * Weglegen lässt sich nur, was allein aus der Datei kam. Hat auch die Bank die Zahlung gemeldet,
 * fehlte sie sonst im Kontostand (`buchung/bankbuchung.ts`).
 */
export const laesstSichWeglegen = (u: Umsatz): boolean => !hatBankbeleg(u);

function istWeggelegt(u: Umsatz): boolean {
  return u.status === "verworfen" || u.status === "duplikat";
}

/**
 * Eine Seite der Inbox mit Dublettenverdacht und Begründung je Zeile.
 *
 * Der Verdacht wird beim Hinsehen gerechnet, nicht abgelesen: was ein Import an die Zeile
 * schreibt, gilt für den Stand von damals, und was seitdem aus einer anderen Quelle dazukam
 * (ein Bankabruf über denselben Zeitraum), würde nie nachträglich angeschrieben. Verglichen
 * wird gegen ALLES, was nicht im Stapel steht — Verbuchtes (danach wird gesucht) und
 * Verworfenes („schon einmal weggelegt").
 */
export async function inboxLaden(
  deps: InboxsichtDeps,
  filter: Inboxfilter,
  seite: Seitenwahl,
): Promise<Inboxseite> {
  seitePruefen(seite);
  filterPruefen(filter);
  const [alle, offene, abruf] = await Promise.all([deps.umsatzRepo.alle(), deps.umsatzRepo.offene(), abrufLaeufe(deps)]);
  const stapel = offene.filter((u) => !abruf.has(u.laufId));
  const imStapel = new Set(stapel.map((u) => u.id));
  const jeId = new Map(alle.map((u) => [u.id, u]));

  const verdaechtig = stapelVerdacht(stapel, alle.filter((u) => !imStapel.has(u.id)));
  const treffer = gefiltert(stapel, filter);
  const ausschnitt = treffer.slice(seite.ab, seite.ab + seite.anzahl);

  // Die Quellen der Kette nur, wenn auf der Seite überhaupt ein Vorschlag des Modells steht:
  // sie tragen das ganze Modell, und die meisten Seiten brauchen es nicht.
  const kontext = deps.kette && ausschnitt.some((u) => u.vorschlag?.quelle === "ki")
    ? await kategorisierungsquellen(deps.kette)
    : null;

  const fertig = stapel.filter((u) => u.vorschlag).length;
  return {
    zeilen: ausschnitt.map((umsatz): Inboxzeile => {
      const v = verdaechtig.get(umsatz.id);
      const verdacht = v ? { ...v, zwillingStatus: jeId.get(v.zwillingUmsatzId)?.status } : undefined;
      const begruendung = kontext ? begruendungFuer(umsatz, kontext) : undefined;
      return { umsatz, ...(verdacht ? { verdacht } : {}), ...(begruendung ? { begruendung } : {}) };
    }),
    treffer: treffer.length,
    trefferOhneKategorie: treffer.filter((u) => !u.vorschlag).length,
    offen: stapel.length - fertig,
    fertig,
    weggelegt: alle.filter((u) => istWeggelegt(u) && !abruf.has(u.laufId)).length,
  };
}

/** Die Begründung eines Vorschlags des Modells — nur, wenn die Kette ihn heute noch so trifft. */
function begruendungFuer(u: Umsatz, kontext: Vorschlagskontext): Vorschlagsbegruendung | undefined {
  if (u.vorschlag?.quelle !== "ki") return undefined;
  const befund = vorschlagsbefundFuer(u, kontext, u.zahlungskontoId);
  if (befund.vorschlag?.kategorieId !== u.vorschlag.kategorieId || befund.sicherheit === undefined) return undefined;
  const e = befund.erklaerung;
  const ausschlag = e ? e.posten.filter((p) => p.differenz > 0).slice(0, 3).map((p) => p.merkmal) : [];
  return {
    sicherheit: befund.sicherheit,
    ausschlag,
    grundneigung: !!e && e.grundneigung.differenz > 0 && ausschlag.length < 3,
    ...(e ? { kandidaten: e.kandidaten } : {}),
  };
}

/**
 * Der Rückweg: die weggelegten Zeilen aus Dateiimporten, jüngste zuerst, seitenweise.
 *
 * Weggelegt heisst nicht gelöscht — aber ohne diese Liste wäre es das praktisch doch: eine
 * versehentlich verworfene Zeile nimmt ihren Betrag aus dem Kontostand mit, und weder wäre
 * zu sehen, dass es sie gibt, noch käme sie zurück. Sie wächst mit allem, was je weggelegt
 * wurde, deshalb seitenweise.
 */
export async function weggelegteLaden(deps: InboxDeps, seite: Seitenwahl): Promise<Weggelegtseite> {
  seitePruefen(seite);
  const [alle, abruf] = await Promise.all([deps.umsatzRepo.alle(), abrufLaeufe(deps)]);
  const weggelegte = alle
    .filter((u) => istWeggelegt(u) && !abruf.has(u.laufId))
    .sort((a, b) => b.buchungstag.localeCompare(a.buchungstag));
  return { zeilen: weggelegte.slice(seite.ab, seite.ab + seite.anzahl), treffer: weggelegte.length };
}

/**
 * Was in der Inbox zum Filter passt und keine Kategorie hat, auf einmal weglegen.
 *
 * Gewählt wird hier und nicht in der Oberfläche: sie hat nur die geladenen Seiten, „der
 * Rest" meint aber alles, was zum Filter passt. Weggelegt ist nicht gelöscht (Status
 * `verworfen`), die Zeilen zählen bei der Dublettenprüfung weiter mit. Was auch die Bank gemeldet
 * hat, bleibt offen (`laesstSichWeglegen`).
 */
export async function inboxRestVerwerfen(deps: InboxDeps, filter: Inboxfilter): Promise<number> {
  const rest = (await inboxauswahl(deps, filter)).filter((u) => !u.vorschlag && laesstSichWeglegen(u));
  return umsaetzeVerwerfen(deps.umsatzRepo, rest);
}
