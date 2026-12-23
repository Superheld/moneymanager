// Die Vertrags-Maske als eigene Komponente — eine Maske erzeugt Vertrag (Stammdaten) +
// abgeleitete Zahlungsregel (Planung).
//
// Eigene Datei, weil sie an zwei Stellen gebraucht wird: im Vertrags-Screen (anlegen,
// bearbeiten, Vorschlag übernehmen) UND in den Buchungsdetails, wo man beim Durchsehen
// auf eine wiederkehrende Zahlung stößt, die noch kein Vertrag ist. Sie lädt ihre
// Stammdaten (Personen, Kategorien, Konten) deshalb SELBST — dieselbe Abwägung wie beim
// Buchungsdialog: ein Modal geht selten auf, und die Alternative wäre, jeden Aufrufer
// mit Daten zu belasten, die nur diese Maske braucht.

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  waehlbareKonten,
  erkennungsentwurf,
  ENTWURF_VERTRAG_ID,
  type Charakter,
  type Erkennungsprobe,
  type Kategorie,
  type Person,
  type Rhythmus,
  type Verlaengerungsart,
  type Vertragsart,
  type Vertragserkennung,
  type Zahlungskonto,
} from "../../../application";
import {
  erkennungsprobe,
  merkmalsvorschlag,
  stammdaten,
  vertragAktualisieren,
  vertragAnlegen,
  vertragserkennungen,
  vertragserkennungSpeichern,
  vertragskategorieUebertragen,
} from "../../dienstzugang";
import {
  ErkennungsBereich,
  erkennungAusRegel,
  regelAusErkennung,
  type ErkennungFormular,
} from "./ErkennungsBereich";
import { Button, FormField } from "../bausteine";
import { Modal } from "../bausteine/Modal";
import { Auswahl } from "../bausteine/Auswahl";
import { CategoryPicker } from "../bausteine/CategoryPicker";
import { Datumsfeld } from "../bausteine/Datumsfeld";
import { useDatum, useGeld, fehlerNachricht } from "../bausteine/einstellungenKontext";
import { Kaestchen } from "../bausteine/Kaestchen";
import { useNachladen } from "../bausteine/useNachladen";
import { Collapsible } from "@base-ui/react/collapsible";
import { type VertragFormular } from "./vertragFormular";

/** Gelesen beim Speichern: der Dialog kann über Mitternacht offen stehen. */
function heuteIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const RHYTHMEN: Rhythmus[] = ["monatlich", "quartalsweise", "halbjaehrlich", "jaehrlich"];

const CHARAKTERE: Charakter[] = ["Aufwand", "Ertrag", "Umschichtung"];

/** Solange die erste Probe aussteht: nichts getroffen, nichts zu diagnostizieren. */
const LEERE_PROBE: Erkennungsprobe = { treffer: [], anzahl: 0, diagnose: null, proMerkmal: [] };

/**
 * Wie lange nach der letzten Änderung an der Regel die Probe gefragt wird. Jede Frage geht
 * im Server-Betrieb über die Leitung und läuft über alle Zahlungsspuren; bei jedem
 * Tastendruck einmal hiesse, Antworten zu holen, die beim nächsten schon veraltet sind.
 * Derselbe Wert wie bei der Suche im Kontoauszug.
 */
const PROBE_WARTEN_MS = 250;


function Abschnitt({ titel, hinweis, einklappbar, children }: {
  titel: string;
  hinweis?: string;
  einklappbar?: boolean;
  children: ReactNode;
}) {
  const [offen, setOffen] = useState(!einklappbar);
  const zugeklappt = einklappbar && !offen;

  const kopf = (
    <>
      <h4 style={{ margin: 0, fontSize: "var(--fs-2xs)", fontWeight: "var(--fw-black)", textTransform: "uppercase", letterSpacing: ".06em", color: "var(--ink-2)" }}>
        {einklappbar && <span aria-hidden style={{ marginRight: 6, color: "var(--ink-3)" }}>{offen ? "▾" : "▸"}</span>}
        {titel}
      </h4>
      {hinweis && <span className="hinweis">{hinweis}</span>}
    </>
  );

  const kopfStil = { display: "flex", alignItems: "baseline", gap: 8, borderTop: "1px solid var(--line)", paddingTop: "var(--sp-3)" } as const;

  const spalte = { display: "flex", flexDirection: "column", gap: "var(--sp-3)" } as const;

  if (!einklappbar) {
    return (
      <section style={spalte}>
        <div style={kopfStil}>{kopf}</div>
        {children}
      </section>
    );
  }

  return (
    <Collapsible.Root open={offen} onOpenChange={setOffen} render={<section />} style={{ ...spalte, gap: zugeklappt ? 0 : "var(--sp-3)" }}>
      <Collapsible.Trigger
        style={{ ...kopfStil, width: "100%", background: "none", border: "none", borderTop: "1px solid var(--line)", textAlign: "left", cursor: "pointer", fontFamily: "var(--font-ui)", paddingLeft: 0, paddingRight: 0, paddingBottom: zugeklappt ? "var(--sp-3)" : 0 }}
      >
        {kopf}
      </Collapsible.Trigger>
      <Collapsible.Panel style={spalte}>{children}</Collapsible.Panel>
    </Collapsible.Root>
  );
}

/**
 * `editId` gesetzt → bestehenden Vertrag ändern, sonst anlegen. `start` ist der
 * Anfangszustand der Maske; ab dem Öffnen gehört der Zustand der Maske (deshalb
 * useState-Initialwert und kein Effekt — wer die Vorbelegung wechseln will, gibt der
 * Komponente einen anderen `key`).
 */
export function VertragModal({ editId, start, onClose, onSaved, hinweis }: {
  editId?: string | null;
  start: VertragFormular;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
  /** Optionaler Satz über der Maske — etwa, woher die Vorbelegung stammt. */
  hinweis?: ReactNode;
}) {
  const { t } = useTranslation();
  const geld = useGeld();
  const datum = useDatum();
  const [f, setF] = useState<VertragFormular>(start);
  const [personen, setPersonen] = useState<Person[]>([]);
  const [kategorien, setKategorien] = useState<Kategorie[]>([]);
  const [konten, setKonten] = useState<Zahlungskonto[]>([]);
  const [fehler, setFehler] = useState<string | null>(null);
  /**
   * Die Erkennung — `null`, solange sie nicht geladen ist, und beim ANLEGEN dauerhaft.
   *
   * Der Unterschied traegt: gespeichert wird sie nur, wenn hier etwas steht. Sonst
   * schriebe ein Dialog, der die Regel nie zu sehen bekam, eine leere Regel zurueck und
   * schaltete die Erkennung des Vertrags stillschweigend ab.
   */
  const [erkennung, setErkennung] = useState<ErkennungFormular | null>(null);
  /**
   * Soll die Kategorie des Vertrags auf seine zugeordneten Zahlungen geschrieben werden?
   *
   * Ein eigener Zustand und KEIN Formularfeld: die Frage gehört nicht zum Vertrag, sondern
   * zum Speichervorgang. Sie ist bei jedem Öffnen wieder aus — eine Massenänderung an
   * gebuchten Daten darf nicht in einer Vorbelegung stehen, die jemand beim zweiten Mal
   * übersieht.
   */
  const [kategorieUebertragen, setKategorieUebertragen] = useState(false);

  useEffect(() => {
    // Zusammen laden und zusammen setzen — gestaffelte setState lassen die Auswahllisten
    // kurz leer erscheinen und die Vorbelegung damit ins Nichts zeigen.
    (async () => {
      const d = await stammdaten();
      const [p, k, ko] = [[...d.personen], [...d.kategorien], [...d.konten]];
      setPersonen(p);
      setKategorien(k);
      setKonten(ko);
    })();
  }, []);

  /** Die gespeicherte Regel — nur beim BEARBEITEN gibt es eine. */
  useEffect(() => {
    if (!editId) return;
    (async () => {
      const regeln = await vertragserkennungen();
      setErkennung(erkennungAusRegel(regeln.find((e) => e.vertragId === editId), geld.waehrung));
    })();
  }, [editId]);

  /**
   * Die Regel, die beim Anlegen ENTSTEHEN würde — dieselbe, die `vertragAnlegen` sonst
   * still im Hintergrund schreibt (`standardErkennung`), nur schon sichtbar.
   *
   * Sie folgt den Stammdaten, solange niemand den Abschnitt angefasst hat: wer den
   * Anbieternamen tippt, soll das Merkmal mitwachsen sehen, ohne es abzutippen. Sobald
   * `erkennung` gesetzt ist, gewinnt die Handfassung und kein Tippen im Namensfeld nimmt
   * sie wieder weg. Dasselbe Muster wie bei der Richtung im Buchungsdialog: die
   * Ableitung gilt nur bis zur ersten eigenen Wahl.
   */
  const abgeleitet = useMemo(
    () =>
      erkennungAusRegel(
        erkennungsentwurf(f.anbieter, geld.parse(f.betragText) ?? 0, f.glaeubigerId || undefined, f.vorlage),
        geld.waehrung,
      ),
    [f.anbieter, f.betragText, f.glaeubigerId, f.vorlage, geld],
  );

  /** Was gerade in der Maske steht — die geladene Regel, die Handfassung oder die Ableitung. */
  const erkennungJetzt = erkennung ?? (editId ? null : abgeleitet);

  /** Regel aus der Maske und was sie trifft — beides brauchen Kopfzeile und Abschnitt. */
  const regel = useMemo(
    () =>
      erkennungJetzt ? regelAusErkennung(editId ?? ENTWURF_VERTRAG_ID, erkennungJetzt, geld.parse) : null,
    [editId, erkennungJetzt, geld],
  );

  /**
   * Die Regel, wie sie gefragt wird: erst, wenn eine kurze Weile nichts geändert wurde
   * (`PROBE_WARTEN_MS`). Verglichen über ihre Form, nicht über das Objekt — die Maske baut
   * bei jedem Rendern ein neues.
   */
  const regelSchluessel = JSON.stringify(regel);
  const [regelGefragt, setRegelGefragt] = useState<{ regel: Vertragserkennung | null; schluessel: string } | null>(null);
  useEffect(() => {
    const zeit = setTimeout(() => setRegelGefragt({ regel, schluessel: regelSchluessel }), PROBE_WARTEN_MS);
    return () => clearTimeout(zeit);
  }, [regelSchluessel]);

  /**
   * Was die Regel im Bestand trifft — IMMER, auch beim Anlegen.
   *
   * Bis 2026-09-13 kam die Probe nur beim Bearbeiten, und der Erkennungsabschnitt mit ihr:
   * wer einen Vertrag von Hand erfasste, bekam eine Regel zugeschrieben, ohne sie je zu
   * sehen, und konnte sie erst nach Speichern und erneutem Öffnen anfassen. Die
   * Begründung dafür war, ein Vertrag ohne Id habe keinen Ort für eine Regel — das
   * stimmt für das SPEICHERN und nicht fürs Anzeigen: die Probe fragt nur, welche
   * Zahlungen die Merkmale treffen, und dafür braucht es keine Vertrags-Id.
   *
   * Sie wird hier gefragt und nicht im Abschnitt, weil die zugeklappte Zeile die
   * Trefferzahl mitnennt: sonst muesste man aufklappen, um zu sehen, ob es etwas zu
   * sehen gibt — derselbe Grund, aus dem die Konditionen ihre Zusammenfassung tragen.
   *
   * Gerechnet wird am Ort der Daten (`erkennungsprobe`, seit 2026-12-07); bis dahin holte
   * der Dialog jede Zahlungsspur des Bestands und rechnete selbst. Bis die nächste Antwort
   * da ist, bleibt die vorige stehen — sonst sprängen Trefferzahl und Liste bei jeder
   * Änderung auf null.
   */
  const probeGeladen = useNachladen(
    regelGefragt ? () => erkennungsprobe(regelGefragt.regel) : null,
    [regelGefragt?.schluessel],
    { behalten: true },
  );
  const probe = probeGeladen.wert ?? LEERE_PROBE;

  /**
   * Der Vorschlag aus den Handzuordnungen und die Zahl der zugeordneten Zahlungen — nur
   * beim Bearbeiten, beim Anlegen gibt es noch keinen Vertrag, dem etwas zugeordnet wäre.
   * Gerechnet über dieselbe Spurbildung wie die Probe (`merkmalsvorschlag`).
   */
  const vorschlag = useNachladen(editId ? () => merkmalsvorschlag(editId) : null, [editId]).wert;

  /**
   * Wie viele Zahlungen dem Vertrag zugeordnet sind — die Zahl an der Übertragen-Zeile.
   * Beim Anlegen ist sie 0; dann nennt die Zeile keine Zahl. Warum nicht die Trefferzahl
   * der Probe, steht an `Merkmalsvorschlag.zugeordnet`.
   */
  const zugeordneteZahlungen = vorschlag?.zugeordnet ?? 0;

  /**
   * Was in den Konditionen steht, in einer Zeile — die Beschriftung des zugeklappten
   * Abschnitts. Leer, wenn nichts drinsteht; dann greift der Standard-Hinweis.
   */
  const konditionen = [
    // Zuerst, weil es die anderen Angaben entwertet: wer gekündigt hat, fragt nicht mehr
    // nach Frist und Verlängerung. Und es muss im ZUGEKLAPPTEN Abschnitt zu lesen sein —
    // sonst sieht ein gekündigter Vertrag in seiner eigenen Maske aus wie ein laufender.
    f.ende && t("vertraege.gekuendigtZum", { datum: datum.mitJahr(f.ende) }),
    f.mindestlaufzeit && t("vertraege.zusammenMindestlaufzeit", { monate: f.mindestlaufzeit }),
    f.kuendigungsfrist && t("vertraege.zusammenKuendigungsfrist", { monate: f.kuendigungsfrist }),
    f.verlaengerung === "keine" ? t("vertraege.zusammenKeineVerlaengerung") : null,
    f.inhaberId ? personen.find((p) => p.id === f.inhaberId)?.name : null,
  ]
    .filter(Boolean)
    .join(" · ");

  function setze<K extends keyof VertragFormular>(feld: K, wert: VertragFormular[K]) {
    setF((v) => ({ ...v, [feld]: wert }));
  }

  /**
   * Die Art „Umbuchung" zieht den Charakter mit.
   *
   * Sonst gäbe es den Zustand „Umbuchungsvertrag mit Charakter Aufwand" — eine
   * Vereinbarung, die sagt, das Geld verlasse den erfassten Bereich, und zugleich, es
   * bleibe darin. Das Zielkonto erschiene dann nicht, und der Vertrag bliebe stumm ein
   * gewöhnlicher.
   */
  function artWaehlen(art: Vertragsart) {
    setF((v) => ({ ...v, art, charakter: art === "umbuchung" ? "Umschichtung" : v.charakter }));
  }

  /** Kategorie wählen belegt den Charakter mit — er folgt fast immer der Kategorie. */
  function kategorieWaehlen(id: string) {
    const k = kategorien.find((x) => x.id === id);
    setF((v) => ({ ...v, kategorieId: id, charakter: k ? k.defaultCharakter : v.charakter }));
  }

  async function speichern() {
    setFehler(null);
    const eingabe = {
      anbieter: f.anbieter,
      inhaberId: f.inhaberId || undefined,
      beginn: f.beginn,
      ersteZahlung: f.ersteZahlung || undefined,
      mindestlaufzeitMonate: f.mindestlaufzeit ? Number(f.mindestlaufzeit) : undefined,
      verlaengerung: f.verlaengerung,
      verlaengerungMonate: f.verlaengerungMonate ? Number(f.verlaengerungMonate) : undefined,
      art: f.art,
      kuendigungsfristMonate: f.kuendigungsfrist ? Number(f.kuendigungsfrist) : undefined,
      ende: f.ende || undefined,
      betrag: geld.parse(f.betragText) ?? 0,
      rhythmus: f.rhythmus,
      charakter: f.charakter,
      kategorieId: f.kategorieId || undefined,
      kontoId: f.kontoId || undefined,
      gegenkontoId: f.gegenkontoId || undefined,
      glaeubigerId: f.glaeubigerId || undefined,
      vorlage: f.vorlage,
    };
    try {
      const vertragId = editId
        ? (await vertragAktualisieren(editId, eingabe, heuteIso()), editId)
        : (await vertragAnlegen(eingabe)).vertrag.id;
      // Die Erkennung NACH dem Vertrag: `vertragAnlegen` legt fuer einen Vertrag ohne
      // Regel die Standardregel an, und die soll nicht die gerade bearbeitete
      // ueberschreiben.
      //
      // Beim Anlegen zaehlt nur die HANDFASSUNG (`erkennung`). Hat niemand den Abschnitt
      // angefasst, steht dort die Ableitung — und die ist Zeichen fuer Zeichen dieselbe
      // Regel, die `erkennungSicherstellen` gerade geschrieben hat. Sie ein zweites Mal
      // zu speichern waere folgenlos und trotzdem falsch: es hinge davon ab, dass beide
      // Wege gleich rechnen, und die erste Abweichung faende niemand.
      const zuSpeichern = editId ? regel : erkennung && regelAusErkennung(vertragId, erkennung, geld.parse);
      if (zuSpeichern && f.art !== "umbuchung") await vertragserkennungSpeichern(zuSpeichern);
      // Der frisch erfasste Vertrag greift RÜCKWIRKEND: Anlegen, Ändern und Speichern der
      // Regel pflegen danach selbst die Zuordnungen (`danachPflegen` in `dienste.ts`).
      // Die Kategorie deshalb erst jetzt — vorher gäbe es die Zuordnungen nicht, über die
      // der Use-Case läuft, und bei einem frisch angelegten Vertrag wäre es ein Leerlauf.
      if (kategorieUebertragen && f.kategorieId) await vertragskategorieUebertragen(vertragId);
      await onSaved();
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
    }
  }

  return (
    <Modal
      title={editId ? t("vertraege.modalBearbeiten") : t("vertraege.anlegen")}
      subtitle={t("vertraege.modalUntertitel")}
      onClose={onClose}
      footer={
        <>
          <Button variant="primary" onClick={speichern}>
            {t("vertraege.speichern")}
          </Button>
          <Button variant="link" onClick={onClose}>
            {t("vertraege.abbrechen")}
          </Button>
          {fehler && <span className="err">{fehler}</span>}
        </>
      }
    >
      {hinweis && (
        <div className="hinweis" style={{ marginBottom: "var(--sp-3)" }}>
          {hinweis}
        </div>
      )}

      <FormField label={t("vertraege.feldAnbieter")} required>
        <input className="field" value={f.anbieter} onChange={(e) => setze("anbieter", e.target.value)} placeholder={t("vertraege.feldAnbieterPlatzhalter")} />
      </FormField>

      <Abschnitt titel={t("vertraege.abschnittZahlung")} hinweis={t("vertraege.abschnittZahlungHinweis")}>
        <div className="form-grid">
          <FormField label={`${t("vertraege.feldBetrag")} ${geld.symbol}`} required hint={t("vertraege.feldBetragHinweis")}>
            <input className="field" inputMode="decimal" value={f.betragText} onChange={(e) => setze("betragText", e.target.value)} placeholder={geld.format(0)} />
          </FormField>
          <FormField label={t("vertraege.feldRhythmus")}>
            <Auswahl
              ariaLabel={t("vertraege.feldRhythmus")}
              wert={f.rhythmus}
              aufAenderung={(v) => setze("rhythmus", v as Rhythmus)}
              optionen={RHYTHMEN.map((r) => ({ wert: r, text: t(`vertraege.rhythmus.${r}`) }))}
            />
          </FormField>
          <FormField label={t("vertraege.feldErsteZahlung")} hint={t("vertraege.feldErsteZahlungHinweis")}>
            <Datumsfeld ariaLabel={t("vertraege.feldErsteZahlung")} wert={f.ersteZahlung} aufAenderung={(v) => setze("ersteZahlung", v)} />
          </FormField>
          <FormField label={t("vertraege.feldKonto")} hint={t("vertraege.optional")}>
            <Auswahl
              ariaLabel={t("vertraege.feldKonto")}
              wert={f.kontoId}
              aufAenderung={(v) => setze("kontoId", v)}
              optionen={[{ wert: "", text: "—" }, ...waehlbareKonten(konten, f.kontoId).map((k) => ({ wert: k.id, text: k.bezeichnung }))]}
            />
          </FormField>
          <FormField label={t("vertraege.feldKategorie")} hint={t("vertraege.feldKategorieHinweis")}>
            <CategoryPicker kategorien={kategorien} value={f.kategorieId} onChange={kategorieWaehlen} />
          </FormField>
          <FormField label={t("vertraege.feldCharakter")}>
            <Auswahl
              ariaLabel={t("vertraege.feldCharakter")}
              wert={f.charakter}
              aufAenderung={(v) => setze("charakter", v as Charakter)}
              optionen={CHARAKTERE.map((c) => ({ wert: c, text: t(`charakter.${c}`) }))}
            />
          </FormField>
          {/* Das Zielkonto erscheint nur bei einer Umschichtung — und genau daran wird
              ein Umbuchungsvertrag später wiedererkannt: nicht am Empfänger (bei einer
              Zahlung zwischen zwei eigenen Konten steht dort je nach Bank die eigene
              IBAN, der eigene Name oder nichts), sondern am WEG, zusammen mit Betrag und
              Termin (`umbuchungErkennung`). Ohne Zielkonto bleibt
              die Regel ein Plan ohne Ist. */}
          {f.charakter === "Umschichtung" && (
            <FormField label={t("vertraege.feldZielkonto")} hint={t("vertraege.feldZielkontoHinweis")}>
              <Auswahl
                ariaLabel={t("vertraege.feldZielkonto")}
                wert={f.gegenkontoId}
                aufAenderung={(v) => setze("gegenkontoId", v)}
                optionen={[
                  { wert: "", text: "—" },
                  ...konten.filter((k) => k.id !== f.kontoId).map((k) => ({ wert: k.id, text: k.bezeichnung })),
                ]}
              />
            </FormField>
          )}
        </div>

        {/* Die Kategorie rückwirkend auf die zugeordneten Zahlungen.

            Sie steht HIER und nicht im Erkennungsabschnitt: es geht um die Kategorie, und
            die steht drei Felder darüber. Und sie steht nur da, wenn eine Kategorie
            gewählt ist — ohne sie hiesse „übertragen" leeren, und das ist eine andere
            Handlung als die, die der Haken anbietet.

            Warum überhaupt ein Haken und nicht von selbst: eine Vertragszuordnung sagt
            „diese Buchung gehört zu diesem Vertrag". Daraus automatisch die Kategorie
            umzuschreiben, machte aus dem Abgleich — der bei jedem Öffnen des Bereichs
            läuft — eine Massenänderung an gebuchten Daten. Wer eine Zahlung bewusst
            anders einsortiert hat, verlöre das beim nächsten Hinsehen. */}
        {f.kategorieId && (
          <div>
            <Kaestchen an={kategorieUebertragen} aufAendern={setKategorieUebertragen} style={{ display: "flex" }}>
              <span style={{ fontSize: "var(--fs-sm)" }}>
                {zugeordneteZahlungen > 0
                  ? t("vertraege.kategorieUebertragenZahl", { count: zugeordneteZahlungen })
                  : t("vertraege.kategorieUebertragen")}
              </span>
            </Kaestchen>
            {kategorieUebertragen && (
              <p className="hinweis" style={{ margin: "6px 0 0 26px", maxWidth: 560 }}>
                {t("vertraege.kategorieUebertragenHinweis")}
              </p>
            )}
          </div>
        )}
      </Abschnitt>

      {/* Die Erkennung — beim BEARBEITEN als eigener Abschnitt, beim Anlegen nur als
          Satz. Sie steht direkt hinter der Zahlung, weil sie an ihr haengt: wer den
          Betrag aendert, muss die Betragsspanne im selben Atemzug sehen koennen, sonst
          faellt der Vertrag nach dem Speichern aus seiner eigenen Regel.

          Bis hierher lag das hinter einem eigenen Knopf in der Vertragsliste — an einem
          Ort, an dem niemand nach den Eigenschaften eines Vertrags sucht, und mit einem
          zweiten Speichern-Knopf, der eine zweite Gelegenheit war, das eine zu sichern
          und das andere zu verwerfen.

          Bei einem UMBUCHUNGSVERTRAG steht statt des Abschnitts ein Satz. Er wird nicht
          an Merkmalen erkannt, sondern am WEG (Konto → Gegenkonto, siehe
          `umbuchungErkennung`) — eine Merkmalsliste waere dort nicht bloss nutzlos,
          sondern eine Falle: `erkennungSicherstellen` legt auch ihm die Standardregel
          aus dem Anbieternamen an, die nie trifft, und die Zeile meldete dann „trifft
          nie" an einer Einstellung, die voellig richtig ist. Wer das „behebt", tippt
          Muster ein, die nie greifen koennen. */}
      {f.art === "umbuchung" && (
        <p className="hinweis" style={{ margin: "var(--sp-3) 0 0" }}>
          {t("vertraege.regel.umbuchungHinweis")}
        </p>
      )}
      {erkennungJetzt && f.art !== "umbuchung" && (
        <Abschnitt
          titel={t("vertraege.regel.abschnitt")}
          hinweis={t("vertraege.regel.zusammen", {
            merkmale: regel?.merkmale.length ?? 0,
            count: probe.anzahl,
          })}
          einklappbar
        >
          <ErkennungsBereich
            anbieter={f.anbieter}
            konten={konten}
            f={erkennungJetzt}
            aufAenderung={setErkennung}
            probe={probe}
            vorschlag={vorschlag}
          />
        </Abschnitt>
      )}
      {/* Konditionen zugeklappt: beim Anlegen sind sie fast immer leer, beim Bearbeiten
          geht es meist um Betrag oder Kategorie. Damit nichts unsichtbar wird, was
          drinsteht, trägt die zugeklappte Zeile eine Zusammenfassung — sonst müsste man
          aufklappen, nur um zu sehen, ob es etwas zu sehen gibt. */}
      <Abschnitt
        titel={t("vertraege.abschnittVertrag")}
        hinweis={konditionen || t("vertraege.abschnittVertragHinweis")}
        einklappbar
      >
        <div className="form-grid">
          {/* Die Art steht VOR den Fristen: sie entscheidet, ob die Kündigungswarnung
              überhaupt gemeint ist. */}
          <FormField label={t("vertraege.feldArt")} hint={t(`vertraege.artHinweis.${f.art}`)}>
            <Auswahl
              ariaLabel={t("vertraege.feldArt")}
              wert={f.art}
              aufAenderung={(v) => artWaehlen(v as Vertragsart)}
              optionen={[
                { wert: "abo", text: t("vertraege.art.abo") },
                { wert: "dauervertrag", text: t("vertraege.art.dauervertrag") },
                { wert: "umbuchung", text: t("vertraege.art.umbuchung") },
              ]}
            />
          </FormField>
          <FormField label={t("vertraege.feldBeginn")} hint={t("vertraege.feldBeginnHinweis")}>
            <Datumsfeld ariaLabel={t("vertraege.feldBeginn")} wert={f.beginn} aufAenderung={(v) => setze("beginn", v)} />
          </FormField>
          {/* Direkt neben dem Beginn: Anfang und Ende sind ein Paar. Ein Feld und kein
              Knopf „Kündigen", weil die Kündigung fast immer zu einem künftigen Tag wirkt —
              und weil ein geleertes Feld sie ebenso einfach zurücknimmt. */}
          <FormField label={t("vertraege.feldEnde")} hint={t("vertraege.feldEndeHinweis")}>
            <Datumsfeld ariaLabel={t("vertraege.feldEnde")} wert={f.ende} aufAenderung={(v) => setze("ende", v)} />
          </FormField>
          <FormField label={t("vertraege.feldInhaber")} hint={t("vertraege.optional")}>
            <Auswahl
              ariaLabel={t("vertraege.feldInhaber")}
              wert={f.inhaberId}
              aufAenderung={(v) => setze("inhaberId", v)}
              optionen={[{ wert: "", text: "—" }, ...personen.map((p) => ({ wert: p.id, text: p.name }))]}
            />
          </FormField>
          <FormField label={t("vertraege.feldMindestlaufzeit")} hint={t("vertraege.optional")}>
            <input className="field" inputMode="numeric" value={f.mindestlaufzeit} onChange={(e) => setze("mindestlaufzeit", e.target.value)} placeholder={t("vertraege.feldMindestlaufzeitPlatzhalter")} />
          </FormField>
          <FormField label={t("vertraege.feldKuendigungsfrist")} hint={t("vertraege.optional")}>
            <input className="field" inputMode="numeric" value={f.kuendigungsfrist} onChange={(e) => setze("kuendigungsfrist", e.target.value)} placeholder={t("vertraege.feldKuendigungsfristPlatzhalter")} />
          </FormField>
          <FormField label={t("vertraege.feldVerlaengerung")}>
            <Auswahl
              ariaLabel={t("vertraege.feldVerlaengerung")}
              wert={f.verlaengerung}
              aufAenderung={(v) => setze("verlaengerung", v as Verlaengerungsart)}
              optionen={[
                { wert: "automatisch", text: t("vertraege.verlaengerung.automatisch") },
                { wert: "keine", text: t("vertraege.verlaengerung.keine") },
              ]}
            />
          </FormField>
          {/* Ohne automatische Verlängerung hat der Schritt keine Bedeutung — ein Feld,
              das nichts tut, kostet in jeder Maske Aufmerksamkeit. */}
          {f.verlaengerung === "automatisch" && (
            <FormField label={t("vertraege.feldVerlaengerungMonate")} hint={t("vertraege.feldVerlaengerungMonateHinweis")}>
              <input className="field" inputMode="numeric" value={f.verlaengerungMonate} onChange={(e) => setze("verlaengerungMonate", e.target.value)} placeholder={t("vertraege.feldVerlaengerungMonatePlatzhalter")} />
            </FormField>
          )}
        </div>
      </Abschnitt>
    </Modal>
  );
}
