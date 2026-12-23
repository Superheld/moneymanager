// Das Blatt einer Kategorie: der gezeigte Monat gegen die davor, was darunter liegt und die
// Buchungen. Eine Unterkategorie öffnet dasselbe Blatt darüber.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AUSGABENSEITE_HOECHSTENS, betrifft, type Ausgabenblatt, type Kurzzeile } from "../../../../application";
import { ausgabenblatt } from "../../../dienstzugang";
import { useAenderung } from "../../bausteine/aenderungen";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { useSeitenweise } from "../../bausteine/useSeitenweise";
import { Blatt } from "../bausteine/Blatt";
import { BuchungBlatt, type Buchungswahl } from "../bausteine/BuchungBlatt";
import { Buchungszeile } from "../bausteine/Buchungszeile";
import { HAENGT_AN_ALLEM, inSeiten } from "../bausteine/frisch";
import { Block, Liste } from "../bausteine/Liste";
import { Saeulen } from "../bausteine/Saeulen";
import { WeitereZeilen } from "../bausteine/WeitereZeilen";
import { heute, useMonat } from "../bausteine/zeit";
import { Fehlgeschlagen, Laedt } from "../bausteine/Zustaende";
import { Ausgabenkopf, Ausgabenzeilen, useStrichtext } from "./teile";

/** Welche Kategorie (`null`: ohne); der Name steht schon da, bevor sie geladen ist. */
export interface Kategorieangabe {
  readonly id: string | null;
  readonly name: string;
}

interface Seite {
  readonly treffer: number;
  readonly zeilen: readonly Kurzzeile[];
  /** `null` heisst „gibt es nicht mehr" und ist eine Antwort, kein Fehler. */
  readonly blatt: Ausgabenblatt | null;
}

export function KategorieBlatt({ kategorie, monat, onSchliessen }: { kategorie: Kategorieangabe; monat: string; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const holen = async (seite: { ab: number; anzahl: number }): Promise<Seite> => {
    const blatt = await ausgabenblatt(kategorie.id, monat, seite, heute());
    return { treffer: blatt?.treffer ?? 0, zeilen: blatt?.zeilen ?? [], blatt };
  };
  const stelle = `${kategorie.id ?? ""} ${monat}`;
  const liste = useSeitenweise<Kurzzeile, Seite>((seite) => inSeiten(holen, seite, AUSGABENSEITE_HOECHSTENS), {
    schluessel: stelle,
    filter: [],
    anzahl: AUSGABENSEITE_HOECHSTENS,
    zeilenId: (z) => z.id,
  });
  useAenderung((m) => {
    if (betrifft(m, HAENGT_AN_ALLEM)) void liste.neuLaden();
  });
  const [buchung, setBuchung] = useState<Buchungswahl | null>(null);
  const [unter, setUnter] = useState<Kategorieangabe | null>(null);
  const s = liste.stand;
  return (
    <Blatt titel={s?.blatt?.name || kategorie.name} stelle={stelle} onSchliessen={onSchliessen}>
      {!s ? (
        liste.laedt ? (
          <Laedt />
        ) : (
          <Fehlgeschlagen onNochmal={() => void liste.neuLaden()} />
        )
      ) : !s.blatt ? (
        <p>{t("neu.analyse.blatt.weg")}</p>
      ) : (
        <>
          <Inhalt b={s.blatt} zeilen={s.zeilen} onUnter={setUnter} onBuchung={setBuchung} />
          <WeitereZeilen geladen={s.zeilen.length} treffer={s.treffer} laedt={liste.laedt} onLaden={liste.weitereLaden} />
        </>
      )}
      {unter && <KategorieBlatt kategorie={unter} monat={monat} onSchliessen={() => setUnter(null)} />}
      {buchung && <BuchungBlatt buchung={buchung} onSchliessen={() => setBuchung(null)} />}
    </Blatt>
  );
}

function Inhalt({ b, zeilen, onUnter, onBuchung }: { b: Ausgabenblatt; zeilen: readonly Kurzzeile[]; onUnter: (k: Kategorieangabe) => void; onBuchung: (z: Buchungswahl) => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  const strich = useStrichtext();
  const titel = t("neu.analyse.blatt.verlauf", { symbol: geld.symbol });
  return (
    <>
      <Ausgabenkopf v={b} rahmen={b} mitMonat />
      {b.verlauf.length > 1 && (
        <Block titel={titel}>
          <Saeulen name={titel} saeulen={b.verlauf.map((m) => ({ id: m.monat, kurz: monat.kurz(m.monat), name: monat.mitJahr(m.monat), cent: m.betrag }))} />
        </Block>
      )}
      {b.unter.length > 0 && (
        <Block titel={t("neu.analyse.blatt.davon")}>
          <Ausgabenzeilen zeilen={b.unter} rahmen={b} onOeffnen={onUnter} />
          <p className="n-leise">{strich(b)}</p>
        </Block>
      )}
      <Block titel={t("neu.analyse.blatt.buchungen", { monat: monat.mitJahr(b.monat) })}>
        <Liste leer={t("neu.analyse.blatt.keineBuchungen")}>
          {zeilen.map((z) => (
            <Buchungszeile key={z.id} zeile={z} onKlick={() => onBuchung({ id: z.id, name: z.name })} />
          ))}
        </Liste>
      </Block>
    </>
  );
}
