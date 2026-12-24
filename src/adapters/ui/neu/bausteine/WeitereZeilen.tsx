// Der Fuss unter einer Liste, die seitenweise kommt. Er steht nur da, wenn es mehr gibt, und
// sagt, wie viel davon zu sehen ist: die letzte Zeile ist dann nicht die letzte.

import { useTranslation } from "react-i18next";
import { Knopf } from "./Knopf";

export function WeitereZeilen({ geladen, treffer, laedt, onLaden }: { geladen: number; treffer: number; laedt: boolean; onLaden: () => void }) {
  const { t } = useTranslation();
  if (geladen >= treffer) return null;
  return (
    <>
      <p className="n-leise n-mitte">{t("neu.geladen", { geladen, treffer })}</p>
      <Knopf zweit amOrt gesperrt={laedt} onKlick={onLaden}>
        {t("neu.weitereLaden")}
      </Knopf>
    </>
  );
}
