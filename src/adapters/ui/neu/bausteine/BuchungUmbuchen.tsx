// Aus einer Buchung eine Umbuchung machen: die andere Seite steht schon da und wird angetippt, oder
// sie entsteht auf einem Konto ohne Bankzugang (Bargeld). Welcher Fall vorliegt, sagt die Liste.

import { useTranslation } from "react-i18next";
import { MAX_VORSCHLAG_TAGE } from "../../../../application/buchung/umbuchungAusBuchung";
import type { Buchungsbearbeitung, Gegenseite } from "../../../../application";
import { buchungUmbuchen, paarungskandidaten } from "../../../dienstzugang";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Blatt } from "./Blatt";
import { useBuchungsname } from "./Buchungszeile";
import { HAENGT_AN_ALLEM, useFrisch } from "./frisch";
import { Block, Liste, Zeile } from "./Liste";
import { Klage, useSchreiben } from "./Schreiben";
import { Betrag } from "./Zahlen";
import { Geladenes } from "./Zustaende";

export function BuchungUmbuchen({ b, onSchliessen }: { b: Buchungsbearbeitung; onSchliessen: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const name = useBuchungsname();
  const { stand, nochmal } = useFrisch(() => paarungskandidaten(b.id), b.id, HAENGT_AN_ALLEM);
  const { fehler, schreiben } = useSchreiben();
  const umbuchen = async (mit: Gegenseite) => {
    if (await schreiben(() => buchungUmbuchen(b.id, mit))) onSchliessen();
  };
  const konto = (id: string) => b.konten.find((k) => k.id === id)?.name;
  return (
    <Blatt titel={t("neu.buchung.nurUmbuchung")} onSchliessen={onSchliessen}>
      <p className="n-leise">{t(b.kategorieId ? "neu.buchung.umbuchungOhneKategorie" : "neu.buchung.umbuchungText")}</p>
      <Klage fehler={fehler} />
      <Block titel={t("neu.buchung.andereSeite")}>
        <Geladenes stand={stand} onNochmal={nochmal}>
          {(kandidaten) => (
            <Liste leer={t("neu.buchung.keineAndere", { tage: MAX_VORSCHLAG_TAGE })}>
              {kandidaten.map(({ buchung: k, bezeichnung }) => (
                <Zeile
                  key={k.id}
                  name={name(bezeichnung)}
                  klein={[datum.mitJahr(k.datum), konto(k.kontoId)].filter(Boolean).join(", ")}
                  wert={<Betrag cent={k.betrag} vorzeichen />}
                  onKlick={() => void umbuchen({ buchungId: k.id })}
                />
              ))}
            </Liste>
          )}
        </Geladenes>
      </Block>
      {b.gegenkonten.length > 0 ? (
        <Block titel={t("neu.buchung.andereFehlt")}>
          <Liste>
            {b.gegenkonten.map((k) => (
              <Zeile key={k.id} name={t(b.betrag < 0 ? "neu.buchung.gingAuf" : "neu.buchung.kamVon", { konto: k.name })} weiter={t("neu.buchung.dortEintragen")} onKlick={() => void umbuchen({ kontoId: k.id })} />
            ))}
          </Liste>
        </Block>
      ) : (
        <p className="n-leise">{t("neu.buchung.meldetDieBank")}</p>
      )}
    </Blatt>
  );
}
