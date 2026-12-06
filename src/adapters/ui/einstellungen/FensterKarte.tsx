// Die Karte „Dieses Gerät“ im Fenster: abmelden.
//
// Sie ersetzt dort die Karte „Server“ der Desktop-App (die gehört zu einer App, die zwischen
// zwei Beständen wählt; ein Browser hat nur einen). Abmelden löscht das Cookie dieses
// Browsers und lädt neu — danach steht das Startbild „Dieses Gerät anmelden“ da. **Das Gerät
// bleibt am Server freigegeben:** widerrufen kann es der Betreiber an der
// Kommandozeile des Servers oder ein Verwaltungsgerät (`ServerVerwaltung`, darunter); ein
// Weg, den jedes Gerät hätte und der Freigaben zurücknähme, wäre einer,
// jedes Gerät hinauszuwerfen.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Card } from "../bausteine";
import { Stapel } from "../bausteine/Anordnung";
import { fehlerNachricht } from "../bausteine/einstellungenKontext";
import { oberflaecheNeuLaden } from "../bausteine/neuladen";
import { fensterAbmelden } from "../../dienstzugang";
import { ServerVerwaltung } from "./ServerVerwaltung";

export function FensterKarte({ onSperren }: { onSperren?: () => void }) {
  const { t } = useTranslation();
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  async function abmelden() {
    setFehler(null);
    setLaeuft(true);
    try {
      await fensterAbmelden();
      oberflaecheNeuLaden();
    } catch (e) {
      setFehler(fehlerNachricht(t, e));
      setLaeuft(false);
    }
  }

  return (
    <Card title={t("fenster.karteTitel")} subtitle={t("fenster.karteUntertitel")}>
      <Stapel abstand={3}>
        <p className="muted" style={{ margin: 0 }}>
          {t("fenster.karteText")}
        </p>
        <div>
          <div style={{ display: "flex", gap: "var(--sp-2)", flexWrap: "wrap" }}>
            {/* Sperren beendet nur die Sitzung; das Gerät bleibt angemeldet und entsperrt sich wieder mit dem Passkey. */}
            {onSperren && (
              <Button variant="primary" onClick={onSperren} disabled={laeuft}>
                {t("fenster.sperrenJetzt")}
              </Button>
            )}
            <Button onClick={abmelden} disabled={laeuft}>
              {t("fenster.abmelden")}
            </Button>
          </div>
        </div>
        {/* Das Fenster arbeitet immer mit dem Server; der Abschnitt zeigt sich nur mit dem Recht `verwalten`. */}
        <ServerVerwaltung aktiv />
        {fehler && (
          <div role="alert" className="err">
            {fehler}
          </div>
        )}
      </Stapel>
    </Card>
  );
}
