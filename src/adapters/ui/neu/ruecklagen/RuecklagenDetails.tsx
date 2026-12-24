// Rücklagen, Details: je Art getrennt, wann es geschafft ist und was je Monat dazukommt; darunter
// alle zusammen über sechs Monate, und ob das Geld diesen Monat wirklich auf die Konten kam. Die
// letzte Säule ist der Stand von heute und damit die Summe der Listen. Am Ende, zugeklappt, was
// schon abgeschlossen ist.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Ruecklagendetails, Ruecklagenposten } from "../../../../application";
import { ruecklagendetails } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Saeulen } from "../bausteine/Saeulen";
import { Betrag } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { Geschichte } from "./Geschichte";
import { RuecklageBlatt, type RuecklageAngabe } from "./RuecklageBlatt";
import { alsSatz, Standwert } from "./teile";

export function RuecklagenDetails() {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => ruecklagendetails(heute()), "details", HAENGT_AM_GELD);
  const [offen, setOffen] = useState<RuecklageAngabe | null>(null);
  return (
    <>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(d) => (
          <>
            {d.gruppen.length === 0 ? <Leer titel={t("neu.ruecklagen.leer")}>{t("neu.ruecklagen.leerText")}</Leer> : <Inhalt d={d} onOeffnen={setOffen} />}
            <Geschichte anzahl={d.geschichte} />
          </>
        )}
      </Geladenes>
      {offen && <RuecklageBlatt ruecklage={offen} onSchliessen={() => setOffen(null)} />}
    </>
  );
}

function Inhalt({ d, onOeffnen }: { d: Ruecklagendetails; onOeffnen: (r: RuecklageAngabe) => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const zusammen = t("neu.ruecklagen.zusammen", { symbol: geld.symbol });
  return (
    <>
      {d.gruppen.map((g) => (
        <Block key={g.art} titel={t(`neu.ruecklagen.art.${g.art}`)}>
          <Liste>
            {g.ruecklagen.map((r) => (
              <Detailzeile key={r.id} r={r} onKlick={() => onOeffnen(r)} />
            ))}
          </Liste>
        </Block>
      ))}
      {d.zusammen.length > 0 && (
        <Block titel={zusammen}>
          <Saeulen name={zusammen} saeulen={d.zusammen.map((m) => ({ id: m.monat, kurz: monat.kurz(m.monat), name: monat.mitJahr(m.monat), cent: m.stand }))} />
        </Block>
      )}
      <Block titel={t("neu.ruecklagen.imMonat", { monat: monat.name(heute().slice(0, 7)) })}>
        <Liste>
          <Zeile name={t("neu.ruecklagen.vorgesehen")} wert={<Betrag cent={d.monat.vorgesehen} />} />
          <Zeile name={t("neu.ruecklagen.eingegangen")} wert={<Betrag cent={d.monat.eingegangen} />} />
        </Liste>
      </Block>
    </>
  );
}

function Detailzeile({ r, onKlick }: { r: Ruecklagenposten; onKlick: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const klein = alsSatz([
    r.jeMonat > 0 && t("neu.ruecklagen.betragJeMonat", { betrag: geld.formatMitSymbol(r.jeMonat) }),
    r.beginnt && t("neu.ruecklagen.beginnt", { monat: monat.mitJahr(r.beginnt) }),
    r.konto ? t("neu.ruecklagen.aufKonto", { konto: r.konto }) : t("neu.ruecklagen.aufKeinem"),
  ]);
  if (!r.ziel) return <Zeile name={r.name} klein={klein} wert={<Standwert r={r} />} wertKlein={r.imMinus > 0 ? t("neu.ruecklagen.imMinus") : undefined} onKlick={onKlick} />;
  return (
    <Zeile
      name={r.name}
      klein={klein}
      wert={r.ziel.erreichtIm ? monat.kurzMitJahr(r.ziel.erreichtIm) : t("neu.ruecklagen.erreicht")}
      wertKlein={r.ziel.fehlt > 0 ? t("neu.ruecklagen.fehlen", { betrag: geld.formatMitSymbol(r.ziel.fehlt) }) : undefined}
      onKlick={onKlick}
    />
  );
}
