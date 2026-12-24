// Rücklagen, Details: wie sich das Zurückgelegte über ein Jahr entwickelt, Monat für Monat zum
// Antippen, darunter der gewählte Monat: was je Rücklage dazukam und wofür sie gebraucht wurde.
//
// Eine Säule ist ein Stand am Monatsende, keine Summe des Monats; die Zeilen darunter ergeben sie.
// Die des laufenden Monats ist das „Zurückgelegt" im Stand, kommende stehen nach Plan da.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Kurzzeile, Ruecklagenjahr, Ruecklagenmonat, Ruecklagenmonatsposten } from "../../../../application";
import { ruecklagenjahr, ruecklagenmonat } from "../../../dienstzugang";
import { useDatum, useGeld } from "../../bausteine/einstellungenKontext";
import { Blaettern } from "../bausteine/Bedienung";
import { BuchungBlatt, type Buchungswahl } from "../bausteine/BuchungBlatt";
import { useBuchungsname, useKategoriewort } from "../bausteine/Buchungszeile";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Saeulen } from "../bausteine/Saeulen";
import { Betrag, Karte, Karten } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { RuecklageBlatt, type RuecklageAngabe } from "./RuecklageBlatt";
import { Standwert, useBewegung } from "./teile";

/** Was eine Zeile öffnet: das Blatt der Rücklage oder das einer ihrer Buchungen. */
interface Oeffnen {
  readonly ruecklage: (r: RuecklageAngabe) => void;
  readonly buchung: (b: Buchungswahl) => void;
}

export function RuecklagenDetails() {
  const [offen, setOffen] = useState<RuecklageAngabe | null>(null);
  const [buchung, setBuchung] = useState<Buchungswahl | null>(null);
  return (
    <>
      <Jahr oeffnen={{ ruecklage: setOffen, buchung: setBuchung }} />
      {offen && <RuecklageBlatt ruecklage={offen} onSchliessen={() => setOffen(null)} />}
      {buchung && <BuchungBlatt buchung={buchung} onSchliessen={() => setBuchung(null)} />}
    </>
  );
}

function Jahr({ oeffnen }: { oeffnen: Oeffnen }) {
  const { t } = useTranslation();
  const dieser = heute().slice(0, 7);
  const dieses = Number(dieser.slice(0, 4));
  const [monat, setMonat] = useState(dieser);
  const jahr = Number(monat.slice(0, 4));
  const { stand, nochmal } = useFrisch(() => ruecklagenjahr(jahr, heute()), String(jahr), HAENGT_AM_GELD);
  const j = stand.wert;
  const zu = (n: number) => setMonat(n === dieses ? dieser : `${n}-01`);
  if (j?.leer) return <Leer titel={t("neu.ruecklagen.leer")}>{t("neu.ruecklagen.leerText")}</Leer>;
  return (
    <>
      <Blaettern
        text={t("neu.ruecklagen.jahr.titel", { jahr })}
        // Solange ein Jahr geholt wird, geht nur der Weg zurück ins laufende.
        onZurueck={j?.davor || jahr > dieses ? () => zu(jahr - 1) : undefined}
        onWeiter={j?.danach || jahr < dieses ? () => zu(jahr + 1) : undefined}
      />
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(x) => <Monate j={x} monat={monat} onMonat={setMonat} oeffnen={oeffnen} />}
      </Geladenes>
    </>
  );
}

function Monate({ j, monat, onMonat, oeffnen }: { j: Ruecklagenjahr; monat: string; onMonat: (monat: string) => void; oeffnen: Oeffnen }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const name = useMonat();
  const { stand, nochmal } = useFrisch(() => ruecklagenmonat(monat, heute()), monat, HAENGT_AM_GELD);
  const m = j.monate.find((x) => x.monat === monat);
  const angaben = { monat: name.name(monat), betrag: geld.formatMitSymbol(m?.stand ?? 0) };
  return (
    <>
      <Karten>
        <Karte name={t(j.bisHeute ? "neu.ruecklagen.jahr.bisHeute" : "neu.ruecklagen.jahr.ganz")} wert={<Betrag cent={j.zurueckgelegt} />} />
        <Karte name={t("neu.ruecklagen.jahr.schnitt")} wert={<Betrag cent={j.schnitt} />} />
      </Karten>
      <Saeulen
        name={t("neu.ruecklagen.jahr.saeulen", { jahr: j.jahr, symbol: geld.symbol })}
        saeulen={j.monate.map((x) => ({ id: x.monat, kurz: name.name(x.monat).charAt(0), name: name.name(x.monat), cent: x.stand, kommt: x.kommt }))}
        gewaehlt={monat}
        onWahl={onMonat}
      />
      <Block titel={t(monat === heute().slice(0, 7) ? "neu.ruecklagen.monat.heute" : "neu.ruecklagen.monat.ende", angaben)}>
        <Geladenes stand={stand} onNochmal={nochmal}>
          {(x) => (
            <>
              {x.fluss && <Aussteht fluss={x.fluss} />}
              <Liste geplant={m?.kommt} leer={t("neu.ruecklagen.monat.nichts")}>
                {x.ruecklagen.flatMap((r) => [
                  <Ruecklagenzeile key={r.id} r={r} onOeffnen={oeffnen.ruecklage} />,
                  ...r.buchungen.map((b) => <Getragen key={`${r.id} ${b.id}`} b={b} onOeffnen={oeffnen.buchung} />),
                ])}
              </Liste>
            </>
          )}
        </Geladenes>
      </Block>
    </>
  );
}

/** Ob das Geld dieses Monats schon auf den Konten ist. Je Konto, nicht je Rücklage: keine Buchung sagt, für welche sie ist. */
function Aussteht({ fluss }: { fluss: NonNullable<Ruecklagenmonat["fluss"]> }) {
  const { t } = useTranslation();
  const geld = useGeld();
  if (fluss.vorgesehen === 0 && fluss.eingegangen === 0) return null;
  const fehlt = fluss.offen > 0;
  return (
    <Liste geplant={fehlt}>
      <Zeile
        name={t(fehlt ? "neu.ruecklagen.monat.stehtAus" : "neu.ruecklagen.monat.nichtsAus")}
        klein={t("neu.ruecklagen.monat.eingegangen", { eingegangen: geld.formatMitSymbol(fluss.eingegangen), vorgesehen: geld.formatMitSymbol(fluss.vorgesehen) })}
        wert={fehlt && <Betrag cent={fluss.offen} />}
      />
    </Liste>
  );
}

function Ruecklagenzeile({ r, onOeffnen }: { r: Ruecklagenmonatsposten; onOeffnen: Oeffnen["ruecklage"] }) {
  const { t } = useTranslation();
  const bewegung = useBewegung();
  return (
    <Zeile
      name={r.name}
      klein={bewegung(r)}
      wert={<Standwert r={r} />}
      wertKlein={r.imMinus > 0 && t("neu.ruecklagen.imMinus")}
      {...(r.beendet ? {} : { onKlick: () => onOeffnen({ id: r.id, name: r.name }) })}
    />
  );
}

function Getragen({ b, onOeffnen }: { b: Kurzzeile; onOeffnen: Oeffnen["buchung"] }) {
  const datum = useDatum();
  const benannt = useBuchungsname();
  const wort = useKategoriewort();
  return <Zeile tiefe={1} name={benannt(b.name)} klein={`${datum.ohneJahr(b.datum)} ${wort(b)}`} wert={<Betrag cent={b.betrag} vorzeichen />} onKlick={() => onOeffnen({ id: b.id, name: b.name })} />;
}
