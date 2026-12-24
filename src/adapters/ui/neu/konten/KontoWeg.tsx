// Ein Konto loswerden: stilllegen, wieder aufnehmen oder löschen. Die Regel dahinter steht in
// `core/konten/CLAUDE.md` („Ein Konto loswerden"): endgültig gelöscht wird nur ein stillgelegtes
// oder ein leeres, nie eines mit Buchungen von der Bank, und das Blatt IST die Rückfrage. Es nennt jede Folge, bevor etwas geschieht;
// eine zweite Frage dahinter klickte man nach dem zweiten Mal weg.

import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { istLoeschbar, type Kontoloeschung } from "../../../../application";
import { kontoLoeschen, kontoloeschung, kontoStilllegen, kontoVollstaendigLoeschen, kontoWiederaufnehmen } from "../../../dienstzugang";
import { Blatt } from "../bausteine/Blatt";
import { HAENGT_AN_ALLEM, useFrisch } from "../bausteine/frisch";
import { Knopf } from "../bausteine/Knopf";
import { Block, Liste, Zeile } from "../bausteine/Liste";
import { Klage, useSchreiben } from "../bausteine/Schreiben";
import { Geladenes } from "../bausteine/Zustaende";

/** Was mitgeht und was nur seinen Verweis verliert. Eine Null steht nicht da, sie läse sich wie ein Fehler. */
function folgen(t: TFunction, l: Kontoloeschung): { geht: string[]; bleibt: string[] } {
  const zeile = (k: string, count: number) => (count > 0 ? [t(`neu.konto.folge.${k}`, { count })] : []);
  return {
    geht: [...zeile("buchungen", l.buchungen), ...zeile("belege", l.belege), ...(l.bankverbindung ? [t("neu.konto.folge.bank")] : [])],
    bleibt: [
      ...zeile("umbuchungen", l.umbuchungspaare),
      ...zeile("budgets", l.budgets),
      ...zeile("ruecklagen", l.ruecklagen),
      ...zeile("vertraege", l.regeln),
      ...zeile("erkennung", l.erkennungsregeln),
    ],
  };
}

export function KontoWeg({ konto, onGeloescht, onSchliessen }: { konto: { readonly id: string; readonly name: string; readonly stillgelegt: boolean }; onGeloescht: () => void; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const { stand, nochmal } = useFrisch(() => kontoloeschung(konto.id), konto.id, HAENGT_AN_ALLEM);
  const { laeuft, fehler, schreiben } = useSchreiben();
  const tun = async (handlung: () => Promise<unknown>, danach: () => void) => void ((await schreiben(handlung)) && danach());
  return (
    <Blatt titel={t(konto.stillgelegt ? "neu.konto.wegStill" : "neu.konto.weg", { name: konto.name })} onSchliessen={onSchliessen}>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(l) => {
          const leer = istLoeschbar(l);
          const f = folgen(t, l);
          const bank = l.vonDerBank > 0;
          const loeschbar = !bank && (konto.stillgelegt || leer);
          return (
            <>
              {konto.stillgelegt ? (
                <Block>
                  <p>{t("neu.konto.aufnehmenText")}</p>
                  <Knopf gesperrt={laeuft} onKlick={() => void tun(() => kontoWiederaufnehmen(konto.id), onSchliessen)}>
                    {t("neu.konto.aufnehmen")}
                  </Knopf>
                </Block>
              ) : (
                <Block>
                  <p>{t("neu.konto.stilllegenText")}</p>
                  <Knopf gesperrt={laeuft} onKlick={() => void tun(() => kontoStilllegen(konto.id), onSchliessen)}>
                    {t("neu.konto.stilllegen")}
                  </Knopf>
                </Block>
              )}
              <Klage fehler={fehler} />
              {!loeschbar && <p className="n-leise">{t(bank ? "neu.konto.bankBleibt" : "neu.konto.erstStill")}</p>}
              {loeschbar && (
                <Block titel={t(leer ? "neu.konto.loeschen" : "neu.konto.endgueltig")}>
                  {leer ? (
                    <p>{t("neu.konto.loeschenLeer")}</p>
                  ) : (
                    <>
                      <p className="n-falsch">{t("neu.konto.gehtMit")}</p>
                      <Liste>
                        {f.geht.map((x) => (
                          <Zeile key={x} name={x} />
                        ))}
                      </Liste>
                    </>
                  )}
                  {f.bleibt.length > 0 && (
                    <>
                      <p>{t("neu.konto.bleibt")}</p>
                      <Liste>
                        {f.bleibt.map((x) => (
                          <Zeile key={x} name={x} />
                        ))}
                      </Liste>
                    </>
                  )}
                  {!leer && <p className="n-leise">{t("neu.konto.nichtZurueck")}</p>}
                  <Knopf zweit gesperrt={laeuft} onKlick={() => void tun(() => (konto.stillgelegt ? kontoVollstaendigLoeschen(konto.id) : kontoLoeschen(konto.id)), onGeloescht)}>
                    {t(leer ? "neu.konto.loeschen" : "neu.konto.endgueltig")}
                  </Knopf>
                </Block>
              )}
            </>
          );
        }}
      </Geladenes>
    </Blatt>
  );
}
