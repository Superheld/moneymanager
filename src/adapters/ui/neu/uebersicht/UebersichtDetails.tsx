// Übersicht, Details: der laufende Monat bis heute, womit er voraussichtlich endet, und was in
// den Monaten davor übrig blieb.
//
// Die Monate davor kommen aus `analysekosten`, derselben Rechnung wie „Was hat der Monat
// gekostet?" der Analyse. Der laufende steht nicht neben ihnen: halb gebucht sähe er aus wie ein
// schlechter. Er steht darüber für sich (`LaufenderMonat.tsx`), mit dem, was wirklich abging.

import { useTranslation } from "react-i18next";
import { analysekosten } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Block } from "../bausteine/Liste";
import { Saeulen } from "../bausteine/Saeulen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { LaufenderMonat } from "./LaufenderMonat";

const MONATE = 6;

export function UebersichtDetails() {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const { stand, nochmal } = useFrisch(() => analysekosten("12", heute()), "details", HAENGT_AM_GELD);
  return (
    <Geladenes stand={stand} onNochmal={nochmal}>
      {({ monate }) => {
        // Das Fenster reicht immer zwölf Monate zurück; vor der ersten Buchung steht darin nichts.
        const erster = monate.findIndex((m) => m.einnahmen !== 0 || m.kostenGesamt !== 0);
        const davor = erster < 0 ? [] : monate.slice(erster).filter((m) => !m.laufend).slice(-MONATE);
        if (erster < 0) return <Leer titel={t("neu.uebersicht.keineMonate")}>{t("neu.uebersicht.keineMonateText")}</Leer>;
        return (
          <>
            <LaufenderMonat />
            {davor.length > 0 && (
              <Block titel={t("neu.uebersicht.monateDavor", { symbol: geld.symbol })}>
                <Saeulen name={t("neu.uebersicht.monateDavor", { symbol: geld.symbol })} saeulen={davor.map((m) => ({ id: m.monat, kurz: monat.kurz(m.monat), name: monat.mitJahr(m.monat), cent: m.ergebnis }))} />
                {davor.some((m) => m.ruecklagenUnvollstaendig) && <p className="n-leise">{t("neu.uebersicht.ratenFehlen")}</p>}
              </Block>
            )}
          </>
        );
      }}
    </Geladenes>
  );
}
