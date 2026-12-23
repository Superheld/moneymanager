// Ab wann etwas gilt: ein Monat aus einer Liste, der jüngste zuerst.

import { Wahlfeld } from "./Formular";
import { heute, monatVersetzt, useMonat } from "./zeit";

/** So weit zurück und so weit voraus lässt sich ein Monat wählen, wenn niemand mehr verlangt. */
const ZURUECK = 12;
const VORAUS = 3;

/** Nie vor `nichtVor`; der gewählte steht immer dabei. */
export function Monatsfeld({ name, wert, nichtVor, zurueck = ZURUECK, onAendern }: { name: string; wert: string; nichtVor?: string; zurueck?: number; onAendern: (monat: string) => void }) {
  const monat = useMonat();
  let m = heute().slice(0, 7);
  for (let i = 0; i < VORAUS; i++) m = monatVersetzt(m, 1);
  const monate: string[] = [];
  for (let i = 0; i <= zurueck + VORAUS; i++, m = monatVersetzt(m, -1)) if (!nichtVor || m >= nichtVor) monate.push(m);
  if (!monate.includes(wert)) monate.push(wert);
  return <Wahlfeld name={name} wert={wert} onAendern={onAendern} optionen={monate.map((x) => ({ wert: x, text: monat.mitJahr(x) }))} />;
}
