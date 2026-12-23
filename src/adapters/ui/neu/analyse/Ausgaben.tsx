// Analyse, Ausgaben: ein Monat zum Blättern, je Kategorie gegen den Schnitt der Monate davor.
// Antippen zeigt die Kategorie. In zwei Spalten steht diese Seite links; hier liegt deshalb auch
// der Weg zu dem, was es nur in der alten Oberfläche gibt.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Ausgabenmonat } from "../../../../application";
import { ausgabenmonat } from "../../../dienstzugang";
import { Blaettern } from "../bausteine/Bedienung";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { useRahmen } from "../bausteine/rahmenKontext";
import { heute, monatVersetzt, useMonat } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { KategorieBlatt, type Kategorieangabe } from "./KategorieBlatt";
import { Ausgabenkopf, Ausgabenzeilen, useStrichtext } from "./teile";

export function Ausgaben() {
  const { t } = useTranslation();
  const name = useMonat();
  const { altOeffnen } = useRahmen();
  const [monat, setMonat] = useState(() => heute().slice(0, 7));
  const { stand, nochmal } = useFrisch(() => ausgabenmonat(monat, heute()), monat, HAENGT_AM_GELD);
  const [offen, setOffen] = useState<Kategorieangabe | null>(null);
  const m = stand.wert;
  if (m && !m.davor && m.laufend && m.zeilen.length === 0) return <Leer titel={t("neu.analyse.leer")}>{t("neu.analyse.leerText")}</Leer>;
  return (
    <>
      <Blaettern
        text={name.mitJahr(monat)}
        // Solange der Monat lädt, bleibt der Weg weiter zurück offen.
        onZurueck={!m || m.davor ? () => setMonat(monatVersetzt(monat, -1)) : undefined}
        onWeiter={monat < heute().slice(0, 7) ? () => setMonat(monatVersetzt(monat, 1)) : undefined}
      />
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(x) => <Monat m={x} onOeffnen={setOffen} />}
      </Geladenes>
      <Liste>
        <Zeile name={t("neu.analyse.mehrDazu")} klein={t("neu.analyse.mehrDazuKlein")} weiter={t("neu.oeffnen")} onKlick={() => altOeffnen("analyse")} />
      </Liste>
      {offen && <KategorieBlatt kategorie={offen} monat={monat} onSchliessen={() => setOffen(null)} />}
    </>
  );
}

function Monat({ m, onOeffnen }: { m: Ausgabenmonat; onOeffnen: (k: Kategorieangabe) => void }) {
  const { t } = useTranslation();
  const strich = useStrichtext();
  return (
    <>
      <Ausgabenkopf v={m.gesamt} rahmen={m} />
      <Block titel={t("neu.analyse.wohin")}>
        <Ausgabenzeilen zeilen={m.zeilen} rahmen={m} onOeffnen={onOeffnen} />
        <p className="n-leise">
          {t("neu.analyse.gezaehlt")} {strich(m)}
        </p>
      </Block>
    </>
  );
}
