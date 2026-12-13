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
// - **Einzelne Zeilen abgleichen, ohne neu zu laden** (seit Leitung 11, `abgleichen`). Nach
//   einer Änderung, die Saldo und Reihenfolge nicht verschiebt (eine Kategorie, eine Notiz,
//   ein Vertrag — `Reichweite` in `application/aenderungsmeldung.ts`), fragt der Baustein
//   genau die geänderten Zeilen unter dem Filter nach, samt dem Kopf der Liste. Was
//   zurückkommt, ersetzt die geladene Fassung; eine gefragte Zeile, die nicht zurückkommt,
//   passt nicht mehr zum Filter und fällt heraus; der Kopf (Trefferzahl, Kategorien der
//   Filterleiste …) kommt aus der Antwort. Ob eine Zeile passt, entscheidet die Antwort — hier
//   wird nichts nachgerechnet. Nur wenn eine Zeile NEU in den Filter kam und ihre Stelle im
//   geladenen Teil liegt, lädt der Baustein ganz neu: einsortieren hiesse, die Reihenfolge
//   selbst zu kennen. Läuft gerade eine Seite, lädt er ebenfalls neu, statt eine ältere
//   Antwort zu flicken.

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

/** Die Antwort auf die Frage nach bestimmten Zeilen: die passenden mit ihrer Stelle unter den Treffern, und der Kopf. */
export interface Zeilenabgleich<Z, S> {
  readonly zeilen: readonly { readonly zeile: Z; readonly stelle: number }[];
  /** Was danach für die ganze Liste gilt — ersetzt dieselben Felder des Stands. */
  readonly kopf: Partial<Omit<S, "zeilen">>;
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
  /**
   * Die Zeilen `ids` neu fragen (`holen`, mit dem Filter des Bildschirms) und an ihre Stelle
   * setzen, erkannt an `zeilenId` (siehe oben). `holen` liefert `null`, wenn es die Liste
   * nicht mehr gibt — dann wird ganz neu geladen.
   */
  readonly abgleichen: (ids: readonly string[], holen: (ids: readonly string[]) => Promise<Zeilenabgleich<Z, S> | null>) => Promise<void>;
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
  const laeuft = useRef(false);
  // Abgleiche nacheinander: zwei schnelle Änderungen sollen ihre Antworten in der Reihenfolge setzen, in der sie gefragt wurden.
  const abgleichKette = useRef<Promise<void>>(Promise.resolve());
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
    laeuft.current = true;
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
    if (nummer === anfrage.current) {
      laeuft.current = false;
      setLaedt(false);
    }
  }

  const neuLaden = () => holen({ ab: 0, anzahl: Math.max(anzahl, standRef.current?.zeilen.length ?? 0) }, (_alt, neu) => neu);

  async function abgleichenJetzt(ids: readonly string[], holenZeilen: (ids: readonly string[]) => Promise<Zeilenabgleich<Z, S> | null>): Promise<void> {
    // Ohne Kennung gibt es nichts, woran eine Zeile ihre Stelle fände.
    if (!zeilenId) throw new Error("useSeitenweise: abgleichen braucht zeilenId");
    if (!standRef.current || laeuft.current) return neuLaden();
    const nummer = anfrage.current;
    let antwort: Zeilenabgleich<Z, S> | null;
    try {
      antwort = await holenZeilen(ids);
    } catch (e) {
      fehlerMelden(e);
      return;
    }
    // Eine Seite, die inzwischen gefragt wurde, bringt den frischeren Stand.
    if (nummer !== anfrage.current) return;
    const alt = standRef.current;
    if (!antwort || !alt) return neuLaden();
    const gefragt = new Set(ids);
    const neu = new Map(antwort.zeilen.map((z) => [zeilenId(z.zeile), z] as const));
    const zeilen = alt.zeilen.flatMap((z) => {
      const id = zeilenId(z);
      if (id === undefined || !gefragt.has(id)) return [z];
      const frisch = neu.get(id);
      return frisch ? [frisch.zeile] : [];
    });
    // Neu im Filter: liegt ihre Stelle im geladenen Teil — oder war alles geladen —, gehört sie
    // sichtbar dazu, und wohin, weiss nur die Liste selbst. Dahinter kommt sie mit „Weitere laden".
    const geladen = new Set(alt.zeilen.map(zeilenId));
    const allesGeladen = alt.zeilen.length >= alt.treffer;
    if (antwort.zeilen.some((z) => !geladen.has(zeilenId(z.zeile)) && (allesGeladen || z.stelle < zeilen.length))) return neuLaden();
    const abgeglichen = { ...alt, ...antwort.kopf, zeilen } as S;
    standRef.current = abgeglichen;
    setStand(abgeglichen);
  }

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
    abgleichen: (ids, holenZeilen) => {
      const naechster = abgleichKette.current.then(() => abgleichenJetzt(ids, holenZeilen));
      abgleichKette.current = naechster.catch(() => undefined);
      return naechster;
    },
  };
}
