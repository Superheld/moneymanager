// Vermögen, Details: was am Ende jedes Monats oder Jahres blieb, und die Papiere in den Depots. Die
// letzte Säule ist die Zahl im Stand; antippen zeigt darunter, woraus eine besteht.

import { useTranslation } from "react-i18next";
import type { Vermoegensstufe } from "../../../../application";
import { vermoegensdetails, vermoegensverlauf } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { useFrisch } from "../bausteine/frisch";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Betrag } from "../bausteine/Zahlen";
import { heute } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";
import { HAENGT_AN, Papierliste, Spannenverlauf } from "./teile";

export function VermoegenDetails() {
  const { t } = useTranslation();
  const geld = useGeld();
  const papiere = useFrisch(vermoegensdetails, "papiere", HAENGT_AN);
  return (
    <>
      <Spannenverlauf titel={t("neu.vermoegen.verlauf", { symbol: geld.symbol })} laden={(spanne) => vermoegensverlauf(spanne, heute())} sache="alles" cent={(s) => s.netto}>
        {(s, name) => <Stufe s={s} name={name} />}
      </Spannenverlauf>
      <Geladenes stand={papiere.stand} onNochmal={papiere.nochmal}>
        {(d) =>
          d.depots.map((x) => (
            <Block key={x.id} titel={t("neu.vermoegen.papiere", { name: x.name })}>
              <Papierliste papiere={x.papiere} />
            </Block>
          ))
        }
      </Geladenes>
    </>
  );
}

function Stufe({ s, name }: { s: Vermoegensstufe; name: string }) {
  const { t } = useTranslation();
  return (
    <Block titel={name}>
      <Liste>
        <Zeile name={t("neu.vermoegen.konten")} wert={<Betrag cent={s.konten} />} />
        {s.depots !== 0 && <Zeile name={t("neu.vermoegen.depots")} wert={<Betrag cent={s.depots} />} />}
        {s.vermoegenswerte !== 0 && <Zeile name={t("neu.vermoegen.besitz")} wert={<Betrag cent={s.vermoegenswerte} />} />}
        {s.schulden !== 0 && <Zeile name={t("neu.vermoegen.schulden")} wert={<Betrag cent={-s.schulden} />} />}
        <Zeile stark name={t("neu.vermoegen.alles")} wert={<Betrag cent={s.netto} />} />
      </Liste>
    </Block>
  );
}
