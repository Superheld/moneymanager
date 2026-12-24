// Woher die Zeilen eines Kontos kommen — die Rohdaten hinter den Buchungen.
//
// Der Auszug zeigt, was IM KONTO steht. Diese Sicht zeigt, was HEREINKAM: jede Zeile, die
// je für dieses Konto eingelesen wurde, mit ihrem Lauf und ihrem Schicksal. Das ist die
// Frage „woher weiss die App das", und sie ist heute nirgends beantwortbar.
//
// Zwei Dinge waren bisher unsichtbar, obwohl sie gespeichert sind:
//
//  • **Die weggelegten Zeilen.** Sie stehen mit Status `verworfen` oder `duplikat` in der
//    Datenbank, angezeigt wurden sie nur in der Import-Inbox — und dort nur die aus
//    DATEI-Läufen, nach Konto gefiltert wurde nie.
//  • **Die Abruf-Historie.** Jeder Lauf ist protokolliert, mit Zeitpunkt und Zählern.
//    Gesehen hat man ihn nur einmal, im Dialog direkt nach dem Abruf.
//
// **Warum die Läufe gruppiert werden.** Der Rückgriff holt bei jedem Abruf einige Tage
// doppelt, damit nachgetragene Buchungen nicht verlorengehen. Die Folge: die MEHRHEIT
// aller Läufe bringt nichts Neues — sie holen, vergleichen, verwerfen. Eine Liste, die
// jeden Lauf gleich gross zeigt, besteht deshalb überwiegend aus Rauschen, und die
// wenigen Läufe, bei denen etwas passiert ist, gehen darin unter.
//
// **Liegt direkt in `src/application/`, weil sie bereichsübergreifend zusammenzieht:** das
// Konto (`konten`), seine Belege und Läufe (`import`) und den Buchungsbestand (`buchung`),
// aus dem sie liest, ob die erzeugte Buchung noch steht. In `buchung/` läge sie zu hoch:
// die Bankzugänge (`ui/fints/`, unter der Buchung) zeigen dieselbe Herkunft je Abruf.

import type { Cent, Zahlungskonto } from "../core";
import { ABRUF_QUELLEN, type ImportLauf, type Umsatz } from "./import";
import type {
  ImportLaufRepository,
  LedgerPort,
  UmsatzRepository,
  ZahlungskontoRepository,
} from "./ports";
import { seitePruefen, type Seitenwahl } from "./seitenwahl";

/** Was ein Lauf FÜR DIESES KONTO gebracht hat — nicht insgesamt. */
export interface Laufbefund {
  readonly lauf: ImportLauf;
  /** Zeilen dieses Kontos aus diesem Lauf. */
  readonly zeilen: number;
  readonly verbucht: number;
  readonly weggelegt: number;
  readonly offen: number;
}

/** Eine Rohzeile mit dem, was aus ihr geworden ist. */
export interface Herkunftszeile {
  readonly umsatz: Umsatz;
  readonly lauf?: ImportLauf;
  /**
   * Steht die erzeugte Ist-Buchung noch im Ledger?
   *
   * Nicht dasselbe wie `status === "verbucht"`: eine gelöschte Buchung lässt den Umsatz
   * zurück, und dann behauptet der Status etwas, das nicht mehr stimmt. Genau diese
   * Diskrepanz will man hier sehen können.
   */
  readonly gebucht: boolean;
}

/** Was die Rohzeilen eines Kontos gerade zeigen sollen. */
export type Herkunftsstatus = "alle" | "verbucht" | "weggelegt" | "offen";

export interface Herkunftsfilter {
  /**
   * Nur was ÜBER diesen Bankzugang hereinkam. Eine Zeile aus einer Datei gehört zwar zum
   * selben Konto, aber nicht zu diesem Abrufweg — sie unter einem Zugang mitzuzeigen
   * beantwortete die gestellte Frage nicht, sondern eine andere.
   */
  readonly zugangId?: string;
  /** Nur die Zeilen dieses einen Imports. */
  readonly laufId?: string;
  /** Nur aus dieser Quelle (`fints`, `finanzguru` …); fehlt oder `"alle"`: jede. */
  readonly quelle?: string;
  readonly status: Herkunftsstatus;
}

/** Ein Ausschnitt der Rohzeilen eines Kontos. */
export interface Herkunftsseite {
  readonly konto: Zahlungskonto;
  /** Die Zeilen der Seite, neueste zuerst. */
  readonly zeilen: readonly Herkunftszeile[];
  /** Wie viele Rohzeilen zum Filter passen — über alle Seiten. */
  readonly treffer: number;
  /** Welche Quellen dieses Konto überhaupt gespeist haben — nur die stehen zur Wahl. */
  readonly quellen: readonly string[];
}

/** Ein Ausschnitt der Importe eines Kontos, neueste zuerst. */
export interface Laufseite {
  readonly laeufe: readonly Laufbefund[];
  /** Wie viele Importe es für dieses Konto (unter diesem Zugang) gibt — über alle Seiten. */
  readonly treffer: number;
}

export interface HerkunftDeps {
  readonly kontoRepo: ZahlungskontoRepository;
  readonly umsatzRepo: UmsatzRepository;
  readonly laufRepo: ImportLaufRepository;
  readonly ledger: LedgerPort;
}

/**
 * Die Rohzeilen EINES Kontos, gefiltert und seitenweise (seit 2026-12-07).
 *
 * Bis dahin kamen die Zeilen ALLER Konten auf einmal, und die Oberfläche wählte und
 * filterte selbst — im Server-Betrieb ging dabei jede je eingelesene Zeile des Bestands
 * über die Leitung, für eine Tabelle, die eine Seite davon zeigt. `null`, wenn es das
 * Konto nicht gibt.
 */
export async function herkunftszeilenLaden(
  deps: HerkunftDeps,
  kontoId: string,
  filter: Herkunftsfilter,
  seite: Seitenwahl,
): Promise<Herkunftsseite | null> {
  seitePruefen(seite);
  const [konten, umsaetze, laeufe, buchungen] = await Promise.all([
    deps.kontoRepo.alle(),
    deps.umsatzRepo.alle(),
    deps.laufRepo.alle(),
    deps.ledger.alle(),
  ]);
  const konto = konten.find((k) => k.id === kontoId);
  if (!konto) return null;

  const laufJeId = new Map(laeufe.map((l) => [l.id, l]));
  const gebuchteIds = new Set(buchungen.map((b) => b.id));
  const eigene = eigeneZeilen(umsaetze, kontoId);

  const zeilen = eigene.map((umsatz): Herkunftszeile => ({
    umsatz,
    lauf: laufJeId.get(umsatz.laufId),
    gebucht: !!umsatz.istbuchungId && gebuchteIds.has(umsatz.istbuchungId),
  }));
  const treffer = zeilen.filter((z) => {
    if (filter.zugangId && z.lauf?.zugangId !== filter.zugangId) return false;
    if (filter.laufId && z.lauf?.id !== filter.laufId) return false;
    if (filter.quelle && filter.quelle !== "alle" && z.lauf?.quelle !== filter.quelle) return false;
    if (filter.status === "verbucht") return z.umsatz.status === "verbucht";
    if (filter.status === "offen") return z.umsatz.status === "neu";
    // verworfen und duplikat: beides „liegt da, zählt nicht mit"
    if (filter.status === "weggelegt") return z.umsatz.status === "verworfen" || z.umsatz.status === "duplikat";
    return true;
  });

  return {
    konto,
    zeilen: treffer.slice(seite.ab, seite.ab + seite.anzahl),
    treffer: treffer.length,
    quellen: [...new Set(zeilen.map((z) => z.lauf?.quelle).filter((q): q is string => !!q))],
  };
}

/**
 * Die Importe EINES Kontos mit dem, was jeder für dieses Konto gebracht hat — unter einem
 * Bankzugang nur die über IHN gelaufenen. Seitenweise wie die Zeilen: jeder Abruf ist ein
 * Lauf, und ein Zugang, der täglich abruft, bringt jedes Jahr Hunderte.
 */
export async function herkunftslaeufeLaden(
  deps: Pick<HerkunftDeps, "umsatzRepo" | "laufRepo">,
  kontoId: string,
  zugangId: string | undefined,
  seite: Seitenwahl,
): Promise<Laufseite> {
  seitePruefen(seite);
  const [umsaetze, laeufe] = await Promise.all([deps.umsatzRepo.alle(), deps.laufRepo.alle()]);
  const laufJeId = new Map(laeufe.map((l) => [l.id, l]));
  const alle = laufbefunde(eigeneZeilen(umsaetze, kontoId), laufJeId).filter(
    (l) => !zugangId || l.lauf.zugangId === zugangId,
  );
  return { laeufe: alle.slice(seite.ab, seite.ab + seite.anzahl), treffer: alle.length };
}

/**
 * Die Rohzeilen eines Kontos, neueste zuerst: wer hier hereinschaut, sucht meistens etwas
 * Jüngeres. Bei gleichem Tag entscheidet die Id, damit die Reihenfolge zwischen zwei
 * Aufrufen stabil bleibt — sonst rutschte beim Nachladen eine Zeile über die Seitengrenze.
 */
function eigeneZeilen(umsaetze: readonly Umsatz[], kontoId: string): Umsatz[] {
  return umsaetze
    .filter((u) => u.zahlungskontoId === kontoId)
    .sort((a, b) => b.buchungstag.localeCompare(a.buchungstag) || b.id.localeCompare(a.id));
}

function laufbefunde(
  umsaetze: readonly Umsatz[],
  laufJeId: ReadonlyMap<string, ImportLauf>,
): Laufbefund[] {
  const zaehler = new Map<string, { zeilen: number; verbucht: number; weggelegt: number; offen: number }>();
  for (const u of umsaetze) {
    const z = zaehler.get(u.laufId) ?? { zeilen: 0, verbucht: 0, weggelegt: 0, offen: 0 };
    z.zeilen++;
    if (u.status === "verbucht") z.verbucht++;
    else if (u.status === "neu") z.offen++;
    else z.weggelegt++; // verworfen und duplikat: beides „liegt da, zählt nicht mit"
    zaehler.set(u.laufId, z);
  }

  return [...zaehler]
    .flatMap(([laufId, z]) => {
      const lauf = laufJeId.get(laufId);
      // Ein Lauf ohne Protokoll ist eine Altlast, kein Fehler — er wird übergangen statt
      // mit einem leeren Platzhalter angezeigt.
      return lauf ? [{ lauf, ...z }] : [];
    })
    .sort((a, b) => b.lauf.zeitpunkt.localeCompare(a.lauf.zeitpunkt));
}

// ── Das Blatt der neuen Oberfläche ───────────────────────────────────────────────────
//
// Dieselben Zeilen und Läufe, gekürzt auf das, was dort steht: die Zeile oben trägt jeden Beleg
// mit allen Bankfeldern. Die Frage ist „fehlt eine Buchung?", und dafür zählen zwei Dinge, die
// `herkunftslaeufeLaden` nicht sagt: ob abgerufen wurde, auch wenn nichts Neues kam, und ob die
// Bank ihre Antwort gekappt hat.

/** So viele Zeilen gibt eine Seite höchstens her, bei beiden Listen. */
export const HERKUNFTSSEITE_HOECHSTENS = 25;

/** Ein Verwendungszweck kann mehrere Zeilen lang sein; als Name steht sein Anfang. */
const NAME_ZEICHEN = 80;

/** Ein Abruf oder eine Datei. */
export interface Kontolauf {
  readonly id: string;
  /** ISO-Zeitpunkt (UTC). */
  readonly zeitpunkt: string;
  readonly vonDerBank: boolean;
  readonly datei?: string;
  /** Neue Zeilen für dieses Konto. 0 heisst: alles war schon da. */
  readonly neue: number;
  /** Davon steht so viel nicht auf dem Konto: weggelegt, doppelt, gelöscht oder noch nicht verbucht. */
  readonly ohneBuchung: number;
  /** Die Bank hat nicht alles geschickt. */
  readonly gekappt?: true;
}

/** Neueste zuerst. */
export interface Kontolaeufe {
  readonly treffer: number;
  readonly zeilen: readonly Kontolauf[];
}

export async function kontolaeufeLaden(deps: Omit<HerkunftDeps, "kontoRepo">, kontoId: string, seite: Seitenwahl): Promise<Kontolaeufe> {
  seitePruefen(seite, HERKUNFTSSEITE_HOECHSTENS);
  const [umsaetze, laeufe, buchungen] = await Promise.all([deps.umsatzRepo.alle(), deps.laufRepo.alle(), deps.ledger.alle()]);
  const gebuchteIds = new Set(buchungen.map((b) => b.id));
  const jeLauf = new Map<string, { neue: number; ohneBuchung: number }>();
  for (const u of umsaetze) {
    if (u.zahlungskontoId !== kontoId) continue;
    const z = jeLauf.get(u.laufId) ?? { neue: 0, ohneBuchung: 0 };
    z.neue++;
    if (standVon(u, !!u.istbuchungId && gebuchteIds.has(u.istbuchungId)) !== "gebucht") z.ohneBuchung++;
    jeLauf.set(u.laufId, z);
  }
  // Ein Abruf nennt sein Konto auch dann, wenn er nichts Neues brachte; eine Datei nennt keines.
  const alle = laeufe
    .filter((l) => jeLauf.has(l.id) || l.zahlungskontoId === kontoId)
    .sort((a, b) => b.zeitpunkt.localeCompare(a.zeitpunkt) || b.id.localeCompare(a.id));
  return {
    treffer: alle.length,
    zeilen: alle.slice(seite.ab, seite.ab + seite.anzahl).map((l) => ({
      id: l.id,
      zeitpunkt: l.zeitpunkt,
      vonDerBank: ABRUF_QUELLEN.has(l.quelle),
      ...(l.dateiname ? { datei: l.dateiname } : {}),
      ...(jeLauf.get(l.id) ?? { neue: 0, ohneBuchung: 0 }),
      ...(l.abgeschnitten ? { gekappt: true as const } : {}),
    })),
  };
}

/** Was aus einer Zeile wurde. `geloescht`: verbucht, aber die Buchung steht nicht mehr da. */
export type Zeilenstand = "gebucht" | "geloescht" | "offen" | "weggelegt" | "doppelt";

function standVon(u: Umsatz, gebucht: boolean): Zeilenstand {
  if (u.status === "verbucht") return gebucht ? "gebucht" : "geloescht";
  return u.status === "neu" ? "offen" : u.status === "duplikat" ? "doppelt" : "weggelegt";
}

/** Eine Zeile, wie sie hereinkam. */
export interface Laufzeile {
  readonly id: string;
  /** Die Buchung daraus, solange es sie gibt. */
  readonly istId?: string;
  readonly datum: string;
  /** Empfänger, sonst Verwendungszweck. */
  readonly name: string;
  readonly betrag: Cent;
  readonly stand: Zeilenstand;
}

export interface Laufinhalt {
  readonly treffer: number;
  readonly zeilen: readonly Laufzeile[];
}

/** Was ein Abruf oder eine Datei für dieses Konto Neues brachte. `null`, wenn es das Konto nicht gibt. */
export async function kontolaufLaden(deps: HerkunftDeps, kontoId: string, laufId: string, seite: Seitenwahl): Promise<Laufinhalt | null> {
  seitePruefen(seite, HERKUNFTSSEITE_HOECHSTENS);
  const s = await herkunftszeilenLaden(deps, kontoId, { laufId, status: "alle" }, seite);
  return (
    s && {
      treffer: s.treffer,
      zeilen: s.zeilen.map(({ umsatz: u, gebucht }): Laufzeile => ({
        id: u.id,
        ...(gebucht ? { istId: u.istbuchungId } : {}),
        datum: u.buchungstag,
        name: u.gegenpartei || u.verwendungszweck.slice(0, NAME_ZEICHEN),
        betrag: u.betrag,
        stand: standVon(u, gebucht),
      })),
    }
  );
}
