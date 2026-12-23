// Analyse, Ausblick: womit der Monat voraussichtlich endet, und wie viel Geld in den nächsten
// Wochen da ist. Alles hier ist geschätzt und sieht so aus: Säulen als Umriss, Listen gestrichelt.
//
// Das Monatsende ist dieselbe Zahl unter demselben Namen wie in der Übersicht (`monatsplan`); wie
// sie zustande kommt, steht dort. Die Wochen rechnen nicht auf sie hin: dort geht es darum, was
// übrig bleibt, hier darum, was auf dem Konto ist.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Ausblickswoche, Geldausblick } from "../../../../application";
import { geldausblick, monatsplan } from "../../../dienstzugang";
import { useDatum, useGeld } from "../../bausteine/einstellungenKontext";
import { Sachwahl } from "../bausteine/Bedienung";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Saeulen } from "../bausteine/Saeulen";
import { Betrag, GrosseZahl } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";

/** Die Wahl „alle zusammen". Nicht leer: eine leere Wahl gilt den Knöpfen als keine. */
const ALLE = "alle";

export function Ausblick() {
  const [konto, setKonto] = useState(ALLE);
  const { stand, nochmal } = useFrisch(() => geldausblick(konto === ALLE ? null : konto, heute()), konto, HAENGT_AM_GELD);
  const [konten, setKonten] = useState<Geldausblick["konten"]>([]);
  // Die Auswahl bleibt stehen, während die Wochen des anderen Kontos geholt werden.
  if (stand.wert && stand.wert.konten !== konten) setKonten(stand.wert.konten);
  return (
    <>
      <Monatsende />
      {konten.length > 1 && <Kontowahl konten={konten} wert={konto} onWahl={setKonto} />}
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(a) => <Wochen a={a} />}
      </Geladenes>
    </>
  );
}

function Kontowahl({ konten, wert, onWahl }: { konten: Geldausblick["konten"]; wert: string; onWahl: (w: string) => void }) {
  const { t } = useTranslation();
  return <Sachwahl name={t("neu.analyse.konto")} wert={wert} onWahl={onWahl} optionen={[{ wert: ALLE, text: t("neu.analyse.alleKonten") }, ...konten.map((k) => ({ wert: k.id, text: k.name }))]} />;
}

function Monatsende() {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const { stand, nochmal } = useFrisch(() => monatsplan(heute()), "monatsende", HAENGT_AM_GELD);
  return (
    <Geladenes stand={stand} onNochmal={nochmal}>
      {(p) => (
        <GrosseZahl
          ueber={t("neu.analyse.amMonatsende", { monat: monat.name(p.bis.slice(0, 7)) })}
          wert={<Betrag cent={p.uebrig.ende} />}
          unter={t("neu.analyse.davonGebucht", { betrag: geld.formatMitSymbol(p.uebrig.gebucht) })}
        />
      )}
    </Geladenes>
  );
}

function Wochen({ a }: { a: Geldausblick }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const datum = useDatum();
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  if (a.wochen.length === 0) return <Leer titel={t("neu.analyse.keinKonto")}>{t("neu.analyse.keinKontoText")}</Leer>;
  const w = a.wochen.find((x) => x.von === gewaehlt) ?? a.wochen[0];
  const name = (x: Ausblickswoche) => t("neu.analyse.woche", { von: datum.ohneJahr(x.von), bis: datum.ohneJahr(x.bis) });
  const titel = t("neu.analyse.jeWoche", { symbol: geld.symbol });
  return (
    <>
      <Block titel={titel}>
        {a.minusAb && <p className="n-falsch">{t("neu.analyse.minusAb", { datum: datum.ohneJahr(a.minusAb) })}</p>}
        <Saeulen
          name={titel}
          gewaehlt={w.von}
          onWahl={setGewaehlt}
          // Unter der Säule nur der Tag, an dem die Woche beginnt; das ganze Datum steht darunter.
          saeulen={a.wochen.map((x) => ({ id: x.von, kurz: String(Number(x.von.slice(8))), name: name(x), cent: x.ende, kommt: true }))}
        />
        <p className="n-leise">{t("neu.analyse.jeWocheText")}</p>
      </Block>
      <Block titel={name(w)}>
        <Woche w={w} />
      </Block>
    </>
  );
}

function Woche({ w }: { w: Ausblickswoche }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const datum = useDatum();
  return (
    <>
      <Liste geplant>
        <Zeile name={t("neu.analyse.anfang")} wert={<Betrag cent={w.anfang} />} />
        {w.posten.map((p, i) => (
          <Zeile
            key={i}
            name={p.bezeichnung}
            klein={p.ueberfaelligSeit ? t("neu.analyse.ueberfaellig", { datum: datum.ohneJahr(p.ueberfaelligSeit) }) : datum.ohneJahr(p.datum)}
            wert={<Betrag cent={p.betrag} vorzeichen />}
          />
        ))}
        {w.budgets !== 0 && <Zeile name={t("neu.analyse.budgets")} klein={t("neu.analyse.budgetsKlein")} wert={<Betrag cent={-w.budgets} vorzeichen />} />}
        <Zeile stark name={t("neu.analyse.ende")} wert={<Betrag cent={w.ende} />} />
      </Liste>
      {/* Zwischen Anfang und Ende kann es enger werden, als beide zeigen. */}
      {w.tiefstand < Math.min(w.anfang, w.ende) && (
        <p className={w.tiefstand < 0 ? "n-falsch" : "n-leise"}>{t("neu.analyse.tiefster", { datum: datum.ohneJahr(w.tiefstandAm), betrag: geld.formatMitSymbol(w.tiefstand) })}</p>
      )}
    </>
  );
}
