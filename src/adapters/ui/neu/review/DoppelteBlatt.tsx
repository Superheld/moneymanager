// Zwei Buchungen, die womöglich dieselbe Zahlung sind, nebeneinander gelesen: welche soll weg?
//
// Dieselbe Regel wie im Vergleich der alten Oberfläche: eine Zeile von der Bank wird VERWORFEN,
// sonst holte sie der nächste Abruf zurück; eine aus einer Datei wird gelöscht. Entschieden
// wird es an ihrer Herkunft, und die bringt `dublettenvergleich` mit.

import { useTranslation } from "react-i18next";
import { ABRUF_QUELLEN, type DoppelteAufgabe, type Dublettenvergleich, type Vergleichsseite } from "../../../../application";
import { bankzeileVerwerfen, buchungLoeschen, dublettenvergleich } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Blatt } from "../bausteine/Blatt";
import { HAENGT_AN_ALLEM, useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { Betrag } from "../bausteine/Zahlen";
import { Geladenes } from "../bausteine/Zustaende";

const vonDerBank = (s: Vergleichsseite) => !!s.lauf && ABRUF_QUELLEN.has(s.lauf.quelle);

/**
 * Der Vergleich genau dieses Paars, sonst `null`. Eine Buchung nennt nur ihren STÄRKSTEN
 * Zwilling; ist das ein anderer, zeigte das Blatt eine Buchung, nach der niemand gefragt hat,
 * mit einem Knopf zum Entfernen. Dann wird von der anderen Seite gefragt.
 */
async function vergleichHolen(paar: DoppelteAufgabe): Promise<{ vergleich: Dublettenvergleich | null }> {
  const ids = paar.zeilen.map((z) => z.id);
  for (const id of ids) {
    const v = await dublettenvergleich(id);
    if (v && ids.includes(v.links.buchung.id) && ids.includes(v.rechts.buchung.id)) return { vergleich: v };
  }
  return { vergleich: null };
}

export function DoppelteBlatt({ paar, onSchliessen }: { paar: DoppelteAufgabe; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => vergleichHolen(paar), paar.zeilen[0].id, HAENGT_AN_ALLEM);
  const { laeuft, fehler, schreiben } = useSchreiben();
  const entfernen = async (s: Vergleichsseite) => {
    if (await schreiben(() => (vonDerBank(s) ? bankzeileVerwerfen(s.buchung.id) : buchungLoeschen(s.buchung.id)))) onSchliessen();
  };
  return (
    <Blatt titel={t("neu.aufgaben.welche")} onSchliessen={onSchliessen}>
      <Klage fehler={fehler} />
      <Geladenes stand={stand} onNochmal={nochmal}>
        {({ vergleich }) =>
          vergleich ? (
            <>
              {[vergleich.links, vergleich.rechts].map((s, i) => (
                <Block key={s.buchung.id} titel={t(i === 0 ? "neu.aufgaben.dieErste" : "neu.aufgaben.dieZweite")}>
                  <Seite s={s} />
                  <Knopf zweit gesperrt={laeuft} onKlick={() => void entfernen(s)}>
                    {t("neu.aufgaben.dieseEntfernen")}
                  </Knopf>
                </Block>
              ))}
              <p className="n-leise">{t("neu.aufgaben.folge")}</p>
            </>
          ) : (
            <p>{t("neu.aufgaben.erledigt")}</p>
          )
        }
      </Geladenes>
    </Blatt>
  );
}

function Seite({ s }: { s: Vergleichsseite }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const felder: [string, string | undefined][] = [
    ["empfaenger", s.umsatz?.gegenpartei],
    ["zweck", s.umsatz?.verwendungszweck],
    ["notiz", s.buchung.notiz],
    ["kategorie", s.kategorieName],
    ["herkunft", s.lauf && [t(vonDerBank(s) ? "neu.aufgaben.vonDerBank" : "neu.aufgaben.ausDatei"), s.lauf.dateiname, datum.mitJahr(s.lauf.zeitpunkt)].filter(Boolean).join(", ")],
  ];
  return (
    <Liste>
      <Zeile name={datum.mitJahr(s.buchung.datum)} klein={s.kontoName} wert={<Betrag cent={s.buchung.betrag} vorzeichen />} />
      {felder.map(([feld, wert]) => wert && <Zeile key={feld} name={wert} klein={t(`neu.aufgaben.feld.${feld}`)} />)}
    </Liste>
  );
}
