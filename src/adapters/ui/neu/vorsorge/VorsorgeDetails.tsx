// Vorsorge, Details: jeder Posten, der zählt, die Verträge, die einzahlen, und die letzten
// Monate. Was mitzählt, ändert das Blatt aus dem Vermögen: es hängt am Konto, am Depot und am
// Vermögenswert.

import { Fragment, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Vorsorgedetails } from "../../../../application";
import { vorsorgedetails } from "../../../dienstzugang";
import { useDatum, useGeld } from "../../bausteine/einstellungenKontext";
import { useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { useRahmen } from "../bausteine/rahmenKontext";
import { Saeulen } from "../bausteine/Saeulen";
import { Betrag } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { DepotBlatt } from "../vermoegen/DepotBlatt";
import { VermoegenBlatt } from "../vermoegen/VermoegenBlatt";
import { VorsorgeWahl } from "../vermoegen/VorsorgeWahl";
import { VertragBlatt } from "../vertraege/VertragBlatt";
import type { VertragAngabe } from "../vertraege/teile";
import { alsAntwort, HAENGT_AN } from "./teile";

export function VorsorgeDetails() {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => alsAntwort(vorsorgedetails(heute())), "details", HAENGT_AN);
  const [vertrag, setVertrag] = useState<VertragAngabe | null>(null);
  return (
    <>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {({ da }) => (da ? <Inhalt d={da} onVertrag={setVertrag} /> : <Leer titel={t("neu.vorsorge.leer")}>{t("neu.vorsorge.leerText")}</Leer>)}
      </Geladenes>
      {vertrag && <VertragBlatt vertrag={vertrag} onSchliessen={() => setVertrag(null)} />}
    </>
  );
}

function Inhalt({ d, onVertrag }: { d: Vorsorgedetails; onVertrag: (v: VertragAngabe) => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const datum = useDatum();
  const monat = useMonat();
  const { oeffnen } = useRahmen();
  const [offen, setOffen] = useState<Vorsorgedetails["posten"][number] | "wahl" | null>(null);
  const zu = () => setOffen(null);
  const konto = (id: string) => () => oeffnen("konten", { angabe: id });
  const verlauf = t("neu.vorsorge.verlauf", { symbol: geld.symbol });
  return (
    <>
      <Block titel={t("neu.vorsorge.angelegt")}>
        <Liste leer={t("neu.vorsorge.nichtsAngelegt")}>
          {d.posten.map((p) => (
            <Fragment key={p.art + p.id}>
              <Zeile name={p.bezeichnung} wert={<Betrag cent={p.betrag} />} onKlick={p.art === "konto" ? konto(p.id) : () => setOffen(p)} />
              {p.verrechnungskonto && (
                <Zeile
                  tiefe={1}
                  name={p.verrechnungskonto.bezeichnung}
                  wert={<Betrag cent={p.verrechnungskonto.betrag} />}
                  wertKlein={p.verrechnungskonto.zaehlt ? undefined : t("neu.vorsorge.zaehltNicht")}
                  onKlick={konto(p.verrechnungskonto.id)}
                />
              )}
            </Fragment>
          ))}
        </Liste>
        <Knopf zweit onKlick={() => setOffen("wahl")}>
          {t("neu.vorsorge.wasZaehlt")}
        </Knopf>
      </Block>
      <Block titel={t("neu.vorsorge.jeMonat")}>
        <Liste leer={t("neu.vorsorge.keineRaten")}>
          {d.raten.map((r) => (
            <Zeile
              key={r.vertragId}
              name={r.name}
              klein={r.ende && t("neu.vorsorge.endet", { datum: datum.mitJahr(r.ende) })}
              wert={<Betrag cent={r.jeMonat} />}
              onKlick={() => onVertrag({ id: r.vertragId, name: r.name })}
            />
          ))}
        </Liste>
      </Block>
      <Block titel={verlauf}>
        <Saeulen name={verlauf} saeulen={d.verlauf.map((m) => ({ id: m.monat, kurz: monat.kurz(m.monat), name: monat.mitJahr(m.monat), cent: m.angelegt }))} />
      </Block>
      {offen === "wahl" ? (
        <VorsorgeWahl onSchliessen={zu} />
      ) : offen?.art === "depot" ? (
        <DepotBlatt depot={{ id: offen.id, name: offen.bezeichnung }} onSchliessen={zu} />
      ) : (
        offen && <VermoegenBlatt eintrag={{ art: "vermoegenswert", id: offen.id, name: offen.bezeichnung }} onSchliessen={zu} />
      )}
    </>
  );
}
