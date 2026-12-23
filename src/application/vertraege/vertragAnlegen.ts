// Use-Case „Vertrag anlegen" — schreibt den Vertrag samt seiner Zahlung. Bis Migration 84
// waren das zwei Zeilen in zwei Tabellen (Vertrag und abgeleitete Zahlungsregel); die
// Regel, die die Planung liest, wird seither aus dem Vertrag gebaut (`regelAusVertrag`).

import { FachlicherFehler, regelAusVertrag, turnusSeitFuer } from "../../core";
import type {
  Cent,
  Charakter,
  Rhythmus,
  Vertrag,
  Verlaengerungsart,
  Vertragsart,
  Vertragszahlung,
  Zahlungsregel,
  Regelvorlage,
} from "../../core";
import type {
  VertragRepository,
  VertragserkennungRepository,
  VertragszuordnungRepository,
} from "../ports";
import { vorzeichenbehaftet } from "../buchung/vorzeichen";
import { erkennungSicherstellen, vertragszuordnungenAbraeumen } from "./vertragszuordnung";

/**
 * Die Zuordnungsseite eines Vertrags — seine Erkennungsregel und die Zuordnungen, die
 * auf ihn zeigen (siehe `core/vertragZuordnung`). Optional, weil der Vertrag auch ohne
 * sie vollständig ist: dann wird er eben nicht automatisch an Buchungen erkannt. Wer sie
 * mitgibt, bekommt die Regel angelegt bzw. beim Löschen abgeräumt.
 */
export interface VertragZuordnungsDeps {
  readonly erkennungRepo: VertragserkennungRepository;
  readonly zuordnungRepo: VertragszuordnungRepository;
}

/**
 * Beim ÄNDERN gilt für die freiwilligen Felder: fehlt der Schlüssel, bleibt der Bestand;
 * was ein ausdrückliches `undefined` heisst, steht an `ergaenztAusBestand`.
 */
export interface VertragEingabe {
  anbieter: string;
  vertragsnummer?: string;
  inhaberId?: string;
  beginn: string; // ISO
  mindestlaufzeitMonate?: number;
  verlaengerung: Verlaengerungsart;
  verlaengerungMonate?: number;
  /** Abo (kündbar, wird überwacht) oder Dauervertrag (Arbeit, Miete). Fehlend = Abo. */
  art?: Vertragsart;
  kuendigungsfristMonate?: number;
  /**
   * „Gekündigt zum" — der letzte Tag, an dem der Vertrag gilt. Leer heisst: läuft.
   * Landet nur am Vertrag; die Regel bekommt es beim Lesen (siehe `Vertrag.ende`).
   */
  ende?: string;
  notizen?: string;
  // --- Zahlungsseite (→ `Vertrag.zahlung`) ---
  betrag: Cent;
  rhythmus: Rhythmus;
  charakter: Charakter;
  kategorieId?: string;
  kontoId?: string;
  /**
   * Zielkonto einer geplanten Umbuchung. Gesetzt macht die Regel aus der Zahlung eine
   * Verschiebung zwischen zwei eigenen Konten — nur sinnvoll mit `charakter:
   * "Umschichtung"`, und nur dann wird es übernommen.
   */
  gegenkontoId?: string;
  /** Erste Fälligkeit der Zahlung; Standard = Vertragsbeginn. */
  ersteZahlung?: string;
  /**
   * SEPA-Gläubiger-ID, sofern bekannt (kommt aus einem übernommenen Vorschlag). Landet
   * nicht am Vertrag, sondern in seiner Erkennungsregel: dort ist sie der präziseste
   * Schlüssel, den es gibt — sie identifiziert den Einzieher, während der Name eine
   * Normalisierung mit Unschärfe bleibt.
   */
  glaeubigerId?: string;
  /**
   * Was an einer erkannten Zahlungsreihe GEMESSEN wurde — Betragsgrenzen und
   * Fälligkeitsfenster (siehe `core/regelvorlage`). Kommt aus einem übernommenen
   * Vorschlag und landet wie die Gläubiger-ID nicht am Vertrag, sondern in seiner
   * Erkennungsregel.
   *
   * Optional, und fehlend heisst „nichts beobachtet": ein von Hand erfasster Vertrag hat
   * keine Reihe hinter sich, und dann gilt allein, was sich aus seinem Betrag ableiten
   * lässt. Die Vorlage ERWEITERT damit die Standardregel, sie ersetzt sie nicht.
   */
  vorlage?: Regelvorlage;
}

export interface VertragErgebnis {
  vertrag: Vertrag;
  /** Die Regel, als die die Planung den Vertrag liest — gebaut, nicht gespeichert. */
  regel: Zahlungsregel;
}

function zahlungAus(eingabe: VertragEingabe, bisher?: Vertragszahlung, heute?: string): Vertragszahlung {
  return {
    betrag: vorzeichenbehaftet(eingabe.betrag, eingabe.charakter),
    rhythmus: eingabe.rhythmus,
    ersteZahlung: eingabe.ersteZahlung || eingabe.beginn,
    // Steht in keiner Maske: es folgt aus dem Wechsel selbst.
    turnusSeit: turnusSeitFuer(bisher, eingabe.rhythmus, heute),
    charakter: eingabe.charakter,
    kontoId: eingabe.kontoId || undefined,
    // Nur bei einer Umschichtung. Bei Aufwand oder Ertrag verlässt das Geld den
    // erfassten Bereich, und ein Gegenkonto behauptete etwas anderes — die Erkennung
    // suchte dann nach einem zweiten Bein, das es nie geben wird.
    gegenkontoId: eingabe.charakter === "Umschichtung" ? eingabe.gegenkontoId || undefined : undefined,
  };
}

/**
 * Das Vertragsende aus der Eingabe — geprüft, oder `undefined` für „läuft".
 *
 * Ein Ende vor dem Beginn wird abgewiesen statt hingenommen: der Vertrag hätte dann nie
 * gegolten, und die Planung sähe keine einzige Fälligkeit. Das sähe aus wie ein
 * gelöschter Vertrag, der noch in der Liste steht.
 */
function endeAus(eingabe: VertragEingabe): string | undefined {
  const ende = eingabe.ende?.trim();
  if (!ende) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ende)) throw new FachlicherFehler("ende.ungueltig");
  if (ende < eingabe.beginn) throw new FachlicherFehler("ende.vorBeginn");
  return ende;
}

/** Der ganze Vertrag aus einer geprüften Eingabe — für Anlegen und Ändern derselbe Weg. */
function vertragAus(id: string, eingabe: VertragEingabe, bisher?: Vertrag, heute?: string): Vertrag {
  const anbieter = eingabe.anbieter.trim();
  if (!anbieter) throw new FachlicherFehler("anbieter.fehlt");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eingabe.beginn)) throw new FachlicherFehler("beginn.ungueltig");
  if (!(eingabe.betrag > 0)) throw new FachlicherFehler("betrag.groesserNull");
  const ende = endeAus(eingabe);

  return {
    id,
    anbieter,
    vertragsnummer: eingabe.vertragsnummer?.trim() || undefined,
    inhaberId: eingabe.inhaberId || undefined,
    beginn: eingabe.beginn,
    mindestlaufzeitMonate: eingabe.mindestlaufzeitMonate,
    verlaengerung: eingabe.verlaengerung,
    verlaengerungMonate: eingabe.verlaengerung === "automatisch" ? eingabe.verlaengerungMonate : undefined,
    art: eingabe.art ?? "abo",
    kuendigungsfristMonate: eingabe.kuendigungsfristMonate,
    ende,
    // Steht in keiner Maske; entschieden wird es für sich (`vertragBehalten`).
    behaltenZum: bisher?.behaltenZum,
    // Die Kategorisierungs-Kette fragt den Vertrag danach, weil die Vertragszuordnung
    // auf ihn zeigt; die Planung liest dieselbe Kategorie über die gebaute Regel.
    kategorieId: eingabe.kategorieId || undefined,
    notizen: eingabe.notizen?.trim() || undefined,
    zahlung: zahlungAus(eingabe, bisher?.zahlung, heute),
  };
}

/**
 * Die Eingabe, ergänzt um das, was sie nicht nennt und der Bestand trägt.
 *
 * Eine Maske, die ein Feld nicht kennt, darf es nicht löschen. Für „nicht genannt" gibt es
 * zwei Fälle:
 *   • Der Schlüssel FEHLT: jedes freiwillige Feld bleibt, wie es im Bestand steht.
 *   • Der Schlüssel steht da und trägt `undefined`: so schickt die Vertragsmaske ein
 *     geleertes Feld (Frist, Ende, Konto …), und es wird geleert. Nur Vertragsnummer und
 *     Notizen bleiben auch dann: sie sind Text, und Text leert man mit einem leeren Text.
 */
function ergaenztAusBestand(eingabe: VertragEingabe, bisher: Vertrag): VertragEingabe {
  return {
    inhaberId: bisher.inhaberId,
    mindestlaufzeitMonate: bisher.mindestlaufzeitMonate,
    verlaengerungMonate: bisher.verlaengerungMonate,
    art: bisher.art,
    kuendigungsfristMonate: bisher.kuendigungsfristMonate,
    ende: bisher.ende,
    kategorieId: bisher.kategorieId,
    kontoId: bisher.zahlung?.kontoId,
    gegenkontoId: bisher.zahlung?.gegenkontoId,
    ersteZahlung: bisher.zahlung?.ersteZahlung,
    ...eingabe,
    vertragsnummer: eingabe.vertragsnummer ?? bisher.vertragsnummer,
    notizen: eingabe.notizen ?? bisher.notizen,
  };
}

/** Schreibt den Vertrag und sorgt für seine Erkennungsregel. */
async function sichern(
  vertragRepo: VertragRepository,
  vertrag: Vertrag,
  eingabe: VertragEingabe,
  zuordnung?: VertragZuordnungsDeps,
): Promise<VertragErgebnis> {
  await vertragRepo.speichern(vertrag);
  // Nur anlegen, wenn noch keine Regel da ist — eine nachgesteuerte darf ein
  // Namenswechsel im Vertrag nicht wegwischen (siehe `erkennungSicherstellen`).
  if (zuordnung) {
    await erkennungSicherstellen(
      zuordnung.erkennungRepo,
      vertrag.id,
      vertrag.anbieter,
      eingabe.betrag,
      eingabe.glaeubigerId,
      eingabe.vorlage,
    );
  }
  return { vertrag, regel: regelAusVertrag(vertrag)! };
}

export async function vertragAnlegen(
  vertragRepo: VertragRepository,
  eingabe: VertragEingabe,
  zuordnung?: VertragZuordnungsDeps,
): Promise<VertragErgebnis> {
  return sichern(vertragRepo, vertragAus(crypto.randomUUID(), eingabe), eingabe, zuordnung);
}

/**
 * Aktualisiert einen bestehenden Vertrag samt seiner Zahlung (die Id bleibt). Was die
 * Eingabe nicht nennt, bleibt stehen (`ergaenztAusBestand`).
 *
 * Einen Vertrag, den es nicht mehr gibt, legt das Speichern nicht wieder an: ein zweites
 * Gerät kann ihn gelöscht haben, während die Maske offen stand.
 *
 * `heute` ist der Tag, an dem ein anderer Turnus gilt (`turnusSeitFuer`); ein älteres Gerät
 * schickt ihn nicht.
 */
export async function vertragAktualisieren(
  vertragRepo: VertragRepository,
  vertragId: string,
  eingabe: VertragEingabe,
  zuordnung?: VertragZuordnungsDeps,
  heute?: string,
): Promise<VertragErgebnis> {
  if (heute !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(heute)) throw new FachlicherFehler("datum.ungueltig");
  const bisher = (await vertragRepo.alle()).find((v) => v.id === vertragId);
  if (!bisher) throw new FachlicherFehler("vertrag.unbekannt");
  return sichern(vertragRepo, vertragAus(vertragId, ergaenztAusBestand(eingabe, bisher), bisher, heute), eingabe, zuordnung);
}

/** Löscht einen Vertrag samt seiner Zahlung und seiner Zuordnungen. */
export async function vertragLoeschen(
  vertragRepo: VertragRepository,
  vertragId: string,
  zuordnung?: VertragZuordnungsDeps,
): Promise<void> {
  if (zuordnung) {
    await vertragszuordnungenAbraeumen(zuordnung.erkennungRepo, zuordnung.zuordnungRepo, vertragId);
  }
  await vertragRepo.loeschen(vertragId);
}
