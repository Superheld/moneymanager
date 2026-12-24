// Welche Fassung läuft und ob es eine neuere gibt. Nur in der Desktop-App: ein Browser bekommt
// seine Fassung vom Server.
//
// **Gesucht wird auf Druck, auch wenn die Suche beim Start aus ist**: der Schalter regelt, ob die
// App UNGEFRAGT nach draussen spricht, und ein Tipp ist die Frage.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Pruefergebnis } from "../../../../application";
import { APP_IST_VORAB, APP_VERSION } from "../../../../version";
import {
  aktualisierungBeta,
  aktualisierungBetaSetzen,
  aktualisierungInstallieren,
  aktualisierungJetztSuchen,
  aktualisierungspruefung,
  aktualisierungspruefungSetzen,
} from "../../../dienstzugang";
import { useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { Liste, Schalterzeile, Zeile } from "../bausteine/Liste";
import { Klage, useSchreiben } from "../bausteine/Schreiben";

export function Aktualisierung() {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(async () => ({ beimStart: await aktualisierungspruefung(), vorab: await aktualisierungBeta() }), "aktualisierung", {});
  const [ergebnis, setErgebnis] = useState<Pruefergebnis | null>(null);
  const suche = useSchreiben();
  const einbau = useSchreiben();
  const schalten = useSchreiben();
  // Erst schreiben, dann zeigen: der Schalter sagt, was gespeichert ist.
  const setzen = (tun: () => Promise<unknown>) => void schalten.schreiben(tun).then((ja) => ja && nochmal());
  return (
    <>
      <Liste>
        <Zeile name={t("neu.einstellungen.version")} wert={APP_VERSION} wertKlein={APP_IST_VORAB ? t("shell.abzeichenVorab") : undefined} />
        {stand.wert && (
          <Schalterzeile
            name={t("neu.einstellungen.beimStart")}
            an={stand.wert.beimStart}
            gesperrt={schalten.laeuft}
            onSchalten={(an) => setzen(() => aktualisierungspruefungSetzen(an))}
          />
        )}
        {stand.wert && (
          <Schalterzeile
            name={t("neu.einstellungen.vorab")}
            klein={t("neu.einstellungen.vorabText")}
            an={stand.wert.vorab}
            gesperrt={schalten.laeuft}
            onSchalten={(an) => {
              // Das Ergebnis von vorher galt für die andere Auswahl.
              setErgebnis(null);
              setzen(() => aktualisierungBetaSetzen(an));
            }}
          />
        )}
      </Liste>
      <Klage fehler={schalten.fehler} />
      {ergebnis?.art === "neu" ? (
        <Knopf amOrt gesperrt={einbau.laeuft} onKlick={() => void einbau.schreiben(aktualisierungInstallieren)}>
          {einbau.laeuft ? t("neu.einstellungen.wirdInstalliert") : t("neu.einstellungen.installieren", { version: ergebnis.aktualisierung.version })}
        </Knopf>
      ) : (
        <Knopf zweit amOrt gesperrt={suche.laeuft} onKlick={() => void suche.schreiben(async () => setErgebnis(await aktualisierungJetztSuchen()))}>
          {suche.laeuft ? t("neu.einstellungen.sucht") : t("neu.einstellungen.suchen")}
        </Knopf>
      )}
      {ergebnis?.art === "aktuell" && (
        <p className="n-leise" role="status">
          {t("neu.einstellungen.aktuell")}
        </p>
      )}
      <Klage fehler={ergebnis?.art === "fehler" || suche.fehler ? t("neu.einstellungen.sucheFehler") : einbau.fehler && t("neu.einstellungen.einbauFehler")} />
    </>
  );
}
