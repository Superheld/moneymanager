// Rückwirkender Kategorie-Abgleich — den vorhandenen Bestand mit dem aktuellen Stand der
// Erkennung durchrechnen.
//
// Der Grund, warum es das geben muss: alles, was hier gebaut wurde, wirkt sonst nur nach
// vorn. Ein frisch trainiertes Modell, eine Kategorie am Vertrag, eine neue Erkennungsregel —
// jede dieser Verbesserungen ließe die 5000 Zahlungen unberührt, die schon da sind. Ein
// Haushaltsbuch, dessen Auswertungen von der Reihenfolge abhängen, in der man Dinge
// gelernt hat, ist keins.
//
// Die eine Entscheidung, die diesen Ablauf von `zuordnungenAbgleichen` (Verträge)
// unterscheidet: **rechnen und schreiben sind getrennt.** Dort läuft der Abgleich still
// mit, weil er nur eine Kennzeichnung setzt. Hier ändert er die Zahl, die in jedem Budget
// und jeder Auswertung steht — und das darf nicht passieren, während jemand woanders auf
// einen Knopf drückt. `kategorieAbgleich` rechnet einen Plan; geschrieben wird er erst,
// wenn jemand ihn gesehen und bestätigt hat.
//
// Abweichung vom Plan, benannt: `kategorieAbgleich` steht hier und nicht in `core`. Sie
// ist rein (kein IO, keine Uhr), braucht aber den `Vorschlagskontext` der Kette, und der
// wohnt im Import-Kontext. Ihn nach `core` zu ziehen, hieße die halbe Kette umzuräumen,
// um eine Schichtgrenze zu bedienen, die niemand verletzt sieht.

import { FachlicherFehler, type Cent, type Charakter, type Zahlungsspur } from "../../core";
import { vorschlagsbefundFuer, type Vorschlagskontext } from "./vorschlag";
import type { VorschlagQuelle } from "../import/umsatz";
import { kategorisierungsquellen, type QuellenDeps } from "./kategorisierungsquellen";
import { zahlungsspuren } from "../buchung/zahlungsspuren";
import type { LedgerPort, UmsatzRepository } from "../ports";

/** Was der Abgleich an EINER Buchung ändern will. */
export interface Kategoriewechsel {
  readonly istbuchungId: string;
  /** Kategorie vorher; fehlt, wenn die Buchung bisher keine hatte. */
  readonly vonKategorieId?: string;
  readonly nachKategorieId: string;
  /**
   * Der Charakter der Zielkategorie. Er wird MITGESCHRIEBEN: eine Kategorie sagt mit
   * ihrem Default-Charakter, ob Zahlungen darin Aufwand, Ertrag oder Umschichtung sind.
   * Die Kategorie zu ändern und den Charakter stehen zu lassen, ergäbe eine Buchung, die
   * ihrer eigenen Kategorie widerspricht.
   */
  readonly charakter: Charakter;
  /**
   * Der Charakter VORHER. Steht hier, damit die Vorschau die wenigen Fälle benennen kann,
   * in denen sich nicht nur das Etikett ändert: auf echten Daten eine Handvoll von
   * hunderten — meist Rückerstattungen, die in eine Aufwandskategorie wandern. Ein Kategoriewechsel
   * ist eine Sortierfrage, ein Charakterwechsel eine über Erfolgs- und
   * Liquiditätswirksamkeit. Die beiden ungetrennt zu zeigen, hieße die zweite zu
   * verstecken.
   */
  readonly vonCharakter: Charakter;
  readonly quelle: VorschlagQuelle;
  // Für die Vorschau: woran man die Zahlung in einer Beispielzeile wiedererkennt.
  readonly gegenpartei: string;
  readonly betrag: Cent;
  readonly datum: string;
}

/** Warum eine Buchung nicht angefasst wurde. */
export interface Uebersprungen {
  /** Kategorie von Hand gesetzt oder Buchung aufgeteilt — für die Automatik tabu. */
  readonly handverlesen: number;
  /** Umschichtung: eigenes Geld, das das Konto wechselt. Gehört in keine Kategorie. */
  readonly umschichtung: number;
  /** Die Kette hatte nichts anzubieten — meist zu wenig Text. */
  readonly ohneVorschlag: number;
}

export interface Abgleichsplan {
  readonly setzen: readonly Kategoriewechsel[];
  /** Buchungen, bei denen die Kette dieselbe Kategorie liefert, die schon dasteht. */
  readonly unveraendert: number;
  readonly uebersprungen: Uebersprungen;
}

/**
 * Rechnet, was ein rückwirkender Abgleich ändern würde. Rein — kein IO, kein Schreiben.
 *
 * Zwei Zusagen, an denen die Umkehrbarkeit hängt:
 *
 *   • **Handarbeit bleibt.** Wer eine Kategorie selbst gesetzt hat, hat entschieden;
 *     aufgeteilte Buchungen ebenso (siehe `kategorieIstHandverlesen`). Beides fasst der
 *     Lauf nie an — sonst wäre jede Korrektur nur bis zum nächsten Training haltbar.
 *   • **Nur Deltas.** Was gleich bleibt, steht nicht im Plan. Ein zweiter Lauf direkt
 *     danach muss leer ausgehen, sonst zeigt die Vorschau Arbeit an, die keine ist.
 */
export function kategorieAbgleich(
  spuren: readonly Zahlungsspur[],
  kontext: Vorschlagskontext,
): Abgleichsplan {
  const setzen: Kategoriewechsel[] = [];
  let unveraendert = 0;
  let handverlesen = 0;
  let umschichtung = 0;
  let ohneVorschlag = 0;

  for (const s of spuren) {
    // Dieselben zwei Fälle wie `kategorieIstHandverlesen` im Kern — hier an der Spur
    // geprüft, die `geteilt` als Flag trägt statt der Aufteilungsliste selbst.
    if (s.kategorieHerkunft === "manuell" || s.geteilt) {
      handverlesen++;
      continue;
    }
    if (s.charakter === "Umschichtung") {
      umschichtung++;
      continue;
    }

    const befund = vorschlagsbefundFuer(
      {
        buchungstag: s.datum,
        betrag: s.betrag,
        gegenpartei: s.gegenpartei,
        verwendungszweck: s.verwendungszweck ?? "",
        glaeubigerId: s.glaeubigerId,
      },
      kontext,
      s.kontoId,
    );
    const v = befund.vorschlag;
    if (!v?.kategorieId) {
      ohneVorschlag++;
      continue;
    }
    if (v.kategorieId === s.kategorieId) {
      unveraendert++;
      continue;
    }
    setzen.push({
      istbuchungId: s.id,
      vonKategorieId: s.kategorieId,
      nachKategorieId: v.kategorieId,
      charakter: v.charakter,
      vonCharakter: s.charakter,
      quelle: v.quelle,
      gegenpartei: s.gegenpartei,
      betrag: s.betrag,
      datum: s.datum,
    });
  }

  return { setzen, unveraendert, uebersprungen: { handverlesen, umschichtung, ohneVorschlag } };
}

/**
 * Lädt Bestand und Quellen und rechnet den Plan — der Weg, den die Oberfläche geht.
 *
 * Bewusst dieselben Quellen wie beim Import (`kategorisierungsquellen`): der Abgleich soll
 * genau das ergeben, was ein Neuimport ergäbe. Zwei Ladewege wären zwei Gelegenheiten,
 * eine Quelle zu vergessen — und die Abweichung fiele erst auf, wenn jemand die Zahlen
 * vergleicht.
 */
export async function abgleichVorschau(
  ledger: LedgerPort,
  umsatzRepo: UmsatzRepository,
  quellen: QuellenDeps,
): Promise<Abgleichsplan> {
  const [spuren, kontext] = await Promise.all([
    zahlungsspuren(ledger, umsatzRepo),
    kategorisierungsquellen(quellen),
  ]);
  return kategorieAbgleich(spuren, kontext);
}

/** Die Wechsel, bei denen sich auch der Charakter ändert. */
export function charakterWechsel(plan: Abgleichsplan): Kategoriewechsel[] {
  return plan.setzen.filter((w) => w.charakter !== w.vonCharakter);
}

/** Ein Übergang „von Kategorie A nach Kategorie B" samt seiner Fälle. */
export interface Uebergang {
  readonly vonKategorieId?: string;
  readonly nachKategorieId: string;
  readonly anzahl: number;
  /** Die ersten Fälle — genug, um zu beurteilen, ob der Übergang stimmt. */
  readonly beispiele: readonly Kategoriewechsel[];
}

/**
 * Fasst den Plan zu Übergängen zusammen — „12 × Sonstiges → Drogerie".
 *
 * Eine Liste aus tausend Zeilen ist keine Vorschau: niemand liest sie, und wer sie
 * bestätigt, hat nichts geprüft. Die Übergänge sind dagegen zählbar, und ein falscher
 * fällt sofort auf. Absteigend nach Anzahl, weil der größte Block das größte Risiko ist.
 */
export function uebergaenge(plan: Abgleichsplan, beispieleJe = 3): Uebergang[] {
  const nach = new Map<string, Kategoriewechsel[]>();
  for (const w of plan.setzen) {
    const schluessel = `${w.vonKategorieId ?? ""}→${w.nachKategorieId}`;
    const liste = nach.get(schluessel);
    if (liste) liste.push(w);
    else nach.set(schluessel, [w]);
  }
  return [...nach.values()]
    .map((liste) => ({
      vonKategorieId: liste[0].vonKategorieId,
      nachKategorieId: liste[0].nachKategorieId,
      anzahl: liste.length,
      beispiele: liste.slice(0, beispieleJe),
    }))
    .sort((a, b) => b.anzahl - a.anzahl);
}

// ---------------------------------------------------------------------------
// Was die Werkbank vom Plan sieht (seit 2026-12-07).
//
// Bis dahin ging der ganze Plan über die Tür — jeder Wechsel einzeln, im Server-Betrieb
// über die Leitung —, die Oberfläche fasste ihn selbst zu Übergängen zusammen und schickte
// ihn zum Übernehmen wieder zurück. Ein Plan ist so lang wie der Teil des Bestands, den der
// Abgleich ändern würde; nach einem Training mit neuen Wörtern kann das ein grosser Teil
// sein. Jetzt bleibt er am Ort der Daten: die Vorschau trägt, was die Karte zeigt, und eine
// Kennung des Plans, und das Übernehmen rechnet ihn neu und schreibt ihn nur, wenn er noch
// derselbe ist.
// ---------------------------------------------------------------------------

/** Wie viele Wechsel des Charakters die Vorschau beim Namen nennt — die Zahl steht daneben. */
export const CHARAKTERWECHSEL_HOECHSTENS = 10;

/** Was die Karte „Bestand abgleichen" zeigt. */
export interface Abgleichsvorschau {
  /** Wie viele Buchungen der Abgleich ändern würde. */
  readonly aenderungen: number;
  readonly unveraendert: number;
  readonly uebersprungen: Uebersprungen;
  /** Der Plan in Übergängen, grösster zuerst — je Übergang die ersten Fälle. */
  readonly uebergaenge: readonly Uebergang[];
  /** Die Wechsel, bei denen sich auch der Charakter ändert: wie viele, und die ersten. */
  readonly charakterwechsel: { readonly anzahl: number; readonly beispiele: readonly Kategoriewechsel[] };
  /** Woran das Übernehmen erkennt, dass es denselben Plan schreibt, den man gesehen hat. */
  readonly kennung: string;
}

/**
 * Die Kennung eines Plans: ein Prüfwert über jeden Wechsel (Buchung, Ziel, Charakter).
 *
 * Kein kryptografischer Hash (Webview-kompatibel wie `rohHash`); er soll nur zwei Pläne
 * unterscheiden, zwischen denen sich etwas geändert hat — eine neue Buchung, eine
 * Handkorrektur, ein neues Training. Zwei FNV-1a-Läufe über 32 Bit mit verschiedenem
 * Anfang und die Zahl der Wechsel davor, damit ein zufälliger Gleichstand praktisch nicht
 * vorkommt. Sortiert, damit die Reihenfolge der Spuren keine Rolle spielt.
 */
export function planKennung(plan: Abgleichsplan): string {
  const text = plan.setzen
    .map((w) => `${w.istbuchungId}\u0000${w.nachKategorieId}\u0000${w.charakter}`)
    .sort()
    .join("\u0001");
  const lauf = (anfang: number) => {
    let h = anfang >>> 0;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  };
  return `${plan.setzen.length}-${lauf(0x811c9dc5)}${lauf(0x050c5d1f)}`;
}

/** Fasst einen Plan zu dem zusammen, was die Karte zeigt. */
export function abgleichsvorschau(plan: Abgleichsplan): Abgleichsvorschau {
  const charakter = charakterWechsel(plan);
  return {
    aenderungen: plan.setzen.length,
    unveraendert: plan.unveraendert,
    uebersprungen: plan.uebersprungen,
    uebergaenge: uebergaenge(plan),
    charakterwechsel: { anzahl: charakter.length, beispiele: charakter.slice(0, CHARAKTERWECHSEL_HOECHSTENS) },
    kennung: planKennung(plan),
  };
}

/**
 * Rechnet den Plan neu und schreibt ihn — wenn er noch der ist, den die Vorschau zeigte.
 *
 * Neu gerechnet statt mitgeschickt: der Plan bleibt am Ort der Daten. Die Zusage „erst
 * zeigen, dann auf Bestätigung schreiben" hält die Kennung: hat sich zwischen Vorschau und
 * Bestätigung etwas geändert, wird nichts geschrieben, und der Fehler sagt, dass die
 * Vorschau neu zu rechnen ist. Bis 2026-12-07 schrieb ein veralteter Plan, was von ihm
 * noch passte; jetzt schreibt er gar nicht — bestätigt war ja der alte.
 */
export async function abgleichUebernehmen(
  ledger: LedgerPort,
  umsatzRepo: UmsatzRepository,
  quellen: QuellenDeps,
  kennung: string,
): Promise<number> {
  const plan = await abgleichVorschau(ledger, umsatzRepo, quellen);
  if (planKennung(plan) !== kennung) throw new FachlicherFehler("abgleich.veraltet");
  return planAnwenden(ledger, plan);
}

/**
 * Schreibt einen bestätigten Plan.
 *
 * Bewusst am Ledger-Port vorbei an `buchungBearbeiten`: der setzt die Herkunft auf
 * `manuell`, und das ist hier genau falsch. Was die Automatik schreibt, bleibt für die
 * Automatik offen — sonst wäre der erste Abgleich zugleich der letzte, weil er seinen
 * eigenen Bestand zu Handarbeit erklärte.
 *
 * Liefert die Zahl der tatsächlich geschriebenen Buchungen. Ein Wechsel, dessen Buchung
 * inzwischen weg ist, fällt still durch — der Plan kann älter sein als der Bestand.
 */
export async function planAnwenden(
  ledger: LedgerPort,
  plan: Abgleichsplan,
): Promise<number> {
  const buchungen = new Map((await ledger.alle()).map((b) => [b.id, b]));
  let geschrieben = 0;
  for (const w of plan.setzen) {
    const b = buchungen.get(w.istbuchungId);
    if (!b) continue;
    await ledger.speichern({
      ...b,
      kategorieId: w.nachKategorieId,
      charakter: w.charakter,
      kategorieHerkunft: "automatisch",
    });
    geschrieben++;
  }
  return geschrieben;
}
