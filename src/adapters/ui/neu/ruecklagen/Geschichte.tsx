// Wofür Rücklagen gebraucht wurden, das jüngste zuerst, auch die von solchen, die es danach nicht
// mehr gibt. Geholt wird erst beim Aufklappen.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Ruecklagenereignis } from "../../../../application";
import { ruecklagengeschichte } from "../../../dienstzugang";
import { useDatum, useGeld } from "../../bausteine/einstellungenKontext";
import { Aufklapper } from "../bausteine/Bedienung";
import { BuchungBlatt, type Buchungswahl } from "../bausteine/BuchungBlatt";
import { useBuchungsname } from "../bausteine/Buchungszeile";
import { HAENGT_AM_GELD, useFrisch } from "../bausteine/frisch";
import { Liste, Zeile } from "../bausteine/Liste";
import { Betrag } from "../bausteine/Zahlen";
import { Geladenes } from "../bausteine/Zustaende";
import { alsSatz } from "./teile";

export function Geschichte({ anzahl }: { anzahl: number }) {
  const { t } = useTranslation();
  if (anzahl === 0) return null;
  return (
    <Aufklapper text={t("neu.ruecklagen.geschichte.titel", { count: anzahl })}>
      <Ereignisse />
    </Aufklapper>
  );
}

function Ereignisse() {
  const { stand, nochmal } = useFrisch(ruecklagengeschichte, "geschichte", HAENGT_AM_GELD);
  const [offen, setOffen] = useState<Buchungswahl | null>(null);
  return (
    <>
      <Geladenes stand={stand} onNochmal={nochmal}>
        {(liste) => (
          <Liste>
            {liste.map((e) => (
              <Ereignis key={e.id} e={e} onOeffnen={setOffen} />
            ))}
          </Liste>
        )}
      </Geladenes>
      {offen && <BuchungBlatt buchung={offen} onSchliessen={() => setOffen(null)} />}
    </>
  );
}

function Ereignis({ e, onOeffnen }: { e: Ruecklagenereignis; onOeffnen: (b: Buchungswahl) => void }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const datum = useDatum();
  const benannt = useBuchungsname();
  const { buchung } = e;
  const wort = (schluessel: string, cent: number | undefined) => cent !== undefined && t(`neu.ruecklagen.geschichte.${schluessel}`, { betrag: geld.formatMitSymbol(cent) });
  return (
    <Zeile
      name={e.name}
      klein={alsSatz([
        datum.mitJahr(e.datum),
        e.beendet && t("neu.ruecklagen.geschichte.erledigt"),
        buchung && benannt(buchung.name),
        wort("angespart", e.angespart),
        wort("ungedeckt", e.ungedeckt),
        wort("frei", e.frei),
      ])}
      wert={<Betrag cent={e.ausgegeben} />}
      wertKlein={t("neu.ruecklagen.geschichte.ausgegeben")}
      {...(buchung ? { onKlick: () => onOeffnen(buchung) } : {})}
    />
  );
}
