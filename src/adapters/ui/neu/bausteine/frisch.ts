// Laden, was eine Seite zeigt, und neu laden, wenn eine Änderung es betrifft.
//
// `useNachladen` beantwortet die Frage, `useAenderung` hört, was irgendwo geschrieben wurde;
// jede Seite dieser Oberfläche braucht beides zusammen. Zwei Dinge daran sind Entscheidung:
//
// - **Nach einer Änderung bleibt das Alte stehen, bis das Neue da ist.** Man hakt gerade ab;
//   ein „Wird geholt" an der Stelle der Liste nähme einem die Zeile unter dem Finger weg.
// - **Eine andere Frage zeigt nie die alte Antwort** (`schluessel`, z. B. das Konto), auch
//   nicht für ein Bild: unter dem Namen des einen Kontos stünde sonst das Geld des anderen.

import { useEffect, useRef, useState } from "react";
import { betrifft, type Abhaengigkeit, type Seitenwahl } from "../../../../application";
import { useAenderung } from "../../bausteine/aenderungen";
import { useNachladen, type Nachgeladen } from "../../bausteine/useNachladen";

/** Woran jede Rechnung „was ist frei, was ist offen" hängt, ausser an den Buchungen. */
const GELD = ["konten", "vertraege", "ruecklagen", "budgets", "kategorien", "fints", "depot"] as const;

/** Stand, frei und offen: jede Buchung zählt, sobald sich ihre Einordnung ändert. */
export const HAENGT_AM_GELD: Abhaengigkeit = { buchungen: { konten: "alle", ab: "einordnung" }, bereiche: GELD };

/** Dazu, was zu erledigen ist: Marker, Belege, Freigaben. */
export const HAENGT_AN_ALLEM: Abhaengigkeit = { buchungen: { konten: "alle", ab: "zeile" }, bereiche: [...GELD, "import"] };

export interface Frisch<T> {
  readonly stand: Nachgeladen<T>;
  readonly nochmal: () => void;
}

export function useFrisch<T>(laden: (() => Promise<T>) | null, schluessel: string, haengtAn: Abhaengigkeit): Frisch<T> {
  const [version, setVersion] = useState(0);
  const gezeigt = useRef<string | null>(null);
  const stand = useNachladen(laden, [schluessel, laden === null, version], { behalten: gezeigt.current === schluessel });
  const passt = gezeigt.current === schluessel;
  useEffect(() => {
    gezeigt.current = schluessel;
  }, [schluessel]);
  const nochmal = () => setVersion((v) => v + 1);
  useAenderung((m) => {
    if (betrifft(m, haengtAn)) nochmal();
  });
  return { stand: passt ? stand : { wert: null, laedt: laden !== null }, nochmal };
}

/**
 * Mehr Zeilen, als ein Aufruf hergibt, in mehreren holen. Gebraucht wird es nach einer
 * Änderung: `useSeitenweise` holt dann so viele neu, wie geladen waren, und das können mehr
 * sein als eine Seite. Nacheinander, und nur so weit, wie es Treffer gibt.
 */
export async function inSeiten<S extends { readonly treffer: number; readonly zeilen: readonly { readonly id: string }[] }>(
  holen: (seite: Seitenwahl) => Promise<S | null>,
  seite: Seitenwahl,
  hoechstens: number,
): Promise<S | null> {
  let alles = await holen({ ab: seite.ab, anzahl: Math.min(hoechstens, seite.anzahl) });
  for (let geholt = hoechstens; alles && geholt < seite.anzahl && seite.ab + geholt < alles.treffer; geholt += hoechstens) {
    const weiter = await holen({ ab: seite.ab + geholt, anzahl: Math.min(hoechstens, seite.anzahl - geholt) });
    if (!weiter) return null;
    const da = new Set(alles.zeilen.map((z) => z.id));
    alles = { ...weiter, zeilen: [...alles.zeilen, ...weiter.zeilen.filter((z) => !da.has(z.id))] };
  }
  return alles;
}
