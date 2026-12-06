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

export function leitungsattrappe(dienste: Record<string, unknown>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (eingabe, init) => {
    const name = decodeURIComponent(new URL(String(eingabe)).pathname.replace("/api/aufruf/", ""));
    const aufruf = dienste[name];
    if (typeof aufruf !== "function") return new Response('{"fehler":"unbekannter Aufruf"}', { status: 404 });
    try {
      const argumente = dekodieren(String(init?.body ?? "[]")) as unknown[];
      return new Response(kodieren(await Reflect.apply(aufruf, undefined, argumente)), { status: 200 });
    } catch (e) {
      if (e instanceof FachlicherFehler) return new Response(`{"fehler":${fehlerKodieren(e)}}`, { status: 422 });
      return new Response('{"fehler":"Interner Fehler"}', { status: 500 });
    }
  });
}
