// Verträge, Details: was ein Jahr kostet, Monat für Monat zum Antippen, darunter der gewählte Monat:
// was noch abgeht und was schon abging.
//
// Vergangene Monate zeigen, was gebucht ist, kommende, was geplant ist. Der laufende Monat trägt
// dieselbe Summe wie die beiden Karten im Stand zusammen.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Vertragsjahr, Vertragsposten } from "../../../../application";
import { vertragsjahr, vertragsmonat } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { Blaettern } from "../bausteine/Bedienung";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Block, Liste } from "../bausteine/Liste";
import { Saeulen } from "../bausteine/Saeulen";
import { Betrag, Karte, Karten } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";
import { Postenzeile, type VertragAngabe } from "./teile";
import { VertragBlatt } from "./VertragBlatt";

export function VertraegeDetails() {
  const [offen, setOffen] = useState<VertragAngabe | null>(null);
  return (
    <>
      <Jahr onOeffnen={setOffen} />
      {offen && <VertragBlatt vertrag={offen} onSchliessen={() => setOffen(null)} />}
    </>
  );
}

function Jahr({ onOeffnen }: { onOeffnen: (v: VertragAngabe) => void }) {
  const { t } = useTranslation();
  const dieser = heute().slice(0, 7);
  const dieses = Number(dieser.slice(0, 4));
  const [monat, setMonat] = useState(dieser);
  const jahr = Number(monat.slice(0, 4));
  const { stand, nochmal } = useFrisch(() => vertragsjahr(jahr, heute()), String(jahr), HAENGT_AM_GELD);
  const j = stand.wert;
  const zu = (n: number) => setMonat(n === dieses ? dieser : `${n}-01`);
  return (
    <>
      <Blaettern
        text={t("neu.vertraege.jahr", { jahr })}
        // Solange ein Jahr geholt wird, geht nur der Weg zurück ins laufende.
        onZurueck={j?.davor || jahr > dieses ? () => zu(jahr - 1) : undefined}
        onWeiter={j?.danach || jahr < dieses ? () => zu(jahr + 1) : undefined}
      />
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(x) => <Monate j={x} monat={monat} onMonat={setMonat} onOeffnen={onOeffnen} />}
      </Geladenes>
    </>
  );
}

function Monate({ j, monat, onMonat, onOeffnen }: { j: Vertragsjahr; monat: string; onMonat: (monat: string) => void; onOeffnen: (v: VertragAngabe) => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const name = useMonat();
  const { stand, nochmal } = useFrisch(() => vertragsmonat(monat, heute()), monat, HAENGT_AM_GELD);
  const summe = j.monate.find((m) => m.monat === monat)?.summe ?? 0;
  return (
    <>
      <Karten>
        <Karte name={t("neu.vertraege.imJahr")} wert={<Betrag cent={j.summe} />} />
        <Karte name={t("neu.vertraege.imSchnitt")} wert={<Betrag cent={j.schnitt} />} />
      </Karten>
      <Saeulen
        name={t("neu.vertraege.jeMonat", { jahr: j.jahr, symbol: geld.symbol })}
        saeulen={j.monate.map((m) => ({ id: m.monat, kurz: name.name(m.monat).charAt(0), name: name.name(m.monat), cent: m.summe, kommt: m.kommt }))}
        gewaehlt={monat}
        onWahl={onMonat}
      />
      <Block titel={t("neu.vertraege.monatssumme", { monat: name.name(monat), betrag: geld.formatMitSymbol(summe) })}>
        <Geladenes stand={stand} onNochmal={nochmal}>
          {(posten) => <Zahlungen posten={posten} onOeffnen={onOeffnen} />}
        </Geladenes>
      </Block>
    </>
  );
}

/** Was noch abgeht, steht für sich, gestrichelt wie alles Geplante; danach, was abging. */
function Zahlungen({ posten, onOeffnen }: { posten: readonly Vertragsposten[]; onOeffnen: (v: VertragAngabe) => void }) {
  const { t } = useTranslation();
  const zeile = (p: Vertragsposten) => <Postenzeile key={p.id} p={p} onKlick={() => onOeffnen({ id: p.vertragId, name: p.name })} />;
  const offene = posten.filter((p) => p.offen);
  const abgegangene = posten.filter((p) => !p.offen);
  if (offene.length === 0) return <Liste leer={t("neu.vertraege.monatNichts")}>{abgegangene.map(zeile)}</Liste>;
  if (abgegangene.length === 0) return <Liste geplant>{offene.map(zeile)}</Liste>;
  return (
    <>
      <h3 className="n-unter">{t("neu.vertraege.nochOffen")}</h3>
      <Liste geplant>{offene.map(zeile)}</Liste>
      <h3 className="n-unter">{t("neu.vertraege.abgegangen")}</h3>
      <Liste>{abgegangene.map(zeile)}</Liste>
    </>
  );
}
