// Das Server-Passwort, je Handlung neu abgefragt und nie gemerkt (`server/CLAUDE.md`, „Server
// verwalten“). Ein Baustein, weil die Verwaltung, die Export-Karten und die Einstellungen der
// neuen Oberfläche denselben Dialog zeigen: eine zweite Maske für dasselbe Passwort wäre eine
// zweite Stelle, an der es liegen bleiben kann.
//
// Mit `geheimnis` geht ein Wert mit, der nur hineingeht und nie zurückkommt (PIN, Produktnummer).
// Dann werden beide Felder mit dem Senden geleert, ob es gelang oder nicht.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, FormField } from ".";
import { Stapel } from "./Anordnung";
import { fehlerNachricht } from "./einstellungenKontext";
import { Modal } from "./Modal";

/** Was nach der Passwortabfrage geschieht. Das Passwort kommt erst im Dialog dazu. */
export interface Passwortfrage {
  readonly titel: string;
  readonly text: string;
  /** Ein Geheimnis setzen oder entfernen. Mit `feld` fragt der Dialog auch nach dem Wert. */
  readonly geheimnis?: { readonly feld?: string };
  readonly ausfuehren: (passwort: string, wert: string) => Promise<void>;
}

/**
 * Die Abfrage des Server-Passworts. Fehler (falsch, gesperrt) bleiben im Dialog stehen:
 * ein Dialog, der bei „falsch“ zugeht, sähe aus wie ein Erfolg. Das Passwort lebt nur in
 * diesem Zustand und verschwindet mit dem Dialog.
 */
export function Passwortdialog({
  frage,
  onClose,
  onErledigt,
}: {
  frage: Passwortfrage;
  onClose: () => void;
  onErledigt: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [passwort, setPasswort] = useState("");
  const [wert, setWert] = useState("");
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const { geheimnis } = frage;
  // Der Browser soll keines der beiden Felder füllen und keines merken.
  const autofill = geheimnis ? "new-password" : "off";

  async function bestaetigen() {
    setFehler(null);
    setLaeuft(true);
    if (geheimnis) {
      setWert("");
      setPasswort("");
    }
    try {
      await frage.ausfuehren(passwort, wert);
      await onErledigt();
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
      setLaeuft(false);
    }
  }

  return (
    <Modal
      title={frage.titel}
      onClose={() => !laeuft && onClose()}
      footer={
        <>
          <Button variant="link" onClick={onClose} disabled={laeuft}>
            {t("verwaltung.abbrechen")}
          </Button>
          <Button variant="primary" onClick={bestaetigen} disabled={laeuft || passwort === "" || (geheimnis?.feld !== undefined && wert === "")}>
            {laeuft ? t("verwaltung.pruefeLaeuft") : t("verwaltung.bestaetigen")}
          </Button>
        </>
      }
    >
      <Stapel abstand={3}>
        <p className="muted" style={{ margin: 0 }}>
          {frage.text}
        </p>
        {geheimnis?.feld && (
          <FormField label={geheimnis.feld}>
            <input
              className="field"
              type="password"
              value={wert}
              onChange={(e) => setWert(e.target.value)}
              autoComplete={autofill}
              autoCapitalize="off"
              spellCheck={false}
              data-erstes-feld
            />
          </FormField>
        )}
        <FormField label={t("verwaltung.passwort")}>
          <input
            className="field"
            type="password"
            value={passwort}
            onChange={(e) => setPasswort(e.target.value)}
            autoComplete={autofill}
            data-erstes-feld={geheimnis?.feld ? undefined : true}
          />
        </FormField>
        {fehler && (
          <div role="alert" className="err">
            {fehler}
          </div>
        )}
      </Stapel>
    </Modal>
  );
}
