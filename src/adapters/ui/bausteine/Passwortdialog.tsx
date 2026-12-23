// Das Server-Passwort, je Handlung neu abgefragt und nie gemerkt (`server/CLAUDE.md`, „Server
// verwalten“). Ein Baustein, weil die Verwaltung, die Export-Karten und die Einstellungen der
// neuen Oberfläche denselben Dialog zeigen: eine zweite Maske für dasselbe Passwort wäre eine
// zweite Stelle, an der es liegen bleiben kann.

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
  readonly ausfuehren: (passwort: string) => Promise<void>;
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
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  async function bestaetigen() {
    setFehler(null);
    setLaeuft(true);
    try {
      await frage.ausfuehren(passwort);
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
          <Button variant="primary" onClick={bestaetigen} disabled={laeuft || passwort === ""}>
            {laeuft ? t("verwaltung.pruefeLaeuft") : t("verwaltung.bestaetigen")}
          </Button>
        </>
      }
    >
      <Stapel abstand={3}>
        <p className="muted" style={{ margin: 0 }}>
          {frage.text}
        </p>
        <FormField label={t("verwaltung.passwort")}>
          <input
            className="field"
            type="password"
            value={passwort}
            onChange={(e) => setPasswort(e.target.value)}
            autoComplete="off"
            data-erstes-feld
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
