// Die zwei Dialoge rund um den Kontostands-Anker.
//
// Sie sehen ähnlich aus und tun Verschiedenes — deshalb stehen sie nebeneinander in einer
// Datei, damit der Unterschied beim Lesen auffällt:
//
//   • **Kassensturz** legt eine BEOBACHTUNG an: „am 20.08. lagen 47,50 € im
//     Portemonnaie." Sie wird nie falsch und ändert nichts am Bestand.
//   • **Abgleich** ändert den ANFANGSBESTAND, damit die Rechnung den letzten Anker
//     trifft. Das ist ein Eingriff, und er gehört einmalig gemacht — deshalb steht die
//     Zahl, um die es geht, vorher da.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Cent, Zahlungskonto } from "../../../application";
import { anfangsbestandAbgleichen, kontostandFesthalten } from "../../dienstzugang";
import { Button, FormField } from "../bausteine";
import { Datumsfeld } from "../bausteine/Datumsfeld";
import { Modal } from "../bausteine/Modal";
import { fehlerNachricht, useGeld } from "../bausteine/einstellungenKontext";

/** Kassensturz — für Konten, bei denen keine Bank etwas meldet. */
export function KassensturzModal({
  kontoId,
  bezeichnung,
  heute,
  onClose,
  onGespeichert,
}: {
  kontoId: string;
  bezeichnung: string;
  heute: string;
  onClose: () => void;
  onGespeichert: () => void | Promise<void>;
}) {
  const { t } = useTranslation();
  const geld = useGeld();
  const [datum, setDatum] = useState(heute);
  const [betrag, setBetrag] = useState("");
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function speichern() {
    setFehler(null);
    const cent = geld.parse(betrag);
    if (cent == null) {
      setFehler(t("konten.anker.betragUnklar"));
      return;
    }
    setBusy(true);
    try {
      await kontostandFesthalten({ kontoId, datum, betrag: cent });
      await onGespeichert();
      onClose();
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={t("konten.anker.kassensturzTitel")}
      subtitle={bezeichnung}
      onClose={onClose}
      footer={
        <>
          <Button variant="primary" onClick={busy ? () => {} : () => void speichern()}>
            {t("konten.anker.festhalten")}
          </Button>
          <Button variant="link" onClick={onClose}>{t("konten.abbrechen")}</Button>
        </>
      }
    >
      {fehler && <div className="err" style={{ marginBottom: "var(--sp-3)" }}>{fehler}</div>}
      <p className="muted" style={{ marginTop: 0, fontSize: "var(--fs-xs)" }}>
        {t("konten.anker.kassensturzHinweis")}
      </p>
      <div className="form-grid">
        <FormField label={t("konten.anker.stichtag")} required>
          <Datumsfeld
            wert={datum}
            aufAenderung={setDatum}
            ariaLabel={t("konten.anker.stichtag")}
          />
        </FormField>
        <FormField label={t("konten.anker.betrag")} required>
          <input
            className="field"
            aria-label={t("konten.anker.betrag")}
            // Davor steht der Stichtag, und der ist vorbelegt — getippt wird der Stand.
            // Ohne die Angabe nähme `Modal` das erste Feld.
            data-erstes-feld
            value={betrag}
            onChange={(e) => setBetrag(e.target.value)}
            inputMode="decimal"
            placeholder={geld.format(0)}
          />
        </FormField>
      </div>
    </Modal>
  );
}

/** Der einmalige Abgleich des Anfangsbestands auf den jüngsten Anker. */
/**
 * Nimmt die drei Angaben, die es wirklich braucht — nicht eine ganze `Kontozeile`.
 *
 * Der Abgleich wird inzwischen von zwei Seiten aufgerufen, und die zweite (die
 * Abgleichsansicht in der Verwaltung) lädt bewusst eine schlankere Sicht: sie braucht
 * weder Umsätze noch Regeln noch Dublettenurteile. Ein Modal, das die ganze Registerzeile
 * verlangt, zwingt sie, die schwere Sicht mitzuladen — für drei Felder.
 */
export function AbgleichModal({
  konto,
  vorschlag,
  offeneFenster,
  onClose,
  onFertig,
}: {
  konto: Zahlungskonto;
  /** Der Anfangsbestand, der die Rechnung am jüngsten Anker glattzieht. */
  vorschlag: Cent;
  /** Wie viele Zeiträume nicht aufgehen — die Warnung hängt daran. */
  offeneFenster: number;
  onClose: () => void;
  onFertig: () => void | Promise<void>;
}) {
  const { t } = useTranslation();
  const geld = useGeld();
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const neu = vorschlag;

  async function anwenden() {
    setFehler(null);
    setBusy(true);
    try {
      await anfangsbestandAbgleichen(konto.id);
      await onFertig();
      onClose();
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={t("konten.anker.abgleichTitel")}
      subtitle={konto.bezeichnung}
      onClose={onClose}
      footer={
        <>
          <Button variant="primary" onClick={busy ? () => {} : () => void anwenden()}>
            {t("konten.anker.abgleichBestaetigen")}
          </Button>
          <Button variant="link" onClick={onClose}>{t("konten.abbrechen")}</Button>
        </>
      }
    >
      {fehler && <div className="err" style={{ marginBottom: "var(--sp-3)" }}>{fehler}</div>}
      {/* Erst die Zahlen, dann die Folge. Wer hier zustimmt, soll wissen, dass die
          Differenz nicht verschwindet, sondern umzieht. */}
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "var(--fs-tabelle)" }}>
        <tbody>
          <tr>
            <td style={{ padding: "4px 0", color: "var(--ink-3)" }}>{t("konten.anker.alt")}</td>
            <td className="num" style={{ padding: "4px 0", textAlign: "right" }}>{geld.formatMitSymbol(konto.saldo)}</td>
          </tr>
          <tr>
            <td style={{ padding: "4px 0", color: "var(--ink-3)" }}>{t("konten.anker.neu")}</td>
            <td className="num" style={{ padding: "4px 0", textAlign: "right", fontWeight: "var(--fw-bold)" }}>{geld.formatMitSymbol(neu)}</td>
          </tr>
          <tr>
            <td style={{ padding: "4px 0", color: "var(--ink-3)" }}>{t("konten.anker.verschoben")}</td>
            <td className="num" style={{ padding: "4px 0", textAlign: "right" }}>
              {geld.formatMitSymbol(neu - konto.saldo, { mitVorzeichen: true })}
            </td>
          </tr>
        </tbody>
      </table>
      <p className="hinweis" style={{ marginBottom: 0 }}>
        {t("konten.anker.abgleichHinweis")}
      </p>
      {offeneFenster > 0 && (
        <p style={{ fontSize: "var(--fs-xs)", color: "var(--warn-deep)", marginBottom: 0 }}>
          {t("konten.anker.abgleichWarnung", { n: offeneFenster })}
        </p>
      )}
    </Modal>
  );
}
