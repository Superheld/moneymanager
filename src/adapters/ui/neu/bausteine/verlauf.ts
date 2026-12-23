// Der Zurück-Knopf des Handys und des Browsers: erst aus dem Blatt, dann zum vorigen Bereich.
//
// Die App hat keine Adressen und keinen Router. Der Zurück-Knopf fragt aber nur die
// Browser-History, und ohne einen Eintrag darin verlässt er die App. Hier steht deshalb die
// EINE Stelle, die Einträge schreibt: einen je Bereichswechsel und einen je offenem Blatt.
//
// **Der Stand der Oberfläche führt, die History zieht nach** (`abgleichen`). Ein Blatt
// schreibt nicht beim Öffnen einen Eintrag und nimmt ihn beim Schliessen zurück: `go(-1)`
// läuft verzögert, und schliesst ein Blatt, während das nächste aufgeht (oder baut React im
// StrictMode einen Effekt zweimal auf), nähme es den Eintrag des nächsten mit. Verglichen
// wird stattdessen, wie viele Blätter offen SIND und wie viele der Eintrag kennt.
//
// Die Einträge tragen nur, welcher Bereich offen ist und eine Kennung (`angabe`), nie einen
// Betrag oder Namen: die History überlebt im Browser das Sperren der App.

import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import type { BereichId } from "./rahmenKontext";

/** Wo man gerade ist. `alt`: die alte Oberfläche ist nur für diesen Bereich offen. */
export interface Ort {
  readonly bereich: BereichId;
  /** Was der Bereich zeigen soll, z. B. die Kennung eines Kontos. */
  readonly angabe?: string;
  readonly alt?: boolean;
  /** Das Training ist offen, aus den Einstellungen heraus (`TrainingBesuch.tsx`). */
  readonly training?: boolean;
}

interface Eintrag extends Ort {
  /** So viele Blätter sind an dieser Stelle offen. */
  readonly blatt: number;
  /** Der Bereich davor, damit der Pfeil zur Übersicht zurückgehen kann statt vorwärts. */
  readonly davor?: BereichId;
}

const FELD = "moneymanager";
const START: Eintrag = { bereich: "uebersicht", blatt: 0 };

let ort: Ort | null = null;
const hoerer = new Set<() => void>();
/** Die offenen Blätter, das oberste zuletzt; der Wert schliesst es. */
const blaetter: (() => void)[] = [];
const blatthoerer = new Set<() => void>();
/** Ein eigenes `go(…)` ist unterwegs; sein `popstate` ist keine Handlung des Nutzers. */
let unterwegs = false;
/** Ein Bereichswechsel, der wartet, bis die Einträge der Blätter weg sind. */
let anstehend: Eintrag | null = null;
let angemeldet = false;

function eintrag(): Eintrag {
  const e = (window.history.state as Record<string, unknown> | null)?.[FELD] as Eintrag | undefined;
  return e?.bereich ? e : START;
}

function schreiben(e: Eintrag): void {
  window.history.pushState({ [FELD]: e }, "");
}

function ortLesen(): Ort {
  ort ??= eintrag();
  return ort;
}

function gleich(a: Ort, b: Ort): boolean {
  return a.bereich === b.bereich && a.angabe === b.angabe && !!a.alt === !!b.alt && !!a.training === !!b.training;
}

function ortSetzen(neu: Ort): void {
  if (gleich(ortLesen(), neu)) return;
  ort = { bereich: neu.bereich, angabe: neu.angabe, alt: neu.alt, training: neu.training };
  for (const h of [...hoerer]) h();
}

function abgleichen(): void {
  if (unterwegs) return;
  const ziel = anstehend ? 0 : blaetter.length;
  const tiefe = eintrag().blatt;
  if (tiefe > ziel) {
    unterwegs = true;
    window.history.go(ziel - tiefe);
    return;
  }
  if (anstehend) {
    schreiben(anstehend);
    anstehend = null;
    abgleichen();
    return;
  }
  for (let n = tiefe + 1; n <= ziel; n++) schreiben({ ...eintrag(), blatt: n });
}

function beiPopstate(): void {
  if (unterwegs) {
    unterwegs = false;
    abgleichen();
    return;
  }
  const e = eintrag();
  for (const schliessen of blaetter.slice(e.blatt).reverse()) schliessen();
  ortSetzen(e);
  // Danach, wenn React gezeichnet hat: „Vorwärts" in ein Blatt, das es nicht mehr gibt, und
  // ein Blatt, das offen bleiben wollte, sind beides Unterschiede, die hier verschwinden.
  setTimeout(abgleichen, 0);
}

function anmelden(): void {
  if (angemeldet) return;
  angemeldet = true;
  window.addEventListener("popstate", beiPopstate);
  // Nach einem Neuladen steht der Eintrag eines Blatts noch da, das Blatt nicht.
  setTimeout(abgleichen, 0);
}

function abonnieren(h: () => void): () => void {
  anmelden();
  hoerer.add(h);
  return () => hoerer.delete(h);
}

export function useOrt(): Ort {
  return useSyncExternalStore(abonnieren, ortLesen, () => START);
}

/** Wie viele Blätter offen sind, ein Blatt im Blatt mitgezählt. */
export function blaetterOffen(): number {
  return blaetter.length;
}

export function blaetterAbonnieren(h: () => void): () => void {
  blatthoerer.add(h);
  return () => blatthoerer.delete(h);
}

/** Das oberste zuerst: so schliesst jedes, bevor das darunter mit ihm verschwindet. */
export function alleBlaetterSchliessen(): void {
  for (const schliessen of [...blaetter].reverse()) schliessen();
}

/** In einen Bereich wechseln. Offene Blätter schliessen dabei. */
export function gehe(ziel: Ort): void {
  anmelden();
  alleBlaetterSchliessen();
  const hier = ortLesen();
  if (gleich(hier, ziel)) return;
  anstehend = { ...ziel, blatt: 0, davor: hier.bereich };
  ortSetzen(ziel);
  abgleichen();
}

/** Dieselbe Stelle mit einer anderen Angabe: der Eintrag wird ersetzt, keiner kommt dazu. */
export function angabeErsetzen(angabe: string): void {
  anmelden();
  if (anstehend) anstehend = { ...anstehend, angabe };
  else if (!unterwegs) window.history.replaceState({ [FELD]: { ...eintrag(), angabe } }, "");
  ortSetzen({ ...ortLesen(), angabe });
}

/** Der Pfeil im Kopf. Liegt die Übersicht direkt davor, geht er zurück statt vorwärts. */
export function zurUebersicht(): void {
  const e = eintrag();
  if (!unterwegs && e.blatt === 0 && e.davor === "uebersicht") window.history.back();
  else gehe({ bereich: "uebersicht" });
}

/** Aus der alten Oberfläche dorthin zurück, wo man in der neuen war. */
export function altVerlassen(): void {
  if (ortLesen().alt) window.history.back();
}

/** Aus dem Training zurück in die Einstellungen. */
export function trainingVerlassen(): void {
  if (ortLesen().training) window.history.back();
}

/** Solange die Komponente gezeichnet ist, schliesst „Zurück" sie, bevor es weitergeht. */
export function useBlattImVerlauf(aufSchliessen: () => void): void {
  const aktuell = useRef(aufSchliessen);
  aktuell.current = aufSchliessen;
  // Vor dem Zeichnen, damit die Details neben dem Blatt schon wieder bedienbar sind, wenn beim
  // Schliessen der Fokus in sie zurückgeht.
  useLayoutEffect(() => {
    anmelden();
    const schliessen = () => aktuell.current();
    const melden = () => {
      for (const h of [...blatthoerer]) h();
      queueMicrotask(abgleichen);
    };
    blaetter.push(schliessen);
    melden();
    return () => {
      blaetter.splice(blaetter.indexOf(schliessen), 1);
      melden();
    };
  }, []);
}
