// Einen Monat wählen: seit wann etwas läuft, ab wann ein Betrag gilt, bis wann ein Ziel da ist.

import { Wahlfeld } from "./Formular";
import { heute, monatVersetzt, useMonat } from "./zeit";

/** So weit zurück und so weit voraus lässt sich ein Monat wählen, wenn niemand mehr verlangt. */
const ZURUECK = 12;
const VORAUS = 3;
/** Ein Ziel darf fünf Jahre weit weg liegen. */
const ZIEL_VORAUS = 60;

interface Angaben {
  readonly name: string;
  /** „YYYY-MM"; steht immer zur Wahl, auch ausserhalb der Spanne. */
  readonly wert: string;
  readonly onAendern: (monat: string) => void;
}

function Feld({ name, wert, monate, onAendern }: Angaben & { monate: string[] }) {
  const monat = useMonat();
  if (!monate.includes(wert)) monate.push(wert);
  return <Wahlfeld name={name} wert={wert} onAendern={onAendern} optionen={monate.map((x) => ({ wert: x, text: monat.mitJahr(x) }))} />;
}

/** Der jüngste zuerst; nie vor `nichtVor`. */
export function Monatsfeld({ nichtVor, zurueck = ZURUECK, ...rest }: Angaben & { nichtVor?: string; zurueck?: number }) {
  let m = heute().slice(0, 7);
  for (let i = 0; i < VORAUS; i++) m = monatVersetzt(m, 1);
  const monate: string[] = [];
  for (let i = 0; i <= zurueck + VORAUS; i++, m = monatVersetzt(m, -1)) if (!nichtVor || m >= nichtVor) monate.push(m);
  return <Feld {...rest} monate={monate} />;
}

/** Ein Monat, der noch kommt, der nächste zuerst. */
export function Zielmonatsfeld(angaben: Angaben) {
  let m = heute().slice(0, 7);
  const monate: string[] = [];
  for (let i = 0; i < ZIEL_VORAUS; i++) monate.push((m = monatVersetzt(m, 1)));
  return <Feld {...angaben} monate={monate} />;
}
