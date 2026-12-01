// Wer nimmt eine Zuordnung an, und wer wird noch ausgebucht — seit die Kategorie einer
// Rücklage freiwillig ist (2026-12-01). Alle Werte erfunden, die Namen gelten je Testfall.

import { describe, expect, it } from "vitest";
import type { Kategorie } from "../kategorien/kategorie";
import type { Ruecklage } from "./ruecklage";
import { fremdeRuecklagen, istAltbestand, nimmtZuordnungenAn, waehlbareRuecklagen } from "./zuordnung";

const KATEGORIEN: Kategorie[] = [
  { id: "k-halm", name: "Halmstedt", defaultCharakter: "Aufwand" },
  { id: "k-orbe", name: "Orbeck", defaultCharakter: "Aufwand" },
];
const basis = { ziel: 60000, fristMonate: 12, beginn: "2026-01-01" };
const MIT: Ruecklage = { ...basis, id: "r-mit", bezeichnung: "Vessin", kategorieId: "k-halm", findetAb: "2026-01-01" };
/** Ein Sparziel ohne Kategorie: es hat sein Fundfenster ab Beginn. */
const OHNE: Ruecklage = { ...basis, id: "r-ohne", bezeichnung: "Kaimund", findetAb: "2026-01-01" };
/** Von Hand angelegt, bevor Rücklagen ihre Ausgaben fanden: weder Kategorie noch Fundfenster. */
const ALT: Ruecklage = { ...basis, id: "r-alt", bezeichnung: "Tessow" };
const WERT: Ruecklage = {
  ...basis, id: "r-wert", bezeichnung: "Lüdrich", gruppe: "wertverlust", findetAb: "2026-01-01",
  kauf: { datum: "2026-01-01", preis: 60000, nutzungsdauerMonate: 12 },
};
const ALLE = [MIT, OHNE, ALT, WERT];

describe("Rücklage ohne Kategorie", () => {
  it("ist nur Altbestand, wenn ihr auch das Fundfenster fehlt", () => {
    expect(ALLE.filter(istAltbestand).map((r) => r.id)).toEqual(["r-alt"]);
  });

  it("nimmt als Sparziel Zuordnungen an — der Altbestand und ein Wertverlust nicht", () => {
    expect(ALLE.filter(nimmtZuordnungenAn).map((r) => r.id)).toEqual(["r-mit", "r-ohne"]);
  });

  it("steht für jeden Anteil unter den weiteren, nie an einer Kategorie", () => {
    expect(waehlbareRuecklagen(KATEGORIEN, ALLE, "k-halm").map((r) => r.id)).toEqual(["r-mit"]);
    expect(fremdeRuecklagen(KATEGORIEN, ALLE, "k-halm", "2026-03-04").map((r) => r.id)).toEqual(["r-ohne"]);
    expect(fremdeRuecklagen(KATEGORIEN, ALLE, "k-orbe", "2026-03-04").map((r) => r.id)).toEqual(["r-ohne", "r-mit"]);
  });

  it("steht nicht zur Wahl für eine Buchung vor ihrem Beginn", () => {
    expect(fremdeRuecklagen(KATEGORIEN, [OHNE], "k-orbe", "2025-12-30")).toEqual([]);
  });
});
