// Was „Buchung eintragen" und das Ändern gemeinsam haben: Betrag mit Richtung.
//
// Zwei Angaben und nicht ein Vorzeichen im Feld (`src/core/buchung/CLAUDE.md`). Die Richtung folgt
// der Kategorie, solange sie niemand selbst gewählt hat; eine bestehende Buchung zählt von Anfang
// an als gewählt.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Cent, Kategorie } from "../../../../application";
import { kategorienliste } from "../../../dienstzugang";
import { Betragsfeld } from "./Formular";

export type Richtungswort = "ausgabe" | "einnahme";
export const RICHTUNGEN: readonly Richtungswort[] = ["ausgabe", "einnahme"];

export function useBetrag(start?: Cent) {
  const [hoehe, setHoehe] = useState<Cent | null>(start === undefined ? null : Math.abs(start));
  const [richtung, setRichtung] = useState<Richtungswort>(start !== undefined && start > 0 ? "einnahme" : "ausgabe");
  const [gewaehlt, setGewaehlt] = useState(start !== undefined);
  return {
    hoehe,
    setHoehe,
    richtung,
    waehlen: (r: Richtungswort) => {
      setRichtung(r);
      setGewaehlt(true);
    },
    kategorieGewaehlt: (k: Kategorie | undefined) => {
      if (k && !gewaehlt) setRichtung(k.defaultCharakter === "Ertrag" ? "einnahme" : "ausgabe");
    },
    /** Mit Vorzeichen; `null`, solange kein Betrag dasteht. */
    betrag: hoehe ? (richtung === "ausgabe" ? -hoehe : hoehe) : null,
  };
}

export function BetragMitRichtung({ b }: { b: ReturnType<typeof useBetrag> }) {
  const { t } = useTranslation();
  return <Betragsfeld name={t("neu.buchung.betrag")} cent={b.hoehe} onAendern={b.setHoehe} onRichtung={(r) => b.waehlen(r === "ab" ? "ausgabe" : "einnahme")} pflicht />;
}

/** Die Kategorien zusammen mit dem, was ein Formular sonst braucht: beides steht zugleich da. */
export async function mitKategorien<T>(rest: Promise<T>): Promise<{ readonly da: T; readonly kategorien: readonly Kategorie[] }> {
  const [da, kategorien] = await Promise.all([rest, kategorienliste()]);
  return { da, kategorien };
}
