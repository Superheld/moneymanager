// Zwei Buchungen, die womöglich dieselbe Zahlung sind, nebeneinander gelesen.
//
// Entfernen lässt sich nur, was nicht von der Bank kam (`buchungEntfernen`); eine aus einer Datei
// steht danach wieder im Import. Kamen beide von der Bank, bleibt „Es sind zwei".

import { useTranslation } from "react-i18next";
import type { Dublettenvergleich, Vergleichsseite } from "../../../../application";
import { buchungEntfernen, dublettenFreigeben, dublettenvergleich } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Blatt } from "./Blatt";
import { HAENGT_AN_ALLEM, useFrisch } from "./frisch";
import { Knopf } from "./Knopf";
import { Block, Liste, Zeile } from "./Liste";
import { Klage, useSchreiben, type Schreiben } from "./Schreiben";
import { Betrag } from "./Zahlen";
import { Geladenes } from "./Zustaende";

/**
 * Der Vergleich genau dieses Paars, sonst `null`; bei nur einer Kennung mit ihrem Zwilling, wer es
 * auch ist. Eine Buchung nennt nur ihren STÄRKSTEN
 * Zwilling; ist das ein anderer, zeigte das Blatt eine Buchung, nach der niemand gefragt hat,
 * mit einem Knopf zum Entfernen. Dann wird von der anderen Seite gefragt.
 */
async function vergleichHolen(ids: readonly string[]): Promise<{ vergleich: Dublettenvergleich | null }> {
  for (const id of ids) {
    const v = await dublettenvergleich(id);
    if (v && (ids.length === 1 || (ids.includes(v.links.buchung.id) && ids.includes(v.rechts.buchung.id)))) return { vergleich: v };
  }
  return { vergleich: null };
}

export function DoppelteBlatt({ ids, onEntfernt, onSchliessen }: { /** Das Paar, oder eine Buchung, die einen Zwilling hat. */ ids: readonly string[]; onEntfernt?: (id: string) => void; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => vergleichHolen(ids), ids.join(" "), HAENGT_AN_ALLEM);
  const { laeuft, fehler, schreiben } = useSchreiben();
  const entfernen = async (s: Vergleichsseite) => {
    if (!(await schreiben(() => buchungEntfernen(s.buchung.id, true)))) return;
    onSchliessen();
    onEntfernt?.(s.buchung.id);
  };
  return (
    <Blatt titel={t("neu.aufgaben.doppelt")} onSchliessen={onSchliessen}>
      <Klage fehler={fehler} />
      <Geladenes stand={stand} onNochmal={nochmal}>
        {({ vergleich }) =>
          vergleich ? (
            <>
              {[vergleich.links, vergleich.rechts].map((s, i) => (
                <Block key={s.buchung.id} titel={t(i === 0 ? "neu.aufgaben.dieErste" : "neu.aufgaben.dieZweite")}>
                  <Seite s={s} />
                  {!s.vonDerBank && (
                    <Knopf zweit gesperrt={laeuft} onKlick={() => void entfernen(s)}>
                      {t("neu.aufgaben.dieseEntfernen")}
                    </Knopf>
                  )}
                </Block>
              ))}
              {(!vergleich.links.vonDerBank || !vergleich.rechts.vonDerBank) && <p className="n-leise">{t("neu.aufgaben.folge")}</p>}
              <EsSindZwei v={vergleich} schreiben={schreiben} laeuft={laeuft} onFertig={onSchliessen} />
            </>
          ) : (
            <p>{t("neu.aufgaben.erledigt")}</p>
          )
        }
      </Geladenes>
    </Blatt>
  );
}

function EsSindZwei({ v, schreiben, laeuft, onFertig }: { v: Dublettenvergleich; schreiben: Schreiben["schreiben"]; laeuft: boolean; onFertig: () => void }) {
  const { t } = useTranslation();
  const a = v.links.umsatz?.id;
  const b = v.rechts.umsatz?.id;
  // Gemerkt wird es zwischen zwei Belegen.
  if (!a || !b) return null;
  return (
    <Knopf gesperrt={laeuft} onKlick={async () => void ((await schreiben(() => dublettenFreigeben(a, b))) && onFertig())}>
      {t("neu.aufgaben.esSindZwei")}
    </Knopf>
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
    ["herkunft", s.lauf && [t(s.vonDerBank ? "neu.aufgaben.vonDerBank" : "neu.aufgaben.ausDatei"), !s.vonDerBank && s.lauf.dateiname, datum.mitJahr(s.lauf.zeitpunkt)].filter(Boolean).join(", ")],
  ];
  return (
    <Liste>
      <Zeile name={datum.mitJahr(s.buchung.datum)} klein={s.kontoName} wert={<Betrag cent={s.buchung.betrag} vorzeichen />} />
      {felder.map(([feld, wert]) => wert && <Zeile key={feld} name={wert} klein={t(`neu.aufgaben.feld.${feld}`)} />)}
    </Liste>
  );
}
