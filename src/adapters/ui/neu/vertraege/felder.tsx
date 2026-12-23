// Was „Neuer Vertrag" und das Ändern gemeinsam haben: was zur Wahl steht, und die Felder.

import { useTranslation } from "react-i18next";
import type { Kategorie, Kuendigungsangaben, Zahlungsart } from "../../../../application";
import { kategorienliste, vertragswahl } from "../../../dienstzugang";
import { Aufklapper } from "../bausteine/Bedienung";
import { Datumfeld, Textfeld, Wahlfeld } from "../bausteine/Formular";
import { heute } from "../bausteine/zeit";
import type { Turnus } from "./teile";

export type Wahl = Awaited<ReturnType<typeof wahlHolen>>;

export async function wahlHolen() {
  const [wahl, kategorien] = await Promise.all([vertragswahl(heute()), kategorienliste()]);
  return { ...wahl, kategorien };
}

/** Steht für „keine"; die Auswahl kennt nur Text. */
export const KEINE = "";

const TURNUSSE: readonly Turnus[] = ["monatlich", "quartalsweise", "halbjaehrlich", "jaehrlich"];

export function Turnusfeld({ wert, onAendern }: { wert: Turnus; onAendern: (t: Turnus) => void }) {
  const { t } = useTranslation();
  return <Wahlfeld name={t("neu.vertraege.wieOft")} wert={wert} onAendern={(w) => onAendern(w as Turnus)} optionen={TURNUSSE.map((r) => ({ wert: r, text: t(`neu.vertraege.turnus.${r}`) }))} />;
}

const CHARAKTER = { ausgabe: "Aufwand", einnahme: "Ertrag", umbuchung: "Umschichtung" } as const;

/** Nur was zur Richtung passt: eine Einnahme unter einer Ausgabenkategorie zählte falsch herum. */
export function Kategoriefeld({ art, wert, kategorien, onAendern }: { art: Zahlungsart; wert: string; kategorien: readonly Kategorie[]; onAendern: (id: string) => void }) {
  const { t } = useTranslation();
  return (
    <Wahlfeld
      name={t("neu.vertraege.kategorie")}
      wert={wert}
      onAendern={onAendern}
      optionen={[
        { wert: KEINE, text: t("neu.buchung.ohneKategorie") },
        ...kategorien.filter((k) => k.defaultCharakter === CHARAKTER[art] || k.id === wert).map((k) => ({ wert: k.id, text: k.name })),
      ]}
    />
  );
}

/** Die Monate stehen als Text da, solange getippt wird. */
export interface Kuendigungswerte {
  readonly seit: string;
  readonly mindestMonate: string;
  readonly fristMonate: string;
  readonly verlaengerungMonate: string;
  readonly erinnern: "ja" | "nein";
}

const MONATSFELDER = ["fristMonate", "mindestMonate", "verlaengerungMonate"] as const;

export function Kuendigungsfelder({ werte, aendern }: { werte: Kuendigungswerte; aendern: <K extends keyof Kuendigungswerte>(feld: K, wert: Kuendigungswerte[K]) => void }) {
  const { t } = useTranslation();
  return (
    <Aufklapper text={t("neu.vertraege.kuendigung")}>
      {MONATSFELDER.map((f) => (
        <Textfeld key={f} name={t(`neu.vertraege.${f}`)} wert={werte[f]} onAendern={(w) => aendern(f, w)} nurZiffern hoechstens={3} />
      ))}
      <Datumfeld name={t("neu.vertraege.seit")} wert={werte.seit} onAendern={(w) => aendern("seit", w)} />
      <Wahlfeld
        name={t("neu.vertraege.erinnern")}
        wert={werte.erinnern}
        onAendern={(w) => aendern("erinnern", w as "ja" | "nein")}
        optionen={(["ja", "nein"] as const).map((w) => ({ wert: w, text: t(`neu.${w}`) }))}
      />
    </Aufklapper>
  );
}

/** Nur was sich gegenüber `vorher` geändert hat; `undefined`, wenn nichts. */
export function kuendigungGeaendert(vorher: Kuendigungswerte, jetzt: Kuendigungswerte): Kuendigungsangaben | undefined {
  const raus: { -readonly [K in keyof Kuendigungsangaben]: Kuendigungsangaben[K] } = {};
  for (const f of MONATSFELDER) if (jetzt[f].trim() !== vorher[f]) raus[f] = jetzt[f].trim() ? Number(jetzt[f]) : null;
  if (jetzt.seit && jetzt.seit !== vorher.seit) raus.seit = jetzt.seit;
  if (jetzt.erinnern !== vorher.erinnern) raus.erinnern = jetzt.erinnern === "ja";
  return Object.keys(raus).length > 0 ? raus : undefined;
}
