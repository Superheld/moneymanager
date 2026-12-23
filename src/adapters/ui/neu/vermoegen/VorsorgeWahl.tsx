// Was zur Vorsorge zählt: jedes Depot, jedes Konto, jeder Vermögenswert. Antippen nimmt es dazu
// oder heraus. Geöffnet wird es hier und aus der Vorsorge.
//
// Ein Konto fragt vorher: ob es zählt, ist seine Klasse, und die sagt auch, ob sein Geld zum
// Alltag oder zu den Rücklagen gehört. Bei Depot und Vermögenswert ändert sich sonst nichts.

import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Vorsorgewahlposten } from "../../../../application";
import { vorsorgewahl, vorsorgeZaehlt } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { useNachruecken } from "../bausteine/Abhakliste";
import { Blatt } from "../bausteine/Blatt";
import { useFrisch } from "../bausteine/frisch";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Rueckfrage } from "../bausteine/Rueckfrage";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { heute } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";
import { alsAntwort, HAENGT_AN } from "./teile";

const umstellen = (p: Vorsorgewahlposten) => vorsorgeZaehlt({ art: p.art, id: p.id }, !p.zaehlt);

export function VorsorgeWahl({ onSchliessen }: { onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => alsAntwort(vorsorgewahl(heute())), "wahl", HAENGT_AN);
  return (
    <Blatt titel={t("neu.vermoegen.wahlVorsorge.titel")} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {({ da }) => (da ? <Auswahl posten={da} /> : <p>{t("neu.vermoegen.wahlVorsorge.keinZiel")}</p>)}
      </Geladenes>
    </Blatt>
  );
}

function Auswahl({ posten }: { posten: readonly Vorsorgewahlposten[] }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const { fehler, schreiben } = useSchreiben();
  const [konto, setKonto] = useState<Vorsorgewahlposten | null>(null);
  const stand = posten.map((p) => p.id + p.zaehlt).join(" ");
  const giltTipp = useNachruecken(stand);
  // Geschrieben, aber noch zu sehen, bis die Liste neu da ist.
  const umgestellt = useRef(new Set<string>());
  useLayoutEffect(() => umgestellt.current.clear(), [stand]);
  const tippen = (p: Vorsorgewahlposten) => {
    if (!giltTipp() || umgestellt.current.has(p.id + p.zaehlt)) return;
    if (p.art === "konto") setKonto(p);
    else void schreiben(() => umstellen(p)).then((ok) => ok && umgestellt.current.add(p.id + p.zaehlt));
  };
  const liste = (zaehlt: boolean, leer: string, tun: string) => (
    <Liste leer={t(`neu.vermoegen.wahlVorsorge.${leer}`)}>
      {posten
        .filter((p) => p.zaehlt === zaehlt)
        .map((p) => (
          <Zeile key={p.art + p.id} name={p.name} klein={[t(`neu.vermoegen.wahlVorsorge.sorte.${p.art}`), p.betrag !== undefined && geld.formatMitSymbol(p.betrag)].filter(Boolean).join(", ")} weiter={t(`neu.vermoegen.wahlVorsorge.${tun}`)} onKlick={() => tippen(p)} />
        ))}
    </Liste>
  );
  return (
    <>
      <Klage fehler={fehler} />
      <Block titel={t("neu.vermoegen.wahlVorsorge.zaehlt")}>{liste(true, "nichts", "heraus")}</Block>
      <Block titel={t("neu.vermoegen.wahlVorsorge.zaehltNicht")}>{liste(false, "alles", "dazu")}</Block>
      {konto && (
        <Rueckfrage
          titel={t(`neu.vermoegen.wahlVorsorge.${konto.zaehlt ? "herausFrage" : "dazuFrage"}`, { name: konto.name })}
          knopf={t(`neu.vermoegen.wahlVorsorge.${konto.zaehlt ? "heraus" : "dazu"}`)}
          onTun={() => umstellen(konto)}
          onFertig={() => setKonto(null)}
          onSchliessen={() => setKonto(null)}
        >
          <p>{t(konto.zaehlt ? "neu.vermoegen.wahlVorsorge.herausFolge" : `neu.vermoegen.wahlVorsorge.dazuVon.${konto.klasse}`)}</p>
        </Rueckfrage>
      )}
    </>
  );
}
