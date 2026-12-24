// Der laufende Monat der Verträge: was noch abgeht und was schon abging, je Vertrag. So steht er im
// Stand der Verträge und in dem Blatt, das die Übersicht hinter ihrer Zeile „Verträge" öffnet.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Standposten, Vertragsstand } from "../../../../application";
import { vertragsstand } from "../../../dienstzugang";
import { Blatt } from "../bausteine/Blatt";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Block, Liste } from "../bausteine/Liste";
import { Betrag, Karte, Karten } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";
import { Postenzeile, useTag, type VertragAngabe } from "./teile";
import { VertragBlatt } from "./VertragBlatt";

export function VertragsmonatBlatt({ onSchliessen }: { onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => vertragsstand(heute()), "stand", HAENGT_AM_GELD);
  const [offen, setOffen] = useState<VertragAngabe | null>(null);
  return (
    <Blatt titel={t("neu.bereich.vertraege")} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(s) => <Vertragsmonat s={s} onOeffnen={setOffen} />}
      </Geladenes>
      {offen && <VertragBlatt vertrag={offen} onSchliessen={() => setOffen(null)} />}
    </Blatt>
  );
}

export function Vertragsmonat({ s, onOeffnen }: { s: Vertragsstand; onOeffnen: (v: VertragAngabe) => void }) {
  const { t } = useTranslation();
  const tag = useTag();
  const monat = useMonat().name(heute().slice(0, 7));
  const zeile = (p: Standposten) => (
    <Postenzeile
      key={p.id}
      p={p}
      dazu={p.zuletzt ? t("neu.vertraege.zuletzt", { datum: tag(p.zuletzt) }) : p.wieder ? t("neu.vertraege.wieder", { datum: tag(p.wieder) }) : undefined}
      onKlick={() => onOeffnen({ id: p.vertragId, name: p.name })}
    />
  );
  return (
    <>
      <Karten>
        <Karte name={t("neu.vertraege.nochOffen")} wert={<Betrag cent={s.offen} />} />
        <Karte name={t("neu.vertraege.abgegangen")} wert={<Betrag cent={s.abgegangen} />} />
      </Karten>
      <Block titel={t("neu.vertraege.offenIm", { monat })}>
        <Liste geplant leer={t("neu.vertraege.nichtsOffen")}>
          {s.offene.map(zeile)}
        </Liste>
      </Block>
      {s.abgegangene.length > 0 && (
        <Block titel={t("neu.vertraege.abgegangenIm", { monat })}>
          <Liste>{s.abgegangene.map(zeile)}</Liste>
        </Block>
      )}
    </>
  );
}
