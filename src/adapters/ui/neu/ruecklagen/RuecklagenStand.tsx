// Rücklagen, Stand: was je Rücklage da ist, was bis zum Ziel noch fehlt und wann es geschafft
// ist. Eine Liste für alle; nach Arten getrennt stehen sie in den Details.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Ruecklagenposten, Ruecklagenseite } from "../../../../application";
import { ruecklagenseite } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { Hinweis } from "../bausteine/Bedienung";
import { Blatt } from "../bausteine/Blatt";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { BalkenZeile, Liste } from "../bausteine/Liste";
import { Betrag, Karte, Karten } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { RuecklageBlatt, type RuecklageAngabe } from "./RuecklageBlatt";
import { RuecklageNeu } from "./RuecklageNeu";
import { alsSatz, Standwert, useAusgegeben, useZielwort } from "./teile";
import { WartendeBuchungen } from "./Wartende";

export function RuecklagenStand() {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => ruecklagenseite(heute()), "stand", HAENGT_AM_GELD);
  const [offen, setOffen] = useState<RuecklageAngabe | null>(null);
  const [neu, setNeu] = useState(false);
  const [wartend, setWartend] = useState(false);
  return (
    <>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(s) => (
          <>
            {s.ruecklagen.length === 0 ? (
              <Leer titel={t("neu.ruecklagen.leer")}>{t("neu.ruecklagen.leerText")}</Leer>
            ) : (
              <Ruecklagen s={s} onOeffnen={setOffen} onWartend={() => setWartend(true)} />
            )}
            <Knopf onKlick={() => setNeu(true)}>{t("neu.ruecklagen.neu")}</Knopf>
            {wartend && (
              <Blatt titel={t("neu.ruecklagen.wartend.blatt")} onSchliessen={() => setWartend(false)}>
                {s.wartend.treffer === 0 ? <p>{t("neu.ruecklagen.wartend.fertig")}</p> : <WartendeBuchungen wartend={s.wartend} />}
              </Blatt>
            )}
          </>
        )}
      </Geladenes>
      {offen && <RuecklageBlatt ruecklage={offen} onSchliessen={() => setOffen(null)} />}
      {neu && <RuecklageNeu onSchliessen={() => setNeu(false)} />}
    </>
  );
}

function Ruecklagen({ s, onOeffnen, onWartend }: { s: Ruecklagenseite; onOeffnen: (r: RuecklageAngabe) => void; onWartend: () => void }) {
  const { t } = useTranslation();
  return (
    <>
      <Karten>
        <Karte name={t("neu.ruecklagen.summeStand")} wert={<Betrag cent={s.zurueckgelegt} />} />
        <Karte name={t("neu.ruecklagen.summeJeMonat")} wert={<Betrag cent={s.jeMonat} />} />
      </Karten>
      {s.wartend.treffer > 0 && <Hinweis onKlick={onWartend}>{t("neu.ruecklagen.wartend.titel", { count: s.wartend.treffer })}</Hinweis>}
      <Liste>
        {s.ruecklagen.map((r) => (
          <Ruecklagenzeile key={r.id} r={r} onKlick={() => onOeffnen(r)} />
        ))}
      </Liste>
    </>
  );
}

function Ruecklagenzeile({ r, onKlick }: { r: Ruecklagenposten; onKlick: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const zielwort = useZielwort();
  const ausgegeben = useAusgegeben();
  return (
    <BalkenZeile
      name={r.name}
      wert={<Standwert r={r} />}
      wertZusatz={r.imMinus > 0 ? t("neu.ruecklagen.imMinus") : undefined}
      anteil={r.ziel ? r.zurueckgelegt / r.ziel.betrag : undefined}
      klein={alsSatz([
        r.ziel && t("neu.ruecklagen.von", { betrag: geld.formatMitSymbol(r.ziel.betrag) }),
        zielwort(r) ?? t("neu.ruecklagen.betragJeMonat", { betrag: geld.formatMitSymbol(r.jeMonat) }),
        r.beginnt && t("neu.ruecklagen.beginnt", { monat: monat.mitJahr(r.beginnt) }),
        ausgegeben(r),
      ])}
      onKlick={onKlick}
    />
  );
}
