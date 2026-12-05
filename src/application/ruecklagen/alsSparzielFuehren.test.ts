// Der Altbestand wird auf ausdrücklichen Wunsch ein Sparziel ohne Kategorie. Geprüft: dass
// nichts ohne den Wunsch umgestellt wird, dass die Umstellung ab `heute` gilt, dass der
// Stand davor und danach derselbe ist, dass alte Ausbuchungen bleiben, was sie waren —
// und dass die Rücklage danach abgeschlossen statt ausgebucht wird.
// Alle Werte erfunden, die Namen gelten je Testfall.

import { describe, expect, it } from "vitest";
import { anspruchAm, istAltbestand, nimmtZuordnungenAn, type Ruecklage } from "../../core";
import type { RuecklagenRepository, RuecklagenAusbuchung } from "../ports";
import type { BudgetanspruchDeps } from "../kontobelegung";
import { ruecklageAbschliessen } from "./ruecklageAbschliessen";
import { ruecklageAktualisieren, ruecklageAusbuchen } from "./ruecklagenPflege";
import { ruecklagenGeschichte } from "./ruecklagensichten";

/** Frei 40,00 im Monat seit Januar, ohne Kategorie und ohne Fundfenster: Altbestand. */
const ALT: Ruecklage = { id: "r-quelm", bezeichnung: "Quelmar", beginn: "2026-01-01", raten: [{ abMonat: "2026-01", betrag: 4000 }] };
const EINGABE = { bezeichnung: "Quelmar", rate: 4000, beginn: "2026-01-01" };
/** Ein früher Zyklus, der mit einer Ausbuchung ohne Buchung und ohne Betrag endete. */
const AUSBUCHUNG: RuecklagenAusbuchung = {
  id: "a-quelm", ruecklageId: "r-quelm", datum: "2026-03-15", betrag: 0, zyklusBeginn: "2025-10-01", zyklusRate: 3000,
};

function aufbau(start: Ruecklage = ALT) {
  const daten: Ruecklage[] = [start];
  const ausbuchungen: RuecklagenAusbuchung[] = [{ ...AUSBUCHUNG }];
  const repo = {
    alle: async () => daten.filter((x) => !x.beendetAm),
    beendete: async () => [],
    ausbuchungen: async () => [...ausbuchungen],
    ausbuchungSpeichern: async (a: RuecklagenAusbuchung) => { ausbuchungen.push(a); },
    speichern: async (x: Ruecklage) => { daten[daten.findIndex((y) => y.id === x.id)] = x; },
    rateSpeichern: async () => {},
  } as unknown as RuecklagenRepository;
  return { repo, daten, ausbuchungen };
}

describe("als Sparziel führen", () => {
  it("stellt ohne den Wunsch nichts um — der Altbestand bleibt einer", async () => {
    const { repo, daten } = aufbau();
    await ruecklageAktualisieren(repo, "r-quelm", EINGABE, "2026-06-10");
    expect(istAltbestand(daten[0])).toBe(true);
  });

  it("setzt mit dem Wunsch das Fundfenster auf heute — und nimmt dann Zuordnungen an", async () => {
    const { repo, daten } = aufbau();
    await ruecklageAktualisieren(repo, "r-quelm", { ...EINGABE, alsSparzielFuehren: true }, "2026-06-10");
    expect(daten[0].findetAb).toBe("2026-06-10");
    expect(daten[0].kategorieId).toBeUndefined();
    expect(istAltbestand(daten[0])).toBe(false);
    expect(nimmtZuordnungenAn(daten[0])).toBe(true);
  });

  it("lässt den Stand vor und nach der Umstellung gleich — an jedem Tag", async () => {
    const { repo, daten, ausbuchungen } = aufbau();
    const stand = (am: string) => anspruchAm(daten[0], am, { abschluesse: ausbuchungen });
    const tage = ["2026-02-10", "2026-03-20", "2026-06-09", "2026-06-10", "2026-09-01"];
    const davor = tage.map(stand);
    expect(davor.some((x) => x > 0)).toBe(true);
    await ruecklageAktualisieren(repo, "r-quelm", { ...EINGABE, alsSparzielFuehren: true }, "2026-06-10");
    expect(tage.map(stand)).toEqual(davor);
  });

  it("zeigt eine frühere Ausbuchung nach der Umstellung weiter als Ausbuchung", async () => {
    const { repo, daten, ausbuchungen } = aufbau();
    const zeile = () => ruecklagenGeschichte(ausbuchungen, [], [], [], { ruecklagen: daten, entnahmen: new Map() })[0];
    expect(zeile().abschluss).toBe(false);
    await ruecklageAktualisieren(repo, "r-quelm", { ...EINGABE, alsSparzielFuehren: true }, "2026-06-10");
    expect(zeile().abschluss).toBe(false);
  });

  it("schliesst die umgestellte Rücklage ab, statt sie auszubuchen", async () => {
    const { repo, daten, ausbuchungen } = aufbau();
    await ruecklageAktualisieren(repo, "r-quelm", { ...EINGABE, alsSparzielFuehren: true }, "2026-06-10");
    const alle = <T,>(xs: readonly T[]) => ({ alle: async () => [...xs] });
    const deps = {
      ledger: alle([]), budgetRepo: alle([]), kategorieRepo: alle([]), zuordnungRepo: alle([]), ruecklagenzuordnungRepo: alle([]),
      ruecklagenRepo: repo,
    } as unknown as BudgetanspruchDeps;
    await expect(ruecklageAbschliessen(deps, "r-quelm", { datum: "2026-06-10", folge: "ende" }, "2026-06-10")).resolves.toBeDefined();
    expect(ausbuchungen[ausbuchungen.length - 1]).toMatchObject({ betrag: 0, zyklusBeginn: "2026-01-01" });
    expect(daten[0].beendetAm).toBe("2026-06-10");
    await expect(
      ruecklageAusbuchen(repo, { alle: async () => [] } as never, daten[0], { datum: "2026-06-11" }),
    ).rejects.toThrow("ruecklage.abschliessenStattAusbuchen");
  });

  it("weist den Wunsch ab, wo es nichts umzustellen gibt", async () => {
    const { repo } = aufbau({ ...ALT, findetAb: "2026-01-01" });
    await expect(ruecklageAktualisieren(repo, "r-quelm", { ...EINGABE, alsSparzielFuehren: true }, "2026-06-10")).rejects.toThrow("ruecklage.keinAltbestand");
  });
});
