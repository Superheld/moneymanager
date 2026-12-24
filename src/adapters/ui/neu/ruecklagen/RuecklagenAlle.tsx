// Rücklagen, Alle: jede nach ihrer Art, mit Betrag je Monat, Ziel, Konto und Stand; geändert wird sie
// auf ihrem Blatt. Am Ende, zugeklappt, was schon gebraucht oder abgeschlossen ist.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Ruecklagenposten } from "../../../../application";
import { ruecklagendetails } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { Geschichte } from "./Geschichte";
import { RuecklageBlatt, type RuecklageAngabe } from "./RuecklageBlatt";
import { alsSatz, Standwert } from "./teile";

export function RuecklagenAlle() {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => ruecklagendetails(heute()), "alle", HAENGT_AM_GELD);
  const [offen, setOffen] = useState<RuecklageAngabe | null>(null);
  return (
    <>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(d) => (
          <>
            {d.gruppen.length === 0 && <Leer titel={t("neu.ruecklagen.leer")}>{t("neu.ruecklagen.leerText")}</Leer>}
            {d.gruppen.map((g) => (
              <Block key={g.art} titel={t(`neu.ruecklagen.art.${g.art}`)}>
                <Liste>
                  {g.ruecklagen.map((r) => (
                    <Ruecklagenzeile key={r.id} r={r} onKlick={() => setOffen(r)} />
                  ))}
                </Liste>
              </Block>
            ))}
            <Geschichte anzahl={d.geschichte} />
          </>
        )}
      </Geladenes>
      {offen && <RuecklageBlatt ruecklage={offen} onSchliessen={() => setOffen(null)} />}
    </>
  );
}

function Ruecklagenzeile({ r, onKlick }: { r: Ruecklagenposten; onKlick: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  return (
    <Zeile
      name={r.name}
      klein={alsSatz([
        r.jeMonat > 0 && t("neu.ruecklagen.betragJeMonat", { betrag: geld.formatMitSymbol(r.jeMonat) }),
        r.beginnt && t("neu.ruecklagen.beginnt", { monat: monat.mitJahr(r.beginnt) }),
        r.ziel && (r.ziel.erreichtIm ? t("neu.ruecklagen.geschafftIm", { monat: monat.mitJahr(r.ziel.erreichtIm) }) : t("neu.ruecklagen.erreicht")),
        r.konto ? t("neu.ruecklagen.aufKonto", { konto: r.konto }) : t("neu.ruecklagen.aufKeinem"),
      ])}
      wert={<Standwert r={r} />}
      wertKlein={
        <>
          {r.imMinus > 0 && t("neu.ruecklagen.imMinus")}
          {r.imMinus > 0 && r.ziel && <br />}
          {r.ziel && t("neu.ruecklagen.von", { betrag: geld.formatMitSymbol(r.ziel.betrag) })}
        </>
      }
      onKlick={onKlick}
    />
  );
}
