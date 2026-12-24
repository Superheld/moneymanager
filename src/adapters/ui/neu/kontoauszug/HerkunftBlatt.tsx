// Woher die Buchungen eines Kontos kamen: jeder Abruf und jede Datei, der jüngste zuerst. Antippen
// zeigt die Zeilen und was aus jeder wurde.
//
// Die Frage dahinter ist „fehlt eine Buchung?". Deshalb steht auch der Abruf da, der nichts Neues
// brachte (sonst sähe es aus, als hätte niemand abgerufen), und an einer Zeile nur dann ein Wort,
// wenn sie NICHT auf dem Konto steht.

import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { betrifft, HERKUNFTSSEITE_HOECHSTENS, type Kontolaeufe, type Kontolauf, type Laufinhalt, type Laufzeile, type Seitenwahl } from "../../../../application";
import { kontolaeufe, kontolauf } from "../../../dienstzugang";
import { useAenderung } from "../../bausteine/aenderungen";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { useSeitenweise } from "../../bausteine/useSeitenweise";
import { Blatt } from "../bausteine/Blatt";
import { BuchungBlatt, type Buchungswahl } from "../bausteine/BuchungBlatt";
import { useBuchungsname } from "../bausteine/Buchungszeile";
import { HAENGT_AN_ALLEM, inSeiten } from "../bausteine/frisch";
import { Liste, Zeile } from "../bausteine/Liste";
import { WeitereZeilen } from "../bausteine/WeitereZeilen";
import { Betrag } from "../bausteine/Zahlen";
import { tagVon } from "../bausteine/zeit";
import { Fehlgeschlagen, Laedt } from "../bausteine/Zustaende";

export function HerkunftBlatt({ kontoId, onSchliessen }: { kontoId: string; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const [offen, setOffen] = useState<Kontolauf | null>(null);
  const klein = (l: Kontolauf) =>
    [
      l.vonDerBank ? t("neu.herkunft.vonDerBank") : (l.datei ?? t("neu.herkunft.ausDatei")),
      l.gekappt && t("neu.herkunft.gekappt"),
      l.ohneBuchung > 0 && t("neu.herkunft.ohneBuchung", { count: l.ohneBuchung }),
    ]
      .filter(Boolean)
      .join(", ");
  return (
    <Blatt titel={t("neu.herkunft.titel")} onSchliessen={onSchliessen}>
      <Seiten<Kontolauf, Kontolaeufe>
        sache={kontoId}
        holen={(seite) => kontolaeufe(kontoId, seite)}
        zeile={(l) => (
          <Zeile
            key={l.id}
            name={datum.mitJahr(tagVon(l.zeitpunkt))}
            klein={klein(l)}
            wert={l.neue > 0 ? t("neu.herkunft.neue", { count: l.neue }) : <span className="n-leise">{t("neu.herkunft.nichtsNeues")}</span>}
            {...(l.neue > 0 ? { onKlick: () => setOffen(l) } : {})}
          />
        )}
      />
      {offen && <LaufBlatt kontoId={kontoId} lauf={offen} onSchliessen={() => setOffen(null)} />}
    </Blatt>
  );
}

function LaufBlatt({ kontoId, lauf, onSchliessen }: { kontoId: string; lauf: Kontolauf; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const name = useBuchungsname();
  const [buchung, setBuchung] = useState<Buchungswahl | null>(null);
  return (
    <Blatt titel={t(lauf.vonDerBank ? "neu.herkunft.abruf" : "neu.herkunft.datei", { datum: datum.mitJahr(tagVon(lauf.zeitpunkt)) })} onSchliessen={onSchliessen}>
      <Seiten<Laufzeile, Laufinhalt>
        sache={lauf.id}
        holen={(seite) => kontolauf(kontoId, lauf.id, seite)}
        zeile={(z) => {
          const { istId } = z;
          return (
            <Zeile
              key={z.id}
              name={name(z.name)}
              klein={
                <>
                  {datum.mitJahr(z.datum)}
                  {z.stand !== "gebucht" && <span className="n-falsch"> {t(`neu.herkunft.stand.${z.stand}`)}</span>}
                </>
              }
              wert={<Betrag cent={z.betrag} vorzeichen />}
              {...(istId ? { onKlick: () => setBuchung({ id: istId, name: z.name }) } : {})}
            />
          );
        }}
      />
      {buchung && <BuchungBlatt buchung={buchung} onSchliessen={() => setBuchung(null)} />}
    </Blatt>
  );
}

/** Beide Listen wachsen mit jedem Abruf und kommen seitenweise. */
function Seiten<Z extends { readonly id: string }, S extends { readonly treffer: number; readonly zeilen: readonly Z[] }>({
  sache,
  holen,
  zeile,
}: {
  sache: string;
  holen: (seite: Seitenwahl) => Promise<S | null>;
  zeile: (z: Z) => ReactNode;
}) {
  const { t } = useTranslation();
  const liste = useSeitenweise<Z, S>((seite) => inSeiten(holen, seite, HERKUNFTSSEITE_HOECHSTENS), {
    schluessel: sache,
    filter: [],
    anzahl: HERKUNFTSSEITE_HOECHSTENS,
    zeilenId: (z) => z.id,
  });
  useAenderung((m) => {
    if (betrifft(m, HAENGT_AN_ALLEM)) void liste.neuLaden();
  });
  const s = liste.stand;
  if (!s) return liste.laedt ? <Laedt /> : <Fehlgeschlagen onNochmal={() => void liste.neuLaden()} />;
  return (
    <>
      <Liste leer={t("neu.herkunft.leer")}>{s.zeilen.map(zeile)}</Liste>
      <WeitereZeilen geladen={s.zeilen.length} treffer={s.treffer} laedt={liste.laedt} onLaden={liste.weitereLaden} />
    </>
  );
}
