// Verträge, Details: was ein Jahr kostet, Monat für Monat zum Antippen, und darunter alle
// Verträge mit Turnus, letzter und nächster Buchung, zum Filtern.
//
// Vergangene Monate zeigen, was gebucht ist, kommende, was geplant ist. Der laufende Monat trägt
// dieselbe Summe wie die beiden Karten im Stand zusammen.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Vertragsjahr, Vertragskurz } from "../../../../application";
import { vertragsjahr, vertragsmonat, vertragsuebersicht } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { Aufklapper, Blaettern, Wahlknoepfe } from "../bausteine/Bedienung";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Saeulen } from "../bausteine/Saeulen";
import { Betrag, Karte, Karten } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { Postenzeile, useTag, useWann, type VertragAngabe } from "./teile";
import { VertragBlatt } from "./VertragBlatt";

export function VertraegeDetails() {
  const { t } = useTranslation();
  const [offen, setOffen] = useState<VertragAngabe | null>(null);
  const { stand, nochmal } = useFrisch(() => vertragsuebersicht(heute()), "alle", HAENGT_AM_GELD);
  return (
    <>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(alle) =>
          alle.length === 0 ? (
            <Leer titel={t("neu.vertraege.leer")}>{t("neu.vertraege.leerText")}</Leer>
          ) : (
            <>
              <Jahr onOeffnen={setOffen} />
              <Alle alle={alle} onOeffnen={setOffen} />
            </>
          )
        }
      </Geladenes>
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
          {(posten) => (
            <Liste leer={t("neu.vertraege.monatNichts")}>
              {posten.map((p) => (
                <Postenzeile key={p.id} p={p} onKlick={() => onOeffnen({ id: p.vertragId, name: p.name })} />
              ))}
            </Liste>
          )}
        </Geladenes>
      </Block>
    </>
  );
}

const FILTER = {
  alle: () => true,
  monatlich: (v: Vertragskurz) => v.rhythmus === "monatlich",
  seltener: (v: Vertragskurz) => v.rhythmus !== undefined && v.rhythmus !== "monatlich",
  kuendbar: (v: Vertragskurz) => !!v.kuendbar,
  einnahme: (v: Vertragskurz) => v.art === "einnahme",
  umbuchung: (v: Vertragskurz) => v.art === "umbuchung",
} as const;
type Filter = keyof typeof FILTER;

function Alle({ alle, onOeffnen }: { alle: readonly Vertragskurz[]; onOeffnen: (v: VertragAngabe) => void }) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<Filter>("alle");
  const laufend = alle.filter((v) => !v.beendet);
  const beendet = alle.filter((v) => v.beendet);
  // Ein Filter ohne Treffer ist ein Knopf ins Leere; der gewählte bleibt trotzdem stehen.
  const wahl = (Object.keys(FILTER) as Filter[]).filter((f) => f === filter || laufend.some(FILTER[f]));
  const zeile = (v: Vertragskurz) => <Vertragszeile key={v.id} v={v} onKlick={() => onOeffnen(v)} />;
  return (
    <Block titel={t("neu.vertraege.alle")}>
      <Wahlknoepfe name={t("neu.vertraege.filtern")} wert={filter} onWahl={setFilter} optionen={wahl.map((f) => ({ wert: f, text: t(`neu.vertraege.filter.${f}`) }))} />
      <Liste>{laufend.filter(FILTER[filter]).map(zeile)}</Liste>
      {beendet.length > 0 && (
        <Aufklapper text={t("neu.vertraege.beendete", { count: beendet.length })}>
          <Liste>{beendet.map(zeile)}</Liste>
        </Aufklapper>
      )}
    </Block>
  );
}

function Vertragszeile({ v, onKlick }: { v: Vertragskurz; onKlick: () => void }) {
  const { t } = useTranslation();
  const tag = useTag();
  const wann = useWann();
  const klein = [
    v.nach !== undefined && t("neu.vertraege.nach", { konto: v.nach }),
    v.betrag === undefined ? t("neu.vertraege.ohneBetrag") : v.ohneKonto && t("neu.vertraege.ohneKonto"),
    v.naechste && wann(v.naechste),
    v.letzte && t("neu.vertraege.zuletzt", { datum: tag(v.letzte) }),
    v.ende && t(v.beendet ? "neu.vertraege.endete" : "neu.vertraege.endet", { datum: tag(v.ende) }),
  ].filter(Boolean);
  return (
    <Zeile
      name={v.name}
      klein={klein.join(", ")}
      wert={v.betrag !== undefined && <Betrag cent={Math.abs(v.betrag)} vorzeichen={v.art === "einnahme"} />}
      wertKlein={v.rhythmus && t(`neu.vertraege.turnus.${v.rhythmus}`)}
      onKlick={onKlick}
    />
  );
}
