// Eine Rücklage anlegen oder bearbeiten.
//
// Von Paket 4 des Umbaus (ADR-0006) bis Migration 90 trug dieser Dialog auch die
// Rücklage, die weiterläuft, und zeigte ihre Sorte. Sie ist seither ein Budget mit
// Übertrag und hat ihren Dialog im Bereich Budgets; jede Rücklage hier wird abgeschlossen.
//
// Was an den Feldern Entscheidung ist:
//
//   • **Die Kategorie ist freiwillig** (seit 2026-12-01). Mit ihr trägt eine Sparrate die
//     Ausgaben dort von selbst (der Urlaub mit eigener Kategorie); ohne sie trägt sie,
//     was man ihr an der Buchung zuordnet (die Kamera). Eine gesetzte lässt sich lösen.
//     Eine ohne Kategorie aus der Zeit vor der Zuordnung (`istAltbestand`) wird weiter
//     ausgebucht; der Dialog sagt das. **Ein Wertverlust hat das Feld nicht** (seit Migration 89):
//     ihm gehört die Buchung seines Kaufs, gesucht im Dialog; sie füllt Wert und Tag.
//     Eine Kategorie aus der Zeit davor bleibt, bis jemand sie hier ausdrücklich löst.
//   • **Die Rate ist eine Reihe mit „gilt ab"**, wie der Budgetbetrag: beim Bearbeiten gilt
//     eine geänderte Rate ab dem laufenden Monat, eine ältere Version lässt sich antippen
//     und korrigieren oder entfernen (nie die letzte).
//   • **Die erste Frage ist die ART** (seit 2026-11-27): „Wertverlust" oder „Sparrate" —
//     die beiden Gruppen des Bereichs. Die Felder darunter folgen ihr: ein Wertverlust
//     fragt nach Kaufpreis, Kaufdatum und Nutzungsdauer (Pflicht, offen statt
//     eingeklappt); eine Sparrate zeigt keine Kaufangaben. Die Art ist ein eigenes, gespeichertes
//     Feld (`Ruecklage.gruppe`, Migration 87) und lässt sich auch später ändern.
//   • **Ein Wertverlust fragt nur drei Dinge**: was die Sache wert war, an welchem Tag,
//     und wie lange sie ab da hält (am Kauftag ist der Wert der Kaufpreis). Ziel, Frist,
//     Rate und Beginn zeigt er nicht — sie folgen daraus (`wertverlustplan` im Kern),
//     und darunter steht vorgerechnet, womit die Rücklage beginnt und was sie im Monat
//     zurücklegt (`wertverlustVorschau`).
//
// Bis 2026-11-10 lag sein Zustand im `RuecklagenScreen`; als eigene Komponente mit eigenem
// Zustand beginnt jeder Dialog frisch — der Screen sagt nur, für welche Rücklage.
//
// Er lag bis 2026-11-16 in `bausteine/`, weil ihn auch der Bereich Budgets öffnete: ein
// Vorschlag der Art „Rücklage" legte von dort eine an. Seit der Vorschlag im Bereich
// Rücklagen steht, öffnet ihn nur noch dieser — und ein Baustein, den ein Bereich
// benutzt, ist ein Teil dieses Bereichs (`../bausteine/CLAUDE.md`).

import { useEffect, useState } from "react";
import { useNachladen } from "../bausteine/useNachladen";
import { useTranslation } from "react-i18next";
import {
  hatZiel,
  istAltbestand,
  minorZuMajor,
  monatsRuecklage,
  zielfelder,
  wertverlustVorschau,
  waehlbareKonten,
  type Kategorie,
  type Kategoriebelegung,
  type Kaufbuchung,
  type Ruecklage,
  type Ruecklagengruppe,
  type Zahlungskonto,
} from "../../../application";
import { ruecklageAktualisieren, ruecklageAnlegen, ruecklageRateLoeschen } from "../../dienstzugang";
import { Button, FormField } from "../bausteine";
import { Auswahl } from "../bausteine/Auswahl";
import { Kaestchen } from "../bausteine/Kaestchen";
import { CategoryPicker } from "../bausteine/CategoryPicker";
import { Datumsfeld } from "../bausteine/Datumsfeld";
import { IconButton, IconLeiste } from "../bausteine/IconButton";
import { Option, Optionsgruppe } from "../bausteine/Optionsgruppe";
import { Modal } from "../bausteine/Modal";
import { fehlerNachricht, useGeld } from "../bausteine/einstellungenKontext";
import { useLoeschfrage } from "../bausteine/Loeschfrage";

/** Wie lange nach dem letzten Anschlag die Kaufsuche fragt — kurz genug, dass es wie Tippen wirkt. */
const KAUFSUCHE_PAUSE_MS = 250;

/** Die beiden Formen einer Rücklage — die Wahl im Dialog, nicht im Datenmodell. */
type Form = "ziel" | "rate";

export function RuecklageDialog({
  ruecklage,
  heute,
  konten,
  kategorien,
  kategoriebelegung,
  kaufsuche,
  onClose,
  onGespeichert,
  onGeaendert,
}: {
  /** `null` legt eine neue an. */
  ruecklage: Ruecklage | null;
  heute: string;
  konten: readonly Zahlungskonto[];
  kategorien: readonly Kategorie[];
  /** Was an jeder Kategorie schon hängt — für die beiden Hinweise unter dem Feld. */
  kategoriebelegung?: Kategoriebelegung;
  /**
   * Sucht die Buchung des Kaufs (`kaufsuche`, vom Screen an die Rücklage gebunden); die
   * gewählte steht immer vorn. Ohne sie zeigt der Dialog das Feld nicht.
   *
   * Seit 2026-12-06 eine Anfrage und keine Suche in einer mitgeschickten Liste: die trug
   * fast jede Buchung des Bestands und ging im Server-Betrieb bei jedem Öffnen des
   * Bereichs über die Leitung. Gefragt wird nach einer kurzen Tipppause, und eine Antwort,
   * die nach einer jüngeren Frage ankommt, wird verworfen (`useNachladen`).
   */
  kaufsuche?: (suche: string, gewaehlt: string | undefined) => Promise<readonly Kaufbuchung[]>;
  onClose: () => void;
  onGespeichert: () => void | Promise<void>;
  /** Nach dem Entfernen einer Version der Rate: neu laden, ohne den Dialog zu schliessen. */
  onGeaendert?: () => void | Promise<void>;
}) {
  const { t } = useTranslation();
  const geld = useGeld();
  const loeschfrage = useLoeschfrage();
  const r = ruecklage;
  const laufend = heute.slice(0, 7);
  const [form, setForm] = useState<Form>(r ? (hatZiel(r) ? "ziel" : "rate") : "ziel");
  const [bezeichnung, setBezeichnung] = useState(r?.bezeichnung ?? "");
  // Das Ziel, das heute gilt; hat es sich geändert, steht an der Rücklage noch das vom Beginn.
  const gilt = r ? zielfelder(r, laufend) : {};
  const zielAnfangs = gilt.ziel == null ? "" : String(minorZuMajor(gilt.ziel, geld.waehrung));
  const fristAnfangs = gilt.fristMonate == null ? "" : String(gilt.fristMonate);
  const [ziel, setZiel] = useState(zielAnfangs);
  const [fristMonate, setFristMonate] = useState(fristAnfangs);
  const zielUnveraendert = !!r && hatZiel(r) && ziel === zielAnfangs && fristMonate === fristAnfangs;
  // Die freie Rate steht seit Migration 80 in der Reihe; `monatsRuecklage` nimmt die, die zuletzt gilt.
  const [rate, setRate] = useState(
    r && !hatZiel(r) ? String(minorZuMajor(monatsRuecklage(r), geld.waehrung)) : "",
  );
  const [beginn, setBeginn] = useState(r?.beginn ?? heute);
  const [kontoId, setKontoId] = useState(r?.kontoId ?? "");
  const [kategorieId, setKategorieId] = useState(r?.kategorieId ?? "");
  /** Den Altbestand zum Sparziel machen — nur auf ausdrücklichen Wunsch, nie vorbelegt. */
  const [alsSparziel, setAlsSparziel] = useState(false);
  /** Ab welchem Monat die eingetippte Rate gilt — beim Bearbeiten der laufende. */
  const [rateAb, setRateAb] = useState(laufend);
  // Kauf und Nutzungsdauer (Migration 82) — nur für die Anzeige des Wertverlusts, nur bei
  // einer, die abgeschlossen wird. Aufgeklappt, wenn schon etwas eingetragen ist.
  const [kaufDatum, setKaufDatum] = useState(r?.kauf?.datum ?? "");
  const [kaufPreis, setKaufPreis] = useState(r?.kauf ? String(minorZuMajor(r.kauf.preis, geld.waehrung)) : "");
  const [nutzungsdauer, setNutzungsdauer] = useState(r?.kauf ? String(r.kauf.nutzungsdauerMonate) : "");
  /** Die Buchung, mit der die Sache gekauft wurde — nur an einem Wertverlust (Migration 89). */
  const [kaufBuchungId, setKaufBuchungId] = useState(r?.kauf?.buchungId ?? "");
  const [kaufSuche, setKaufSuche] = useState("");
  /** Die Art — die erste Frage des Dialogs, gespeichert an der Rücklage; ein Vorschlag ist eine Sparrate. */
  const [gruppe, setGruppe] = useState<Ruecklagengruppe>(r?.gruppe ?? "sparrate");
  const istWertverlust = gruppe === "wertverlust";
  /** Womit ein Wertverlust beginnt und was er im Monat zurücklegt — aus der Anwendung, nicht hier gerechnet. */
  const vorschau = istWertverlust ? wertverlustVorschau(geld.parse(kaufPreis), kaufDatum, Number(nutzungsdauer), beginn) : null;
  /** Der Suchtext nach einer Tipppause — erst er wird gefragt, nicht jeder Anschlag. */
  const [suchbegriff, setSuchbegriff] = useState("");
  useEffect(() => {
    const warte = setTimeout(() => setSuchbegriff(kaufSuche), KAUFSUCHE_PAUSE_MS);
    return () => clearTimeout(warte);
  }, [kaufSuche]);
  /**
   * Die gewählte Kaufbuchung, sobald sie bekannt ist: aus dem Klick oder aus der ersten
   * Antwort (beim Bearbeiten steht nur ihre ID an der Rücklage). Gehalten, damit die Zeile
   * nicht verschwindet, während eine neue Frage unterwegs ist.
   */
  const [bekannterKauf, setBekannterKauf] = useState<Kaufbuchung | null>(null);
  const gewaehltUnbekannt = !!kaufBuchungId && bekannterKauf?.id !== kaufBuchungId;
  const treffer = useNachladen(
    istWertverlust && kaufsuche && (suchbegriff.trim() || gewaehltUnbekannt)
      ? () => kaufsuche(suchbegriff, kaufBuchungId || undefined)
      : null,
    [istWertverlust, suchbegriff, kaufBuchungId, gewaehltUnbekannt],
  );
  const kauftreffer = kaufSuche.trim() ? (treffer.wert ?? []).filter((b) => b.id !== kaufBuchungId) : [];
  useEffect(() => {
    const b = treffer.wert?.find((x) => x.id === kaufBuchungId);
    if (b) setBekannterKauf(b);
  }, [treffer.wert, kaufBuchungId]);
  const gewaehlterKauf = kaufBuchungId && bekannterKauf?.id === kaufBuchungId ? bekannterKauf : undefined;
  /** „Keine Treffer" erst, wenn die Antwort zum getippten Text da ist — vorher wäre es geraten. */
  const sucheBeantwortet = !treffer.laedt && suchbegriff === kaufSuche;
  // Ein Wertverlust braucht keine Kategorie. Eine bestehende bleibt stehen, bis jemand sie
  // hier löst — still wegnehmen änderte vergangene Monate, ohne dass es jemand wollte.
  const alteKategorie = istWertverlust && r?.kategorieId ? r.kategorieId : "";

  /** Die Buchung des Kaufs wählen: sie sagt, was die Sache gekostet hat und wann. */
  function kaufWaehlen(b: Kaufbuchung) {
    setBekannterKauf(b);
    setKaufBuchungId(b.id);
    setKaufPreis(String(minorZuMajor(Math.abs(b.betrag), geld.waehrung)));
    setKaufDatum(b.datum);
    setKaufSuche("");
    setFehler(null);
  }
  function gruppeWaehlen(g: Ruecklagengruppe) {
    setGruppe(g);
    setFehler(null);
  }
  const [fehler, setFehler] = useState<string | null>(null);
  const reihe = r?.raten ?? [];
  // Die beiden Hinweise zur Kategorie: eine andere Rücklage daran heisst, dass Buchungen
  // dort künftig warten; ein monatliches Budget daran nimmt eine neu gewählte Kategorie
  // nicht an (der Altfall bleibt, wie er ist — das Budget gewinnt).
  const andere = (kategorieId && kategoriebelegung?.ruecklagen.get(kategorieId)?.filter((x) => x.id !== r?.id)) || [];
  const mitBudget = !!kategorieId && kategorieId !== r?.kategorieId && !!kategoriebelegung?.vergeben.has(kategorieId);

  const kaufzeile = (b: Kaufbuchung) => `${b.datum} · ${geld.formatMitSymbol(b.betrag)}${b.bezeichnung ? ` · ${b.bezeichnung}` : ""}`;

  /** Eine bestehende Version der Rate zum Korrigieren ins Feld holen. */
  function versionBearbeiten(abMonat: string, betrag: number) {
    setRateAb(abMonat);
    setRate(String(minorZuMajor(betrag, geld.waehrung)));
    setFehler(null);
  }

  async function versionLoeschen(abMonat: string) {
    if (!r) return;
    setFehler(null);
    try {
      await ruecklageRateLoeschen(r.id, abMonat);
      await onGeaendert?.();
      if (rateAb === abMonat) setRateAb(laufend);
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
    }
  }

  async function speichern() {
    setFehler(null);
    // Nur die Felder DER GEWÄHLTEN FORM gehen mit. Sonst schickte ein Formularwechsel
    // beides los, und der Use-Case wiese es als Widerspruch ab — mit einer Meldung über
    // ein Feld, das gerade gar nicht zu sehen ist.
    const eingabe = {
      bezeichnung,
      // Ein Wertverlust schickt weder Ziel noch Rate: beides rechnet die Anwendung aus
      // Wert, Stichtag und Haltbarkeit.
      // Wer das Ziel nicht anfasst, schickt zurück, was an der Rücklage steht: so bleibt auch
      // stehen, was sich daran ab einem Monat geändert hat.
      ziel: !istWertverlust && form === "ziel" ? (zielUnveraendert ? r.ziel : (geld.parse(ziel) ?? 0)) : undefined,
      fristMonate: !istWertverlust && form === "ziel" ? (zielUnveraendert ? r.fristMonate : Number(fristMonate) || 0) : undefined,
      zielAb: !istWertverlust && form === "ziel" && r && !zielUnveraendert ? laufend : undefined,
      rate: !istWertverlust && form === "rate" ? (geld.parse(rate) ?? 0) : undefined,
      rateAb: !istWertverlust && r && form === "rate" ? rateAb : undefined,
      beginn,
      kontoId: kontoId || undefined,
      // Ein Wertverlust schickt nur eine Kategorie, die schon dranhing und nicht gelöst wurde.
      kategorieId: (istWertverlust ? (alteKategorie && kategorieId === alteKategorie ? alteKategorie : "") : kategorieId) || undefined,
      gruppe,
      alsSparzielFuehren: r && istAltbestand(r) && !istWertverlust && !kategorieId ? alsSparziel : undefined,
      // Kauf und Nutzungsdauer gehen immer mit — auch bei einer Sparrate: dort ruhen
      // sie, und wer wieder auf Wertverlust stellt, findet sie vor.
      kaufDatum: kaufDatum || undefined,
      kaufPreis: kaufPreis.trim() ? (geld.parse(kaufPreis) ?? 0) : undefined,
      nutzungsdauerMonate: nutzungsdauer.trim() ? Number(nutzungsdauer) || 0 : undefined,
      kaufBuchungId: istWertverlust ? kaufBuchungId || undefined : undefined,
    };
    try {
      if (r) await ruecklageAktualisieren(r.id, eingabe, heute);
      else await ruecklageAnlegen(eingabe);
      await onGespeichert();
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
    }
  }

  return (
    <Modal
      title={r ? t("ruecklagen.modalBearbeiten") : t("ruecklagen.modalAnlegen")}
      subtitle={t(istWertverlust ? "ruecklagen.wertverlust.modalUntertitel" : "ruecklagen.modalUntertitel")}
      onClose={onClose}
      footer={<><Button variant="primary" onClick={speichern}>{t("ruecklagen.speichern")}</Button><Button variant="link" onClick={onClose}>{t("ruecklagen.abbrechen")}</Button>{fehler && <span className="err">{fehler}</span>}</>}
    >
      <Optionsgruppe wert={gruppe} aufAendern={gruppeWaehlen} label={t("ruecklagen.art.frage")} style={{ marginBottom: "var(--sp-4)" }}>
        <div style={{ fontWeight: "var(--fw-semi)", marginBottom: "var(--sp-2)" }}>{t("ruecklagen.art.frage")}</div>
        <Option wert="sparrate">
          <span><b>{t("ruecklagen.art.sparrate.titel")}</b> <span className="hinweis">{t("ruecklagen.art.sparrate.text")}</span></span>
        </Option>
        <Option wert="wertverlust">
          <span>
            <b>{t("ruecklagen.art.wertverlust.titel")}</b>{" "}
            <span className="hinweis">{t("ruecklagen.art.wertverlust.text")}</span>
          </span>
        </Option>
      </Optionsgruppe>

      <div className="form-grid">
        <FormField label={t("ruecklagen.feldBezeichnung")} required>
          <input className="field" value={bezeichnung} onChange={(e) => setBezeichnung(e.target.value)} placeholder={t("ruecklagen.feldBezeichnungPlatzhalter")} />
        </FormField>

        {/* Freiwillig: mit Kategorie findet eine Sparrate ihre Ausgaben von selbst, ohne
            trägt sie, was ihr zugeordnet ist. Der Picker kennt kein „leer", deshalb der
            eigene Knopf zum Lösen. Ein Wertverlust hat das Feld nicht. */}
        {!istWertverlust && (
        <FormField label={t("ruecklagen.feldKategorie")} hint={t("ruecklagen.feldKategorieHinweis")}>
          <CategoryPicker kategorien={[...kategorien]} value={kategorieId} onChange={setKategorieId} placeholder={t("ruecklagen.kategorieWaehlen")} />
          {kategorieId && (
            <div style={{ marginTop: 6 }}>
              <Button variant="link" type="button" onClick={() => setKategorieId("")}>{t("ruecklagen.kategorieLoesen")}</Button>
            </div>
          )}
          {/* Der Altbestand trägt nichts und wird ausgebucht — das sieht man ihm sonst
              nicht an, seit auch ein neues Sparziel ohne Kategorie auskommt. */}
          {r && istAltbestand(r) && !kategorieId && (
            <div className="hinweis" style={{ marginTop: 6 }}>{t("ruecklagen.kategorieNachtragen")}</div>
          )}
          {/* Die Umstellung entscheidet der Nutzer: eine Rücklage, die bisher ausgebucht
              wurde, wird sonst nie von selbst abgeschlossen. */}
          {r && istAltbestand(r) && !kategorieId && (
            <div style={{ marginTop: 6 }}>
              <Kaestchen an={alsSparziel} aufAendern={setAlsSparziel}>{t("ruecklagen.alsSparzielFuehren")}</Kaestchen>
              <div className="hinweis" style={{ marginTop: 4 }}>{t("ruecklagen.alsSparzielFuehrenHinweis")}</div>
            </div>
          )}
          {/* Lösen ändert, was die Rücklage in vergangenen Monaten trug. */}
          {r?.kategorieId && !kategorieId && (
            <div className="hinweis" style={{ marginTop: 6 }}>{t("ruecklagen.kategorieGeloest")}</div>
          )}
          {andere.length > 0 && (
            <div className="hinweis" style={{ marginTop: 6 }}>
              {t("ruecklagen.kategorieSchonBelegt", { namen: andere.map((x) => x.bezeichnung).join(", ") })}
            </div>
          )}
          {mitBudget && (
            <div className="hinweis" style={{ marginTop: 6 }}>{t("ruecklagen.kategorieHatBudget")}</div>
          )}
        </FormField>
        )}

        {/* Ein Wertverlust aus der Zeit davor hängt noch an einer Kategorie. Sie bleibt,
            bis jemand sie ausdrücklich löst — und der Hinweis sagt, was das Lösen kostet. */}
        {alteKategorie && (
          <div className="hinweis" style={{ gridColumn: "1 / -1" }}>
            {kategorieId === alteKategorie ? (
              <>
                {t("ruecklagen.wertverlust.kategorieNoch", { name: kategorien.find((k) => k.id === alteKategorie)?.name ?? "" })}{" "}
                <Button variant="link" type="button" onClick={() => setKategorieId("")}>{t("ruecklagen.wertverlust.kategorieLoesen")}</Button>
              </>
            ) : (
              t("ruecklagen.wertverlust.kategorieGeloest")
            )}
          </div>
        )}

        {/* Die Buchung des Kaufs: gesucht, nicht aus einer Liste der jüngsten gewählt —
            der Kauf liegt oft Jahre zurück. Sie füllt Wert und Tag; beides bleibt
            änderbar (der Beleg kann mehr enthalten als die Sache). */}
        {istWertverlust && kaufsuche && (
          <div style={{ gridColumn: "1 / -1" }}>
            <FormField label={t("ruecklagen.wertverlust.feldKaufbuchung")} hint={t("ruecklagen.wertverlust.feldKaufbuchungHinweis")}>
              {gewaehlterKauf ? (
                <div style={{ display: "flex", alignItems: "center", gap: "var(--sp-3)", flexWrap: "wrap" }}>
                  <span className="num">{kaufzeile(gewaehlterKauf)}</span>
                  <Button variant="link" type="button" onClick={() => setKaufBuchungId("")}>{t("ruecklagen.wertverlust.kaufbuchungLoesen")}</Button>
                </div>
              ) : (
                <>
                  <input
                    className="field"
                    aria-label={t("ruecklagen.wertverlust.feldKaufbuchung")}
                    value={kaufSuche}
                    onChange={(e) => setKaufSuche(e.target.value)}
                    placeholder={t("ruecklagen.wertverlust.kaufbuchungSuchen")}
                  />
                  {(kaufSuche.trim() || kaufBuchungId) && !sucheBeantwortet && (
                    <div className="hinweis" style={{ marginTop: 6 }}>{t("ruecklagen.laedt")}</div>
                  )}
                  {kaufSuche.trim() && sucheBeantwortet && kauftreffer.length === 0 && (
                    <div className="hinweis" style={{ marginTop: 6 }}>{t("ruecklagen.wertverlust.kaufbuchungKeine")}</div>
                  )}
                  {kauftreffer.map((b) => (
                    <div key={b.id} style={{ marginTop: 4 }}>
                      <Button variant="link" type="button" onClick={() => kaufWaehlen(b)}>{kaufzeile(b)}</Button>
                    </div>
                  ))}
                </>
              )}
            </FormField>
          </div>
        )}

        {/* Was die Sache gekostet hat und wie lange sie hält — bei einem Wertverlust
            Pflicht und offen: daran misst die Liste (Balken gegen den Kaufpreis). */}
        {istWertverlust && (
          <>
            <FormField label={`${t("ruecklagen.wertverlust.feldKaufpreis")} ${geld.symbol}`} required hint={t("ruecklagen.wertverlust.feldKaufpreisHinweis")}>
              <input className="field" inputMode="decimal" value={kaufPreis} onChange={(e) => setKaufPreis(e.target.value)} placeholder={geld.format(0)} />
            </FormField>
            <FormField label={t("ruecklagen.wertverlust.feldKaufdatum")} required hint={t("ruecklagen.wertverlust.feldKaufdatumHinweis")}>
              <Datumsfeld ariaLabel={t("ruecklagen.wertverlust.feldKaufdatum")} wert={kaufDatum} aufAenderung={setKaufDatum} />
            </FormField>
            <FormField label={t("ruecklagen.wertverlust.feldNutzungsdauer")} required hint={t("ruecklagen.wertverlust.feldNutzungsdauerHinweis")}>
              <input className="field" inputMode="numeric" value={nutzungsdauer} onChange={(e) => setNutzungsdauer(e.target.value)} placeholder="60" />
            </FormField>
            {/* Was daraus folgt — gerechnet von der Anwendung, mit der Rechnung, mit der
                gespeichert wird. Steht erst da, wenn alle drei Angaben brauchbar sind. */}
            {vorschau && (
              <div className="hinweis" style={{ gridColumn: "1 / -1" }}>
                {t("ruecklagen.wertverlust.vorschau", {
                  rate: geld.formatMitSymbol(vorschau.rate),
                  anfang: geld.formatMitSymbol(vorschau.anfangsbestand),
                  monate: vorschau.fristMonate,
                })}
              </div>
            )}
          </>
        )}

        {/* Form, Ziel, Frist, Rate und Beginn fragt nur die Sparrate. Ein Wertverlust
            rechnet sie aus seinen drei Angaben (`ruecklagenPflege`) und beginnt am Tag,
            an dem er angelegt wird. */}
        {!istWertverlust && (
        <>
        {/* Die Form ist eine Wahl mit zwei sichtbaren Möglichkeiten und kein
            Kästchen: „hat ein Ziel" beantwortet die Frage nur in einer Richtung,
            und die andere Form müsste man erraten. */}
        <FormField label={t("ruecklagen.feldForm")} hint={t(`ruecklagen.formHinweis.${form}`)}>
          <Auswahl
            ariaLabel={t("ruecklagen.feldForm")}
            wert={form}
            aufAenderung={(v) => setForm(v as Form)}
            optionen={[
              { wert: "ziel", text: t("ruecklagen.form.ziel") },
              { wert: "rate", text: t("ruecklagen.form.rate") },
            ]}
          />
        </FormField>

        {form === "ziel" ? (
          <>
            <FormField label={`${t("ruecklagen.feldZiel")} ${geld.symbol}`} required hint={r?.anfangsbestand && r.gruppe !== "wertverlust" ? t("ruecklagen.feldZielOhneAnfang", { betrag: geld.formatMitSymbol(r.anfangsbestand) }) : t("ruecklagen.feldZielHinweis")}>
              <input className="field" inputMode="decimal" value={ziel} onChange={(e) => setZiel(e.target.value)} placeholder={geld.format(0)} />
            </FormField>
            <FormField label={t("ruecklagen.feldFrist")} required hint={t("ruecklagen.feldFristHinweis")}>
              <input className="field" inputMode="numeric" value={fristMonate} onChange={(e) => setFristMonate(e.target.value)} placeholder="96" />
            </FormField>
            {r && hatZiel(r) && r.gruppe !== "wertverlust" && !istAltbestand(r) && (
              <div className="hinweis" style={{ gridColumn: "1 / -1" }}>{t("ruecklagen.zielGiltAbHinweis", { monat: laufend })}</div>
            )}
          </>
        ) : (
          <FormField
            label={`${t("ruecklagen.feldRate")} ${geld.symbol}`}
            required
            hint={r && reihe.length > 0 ? t("ruecklagen.rateGiltAbHinweis", { monat: rateAb }) : t("ruecklagen.feldRateHinweis")}
          >
            <input className="field" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder={geld.format(0)} />
          </FormField>
        )}

        {/* Die Reihe der bisherigen Raten — nur beim Bearbeiten einer freien Rücklage,
            dieselbe Form wie beim Budgetbetrag: „was habe ich zuletzt geplant, und wo
            greift meine Eingabe hinein?" */}
        {r && form === "rate" && reihe.length > 0 && (
          <div style={{ gridColumn: "1 / -1" }}>
            <div style={{ fontSize: "var(--fs-2xs)", fontWeight: "var(--fw-bold)", textTransform: "uppercase", letterSpacing: ".04em", color: "var(--ink-3)", marginBottom: "var(--sp-2)" }}>
              {t("ruecklagen.ratenTitel")}
            </div>
            {reihe.map((v) => (
              <div
                key={v.abMonat}
                style={{ display: "flex", alignItems: "center", gap: "var(--sp-2)", padding: "5px 8px", borderRadius: "var(--r-md)", background: v.abMonat === rateAb ? "var(--accent-soft)" : "transparent", fontSize: "var(--fs-ui)" }}
              >
                <span className="num" style={{ color: "var(--ink-3)", fontWeight: "var(--fw-bold)", flex: "0 0 auto" }}>
                  {t("ruecklagen.rateAb", { monat: v.abMonat })}
                </span>
                <span className="num" style={{ marginLeft: "auto", fontWeight: "var(--fw-semi)" }}>{geld.formatMitSymbol(v.betrag)}</span>
                <IconLeiste>
                  <IconButton icon="bearbeiten" label={t("ruecklagen.rateAendern", { monat: v.abMonat })} onClick={() => versionBearbeiten(v.abMonat, v.betrag)} />
                  {reihe.length > 1 && (
                    <IconButton icon="loeschen" ton="gefahr" label={t("ruecklagen.rateEntfernen", { monat: v.abMonat })} onClick={() => loeschfrage.stellen({
                        name: t("ruecklagen.rateName", { monat: v.abMonat }),
                        folgen: t("ruecklagen.rateLoeschenFolgen"),
                        ausfuehren: () => versionLoeschen(v.abMonat),
                      })} />
                  )}
                </IconLeiste>
              </div>
            ))}
            {rateAb !== laufend && (
              <Button variant="link" type="button" onClick={() => setRateAb(laufend)}>
                {t("ruecklagen.rateWiederAbLaufend", { monat: laufend })}
              </Button>
            )}
          </div>
        )}

        <FormField label={t("ruecklagen.feldBeginn")}>
          <Datumsfeld ariaLabel={t("ruecklagen.feldBeginn")} wert={beginn} aufAenderung={setBeginn} />
        </FormField>
        </>
        )}
        <FormField label={t("ruecklagen.feldKonto")} hint={t("ruecklagen.feldKontoHinweis")}>
          <Auswahl
            ariaLabel={t("ruecklagen.feldKonto")}
            wert={kontoId}
            aufAenderung={setKontoId}
            optionen={[{ wert: "", text: t("ruecklagen.kontoKeins") }, ...waehlbareKonten(konten, kontoId).map((k) => ({ wert: k.id, text: k.bezeichnung }))]}
          />
        </FormField>
      </div>
      {loeschfrage.dialog}
    </Modal>
  );
}
