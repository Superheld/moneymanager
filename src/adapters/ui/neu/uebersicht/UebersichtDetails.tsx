// Übersicht, Details: der laufende Monat bis heute, womit er voraussichtlich endet, und was in
// den Monaten davor übrig blieb.
//
// „Bis heute" und die Monate davor kommen aus `analysekosten`, derselben Rechnung wie „Was hat
// der Monat gekostet?" der Analyse. Sie kennt nur, was GEBUCHT ist. Der laufende Monat steht
// deshalb nicht neben den abgeschlossenen: halb gebucht sähe er aus wie ein schlechter. Was
// noch kommt, steht dazwischen für sich (`Monatsende.tsx`), nach Fälligkeit statt nach Kosten.

import { useTranslation } from "react-i18next";
import { KOSTENZEILEN } from "../../../../application";
import { analysekosten } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Saeulen } from "../bausteine/Saeulen";
import { Betrag } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { Monatsende } from "./Monatsende";

const MONATE = 6;

export function UebersichtDetails() {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const { stand, nochmal } = useFrisch(() => analysekosten("12", heute()), "details", HAENGT_AM_GELD);
  return (
    <Geladenes stand={stand} onNochmal={nochmal}>
      {({ monate }) => {
        const jetzt = monate.find((m) => m.laufend);
        // Das Fenster reicht immer zwölf Monate zurück; vor der ersten Buchung steht darin nichts.
        const erster = monate.findIndex((m) => m.einnahmen !== 0 || m.kostenGesamt !== 0);
        const davor = erster < 0 ? [] : monate.slice(erster).filter((m) => !m.laufend).slice(-MONATE);
        if (erster < 0 || !jetzt) return <Leer titel={t("neu.uebersicht.keineMonate")}>{t("neu.uebersicht.keineMonateText")}</Leer>;
        return (
          <>
            <Block titel={t("neu.uebersicht.bisHeute", { monat: monat.name(jetzt.monat) })}>
              <Liste>
                <Zeile name={t("neu.uebersicht.kosten.einnahmen")} wert={<Betrag cent={jetzt.einnahmen} />} />
                {KOSTENZEILEN.filter((art) => jetzt.kosten[art] !== 0).map((art) => (
                  <Zeile key={art} name={t(`neu.uebersicht.kosten.${art}`)} wert={<Betrag cent={-jetzt.kosten[art]} />} />
                ))}
                <Zeile stark name={t("neu.uebersicht.uebrig")} wert={<Betrag cent={jetzt.ergebnis} />} />
              </Liste>
              <p className="n-leise">{t("neu.uebersicht.bisHeuteText")}</p>
            </Block>
            <Monatsende />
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
