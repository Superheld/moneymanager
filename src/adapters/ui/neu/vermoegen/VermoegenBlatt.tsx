// Das Blatt eines Vermögenswerts oder einer Schuld: der letzte Betrag und von wann er ist, ein
// neuer zu einem Tag, der Verlauf und alles Eingetragene. Ein falscher Eintrag geht dort weg;
// überschrieben wird keiner (`core/vermoegen/CLAUDE.md`). Der Stift ändert das Übrige.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Vermoegensblatt } from "../../../../application";
import { restschuldEintragen, restschuldEntfernen, vermoegensblatt, wertEintragen, wertEntfernen } from "../../../dienstzugang";
import { useDatum, useGeld } from "../../bausteine/einstellungenKontext";
import { Aufklapper } from "../bausteine/Bedienung";
import { Blatt } from "../bausteine/Blatt";
import { Betragsfeld, Datumfeld, Formular } from "../bausteine/Formular";
import { useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Rueckfrage } from "../bausteine/Rueckfrage";
import { Saeulen } from "../bausteine/Saeulen";
import { Betrag, GrosseZahl } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Geladenes } from "../bausteine/Zustaende";
import { VertragBlatt } from "../vertraege/VertragBlatt";
import { alsAntwort, HAENGT_AN, type EintragAngabe } from "./teile";
import { VermoegenAendern } from "./VermoegenAendern";

type Eintrag = Vermoegensblatt["reihe"][number];

/** So viele Säulen passen mit ihrem Betrag nebeneinander. */
const SAEULEN = 6;

export function VermoegenBlatt({ eintrag, onSchliessen }: { eintrag: EintragAngabe; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => alsAntwort(vermoegensblatt(eintrag.art, eintrag.id, heute())), eintrag.id, HAENGT_AN);
  const [aendern, setAendern] = useState(false);
  const b = stand.wert?.da;
  return (
    <Blatt titel={b?.name ?? eintrag.name} stelle={eintrag.id} onSchliessen={onSchliessen} onBearbeiten={b ? () => setAendern(true) : undefined}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {({ da }) => (da ? <Inhalt b={da} /> : <p>{t("neu.vermoegen.gibtEsNicht")}</p>)}
      </Geladenes>
      {aendern && b && <VermoegenAendern b={b} onSchliessen={() => setAendern(false)} onEntfernt={onSchliessen} />}
    </Blatt>
  );
}

function Inhalt({ b }: { b: Vermoegensblatt }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const [neu, setNeu] = useState(false);
  const [falsch, setFalsch] = useState<Eintrag | null>(null);
  const [vertrag, setVertrag] = useState(false);
  const aktuell = b.reihe[0];
  const am = aktuell && t(`neu.vermoegen.am.${b.eintrag}`, { datum: datum.mitJahr(aktuell.stichtag) });
  return (
    <>
      <GrosseZahl
        wert={aktuell ? <Betrag cent={aktuell.betrag} /> : t("neu.vermoegen.keinWert")}
        unter={[am, !b.gefuehrt && t(`neu.vermoegen.weg.${b.eintrag}`)].filter(Boolean).join(", ")}
      />
      <Liste>
        <Zeile name={t("neu.vermoegen.art")} wert={t(`neu.vermoegen.arten.${b.eintrag}.${b.art}`)} />
        {b.eintrag === "vermoegenswert" && b.vorsorge !== undefined && <Zeile name={t("neu.vermoegen.vorsorge")} wert={t(b.vorsorge ? "neu.vermoegen.ja" : "neu.vermoegen.nein")} />}
        {b.eintrag === "schuld" && b.wofuer && <Zeile name={t("neu.vermoegen.wofuer")} wert={b.wofuer.name} />}
        {b.eintrag === "schuld" && b.vertrag && <Zeile name={t("neu.vermoegen.vertrag")} wert={b.vertrag.name} onKlick={() => setVertrag(true)} />}
        {b.eintrag === "schuld" && b.tilgungImMonat !== undefined && <Zeile name={t("neu.vermoegen.tilgung")} wert={<Betrag cent={b.tilgungImMonat} />} />}
      </Liste>
      <Knopf onKlick={() => setNeu(true)}>{t(`neu.vermoegen.neuerWert.${b.eintrag}`)}</Knopf>
      <Verlauf b={b} />
      {b.reihe.length > 0 && (
        <Aufklapper text={t("neu.vermoegen.eingetragen")}>
          <Liste>
            {b.reihe.map((e) => (
              <Zeile key={e.stichtag} name={datum.mitJahr(e.stichtag)} wert={<Betrag cent={e.betrag} />} weiter={t("neu.entfernen")} onKlick={() => setFalsch(e)} />
            ))}
          </Liste>
        </Aufklapper>
      )}
      {neu && <NeuerWert b={b} onSchliessen={() => setNeu(false)} />}
      {falsch && <Entfernen b={b} weg={falsch} onSchliessen={() => setFalsch(null)} />}
      {vertrag && b.eintrag === "schuld" && b.vertrag && <VertragBlatt vertrag={b.vertrag} onSchliessen={() => setVertrag(false)} />}
    </>
  );
}

/** Die letzten Einträge, jeder an seinem Tag: dazwischen hat niemand etwas gesagt. */
function Verlauf({ b }: { b: Vermoegensblatt }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const datum = useDatum();
  const monat = useMonat();
  // Eine Säule allein vergleicht nichts.
  if (b.reihe.length < 2) return null;
  const titel = t(`neu.vermoegen.verlaufWerte.${b.eintrag}`, { symbol: geld.symbol });
  return (
    <Block titel={titel}>
      <Saeulen
        name={titel}
        saeulen={b.reihe
          .slice(0, SAEULEN)
          .reverse()
          .map((e) => ({ id: e.stichtag, kurz: `${monat.kurz(e.stichtag.slice(0, 7))} ${e.stichtag.slice(2, 4)}`, name: datum.mitJahr(e.stichtag), cent: e.betrag }))}
      />
    </Block>
  );
}

function NeuerWert({ b, onSchliessen }: { b: Vermoegensblatt; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const [cent, setCent] = useState<number | null>(null);
  const [tag, setTag] = useState(heute);
  const speichern = async () => {
    if (cent === null) return t("neu.keinBetrag");
    if (!tag) return t("neu.vermoegen.tagFehlt");
    await (b.eintrag === "schuld" ? restschuldEintragen : wertEintragen)(b.id, { stichtag: tag, betrag: cent }, heute());
    onSchliessen();
  };
  return (
    <Blatt titel={t(`neu.vermoegen.neuerWert.${b.eintrag}`)} onSchliessen={onSchliessen}>
      <Formular
        satz={tag ? t("neu.vermoegen.vomTag", { datum: datum.mitJahr(tag) }) : t("neu.vermoegen.tagFehlt")}
        annahmen={<Datumfeld name={t("neu.vermoegen.tag")} wert={tag} onAendern={setTag} />}
        onSpeichern={speichern}
      >
        <Betragsfeld name={t(`neu.vermoegen.wert.${b.eintrag}`)} cent={cent} onAendern={setCent} pflicht hinweis={b.art === "versicherung" ? t("neu.vermoegen.auszahlung") : undefined} />
      </Formular>
    </Blatt>
  );
}

function Entfernen({ b, weg, onSchliessen }: { b: Vermoegensblatt; weg: Eintrag; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const datum = useDatum();
  const davor = b.reihe[1];
  const folge =
    weg.stichtag !== b.reihe[0]?.stichtag
      ? t("neu.vermoegen.folge.bleibt")
      : davor
        ? t("neu.vermoegen.folge.davor", { datum: datum.mitJahr(davor.stichtag), betrag: geld.formatMitSymbol(davor.betrag) })
        : t("neu.vermoegen.folge.keiner");
  return (
    <Rueckfrage
      titel={t("neu.vermoegen.falsch", { datum: datum.mitJahr(weg.stichtag) })}
      knopf={t("neu.entfernen")}
      onTun={() => (b.eintrag === "schuld" ? restschuldEntfernen : wertEntfernen)(b.id, weg.stichtag)}
      onFertig={onSchliessen}
      onSchliessen={onSchliessen}
    >
      <p>{folge}</p>
    </Rueckfrage>
  );
}
