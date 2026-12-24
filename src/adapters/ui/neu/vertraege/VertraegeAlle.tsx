// Verträge, Alle: jeder Vertrag mit Turnus, letzter und nächster Buchung, zum Filtern und zum
// Antippen; geändert wird er auf seinem Blatt. Beendete stehen eingeklappt darunter.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Vertragskurz } from "../../../../application";
import { vertragsuebersicht } from "../../../dienstzugang";
import { Aufklapper, Wahlknoepfe } from "../bausteine/Bedienung";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Betrag } from "../bausteine/Zahlen";
import { heute } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { useTag, useWann, type VertragAngabe } from "./teile";
import { VertragBlatt } from "./VertragBlatt";

export function VertraegeAlle() {
  const { t } = useTranslation();
  const [offen, setOffen] = useState<VertragAngabe | null>(null);
  const { stand, nochmal } = useFrisch(() => vertragsuebersicht(heute()), "alle", HAENGT_AM_GELD);
  return (
    <>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(alle) => (alle.length === 0 ? <Leer titel={t("neu.vertraege.leer")}>{t("neu.vertraege.leerText")}</Leer> : <AlleVertraege alle={alle} onOeffnen={setOffen} />)}
      </Geladenes>
      {offen && <VertragBlatt vertrag={offen} onSchliessen={() => setOffen(null)} />}
    </>
  );
}

const FILTER = {
  alle: () => true,
  monatlich: (v: Vertragskurz) => v.rhythmus === "monatlich",
  seltener: (v: Vertragskurz) => v.rhythmus !== undefined && v.rhythmus !== "monatlich",
  kuendbar: (v: Vertragskurz) => !!v.kuendbar,
  einnahme: (v: Vertragskurz) => v.art === "einnahme",
  umbuchung: (v: Vertragskurz) => v.art === "umbuchung",
} as const;
type Filter = keyof typeof FILTER;

function AlleVertraege({ alle, onOeffnen }: { alle: readonly Vertragskurz[]; onOeffnen: (v: VertragAngabe) => void }) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<Filter>("alle");
  const laufend = alle.filter((v) => !v.beendet);
  const beendet = alle.filter((v) => v.beendet);
  // Ein Filter ohne Treffer ist ein Knopf ins Leere; der gewählte bleibt trotzdem stehen.
  const wahl = (Object.keys(FILTER) as Filter[]).filter((f) => f === filter || laufend.some(FILTER[f]));
  const zeile = (v: Vertragskurz) => <Vertragszeile key={v.id} v={v} onKlick={() => onOeffnen(v)} />;
  return (
    <Block titel={t("neu.vertraege.alle")}>
      <Wahlknoepfe name={t("neu.vertraege.filtern")} wert={filter} onWahl={setFilter} optionen={wahl.map((f) => ({ wert: f, text: t(`neu.vertraege.filter.${f}`) }))} />
      <Liste>{laufend.filter(FILTER[filter]).map(zeile)}</Liste>
      {beendet.length > 0 && (
        <Aufklapper text={t("neu.vertraege.beendete", { count: beendet.length })}>
          <Liste>{beendet.map(zeile)}</Liste>
        </Aufklapper>
      )}
    </Block>
  );
}

function Vertragszeile({ v, onKlick }: { v: Vertragskurz; onKlick: () => void }) {
  const { t } = useTranslation();
  const tag = useTag();
  const wann = useWann();
  const klein = [
    v.nach !== undefined && t("neu.vertraege.nach", { konto: v.nach }),
    v.betrag === undefined ? t("neu.vertraege.ohneBetrag") : v.ohneKonto && t("neu.vertraege.ohneKonto"),
    v.naechste && wann(v.naechste),
    v.letzte && t("neu.vertraege.zuletzt", { datum: tag(v.letzte) }),
    v.ende && t(v.beendet ? "neu.vertraege.endete" : "neu.vertraege.endet", { datum: tag(v.ende) }),
  ].filter(Boolean);
  return (
    <Zeile
      name={v.name}
      klein={klein.join(", ")}
      wert={v.betrag !== undefined && <Betrag cent={Math.abs(v.betrag)} vorzeichen={v.art === "einnahme"} />}
      wertKlein={v.rhythmus && t(`neu.vertraege.turnus.${v.rhythmus}`)}
      onKlick={onKlick}
    />
  );
}
