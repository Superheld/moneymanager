// Analyse, Verlauf: was die abgeschlossenen Monate gebracht, gekostet und übrig gelassen haben.
// Die Säulen zeigen, was übrig blieb; antippen zeigt darunter, woraus.
//
// **„Gekostet" und nicht „ausgegeben"**: hier sind Verträge auf ihre Monate verteilt und
// Rücklagen mitgezählt, auf der Seite „Ausgaben" steht jede Zahlung in ihrem Monat. Zwei
// Rechnungen, zwei Wörter (`application/analyseseiten.ts`). Aus demselben Grund fehlt der
// laufende Monat, und der Satz am Ende sagt, wo er steht.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { VERLAUFSSPANNEN, type Ausgabenverlauf, type Verlaufsabschnitt, type Verlaufsspanne, type Verlaufswerte } from "../../../../application";
import { ausgabenverlauf } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { Wahlknoepfe } from "../bausteine/Bedienung";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Block, Liste, Zeile, type Posten } from "../bausteine/Liste";
import { Saeulen } from "../bausteine/Saeulen";
import { Betrag } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";

export function Verlauf() {
  const { t } = useTranslation();
  const [spanne, setSpanne] = useState<Verlaufsspanne>("6");
  const { stand, nochmal } = useFrisch(() => ausgabenverlauf(spanne, heute()), spanne, HAENGT_AM_GELD);
  if (stand.wert?.monate === 0) return <Leer titel={t("neu.analyse.nochKeinMonat")}>{t("neu.analyse.nochKeinMonatText")}</Leer>;
  return (
    <>
      <Wahlknoepfe name={t("neu.analyse.zeitraum")} wert={spanne} onWahl={setSpanne} optionen={VERLAUFSSPANNEN.map((s) => ({ wert: s, text: t(`neu.analyse.spanne.${s}`) }))} />
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(v) => <Monate key={v.spanne} v={v} />}
      </Geladenes>
    </>
  );
}

function Monate({ v }: { v: Ausgabenverlauf }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  const jetzt = v.abschnitte.find((a) => a.id === gewaehlt) ?? v.abschnitte[v.abschnitte.length - 1];
  const zwoelf = v.abschnitte.length > 6;
  const jahre = v.spanne === "jahre";
  const ganz = (a: Verlaufsabschnitt) => a.von.endsWith("-01") && a.bis.endsWith("-12");
  // Ein angefangenes Jahr sagt, von wann bis wann: seine Summe ist sonst nicht zu vergleichen.
  const name = (a: Verlaufsabschnitt) => (!jahre ? monat.mitJahr(a.id) : ganz(a) ? a.id : t("neu.analyse.teil", { jahr: a.id, von: monat.name(a.von), bis: monat.name(a.bis) }));
  const titel = t("neu.analyse.uebrig", { symbol: geld.symbol });
  return (
    <>
      <Block titel={titel}>
        <Saeulen
          name={titel}
          gewaehlt={jetzt.id}
          onWahl={setGewaehlt}
          saeulen={v.abschnitte.map((a) => ({ id: a.id, kurz: jahre ? a.id : zwoelf ? monat.kurz(a.id).slice(0, 1) : monat.kurz(a.id), name: name(a), cent: a.uebrig }))}
        />
      </Block>
      <Block titel={name(jetzt)}>
        <Werte
          w={jetzt}
          posten={jetzt.kosten.map((k) => ({ id: k.art, name: t(k.mitTilgung ? "neu.analyse.art.vertraegeMitTilgung" : `neu.analyse.art.${k.art}`), wert: <Betrag cent={k.betrag} /> }))}
        />
      </Block>
      {v.monate > 1 && (
        <Block titel={t("neu.analyse.jeMonat", { count: v.monate })}>
          <Werte w={v.schnitt} />
        </Block>
      )}
      <p className="n-leise">{t("neu.analyse.gekostetText")}</p>
      {v.ratenFehlen && <p className="n-leise">{t("neu.analyse.ratenFehlen")}</p>}
    </>
  );
}

function Werte({ w, posten }: { w: Verlaufswerte; posten?: readonly Posten[] }) {
  const { t } = useTranslation();
  return (
    <Liste>
      <Zeile name={t("neu.analyse.eingenommen")} wert={<Betrag cent={w.eingenommen} />} />
      <Zeile name={t("neu.analyse.gekostet")} wert={<Betrag cent={w.gekostet} />} posten={posten} />
      <Zeile stark name={t("neu.analyse.uebrigName")} wert={<Betrag cent={w.uebrig} />} />
    </Liste>
  );
}
