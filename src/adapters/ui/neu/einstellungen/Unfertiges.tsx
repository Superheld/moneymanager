// Was noch nicht für alle gedacht ist, zum Einschalten. Hier steht nur ein Schalter, der noch
// etwas schaltet; der für die Ausgabe von Dateien ist weggefallen, die gibt es für jeden.

import { useTranslation } from "react-i18next";
import type { ExperimentId } from "../../../../application";
import { useExperimentSchalter } from "../../bausteine/einstellungenKontext";
import { Blatt } from "../bausteine/Blatt";
import { Liste, Schalterzeile, Zeile } from "../bausteine/Liste";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { gehe } from "../bausteine/verlauf";

const SCHALTER: readonly ExperimentId[] = ["hanseatic", "training"];

export function Unfertiges({ onSchliessen }: { onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { experimente, experimentSetzen } = useExperimentSchalter();
  const { laeuft, fehler, schreiben } = useSchreiben();
  return (
    <Blatt titel={t("neu.einstellungen.unfertiges")} onSchliessen={onSchliessen}>
      <p>{t("neu.einstellungen.unfertigesWarnung")}</p>
      <Liste>
        {SCHALTER.map((id) => (
          <Schalterzeile
            key={id}
            name={t(`neu.einstellungen.experiment.${id}`)}
            klein={t(`neu.einstellungen.experiment.${id}Text`)}
            an={experimente[id]}
            gesperrt={laeuft}
            onSchalten={(an) => void schreiben(() => experimentSetzen(id, an))}
          />
        ))}
        {experimente.training && <Zeile name={t("neu.einstellungen.trainingOeffnen")} weiter={t("neu.oeffnen")} onKlick={() => gehe({ bereich: "einstellungen", training: true })} />}
      </Liste>
      <Klage fehler={fehler} />
    </Blatt>
  );
}
