// Wie oft der Abgleich den Empfänger normalisiert — gezählt, nicht gestoppt.
//
// Der Abgleich läuft bei jedem Start und nach jedem vollen Schreibweg über jede Zahlung und
// jede Regel. Das Normalisieren des Empfängers ist darin der teuerste Schritt und hängt nur
// an der Zahlung. Rutscht es zurück in die Schleife über die Regeln, bleibt jedes Ergebnis
// richtig und kein anderer Test wird rot — nur der Start wird mit jedem Vertrag langsamer.
//
// Eigene Datei, weil `vi.mock` für die ganze Datei gilt.

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Zahlungsspur } from "../buchung/zahlungsspur";

const zaehler = vi.hoisted(() => ({ aufrufe: 0 }));
vi.mock("../basis/gegenpartei", async (original) => {
  const echt = await original<typeof import("../basis/gegenpartei")>();
  return {
    ...echt,
    anbieterSchluessel: (name: string) => {
      zaehler.aufrufe++;
      return echt.anbieterSchluessel(name);
    },
  };
});

import { zuordnungAbgleich, type Vertragserkennung } from "./vertragZuordnung";

const spuren: Zahlungsspur[] = Array.from({ length: 5 }, (_, i) => ({
  id: `b${i}`,
  datum: "2026-05-10",
  betrag: -1000,
  gegenpartei: `Ohlert ${"abcde"[i]} GmbH`,
  kontoId: "k1",
  charakter: "Aufwand",
}));

/** Regeln, die nichts treffen — jede braucht dafür die normalisierte Form. */
const regeln = (anzahl: number): Vertragserkennung[] =>
  Array.from({ length: anzahl }, (_, i) => ({
    vertragId: `v${i}`,
    merkmale: [{ art: "empfaenger", muster: `fremd${i}*` }],
  }));

describe("zuordnungAbgleich — Aufwand", () => {
  beforeEach(() => { zaehler.aufrufe = 0; });

  it("normalisiert den Empfänger je Zahlung einmal, egal wie viele Regeln es gibt", () => {
    zuordnungAbgleich(regeln(1), spuren, []);
    expect(zaehler.aufrufe).toBe(spuren.length);

    zaehler.aufrufe = 0;
    zuordnungAbgleich(regeln(30), spuren, []);
    expect(zaehler.aufrufe).toBe(spuren.length);
  });

  it("benutzt die Form einer Zahlung nicht für die nächste", () => {
    const treffer: Vertragserkennung = { vertragId: "v-c", merkmale: [{ art: "empfaenger", muster: "ohlert c" }] };
    expect(zuordnungAbgleich([...regeln(3), treffer], spuren, []).setzen).toEqual([
      { istbuchungId: "b2", vertragId: "v-c", herkunft: "automatisch" },
    ]);
  });
});
