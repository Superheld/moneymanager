// Einstellungen, Agent: was ein Programm über `/mcp` lesen darf, und welche Zugänge es gibt.
//
// **Hier wird nichts erlaubt.** Lesen ist das einzige Recht eines Agenten (`server/mcp/rechte.ts`),
// und vergeben wird es beim Anlegen, mit dem Server-Passwort (`AgentNeu.tsx`).
//
// Die Liste sagt in Alltagsworten, was die Werkzeuge herausgeben (`server/mcp/werkzeuge.ts`).
// Wer dort eines ergänzt, ergänzt sie.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { verwaltungGeraete, verwaltungWiderrufen, type VerwaltungZugang } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Blatt } from "../bausteine/Blatt";
import { useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Rueckfrage } from "../bausteine/Rueckfrage";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { AgentNeu } from "./AgentNeu";
import { Server } from "./Server";
import { betriebsart, darfVerwalten } from "./teile";

const LIEST = ["konten", "buchungen", "plan"] as const;

export function EinstellungenAgent() {
  const { t } = useTranslation();
  const [verbinden, setVerbinden] = useState(false);
  const art = betriebsart();
  if (art === "allein" || art === "vorschau") {
    return (
      <>
        <Leer
          titel={t("neu.einstellungen.agentOhneServer")}
          aktion={art === "allein" && <Knopf onKlick={() => setVerbinden(true)}>{t("neu.einstellungen.serverVerbinden")}</Knopf>}
        >
          {t("neu.einstellungen.agentOhneServerText")}
        </Leer>
        {verbinden && <Server onSchliessen={() => setVerbinden(false)} />}
      </>
    );
  }
  return (
    <>
      <Block titel={t("neu.einstellungen.agentLiest")}>
        <Liste>
          {LIEST.map((was) => (
            <Zeile key={was} name={t(`neu.einstellungen.liest.${was}`)} klein={t(`neu.einstellungen.liest.${was}Text`)} />
          ))}
        </Liste>
        <p className="n-leise">{t("neu.einstellungen.agentGrenze")}</p>
      </Block>
      <Block titel={t("neu.einstellungen.agentZugaenge")}>
        <Zugaenge />
      </Block>
    </>
  );
}

function Zugaenge() {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(
    async () => ((await darfVerwalten()) ? { agenten: (await verwaltungGeraete()).filter((z) => z.art === "agent" && z.zustand === "freigegeben") } : { agenten: null }),
    "agenten",
    {},
  );
  const [offen, setOffen] = useState<VerwaltungZugang | null>(null);
  const [neu, setNeu] = useState(false);
  const benutzt = useBenutzt();
  return (
    <>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {({ agenten }) =>
          agenten === null ? (
            <p className="n-leise">{t("neu.einstellungen.nurVerwalter")}</p>
          ) : (
            <>
              <Liste leer={t("neu.einstellungen.keinAgent")}>
                {agenten.map((a) => (
                  <Zeile key={a.kennung} name={a.name} klein={benutzt(a)} weiter={t("neu.ansehen")} onKlick={() => setOffen(a)} />
                ))}
              </Liste>
              <Knopf zweit onKlick={() => setNeu(true)}>
                {t("neu.einstellungen.agentAnlegen")}
              </Knopf>
              {offen && <AgentBlatt agent={offen} onEntzogen={nochmal} onSchliessen={() => setOffen(null)} />}
            </>
          )
        }
      </Geladenes>
      {/* Ausserhalb von `Geladenes`: scheitert das Neuladen der Liste, bleibt das Token stehen. */}
      {neu && <AgentNeu onAngelegt={nochmal} onSchliessen={() => setNeu(false)} />}
    </>
  );
}

function useBenutzt(): (a: VerwaltungZugang) => string {
  const { t } = useTranslation();
  const datum = useDatum();
  return (a) => (a.zuletztAm ? t("neu.einstellungen.zuletzt", { datum: datum.mitJahr(a.zuletztAm) }) : t("neu.einstellungen.nieBenutzt"));
}

function AgentBlatt({ agent, onEntzogen, onSchliessen }: { agent: VerwaltungZugang; onEntzogen: () => void; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const benutzt = useBenutzt();
  const [frage, setFrage] = useState(false);
  return (
    <Blatt titel={agent.name} onSchliessen={onSchliessen}>
      <Liste>
        <Zeile name={t(agent.rechte.includes("lesen") ? "neu.einstellungen.darfLesen" : "neu.einstellungen.darfNichts")} klein={benutzt(agent)} />
        <Zeile name={t("neu.einstellungen.angelegt")} wert={datum.mitJahr(agent.angelegtAm)} />
      </Liste>
      <Knopf zweit onKlick={() => setFrage(true)}>
        {t("neu.einstellungen.entziehen")}
      </Knopf>
      {frage && (
        <Rueckfrage
          titel={t("neu.einstellungen.entziehenTitel", { name: agent.name })}
          knopf={t("neu.einstellungen.entziehen")}
          onTun={() => verwaltungWiderrufen(agent.kennung)}
          onFertig={() => {
            onSchliessen();
            onEntzogen();
          }}
          onSchliessen={() => setFrage(false)}
        >
          <p>{t("neu.einstellungen.entziehenText")}</p>
        </Rueckfrage>
      )}
    </Blatt>
  );
}
