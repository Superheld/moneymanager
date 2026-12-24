// Einen Zugang für einen Agenten anlegen: Name, Server-Passwort, dann steht das Token da.
//
// **Genau einmal.** Der Server gibt es nur in dieser einen Antwort heraus und speichert nur
// seinen Hash. Hier lebt es im Zustand dieses Blatts und geht mit ihm; einen Weg zurück gibt es
// nicht, nur einen neuen Zugang.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { verwaltungAgentAnlegen, type VerwaltungAgent } from "../../../dienstzugang";
import { Passwortdialog } from "../../bausteine/Passwortdialog";
import { Blatt } from "../bausteine/Blatt";
import { Formular, Textfeld } from "../bausteine/Formular";
import { Knopf } from "../bausteine/Knopf";

export function AgentNeu({ onAngelegt, onSchliessen }: { onAngelegt: () => void; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [frage, setFrage] = useState(false);
  const [agent, setAgent] = useState<VerwaltungAgent | null>(null);
  const [kopiert, setKopiert] = useState(false);
  // Ohne Zugriff auf die Zwischenablage steht das Token trotzdem da und lässt sich markieren.
  const kopieren = (token: string) => void navigator.clipboard?.writeText(token).then(() => setKopiert(true), () => {});
  return (
    <Blatt titel={t("neu.einstellungen.agentAnlegen")} onSchliessen={onSchliessen}>
      {agent ? (
        <>
          <p role="status">{t("neu.einstellungen.tokenText", { name: agent.name })}</p>
          <pre className="n-code" data-testid="agenttoken">
            {agent.token}
          </pre>
          <Knopf amOrt onKlick={() => kopieren(agent.token)}>
            {t(kopiert ? "neu.einstellungen.kopiert" : "neu.einstellungen.tokenKopieren")}
          </Knopf>
        </>
      ) : (
        <Formular knopf={t("neu.einstellungen.agentAnlegen")} onSpeichern={() => setFrage(true)}>
          <Textfeld name={t("neu.einstellungen.agentName")} hinweis={t("neu.einstellungen.agentNameText")} wert={name} onAendern={setName} pflicht />
        </Formular>
      )}
      {frage && (
        <Passwortdialog
          frage={{
            titel: t("neu.einstellungen.agentAnlegen"),
            text: t("neu.einstellungen.verwaltung.passwort"),
            ausfuehren: async (p) => setAgent(await verwaltungAgentAnlegen(name.trim(), p)),
          }}
          onClose={() => setFrage(false)}
          onErledigt={async () => {
            setFrage(false);
            onAngelegt();
          }}
        />
      )}
    </Blatt>
  );
}
