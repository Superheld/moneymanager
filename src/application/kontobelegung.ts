// Kontobelegung laden — wem das Geld auf jedem Konto gehört, fertig gerechnet.
//
// Die Rechnung selbst steht in `core/konten/kontobelegung`; hier wird nur zusammengetragen,
// WER Ansprüche hat. Zwei Dinge: die Rücklagen (ihr Stand über null — das Soll, abzüglich
// dessen, was sie seit ihrem Fundfenster über die Kategorie gefunden haben) und die
// Budgets mit Übertrag (was sich dort angesammelt hat, seit Migration 90 wieder als
// eigener Anspruch). Wer einen neuen Anspruch einführt, trägt ihn HIER ein
// (`ansprueche`) — und nur hier: die Rücklagen-Deckung holt ihren Bestand
// über `anspruchsbestandLaden` von derselben Stelle, damit sie nicht an einem Konto anders
// rechnet als die Kontenansicht, und die Karte „Wo das Geld liegt" im Bereich Rücklagen
// liest `belegungssicht` selbst (`application/ruecklagen/geldJeKonto.ts`).
//
// **Liegt direkt in `src/application/`, weil es bereichsübergreifend abwägt:** den Stand
// der Konten (`konten`, gerechnet über `buchung`) gegen die Ansprüche der Rücklagen
// (`ruecklagen`), deren Fund über die Zuständigkeit Budgets (`budgets`) und
// Vertragsbuchungen (`vertraege`) braucht. Rücklagen und Budgets lesen das Ergebnis.

import {
  artIm,
  istLiquide,
  kontobelegung,
  realerKontostand,
  ruecklagenAnsprueche,
  ruecklagenEntnahmenAus,
  uebertragAnsprueche,
  uebertragEntnahmenAus,
  type Anspruch,
  type Anspruchsbestand,
  type Budget,
  type Cent,
  type Zustaendigkeitssicht,
  type IstBuchung,
  type Kontobelegung,
  type Ruecklage,
  type Vertragszuordnung,
  type Zahlungskonto,
} from "../core";
import { vertragsBuchungenAus, vertragsBuchungenLaden } from "./vertraege/vertragszuordnung";
import type {
  BudgetRepository,
  KategorieRepository,
  LedgerPort,
  RuecklagenRepository,
  RuecklagenzuordnungRepository,
  VertragszuordnungRepository,
  ZahlungskontoRepository,
} from "./ports";
import { alleRuecklagen, ruecklagenbestandLaden, type Ruecklagenbestand } from "./ruecklagen/ruecklagenbestand";

export interface BudgetanspruchDeps {
  readonly ledger: LedgerPort;
  readonly budgetRepo: BudgetRepository;
  readonly kategorieRepo: KategorieRepository;
  readonly zuordnungRepo: VertragszuordnungRepository;
  /**
   * Die Rücklagen gehören dazu, seit eine Rücklage ihre Ausgaben über die Kategorie findet:
   * was sie gefunden hat, beansprucht sie nicht mehr, und ein monatliches Budget darüber
   * verliert die Buchungen an sie.
   */
  readonly ruecklagenRepo: RuecklagenRepository;
  readonly ruecklagenzuordnungRepo: RuecklagenzuordnungRepository;
}

export interface KontobelegungDeps extends BudgetanspruchDeps {
  readonly kontoRepo: ZahlungskontoRepository;
}

/**
 * Was der Anspruch einer Rücklage ausser ihr selbst braucht: was sie über ihre Kategorie
 * gefunden hat (dieselbe Auswahl wie der Verbrauch eines Budgets) und die Abschlüsse, die
 * das Fenster ihres laufenden Zyklus begrenzen.
 */
export function anspruchsbestand(sicht: Zustaendigkeitssicht): Anspruchsbestand {
  return { entnahmen: ruecklagenEntnahmenAus(sicht), abschluesse: sicht.ausbuchungen ?? [] };
}

/** Die Budget-Sicht samt Rücklagen — wie die Übersicht sie baut. */
export function zustaendigkeitssichtMit(
  basis: Omit<Zustaendigkeitssicht, "ruecklagen" | "ruecklagenzuordnungen" | "ausbuchungen">,
  rb: Ruecklagenbestand,
): Zustaendigkeitssicht {
  return { ...basis, ruecklagen: alleRuecklagen(rb), ruecklagenzuordnungen: rb.ruecklagenzuordnungen, ausbuchungen: rb.ausbuchungen };
}

/**
 * Was ein Anspruch IST. Die Rechnung im Kern kennt keine Art (`Anspruch`), sie behandelt
 * alle gleich; wer sie zusammenträgt, weiss es und sagt es hier dazu — wie den Namen.
 * Gebraucht wird es nur zum ZEIGEN: ein Bereich, der seine eigenen Ansprüche neben
 * fremden sieht, soll sagen können, mit wem er sich den Kontostand teilt.
 */
export type Anspruchsart = "ruecklage" | "budget";

/**
 * Was zur Belegung EINES Kontos dazugesagt werden muss, damit die Zahlen richtig gelesen
 * werden. Fehlt beides, gibt es für das Konto keinen Eintrag.
 */
export interface Belegungshinweis {
  /**
   * Rücklagen UND Budgets beanspruchen dieses Konto: je Art die Summe der Ansprüche.
   * Fehlt, wenn nur eine Art dort liegt — dann gibt es nichts zu teilen.
   */
  readonly geteilt?: { readonly ruecklagen: Cent; readonly budgets: Cent };
  /**
   * Ein Budget liegt auf einem LIQUIDEN Konto. Sein Anspruch ist reine Rechnung und wird
   * gegen den Stand von heute gehalten — und der ändert sich auf einem Konto für den
   * Alltag mit jeder Zahlung. „Gedeckt" und „frei" gelten dort nur für den Tag.
   */
  readonly tagesstand: boolean;
}

export interface Belegungssicht {
  /** Je Konto — auch die ohne Anspruch. */
  readonly jeKonto: ReadonlyMap<string, Kontobelegung>;
  /** Wie ein Anspruch heisst: die Bezeichnung der Rücklage bzw. der Name des Budgets mit Übertrag. */
  readonly namen: ReadonlyMap<string, string>;
  /** Was ein Anspruch ist — je Id der Rücklage bzw. des Budgets. */
  readonly arten: ReadonlyMap<string, Anspruchsart>;
  /** Je Konto, was zu seiner Belegung dazugesagt werden muss; nur Konten, für die etwas gilt. */
  readonly hinweise: ReadonlyMap<string, Belegungshinweis>;
}

/**
 * Was die Budgets mit Übertrag der Sicht heute auf ihren Konten beanspruchen. Getrennt
 * herausgegeben, weil die Deckung der Rücklagen sie als „weitere" Ansprüche braucht
 * (`ruecklagenDeckung`): sie teilen sich den Kontostand, zählen aber nicht zu ihr.
 */
export function uebertragAnspruecheAus(sicht: Zustaendigkeitssicht, heute: string): Anspruch[] {
  return uebertragAnsprueche(sicht.budgets, uebertragEntnahmenAus(sicht), heute);
}

/** ALLE Ansprüche auf Konten — die eine Stelle, an der sie zusammenkommen. */
function ansprueche(ruecklagen: readonly Ruecklage[], sicht: Zustaendigkeitssicht, heute: string): Anspruch[] {
  return [...ruecklagenAnsprueche(ruecklagen, heute, anspruchsbestand(sicht)), ...uebertragAnspruecheAus(sicht, heute)];
}

/** Der Name eines Budgets mit Übertrag: sein eigener, sonst der seiner Kategorie. */
export function budgetname(b: Budget, kategorieNamen: ReadonlyMap<string, string>): string {
  return b.bezeichnung ?? kategorieNamen.get(b.kategorieId) ?? "?";
}

/**
 * Der Bestand, den der Anspruch einer Rücklage braucht, samt der Budgets.
 *
 * Eigene Funktion, weil die Rücklagen-Deckung genau diesen braucht — und ihn bekommen
 * soll, ohne die Regel „was hat eine Rücklage gefunden" ein zweites Mal aufzuschreiben.
 */
export async function anspruchsbestandLaden(deps: BudgetanspruchDeps): Promise<{
  /** Für den Anspruch der Rücklagen (`anspruchsbestand`). */
  bestand: Anspruchsbestand;
  /** Mitgegeben für die Hinweise im Dialog einer Rücklage (ein Budget an der Kategorie). */
  budgets: readonly Budget[];
  /** Die Sicht dahinter — für den Verlauf einer Rücklage und ihre Buchungen je Monat. */
  sicht: Zustaendigkeitssicht;
  /** Die laufenden und die beendeten Rücklagen für sich; die Sicht trägt sie zusammen. */
  ruecklagenbestand: Ruecklagenbestand;
  /** Die Zuordnungen zu Verträgen, aus denen `sicht.vertragsBuchungen` kommt. */
  zuordnungen: readonly Vertragszuordnung[];
}> {
  const [buchungen, kategorien, budgets, zuordnungen, rb] = await Promise.all([
    deps.ledger.alle(),
    deps.kategorieRepo.alle(),
    deps.budgetRepo.alle(),
    deps.zuordnungRepo.alle(),
    ruecklagenbestandLaden(deps.ruecklagenRepo, deps.ruecklagenzuordnungRepo),
  ]);
  const sicht = zustaendigkeitssichtMit({ buchungen, kategorien, budgets, vertragsBuchungen: vertragsBuchungenAus(zuordnungen) }, rb);
  return { bestand: anspruchsbestand(sicht), budgets, sicht, ruecklagenbestand: rb, zuordnungen };
}

/**
 * Die Belegung aus schon geladenen Daten — für Sichten, die ohnehin alles in der Hand
 * haben (die Übersicht). Dieselbe Zusammenstellung der Ansprüche wie in
 * `kontobelegungLaden`: wer einen neuen Anspruch einführt, trägt ihn HIER ein.
 */
export function belegungssicht(
  e: {
    konten: readonly Zahlungskonto[];
    buchungen: readonly IstBuchung[];
    ruecklagen: readonly Ruecklage[];
    sicht: Zustaendigkeitssicht;
  },
  heute: string,
): Belegungssicht {
  const kategorieNamen = new Map(e.sicht.kategorien.map((k) => [k.id, k.name]));
  const namen = new Map(e.ruecklagen.map((r) => [r.id, r.bezeichnung]));
  const arten = new Map<string, Anspruchsart>(e.ruecklagen.map((r) => [r.id, "ruecklage"]));
  for (const b of e.sicht.budgets) {
    if (artIm(b, heute.slice(0, 7)) !== "uebertrag") continue;
    namen.set(b.id, budgetname(b, kategorieNamen));
    arten.set(b.id, "budget");
  }
  const staende = new Map(e.konten.map((k) => [k.id, realerKontostand(k, e.buchungen)]));
  const jeKonto = kontobelegung(staende, ansprueche(e.ruecklagen, e.sicht, heute));
  return { jeKonto, namen, arten, hinweise: belegungshinweise(jeKonto, arten, e.konten) };
}

/**
 * Was zu jedem Konto dazugesagt werden muss (`Belegungshinweis`). Hier und nicht in der
 * Oberfläche, weil drei Karten dieselbe Belegung zeigen (Kontoauszug, Rücklagen,
 * Budgets) und an allen dreien dasselbe dabeistehen soll.
 */
function belegungshinweise(
  jeKonto: ReadonlyMap<string, Kontobelegung>,
  arten: ReadonlyMap<string, Anspruchsart>,
  konten: readonly Zahlungskonto[],
): Map<string, Belegungshinweis> {
  const liquide = new Set(konten.filter(istLiquide).map((k) => k.id));
  const raus = new Map<string, Belegungshinweis>();
  for (const b of jeKonto.values()) {
    let ruecklagen = 0;
    let budgets = 0;
    for (const p of b.posten) {
      if (arten.get(p.id) === "budget") budgets += p.betrag;
      else ruecklagen += p.betrag;
    }
    const geteilt = ruecklagen > 0 && budgets > 0;
    const tagesstand = budgets > 0 && liquide.has(b.kontoId);
    if (geteilt || tagesstand) raus.set(b.kontoId, { ...(geteilt ? { geteilt: { ruecklagen, budgets } } : {}), tagesstand });
  }
  return raus;
}

export async function kontobelegungLaden(deps: KontobelegungDeps, heute: string): Promise<Belegungssicht> {
  const [konten, buchungen, rb, kategorien, budgets, vertragsBuchungen] = await Promise.all([
    deps.kontoRepo.alle(),
    deps.ledger.alle(),
    ruecklagenbestandLaden(deps.ruecklagenRepo, deps.ruecklagenzuordnungRepo),
    deps.kategorieRepo.alle(),
    deps.budgetRepo.alle(),
    vertragsBuchungenLaden(deps.zuordnungRepo),
  ]);
  return belegungssicht(
    { konten, buchungen, ruecklagen: rb.ruecklagen, sicht: zustaendigkeitssichtMit({ buchungen, kategorien, budgets, vertragsBuchungen }, rb) },
    heute,
  );
}
