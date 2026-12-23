// Was mehrere Seiten des Vermögens gleich zeigen.

import { useTranslation } from "react-i18next";
import type { Abhaengigkeit, Eintragsart, Papier } from "../../../../application";
import { useEinstellungen, useGeld } from "../../bausteine/einstellungenKontext";
import { Wahlfeld } from "../bausteine/Formular";
import { HAENGT_AM_GELD } from "../bausteine/frisch";
import { Liste, Zeile } from "../bausteine/Liste";
import { Betrag } from "../bausteine/Zahlen";

/** Konten und Depots wie überall, dazu, was jemand von Hand einträgt, und das Ziel der Vorsorge. */
export const HAENGT_AN: Abhaengigkeit = { ...HAENGT_AM_GELD, bereiche: [...(HAENGT_AM_GELD.bereiche ?? []), "vermoegen"] };

/** Welcher Eintrag; der Name steht schon da, bevor er geladen ist. */
export interface EintragAngabe {
  readonly art: Eintragsart;
  readonly id: string;
  readonly name: string;
}

/** Eine Antwort, in der `null` „gibt es nicht" heisst und nicht „hat nicht geklappt". */
export const alsAntwort = async <T,>(frage: Promise<T | null>): Promise<{ readonly da: T | null }> => ({ da: await frage });

export function Papierliste({ papiere }: { papiere: readonly Papier[] }) {
  const { t } = useTranslation();
  const geld = useGeld();
  const { locale } = useEinstellungen();
  return (
    <Liste leer={t("neu.vermoegen.keinePapiere")}>
      {papiere.map((p) => (
        <Zeile
          key={p.id}
          name={p.name}
          klein={p.stueck !== undefined && t("neu.vermoegen.stueck", { anzahl: p.stueck.toLocaleString(locale, { maximumFractionDigits: 4 }) })}
          wert={p.wert === undefined ? t("neu.vermoegen.keinWert") : <Betrag cent={p.wert} />}
          wertKlein={p.seitKauf !== undefined && t("neu.vermoegen.seitKauf", { betrag: geld.formatMitSymbol(p.seitKauf, { mitVorzeichen: true }) })}
        />
      ))}
    </Liste>
  );
}

/** Ja oder nein: zählt es zur Vorsorge? */
export function Vorsorgefeld({ wert, onAendern }: { wert: boolean; onAendern: (zaehlt: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <Wahlfeld
      name={t("neu.vermoegen.vorsorge")}
      wert={wert ? "ja" : "nein"}
      onAendern={(w) => onAendern(w === "ja")}
      optionen={(["ja", "nein"] as const).map((w) => ({ wert: w, text: t(`neu.vermoegen.${w}`) }))}
    />
  );
}
