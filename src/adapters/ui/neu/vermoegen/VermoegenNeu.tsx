// Besitz oder Schulden eintragen: was es ist und wie viel, in einem Zug. Die Art folgt aus dem
// Namen, der Tag ist heute; beides steht im Satz und lässt sich dort ändern.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Eintragsart, Vermoegenswahl } from "../../../../application";
import { schuldartVorschlag, vermoegensartVorschlag } from "../../../../application";
import { schuldErstellen, vermoegenswahl, vermoegenswertErstellen } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Wahlknoepfe } from "../bausteine/Bedienung";
import { Blatt } from "../bausteine/Blatt";
import { Betragsfeld, Datumfeld, Formular, Textfeld, useAnnahmen } from "../bausteine/Formular";
import { useFrisch } from "../bausteine/frisch";
import { heute } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";
import { Artfeld, KEINER, Verweisfelder, type Schuldart, type Wertart } from "./felder";
import { HAENGT_AN, Vorsorgefeld } from "./teile";

const EINTRAEGE: readonly Eintragsart[] = ["vermoegenswert", "schuld"];

export function VermoegenNeu({ onSchliessen }: { onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => vermoegenswahl(null, heute()), "neu", HAENGT_AN);
  return (
    <Blatt titel={t("neu.vermoegen.eintragen")} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(wahl) => <Eingabe wahl={wahl} onFertig={onSchliessen} />}
      </Geladenes>
    </Blatt>
  );
}

function Eingabe({ wahl, onFertig }: { wahl: Vermoegenswahl; onFertig: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const [eintrag, setEintrag] = useState<Eintragsart>("vermoegenswert");
  const [name, setName] = useState("");
  const [cent, setCent] = useState<number | null>(null);
  const { werte, aendern } = useAnnahmen({
    wertart: vermoegensartVorschlag(name),
    schuldart: schuldartVorschlag(name),
    tag: heute(),
    vorsorge: false,
    vertragId: KEINER,
    gegenstandId: KEINER,
  });
  const schuld = eintrag === "schuld";
  const art = schuld ? werte.schuldart : werte.wertart;
  const vertrag = wahl.vertraege.find((v) => v.id === werte.vertragId)?.name;

  const speichern = async () => {
    if (cent === null) return t("neu.keinBetrag");
    if (!werte.tag) return t("neu.vermoegen.tagFehlt");
    const gemeinsam = { name: name.trim(), stichtag: werte.tag, betrag: cent };
    if (schuld) {
      await schuldErstellen(
        { ...gemeinsam, art: werte.schuldart, ...(werte.vertragId ? { vertragId: werte.vertragId } : {}), ...(werte.gegenstandId ? { gegenstandId: werte.gegenstandId } : {}) },
        heute(),
      );
    } else await vermoegenswertErstellen({ ...gemeinsam, art: werte.wertart, ...(werte.vorsorge ? { vorsorge: true } : {}) }, heute());
    onFertig();
  };

  return (
    <Formular
      onSpeichern={speichern}
      satz={[
        t(`neu.vermoegen.arten.${eintrag}.${art}`),
        werte.tag && t("neu.vermoegen.vomTag", { datum: datum.mitJahr(werte.tag) }),
        schuld ? vertrag && t("neu.vermoegen.ueberVertrag", { name: vertrag }) : wahl.mitVorsorge && t(werte.vorsorge ? "neu.vermoegen.zurVorsorge" : "neu.vermoegen.nichtVorsorge"),
      ]
        .filter(Boolean)
        .join(", ")}
      annahmen={
        <>
          <Artfeld eintrag={eintrag} wert={art} onAendern={(a) => (schuld ? aendern("schuldart", a as Schuldart) : aendern("wertart", a as Wertart))} />
          <Datumfeld name={t("neu.vermoegen.tag")} wert={werte.tag} onAendern={(w) => aendern("tag", w)} />
          {schuld ? (
            <Verweisfelder wahl={wahl} vertragId={werte.vertragId} gegenstandId={werte.gegenstandId} onVertrag={(id) => aendern("vertragId", id)} onGegenstand={(id) => aendern("gegenstandId", id)} />
          ) : (
            wahl.mitVorsorge && <Vorsorgefeld wert={werte.vorsorge} onAendern={(z) => aendern("vorsorge", z)} />
          )}
        </>
      }
    >
      <Wahlknoepfe name={t("neu.vermoegen.was")} wert={eintrag} onWahl={setEintrag} optionen={EINTRAEGE.map((e) => ({ wert: e, text: t(`neu.vermoegen.wahl.${e}`) }))} />
      <Textfeld name={t("neu.vermoegen.name")} wert={name} onAendern={setName} pflicht hoechstens={60} platzhalter={t(`neu.vermoegen.beispiel.${eintrag}`)} />
      <Betragsfeld name={t(`neu.vermoegen.wert.${eintrag}`)} cent={cent} onAendern={setCent} pflicht hinweis={art === "versicherung" ? t("neu.vermoegen.auszahlung") : undefined} />
    </Formular>
  );
}
