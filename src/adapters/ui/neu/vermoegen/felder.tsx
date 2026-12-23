// Die Felder, die Anlegen und Ändern gleich stellen: die Art, und an einer Schuld der Vertrag
// ihrer Rate und was damit bezahlt wurde.

import { useTranslation } from "react-i18next";
import type { Eintragsart, Schuldblatt, Vermoegenswahl, Wertblatt } from "../../../../application";
import { VERBINDLICHKEITSARTEN, VERMOEGENSARTEN } from "../../../../application";
import { Wahlfeld } from "../bausteine/Formular";

export type Wertart = Wertblatt["art"];
export type Schuldart = Schuldblatt["art"];

/** Kein Vertrag, nichts davon. */
export const KEINER = "";

export function Artfeld({ eintrag, wert, onAendern }: { eintrag: Eintragsart; wert: string; onAendern: (art: string) => void }) {
  const { t } = useTranslation();
  const arten: readonly string[] = eintrag === "schuld" ? VERBINDLICHKEITSARTEN : VERMOEGENSARTEN;
  return <Wahlfeld name={t("neu.vermoegen.art")} wert={wert} onAendern={onAendern} optionen={arten.map((a) => ({ wert: a, text: t(`neu.vermoegen.arten.${eintrag}.${a}`) }))} />;
}

export function Verweisfelder({
  wahl,
  vertragId,
  gegenstandId,
  onVertrag,
  onGegenstand,
}: {
  wahl: Vermoegenswahl;
  vertragId: string;
  gegenstandId: string;
  onVertrag: (id: string) => void;
  onGegenstand: (id: string) => void;
}) {
  const { t } = useTranslation();
  const optionen = (keiner: string, liste: Vermoegenswahl["vertraege"]) => [{ wert: KEINER, text: t(keiner) }, ...liste.map((x) => ({ wert: x.id, text: x.name }))];
  return (
    <>
      <Wahlfeld name={t("neu.vermoegen.vertrag")} wert={vertragId} onAendern={onVertrag} optionen={optionen("neu.vermoegen.keinVertrag", wahl.vertraege)} />
      {(wahl.vermoegenswerte.length > 0 || gegenstandId) && (
        <Wahlfeld name={t("neu.vermoegen.wofuer")} wert={gegenstandId} onAendern={onGegenstand} optionen={optionen("neu.vermoegen.nichtsDavon", wahl.vermoegenswerte)} />
      )}
    </>
  );
}
