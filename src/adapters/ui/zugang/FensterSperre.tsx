// Der Sperrbildschirm des Fensters: „Entsperren“ — oder, beim ersten Mal, „Face ID für
// dieses Gerät einrichten“.
//
// **Warum kein Umbau von `Sperrbildschirm`.** Der der Desktop-App fragt eine Passphrase ab
// (Felder, Wiederherstellungscode, Rettungsweg); hier gibt es genau einen Knopf, hinter dem
// das Handy nach Face ID, Touch ID oder dem Gerätecode fragt. Gemeinsam ist nur die Bühne
// (`zugang-buehne`, `zugang-inhalt`), und die kommt aus derselben CSS-Datei — mehr zusammenzulegen
// hiesse, einen Baustein mit zwei Hälften zu bauen, von denen jede Ausgabe die andere nie braucht.
//
// **Kein „später“.** Es gibt keinen Weg an diesem Bildschirm vorbei: ohne Passkey kommt das
// Gerät nicht an Daten (`server/tor.ts`). Beim ersten Mal heisst der Knopf deshalb
// „Passkey einrichten“, nicht „Überspringen“.
//
// **Nichts geschieht von selbst.** Die Abfrage startet auf Druck des Knopfes: ein Browser
// verlangt für `navigator.credentials` eine Handlung des Nutzers, und eine Abfrage, die beim
// Öffnen aufspränge, hielte man am Handy für einen Fehler.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Card } from "../bausteine";
import { fehlerNachricht } from "../bausteine/einstellungenKontext";
import { fensterEntsperren, fensterPasskeyEinrichten } from "../../dienstzugang";

export type SperrZustand = "einrichten" | "gesperrt" | "nichtKonfiguriert";

export interface FensterSperreProps {
  zustand: SperrZustand;
  /** Der Passkey ist bestätigt, die Sitzung steht: die App darf aufgehen. */
  onEntsperrt(): void;
  /** Nur für `nichtKonfiguriert`: noch einmal beim Server nachsehen. */
  onErneut(): void;
}

export function FensterSperre({ zustand, onEntsperrt, onErneut }: FensterSperreProps) {
  const { t } = useTranslation();
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  async function tun(handlung: () => Promise<void>) {
    setFehler(null);
    setLaeuft(true);
    try {
      await handlung();
      onEntsperrt();
    } catch (e) {
      // Ein Abbruch ist keine Störung, sondern eine Entscheidung: sachlich sagen, wie es weitergeht.
      setFehler(fehlerNachricht(t, e));
    } finally {
      setLaeuft(false);
    }
  }

  if (zustand === "nichtKonfiguriert") {
    return (
      <div className="zugang-buehne">
        <Card title={t("fenster.sperre.nichtKonfiguriertTitel")} floating style={{ maxWidth: "34rem", width: "100%" }}>
          <div className="zugang-inhalt">
            <p>{t("fenster.sperre.nichtKonfiguriertText")}</p>
            <Button variant="primary" onClick={onErneut}>
              {t("fenster.sperre.erneut")}
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const einrichten = zustand === "einrichten";
  return (
    <div className="zugang-buehne">
      <Card
        title={t(einrichten ? "fenster.sperre.einrichtenTitel" : "fenster.sperre.titel")}
        floating
        style={{ maxWidth: "34rem", width: "100%" }}
      >
        <div className="zugang-inhalt">
          <p>{t(einrichten ? "fenster.sperre.einrichtenText" : "fenster.sperre.text")}</p>
          {/* Einmal erklärt, was ein Passkey ist: beim Einrichten, wo der Begriff zum ersten Mal vorkommt. */}
          {einrichten && <p className="hinweis">{t("fenster.sperre.passkeyErklaerung")}</p>}
          <Button
            variant="primary"
            laeuft={laeuft}
            onClick={() => tun(() => (einrichten ? fensterPasskeyEinrichten() : fensterEntsperren()))}
          >
            {t(
              einrichten
                ? laeuft
                  ? "fenster.sperre.einrichtenLaeuft"
                  : "fenster.sperre.einrichten"
                : laeuft
                  ? "fenster.sperre.entsperrenLaeuft"
                  : "fenster.sperre.entsperren",
            )}
          </Button>
          {fehler && (
            <div role="alert" className="err">
              {fehler}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
