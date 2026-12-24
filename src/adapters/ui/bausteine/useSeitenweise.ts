// Eine lange Liste seitenweise holen — neueste zuerst, „Weitere laden" hängt an.
//
// Seit 2026-12-07 kommt keine Liste, die mit dem Bestand wächst, mehr ganz über die Tür:
// der Kontoauszug und die Herkunft der Zeilen eines Kontos liefern einen Ausschnitt, und
// Suche und Filter laufen dort, wo die Daten liegen, über ALLE Zeilen (Regel in
// `../CLAUDE.md`, „Die Oberfläche zeigt nur an"). Zwei Bereiche brauchen dafür dasselbe,
// deshalb ein Baustein:
//
// - **Ein Schlüssel und ein Filter, zwei Arten von Wechsel.** Wechselt der `schluessel`
//   (ein anderes Konto), ist die alte Liste weg, bis die neue da ist — stehen zu lassen,
//   was zu einem anderen Konto gehört, hiesse dessen Stand und Zeilen für die des neuen
//   auszugeben. Ändert sich nur der `filter`, bleiben die alten Zeilen stehen, bis die
//   neuen kommen: sonst flackerte die Tabelle bei jedem getippten Buchstaben weg.
//   Beide Male beginnt die Liste wieder bei der ersten Seite.
// - **„Weitere laden" hängt an**, ab der Zahl der geladenen Zeilen. Schreibt zwischen zwei
//   Seiten jemand anderes etwas hinzu, verschiebt sich die Position um diese Zeile; eine
//   Zeile, die damit zweimal käme, lässt `zeilenId` weg.
// - **Neu laden holt so viel, wie geladen war**, in einem Aufruf. Nach einer Änderung (eine
//   Kategorie gesetzt, eine Buchung gelöscht) soll die Liste dort stehen bleiben, wo man
//   war, und nicht auf die erste Seite zurückspringen.
// - **Die jüngste Frage gewinnt**, und ein Fehler wird gemeldet (`fehlerMelden`), wie bei
//   `useNachladen`.

import { useEffect, useRef, useState } from "react";
import type { Seitenwahl } from "../../../application";
import { fehlerMelden } from "./Meldungen";

/** Wie viele Zeilen eine Seite hat, wenn der Aufrufer nichts anderes sagt. */
export const SEITE = 100;

/** Was eine Seite mindestens trägt: ihre Zeilen und wie viele es insgesamt gibt. */
export interface Ausschnitt<Z> {
  readonly zeilen: readonly Z[];
  readonly treffer: number;
}

export interface Seitenweise<Z, S extends Ausschnitt<Z>> {
  /** Die jüngste Antwort, ihre `zeilen` ersetzt durch alle bisher geladenen. `null` bis zur ersten. */
  readonly stand: S | null;
  /** Es läuft eine Anfrage. */
  readonly laedt: boolean;
  /** Es gibt mehr Treffer, als geladen sind. */
  readonly weitere: boolean;
  readonly weitereLaden: () => void;
  /** Dieselben Zeilen neu holen, so viele wie geladen sind — nach einer Änderung. */
  readonly neuLaden: () => Promise<void>;
}

export function useSeitenweise<Z, S extends Ausschnitt<Z>>(
  laden: ((seite: Seitenwahl) => Promise<S | null>) | null,
  {
    schluessel,
    filter,
    anzahl = SEITE,
    zeilenId,
  }: {
    /** Wovon die Liste handelt (ein Konto). Wechselt er, beginnt sie leer. */
    schluessel: string;
    /** Wonach gefiltert wird. Ändert sich etwas davon, beginnt sie bei der ersten Seite. */
    filter: readonly unknown[];
    anzahl?: number;
    /** Woran eine Zeile zu erkennen ist, damit sie beim Anhängen nicht zweimal steht. */
    zeilenId?: (z: Z) => string | undefined;
  },
): Seitenweise<Z, S> {
  const [stand, setStand] = useState<S | null>(null);
  const [laedt, setLaedt] = useState(laden !== null);
  // Die Rückrufe unten lesen den jüngsten Stand und die jüngste Ladefunktion, nicht die
  // vom Rendern, in dem sie entstanden sind.
  const ladenRef = useRef(laden);
  ladenRef.current = laden;
  const standRef = useRef(stand);
  standRef.current = stand;
  const anfrage = useRef(0);
  const schluesselVorher = useRef<string | null>(null);

  async function holen(seite: Seitenwahl, verbinden: (alt: S | null, neu: S | null) => S | null): Promise<void> {
    const f = ladenRef.current;
    const nummer = ++anfrage.current;
    if (!f) {
      setStand(null);
      setLaedt(false);
      return;
    }
    setLaedt(true);
    try {
      const neu = await f(seite);
      if (nummer !== anfrage.current) return;
      const verbunden = verbinden(standRef.current, neu);
      standRef.current = verbunden;
      setStand(verbunden);
    } catch (e) {
      if (nummer !== anfrage.current) return;
      fehlerMelden(e);
    }
    if (nummer === anfrage.current) setLaedt(false);
  }

  const neuLaden = () => holen({ ab: 0, anzahl: Math.max(anzahl, standRef.current?.zeilen.length ?? 0) }, (_alt, neu) => neu);

  useEffect(() => {
    if (schluesselVorher.current !== schluessel) setStand(null);
    schluesselVorher.current = schluessel;
    void holen({ ab: 0, anzahl }, (_alt, neu) => neu);
  }, [schluessel, laden === null, anzahl, ...filter]);

  const weitere = !!stand && stand.zeilen.length < stand.treffer;

  return {
    stand,
    laedt,
    weitere,
    weitereLaden: () => {
      const jetzt = standRef.current;
      if (!jetzt) return;
      void holen({ ab: jetzt.zeilen.length, anzahl }, (alt, neu) => {
        if (!neu) return neu;
        if (!alt) return neu;
        const da = zeilenId ? new Set(alt.zeilen.map(zeilenId).filter((x) => x !== undefined)) : null;
        const dazu = da ? neu.zeilen.filter((z) => { const id = zeilenId!(z); return id === undefined || !da.has(id); }) : neu.zeilen;
        return { ...neu, zeilen: [...alt.zeilen, ...dazu] } as S;
      });
    },
    neuLaden,
  };
}
