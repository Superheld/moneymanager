// Ein Server im Prozess, für UI-Tests im Server-Betrieb.
//
// Ersetzt `fetch` durch eine Funktion, die den Aufruf der Leitung entgegennimmt, die Funktion
// gleichen Namens aus `dienste` ausführt (gegen die Test-Datenbank) und die Antwort so
// kodiert, wie der echte Server es tut. Damit läuft die Oberfläche im Server-Betrieb durch
// Weiche, Kodierung und Client — nur das Netz fehlt. Der echte Weg über HTTP steht in
// `server/client.test.ts`.
//
// Lokal und „Server“ teilen sich im Test eine Datenbank; wer prüfen will, dass etwas über
// die Leitung ging und nicht lokal, zählt die Aufrufe (`vi.spyOn(...).mock.calls`).

import { vi } from "vitest";
import { FachlicherFehler } from "../application";
import { dekodieren, fehlerKodieren, kodieren } from "../adapters/leitung/kodierung";
import { meldungZu } from "../adapters/aenderungen";

export function leitungsattrappe(dienste: Record<string, unknown>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (eingabe, init) => {
    const name = decodeURIComponent(new URL(String(eingabe)).pathname.replace("/api/aufruf/", ""));
    const aufruf = dienste[name];
    if (typeof aufruf !== "function") return new Response('{"fehler":"unbekannter Aufruf"}', { status: 404 });
    try {
      const argumente = dekodieren(String(init?.body ?? "[]")) as unknown[];
      return await imUmschlag(name, aufruf as (...a: never[]) => unknown, argumente);
    } catch (e) {
      if (e instanceof FachlicherFehler) return new Response(`{"fehler":${fehlerKodieren(e)}}`, { status: 422 });
      return new Response('{"fehler":"Interner Fehler"}', { status: 500 });
    }
  });
}

/**
 * Führt einen Aufruf aus und antwortet im Umschlag wie der echte Server (`server/leitung.ts`,
 * seit Leitung 11): das Ergebnis und die Änderungsmeldung, die am Versprechen des Aufrufs hängt.
 */
export async function imUmschlag(name: string, aufruf: (...a: never[]) => unknown, argumente: unknown[]): Promise<Response> {
  const versprechen = Reflect.apply(aufruf, undefined, argumente);
  const ergebnis = await versprechen;
  const aenderung = (await meldungZu(name, versprechen)) ?? null;
  return new Response(kodieren({ ergebnis, aenderung }), { status: 200 });
}

/** Eine fest gespielte Antwort auf `/api/aufruf/…` im Umschlag — ohne Meldung, wie bei einem Lesen. */
export function aufrufantwort(ergebnis: unknown): Response {
  return new Response(kodieren({ ergebnis, aenderung: null }), { status: 200 });
}
