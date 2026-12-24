// Konten-Sichten — das Register eines Kontos und der Vergleich eines Verdachts.
//
// **Je Frage ein Use-Case**, seitenweise und fertig gerechnet (`adapters/ui/CLAUDE.md`, „Die
// Oberfläche zeigt nur an"). Die Seiten selbst stehen in `kontoseiten.ts`; hier liegt, was sie
// vom Register eines Kontos brauchen, und `dublettenvergleichLaden` mit den beiden Seiten
// eines Verdachts, wenn jemand ihn öffnet.
//
// Dazu die Frage „darf diese Zeile gelöscht
// werden?". Sie hing bis 2026-08-19 am KONTO — alles auf einem Konto mit Bankverbindung
// war tabu, also auch das, was per Dateiimport dorthin kam. Die Bank kennt diese Zeilen
// gar nicht und holt sie nicht zurück; ohne Löschweg blieb eine falsch importierte Zeile
// für immer im Saldo. Richtig ist die HERKUNFT, und die steht am Import-Lauf — also an
// einer Stelle, die eine Tabellenspalte nicht kennen kann. Gezeigt wird sie hier, gehalten
// in `buchung/bankbuchung.ts`.
//
// **Liegt direkt in `src/application/`, weil sie bereichsübergreifend zusammenzieht:** das
// Konto (`konten`), seine Belege und Läufe (`import`), den Dublettenverdacht (`dubletten`) und
// die Buchungen (`buchung`). Im Bereich `konten` kannte das Konto alles über ihm.

import { belegZuBuchung } from "./buchung/belegZuBuchung";
import {
  geldFormatieren,
  parseBetrag,
  type IstBuchung,
  type Kategorie,
  type Waehrung,
} from "../core";
import { ABRUF_QUELLEN, hatBankbeleg, type ImportLauf, type Umsatz } from "./import";
import {
  freigegebenePaare,
  ledgerVerdacht,
  type Dublettenverdacht,
} from "./dubletten/dublettensicht";
import type {
  DublettenfreigabeRepository,
  ImportLaufRepository,
  KategorieRepository,
  LedgerPort,
  UmsatzRepository,
  ZahlungskontoRepository,
} from "./ports";
import { type Seitenwahl } from "./seitenwahl";

export type { Seitenwahl };

// Der Verdacht selbst steht in `dublettensicht` — die Regel gilt für alle Anzeigen
// gemeinsam, nicht nur fürs Register.
export type { Dublettenverdacht };

// Welche Quelle ein Abruf ist, steht am Lauf (`import/importLauf.ts`) und wird hier nur
// weitergereicht: die Sicht wendet die Regel an, sie besitzt sie nicht.
export { ABRUF_QUELLEN };

/** Die Ports der Konten-Sichten. */
export interface KontenDeps {
  readonly kontoRepo: ZahlungskontoRepository;
  readonly ledger: LedgerPort;
  readonly kategorieRepo: KategorieRepository;
  readonly umsatzRepo: UmsatzRepository;
  readonly laufRepo: ImportLaufRepository;
  /** Die von Hand gesetzten „ist kein Duplikat"-Entscheidungen. */
  readonly freigabeRepo: DublettenfreigabeRepository;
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
  /**
   * Wie der Bildschirm Beträge schreibt. Die Suche trifft einen Betrag in DERSELBEN
   * Schreibweise, in der er in der Liste steht („1.2" findet 1.234,56), und liest eine
   * Eingabe wie „12" in der Währung des Nutzers — beides hängt an seiner Einstellung, die
   * die Oberfläche kennt.
   */
  readonly waehrung: Waehrung;
  readonly locale: string;
}

/** Was der Filter von einer Zeile liest — mehr muss niemand bauen, der ihn benutzt. */
export interface Filterzeile {
  readonly buchung: IstBuchung;
  /** Der Name, unter dem sie in der Liste steht (`zeilenname`). */
  readonly bezeichnung: string;
  readonly verwendungszweck: string;
  readonly kategorieName: string;
}

/**
 * Passt eine Zeile zum Filter? Erst die Art, dann die Suche.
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
