// Vorsorge, Stand: reicht es, was ist da, was kommt je Monat dazu. Womit das gerechnet ist und
// der Stift zum Ändern liegen im Blatt dahinter.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Vorsorgeueberblick } from "../../../../application";
import { vorsorgeueberblick } from "../../../dienstzugang";
import { useGeld, useProzent } from "../../bausteine/einstellungenKontext";
import { useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { Balken, Liste, Zeile } from "../bausteine/Liste";
import { Betrag, GrosseZahl, Karte, Karten } from "../bausteine/Zahlen";
import { heute } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { alsAntwort, HAENGT_AN } from "./teile";
import { VorsorgeNeu } from "./VorsorgeAngaben";
import { VorsorgeRechnung } from "./VorsorgeRechnung";

export function VorsorgeStand() {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => alsAntwort(vorsorgeueberblick(heute())), "stand", HAENGT_AN);
  const [neu, setNeu] = useState(false);
  return (
    <>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {({ da }) =>
          da ? (
            <Ziel v={da} />
          ) : (
            <Leer titel={t("neu.vorsorge.leer")} aktion={<Knopf onKlick={() => setNeu(true)}>{t("neu.vorsorge.neu")}</Knopf>}>
              {t("neu.vorsorge.leerText")}
            </Leer>
          )
        }
      </Geladenes>
      {neu && <VorsorgeNeu onSchliessen={() => setNeu(false)} />}
    </>
  );
}

function Ziel({ v }: { v: Vorsorgeueberblick }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const prozent = useProzent();
  const [offen, setOffen] = useState(false);
  const { mehr } = v.aussicht;
  const anteil = v.aussicht.prozent / 100;
  return (
    <>
      <GrosseZahl
        ueber={t("neu.vorsorge.gedeckt", { jahr: v.annahme.zielMonat.slice(0, 4) })}
        wert={prozent(anteil)}
        unter={mehr === null ? t("neu.vorsorge.zuSpaet") : mehr > 0 ? t("neu.vorsorge.mitMehr", { betrag: geld.formatMitSymbol(mehr) }) : t("neu.vorsorge.reicht")}
      />
      <Balken anteil={anteil} />
      <Karten>
        <Karte name={t("neu.vorsorge.angelegt")} wert={<Betrag cent={v.angelegt} />} />
        <Karte name={t("neu.vorsorge.jeMonat")} wert={<Betrag cent={v.jeMonat} />} />
      </Karten>
      <Liste>
        <Zeile name={t("neu.vorsorge.rechnung")} weiter={t("neu.ansehen")} onKlick={() => setOffen(true)} />
      </Liste>
      {offen && <VorsorgeRechnung v={v} onSchliessen={() => setOffen(false)} />}
    </>
  );
}
