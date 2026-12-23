// Das Blatt einer Rücklage: was da ist und was noch fehlt, was hier zu entscheiden ist, ihre
// Buchungen und wie es in den Monaten davor war. Der Stift ändert sie.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { betrifft, RUECKLAGENSEITE_HOECHSTENS, type Kurzzeile, type Ruecklageblatt } from "../../../../application";
import { ruecklageblatt } from "../../../dienstzugang";
import { useAenderung } from "../../bausteine/aenderungen";
import { useDatum, useGeld } from "../../bausteine/einstellungenKontext";
import { useSeitenweise } from "../../bausteine/useSeitenweise";
import { Abhakliste } from "../bausteine/Abhakliste";
import { Aufklapper } from "../bausteine/Bedienung";
import { Blatt } from "../bausteine/Blatt";
import { BuchungBlatt, type Buchungswahl } from "../bausteine/BuchungBlatt";
import { Buchungszeile, useBuchungsname } from "../bausteine/Buchungszeile";
import { HAENGT_AN_ALLEM, inSeiten } from "../bausteine/frisch";
import { Balken, Block, Liste, Zeile } from "../bausteine/Liste";
import { Saeulen } from "../bausteine/Saeulen";
import { WeitereZeilen } from "../bausteine/WeitereZeilen";
import { Betrag, GrosseZahl } from "../bausteine/Zahlen";
import { heute, useMonat } from "../bausteine/zeit";
import { Fehlgeschlagen, Laedt } from "../bausteine/Zustaende";
import { RuecklageAendern } from "./RuecklageAendern";
import { alsSatz } from "./teile";
import { WartendeBuchungen } from "./Wartende";
import { Zuordnen } from "./Zuordnen";

/** Welche Rücklage; der Name steht schon da, bevor sie geladen ist. */
export interface RuecklageAngabe {
  readonly id: string;
  readonly name: string;
}

/** Das Blatt als Liste, die seitenweise wächst: geblättert wird in den übrigen Buchungen. */
interface Seite {
  readonly treffer: number;
  readonly zeilen: readonly Kurzzeile[];
  /** `null` heisst „gibt es nicht mehr" und ist eine Antwort, kein Fehler. */
  readonly blatt: Ruecklageblatt | null;
}

export function RuecklageBlatt({ ruecklage, onSchliessen }: { ruecklage: RuecklageAngabe; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const holen = async (seite: { ab: number; anzahl: number }): Promise<Seite> => {
    const blatt = await ruecklageblatt(ruecklage.id, seite, heute());
    return { treffer: blatt?.uebrige.treffer ?? 0, zeilen: blatt?.uebrige.zeilen ?? [], blatt };
  };
  const liste = useSeitenweise<Kurzzeile, Seite>((seite) => inSeiten(holen, seite, RUECKLAGENSEITE_HOECHSTENS), {
    schluessel: ruecklage.id,
    filter: [],
    anzahl: RUECKLAGENSEITE_HOECHSTENS,
    zeilenId: (z) => z.id,
  });
  useAenderung((m) => {
    if (betrifft(m, HAENGT_AN_ALLEM)) void liste.neuLaden();
  });
  const [buchung, setBuchung] = useState<Buchungswahl | null>(null);
  const [aendern, setAendern] = useState(false);
  const s = liste.stand;
  const b = s?.blatt;
  return (
    <Blatt titel={b?.name ?? ruecklage.name} stelle={ruecklage.id} onSchliessen={onSchliessen} onBearbeiten={b ? () => setAendern(true) : undefined}>
      {!s ? (
        liste.laedt ? (
          <Laedt />
        ) : (
          <Fehlgeschlagen onNochmal={() => void liste.neuLaden()} />
        )
      ) : !b ? (
        <p>{t("neu.ruecklagen.weg")}</p>
      ) : (
        <>
          <Kopf b={b} onOeffnen={setBuchung} />
          <WartendeBuchungen wartend={b.wartend} mitTitel />
          <Buchungen b={b} zeilen={s.zeilen} onOeffnen={setBuchung} />
          <WeitereZeilen geladen={s.zeilen.length} treffer={s.treffer} laedt={liste.laedt} onLaden={liste.weitereLaden} />
          <Verlauf b={b} />
        </>
      )}
      {buchung && <BuchungBlatt buchung={buchung} onSchliessen={() => setBuchung(null)} />}
      {aendern && b && <RuecklageAendern b={b} onSchliessen={() => setAendern(false)} onEntfernt={onSchliessen} />}
    </Blatt>
  );
}

function Kopf({ b, onOeffnen }: { b: Ruecklageblatt; onOeffnen: (z: Buchungswahl) => void }) {
  const { t } = useTranslation();
  const benannt = useBuchungsname();
  const geld = useGeld();
  const monat = useMonat();
  const datum = useDatum();
  const { ziel, wertverlust: w } = b;
  const angaben = {
    ziel: geld.formatMitSymbol(ziel?.betrag ?? 0),
    zurueckgelegt: geld.formatMitSymbol(b.zurueckgelegt),
    ausgegeben: geld.formatMitSymbol(b.ausgegeben),
    monat: b.beginnt ? monat.mitJahr(b.beginnt) : "",
  };
  // Ohne Ausgaben ist der Stand das Zurückgelegte; danach sind es zwei Zahlen.
  const satz = b.beginnt ? "beginnt" : b.imMinus > 0 ? "imMinus" : b.ausgegeben > 0 ? "nochDa" : "zurueckgelegt";
  return (
    <>
      <GrosseZahl
        wert={<Betrag cent={b.beginnt ? (ziel?.betrag ?? b.jeMonat) : b.imMinus > 0 ? b.imMinus : b.stand} />}
        unter={t(`neu.ruecklagen.blatt.${satz}${ziel ? "Ziel" : ""}`, angaben)}
      />
      {ziel && !b.beginnt && <Balken name={t("neu.ruecklagen.blatt.balken")} anteil={b.zurueckgelegt / ziel.betrag} />}
      <Liste>
        {ziel && ziel.fehlt > 0 && <Zeile name={t("neu.ruecklagen.blatt.fehlt")} wert={<Betrag cent={ziel.fehlt} />} />}
        {ziel && <Zeile name={t(ziel.erreichtIm ? "neu.ruecklagen.blatt.geschafft" : "neu.ruecklagen.erreicht")} wert={ziel.erreichtIm && monat.mitJahr(ziel.erreichtIm)} />}
        {b.jeMonat > 0 && !(b.beginnt && !ziel) && <Zeile name={t("neu.ruecklagen.jeMonat")} wert={<Betrag cent={b.jeMonat} />} />}
        <Zeile
          name={t("neu.ruecklagen.blatt.liegtAuf")}
          klein={b.nurDa !== undefined && t("neu.ruecklagen.blatt.nurDa", { betrag: geld.formatMitSymbol(b.nurDa) })}
          wert={b.konto ?? t("neu.ruecklagen.keinKonto")}
        />
        {b.kategorie && <Zeile name={t("neu.ruecklagen.kategorie")} wert={b.kategorie} />}
        {w && <Zeile name={t("neu.ruecklagen.blatt.wert", { datum: datum.mitJahr(w.am) })} wert={<Betrag cent={w.wert} />} />}
        {w?.buchung && <Zeile name={t("neu.ruecklagen.blatt.kauf")} wert={benannt(w.buchung.name)} onKlick={() => onOeffnen(w.buchung!)} />}
        {w && <Zeile name={t("neu.ruecklagen.blatt.haelt")} wert={t("neu.ruecklagen.blatt.monate", { count: w.haelt })} />}
        {w && <Zeile name={t("neu.ruecklagen.blatt.wertverlust")} wert={<Betrag cent={w.bisHeute} />} />}
        {w && <Zeile name={t("neu.ruecklagen.blatt.verkauf")} wert={<Betrag cent={w.verkauf} />} />}
      </Liste>
    </>
  );
}

function Buchungen({ b, zeilen, onOeffnen }: { b: Ruecklageblatt; zeilen: readonly Kurzzeile[]; onOeffnen: (z: Buchungswahl) => void }) {
  const { t } = useTranslation();
  const monat = useMonat();
  const oeffnen = (z: Kurzzeile) => onOeffnen({ id: z.id, name: z.name });
  const sparziel = b.art === "ziel" || b.art === "frei";
  // Bei den anderen ist es der Normalfall, dass keine da ist: ein leerer Block sagte nur das.
  if (!sparziel && zeilen.length + b.ansehen.treffer === 0) return null;
  return (
    <>
      {b.ansehen.treffer > 0 && (
        <Block titel={t("neu.ruecklagen.blatt.ansehen", { count: b.ansehen.treffer })}>
          <Abhakliste zeilen={b.ansehen.zeilen} treffer={b.ansehen.treffer} onAnsehen={oeffnen} />
        </Block>
      )}
      {(zeilen.length > 0 || b.ansehen.treffer === 0) && (
        <Block titel={t("neu.ruecklagen.blatt.buchungen", { monat: monat.mitJahr(b.beginn) })}>
          <Liste leer={t("neu.ruecklagen.blatt.keineBuchungen")}>
            {zeilen.map((z) => (
              <Buchungszeile key={z.id} zeile={z} mitJahr onKlick={() => oeffnen(z)} />
            ))}
          </Liste>
        </Block>
      )}
      {sparziel && (
        <Aufklapper text={t("neu.ruecklagen.blatt.zuordnen")}>
          <Zuordnen ruecklageId={b.id} />
        </Aufklapper>
      )}
    </>
  );
}

function Verlauf({ b }: { b: Ruecklageblatt }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  if (b.verlauf.length === 0) return null;
  const titel = t("neu.ruecklagen.blatt.verlauf", { symbol: geld.symbol });
  const wort = (schluessel: string, cent: number) => t(`neu.ruecklagen.blatt.${schluessel}`, { betrag: geld.formatMitSymbol(cent) });
  return (
    <Block titel={titel}>
      <Saeulen name={titel} saeulen={b.verlauf.map((m) => ({ id: m.monat, kurz: monat.kurz(m.monat), name: monat.mitJahr(m.monat), cent: m.danach }))} />
      <Aufklapper text={t("neu.ruecklagen.blatt.zustande")}>
        <Liste>
          {[...b.verlauf].reverse().map((m) => (
            <Zeile
              key={m.monat}
              name={monat.mitJahr(m.monat)}
              klein={alsSatz([
                m.schonDa && wort("schonDa", m.schonDa),
                wort("dazu", m.dazu),
                m.ausgegeben > 0 ? wort("ausgegeben", m.ausgegeben) : m.ausgegeben < 0 && wort("kamZurueck", -m.ausgegeben),
                m.abgeschlossen ? wort(m.abgeschlossen > 0 ? "abgeschlossen" : "abgeschlossenMinus", Math.abs(m.abgeschlossen)) : undefined,
              ])}
              wert={m.danach < 0 ? <span className="n-falsch"><Betrag cent={m.danach} /></span> : <Betrag cent={m.danach} />}
            />
          ))}
        </Liste>
      </Aufklapper>
    </Block>
  );
}
