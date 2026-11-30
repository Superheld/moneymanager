// Ein Budget anlegen oder bearbeiten — monatlich oder mit Übertrag.
//
// Von Migration 81 bis 2026-11-30 trug dieser Dialog nur das monatliche: was sich
// ansammelt, war eine Rücklage und hatte ihren Dialog im Bereich Rücklagen. Seit
// 2026-11-30 steht das Budget für Unregelmässiges wieder hier (`Uebertragstand`), und der
// Dialog fragt beim Anlegen als Erstes, welches von beiden es wird. Gespeichert wird je
// Sorte über ihren eigenen Use-Case; die Felder sind dieselben, weil es dieselben Fragen
// sind: wofür, wie viel im Monat, ab wann.
//
// Der Dialog hält seinen eigenen Zustand (wie `RuecklageDialog`); der Screen merkt sich
// nur, WAS bearbeitet wird, und reicht den aktuellen Stand herein — nach dem Entfernen
// einer Version lädt er neu, und die Liste der Beträge muss dem folgen.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { minorZuMajor, waehlbareKonten, type Kategorie, type Zahlungskonto } from "../../../application";
import { budgetAnlegen as budgetSpeichern, budgetBetragLoeschen, uebertragsbudgetBetragLoeschen, uebertragsbudgetSpeichern } from "../../dienste";
import type { Listenbudget } from "./KategorienListe";
import { Button, FormField } from "../bausteine";
import { Auswahl } from "../bausteine/Auswahl";
import { CategoryPicker } from "../bausteine/CategoryPicker";
import { Datumsfeld } from "../bausteine/Datumsfeld";
import { IconButton, IconLeiste } from "../bausteine/IconButton";
import { Modal } from "../bausteine/Modal";
import { useGeld, fehlerNachricht } from "../bausteine/einstellungenKontext";
import { useLoeschfrage } from "../bausteine/Loeschfrage";

/** Was ein Vorschlag beim Anlegen vorbelegt. */
export interface BudgetVorbelegung {
  readonly kategorieId: string;
  /** Fehlt, wenn nur die Kategorie feststeht (Anlegen aus der Liste). */
  readonly betrag?: number;
  /** Die Sorte, wenn der Vorschlag sie mitbringt; sonst monatlich. */
  readonly art?: Listenbudget["art"];
}

export function BudgetDialog({
  bearbeitet,
  vorbelegung,
  heute,
  kategorien,
  konten,
  onClose,
  onGespeichert,
  onGeaendert,
}: {
  /** Das bearbeitete Budget im aktuellen Stand; `null` beim Anlegen. */
  bearbeitet: Listenbudget | null;
  vorbelegung?: BudgetVorbelegung;
  heute: string;
  kategorien: readonly Kategorie[];
  konten: readonly Zahlungskonto[];
  onClose: () => void;
  onGespeichert: () => Promise<void> | void;
  /** Nach dem Entfernen einer Version: neu laden, ohne den Dialog zu schliessen. */
  onGeaendert: () => Promise<void> | void;
}) {
  const { t } = useTranslation();
  const geld = useGeld();
  const loeschfrage = useLoeschfrage();
  const laufend = heute.slice(0, 7);
  /**
   * Die Sorte: beim Bearbeiten steht sie fest (ein Wechsel hiesse, den angesammelten Rest
   * verfallen zu lassen oder einen zu erfinden), beim Anlegen ist sie die erste Frage.
   */
  const [art, setArt] = useState<Listenbudget["art"]>(bearbeitet?.art ?? vorbelegung?.art ?? "monatlich");
  const uebertrag = art === "uebertrag";
  // Was beide Sorten gleich tragen, auf EINEN Namen gebracht — darunter liest der Dialog nur das.
  const vorhanden = !bearbeitet ? null
    : bearbeitet.art === "monatlich"
      ? { id: bearbeitet.stand.budget.id, kategorieId: bearbeitet.stand.budget.kategorieId, kontoId: bearbeitet.stand.budget.kontoId, start: bearbeitet.stand.budget.start, betraege: bearbeitet.stand.budget.betraege, proMonat: bearbeitet.stand.proMonat }
      : { id: bearbeitet.stand.ruecklage.id, kategorieId: bearbeitet.stand.ruecklage.kategorieId ?? "", kontoId: bearbeitet.stand.ruecklage.kontoId ?? "", start: bearbeitet.stand.ruecklage.beginn, betraege: bearbeitet.stand.ruecklage.raten ?? [], proMonat: bearbeitet.stand.proMonat };
  const editId = vorhanden?.id ?? null;

  const [kategorieId, setKategorieId] = useState(vorhanden?.kategorieId ?? vorbelegung?.kategorieId ?? "");
  // Beim monatlichen ist ein Konto Pflicht — der erste Eintrag ist eine Vorbelegung, keine
  // Aussage. Mit Übertrag darf es fehlen, wie bei jeder Rücklage.
  const [kontoId, setKontoId] = useState(vorhanden ? vorhanden.kontoId : konten[0]?.id ?? "");
  // Beim Bearbeiten der Betrag DIESES Monats, nicht „der Betrag" — es gibt eine Reihe
  // davon, und was im Feld steht, ist der Ausgangspunkt für die nächste Version.
  const [betragText, setBetragText] = useState(
    vorhanden ? String(minorZuMajor(vorhanden.proMonat, geld.waehrung))
      : vorbelegung?.betrag != null ? String(minorZuMajor(vorbelegung.betrag, geld.waehrung)) : "",
  );
  const [start, setStart] = useState(vorhanden?.start ?? heute);
  /**
   * Der Monat, für den der eingetippte Betrag gilt.
   *
   * Beim Anlegen der Startmonat, beim Bearbeiten der LAUFENDE: ein geänderter Rahmen gilt
   * ab jetzt, die Monate davor behalten ihre Planung. Über die Liste im Dialog lässt er
   * sich auf einen früheren Monat umstellen — dann wird dort korrigiert statt eine neue
   * Version anzulegen.
   */
  const [zielMonat, setZielMonat] = useState(laufend);
  const [fehler, setFehler] = useState<string | null>(null);

  /** Eine bestehende Version zum Korrigieren ins Feld holen. */
  function versionBearbeiten(abMonat: string, betrag: number) {
    setZielMonat(abMonat);
    setBetragText(String(minorZuMajor(betrag, geld.waehrung)));
    setFehler(null);
  }

  async function versionLoeschen(abMonat: string) {
    if (!editId) return;
    setFehler(null);
    try {
      if (uebertrag) await uebertragsbudgetBetragLoeschen(editId, abMonat);
      else await budgetBetragLoeschen(editId, abMonat);
      await onGeaendert();
      // Stand der gelöschte Monat gerade im Feld, zeigt es sonst auf etwas, das es nicht
      // mehr gibt — zurück auf den laufenden Monat.
      if (zielMonat === abMonat) setZielMonat(laufend);
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
    }
  }

  async function speichern() {
    setFehler(null);
    try {
      // `abMonat`: beim Anlegen der Monat aus „gilt ab", beim Bearbeiten der
      // laufende (bzw. die angetippte Version). Ein geänderter Rahmen gilt ab jetzt —
      // die Monate davor behalten ihre Planung.
      const eingabe = {
        kategorieId, kontoId, betragProMonat: geld.parse(betragText) ?? 0, start,
        abMonat: editId ? zielMonat : start.slice(0, 7),
      };
      if (uebertrag) await uebertragsbudgetSpeichern(eingabe, heute, editId ?? undefined);
      else await budgetSpeichern(eingabe, editId ?? undefined);
      await onGespeichert();
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
    }
  }

  return (
    <Modal
      title={!editId ? t("budgets.anlegen") : uebertrag ? t("budgets.modalBearbeitenUebertrag") : t("budgets.modalBearbeiten")}
      subtitle={t("budgets.modalUntertitel")}
      onClose={onClose}
      footer={
        <>
          <Button variant="primary" onClick={speichern}>
            {t("budgets.speichern")}
          </Button>
          <Button variant="link" onClick={onClose}>
            {t("budgets.abbrechen")}
          </Button>
          {fehler && <span className="err">{fehler}</span>}
        </>
      }
    >
      <div className="form-grid">
        {/* Die erste Frage, und nur beim Anlegen: an ihr hängt, was mit dem Rest passiert. */}
        {!editId && (
          <FormField label={t("budgets.art.frage")} hint={t(`budgets.artHinweis.${art}`)}>
            <Auswahl
              ariaLabel={t("budgets.art.frage")}
              wert={art}
              aufAenderung={(v) => setArt(v as Listenbudget["art"])}
              optionen={[
                { wert: "monatlich", text: t("budgets.art.monatlich") },
                { wert: "uebertrag", text: t("budgets.art.uebertrag") },
              ]}
            />
          </FormField>
        )}
        <FormField label={t("budgets.feldKategorie")} required hint={t("budgets.feldKategorieHinweis")}>
          <CategoryPicker kategorien={[...kategorien]} value={kategorieId} onChange={setKategorieId} />
        </FormField>

        <FormField label={t("budgets.feldKonto")} required={!uebertrag} hint={t(uebertrag ? "budgets.feldKontoHinweisUebertrag" : "budgets.feldKontoHinweis")}>
          <Auswahl
            ariaLabel={t("budgets.feldKonto")}
            wert={kontoId}
            aufAenderung={setKontoId}
            platzhalter={t("budgets.kontoWaehlen")}
            optionen={[{ wert: "", text: t(uebertrag ? "budgets.kontoOhne" : "budgets.kontoWaehlen") }, ...waehlbareKonten(konten, kontoId).map((k) => ({ wert: k.id, text: k.bezeichnung }))]}
          />
        </FormField>

        <FormField
          label={`${t("budgets.feldBetrag")} ${geld.symbol}`}
          required
          hint={editId ? t("budgets.giltAbHinweis", { monat: zielMonat }) : t("budgets.feldBetragHinweis")}
        >
          <input className="field" inputMode="decimal" value={betragText} onChange={(e) => setBetragText(e.target.value)} placeholder={geld.format(0)} />
        </FormField>

        {/* Die Reihe der bisherigen Beträge — nur beim Bearbeiten, beim Anlegen gibt
            es sie noch nicht. Sie steht hier und nicht auf dem Screen, weil sie die
            Frage beantwortet, die man genau hier hat: „was habe ich zuletzt geplant,
            und wo greift meine Eingabe hinein?" */}
        {vorhanden && (
          <div style={{ gridColumn: "1 / -1" }}>
            <div style={{ fontSize: "var(--fs-2xs)", fontWeight: "var(--fw-bold)", textTransform: "uppercase", letterSpacing: ".04em", color: "var(--ink-3)", marginBottom: "var(--sp-2)" }}>
              {t("budgets.versionenTitel")}
            </div>
            {vorhanden.betraege.map((v) => {
              const aktiv = v.abMonat === zielMonat;
              return (
                <div
                  key={v.abMonat}
                  style={{ display: "flex", alignItems: "center", gap: "var(--sp-2)", padding: "5px 8px", borderRadius: "var(--r-md)", background: aktiv ? "var(--accent-soft)" : "transparent", fontSize: "var(--fs-ui)" }}
                >
                  <span className="num" style={{ color: "var(--ink-3)", fontWeight: "var(--fw-bold)", flex: "0 0 auto" }}>
                    {t("budgets.versionAb", { monat: v.abMonat })}
                  </span>
                  <span className="num" style={{ marginLeft: "auto", fontWeight: "var(--fw-semi)" }}>
                    {geld.formatMitSymbol(v.betrag)}
                  </span>
                  <IconLeiste>
                    <IconButton icon="bearbeiten" label={t("budgets.versionAendern", { monat: v.abMonat })} onClick={() => versionBearbeiten(v.abMonat, v.betrag)} />
                    {/* Die letzte Version bleibt: ein Budget ohne Betrag wäre eine
                        Kategorie mit einem Etikett. Der Use-Case weist es ohnehin ab —
                        der Knopf verschwindet, damit man nicht erst dagegen läuft. */}
                    {vorhanden.betraege.length > 1 && (
                      <IconButton icon="loeschen" ton="gefahr" label={t("budgets.versionLoeschen", { monat: v.abMonat })} onClick={() => loeschfrage.stellen({
                          name: t("budgets.versionName", { monat: v.abMonat }),
                          folgen: t("budgets.versionLoeschenFolgen"),
                          ausfuehren: () => versionLoeschen(v.abMonat),
                        })} />
                    )}
                  </IconLeiste>
                </div>
              );
            })}
            {/* Zurück auf „ab jetzt", wenn gerade eine alte Version im Feld steht. */}
            {!vorhanden.betraege.some((v) => v.abMonat === zielMonat) ? null : zielMonat !== laufend && (
              <Button variant="link" type="button" onClick={() => setZielMonat(laufend)}>
                {t("budgets.wiederAbLaufend", { monat: laufend })}
              </Button>
            )}
          </div>
        )}

        {/* Beim ANLEGEN, und das ist der Punkt: das Feld sagt, ab welchem Monat der erste
            Betrag gilt. Ohne es landete er zwangsläufig im laufenden Monat, und wer ein
            Budget für etwas anlegt, das seit dem Frühjahr läuft, sähe jeden Monat davor mit
            Rahmen 0 — die Auswertung zeigte dann lauter Überziehungen, die nie welche
            waren. Rückwirkend ERFUNDEN wird dabei nichts: der Monat ist eine Angabe und
            keine Annahme. Beim BEARBEITEN sagt die Betragsreihe darüber, ab wann ein
            geänderter Betrag gilt. */}
        {!editId && (
          <FormField
            label={t("budgets.feldGiltAb")}
            hint={t(`budgets.feldGiltAbHinweis.${art}`)}
          >
            <Datumsfeld
              ariaLabel={t("budgets.feldGiltAb")}
              wert={start}
              aufAenderung={setStart}
            />
          </FormField>
        )}
      </div>
      {loeschfrage.dialog}
    </Modal>
  );
}
