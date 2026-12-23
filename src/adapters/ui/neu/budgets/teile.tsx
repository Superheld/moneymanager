// Was mehrere Seiten der Budgets gleich zeigen.

import { useTranslation } from "react-i18next";
import type { Sammelbudget } from "../../../../application";
import { useGeld } from "../../bausteine/einstellungenKontext";
import { Betrag } from "../bausteine/Zahlen";

/** Was da ist, oder wie weit es im Minus steht; das Wort dahinter sagt, was gemeint ist. */
export function Sammelwert({ b }: { b: Pick<Sammelbudget, "angespart" | "imMinus"> }) {
  return b.imMinus > 0 ? (
    <span className="n-falsch">
      <Betrag cent={b.imMinus} />
    </span>
  ) : (
    <Betrag cent={b.angespart} />
  );
}

/** „120,00 € ausgegeben", „nichts ausgegeben", oder dass mehr zurückkam. */
export function useAusgegeben(): (cent: number) => string {
  const { t } = useTranslation();
  const geld = useGeld();
  return (cent) =>
    cent === 0 ? t("neu.budgets.nichtsAusgegeben") : t(cent > 0 ? "neu.budgets.ausgegeben" : "neu.budgets.kamZurueck", { betrag: geld.formatMitSymbol(cent > 0 ? cent : -cent) });
}
