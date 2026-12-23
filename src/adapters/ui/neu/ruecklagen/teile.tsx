// Was mehrere Seiten der Rücklagen gleich zeigen.

import { useTranslation } from "react-i18next";
import type { Ruecklagenposten } from "../../../../application";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { Betrag } from "../bausteine/Zahlen";
import { useMonat } from "../bausteine/zeit";

/** Was da ist, oder wie weit sie im Minus steht; das Wort dahinter sagt, was gemeint ist. */
export function Standwert({ r }: { r: Pick<Ruecklagenposten, "stand" | "imMinus"> }) {
  return r.imMinus > 0 ? (
    <span className="n-falsch">
      <Betrag cent={r.imMinus} />
    </span>
  ) : (
    <Betrag cent={r.stand} />
  );
}

/** „es fehlen 600,00 €, geschafft im April 2027", oder dass das Ziel erreicht ist. */
export function useZielwort(): (r: Ruecklagenposten) => string | undefined {
  const { t } = useTranslation();
  const geld = useGeld();
  const monat = useMonat();
  return ({ ziel }) => {
    if (!ziel) return undefined;
    if (!ziel.erreichtIm) return t("neu.ruecklagen.erreicht");
    return `${t("neu.ruecklagen.fehlen", { betrag: geld.formatMitSymbol(ziel.fehlt) })}, ${t("neu.ruecklagen.geschafftIm", { monat: monat.mitJahr(ziel.erreichtIm) })}`;
  };
}

/** Der Stand ist kleiner als das Zurückgelegte, sobald etwas ausgegeben ist; das gehört dann dazu. */
export function useAusgegeben(): (r: Ruecklagenposten) => string | undefined {
  const { t } = useTranslation();
  const geld = useGeld();
  return (r) => (r.ausgegeben > 0 ? t("neu.ruecklagen.schonAusgegeben", { betrag: geld.formatMitSymbol(r.ausgegeben) }) : undefined);
}

export const alsSatz = (teile: readonly (string | false | 0 | null | undefined)[]) => teile.filter(Boolean).join(", ");
