// Use-Case „Verbuchen": macht aus bestätigten Entwurfs-Umsätzen Ist-Buchungen im Ledger
// (wirkt auf Salden/Liquidität). Pro Umsatz eine einseitige Ist-Buchung auf seinem Konto —
// auch Umbuchungen (Charakter Umschichtung, ohne Kategorie): −500 Giro / +500 Tagesgeld
// stimmen pro Konto und zählen nicht in Budgets/Analysen. Der Roh-Hash wandert mit, damit
// ein späterer Bankimport gegen die verbuchte Zeile deduppen kann.
//
// Verbucht werden nur Umsätze im Status „neu" MIT Vorschlag (Kategorie oder Umbuchung);
// unkategorisierte werden übersprungen und bleiben in der Inbox.

import { tageBis, type IstBuchung } from "../../core";
import type { LedgerPort, UmsatzRepository } from "../ports";
import { verbuchen, type Umsatz } from "../import/umsatz";

/** Toleranz für die Datums-Differenz beim Paaren — die zwei Beine eines Übertrags zwischen
 *  zwei Banken werden oft an leicht verschiedenen Tagen gebucht. */
const MAX_PAAR_TAGE = 3;

export interface VerbuchenDeps {
  readonly ledgerRepo: LedgerPort;
  readonly umsatzRepo: UmsatzRepository;
  readonly id: () => string;
  /**
   * Auch Zeilen ohne Kategorievorschlag buchen.
   *
   * Der Bankabruf braucht das (seit 2026-08-19 bucht er direkt): was die Bank meldet,
   * IST geflossen — ob die Kategorisierung dafür schon einen Vorschlag hat, ändert daran
   * nichts, und eine Buchung ohne Kategorie ist überall im System ein normaler Zustand.
   *
   * Die Review-Inbox lässt es AUS: dort heisst „verbuchen" ausdrücklich „das, was ich
   * durchgesehen habe", und ungeprüfte Zeilen sollen dort liegen bleiben.
   */
  readonly auchOhneKategorie?: boolean;
  /**
   * Die erzeugten Buchungen als „noch anzusehen" vormerken.
   *
   * Ein eigenes Flag neben `auchOhneKategorie`, obwohl es heute derselbe Aufrufer setzt:
   * die beiden beantworten verschiedene Fragen. Das eine sagt, ob eine Zeile OHNE
   * Kategorie gebucht werden darf, das andere, ob sie ungesehen im Saldo landet. Sie
   * fallen nur zusammen, solange der Abruf der einzige Weg am Menschen vorbei ist.
   */
  readonly zumPruefenVormerken?: boolean;
}

export interface VerbuchenErgebnis {
  readonly verbucht: number;
  readonly uebersprungen: number;
  /** Anzahl gepaarter Umbuchungen (verknüpfte Doppelbuchungen). */
  readonly umbuchungen: number;
}

/** Verbuchbar = im Status „neu"; ein Vorschlag ist nur nötig, wenn er verlangt wird. */
function verbuchbar(u: Umsatz, auchOhneKategorie = false): boolean {
  return u.status === "neu" && (auchOhneKategorie || !!u.vorschlag);
}

/**
 * Paart die zwei Beine importierter Umbuchungen (Finanzguru liefert keinen
 * Verknüpfungsschlüssel): exakt entgegengesetzter Betrag, zwei VERSCHIEDENE eigene Konten,
 * Buchungstag höchstens MAX_PAAR_TAGE auseinander (Beine werden oft versetzt gebucht), beide
 * als Umbuchung vorgeschlagen. Deterministisch (stabil sortiert, greedy, nächstes Datum
 * bevorzugt). Liefert die Paare (Abgang zuerst) und alle übrigen Umsätze einzeln.
 */
/**
 * Kann `b` das Gegenbein von `a` sein? Gegenbetrag, ANDERES eigenes Konto, Buchungstag
 * höchstens `MAX_PAAR_TAGE` auseinander — Beine werden oft versetzt gebucht.
 *
 * Öffentlich, weil der Buchungsdialog dieselbe Frage stellt, bevor irgendetwas gebucht
 * ist: wer eine Umbuchung von A nach B bestätigen will, während beide Beine noch
 * Entwürfe sind, braucht die Regel schon dort (`gegenbeinkandidatenLaden`). Zwei
 * Formulierungen derselben Regel wären die Sorte Doppelung, die irgendwann auseinanderläuft.
 */
export function passtAlsGegenbein(a: Umsatz, b: Umsatz): boolean {
  return (
    b.id !== a.id &&
    b.betrag === -a.betrag &&
    b.zahlungskontoId !== a.zahlungskontoId &&
    Math.abs(tageBis(a.buchungstag, b.buchungstag)) <= MAX_PAAR_TAGE
  );
}

/**
 * Das wahrscheinlichste Gegenbein aus einer Menge von Entwürfen — das mit dem nächsten
 * Buchungstag. `undefined`, wenn keines passt.
 */
export function gegenbeinFuer(a: Umsatz, kandidaten: readonly Umsatz[]): Umsatz | undefined {
  let best: Umsatz | undefined;
  let bestAbstand = Infinity;
  for (const b of kandidaten) {
    if (!passtAlsGegenbein(a, b)) continue;
    const abstand = Math.abs(tageBis(a.buchungstag, b.buchungstag));
    if (abstand < bestAbstand) {
      best = b;
      bestAbstand = abstand;
    }
  }
  return best;
}

export function paareUmbuchungen(
  umsaetze: readonly Umsatz[],
): { paare: [Umsatz, Umsatz][]; einzeln: Umsatz[] } {
  const istUmbuchung = (u: Umsatz) => verbuchbar(u) && u.vorschlag!.quelle === "umbuchung";
  const kandidaten = [...umsaetze].filter(istUmbuchung).sort(
    (a, b) =>
      a.buchungstag.localeCompare(b.buchungstag) ||
      a.betrag - b.betrag ||
      a.zahlungskontoId.localeCompare(b.zahlungskontoId) ||
      a.id.localeCompare(b.id),
  );

  const verwendet = new Set<string>();
  const paare: [Umsatz, Umsatz][] = [];

  /** Alle noch freien Gegenbeine zu `a`: Gegenbetrag, anderes Konto, Abstand ≤ MAX. */
  const partnerVon = (a: Umsatz): Umsatz[] =>
    kandidaten.filter((b) => passtAlsGegenbein(a, b) && !verwendet.has(b.id));

  const paaren = (a: Umsatz, b: Umsatz) => {
    verwendet.add(a.id);
    verwendet.add(b.id);
    paare.push(a.betrag < 0 ? [a, b] : [b, a]); // Abgang (−) zuerst
  };

  // Runde 1 — ZWANGSPAARE zuerst: Beine mit genau einem möglichen Partner.
  //
  // Reine Gier griff hier daneben: laufen am selben Tag A→C und C→B über denselben Betrag,
  // nahm der erste Kandidat irgendein passendes Gegenbein und erzeugte das Paar A↔B — einen
  // Übertrag, den es nie gab, plus zwei verwaiste Beine. Wer nur eine Möglichkeit hat, muss
  // sie bekommen, bevor jemand mit mehreren Auswahl trifft.
  let fortschritt = true;
  while (fortschritt) {
    fortschritt = false;
    for (const a of kandidaten) {
      if (verwendet.has(a.id)) continue;
      const moeglich = partnerVon(a);
      if (moeglich.length === 1) {
        paaren(a, moeglich[0]);
        fortschritt = true;
      }
    }
  }

  // Runde 2 — der Rest: nächstliegendes Gegenbein.
  for (const a of kandidaten) {
    if (verwendet.has(a.id)) continue;
    let best: Umsatz | undefined;
    let bestAbstand = Infinity;
    for (const b of partnerVon(a)) {
      const abstand = Math.abs(tageBis(a.buchungstag, b.buchungstag));
      if (abstand < bestAbstand) {
        best = b;
        bestAbstand = abstand;
      }
    }
    if (best) paaren(a, best);
  }

  const einzeln = umsaetze.filter((u) => !verwendet.has(u.id));
  return { paare, einzeln };
}

export async function umsaetzeVerbuchen(
  umsaetze: readonly Umsatz[],
  deps: VerbuchenDeps,
): Promise<VerbuchenErgebnis> {
  let verbucht = 0;
  let uebersprungen = 0;
  let umbuchungen = 0;

  const { paare, einzeln } = paareUmbuchungen(umsaetze);

  // 1. Gepaarte Umbuchungen → verknüpfte Doppelbuchung (transferId + Gegenkonto).
  for (const [ab, zu] of paare) {
    const transferId = deps.id();
    const istAb: IstBuchung = {
      id: deps.id(), datum: ab.buchungstag, betrag: ab.betrag, kontoId: ab.zahlungskontoId,
      charakter: "Umschichtung", quelle: "import", transferId, gegenkontoId: zu.zahlungskontoId, rohHash: ab.rohHash,
      zuPruefen: deps.zumPruefenVormerken || undefined,
    };
    const istZu: IstBuchung = {
      id: deps.id(), datum: zu.buchungstag, betrag: zu.betrag, kontoId: zu.zahlungskontoId,
      charakter: "Umschichtung", quelle: "import", transferId, gegenkontoId: ab.zahlungskontoId, rohHash: zu.rohHash,
      zuPruefen: deps.zumPruefenVormerken || undefined,
    };
    await deps.ledgerRepo.speichern(istAb);
    await deps.ledgerRepo.speichern(istZu);
    await deps.umsatzRepo.speichern(verbuchen(ab, istAb.id));
    await deps.umsatzRepo.speichern(verbuchen(zu, istZu.id));
    verbucht += 2;
    umbuchungen++;
  }

  // 2. Rest einzeln — darunter Umbuchungs-Beine, für die kein Gegenstück gefunden wurde.
  //
  // Sie werden NICHT als Umschichtung gebucht, und das ist die Fachlichkeit selbst:
  // **eine Umbuchung ohne Gegenbuchung gibt es nicht.** Die Markierung sagt „dieses Geld
  // hat nur das Konto gewechselt" — und wenn das Gegenkonto nicht im Bestand steht, hat es
  // den erfassten Bereich verlassen. Aus SEINER Sicht ist das ein Abfluss, keine
  // Verschiebung.
  //
  // Bis 2026-08-29 entstand hier eine einseitige Umschichtung, und die rechnete falsch:
  // sie zählt in kein Budget und in keine Ausgabe, das Geld ist aber weg. Der Bestand sah
  // vermögender aus, als er war — und ausgerechnet der Fall, in dem etwas nach draussen
  // fliesst, war der unsichtbare.
  //
  // Was stattdessen passiert: die Richtung entscheidet (Abfluss → Aufwand), die Kategorie
  // bleibt leer, und die Zeile landet in der Review-Inbox. Dort gehört sie hin — welche
  // Ausgabe es war, weiss nur der Mensch.
  for (const u of einzeln) {
    if (!verbuchbar(u, deps.auchOhneKategorie)) {
      uebersprungen++;
      continue;
    }
    const ist: IstBuchung = {
      id: deps.id(),
      datum: u.buchungstag,
      betrag: u.betrag,
      kontoId: u.zahlungskontoId,
      // Ein ungepaartes Umbuchungs-Bein trägt keine Kategorie (die Umbuchungsstufe
      // vergibt keine) — es bleibt offen und wartet in der Review-Inbox.
      kategorieId: u.vorschlag?.kategorieId,
      // Hat jemand in der Review-Inbox von Hand kategorisiert, ist das eine Entscheidung
      // und überlebt jeden späteren automatischen Lauf. Alles andere (Vertrag, Umbuchung,
      // Modell) bleibt automatisch — und damit korrigierbar, ohne dass jemand die Zeile
      // zuerst freigeben muss.
      kategorieHerkunft: u.vorschlag?.quelle === "manuell" ? "manuell" : "automatisch",
      // Die Richtung entscheidet: was abfliesst, ist Aufwand, was zufliesst, Ertrag.
      // Eine Umschichtung kann hier nicht herauskommen — sie braucht ein zweites Bein,
      // und das steht in der Paarung oben. Deshalb wird der Umbuchungs-Vorschlag hier
      // ausdrücklich VERWORFEN und nicht wie jeder andere übernommen: er hat seine
      // Chance in Schritt 1 gehabt.
      charakter:
        u.vorschlag && u.vorschlag.quelle !== "umbuchung"
          ? u.vorschlag.charakter
          : u.betrag < 0
            ? "Aufwand"
            : "Ertrag",
      quelle: "import",
      rohHash: u.rohHash,
      zuPruefen: deps.zumPruefenVormerken || undefined,
    };
    await deps.ledgerRepo.speichern(ist);
    await deps.umsatzRepo.speichern(verbuchen(u, ist.id));
    verbucht++;
  }

  return { verbucht, uebersprungen, umbuchungen };
}
