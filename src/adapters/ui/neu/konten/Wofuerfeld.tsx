// Wofür ein Konto da ist. Das kann die App nicht wissen (dasselbe Tagesgeld ist Reserve für den
// Alltag oder eine Rücklage), und es entscheidet, ob sein Geld zum Alltag zählt. Deshalb steht
// hier nichts vorbelegt: geraten hiesse, dass jedes neue Konto still zum Alltagsgeld zählt.

import { useTranslation } from "react-i18next";
import { KONTOKLASSEN, type Kontoklasse } from "../../../../application";
import { Wahlfeld } from "../bausteine/Formular";

/** Noch nicht beantwortet. Der Eintrag bleibt in der Liste, solange `offenMoeglich`. */
export type Wofuer = Kontoklasse | "";

export function Wofuerfeld({ wert, onAendern, offenMoeglich = true }: { wert: Wofuer; onAendern: (wert: Wofuer) => void; offenMoeglich?: boolean }) {
  const { t } = useTranslation();
  return (
    <Wahlfeld
      name={t("neu.konto.wofuer")}
      wert={wert}
      onAendern={(w) => onAendern(w as Wofuer)}
      optionen={[...(offenMoeglich ? [{ wert: "", text: t("neu.konto.bitteWaehlen") }] : []), ...KONTOKLASSEN.map((k) => ({ wert: k, text: t(`neu.konto.wofuerWahl.${k}`) }))]}
    />
  );
}
