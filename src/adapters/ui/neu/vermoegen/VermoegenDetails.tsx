// Vermögen, Details: was am Ende jedes Monats oder Jahres blieb, und die Papiere in den Depots. Die
// letzte Säule ist die Zahl im Stand; antippen zeigt darunter, woraus eine besteht.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { VERMOEGENSSPANNEN, type Vermoegensspanne, type Vermoegensstufe } from "../../../../application";
import { vermoegensdetails, vermoegensverlauf } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { Wahlknoepfe } from "../bausteine/Bedienung";
import { useFrisch } from "../bausteine/frisch";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Saeulen } from "../bausteine/Saeulen";
import { Betrag } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";
import { HAENGT_AN, Papierliste } from "./teile";

export function VermoegenDetails() {
  const { t } = useTranslation();
  const [spanne, setSpanne] = useState<Vermoegensspanne>("6");
  const verlauf = useFrisch(() => vermoegensverlauf(spanne, heute()), spanne, HAENGT_AN);
  const papiere = useFrisch(vermoegensdetails, "papiere", HAENGT_AN);
  return (
    <>
      <Wahlknoepfe name={t("neu.vermoegen.zeitraum")} wert={spanne} onWahl={setSpanne} optionen={VERMOEGENSSPANNEN.map((s) => ({ wert: s, text: t(`neu.vermoegen.spanne.${s}`) }))} />
      <Geladenes stand={verlauf.stand} onNochmal={verlauf.nochmal}>
        {(stufen) => <Stufen key={spanne} stufen={stufen} />}
      </Geladenes>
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

function Stufen({ stufen }: { stufen: readonly Vermoegensstufe[] }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  const jetzt = stufen.find((s) => s.id === gewaehlt) ?? stufen[stufen.length - 1];
  const jahr = (id: string) => id.length === 4;
  const name = (id: string) => (id === stufen[stufen.length - 1].id ? t("neu.vermoegen.heute") : jahr(id) ? t("neu.vermoegen.endeJahr", { jahr: id }) : t("neu.vermoegen.endeMonat", { monat: monat.mitJahr(id) }));
  const kurz = (id: string) => (jahr(id) ? id : stufen.length > 6 ? monat.kurz(id).slice(0, 1) : monat.kurz(id));
  const titel = t("neu.vermoegen.verlauf", { symbol: geld.symbol });
  return (
    <>
      <Block titel={titel}>
        <Saeulen name={titel} gewaehlt={jetzt.id} onWahl={setGewaehlt} saeulen={stufen.map((s) => ({ id: s.id, kurz: kurz(s.id), name: name(s.id), cent: s.netto }))} />
      </Block>
      <Block titel={name(jetzt.id)}>
        <Liste>
          <Zeile name={t("neu.vermoegen.konten")} wert={<Betrag cent={jetzt.konten} />} />
          {jetzt.depots !== 0 && <Zeile name={t("neu.vermoegen.depots")} wert={<Betrag cent={jetzt.depots} />} />}
          {jetzt.vermoegenswerte !== 0 && <Zeile name={t("neu.vermoegen.besitz")} wert={<Betrag cent={jetzt.vermoegenswerte} />} />}
          {jetzt.schulden !== 0 && <Zeile name={t("neu.vermoegen.schulden")} wert={<Betrag cent={-jetzt.schulden} />} />}
          <Zeile stark name={t("neu.vermoegen.alles")} wert={<Betrag cent={jetzt.netto} />} />
        </Liste>
      </Block>
    </>
  );
}
