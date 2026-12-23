// Vermögen, Details: alles zusammen über sechs Monate und die Papiere in den Depots. Die letzte
// Säule ist die Zahl im Stand. Weiter zurück reicht der Verlauf in der alten Oberfläche.

import { useTranslation } from "react-i18next";
import { vermoegensdetails } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { useFrisch } from "../bausteine/frisch";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { useRahmen } from "../bausteine/rahmenKontext";
import { Saeulen } from "../bausteine/Saeulen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";
import { HAENGT_AN, Papierliste } from "./teile";

export function VermoegenDetails() {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const { altOeffnen } = useRahmen();
  const { stand, nochmal } = useFrisch(() => vermoegensdetails(heute()), "details", HAENGT_AN);
  const titel = t("neu.vermoegen.verlauf", { symbol: geld.symbol });
  return (
    <Geladenes stand={stand} onNochmal={nochmal}>
      {(d) => (
        <>
          <Block titel={titel}>
            <Saeulen name={titel} saeulen={d.verlauf.map((m) => ({ id: m.monat, kurz: monat.kurz(m.monat), name: monat.mitJahr(m.monat), cent: m.netto }))} />
            <Liste>
              <Zeile name={t("neu.vermoegen.lang")} klein={t("neu.buchung.inDerAlten")} weiter={t("neu.oeffnen")} onKlick={() => altOeffnen("vermoegen")} />
            </Liste>
          </Block>
          {d.depots.map((x) => (
            <Block key={x.id} titel={t("neu.vermoegen.papiere", { name: x.name })}>
              <Papierliste papiere={x.papiere} />
            </Block>
          ))}
        </>
      )}
    </Geladenes>
  );
}
