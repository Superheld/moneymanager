// Eine Buchung in einer Liste. Antippen zeigt ihr Blatt.

import { useTranslation } from "react-i18next";
import type { Kurzzeile } from "../../../../application";
import { useDatum } from "../../bausteine/einstellungenKontext";
import { Zeile } from "./Liste";
import { Betrag } from "./Zahlen";

/** Was an der Stelle der Kategorie steht: eine Umbuchung braucht keine, eine aufgeteilte hat mehrere. */
export function useKategoriewort(): (z: Pick<Kurzzeile, "kategorie" | "umbuchung" | "aufgeteilt">) => string {
  const { t } = useTranslation();
  return (z) => (z.umbuchung ? t("neu.buchung.umbuchung") : z.aufgeteilt ? t("neu.buchung.aufgeteilt") : (z.kategorie ?? t("neu.buchung.ohneKategorie")));
}

export function useBuchungsname(): (name: string) => string {
  const { t } = useTranslation();
  return (name) => name || t("neu.buchung.ohneNamen");
}

export function Buchungszeile({ zeile, mitJahr = false, onKlick }: { zeile: Kurzzeile; /** Wo das Jahr nicht aus der Liste folgt. */ mitJahr?: boolean; onKlick: () => void }) {
  const { t } = useTranslation();
  const datum = useDatum();
  const wort = useKategoriewort();
  const name = useBuchungsname();
  return (
    <Zeile
      name={name(zeile.name)}
      klein={
        <>
          {mitJahr ? datum.mitJahr(zeile.datum) : datum.ohneJahr(zeile.datum)} {wort(zeile)}
          {zeile.ansehen && <span className="n-weiter"> {t("neu.buchung.ansehen")}</span>}
        </>
      }
      wert={<Betrag cent={zeile.betrag} vorzeichen />}
      onKlick={onKlick}
    />
  );
}
