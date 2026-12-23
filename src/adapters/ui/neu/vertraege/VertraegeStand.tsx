// Verträge, Stand: was diesen Monat noch abgeht und was schon abging, je Vertrag mit Turnus,
// letzter und nächster Buchung. Nur Ausgaben: Einnahmen und Umbuchungen stehen in den Details.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Abhaengigkeit, Standposten, Vertragsidee, Vertragsstand } from "../../../../application";
import { vertragsstand, vertragsvorschlagIgnorieren } from "../../../dienstzugang";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { useNachruecken } from "../bausteine/Abhakliste";
import { Aufklapper } from "../bausteine/Bedienung";
import { HAENGT_AN_ALLEM, useFrisch } from "../bausteine/frisch";
import { Knopf, Knopfreihe } from "../bausteine/Knopf";
import { Block, Liste } from "../bausteine/Liste";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { Betrag, Karte, Karten } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes, Leer } from "../bausteine/Zustaende";
import { Kuendigungsliste, Postenzeile, useTag, type VertragAngabe } from "./teile";
import { VertragBlatt } from "./VertragBlatt";
import { VertragNeu } from "./VertragNeu";

/** Dazu die Einstellungen: dort steht, welcher Vorschlag abgelehnt ist. */
const HAENGT_AN: Abhaengigkeit = { ...HAENGT_AN_ALLEM, bereiche: [...(HAENGT_AN_ALLEM.bereiche ?? []), "einstellungen"] };

/** Mehr Vorschläge auf einmal wären eine Liste, die abzuarbeiten ist. */
const IDEEN = 2;

export function VertraegeStand() {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => vertragsstand(heute()), "stand", HAENGT_AN);
  const [offen, setOffen] = useState<VertragAngabe | null>(null);
  const [neu, setNeu] = useState<{ idee?: Vertragsidee } | null>(null);
  return (
    <>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(s) => (
          <>
            {s.leer ? <Leer titel={t("neu.vertraege.leer")}>{t("neu.vertraege.leerText")}</Leer> : <Monat s={s} onOeffnen={setOffen} />}
            <Ideen ideen={s.ideen} onJa={(idee) => setNeu({ idee })} />
            <Knopf onKlick={() => setNeu({})}>{t("neu.vertraege.neu")}</Knopf>
          </>
        )}
      </Geladenes>
      {offen && <VertragBlatt vertrag={offen} onSchliessen={() => setOffen(null)} />}
      {neu && <VertragNeu idee={neu.idee} onSchliessen={() => setNeu(null)} />}
    </>
  );
}

function Monat({ s, onOeffnen }: { s: Vertragsstand; onOeffnen: (v: VertragAngabe) => void }) {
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
      {s.kuendigungen.length > 0 && (
        <Block titel={t("neu.bereich.aufgaben")}>
          <Kuendigungsliste kuendigungen={s.kuendigungen} onAnsehen={onOeffnen} />
        </Block>
      )}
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

function Ideen({ ideen, onJa }: { ideen: readonly Vertragsidee[]; onJa: (i: Vertragsidee) => void }) {
  const { t } = useTranslation();
  // Nach einem Nein rückt der nächste Vorschlag an dieselbe Stelle.
  const giltTipp = useNachruecken(ideen.map((i) => i.schluessel).join(" "));
  const karte = (i: Vertragsidee) => <Idee key={i.schluessel} idee={i} giltTipp={giltTipp} onJa={() => onJa(i)} />;
  const weitere = ideen.slice(IDEEN);
  return (
    <>
      {ideen.slice(0, IDEEN).map(karte)}
      {weitere.length > 0 && <Aufklapper text={t("neu.vertraege.weitereIdeen", { count: weitere.length })}>{weitere.map(karte)}</Aufklapper>}
    </>
  );
}

function Idee({ idee, giltTipp, onJa }: { idee: Vertragsidee; giltTipp: () => boolean; onJa: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const { laeuft, fehler, schreiben } = useSchreiben();
  const [abgelehnt, setAbgelehnt] = useState(false);
  const nein = async () => {
    if (!giltTipp() || abgelehnt) return;
    if (await schreiben(() => vertragsvorschlagIgnorieren(idee.schluessel))) setAbgelehnt(true);
  };
  return (
    <section className="n-vorschlag">
      <div>
        <b>{t("neu.vertraege.idee", { name: idee.name })}</b>
        <p className="n-leise">
          {t(idee.art === "einnahme" ? "neu.vertraege.ideeEinnahme" : "neu.vertraege.ideeAusgabe", {
            betrag: geld.formatMitSymbol(idee.betrag),
            turnus: t(`neu.vertraege.turnus.${idee.rhythmus}`),
            monat: monat.mitJahr(idee.seit.slice(0, 7)),
          })}
        </p>
      </div>
      <Knopfreihe>
        <Knopf gesperrt={laeuft || abgelehnt} onKlick={() => giltTipp() && onJa()}>
          {t("neu.ja")}
        </Knopf>
        <Knopf zweit amOrt gesperrt={laeuft || abgelehnt} onKlick={() => void nein()}>
          {t("neu.nein")}
        </Knopf>
      </Knopfreihe>
      <Klage fehler={fehler} />
    </section>
  );
}
