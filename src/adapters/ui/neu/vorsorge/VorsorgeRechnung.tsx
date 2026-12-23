// „So ist das gerechnet": oben, was gebraucht wird, darunter gestrichelt, was bis dahin
// zusammenkommt. Beide Listen gehen Zeile für Zeile auf. Der Stift ändert die Annahmen.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Vorsorgeueberblick } from "../../../../application";
import { useGeld, useProzent } from "../../bausteine/einstellungenKontext";
import { Blatt } from "../bausteine/Blatt";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Betrag } from "../bausteine/Zahlen";
import { useMonat } from "../bausteine/zeit";
import { VorsorgeAendern } from "./VorsorgeAngaben";

export function VorsorgeRechnung({ v, onSchliessen }: { v: Vorsorgeueberblick; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const prozent = useProzent();
  const monat = useMonat();
  const [aendern, setAendern] = useState(false);
  const { annahme: a, stand, aussicht } = v;
  return (
    <Blatt titel={t("neu.vorsorge.rechnung")} onSchliessen={onSchliessen} onBearbeiten={() => setAendern(true)}>
      <Liste>
        <Zeile name={t("neu.vorsorge.wunsch")} klein={t("neu.vorsorge.heutigesGeld")} wert={<Betrag cent={a.wunschMonatlich} />} />
        <Zeile name={t("neu.vorsorge.rente")} wert={<Betrag cent={-a.renteMonatlich} />} />
        <Zeile name={t("neu.vorsorge.luecke")} wert={<Betrag cent={stand.luecke} />} />
        <Zeile stark name={t("neu.vorsorge.bedarf", { count: a.entnahmeMonate / 12 })} wert={<Betrag cent={stand.kapitalbedarf} />} />
      </Liste>
      <Block titel={t("neu.vorsorge.bis", { monat: monat.mitJahr(a.zielMonat) })}>
        <Liste geplant>
          <Zeile
            name={t("neu.vorsorge.angelegt")}
            klein={t("neu.vorsorge.waechst", { betrag: geld.formatMitSymbol(v.angelegt), rendite: prozent(a.renditeBp / 10000, 2) })}
            wert={<Betrag cent={stand.hochgerechnet} />}
          />
          <Zeile name={t("neu.vorsorge.jeMonat")} klein={v.jeMonat > 0 ? t("neu.vorsorge.ausVertraegen", { betrag: geld.formatMitSymbol(v.jeMonat) }) : t("neu.vorsorge.keineRaten")} wert={<Betrag cent={aussicht.ausSparen} />} />
          <Zeile name={t("neu.vorsorge.zusammen")} wert={<Betrag cent={aussicht.zusammen} />} />
          <Zeile stark name={t(aussicht.uebrig < 0 ? "neu.vorsorge.fehlt" : "neu.vorsorge.uebrig")} wert={<Betrag cent={Math.abs(aussicht.uebrig)} />} />
          <Zeile name={t("neu.vorsorge.dannImMonat")} klein={t("neu.vorsorge.mitRente")} wert={<Betrag cent={aussicht.monatlich} />} />
        </Liste>
      </Block>
      {aendern && <VorsorgeAendern v={v} onSchliessen={() => setAendern(false)} onEntfernt={onSchliessen} />}
    </Blatt>
  );
}
