// Der Buchungsdialog — EINE Maske für drei Rollen, samt der Wege, die von dort ausgehen:
// aufteilen (S-7), zur Umbuchung machen (S-1), Vertrag daraus machen, Paarung lösen.
//
//   • anlegen   — von Hand, es gibt noch nichts.        [Speichern]
//   • Entwurf   — eine Zeile von der Bank.  [Übernehmen] … [Verwerfen]
//   • bearbeiten— eine gebuchte Ist-Buchung. [Speichern] … [Löschen]
//
// Ein Dialog statt dreier: alle drei zeigen dieselben Felder, und jede Erweiterung wäre
// sonst mehrfach zu bauen oder bliebe auf einer Seite liegen — genau so fehlte im Anlegen
// das Konto. Was eine bestehende Buchung VORAUSSETZT (Aufteilung, Paarung, Vertragsspur,
// Merkmale), erscheint nur dort: vorher gibt es nichts, woran es hängen könnte.
//
// Der Entwurfs-Modus ist der wichtigste Unterschied zu vorher. Er schreibt NICHTS, bis
// man drückt: Öffnen, Ansehen, Wegklicken lässt die Zeile unverändert stehen. Vorher lief
// „bestätigen & bearbeiten" — erst verbuchen, dann den Bearbeiten-Dialog auf dem Ergebnis
// öffnen. Aus Nutzersicht verschwand die Zeile beim bloßen Hinsehen aus der Liste, und der
// einzige Ausweg hieß „Löschen", tat aber etwas anderes (siehe `entfernen`). Was die Bank
// gesagt hat — Tag und Betrag — ist im Entwurf FEST: das ist ihre Aussage, keine Eingabe.
// Korrigieren lässt sich beides nach dem Übernehmen, dann aber sichtbar an der Buchung.
//
// Eigene Datei, weil sie an mehreren Stellen gebraucht wird: im Konto-Auszug UND in der
// Übersicht, wo man beim Durchsehen einer Kategorie auf eine Buchung stößt, die korrigiert
// gehört. Sie lädt ihre Bezugsdaten (Konten, Kategorien, Beleg, Import-Lauf, Einordnung …)
// deshalb SELBST, statt sie sich von jedem Aufrufer durchreichen zu lassen — ein Dialog
// wird selten geöffnet, und die Alternative wäre, jeden Screen mit Daten zu belasten, die
// nur dieser Dialog braucht. „Selbst" heisst seit 2026-08-19: über `buchungsdetail()`
// aus der Anwendungsschicht, nicht über acht Repositories von Hand. Und seit 2026-12-07
// für die EINE Zeile, die er zeigt: vorher kam der ganze Bestand, und der Dialog suchte
// sich daraus Beleg, Gegenbein, Dublette und Einordnung selbst heraus — im Server-Betrieb
// ging so bei jedem Öffnen alles über die Leitung (`adapters/ui/CLAUDE.md`, „Die
// Oberfläche zeigt nur an").

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  waehlbareKonten,
  istGeteilt,
  type Buchungsdetail,
  type Buchungsdetailfrage,
  type Buchungseinordnung,
  type Dublettenbefund,
  type Ruecklagenwahl,
  type Buchungshistorie,
  type Charakter,
  type IstBuchung,
  type Kategorie,
  type Vertrag,
  type Zahlungskonto,
} from "../../../application";
import {
  alsDuplikat,
  verwerfen,
  zuruecksetzen,
  type ImportLauf,
  type Umsatz,
} from "../../../application/import";
import { SplitModal } from "./SplitModal";
import { useBetragUndRichtung } from "./useBetragUndRichtung";
import { useGegenbeinwahl } from "./useGegenbeinwahl";
import { GegenbeinBlock } from "./GegenbeinBlock";
import { ZurUmbuchungModal } from "./ZurUmbuchungModal";
import { vorzeichenbehaftet } from "../../../application/buchung/vorzeichen";
import {
  buchungBearbeiten,
  buchungErfassen,
  bankzeileVerwerfen,
  buchungLoeschen,
  pruefmarkerSetzen,
  buchungenPaaren,
  buchungshistorie,
  buchungsdetail,
  buchungLaden,
  buchungZuruecksetzen,
  dublettenFreigabeAufheben,
  dublettenFreigeben,
  gegenbeinErzeugen,
  paarungLoesen,
  splitAufheben,
  umbuchungLoeschen,
  umbuchungsBeinBearbeiten,
  umsaetzeBuchen,
  umsatzSpeichern,
  vertragZuordnenVonHand,
  vertragZuordnungZuruecksetzen,
} from "../../dienstzugang";
import { Button, FormField, Pill } from ".";
import { VertragModal } from "../vertraege/VertragModal";
import { formularAusBuchung } from "../vertraege/vertragFormular";
import { useLoeschfrage } from "./Loeschfrage";
import { Auswahl } from "./Auswahl";
import { CategoryPicker } from "./CategoryPicker";
import { Datumsfeld } from "./Datumsfeld";
import { MerkmaleBlock } from "../training/MerkmaleBlock";
import { Modal } from "./Modal";
import { useDatum, useGeld, fehlerNachricht } from "./einstellungenKontext";
import { geldFarbe } from "./geldFarbe";
import { BuchungsHerkunft } from "./BuchungsHerkunft";
import { EinordnungsBlock } from "./EinordnungsBlock";
import { RuecklagenwahlBlock } from "./RuecklagenwahlBlock";
import { JournalBlock } from "./JournalBlock";
import { Richtungswahl } from "./Richtungswahl";
import { DublettenBlock, FreigabeHinweis } from "./DublettenBlock";
import { VertragsBlock, type VertragsBindung } from "./VertragsBlock";
import { Kaestchen } from "./Kaestchen";
import { fehlerMelden } from "./Meldungen";
import { BESTAND_GEAENDERT, nurZeilen, type Buchungsaenderung } from "./buchungsaenderung";

// Feste Leerwerte statt `new Set()`/`[]` im Aufruf: sonst bekäme das Formular bei jedem
// Render eine neue Referenz, obwohl sich nichts geändert hat.
const LEERE_MENGE: ReadonlySet<string> = new Set();
const KEINE_KONTEN: Zahlungskonto[] = [];
const KEINE_KATEGORIEN: Kategorie[] = [];
const KEINE_VERTRAEGE: readonly Vertrag[] = [];
const KEINE_EINORDNUNG: readonly Buchungseinordnung[] = [];
const KEINE_WAHL: readonly Ruecklagenwahl[] = [];

/**
 * Die Maske selbst — alle drei Rollen in EINEM Formular.
 *
 * WAS HIER LIEGT UND WAS DANEBEN. Die Datei war 1751 Zeilen lang, davon eine Funktion mit
 * 762; am 2026-08-25 ist sie entzerrt worden. Ausgezogen ist, was den Zustand der Maske
 * NICHT braucht — jeder dieser Teile bekommt seine Daten herein und meldet Entscheidungen
 * zurück, mehr nicht:
 *
 *   `VertragsBlock`      gehört diese Zahlung zu einem Vertrag?
 *   `DublettenBlock`     steht sie womöglich schon ein zweites Mal da?
 *   `BuchungsHerkunft`   woher sie kommt — reine Anzeige
 *   `EinordnungsBlock`   was sie kaufmännisch ist, und warum — reine Anzeige
 *   `Richtungswahl`      Höhe und Richtung des Betrags, samt der Zerlegung dahinter
 *   `SplitModal`         aufteilen (S-7)
 *   `ZurUmbuchungModal`  zur Umbuchung machen (S-1)
 *
 * Was BLIEB, ist das Formular: die Felder, ihr Zustand und der Weg zum Speichern. Es ist
 * immer noch die grösste Funktion im Bereich, und das ist kein Rest, den man noch
 * wegräumen könnte — es ist der Preis für einen Dialog in drei Rollen. Wer sie kleiner
 * haben will, muss den Dialog teilen, und dann fehlt genau das, wofür es ihn gibt: dass
 * jede Erweiterung an EINER Stelle ankommt statt an dreien (siehe oben).
 *
 * Welche gilt, entscheidet sich an den Daten, die hereinkommen:
 *  • weder `buchung` noch `entwurf` → anlegen (`buchungErfassen`)
 *  • `entwurf` → eine Bankzeile prüfen (`umsaetzeVerbuchen` bzw. `verwerfen`)
 *  • `buchung` → eine gebuchte Zeile ändern (`buchungBearbeiten`)
 *
 * Was daran hängt:
 *  1. Was man ändern darf — Konto, Datum, Betrag, Charakter, Notiz.
 *  2. Kategorie ODER Aufteilung (S-7) — eine Entscheidung, ein Block.
 *  3. Umbuchung — Einstieg (S-1) bzw. Gegenbuchung und Paarung lösen.
 *  4. Herkunft — was über die Zeile bekannt ist, aber nirgends änderbar.
 *
 * 2 (Aufteilung) und 3 setzen eine gespeicherte Buchung voraus und fehlen davor. Die
 * Kategorie ist überall wählbar, die Herkunft steht überall, wo es einen Umsatz gibt.
 *
 * Zu 4: Empfänger und Verwendungszweck hängen NICHT an der `IstBuchung`, sondern am
 * `Umsatz` (Import-Kontext, siehe ADR-0002) — hereingereicht statt hier nachgeladen,
 * der Screen hat die Zuordnung ohnehin schon.
 *
 * Zwei Gesichter beim Bearbeiten:
 *  • frei — alle Felder editierbar, plus der Einstieg „Zur Umbuchung machen" (S-1).
 *  • Bein einer Umbuchung — Konto, Betrag, Charakter und Kategorie sind FEST. Betrag und
 *    Charakter gehören dem PAAR: die beiden Beine tragen dieselbe Summe mit
 *    entgegengesetztem Vorzeichen, und eines davon allein zu ändern risse die Netto-Null
 *    der Umbuchung auf. Das Konto wiederum steht als Gegenkonto am anderen Bein; ein
 *    einseitiger Wechsel zöge die Paarung auf zwei verschiedene Aussagen auseinander.
 *    Datum und Notiz sind unkritisch (die beiden Beine dürfen ohnehin an verschiedenen
 *    Tagen liegen); dafür gibt es `umbuchungsBeinBearbeiten`.
 */
/**
 * Was das Formular hereinbekommt.
 *
 * Ein benannter Typ statt einer Inline-Signatur, seit `BuchungDetail.tsx` 2026-08-25
 * entzerrt wurde. Vorher standen dreissig Eigenschaften in EINER Zeile mit über
 * zweitausend Zeichen — man konnte weder nachsehen, was das Formular braucht, noch etwas
 * ergänzen, ohne die Zeile vorher zu entziffern. Ein Diff darauf war unlesbar.
 *
 * Gruppiert nach der Frage, die jede Gruppe beantwortet, nicht alphabetisch: die Zahl der
 * Eigenschaften ist der Preis für EINEN Dialog in drei Rollen (siehe Kopf), und wer sie
 * senken will, muss den Dialog teilen — nicht die Liste umsortieren.
 */
interface FormularProps {
  // ── In welcher Rolle: genau eines von beiden, oder keins (neu anlegen) ──────────────
  buchung?: IstBuchung;
  entwurf?: Umsatz;
  /** Konto und Tag der Stelle, von der aus geöffnet wurde — Vorbelegung beim Anlegen. */
  vorgabe: { kontoId: string; datum: string };

  // ── Bezugsdaten, die der Dialog nicht selbst lädt ───────────────────────────────────
  konten: Zahlungskonto[];
  kategorien: Kategorie[];
  vertraege: readonly Vertrag[];
  kontoName: Map<string, string>;
  kategorieName: Map<string, string>;
  /** Konten mit Bankverbindung — dort sind Datum und Betrag Tatsachen, keine Eingabe. */
  onlineKonten: ReadonlySet<string>;

  // ── Was über DIESE Zeile bekannt ist ────────────────────────────────────────────────
  /** Der Beleg, falls die Buchung aus einem Import stammt. */
  umsatz?: Umsatz;
  importLauf?: ImportLauf;
  /** Das andere Bein, wenn die Buchung Teil einer Umbuchung ist. */
  gegenbuchung?: IstBuchung;
  /** Der frisch gelesene Stand — der Prüfmarker wirkt sofort, nicht erst beim Speichern. */
  aktuelle?: IstBuchung;
  /** Was mit dieser Zeile geschah — fehlt, solange sie noch nicht gespeichert ist. */
  historie?: Buchungshistorie;
  /** Was die GESPEICHERTE Buchung kaufmännisch ist — leer beim Anlegen und im Entwurf. */
  einordnung: readonly Buchungseinordnung[];
  /** Die Anteile, für die eine Rücklage zu wählen ist — leer, wo es nichts zu wählen gibt. */
  ruecklagenwahl: readonly Ruecklagenwahl[];
  /** Nach einer Wahl: neu laden, damit die Einordnung den neuen Satz sagt. */
  onRuecklageGewaehlt: () => void | Promise<void>;
  ausBankabruf?: boolean;

  /** Der Stand des Dialogs — danach fragt die Gegenbeinwahl neu. */
  stand: unknown;

  // ── Dublettenverdacht ───────────────────────────────────────────────────────────────
  dublette?: Dublettenbefund;
  onZwillingOeffnen?: () => void;
  onKeinDuplikat?: () => void | Promise<void>;
  onFreigabeAufheben?: () => void | Promise<void>;

  // ── Vertragszuordnung ───────────────────────────────────────────────────────────────
  vertragsBindung?: VertragsBindung;

  // ── Wege, die von hier ausgehen ─────────────────────────────────────────────────────
  onClose: () => void;
  /** Nach dem Speichern — der Knopf bleibt gesperrt, bis das Nachladen fertig ist. */
  onSaved: () => Promise<void>;
  onDelete: () => void | Promise<void>;
  onPruefmarker: (vorgemerkt: boolean) => Promise<void>;
  onZurUmbuchung: () => void;
  onLoesen: () => void | Promise<void>;
  onGegenbuchung: (b: IstBuchung) => void;
  onSplitten: () => void;
  onSplitAufheben: () => void | Promise<void>;
  onZuruecksetzen: () => Promise<void>;
}

function BuchungFormular({
  buchung,
  entwurf,
  stand,
  vertraege,
  vorgabe,
  konten,
  kategorien,
  kontoName,
  kategorieName,
  umsatz,
  importLauf,
  gegenbuchung,
  dublette,
  onZwillingOeffnen,
  onKeinDuplikat,
  onFreigabeAufheben,
  onClose,
  onSaved,
  onDelete,
  ausBankabruf,
  onlineKonten,
  aktuelle,
  onPruefmarker,
  onZurUmbuchung,
  vertragsBindung,
  onLoesen,
  onGegenbuchung,
  onSplitten,
  onSplitAufheben,
  historie,
  einordnung,
  ruecklagenwahl,
  onRuecklageGewaehlt,
  onZuruecksetzen,
}: FormularProps) {
  const { t } = useTranslation();
  const geld = useGeld();
  // `datumAnzeige` und nicht `datum`: so heisst in dieser Maske schon das FELD.
  const datumAnzeige = useDatum();
  const istEntwurf = !!entwurf;
  const istNeu = !buchung && !entwurf;
  const [kontoId, setKontoId] = useState(buchung?.kontoId ?? entwurf?.zahlungskontoId ?? vorgabe.kontoId);
  const [datum, setDatum] = useState(buchung?.datum ?? entwurf?.buchungstag ?? vorgabe.datum);
  // Höhe und Richtung — getrennt, und wer zuletzt gesprochen hat (`useBetragUndRichtung`).
  const { betrag, richtung, betragTippen, richtungWaehlen, kategorieGewechselt, gebuchterBetrag } =
    useBetragUndRichtung(buchung?.betrag ?? entwurf?.betrag, geld);

  const [charakter, setCharakter] = useState<Charakter>(buchung?.charakter ?? entwurf?.vorschlag?.charakter ?? "Aufwand");
  const [kategorieId, setKategorieId] = useState(buchung?.kategorieId ?? entwurf?.vorschlag?.kategorieId ?? "");

  /**
   * Der Charakter wird nicht mehr GEWÄHLT, sondern folgt der Kategorie.
   *
   * Bis 2026-08-19 stand hier ein drittes Auswahlfeld („Aufwand / Ertrag / Sparen &
   * Vorsorge"). Es fragte nach etwas, das die Kategorie längst weiss — jede Kategorie
   * trägt ihren `defaultCharakter` —, und eine Antwort, die von der Kategorie abweicht,
   * hat keinen Ort, an dem sie richtig wäre: die Auswertungen gruppieren nach Charakter
   * UND nach Kategorie, und ein Widerspruch zwischen beiden erzeugt Zahlen, die sich
   * gegenseitig widersprechen.
   *
   * `Umschichtung` bleibt ausgenommen: die kommt nicht aus der Kategorie, sondern aus
   * der Umbuchung (zwei Beine, eigener Weg im Dialog darunter).
   */
  function kategorieSetzen(id: string) {
    setKategorieId(id);
    if (charakter === "Umschichtung") return;
    const gewaehlt = kategorien.find((k) => k.id === id);
    if (!gewaehlt) return;
    setCharakter(gewaehlt.defaultCharakter);
    kategorieGewechselt(gewaehlt.defaultCharakter);
  }
  const [notiz, setNotiz] = useState(buchung?.notiz ?? "");
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /**
   * Läuft schon ein Speichern? Ein Ref neben `busy`, weil der Zustand erst beim nächsten
   * Zeichnen ankommt: ein zweiter Tipp im selben Augenblick (Doppeltipp, Enter und Klick)
   * sähe `busy` noch falsch und schriebe ein zweites Mal.
   *
   * Bis Leitung 9 sperrte nichts den Knopf: `busy` änderte nur die Beschriftung im Entwurf,
   * und `onSaved` lief ohne `await` — der Knopf war schon nach dem Schreiben wieder frei,
   * während Nachladen und Schliessen noch liefen. Im Server-Betrieb dauert das Sekunden, und
   * wer dann noch einmal tippte, schrieb dieselbe Änderung zweimal und lud alles zweimal.
   */
  const laeuft = useRef(false);
  const gepaart = !!buchung?.transferId;
  /** Das Bein einer Umbuchung, das das Konto verlässt — nur dieses trägt einen Vertrag. */
  const abgehendesBein = !!buchung && buchung.betrag < 0;
  const loeschfrage = useLoeschfrage();
  const geteilt = !!buchung && istGeteilt(buchung);
  const konto = konten.find((k) => k.id === kontoId);
  /**
   * Auf einem Konto mit Bankverbindung sind Datum und Betrag Tatsachen, keine Eingabe.
   *
   * Eine von Hand geänderte Zahl wäre eine Behauptung gegen den Kontoauszug: sie taucht
   * beim nächsten Abgleich als Abweichung auf, und dann weiss niemand mehr, dass sie von
   * Hand entstanden ist — sie sieht aus wie eine fehlende Buchung. Wer eine Bankzeile für
   * falsch hält, verwirft sie; korrigieren lässt sie sich nicht.
   *
   * Die EINORDNUNG bleibt frei: Bezeichnung, Kategorie, Vertrag, Aufteilung gehören dem
   * Nutzer, nicht der Bank. Beim Anlegen von Hand (`istNeu`) greift die Sperre nicht —
   * dort ist noch kein Konto gewählt, und die Auswahlliste bietet ohnehin nur offline an.
   */
  const kontoIstOnline = !istNeu && onlineKonten.has(kontoId);
  const istUmschichtung = charakter === "Umschichtung";
  /** Floss das Geld entgegen dem, was die Einordnung erwarten lässt? (Erstattung, Storno) */
  const gegenDerEinordnung =
    gebuchterBetrag !== 0 && gebuchterBetrag !== vorzeichenbehaftet(gebuchterBetrag, charakter);
  // Wo die zweite Seite einer Umschichtung steckt (`useGegenbeinwahl`).
  const gegenbein = useGegenbeinwahl({
    aktiv: istEntwurf && istUmschichtung,
    entwurf,
    kontoId,
    konten,
    onlineKonten,
    stand,
  });
  const { neuKontoGewaehlt } = gegenbein;
  const gegenGewaehlt = gegenbein.gewaehlt;

  /** Vorgemerkte Vertragszuordnung — gesetzt wird sie erst nach dem Übernehmen. */
  const [vertragWahl, setVertragWahl] = useState<string>("");

  /**
   * Der Umsatz mit dem, was hier entschieden wurde — Konto und Vorschlag.
   *
   * Tag und Betrag fehlen absichtlich: sie sind die Aussage der Bank. Die Quelle des
   * Vorschlags springt nur auf „manuell", wenn wirklich etwas geändert wurde; sonst bliebe
   * von der Herkunft („vom Modell erkannt", „durch deine Festlegung") nichts übrig,
   * nur weil jemand den Dialog geöffnet hat.
   */
  function entwurfMitEntscheidung(u: Umsatz): Umsatz {
    const geaendert = kategorieId !== (u.vorschlag?.kategorieId ?? "") || charakter !== (u.vorschlag?.charakter ?? "Aufwand");
    return {
      ...u,
      zahlungskontoId: kontoId,
      vorschlag:
        charakter === "Umschichtung"
          ? { charakter: "Umschichtung", quelle: "umbuchung" }
          : {
              kategorieId: kategorieId || undefined,
              charakter,
              quelle: geaendert ? "manuell" : (u.vorschlag?.quelle ?? "manuell"),
            },
    };
  }

  async function speichern() {
    if (laeuft.current) return;
    laeuft.current = true;
    setFehler(null);
    setBusy(true);
    try {
      if (entwurf) {
        // Ein Entwurfs-Gegenbein kommt in DENSELBEN Lauf: `paareUmbuchungen` verknüpft die
        // beiden Seiten, indem es sie zusammen sieht. Einzeln übernommen entstünden zwei
        // halbe Umschichtungen statt eines Übertrags.
        const partnerEntwurf = gegenGewaehlt.startsWith("e:")
          ? gegenbein.entwurfKandidaten.find((x) => x.id === gegenGewaehlt.slice(2))
          : undefined;
        const auswahl = partnerEntwurf
          ? [entwurfMitEntscheidung(entwurf), { ...partnerEntwurf, vorschlag: { charakter: "Umschichtung" as const, quelle: "umbuchung" as const } }]
          : [entwurfMitEntscheidung(entwurf)];
        await umsaetzeBuchen(auswahl, { umbuchungenErkennen: false });

        // Alles Weitere hängt an der Ist-Buchung, die es vorher nicht gab: Paarung mit
        // einer schon gebuchten Zeile, ein erzeugtes Gegenbein, die Vertragszuordnung.
        // Deshalb wird die frisch entstandene Buchung hier nachgeschlagen — im Dialog
        // entschieden, nach dem Verbuchen angewandt. Erst der Entwurf (an ihm steht jetzt,
        // welche Buchung aus ihm wurde), dann diese Buchung.
        const frisch = (await buchungsdetail({ umsatzId: entwurf.id })).entwurf;
        const neueBuchung = frisch?.istbuchungId ? await buchungLaden(frisch.istbuchungId) : null;

        if (neueBuchung && istUmschichtung) {
          if (gegenGewaehlt.startsWith("b:")) {
            const gegen = gegenbein.buchungKandidaten.find((b) => b.id === gegenGewaehlt.slice(2));
            if (gegen) await buchungenPaaren(neueBuchung, gegen);
          } else if (gegenGewaehlt === "__neu" && neuKontoGewaehlt) {
            await gegenbeinErzeugen(neueBuchung, neuKontoGewaehlt);
          }
        }

        // `umsaetzeBuchen` hat die Zuordnungen schon abgeglichen. ZULETZT die
        // Handentscheidung: sie überstimmt, was der Abgleich gerechnet hat.
        if (neueBuchung && vertragWahl && (!istUmschichtung || neueBuchung.betrag < 0)) {
          await vertragZuordnenVonHand(neueBuchung.id, vertragWahl === "__keiner" ? null : vertragWahl);
        }
      } else if (!buchung) {
        await buchungErfassen({ kontoId, datum, betrag: gebuchterBetrag, charakter, kategorieId: kategorieId || undefined, notiz });
      } else if (gepaart) {
        await umbuchungsBeinBearbeiten(buchung, { datum, notiz });
      } else {
        await buchungBearbeiten(buchung, { datum, betrag: gebuchterBetrag, charakter, kategorieId: kategorieId || undefined, notiz, kontoId });
        // Zieht das Konto um, zieht der Umsatz mit: sein `zahlungskontoId` ist das
        // Ergebnis des Konto-Matches beim Import, also eine Vermutung. Wer die Buchung
        // vor sich hat, korrigiert damit genau diese Vermutung — bliebe der Umsatz
        // stehen, zeigte die Herkunft weiter aufs alte Konto und die Dublettenprüfung
        // verglichen gegen den falschen Bestand.
        if (umsatz && kontoId !== umsatz.zahlungskontoId) {
          await umsatzSpeichern({ ...umsatz, zahlungskontoId: kontoId });
        }
      }
      await onSaved();
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
    } finally {
      laeuft.current = false;
      setBusy(false);
    }
  }

  /**
   * Weglegen — die Zeile bleibt gespeichert, markiert und wird übersprungen.
   *
   * Zwei Wörter, weil der Unterschied im Kontostand landet: „ist schon gebucht" heißt,
   * der Betrag steht bereits über eine andere Zeile im Ledger; „verwerfen" heißt, er
   * kommt nicht hinein, obwohl die Bank ihn meldet — danach weicht der Stand ab.
   */
  async function verwerfenEntwurf() {
    if (!entwurf || laeuft.current) return;
    laeuft.current = true;
    setFehler(null);
    setBusy(true);
    try {
      await umsatzSpeichern(dublette ? alsDuplikat(entwurf) : verwerfen(entwurf));
      await onSaved();
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
    } finally {
      laeuft.current = false;
      setBusy(false);
    }
  }

  const kopfUmsatz = entwurf ?? umsatz;

  return (
    <>
    <Modal
      title={
        istEntwurf
          ? t("konten.entwurf.titel")
          : istNeu
            ? t("konten.buchung.titel", { konto: konto?.bezeichnung ?? "" })
            : t("konten.detail.titel")
      }
      subtitle={
        istEntwurf
          ? t("konten.entwurf.untertitel")
          : istNeu
            ? konto && konto.typ !== "Bargeld"
              ? t("konten.buchung.untertitelVorlaeufig")
              : t("konten.buchung.untertitelBargeld")
            : buchung?.quelle === "import"
              ? t("konten.editUntertitelImport")
              : undefined
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="primary" laeuft={busy} onClick={speichern}>
            {istEntwurf ? (busy ? t("konten.entwurf.laeuft") : t("konten.entwurf.uebernehmen")) : t("konten.speichern")}
          </Button>
          <Button variant="link" onClick={onClose}>{t("konten.abbrechen")}</Button>
          {istEntwurf && (
            <Button variant="link" style={{ marginLeft: "auto" }} disabled={busy} onClick={() => verwerfenEntwurf()}>
              {t(dublette ? "konten.neue.schonGebucht" : "konten.entwurf.verwerfen")}
            </Button>
          )}
          {buchung && (
            <Button variant="link"
              style={{ marginLeft: "auto", color: "var(--warn-deep)" }}
              // Die Rückfrage sitzt HIER und nicht in `entfernen`: dort ist schon
              // entschieden. Was hier weggeht, ist eine Tatsache über Geld — der
              // folgenreichste Löschweg der App, und bis 2026-08-27 der einzige ohne
              // jeden Zwischenschritt.
              onClick={() =>
                loeschfrage.stellen({
                  // Woran man die Buchung wiedererkennt — dieselbe Kette wie im
                  // Auszug: eigene Notiz, sonst Empfänger, sonst Verwendungszweck.
                  name:
                    notiz ||
                    umsatz?.gegenpartei ||
                    umsatz?.verwendungszweck ||
                    t("konten.dieseBuchungName"),
                  folgen: t(
                    ausBankabruf
                      ? "konten.detailVerwerfenFolgen"
                      : gepaart
                        ? "konten.detailLoeschenFolgenPaar"
                        : "konten.detailLoeschenFolgen",
                  ),
                  ausfuehren: () => onDelete(),
                })
              }
            >
              {t(ausBankabruf ? "konten.detail.verwerfenBankzeile" : "konten.loeschen")}
            </Button>
          )}
          {fehler && <span className="err">{fehler}</span>}
        </>
      }
    >
      {/* Kopf: worum es geht — Empfänger und Betrag, die beiden Dinge, an denen man
          eine Buchung wiedererkennt. Der Empfänger kommt aus dem Umsatz. Beim Anlegen
          von Hand gibt es beides noch nicht; dort steht direkt das Formular. */}
      {(buchung || entwurf) && (
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "var(--sp-3)", flexWrap: "wrap", marginBottom: "var(--sp-4)" }}>
          <span style={{ minWidth: 0 }}>
            <span style={{ fontSize: "var(--fs-h3)", fontWeight: "var(--fw-bold)", letterSpacing: "var(--ls-h)" }}>
              {kopfUmsatz?.gegenpartei || buchung?.notiz || kontoName.get(kontoId) || ""}
            </span>
            <span className="muted" style={{ display: "block", fontSize: "var(--fs-xs)", marginTop: 4 }}>
              {datumAnzeige.ohneJahr(buchung?.datum ?? entwurf!.buchungstag)} · {kontoName.get(kontoId) ?? "?"}
            </span>
          </span>
          <span className="num" style={{ fontSize: "var(--fs-h2, var(--fs-h3))", fontWeight: "var(--fw-black)", color: geldFarbe(buchung?.betrag ?? entwurf!.betrag) }}>
            {geld.formatMitSymbol(buchung?.betrag ?? entwurf!.betrag, { mitVorzeichen: true })}
          </span>
        </div>
      )}

      {/* Ganz oben, noch vor den Feldern: die Frage, ob es diese Buchung schon gibt. Sie
          geht allem voraus — an einer Zeile, die gar nicht bleiben soll, lohnt sich keine
          Korrektur. */}
      {dublette ? (
        <DublettenBlock
          befund={dublette}
          imLedger={!entwurf}
          fremdkonto={
            dublette.verdacht.zwillingKontoId !== kontoId
              ? (kontoName.get(dublette.verdacht.zwillingKontoId) ?? "?")
              : undefined
          }
          onZwillingOeffnen={onZwillingOeffnen}
          onKeinDuplikat={onKeinDuplikat}
        />
      ) : (
        onFreigabeAufheben && <FreigabeHinweis onAufheben={onFreigabeAufheben} />
      )}

      <div className="form-grid">
        {/* Das Konto ist änderbar (außer bei einer Paarung): bei importierten Buchungen ist
            es geraten, und beim Erfassen von Hand muss es überhaupt erst gewählt werden. */}
        <FormField label={t("konten.detail.konto")} required hint={gepaart ? t("konten.detail.kontoGepaart") : undefined}>
          {/* aria-label, weil das DS-FormField sein <label> nicht mit dem Feld verknüpft
              (kein htmlFor, kein Umschließen) — ohne das hat die Auswahl für Screenreader
              gar keinen Namen. Gilt für die drei Felder hier; die DS-Lücke selbst gehört
              dort behoben. */}
          <Auswahl
            ariaLabel={t("konten.detail.konto")}
            wert={kontoId}
            deaktiviert={gepaart}
            aufAenderung={setKontoId}
            optionen={waehlbareKonten(konten, kontoId).map((k) => ({ wert: k.id, text: k.bezeichnung }))}
          />
        </FormField>
        {/* Tag und Betrag der Bank sind Tatsachen, keine Eingabe — im Entwurf stehen sie
            nur da. Wer korrigieren muss, tut das nach dem Übernehmen an der Buchung. */}
        <FormField label={t("konten.feldDatum")} required hint={istEntwurf || kontoIstOnline ? t("konten.entwurf.vonDerBank") : undefined}>
          <Datumsfeld ariaLabel={t("konten.feldDatum")} wert={datum} deaktiviert={istEntwurf || kontoIstOnline} aufAenderung={setDatum} />
        </FormField>
        {/* Das Feld nimmt die HÖHE, die Richtung steht als eigene Wahl daneben. Beide
            zusammen sind der Betrag; keins von beidem wird abgeleitet. */}
        <FormField
          label={t("konten.feldBetrag")}
          required
          hint={istEntwurf || kontoIstOnline ? t("konten.entwurf.vonDerBank") : undefined}
        >
          {/* `data-erstes-feld`: das Datum davor ist vorbelegt, getippt wird der Betrag. Ist er
              gesperrt (Bankzeile, Paarung), greift die Angabe nicht, und `Modal` nimmt
              das erste Feld, in das man schreiben kann. */}
          <input className="field" data-erstes-feld inputMode="decimal" aria-label={t("konten.feldBetrag")} value={betrag} disabled={gepaart || istEntwurf || kontoIstOnline} onChange={(e) => betragTippen(e.target.value)} placeholder={geld.format(0)} />
        </FormField>
        {/* Die Richtung — zwei Möglichkeiten nebeneinander, immer beide sichtbar.
            Sie steht auch da, wo sie gesperrt ist: was die Bank gebucht hat, soll man
            SEHEN können, ohne es ändern zu dürfen. Ein Feld, das nur erscheint, wenn man
            es bedienen darf, lässt die Frage sonst unbeantwortet. */}
        <FormField label={t("konten.buchung.richtung")} required>
          <Richtungswahl
            wert={richtung}
            aufAenderung={richtungWaehlen}
            deaktiviert={gepaart || istEntwurf || kontoIstOnline}
          />
        </FormField>
        {/* Der Rückfluss braucht einen Satz, kein Kästchen mehr: dass ein Zufluss auf einer
            Aufwandskategorie erlaubt IST, sieht man dem Feld nicht an — dass er dort auch
            richtig liegt, erst recht nicht. */}
        {!istEntwurf && !gepaart && !kontoIstOnline && !istUmschichtung && gegenDerEinordnung && (
          <div className="hinweis" style={{ margin: "-4px 0 6px" }}>
            {t("konten.buchung.gegenrichtungHinweis")}
          </div>
        )}
        {/* Die Bezeichnung gehört an die Ist-Buchung. Ein Entwurf trägt keine — er trägt
            den Verwendungszweck der Bank, und der steht unter „Herkunft".

            Der PLATZHALTER zeigt, was ohne eigene Angabe in der Registerzeile steht:
            Empfänger, sonst Verwendungszweck (dieselbe Kette wie in `registerSicht`). Ohne
            das ist nicht zu sehen, dass die Zeile schon eine Beschriftung HAT und dieses
            Feld sie überschreibt — man tippt dann ab, was ohnehin dasteht. Was hier leer
            bleibt, bleibt automatisch. */}
        {/* Der Prüfmarker wirkt SOFORT, nicht erst beim Speichern — wie die Pille im
            Register auch. Er ist eine Handlung („gesehen"), keine Eigenschaft, die man
            miterfasst; wer den Dialog ohne Speichern schliesst, hat ihn trotzdem gesetzt.
            Deshalb steht er als Kästchen und nicht im Formularraster darüber. */}
        {!istEntwurf && buchung && (
          <FormField label={t("konten.pruefenFeld")} hint={t("konten.pruefenHinweis")}>
            <Kaestchen
              an={!!aktuelle?.zuPruefen}
              disabled={busy}
              aufAendern={(an) => void onPruefmarker(an)}
              style={{ fontSize: "var(--fs-sm)" }}
            >
              {t("konten.pillPruefen")}
            </Kaestchen>
          </FormField>
        )}
        {!istEntwurf && (
          <FormField label={t("konten.feldBezeichnung")} hint={t("konten.optional")}>
            <input
              className="field"
              aria-label={t("konten.feldBezeichnung")}
              value={notiz}
              onChange={(e) => setNotiz(e.target.value)}
              placeholder={umsatz?.gegenpartei || umsatz?.verwendungszweck || t("konten.buchung.notizPlatzhalter")}
            />
          </FormField>
        )}
      </div>

      {/* Umbuchung im Entwurf (S-1 vor dem Verbuchen). Derselbe Zuschnitt wie im
          Umbuchungs-Dialog der gebuchten Zeile: die Liste beantwortet die Frage, welcher
          Fall vorliegt, statt sie vorher zu verlangen. Welche Seite gewählt ist, muss VOR
          dem Drücken dastehen — sonst entsteht lautlos eine einseitige Umschichtung. */}
      {istEntwurf && (
        <div className="abschnitt">
          {!istUmschichtung ? (
            <>
              <Button onClick={() => setCharakter("Umschichtung")}>{t("konten.zurUmbuchung.aktion")}</Button>
              <div className="hinweis" style={{ marginTop: 6 }}>
                {t("konten.zurUmbuchung.untertitel")}
              </div>
            </>
          ) : (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 9, flexWrap: "wrap", marginBottom: 8 }}>
                <Pill variant="um">{t("konten.paarung.titel")}</Pill>
                <span style={{ fontSize: "var(--fs-eyebrow)", fontWeight: "var(--fw-bold)", textTransform: "uppercase", letterSpacing: "var(--ls-eyebrow)", color: "var(--ink-3)" }}>
                  {t("konten.zurUmbuchung.kandidatenTitel")}
                </span>
                <Button variant="link" style={{ marginLeft: "auto" }} onClick={() => setCharakter("Aufwand")}>
                  {t("konten.entwurf.dochKeineUmbuchung")}
                </Button>
              </div>

              <GegenbeinBlock gegenbein={gegenbein} kontoName={kontoName} />
            </>
          )}
        </div>
      )}

      {/* Kategorie ODER Aufteilung — nie beides. `buchungSplitten` löscht die Kategorie,
          wenn Teile entstehen; die Aufteilung ist ab dann die Wahrheit. Solange beides
          getrennt im Dialog stand (Kategorie oben, Aufteilung unter der Umbuchung), sah es
          aus wie zwei unabhängige Angaben — und man konnte einer geteilten Buchung wieder
          eine Kategorie geben, also genau den Zustand herstellen, den das Modell ausschließt.
          Jetzt EIN Block, der zeigt, welcher der beiden Fälle gerade gilt. */}
      {!gepaart && (
        <div style={{ marginTop: "var(--sp-4)" }}>
          {geteilt && buchung ? (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 9, flexWrap: "wrap", marginBottom: 8 }}>
                <span style={{ fontSize: "var(--fs-eyebrow)", fontWeight: "var(--fw-bold)", textTransform: "uppercase", letterSpacing: "var(--ls-eyebrow)", color: "var(--ink-3)" }}>
                  {t("konten.split.abschnitt")}
                </span>
                <Button variant="link" style={{ marginLeft: "auto" }} onClick={onSplitten}>{t("konten.split.bearbeiten")}</Button>
                <Button variant="link" onClick={() => onSplitAufheben()}>{t("konten.split.aufheben")}</Button>
              </div>
              {(buchung.aufteilungen ?? []).map((a, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: "var(--sp-3)", padding: "5px 0", borderBottom: "1px solid var(--line-soft)" }}>
                  <span style={{ fontSize: "var(--fs-tabelle)", minWidth: 0 }}>
                    {kategorieName.get(a.kategorieId) ?? "?"}
                    {a.notiz && <span className="muted" style={{ marginLeft: 8, fontSize: "var(--fs-xs)" }}>{a.notiz}</span>}
                  </span>
                  <span className="num" style={{ fontSize: "var(--fs-tabelle)", fontWeight: 700, whiteSpace: "nowrap", color: geldFarbe(a.betrag) }}>
                    {geld.formatMitSymbol(a.betrag, { mitVorzeichen: true })}
                  </span>
                </div>
              ))}
              <div className="hinweis" style={{ marginTop: 6 }}>{t("konten.split.stattKategorie")} {t("konten.split.aufhebenHinweis")}</div>
            </>
          ) : charakter === "Umschichtung" && istEntwurf ? (
            // Verschobenes Geld zählt nicht ins Budget — eine Kategorie gäbe es nicht.
            <div className="hinweis">{t("konten.zurUmbuchung.kategorieHinweis")}</div>
          ) : (
            <>
              <FormField label={t("konten.feldKategorie")} hint={t("konten.optional")}>
                <CategoryPicker kategorien={kategorien} value={kategorieId} onChange={kategorieSetzen} />
              </FormField>
              {/* Aufteilen setzt eine gespeicherte Buchung voraus — es verteilt deren
                  Betrag, und der ist vorher noch nicht gebucht. */}
              {buchung && (
                <div className="hinweis" style={{ marginTop: 6 }}>
                  <Button variant="link" onClick={onSplitten}>{t("konten.split.aktion")}</Button>
                  {" · "}
                  {t("konten.split.untertitel")}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Was die automatische Erkennung aus dieser Buchung macht — und die Stelle, an
          der sich ihre Wortlisten am konkreten Fall pflegen lassen. */}
      {buchung && <MerkmaleBlock buchung={buchung} umsatz={umsatz} kategorieName={kategorieName} />}

      {/* Umbuchungs-Abschnitt: Einstieg (S-1) bzw. Gegenbuchung und Paarung lösen. Beides
          braucht eine gespeicherte Buchung — gepaart wird im Ledger. */}
      {buchung && (
        <div className="abschnitt">
          {gepaart ? (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 9, flexWrap: "wrap" }}>
                <Pill variant="um">{t("konten.paarung.titel")}</Pill>
                <span style={{ fontSize: "var(--fs-sm)", fontWeight: "var(--fw-semi)" }}>
                  {t("konten.paarung.gegenkonto")}: {kontoName.get(buchung.gegenkontoId ?? "") ?? "?"}
                </span>
                <Button variant="link" style={{ marginLeft: "auto" }} onClick={() => onLoesen()}>{t("konten.paarung.loesen")}</Button>
              </div>

              {/* Sprung ins andere Bein — derselbe Dialog, andere Buchung. */}
              {gegenbuchung && (
                <Button variant="link"
                  title={t("konten.paarung.gegenbuchungOeffnen")}
                  onClick={() => onGegenbuchung(gegenbuchung)}
                  style={{ display: "flex", width: "100%", alignItems: "center", gap: 10, marginTop: 8, padding: "8px 10px", borderRadius: "var(--r-md)", background: "var(--surface-2, var(--accent-wash))", textAlign: "left" }}
                >
                  <span style={{ fontSize: "var(--fs-2xs)", fontWeight: 700, color: "var(--ink-3)", minWidth: 42 }}>{datumAnzeige.ohneJahr(gegenbuchung.datum)}</span>
                  <span style={{ flex: 1, minWidth: 0, fontSize: "var(--fs-sm)", fontWeight: "var(--fw-semi)" }}>
                    {t("konten.paarung.gegenbuchung")} · {kontoName.get(gegenbuchung.kontoId) ?? "?"}
                  </span>
                  <span className="num" style={{ fontWeight: 700, color: geldFarbe(gegenbuchung.betrag) }}>
                    {geld.formatMitSymbol(gegenbuchung.betrag, { mitVorzeichen: true })}
                  </span>
                  <span aria-hidden style={{ color: "var(--ink-3)" }}>›</span>
                </Button>
              )}

              <div className="hinweis" style={{ marginTop: 6 }}>
                {t("konten.paarung.loesenHinweis")} {t("konten.paarung.loeschtBeide")}
              </div>
            </>
          ) : (
            <>
              <Button onClick={onZurUmbuchung}>{t("konten.zurUmbuchung.aktion")}</Button>
              <div className="hinweis" style={{ marginTop: 6 }}>
                {t("konten.zurUmbuchung.untertitel")}
              </div>
            </>
          )}
        </div>
      )}

      {/* Vertrag — bei einer Umbuchung nur am ABGEHENDEN Bein. Ein Umbuchungsvertrag
          beschreibt, was das Konto verlässt; das ankommende Bein zuzuordnen hübe seine
          Ist-Summe auf (`umbuchungErkennung`). Bis 2026-11-25 stand der Block an keinem
          der beiden Beine: der Weg allein ordnete zu, und von Hand war nichts zu sagen.
          Seit Betrag und Termin mitentscheiden, bleibt eine Umbuchung öfter ohne Vertrag
          — und wer es besser weiss, braucht die Wahl. */}
      {(!gepaart || abgehendesBein) && vertragsBindung && (
        <VertragsBlock bindung={vertragsBindung} ohneAnlegen={gepaart} />
      )}

      {/* Vertrag im Entwurf: eine VORMERKUNG. Die Zuordnung hängt an der Ist-Buchung
          (`Vertragszuordnung.istbuchungId`), die es hier noch nicht gibt — also wird die
          Wahl gemerkt und direkt nach dem Übernehmen gesetzt, nach dem automatischen
          Abgleich, damit die Handentscheidung das letzte Wort behält.
          Kein „Vertrag daraus machen": das öffnet einen zweiten Dialog, und der Entwurf
          verlöre dabei alles hier Eingestellte, weil noch nichts gespeichert ist. Aus
          einer übernommenen Buchung geht es weiterhin. */}
      {istEntwurf && (!istUmschichtung || gebuchterBetrag < 0) && (
        <div className="abschnitt">
          <div style={{ fontSize: "var(--fs-eyebrow)", fontWeight: "var(--fw-bold)", textTransform: "uppercase", letterSpacing: "var(--ls-eyebrow)", color: "var(--ink-3)", marginBottom: 8 }}>
            {t("konten.zuVertrag.gehoertZu")}
          </div>
          <Auswahl
            ariaLabel={t("konten.zuVertrag.waehlen")}
            wert={vertragWahl}
            aufAenderung={setVertragWahl}
            optionen={[
              { wert: "", text: t("konten.zuVertrag.offen") },
              { wert: "__keiner", text: t("konten.zuVertrag.keiner") },
              ...vertraege.map((v) => ({ wert: v.id, text: v.anbieter })),
            ]}
          />
          <div className="hinweis" style={{ marginTop: 6 }}>
            {vertragWahl ? t("konten.entwurf.vertragVorgemerkt") : t("konten.entwurf.vertragOffen")}
          </div>
        </div>
      )}

      {/* Einordnung — unter dem Vertrag, weil der die häufigste Begründung ist: wer
          oben einen Vertrag wählt, liest hier gleich danach, was das bewirkt hat.
          Auch am Umbuchungs-Bein: gerade dort fragt man, warum es nirgends mitzählt. */}
      {buchung && <EinordnungsBlock einordnung={einordnung} />}

      {/* Welche Rücklage sie trägt — offen, wo mehrere an der Kategorie hängen oder schon
          entschieden ist; sonst hinter einer Zeile, die aufklappt (eine Rücklage von
          ausserhalb der Kategorie). Direkt unter der Einordnung, weil die Wahl genau
          deren Satz ändert. */}
      {buchung && (
        <RuecklagenwahlBlock
          buchungId={buchung.id}
          wahl={ruecklagenwahl}
          kategorieNamen={new Map(kategorien.map((k) => [k.id, k.name]))}
          onGewaehlt={onRuecklageGewaehlt}
        />
      )}

      {/* Verlauf — was an dieser Zeile geändert wurde, und der Weg zurück. Über der
          Herkunft, weil er die eigene Arbeit betrifft: „was habe ich hier verstellt"
          fragt man eher als „woher kam die Zeile". */}
      {buchung && (
        <JournalBlock
          historie={historie}
          aktuell={buchung}
          kontoName={kontoName}
          kategorieName={kategorieName}
          onZuruecksetzen={onZuruecksetzen}
        />
      )}

      {/* Herkunft — alles, was bekannt ist, aber hier nicht geändert wird. */}
      <BuchungsHerkunft
        buchung={buchung}
        entwurf={entwurf}
        umsatz={kopfUmsatz}
        importLauf={importLauf}
      />

      {/* Was hier NICHT geht und warum — statt Knöpfen, die ins Leere greifen. */}
      {istEntwurf && (
        <div className="hinweis" style={{ marginTop: "var(--sp-3)" }}>
          {t("konten.entwurf.spaeterHinweis")}
        </div>
      )}

      {/* Die Folge des Verwerfens beziffert, nicht nur behauptet: ohne Gegenstück im
          Bestand fehlt danach genau dieser Betrag gegenüber dem, was die Bank sagt. */}
      {istEntwurf && !dublette && (
        <div className="hinweis" style={{ marginTop: "var(--sp-2)" }}>
          {t("konten.entwurf.verwerfenFolge", { betrag: geld.formatMitSymbol(entwurf!.betrag, { mitVorzeichen: true }) })}
        </div>
      )}

      {/* Was das Verwerfen kostet, beziffert und nicht nur behauptet — dieselbe Auskunft,
          die ein Entwurf oben bekommt. Die Zeile verschwindet aus dem Saldo, die Bank
          kennt sie weiterhin, also weicht der Stand danach um genau diesen Betrag ab. */}
      {buchung && ausBankabruf && (
        <div className="hinweis" style={{ marginTop: "var(--sp-3)" }}>
          {t("konten.detail.verwerfenFolge", { betrag: geld.formatMitSymbol(-buchung.betrag, { mitVorzeichen: true }) })}
        </div>
      )}

      {/* „Löschen" sagt nicht die ganze Wahrheit, wenn die Buchung aus einer DATEI kam:
          die eingelesene Zeile bleibt und steht danach wieder in der Import-Inbox. */}
      {buchung?.quelle === "import" && !ausBankabruf && (
        <div className="hinweis" style={{ marginTop: "var(--sp-3)" }}>
          {t("konten.detail.loeschenHinweis")}
        </div>
      )}
    </Modal>
      {/* Ausserhalb des Modals, als Geschwister: der Modal-Stapel gibt Escape dem
          OBERSTEN Dialog, und das soll hier die Rückfrage sein und nicht die Maske
          darunter. Ineinander verschachtelt hinge die Rückfrage am Lebenszyklus der
          Maske — sie verschwände beim Schliessen mit. */}
      {loeschfrage.dialog}
    </>
  );
}

/**
 * Einstiegspunkt: zeigt die Zeile und führt die Folge-Dialoge.
 *
 * Drei Aufrufformen, EIN Dialog:
 *  • `buchung` — die bestehende Ist-Buchung bearbeiten.
 *  • `entwurf` — eine abgerufene Bankzeile prüfen und übernehmen oder verwerfen.
 *  • `vorgabe` — eine neue von Hand anlegen, vorbelegt mit Konto und Tag der Stelle, von
 *    der aus geöffnet wurde.
 *
 * `onGeaendert` wird gerufen, wenn sich in der Datenbank etwas geändert hat, und sagt WAS
 * (`Buchungsaenderung`): nur der Prüf-Marker einer Zeile, oder mehr. Der aufrufende Screen
 * lädt danach nach, was er dafür braucht — der Kontoauszug ersetzt bei einem Prüf-Marker nur
 * die Zeile, alle anderen laden wie bisher neu. Gerufen wird je Handlung GENAU einmal.
 * `onClose` schließt ohne Änderung; im Entwurfs-Fall heißt das ausdrücklich: es ist NICHTS
 * passiert.
 */
export function BuchungDetail(props: {
  buchung: IstBuchung;
  entwurf?: undefined;
  vorgabe?: undefined;
  /**
   * Diese Zeile kam aus einem BANKABRUF und wird nicht gelöscht, sondern verworfen.
   *
   * Der Unterschied steht im Use-Case (`bankzeileVerwerfen`) und ist kein Wording: gelöscht
   * käme sie beim nächsten Abruf zurück, verworfen bleibt sie als Entscheidung gespeichert.
   * Der Knopf heisst deshalb anders und der Hinweis darunter nennt die Folge für den Saldo.
   */
  ausBankabruf?: boolean;
  onClose: () => void;
  onGeaendert: (aenderung: Buchungsaenderung) => void | Promise<void>;
} | {
  buchung?: undefined;
  entwurf: Umsatz;
  vorgabe?: undefined;
  onClose: () => void;
  onGeaendert: (aenderung: Buchungsaenderung) => void | Promise<void>;
} | {
  buchung?: undefined;
  entwurf?: undefined;
  vorgabe: { kontoId: string; datum: string };
  onClose: () => void;
  onGeaendert: (aenderung: Buchungsaenderung) => void | Promise<void>;
}) {
  const { buchung, entwurf, vorgabe, onClose, onGeaendert } = props;
  const ausBankabruf = "ausBankabruf" in props ? props.ausBankabruf : false;
  const { t } = useTranslation();
  const geld = useGeld();
  // Welche Buchung gerade gezeigt wird — der Sprung zur Gegenbuchung (und zum Zwilling
  // aus der Dublettenprüfung) ändert das, ohne dass der aufrufende Screen etwas davon
  // wissen muss. Beim Anlegen steht hier nichts, bis gespeichert wurde.
  const [aktuelle, setAktuelle] = useState<IstBuchung | undefined>(buchung);
  const [splitten, setSplitten] = useState<IstBuchung | null>(null);
  const [umbuchenAus, setUmbuchenAus] = useState<IstBuchung | null>(null);
  const [vertragAus, setVertragAus] = useState<IstBuchung | null>(null);
  // Was der Dialog über die gezeigte Zeile weiss — samt den Auswahlen der Maske. `fuer`
  // nennt die Frage, auf die die Antwort gehört: nach dem Sprung zur Gegenbuchung steht
  // bis zur neuen Antwort noch die alte da, und deren Beleg, Dublette oder Einordnung
  // gehören zur vorigen Zeile. Die Auswahlen gelten weiter, sie hängen an keiner Zeile.
  const [geladen, setGeladen] = useState<{ fuer: string; sicht: Buchungsdetail } | null>(null);
  const [historie, setHistorie] = useState<Buchungshistorie | undefined>(undefined);
  const frage: Buchungsdetailfrage = { istId: aktuelle?.id, umsatzId: entwurf?.id };
  const frageSchluessel = `${frage.istId ?? ""}\u0000${frage.umsatzId ?? ""}`;
  // Die jüngste Frage gewinnt: wer schnell zwischen den Beinen einer Umbuchung springt,
  // soll nicht zuletzt die Antwort der vorigen Zeile sehen.
  const juengste = useRef(0);

  async function laden() {
    const nr = ++juengste.current;
    const sicht = await buchungsdetail(frage);
    if (nr !== juengste.current) return;
    setGeladen({ fuer: frageSchluessel, sicht });
    // Die gezeigte Buchung aus dem frischen Stand nachziehen (nach dem Speichern).
    const frisch = sicht.buchung;
    if (frisch) setAktuelle((b) => (b && b.id === frisch.id ? frisch : b));
  }
  // Neu gefragt wird, wenn eine andere Zeile gezeigt wird — nicht, wenn dieselbe nur frisch
  // nachgezogen wurde (dann ändert sich das Objekt, nicht die Frage).
  useEffect(() => { void laden(); }, [frageSchluessel]);

  // Die Historie hängt an der GEZEIGTEN Buchung, nicht am Dialog: der Sprung zur
  // Gegenbuchung wechselt sie. Deshalb ein eigener Effekt und nicht ein Feld in
  // `buchungsdetail()`, das je Frage einmal geladen würde.
  useEffect(() => {
    if (!aktuelle) { setHistorie(undefined); return; }
    let verworfen = false;
    void buchungshistorie(aktuelle).then((h) => { if (!verworfen) setHistorie(h); });
    return () => { verworfen = true; };
  }, [aktuelle]);

  const sicht = geladen?.sicht;
  /** Was über die gezeigte Zeile bekannt ist — nichts, solange die Antwort zu einer anderen gehört. */
  const hier = geladen && geladen.fuer === frageSchluessel ? geladen.sicht : undefined;
  const konten = (sicht?.konten as Zahlungskonto[] | undefined) ?? KEINE_KONTEN;
  const kategorien = (sicht?.kategorien as Kategorie[] | undefined) ?? KEINE_KATEGORIEN;
  const vertraege = sicht?.vertraege ?? KEINE_VERTRAEGE;
  const onlineKonten = sicht?.onlineKonten ?? LEERE_MENGE;

  const kontoName = useMemo(() => new Map(konten.map((k) => [k.id, k.bezeichnung])), [konten]);
  const kategorieName = useMemo(() => new Map(kategorien.map((k) => [k.id, k.name])), [kategorien]);

  /** Der Beleg der gezeigten Buchung: Empfänger, Zweck und Herkunft stehen dort. */
  const umsatz = aktuelle ? hier?.beleg : undefined;
  /** Der Entwurf im frischesten Stand — der Dialog kann ihn selbst geändert haben. */
  const aktuellerEntwurf = entwurf ? (hier?.entwurf ?? entwurf) : undefined;

  /**
   * Ist das hier womöglich schon einmal gebucht worden?
   *
   * Die Antwort kommt aus der Anwendungsschicht und ist DIESELBE wie im Kontoauszug —
   * bis 2026-08-20 rechnete der Dialog sie sich hier selbst, gegen einen anderen Bestand,
   * und mahnte deshalb Zwillinge an, die längst gelöscht waren. Seit 2026-12-07 rechnet
   * der Use-Case auch die Frage eines Entwurfs; vorher stand diese Hälfte noch hier.
   */
  const dublette = hier?.dublette;

  /**
   * Der eigene Umsatz — die Freigabe wird zwischen zwei Umsätzen festgehalten, nicht
   * zwischen zwei Buchungen: geprüft wird über die Umsätze, und ein Entwurf hat noch gar
   * keine Buchung.
   */
  const eigenerUmsatz = aktuellerEntwurf ?? umsatz;

  /** Eine bestehende Freigabe zu DIESER Zeile — sichtbar, damit sie umkehrbar bleibt. */
  const freigabeHier = hier?.freigabe;

  /**
   * Gehört die Zahlung zu einem Vertrag? Aus der gespeicherten ZUORDNUNG, nicht aus dem
   * Empfängernamen abgeleitet: der Name konnte zwei Verträge beim selben Anbieter nicht
   * unterscheiden, und eine Korrektur von Hand hatte nirgends Platz.
   */
  const zuordnung = aktuelle ? hier?.zuordnung : undefined;
  const vertrag = aktuelle ? hier?.vertrag : undefined;
  const gegenbuchung = aktuelle?.transferId ? hier?.gegenbuchung : undefined;

  /** Importierte Buchungen tragen einen Umsatz — der muss zurück in die Inbox. */
  async function umsaetzeZuruecksetzen(belege: readonly Umsatz[]) {
    for (const u of belege) await umsatzSpeichern(zuruecksetzen(u));
  }

  /**
   * Löscht die Buchung — bei einer Umbuchung BEIDE Beine, sonst bliebe eines verwaist.
   *
   * Eine Zeile aus dem Bankabruf nimmt den anderen Weg: sie wird VERWORFEN, damit der
   * nächste Abruf sie nicht zurückholt (`bankzeileVerwerfen`). Der Use-Case löst dabei
   * eine Paarung selbst, nimmt das Gegenbein aber nicht mit — es kann aus einer Datei
   * stammen und ist von der Entscheidung über diese eine Zeile nicht betroffen.
   *
   * Welche Belege danach zurück in den Eingang gehen, sagt die Sicht (`belege`): die der
   * Buchung und, bei einer Umbuchung, die aller ihrer Beine.
   */
  async function entfernen() {
    if (!aktuelle) return;
    const belege = hier?.belege ?? [];
    if (ausBankabruf) {
      await bankzeileVerwerfen(aktuelle.id);
    } else if (aktuelle.transferId) {
      await umbuchungLoeschen(aktuelle.transferId);
      await umsaetzeZuruecksetzen(belege);
    } else {
      await buchungLoeschen(aktuelle.id);
      await umsaetzeZuruecksetzen(belege);
    }
    await onGeaendert(BESTAND_GEAENDERT);
    onClose();
  }

  /**
   * Setzt den „noch ansehen"-Marker oder nimmt ihn weg — sofort, ohne Speichern.
   *
   * Danach nur die Buchung selbst neu, nicht die ganze Sicht des Dialogs: der Marker ändert
   * weder Einordnung noch Dublette noch die Auswahlen der Maske, und das Kästchen liest die
   * gezeigte Buchung. Dem Bildschirm darunter sagt der Rückruf dasselbe (`nurZeilen`).
   */
  async function pruefmarkerUmschalten(vorgemerkt: boolean) {
    if (!aktuelle) return;
    const id = aktuelle.id;
    try {
      await pruefmarkerSetzen(id, vorgemerkt);
      const frisch = await buchungLaden(id);
      if (frisch) setAktuelle((b) => (b && b.id === frisch.id ? frisch : b));
      await onGeaendert(nurZeilen([id]));
    } catch (e) {
      fehlerMelden(e);
    }
  }

  /** Nach einem Schritt IM Dialog: die eigene Sicht neu, und der Bildschirm darunter. */
  async function nachAenderung() {
    await laden();
    await onGeaendert(BESTAND_GEAENDERT);
  }


  if (splitten) {
    return (
      <SplitModal
        buchung={splitten}
        kategorien={kategorien}
        onClose={() => setSplitten(null)}
        onSaved={async () => { setSplitten(null); await nachAenderung(); }}
      />
    );
  }

  if (vertragAus) {
    // Der Anbieter ist das, woran man die Zahlung wiedererkennt: der Empfänger aus dem
    // Import, sonst die Notiz. Leer lassen wäre schlechter als ein Vorschlag, den man
    // überschreibt — Pflichtfeld ist er ohnehin.
    const belegHier = vertragAus.id === aktuelle?.id ? umsatz : undefined;
    const anbieter = belegHier?.gegenpartei || vertragAus.notiz || "";
    return (
      <VertragModal
        start={formularAusBuchung(vertragAus, anbieter, geld, belegHier?.glaeubigerId)}
        hinweis={t("konten.zuVertrag.hinweis")}
        onClose={() => setVertragAus(null)}
        onSaved={async () => { setVertragAus(null); await nachAenderung(); }}
      />
    );
  }

  if (umbuchenAus) {
    return (
      <ZurUmbuchungModal
        onlineKonten={onlineKonten}
        buchung={umbuchenAus}
        bezeichnung={(umbuchenAus.id === aktuelle?.id ? umsatz?.gegenpartei : undefined) || umbuchenAus.notiz || ""}
        konten={konten}
        kontoName={kontoName}
        onClose={() => setUmbuchenAus(null)}
        onSaved={async () => { setUmbuchenAus(null); await nachAenderung(); }}
      />
    );
  }

  /** Die Buchung hinter dem Dubletten-Zwilling — nur verbuchte lassen sich öffnen. */
  const zwillingBuchung = dublette?.zwillingBuchung;

  return (
    <BuchungFormular
      // Ohne key bliebe beim Sprung zur Gegenbuchung der Formular-State der ALTEN
      // Buchung stehen — useState-Initialwerte laufen nur beim Mount.
      key={aktuelle?.id ?? entwurf?.id ?? "neu"}
      buchung={aktuelle}
      entwurf={aktuellerEntwurf}
      stand={sicht}
      vertraege={vertraege}
      vorgabe={vorgabe ?? { kontoId: aktuelle?.kontoId ?? "", datum: aktuelle?.datum ?? "" }}
      konten={konten}
      kategorien={kategorien}
      kontoName={kontoName}
      kategorieName={kategorieName}
      umsatz={umsatz}
      importLauf={hier?.lauf}
      gegenbuchung={gegenbuchung}
      dublette={dublette}
      onZwillingOeffnen={zwillingBuchung ? () => setAktuelle(zwillingBuchung) : undefined}
      onKeinDuplikat={
        dublette && eigenerUmsatz
          ? async () => {
              await dublettenFreigeben(eigenerUmsatz.id, dublette.zwilling.id);
              // Nicht nur der Dialog: die Markierung steht auch im Auszug, und der Filter
              // „könnten doppelt sein" zählt sie. Wer hier entscheidet, schliesst danach
              // oft mit Abbrechen — ohne diesen Weg bliebe die Markierung dort stehen.
              await nachAenderung();
            }
          : undefined
      }
      onFreigabeAufheben={
        freigabeHier
          ? async () => {
              await dublettenFreigabeAufheben(freigabeHier.umsatzA, freigabeHier.umsatzB);
              await nachAenderung();
            }
          : undefined
      }
      onClose={onClose}
      // Nicht `nachAenderung`: der Dialog schliesst gleich, seine eigene Sicht neu zu holen
      // (`buchungsdetail`) hiesse, eine Antwort zu bestellen, die niemand mehr sieht.
      onSaved={async () => { await onGeaendert(BESTAND_GEAENDERT); onClose(); }}
      onDelete={entfernen}
      ausBankabruf={ausBankabruf}
      onlineKonten={onlineKonten}
      aktuelle={aktuelle}
      onPruefmarker={pruefmarkerUmschalten}
      onZurUmbuchung={() => aktuelle && setUmbuchenAus(aktuelle)}
      vertragsBindung={
        aktuelle
          ? {
              vertrag,
              zuordnung,
              alle: vertraege,
              // Von Hand gesetzte Zuordnungen überleben jeden Abgleich — deshalb reicht
              // hier das Neuladen, es muss nichts nachgerechnet werden.
              zuordnen: async (vertragId) => {
                await vertragZuordnenVonHand(aktuelle.id, vertragId);
                await nachAenderung();
              },
              zuruecksetzen: async () => {
                // Jetzt entscheidet wieder die Regel; das Zurücksetzen pflegt danach
                // selbst, die Buchung steht also gleich wieder an ihrem Vertrag.
                await vertragZuordnungZuruecksetzen(aktuelle.id);
                await nachAenderung();
              },
              neuAnlegen: () => setVertragAus(aktuelle),
            }
          : undefined
      }
      onLoesen={async () => { if (!aktuelle?.transferId) return; await paarungLoesen(aktuelle.transferId); await nachAenderung(); onClose(); }}
      onGegenbuchung={setAktuelle}
      onSplitten={() => aktuelle && setSplitten(aktuelle)}
      // Kein `onClose()`: die Aufteilung aufzuheben ist ein Schritt IM Dialog, kein
      // Abschluss. Danach steht die Buchung ohne Kategorie da (siehe `splitAufheben`) —
      // also genau in dem Zustand, in dem man als Nächstes eine vergeben will. Der Dialog
      // schloss sich weg und man musste die Zeile im Auszug wiederfinden.
      // `nachAenderung` zieht die gezeigte Buchung nach, der Block wechselt von selbst
      // von der Teileliste auf das Kategoriefeld.
      onSplitAufheben={async () => { if (!aktuelle) return; await splitAufheben(aktuelle); await nachAenderung(); }}
      historie={historie}
      einordnung={(aktuelle && hier?.einordnung) || KEINE_EINORDNUNG}
      ruecklagenwahl={(aktuelle && hier?.ruecklagenwahl) || KEINE_WAHL}
      onRuecklageGewaehlt={async () => { await nachAenderung(); }}
      // Kein `onClose()`: das Zurücknehmen ist ein Schritt IM Dialog. Man will danach
      // sehen, was jetzt dasteht — dieselbe Überlegung wie beim Aufheben der Aufteilung.
      onZuruecksetzen={async () => { if (!aktuelle) return; await buchungZuruecksetzen(aktuelle); await nachAenderung(); }}
    />
  );
}
