// Konten-Sichten — die Kontoliste und der Auszug eines Kontos.
//
// **Je Frage ein Use-Case** (seit 2026-12-07). `kontenLaden` liefert die Kontoliste mit
// Stand und ob er gegen den jüngsten Anker stimmt — was der Bildschirm beim Öffnen und nach
// jeder Änderung zeigt. `kontodetailLaden` liefert Vormerkungen und Depot des gewählten
// Kontos (seit Leitung 10, vorher für jedes Konto in der Liste). `kontoauszugLaden` liefert das Gebuchte EINES Kontos, neueste zuerst und seitenweise,
// mit Suche und Filtern über das GANZE Register und dem laufenden Saldo je Zeile.
// `dublettenvergleichLaden` liefert die beiden Seiten eines Verdachts, wenn jemand ihn
// öffnet. Bis dahin lieferte `kontenLaden` alle Buchungen, Belege, Läufe, Einordnungen und
// Dublettenurteile des Bestands, und die Oberfläche rechnete daraus selbst das Register,
// filterte und blätterte (`registerSicht`); im Server-Betrieb ging bei jedem Öffnen des
// Kontoauszugs der ganze Bestand über die Leitung. Die Regel dazu steht in
// `adapters/ui/CLAUDE.md`, „Die Oberfläche zeigt nur an".
//
// Was hier steht und nicht im Screen, ist ausserdem die Frage „darf diese Zeile gelöscht
// werden?". Sie hing bis 2026-08-19 am KONTO — alles auf einem Konto mit Bankverbindung
// war tabu, also auch das, was per Dateiimport dorthin kam. Die Bank kennt diese Zeilen
// gar nicht und holt sie nicht zurück; ohne Löschweg blieb eine falsch importierte Zeile
// für immer im Saldo. Richtig ist die HERKUNFT, und die steht am Import-Lauf — also an
// einer Stelle, die eine Tabellenspalte nicht kennen kann. Gezeigt wird sie hier, gehalten
// in `buchung/bankbuchung.ts`.
//
// **Liegt direkt in `src/application/`, weil sie bereichsübergreifend zusammenzieht:** das
// Konto (`konten`), seine Belege und Läufe (`import`), die Bankverbindung (`fints`), den
// Dublettenverdacht (`dubletten`), die Buchungen samt Register und Ankern (`buchung`), das
// Depot (`depot`), die Vertragsnamen (`vertraege`) und den Rücklagenbestand für die
// Einordnung (`ruecklagen`). Im Bereich `konten` kannte das Konto alles über ihm.

import { zeilenname } from "./buchung/buchungszeile";
import { belegZuBuchung } from "./buchung/belegZuBuchung";
import {
  einordnungJeBuchung,
  einordnungVon,
  type Buchungseinordnung,
} from "./einordnungssicht";
import {
  ankerAbweichung,
  ankerJeKonto,
  buchungenJeKonto,
  geldFormatieren,
  istSummeKonto,
  juengsterAnker,
  kontoRegister,
  parseBetrag,
  realerKontostand,
  type Cent,
  type Depotwert,
  type IstBuchung,
  type Kategorie,
  type Vertrag,
  type Vertragszuordnung,
  type Waehrung,
  type Zahlungskonto,
  type Vormerkung,
} from "../core";
import { ABRUF_QUELLEN, hatBankbeleg, type ImportLauf, type Umsatz } from "./import";
import {
  freigegebenePaare,
  ledgerVerdacht,
  type Dublettenverdacht,
} from "./dubletten/dublettensicht";
import type { Kontozuordnung } from "./fints/bankzugangPort";
import { depotJeKonto, depotsLaden, type Depotstand } from "./depot/depotsichten";
import { vertragsbindung } from "./vertraege/vertragszuordnung";
import type {
  BelegeImUmfeld,
  BudgetRepository,
  BuchungenNachKonto,
  BuchungenVorhanden,
  DepotRepository,
  DublettenfreigabeRepository,
  ImportLaufRepository,
  KategorieRepository,
  KontostandsankerRepository,
  LaeufeNachId,
  LedgerPort,
  UmsatzRepository,
  VertragRepository,
  VertragszuordnungRepository,
  ZahlungskontoRepository,
  VormerkungRepository,
  RuecklagenRepository,
  RuecklagenzuordnungRepository,
  RuecklagenzuordnungenNachBuchung,
  ZuordnungenNachBuchung,
} from "./ports";
import { ruecklagenbestandZuBuchungenLaden } from "./ruecklagen/ruecklagenbestand";
import { seitePruefen, type Seitenwahl } from "./seitenwahl";

export type { Seitenwahl };

// Der Verdacht selbst steht in `dublettensicht` — die Regel gilt für alle Anzeigen
// gemeinsam, nicht nur fürs Register.
export type { Dublettenverdacht };

// Welche Quelle ein Abruf ist, steht am Lauf (`import/importLauf.ts`) und wird hier nur
// weitergereicht: die Sicht wendet die Regel an, sie besitzt sie nicht.
export { ABRUF_QUELLEN };

/**
 * Die Ports der Konten-Sichten.
 *
 * Neben den grossen Ports die kleinen für das gezielte Lesen (`ports.ts`, „Gezielt lesen:
 * was der Kontoauszug und der Buchungsdialog brauchen"): der Kontoauszug liest seit
 * 2026-12-13 nur die Buchungen seines Kontos, ihre Belege samt dem Umfeld der
 * Dublettenprüfung und die Zuordnungen der gezeigten Zeilen (`registerLaden`).
 */
export interface KontenDeps {
  readonly kontoRepo: ZahlungskontoRepository;
  readonly ledger: LedgerPort & BuchungenNachKonto & BuchungenVorhanden;
  readonly kategorieRepo: KategorieRepository;
  readonly umsatzRepo: UmsatzRepository & BelegeImUmfeld;
  readonly laufRepo: ImportLaufRepository & LaeufeNachId;
  /** Die von Hand gesetzten „ist kein Duplikat"-Entscheidungen. */
  readonly freigabeRepo: DublettenfreigabeRepository;
  /** Die Kontostands-Anker — was zu einem Stichtag nachweislich auf dem Konto lag. */
  readonly ankerRepo: KontostandsankerRepository;
  /** Bankverbindungen — daran hängt der Abruf-Knopf und der Abgleich. */
  readonly kontozuordnungen: () => Promise<Kontozuordnung[]>;
  /** Für die Vertragsmarkierung im Auszug — beide zusammen ergeben den Anbieternamen. */
  readonly zuordnungRepo: VertragszuordnungRepository & ZuordnungenNachBuchung;
  readonly vertragRepo: VertragRepository;
  /**
   * Für die Einordnung jeder Zeile: ob eine Kategorie unter einem Budget liegt, entscheidet
   * zwischen „laufend", „aus dem Topf" und „ungeplant". Pflicht und nicht optional — ohne
   * die Budgets hiesse jede Ausgabe „ungeplant", und das wäre keine fehlende Auskunft,
   * sondern eine falsche.
   */
  readonly budgetRepo: BudgetRepository;
  /**
   * Für die Einordnung: welche Rücklage eine Ausgabe über ihre Kategorie findet, und nur
   * ein Kauf, den eine Rücklage trug, gilt als Entnahme.
   */
  readonly ruecklagenRepo: RuecklagenRepository;
  /** Für die Einordnung: die ausdrücklichen Zuordnungen zu einer Rücklage. */
  readonly ruecklagenzuordnungRepo: RuecklagenzuordnungRepository & RuecklagenzuordnungenNachBuchung;
  /**
   * Die Depots. Optional — ohne sie fehlt an einem Depot-Konto nur die Bestandsansicht,
   * alles andere läuft unverändert.
   */
  readonly depotRepo?: DepotRepository;
  /** Optional — ohne ihn bleibt der Auszug vollständig, nur ohne den Block darüber. */
  readonly vormerkungRepo?: VormerkungRepository;
}

/**
 * Was der Kontoauszug von einem Depot zeigt: den jüngsten Stand und seine Positionen
 * (`Depotstand`, ohne die Wertreihe — sie wächst mit jedem Stichtag, und der Verlauf
 * steht in der Analyse). Er kommt erst, wenn das Depot gewählt ist (`kontodetailLaden`).
 */
export type { Depotstand };

/** Ein Konto in der oberen Liste — genau das, was Liste und Kopf des Auszugs zeigen. */
export interface Kontozeile {
  readonly konto: Zahlungskonto;
  readonly bewegungen: Cent;
  readonly realerStand: Cent;
  /** Hängt das Konto an einer Bankverbindung? */
  readonly online: boolean;
  /**
   * Gesetzt, wenn an diesem Konto ein Depot hängt — mit dem zuletzt gemeldeten Wert.
   *
   * Ein Depot-Konto hat keinen eigenen Saldo und keine Buchungen — sein Stand steht in der
   * Wertreihe der Bank. Ohne diese Verbindung zeigte die Kontenansicht dort eine leere
   * Liste und eine Null, während der Wert eine Tabelle weiter danebenlag. Die Positionen
   * stehen nicht hier (seit Leitung 10): sie zeigt nur der Auszug des gewählten Depots, und
   * der fragt sie nach (`kontodetailLaden`).
   */
  readonly depot?: { readonly aktuell?: Depotwert };
  /**
   * Anker minus App, gerechnet bis zum Stichtag des jüngsten Ankers. 0 heisst beweisbar
   * vollständig; `undefined`, wenn es keinen Anker gibt. Vorzeichen mit Bedeutung:
   * + → es fehlt eine Einnahme, − → eine Ausgabe fehlt oder etwas ist doppelt drin.
   *
   * Der Anker selbst, die Lücken zwischen zwei Ankern und der Vorschlag für den
   * Anfangsbestand standen bis Leitung 10 mit hier, und der Kontoauszug las keines davon:
   * er zeigt nur, OB der Stand stimmt, und schickt für das Warum in den Abgleich
   * (`abgleichLaden`, Verwaltung → Konten). Die Lücken waren dabei das Teuerste der ganzen
   * Liste — je Konto ein Gang über die Buchungen für jedes Paar aufeinanderfolgender Anker,
   * und mit jedem Abruf kommt ein Anker dazu.
   */
  readonly abweichung?: Cent;
}

/**
 * Was der Kontoauszug beim Öffnen und nach jeder Änderung zeigt: die Konten mit ihrem Stand.
 *
 * **Keine Buchungsliste, keine Belege, keine Läufe** — die trug sie bis 2026-12-07, damit
 * die Oberfläche selbst das Register rechnete. Das Gebuchte kommt seitenweise von
 * `kontoauszugLaden`; ein Feld, das „nur kurz" wieder alle Buchungen mitnimmt, baut den Weg
 * zurück (`adapters/schlankeSichten.test.ts` hält sie frei davon).
 *
 * **Und seit Leitung 10 auch kein Kategorienbaum, keine Kontonamen, keine Vormerkungen.**
 * Der Baum ändert sich mit keiner Buchung, ging aber nach jeder Änderung mit der Liste
 * neu über die Leitung; der Bildschirm holt ihn einmal beim Öffnen (`kategorienliste`).
 * Die Kontonamen standen schon in den Zeilen. Die Vormerkungen zeigt der Auszug nur für das
 * gewählte Konto, und dafür fragt er nach (`kontodetailLaden`).
 */
export interface Kontensicht {
  readonly zeilen: readonly Kontozeile[];
}

export async function kontenLaden(
  deps: Pick<KontenDeps, "kontoRepo" | "ledger" | "ankerRepo" | "kontozuordnungen" | "depotRepo">,
): Promise<Kontensicht> {
  const [konten, buchungen, zuordnungen, anker, depotdaten] = await Promise.all([
    deps.kontoRepo.alle(),
    deps.ledger.alle(),
    deps.kontozuordnungen(),
    deps.ankerRepo.alle(),
    deps.depotRepo ? depotsLaden({ depotRepo: deps.depotRepo }) : Promise.resolve(null),
  ]);

  const zuordnungJeKonto = new Map(zuordnungen.map((z) => [z.zahlungskontoId, z]));
  // Die Verbindung Depot → Konto steht in derselben Zuordnung; eine eigene Spalte braucht
  // es dafür nicht.
  const depots = depotdaten ? depotJeKonto(depotdaten.depots, zuordnungen) : new Map<string, Depotstand>();
  // Einmal je Konto gebündelt, statt für jedes Konto und jede Rechnung den ganzen Bestand
  // zu filtern: dieselben Ergebnisse (die Regeln filtern ohnehin nach `kontoId`, siehe
  // `buchungenJeKonto`), aber ein Gang über die Buchungen statt einem je Konto und Regel.
  const buchungenJe = buchungenJeKonto(buchungen);
  const ankerJe = ankerJeKonto(anker);

  return {
    zeilen: konten.map((konto): Kontozeile => {
      const eigene = buchungenJe.get(konto.id) ?? [];
      const juengster = juengsterAnker(ankerJe.get(konto.id) ?? [], konto.id);
      const depot = depots.get(konto.id);
      return {
        konto,
        bewegungen: istSummeKonto(eigene, konto.id),
        realerStand: realerKontostand(konto, eigene),
        online: zuordnungJeKonto.has(konto.id),
        // Nur gesetzt, wenn es etwas gibt: ein leeres Feld ginge über die Leitung als
        // eigener Eintrag (`kodierung.ts` trägt `undefined`), an fast jeder Zeile.
        ...(depot ? { depot: depot.aktuell ? { aktuell: depot.aktuell } : {} } : {}),
        ...(juengster ? { abweichung: ankerAbweichung(konto, eigene, juengster) } : {}),
      };
    }),
  };
}

/** Was der Kontoauszug zum gewählten Konto über die Liste hinaus zeigt. */
export interface Kontodetail {
  /**
   * Was die Bank kennt und noch nicht gebucht hat.
   *
   * Sie stehen ÜBER den Buchungen und nicht darin: eine Vormerkung ist keine Zahlung,
   * sondern eine Beobachtung mit Verfallsdatum — in ein bis drei Tagen ist sie eine
   * Buchung, oder sie ist weg. Sie zu zeigen ist die Voraussetzung dafür, dass jemand die
   * Zahl in der Liquiditätsvorschau nachvollziehen kann; eine Zahl, deren Herkunft man nicht
   * sieht, ist in einer Finanz-App schlimmer als eine fehlende.
   */
  readonly vormerkungen: readonly Vormerkung[];
  /** Das Depot dieses Kontos mit seinen Positionen — der Auszug eines Depot-Kontos. */
  readonly depot?: Depotstand;
}

/**
 * Vormerkungen und Depot EINES Kontos — wenn es gewählt ist (seit Leitung 10).
 *
 * Bis dahin standen beide für jedes Konto in der Kontoliste, die nach jeder Änderung neu
 * über die Leitung geht, und gezeigt wurde nur, was zum gewählten Konto gehört. `null`,
 * wenn es das Konto nicht gibt.
 */
export async function kontodetailLaden(
  deps: Pick<KontenDeps, "kontoRepo" | "kontozuordnungen" | "depotRepo" | "vormerkungRepo">,
  kontoId: string,
): Promise<Kontodetail | null> {
  if (typeof kontoId !== "string") throw new Error("Ungültige Frage nach einem Konto");
  const [konten, zuordnungen, depotdaten, alleVormerkungen] = await Promise.all([
    deps.kontoRepo.alle(),
    deps.kontozuordnungen(),
    deps.depotRepo ? depotsLaden({ depotRepo: deps.depotRepo }) : Promise.resolve(null),
    deps.vormerkungRepo?.alle() ?? Promise.resolve<Vormerkung[]>([]),
  ]);
  if (!konten.some((k) => k.id === kontoId)) return null;
  const depot = depotdaten ? depotJeKonto(depotdaten.depots, zuordnungen).get(kontoId) : undefined;
  return {
    vormerkungen: alleVormerkungen.filter((v) => v.zahlungskontoId === kontoId),
    ...(depot ? { depot: { depot: depot.depot, aktuell: depot.aktuell, positionen: depot.positionen } } : {}),
  };
}

/**
 * Eine Zeile des Kontoauszugs mit dem, woran man sie in der Liste wiedererkennt.
 *
 * **Sie trägt, was die Liste zeigt, und jedes Feld nur einmal** (seit Leitung 9). Bis dahin
 * stand neben der Buchung noch die ganze Registerzeile des Kerns (`RegisterZeile`): Datum,
 * Betrag, Kategorie, Quelle, Gegenkonto und Kennung zum zweiten Mal, dazu ein Charakter und
 * eine Bezeichnung, die die Liste nicht las, und der Verwendungszweck, den nur die Suche am
 * Ort der Daten braucht. Im Server-Betrieb ging das je Zeile über die Leitung. Was das
 * Register über die Buchung hinaus weiss, sind genau zwei Dinge: der laufende Saldo und ob
 * der Buchungstag noch vor uns liegt.
 *
 * Die Buchung bleibt ganz, auch mit Feldern, die die Liste nicht zeigt (`rohHash`,
 * `kategorieHerkunft` …): der Sammelweg schreibt die Buchungen zurück, die der Bildschirm
 * ihm gibt (`buchungenSammelbearbeiten`), und eine gekürzte verlöre dabei diese Felder.
 */
export interface Registerzeile {
  /** Die Buchung hinter der Zeile — jede Zeile des Gebuchten hat eine (`kontoRegister`). */
  readonly buchung: IstBuchung;
  /** Laufender Saldo NACH dieser Zeile, über das ganze Register des Kontos gerechnet. */
  readonly saldo: Cent;
  /** Gebucht, aber der Buchungstag liegt nach `heute` (siehe `RegisterZeile.zukuenftig`). */
  readonly zukuenftig: boolean;
  /**
   * Anzeigename. Die eigene Notiz gewinnt gegen den Empfänger aus dem Import — sonst
   * wäre eine von Hand vergebene Bezeichnung („Urlaub Norwegen") in der Liste unsichtbar,
   * und die Sammelbearbeitung schriebe ins Leere. Der Name der Bank bleibt: er steht im
   * Detail unter „Herkunft" und wird hier nur überlagert.
   */
  readonly bezeichnung: string;
  readonly kategorieName: string;
  /**
   * Gesetzt, wenn dieselbe Zahlung womöglich ein zweites Mal im Konto steht.
   *
   * Der Abruf bucht DIREKT ins Ledger und hat seit 2026-08-20 gar keine Vorstufe mehr,
   * in der man einen Zwilling abfangen könnte — auch die Verdachtsfälle nicht. Was
   * doppelt hereinkommt (überlappendes Abruffenster, dieselbe Zahlung aus zwei Quellen),
   * stünde sonst unbemerkt zweimal im Saldo. Deshalb wird beim LESEN geprüft, nicht
   * einmalig beim Schreiben: ein Verdacht vom Importtag gälte für den Stand von damals.
   *
   * Der DATEI-Import behält seine Vorstufe (die Import-Inbox) und prüft dort vorher —
   * eine Datei ist kein Kontoauszug, sie kann alt sein oder aus einer anderen App
   * stammen. Diese Markierung hier ist der Fang danach, nicht statt dessen.
   *
   * Geprüft wird über die Umsätze, nicht über die Ist-Buchungen — Empfänger,
   * Verwendungszweck und Quellen-ID stehen dort. Eine von Hand erfasste Buchung ohne
   * Import-Kontext kann deshalb nicht geprüft werden und trägt nie eine Markierung.
   * Umgekehrt zählt ein Umsatz nur, wenn seine Ist-Buchung im Ledger auch wirklich
   * (noch) steht.
   */
  readonly dublette?: Dublettenverdacht;
  /**
   * Der Vertrag, zu dem diese Zeile gehört — als Anbietername. Fehlt, wenn keiner.
   *
   * Im Auszug sah eine Vertragszahlung bis 2026-08-27 aus wie jede andere Ausgabe; die
   * Zuordnung stand zwar an der Buchung, aber nur der Dialog zeigte sie.
   */
  readonly vertragsname?: string;
  /**
   * Was die Zeile kaufmännisch ist — eine Einordnung, bei geteilten Buchungen die
   * verschiedenen ihrer Anteile. Leer bei einer Zeile ohne Buchung.
   *
   * Dieselbe Einordnung, aus der die Ergebnisrechnung der Übersicht rechnet
   * (`core/einordnung.ts`) — der Auszug ist die Stelle, an der man nachsieht, warum eine
   * Zahl dort so aussieht, und er darf darauf keine eigene Antwort haben.
   */
  readonly einordnung: readonly Buchungseinordnung[];
  /**
   * Stammt die Buchung aus einem Bankabruf? Nur die sind vor dem Löschen geschützt
   * (siehe Kopf); durchgesetzt wird es in `buchung/bankbuchung.ts`.
   */
  readonly ausBankabruf: boolean;
}

/**
 * Eine Zeile vor der Einordnung, mit dem, was nur die Suche braucht. Bleibt in dieser
 * Datei: der Verwendungszweck geht nicht mit hinaus (siehe `Registerzeile`).
 */
interface Zeilenstamm extends Omit<Registerzeile, "einordnung" | "vertragsname"> {
  readonly verwendungszweck: string;
}

/** Welche Art von Zeilen der Auszug zeigt. Eine Umbuchung ist weder Einnahme noch Ausgabe. */
export type Artfilter = "alle" | "einnahmen" | "ausgaben" | "umbuchung";

/**
 * Was vom Register gerade zu sehen sein soll — die Filterleiste des Kontoauszugs.
 *
 * Gefiltert wird über das GANZE Register, nicht über die geladene Seite: wer nach einem
 * Empfänger sucht, meint alle seine Zahlungen, auch die von vor zwei Jahren.
 */
export interface Registerfilter {
  /** Freitext über Name, Verwendungszweck, Kategorie und Betrag; leer heisst: alles. */
  readonly suche: string;
  readonly art: Artfilter;
  /** `"alle"`, `"__ohne"` (ohne Kategorie) oder eine Kategorie-ID. */
  readonly kategorie: string;
  /** Nur die Zeilen, die womöglich doppelt im Konto stehen. */
  readonly nurDubletten: boolean;
  /**
   * Wie der Bildschirm Beträge schreibt. Die Suche trifft einen Betrag in DERSELBEN
   * Schreibweise, in der er in der Liste steht („1.2" findet 1.234,56), und liest eine
   * Eingabe wie „12" in der Währung des Nutzers — beides hängt an seiner Einstellung, die
   * die Oberfläche kennt.
   */
  readonly waehrung: Waehrung;
  readonly locale: string;
}

/** Eine Kategorie, die im Register vorkommt — für die Auswahl in der Filterleiste. */
export interface Registerkategorie {
  readonly id: string;
  readonly name: string;
}

/**
 * Was für die ganze gefilterte Liste gilt, nicht für eine Zeile: Trefferzahl, Stand, Zahl der
 * Verdachtsfälle, die Kategorien der Filterleiste. Eine Seite trägt es, und die Nachfrage nach
 * einzelnen Zeilen auch (`Kontoauszugszeilen`) — eine Kategorie zu setzen, kann die Trefferzahl
 * und die Auswahl der Filterleiste ändern, ohne dass eine Seite neu geholt wird.
 */
export interface Kontoauszugskopf {
  /** Wie viele Zeilen des Registers zum Filter passen — über alle Seiten. */
  readonly treffer: number;
  /**
   * Wie viele Zeilen das Register ohne Filter hat. Unterscheidet „das Konto hat gar keine
   * Buchung" (dann sagt der Bildschirm, wie welche hereinkommen) von „keine passt".
   */
  readonly gebucht: number;
  /** Realer Stand jetzt = Anfangsbestand + Σ gebuchte Bewegungen. */
  readonly standHeute: Cent;
  /** Wie viele Zeilen des Registers einen Dublettenverdacht tragen — über alle Seiten. */
  readonly dublettenAnzahl: number;
  /**
   * Die Kategorien, die im Register vorkommen, nach Namen. Eine eigene kleine Liste: die
   * Auswahl soll anbieten, was es in diesem Konto gibt, und das weiss nur, wer das ganze
   * Register sieht.
   */
  readonly kategorien: readonly Registerkategorie[];
}

/** Ein Ausschnitt des Kontoauszugs — und was die Filterleiste und der Kopf dazu brauchen. */
export interface Kontoauszugsseite extends Kontoauszugskopf {
  /** Die Zeilen der Seite, neueste zuerst, jede mit ihrem laufenden Saldo. */
  readonly zeilen: readonly Registerzeile[];
  /** Ab der wievielten Zeile der Treffer diese Seite beginnt. */
  readonly ab: number;
}

/**
 * Bestimmte Zeilen des Kontoauszugs unter dem Filter des Bildschirms — die Antwort, mit der er
 * nach einer Änderung an diesen Zeilen nur sie austauscht (`kontoauszugzeilenLaden`).
 */
export interface Kontoauszugszeilen {
  /**
   * Die gefragten Zeilen, die zum Filter passen, je mit ihrer Stelle unter den Treffern
   * (neueste zuerst, ab 0). Eine gefragte Zeile, die fehlt, passt nicht (mehr) oder steht
   * nicht auf diesem Konto.
   */
  readonly zeilen: readonly { readonly zeile: Registerzeile; readonly stelle: number }[];
  /** Was danach für die ganze Liste gilt. */
  readonly kopf: Kontoauszugskopf;
}

/**
 * Das Gebuchte EINES Kontos, neueste Zeile zuerst, ein Ausschnitt davon.
 *
 * Gerechnet wird über das ganze Register: der laufende Saldo je Zeile beginnt beim
 * Anfangsbestand und läuft über jede Buchung des Kontos, und Suche und Filter sehen jede
 * Zeile — geliefert wird nur die gewünschte Seite der Treffer. `null`, wenn es das Konto
 * nicht gibt.
 *
 * Die geplanten Fälligkeiten standen bis 2026-08-27 mit im Register und sind in die
 * Übersicht gewandert (`vorschauAlleKonten`); `heute` entscheidet nur noch, welche
 * gebuchte Zeile ihren Tag noch vor sich hat.
 */
export async function kontoauszugLaden(
  deps: KontenDeps,
  kontoId: string,
  filter: Registerfilter,
  seite: Seitenwahl,
  heute: string,
): Promise<Kontoauszugsseite | null> {
  seitePruefen(seite);
  const register = await registerLaden(deps, kontoId, heute);
  if (!register) return null;
  const { alle, kategorieNamen } = register;

  const treffer = trefferVon(alle, filter);
  const ausschnitt = treffer.slice(seite.ab, seite.ab + seite.anzahl);
  return {
    zeilen: await einordnen(deps, register, ausschnitt),
    ab: seite.ab,
    ...kopfVon(alle, treffer, register.standHeute, kategorieNamen),
  };
}

/**
 * Die Zeilen des Registers, die zum Filter passen — neueste zuerst: wer einen Auszug öffnet,
 * sucht fast immer etwas Junges. Das Register selbst ist chronologisch, weil der laufende
 * Saldo vom Anfangsbestand her läuft.
 */
function trefferVon(alle: readonly Zeilenstamm[], filter: Registerfilter): Zeilenstamm[] {
  return alle.filter(registerfilter(filter)).reverse();
}

/** Was für die ganze gefilterte Liste gilt — eine Seite und die Nachfrage nach Zeilen rechnen es gleich. */
function kopfVon(
  alle: readonly Zeilenstamm[],
  treffer: readonly Zeilenstamm[],
  standHeute: Cent,
  kategorieNamen: ReadonlyMap<string, string>,
): Kontoauszugskopf {
  const imRegister = new Set<string>();
  for (const r of alle) if (r.buchung.kategorieId) imRegister.add(r.buchung.kategorieId);
  return {
    treffer: treffer.length,
    gebucht: alle.length,
    standHeute,
    dublettenAnzahl: alle.filter((r) => r.dublette).length,
    kategorien: [...imRegister]
      .map((id) => ({ id, name: kategorieNamen.get(id) ?? "?" }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/**
 * Bestimmte Zeilen des Kontoauszugs unter dem Filter des Bildschirms, gerechnet wie in
 * `kontoauszugLaden` — nach einer Änderung, die nur diese Zeilen betrifft (Leitung 9, mit
 * Filter und Kopf seit Leitung 11).
 *
 * Wofür: eine Kategorie, eine Notiz, ein Vertrag, die Rücklage einer Buchung oder der
 * Prüf-Marker ändern eine Zeile, aber weder Saldo noch Reihenfolge des Auszugs
 * (`Reichweite` in `aenderungsmeldung.ts`). Bis dahin holte der Bildschirm danach die
 * Kontoliste und alle geladenen Seiten neu — im Server-Betrieb zwei der teuersten Aufrufe, für
 * eine Zeile. Jetzt fragt er nach genau diesen Zeilen und tauscht sie aus
 * (`useSeitenweise.abgleichen`).
 *
 * **Der Filter kommt mit, damit die Oberfläche nichts nachrechnet.** Eine Kategorie zu setzen,
 * kann eine Zeile aus dem Filter nehmen (oder hinein), die Notiz ist der Name, den die Suche
 * liest. Ob eine Zeile noch passt, entscheidet deshalb diese Funktion mit derselben Regel wie
 * eine Seite: eine gefragte Zeile, die nicht zurückkommt, passt nicht mehr. Und der Kopf kommt
 * mit, weil sich Trefferzahl, Verdachtsfälle und die Kategorien der Filterleiste dabei ändern
 * können. Die Stelle jeder Zeile unter den Treffern sagt dem Bildschirm, ob eine Zeile, die
 * neu in den Filter kam, in den geladenen Teil gehört.
 *
 * Gerechnet wird über das ganze Register, nicht über die eine Buchung: der laufende Saldo,
 * der Dublettenverdacht und der Name hängen an Buchungen und Belegen daneben, und die Zeile
 * soll dieselbe sein, die ein volles Neuladen brächte (`kontoauszugSeiten.test.ts`).
 *
 * Geliefert wird in der Reihenfolge der Treffer; eine Kennung, die nicht auf diesem Konto
 * steht, fehlt. Die Antwort wächst mit der Frage, nicht mit dem Bestand. `null`, wenn es das
 * Konto nicht gibt.
 */
export async function kontoauszugzeilenLaden(
  deps: KontenDeps,
  kontoId: string,
  istIds: readonly string[],
  filter: Registerfilter,
  heute: string,
): Promise<Kontoauszugszeilen | null> {
  // Kommt im Server-Betrieb von aussen; eine Liste aus Kennungen und sonst nichts.
  if (!Array.isArray(istIds) || istIds.some((id) => typeof id !== "string")) {
    throw new Error("Ungültige Frage nach Zeilen des Kontoauszugs");
  }
  const register = await registerLaden(deps, kontoId, heute);
  if (!register) return null;
  const gefragt = new Set(istIds);
  const treffer = trefferVon(register.alle, filter);
  const passende = treffer.flatMap((r, stelle) => (gefragt.has(r.buchung.id) ? [{ r, stelle }] : []));
  const eingeordnet = await einordnen(deps, register, passende.map((p) => p.r));
  return {
    zeilen: eingeordnet.map((zeile, i) => ({ zeile, stelle: passende[i].stelle })),
    kopf: kopfVon(register.alle, treffer, register.standHeute, register.kategorieNamen),
  };
}

/** Das ganze Register eines Kontos, jede Zeile ohne Einordnung — was Seite und Zeilen teilen. */
interface Registerstand {
  readonly konten: readonly Zahlungskonto[];
  readonly kategorien: readonly Kategorie[];
  readonly kategorieNamen: ReadonlyMap<string, string>;
  /** Die Verträge, einmal gelesen: Vertragsname und Einordnung der Zeilen brauchen beide. */
  readonly vertraege: readonly Vertrag[];
  /** Chronologisch, wie das Register selbst. */
  readonly alle: readonly Zeilenstamm[];
  readonly standHeute: Cent;
}

/**
 * Die Basis des Kontoauszugs für EIN Konto — was Seite und einzelne Zeilen teilen.
 *
 * **Gelesen wird, was dieses Konto braucht** (seit 2026-12-13). Bis dahin kamen alle
 * Buchungen, alle Belege, alle Läufe und alle Vertragszuordnungen des Bestands, und daraus
 * wurde das eine Konto herausgefiltert; im Server-Betrieb las das nach jedem Schreiben den
 * ganzen Bestand kalt. Jetzt, mit demselben Ergebnis wie über den Bestand
 * (`kontoauszugGezielt.test.ts`):
 *
 * - **die Buchungen des Kontos** (`nachKonto`): Register und laufender Saldo laufen über jede
 *   Buchung des Kontos und über keine andere (`kontoRegister` filtert nach `kontoId`), in
 *   derselben Reihenfolge wie `alle()`;
 * - **die Belege an diesen Buchungen samt dem Umfeld der Dublettenprüfung**
 *   (`umfeldDesKontos`): Name und Verwendungszweck einer Zeile stehen am Beleg ihrer Buchung
 *   (`belegZuBuchung`, der erste gewinnt — das Umfeld kommt in der Reihenfolge von `alle()`),
 *   und `ledgerVerdacht` mit `nurFuer` liest über andere Konten nur die Kontogruppen, in denen
 *   eine dieser Buchungen einen Beleg hat, und die Belege mit einer ihrer Quellzeilen
 *   (Begründung dort und an `BelegeImUmfeld`);
 * - **ob die Buchungen der übrigen Belege noch stehen** (`vorhandene`): mehr fragt
 *   `ledgerVerdacht` über das Ledger nicht;
 * - **die Läufe dieser Belege** (`nachIds`): ob eine Zeile aus einem Bankabruf kam, steht am
 *   Lauf ihres Belegs.
 *
 * Die Freigaben („kein Duplikat") kommen ganz: es sind wenige, von Hand gesetzte Paare, und
 * eine Frage mit allen Belegen des Kontos als Liste kostete mehr als die Tabelle. Konten,
 * Kategorien und Verträge sind Stammbestand und wachsen nicht mit den Buchungen.
 */
async function registerLaden(deps: KontenDeps, kontoId: string, heute: string): Promise<Registerstand | null> {
  const [konten, eigene, kategorien, umsaetze, freigaben, vertraege] = await Promise.all([
    deps.kontoRepo.alle(),
    deps.ledger.nachKonto(kontoId),
    deps.kategorieRepo.alle(),
    deps.umsatzRepo.umfeldDesKontos(kontoId),
    deps.freigabeRepo.alle(),
    deps.vertragRepo.alle(),
  ]);
  const konto = konten.find((k) => k.id === kontoId);
  if (!konto) return null;

  const register = kontoRegister(konto, eigene, heute);
  const buchungJeId = new Map(eigene.map((b) => [b.id, b]));
  const kategorieNamen = new Map(kategorien.map((k) => [k.id, k.name]));
  const umsatzZuBuchung = belegZuBuchung(umsaetze);
  // Die Buchungen, an denen ein Beleg des Umfelds hängt und die nicht auf diesem Konto
  // stehen: ob es sie noch gibt, fragt das Ledger, ohne sie zu laden. Und die Läufe nur der
  // Belege an Buchungen dieses Kontos — nur an ihnen wird nach dem Bankabruf gefragt.
  const fremde = new Set<string>();
  const eigeneLaeufe = new Set<string>();
  for (const u of umsaetze) {
    if (!u.istbuchungId) continue;
    if (buchungJeId.has(u.istbuchungId)) eigeneLaeufe.add(u.laufId);
    else fremde.add(u.istbuchungId);
  }
  const [vorhandeneFremde, laeufe] = await Promise.all([
    fremde.size > 0 ? deps.ledger.vorhandene([...fremde]) : Promise.resolve(new Set<string>()),
    eigeneLaeufe.size > 0 ? deps.laufRepo.nachIds([...eigeneLaeufe]) : Promise.resolve<ImportLauf[]>([]),
  ]);
  // Das Urteil nur über die Buchungen dieses Kontos (`nurFuer`): dasselbe, als hätte man es
  // über den ganzen Bestand gerechnet (siehe `ledgerVerdacht`). Ob ein Beleg noch eine Buchung
  // hat, gilt für JEDEN Beleg des Umfelds — einer kann auf eine Buchung zeigen, die
  // inzwischen auf einem anderen Konto steht.
  const dublettenverdacht = ledgerVerdacht(
    umsaetze,
    new Set([...buchungJeId.keys(), ...vorhandeneFremde]),
    freigegebenePaare(freigaben),
    new Set(buchungJeId.keys()),
  );
  const abrufLaeufe = new Set(laeufe.filter((l) => ABRUF_QUELLEN.has(l.quelle)).map((l) => l.id));
  const ausBankabruf = new Set<string>();
  for (const u of umsaetze) {
    if (u.istbuchungId && abrufLaeufe.has(u.laufId)) ausBankabruf.add(u.istbuchungId);
  }

  // Erst jede Zeile ohne Einordnung: Suche und Filter brauchen sie nicht, und sie für die
  // ganze Liste zu rechnen kostete, was nur die Seite braucht. Ebenso den Vertragsnamen: die
  // Suche liest ihn nicht, er kommt mit der Einordnung (`einordnen`).
  const alle = register.gebucht.flatMap((zeile): Zeilenstamm[] => {
    // Jede Zeile des Gebuchten kommt aus einer Buchung dieses Kontos (`kontoRegister`).
    const buchung = zeile.istId ? buchungJeId.get(zeile.istId) : undefined;
    if (!buchung) return [];
    const umsatz = umsatzZuBuchung.get(buchung.id);
    const dublette = dublettenverdacht.get(buchung.id);
    return [{
      buchung,
      saldo: zeile.saldo,
      zukuenftig: !!zeile.zukuenftig,
      // Dieselbe Namensregel wie in jeder Buchungsliste (`buchungsname`: Notiz →
      // Empfänger → Verwendungszweck), danach „Umbuchung" für ein Bein ohne beides.
      bezeichnung: zeilenname(buchung, umsatz),
      verwendungszweck: umsatz?.verwendungszweck ?? "",
      kategorieName: buchung.kategorieId ? kategorieNamen.get(buchung.kategorieId) ?? "" : "",
      // Nur gesetzt, wenn es etwas gibt: ein leeres Feld ginge über die Leitung als eigener
      // Eintrag (`kodierung.ts` trägt `undefined`), an fast jeder Zeile.
      ...(dublette ? { dublette } : {}),
      ausBankabruf: ausBankabruf.has(buchung.id),
    }];
  });
  return { konten, kategorien, kategorieNamen, vertraege, alle, standHeute: register.standHeute };
}

/**
 * Gibt den Zeilen ihre Einordnung und ihren Vertragsnamen — und lässt dabei weg, was nur die
 * Suche brauchte.
 *
 * Beides nur für die gelieferten Zeilen, und dafür nur deren Zuordnungen (Vertrag und
 * Rücklage). Die Einordnung hängt an der einzelnen Buchung, ihren eigenen Zuordnungen und am
 * Stammbestand (Kategorien, Budgets, Verträge, Rücklagen und ihre Ausbuchungen), nie an
 * anderen Buchungen (`einordner`, `zustaendigkeit`) — für eine Seite oder eine Zeile
 * gerechnet ist sie dieselbe wie für den ganzen Bestand. Ein Budget zählt zwar Buchungen
 * aller Konten, aber nicht hier: welche Art eine Zeile hat, fragt nur, ob ein Budget an
 * ihrer Kategorie hängt, nicht, wie viel davon verbraucht ist.
 */
async function einordnen(
  deps: KontenDeps,
  register: Registerstand,
  zeilen: readonly Zeilenstamm[],
): Promise<Registerzeile[]> {
  const ids = zeilen.map((r) => r.buchung.id);
  const [budgets, ruecklagenbestand, vertragszuordnungen] = await Promise.all([
    deps.budgetRepo.alle(),
    ruecklagenbestandZuBuchungenLaden(deps.ruecklagenRepo, deps.ruecklagenzuordnungRepo, ids),
    ids.length > 0 ? deps.zuordnungRepo.zuBuchungen(ids) : Promise.resolve<Vertragszuordnung[]>([]),
  ]);
  const vertragsnamen = vertragsbindung(vertragszuordnungen, register.vertraege).namen;
  const einordnungen = einordnungJeBuchung({
    buchungen: zeilen.map((r) => r.buchung),
    kategorien: [...register.kategorien], budgets, konten: [...register.konten],
    zuordnungen: vertragszuordnungen, vertraege: register.vertraege,
    ...ruecklagenbestand,
  });
  return zeilen.map(({ verwendungszweck: _nurFuerDieSuche, ...r }) => {
    const vertragsname = vertragsnamen.get(r.buchung.id);
    return {
      ...r,
      // Nur gesetzt, wenn es einen gibt — wie `dublette`.
      ...(vertragsname ? { vertragsname } : {}),
      einordnung: einordnungVon(einordnungen, r.buchung.id),
    };
  });
}

/** Was der Filter von einer Zeile liest — mehr muss niemand bauen, der ihn benutzt. */
export type Filterzeile = Pick<Zeilenstamm, "buchung" | "bezeichnung" | "verwendungszweck" | "kategorieName" | "dublette">;

/**
 * Passt eine Zeile zum Filter? Dieselben vier Fragen, die bis 2026-12-07 die Oberfläche
 * selbst stellte (`useRegisterfilter`), in derselben Reihenfolge.
 */
export function registerfilter(f: Registerfilter): (r: Filterzeile) => boolean {
  const q = f.suche.trim().toLowerCase();
  // „12,50" soll die Zeile über 12,50 € finden, egal ob sie ein Zu- oder Abfluss ist.
  // Zwei Wege nebeneinander, weil beide gebraucht werden: der geparste Betrag trifft
  // exakt (auch „12" → 12,00), der formatierte Text erlaubt das Suchen nach Anfängen
  // („1.2" findet 1.234,56). Nur der Text allein hätte „12" nie auf 12,00 gebracht.
  const qBetrag = f.suche.trim() ? parseBetrag(f.suche.trim(), f.waehrung) : null;
  return (r) => {
    const z = r.buchung;
    if (f.nurDubletten && !r.dublette) return false;
    if (f.kategorie === "__ohne" ? !!z.kategorieId : f.kategorie !== "alle" && z.kategorieId !== f.kategorie) return false;
    if (f.art === "umbuchung" && !z.gegenkontoId) return false;
    if (f.art === "einnahmen" && !(z.betrag > 0 && !z.gegenkontoId)) return false;
    if (f.art === "ausgaben" && !(z.betrag < 0 && !z.gegenkontoId)) return false;
    if (q) {
      const betragText = geldFormatieren(Math.abs(z.betrag), { waehrung: f.waehrung, locale: f.locale });
      const heu = `${r.bezeichnung} ${r.verwendungszweck} ${r.kategorieName} ${betragText}`.toLowerCase();
      const trifftBetrag = qBetrag != null && Math.abs(z.betrag) === Math.abs(qBetrag);
      if (!heu.includes(q) && !trifftBetrag) return false;
    }
    return true;
  };
}

/** Eine Seite des Dublettenvergleichs — alles, was zu einer Zeile gehört. */
export interface Vergleichsseite {
  readonly buchung: IstBuchung;
  readonly umsatz?: Umsatz;
  /** Der Lauf, aus dem sie kam: dieselbe Zahlung aus Datei und Abruf ist genau der Fall. */
  readonly lauf?: ImportLauf;
  /** Dann lässt sie sich nicht entfernen. */
  readonly vonDerBank: boolean;
  readonly kontoName: string;
  readonly kategorieName: string;
}

/** Zwei verdächtige Zeilen nebeneinander, die ältere links, und warum sie verdächtig sind. */
export interface Dublettenvergleich {
  readonly links: Vergleichsseite;
  readonly rechts: Vergleichsseite;
  readonly verdacht: Dublettenverdacht;
}

/**
 * Der Vergleich zu einer Zeile mit Dublettenverdacht — wenn jemand ihn öffnet.
 *
 * Der Zwilling kann auf einer Seite des Auszugs stehen, die nicht geladen ist, oder auf
 * einem anderen Konto; deshalb sucht ihn der Use-Case und nicht die Oberfläche. `null`,
 * wenn die Zeile keinen Verdacht (mehr) trägt oder ihr Zwilling nicht mehr im Ledger
 * steht — dann hätte der Dialog nur eine Spalte.
 */
export async function dublettenvergleichLaden(
  deps: Pick<KontenDeps, "kontoRepo" | "ledger" | "kategorieRepo" | "umsatzRepo" | "laufRepo" | "freigabeRepo">,
  istId: string,
): Promise<Dublettenvergleich | null> {
  const [konten, buchungen, kategorien, umsaetze, laeufe, freigaben] = await Promise.all([
    deps.kontoRepo.alle(),
    deps.ledger.alle(),
    deps.kategorieRepo.alle(),
    deps.umsatzRepo.alle(),
    deps.laufRepo.alle(),
    deps.freigabeRepo.alle(),
  ]);
  // Das Urteil nur für diese eine Buchung (`nurFuer`): dasselbe wie über den Bestand
  // gerechnet, ohne den Paarvergleich der Konten, auf denen sie keinen Beleg hat.
  const verdacht = ledgerVerdacht(umsaetze, new Set(buchungen.map((b) => b.id)), freigegebenePaare(freigaben), new Set([istId])).get(istId);
  const buchung = buchungen.find((b) => b.id === istId);
  const zwilling = verdacht?.zwillingIstId ? buchungen.find((b) => b.id === verdacht.zwillingIstId) : undefined;
  if (!verdacht || !buchung || !zwilling) return null;

  const umsatzZuBuchung = belegZuBuchung(umsaetze);
  const kontoNamen = new Map(konten.map((k) => [k.id, k.bezeichnung]));
  const kategorieNamen = new Map(kategorien.map((k) => [k.id, k.name]));
  const seite = (b: IstBuchung): Vergleichsseite => {
    const u = umsatzZuBuchung.get(b.id);
    return {
      buchung: b,
      umsatz: u,
      lauf: u ? laeufe.find((l) => l.id === u.laufId) : undefined,
      vonDerBank: !!u && hatBankbeleg(u),
      kontoName: kontoNamen.get(b.kontoId) ?? "",
      kategorieName: b.kategorieId ? kategorieNamen.get(b.kategorieId) ?? "" : "",
    };
  };
  // Die ältere Zeile steht links: eine Leserichtung, die nicht davon abhängt, welche der
  // beiden man angeklickt hat.
  const [links, rechts] = buchung.datum <= zwilling.datum ? [buchung, zwilling] : [zwilling, buchung];
  return { links: seite(links), rechts: seite(rechts), verdacht };
}

/**
 * Der ganze Buchungsbestand mit seinen Belegen — für Leser im selben Prozess.
 *
 * Die Werkzeuge für Agenten (`server/mcp/`) suchen und summieren über alle Buchungen und
 * laufen im Prozess des Servers, ohne Leitung dazwischen. Bis 2026-12-07 nahmen sie dafür
 * die Kontensicht, die damals alles trug. **Keine Oberfläche bekommt das**: über die
 * Leitung geht er nicht (`leitung/aufrufe.ts`), und eine Oberfläche, die ihn lokal holte,
 * rechnete wieder selbst über den Bestand (`adapters/ui/CLAUDE.md`, „Die Oberfläche zeigt
 * nur an"; geprüft in `architektur.test.ts`).
 */
export interface Buchungsbestand {
  readonly buchungen: readonly IstBuchung[];
  readonly kategorien: readonly Kategorie[];
  readonly kontoNamen: ReadonlyMap<string, string>;
  /** Buchungs-ID → Umsatz: Empfänger und Zweck stehen dort, nicht an der Buchung. */
  readonly umsatzZuBuchung: ReadonlyMap<string, Umsatz>;
}

export async function buchungsbestandLaden(
  deps: Pick<KontenDeps, "kontoRepo" | "ledger" | "kategorieRepo" | "umsatzRepo">,
): Promise<Buchungsbestand> {
  const [konten, buchungen, kategorien, umsaetze] = await Promise.all([
    deps.kontoRepo.alle(),
    deps.ledger.alle(),
    deps.kategorieRepo.alle(),
    deps.umsatzRepo.alle(),
  ]);
  return {
    buchungen,
    kategorien,
    kontoNamen: new Map(konten.map((k) => [k.id, k.bezeichnung])),
    umsatzZuBuchung: belegZuBuchung(umsaetze),
  };
}
