// Der Zustand „Server nicht erreichbar“: klar sagen, was los ist, und zwei Wege anbieten.
//
// **Keine leeren Screens und kein stiller Rückfall.** Mit dem Server zu arbeiten heisst, dass
// jede Zahl vom Server kommt. Antwortet er nicht, zeigt die App nicht stattdessen den
// Bestand dieses Rechners — das wären andere Zahlen, und wer sie liest, hielte sie für die
// des Servers. Sie sagt, was fehlt, und lässt den Nutzer entscheiden: noch einmal versuchen
// oder ausdrücklich mit dem eigenen Bestand weiterarbeiten.
//
// Er sieht aus wie der Sperrbildschirm (`zugang.css`), weil er derselbe Fall ist: es gibt
// gerade nichts zu zeigen, und der Weg weiter ist eine Entscheidung.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Card } from ".";
import { fehlerNachricht } from "./einstellungenKontext";
import { oberflaecheNeuLaden } from "./neuladen";
import { fensterBetrieb, serverAdresse, serverBetriebSchalten, type LeitungFehler } from "../../dienstzugang";

export function ServerStoerung({ fehler, onErneut }: { fehler: LeitungFehler; onErneut: () => Promise<void> | void }) {
  const { t } = useTranslation();
  const [laeuft, setLaeuft] = useState(false);
  const [wechselFehler, setWechselFehler] = useState<string | null>(null);

  async function erneut() {
    setLaeuft(true);
    try {
      await onErneut();
    } finally {
      setLaeuft(false);
    }
  }

  async function lokal() {
    setWechselFehler(null);
    try {
      await serverBetriebSchalten(false);
      oberflaecheNeuLaden();
    } catch (e) {
      setWechselFehler(fehlerNachricht(t, e));
    }
  }

  return (
    <div className="zugang-buehne" role="alert">
      <Card title={t("server.stoerung.titel")} floating style={{ maxWidth: "34rem", width: "100%" }}>
        <div className="zugang-inhalt">
          <p>{fehlerNachricht(t, fehler)}</p>
          <p className="muted">{serverAdresse()}</p>
          {/* Im Fenster gibt es keinen eigenen Bestand, auf den man ausweichen könnte. */}
          {!fensterBetrieb() && <p className="muted">{t("server.stoerung.text")}</p>}
          <Button variant="primary" onClick={erneut} disabled={laeuft}>
            {t("server.stoerung.erneut")}
          </Button>
          {!fensterBetrieb() && <Button onClick={lokal}>{t("server.stoerung.lokal")}</Button>}
          {wechselFehler && <span className="err">{wechselFehler}</span>}
        </div>
      </Card>
    </div>
  );
}
