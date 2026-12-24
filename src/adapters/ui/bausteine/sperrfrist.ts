// Die Frist der Zeitsperre ändern, so dass sie sofort gilt.
//
// Die Sperre selbst läuft in `App.tsx`, über der ganzen Oberfläche; gestellt wird sie in den
// Einstellungen. Ohne diese Meldung läse die App die Frist nur beim Entsperren: wer sie
// verkürzt, weil er den Rechner gleich allein lässt, hätte bis dahin noch die lange.

import { zeitsperre, zeitsperreSetzen } from "../../dienstzugang";

const hoerer = new Set<(minuten: number) => void>();

/** Speichert die Frist und meldet, was danach gespeichert IST. */
export async function sperrfristSetzen(minuten: number): Promise<void> {
  await zeitsperreSetzen(minuten);
  const gilt = await zeitsperre();
  for (const h of hoerer) h(gilt);
}

export function beiSperrfrist(h: (minuten: number) => void): () => void {
  hoerer.add(h);
  return () => {
    hoerer.delete(h);
  };
}
