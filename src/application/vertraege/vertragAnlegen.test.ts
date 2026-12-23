import { describe, it, expect } from "vitest";
import { euroZuCent, regelnAusVertraegen, type Vertrag } from "../../core";
import type { VertragRepository } from "../ports";
import { vertragAktualisieren, vertragAnlegen, vertragLoeschen, type VertragEingabe } from "./vertragAnlegen";

function memVertrag(): VertragRepository & { daten: Vertrag[] } {
  const daten: Vertrag[] = [];
  return {
    daten,
    async alle() { return [...daten]; },
    async speichern(v) { const i = daten.findIndex((x) => x.id === v.id); if (i >= 0) daten[i] = v; else daten.push(v); },
    async loeschen(id) { const i = daten.findIndex((x) => x.id === id); if (i >= 0) daten.splice(i, 1); },
  };
}
function eingabe(over: Partial<VertragEingabe> = {}): VertragEingabe {
  return {
    anbieter: "Petrossen",
    beginn: "2026-01-01",
    verlaengerung: "automatisch",
    verlaengerungMonate: 12,
    betrag: euroZuCent(60),
    rhythmus: "monatlich",
    charakter: "Aufwand",
    ...over,
  };
}

describe("vertragAnlegen", () => {
  it("schreibt den Vertrag samt Zahlung; die Regel der Planung wird aus ihm gebaut", async () => {
    const vr = memVertrag();
    const { vertrag, regel } = await vertragAnlegen(vr, eingabe());
    expect(vr.daten).toHaveLength(1);
    expect(regelnAusVertraegen(vr.daten)).toHaveLength(1);
    expect(regel.vertragId).toBe(vertrag.id);
    // Aufwand → negativer Betrag
    expect(regel.betrag).toBe(euroZuCent(-60));
    expect(regel.startdatum).toBe("2026-01-01");
  });

  it("nutzt ersteZahlung als Regel-Start, wenn gesetzt", async () => {
    const vr = memVertrag();
    const { regel } = await vertragAnlegen(vr, eingabe({ ersteZahlung: "2026-02-15" }));
    expect(regel.startdatum).toBe("2026-02-15");
  });

  it("verwirft verlaengerungMonate, wenn nicht automatisch verlängert", async () => {
    const vr = memVertrag();
    const { vertrag } = await vertragAnlegen(vr, eingabe({ verlaengerung: "keine", verlaengerungMonate: 12 }));
    expect(vertrag.verlaengerungMonate).toBeUndefined();
  });

  it("validiert Anbieter, Beginn-Datum und Betrag", async () => {
    const vr = memVertrag();
    await expect(vertragAnlegen(vr, eingabe({ anbieter: " " }))).rejects.toThrow("anbieter.fehlt");
    await expect(vertragAnlegen(vr, eingabe({ beginn: "2026" }))).rejects.toThrow("beginn.ungueltig");
    await expect(vertragAnlegen(vr, eingabe({ betrag: euroZuCent(0) }))).rejects.toThrow("betrag.groesserNull");
  });
});

describe("vertragAktualisieren / vertragLoeschen", () => {
  it("behält die Id und aktualisiert die Zahlung", async () => {
    const vr = memVertrag();
    const { vertrag, regel } = await vertragAnlegen(vr, eingabe());
    const { vertrag: v2, regel: r2 } = await vertragAktualisieren(vr, vertrag.id, eingabe({ betrag: euroZuCent(75) }));
    expect(v2.id).toBe(vertrag.id);
    expect(r2.id).toBe(regel.id);
    expect(r2.betrag).toBe(euroZuCent(-75));
    expect(vr.daten).toHaveLength(1);
    expect(regelnAusVertraegen(vr.daten)).toHaveLength(1);
  });

  it("löscht den Vertrag und mit ihm seine Zahlung", async () => {
    const vr = memVertrag();
    const { vertrag } = await vertragAnlegen(vr, eingabe());
    await vertragLoeschen(vr, vertrag.id);
    expect(vr.daten).toHaveLength(0);
  });
});

describe("Kündigen — das Vertragsende", () => {
  it("schreibt das Ende an den Vertrag, und die Regel der Planung nimmt es von dort", async () => {
    const vr = memVertrag();
    const { vertrag } = await vertragAnlegen(vr, eingabe());
    const { vertrag: v2, regel } = await vertragAktualisieren(vr, vertrag.id, eingabe({ ende: "2026-03-31" }));
    expect(v2.ende).toBe("2026-03-31");
    expect(regel.vertragsende).toBe("2026-03-31");
  });

  it("ein geleertes Ende nimmt die Kündigung zurück", async () => {
    const vr = memVertrag();
    const { vertrag } = await vertragAnlegen(vr, eingabe({ ende: "2026-03-31" }));
    const { vertrag: v2 } = await vertragAktualisieren(vr, vertrag.id, eingabe({ ende: "" }));
    expect(v2.ende).toBeUndefined();
  });

  it("weist ein Ende in falscher Form und eines vor dem Beginn ab", async () => {
    const vr = memVertrag();
    await expect(vertragAnlegen(vr, eingabe({ ende: "31.03.2026" }))).rejects.toThrow("ende.ungueltig");
    await expect(vertragAnlegen(vr, eingabe({ ende: "2025-12-31" }))).rejects.toThrow("ende.vorBeginn");
  });

  it("ein Ende am Tag des Beginns ist erlaubt", async () => {
    const vr = memVertrag();
    const { vertrag } = await vertragAnlegen(vr, eingabe({ ende: "2026-01-01" }));
    expect(vertrag.ende).toBe("2026-01-01");
  });
});

describe("vertragAktualisieren — was die Eingabe nicht nennt", () => {
  /** Ein Vertrag, an dem jedes freiwillige Feld etwas trägt. */
  const voll = () =>
    eingabe({
      vertragsnummer: "A-1", notizen: "Tarif im Mai prüfen", inhaberId: "p1", mindestlaufzeitMonate: 24,
      kuendigungsfristMonate: 3, art: "dauervertrag", ende: "2027-12-31", ersteZahlung: "2026-02-15",
      charakter: "Umschichtung", kategorieId: "kat-1", kontoId: "k1", gegenkontoId: "k2",
    });

  it("lässt Vertragsnummer und Notizen stehen, ob der Schlüssel fehlt oder undefined trägt", async () => {
    const vr = memVertrag();
    const { vertrag } = await vertragAnlegen(vr, voll());
    const ohne = voll();
    delete ohne.vertragsnummer;
    delete ohne.notizen;
    await vertragAktualisieren(vr, vertrag.id, ohne);
    expect(vr.daten[0]).toEqual(vertrag);
    await vertragAktualisieren(vr, vertrag.id, { ...voll(), vertragsnummer: undefined, notizen: undefined });
    expect(vr.daten[0]).toEqual(vertrag);
  });

  it("ein leerer Text leert Vertragsnummer und Notizen", async () => {
    const vr = memVertrag();
    const { vertrag } = await vertragAnlegen(vr, voll());
    const { vertrag: v2 } = await vertragAktualisieren(vr, vertrag.id, { ...voll(), vertragsnummer: "", notizen: " " });
    expect(v2.vertragsnummer).toBeUndefined();
    expect(v2.notizen).toBeUndefined();
  });

  it("lässt jedes freiwillige Feld stehen, dessen Schlüssel fehlt", async () => {
    const vr = memVertrag();
    const vertrag = { ...(await vertragAnlegen(vr, voll())).vertrag, behaltenZum: "2027-01-01" };
    await vr.speichern(vertrag);
    await vertragAktualisieren(vr, vertrag.id, {
      anbieter: "Petrossen", beginn: "2026-01-01", verlaengerung: "automatisch",
      betrag: euroZuCent(60), rhythmus: "monatlich", charakter: "Umschichtung",
    });
    expect(vr.daten[0]).toEqual(vertrag);
  });

  // So schickt die Maske ein geleertes Feld: der Schlüssel steht da, der Wert ist undefined.
  it("leert ein Feld der Maske, das ausdrücklich undefined trägt", async () => {
    const vr = memVertrag();
    const { vertrag } = await vertragAnlegen(vr, voll());
    const { vertrag: v2 } = await vertragAktualisieren(vr, vertrag.id, {
      ...voll(), inhaberId: undefined, mindestlaufzeitMonate: undefined, kuendigungsfristMonate: undefined,
      verlaengerungMonate: undefined, ende: undefined, kategorieId: undefined, kontoId: undefined, gegenkontoId: undefined,
    });
    for (const feld of ["inhaberId", "mindestlaufzeitMonate", "kuendigungsfristMonate", "verlaengerungMonate", "ende", "kategorieId"] as const) {
      expect(v2[feld], feld).toBeUndefined();
    }
    expect(v2.zahlung?.kontoId).toBeUndefined();
    expect(v2.zahlung?.gegenkontoId).toBeUndefined();
  });

  it("ein Gerät, das den Tag nicht mitschickt, wechselt den Turnus wie bisher", async () => {
    const vr = memVertrag();
    const { vertrag } = await vertragAnlegen(vr, eingabe());
    const { vertrag: v2 } = await vertragAktualisieren(vr, vertrag.id, eingabe({ rhythmus: "jaehrlich" }));
    expect(v2.zahlung).toMatchObject({ rhythmus: "jaehrlich" });
    expect(v2.zahlung?.turnusSeit).toBeUndefined();
    await expect(vertragAktualisieren(vr, vertrag.id, eingabe(), undefined, "morgen")).rejects.toThrow("datum.ungueltig");
  });

  it("weist einen unbekannten Vertrag ab, statt ihn neu anzulegen", async () => {
    const vr = memVertrag();
    await expect(vertragAktualisieren(vr, "v-weg", eingabe())).rejects.toThrow("vertrag.unbekannt");
    expect(vr.daten).toHaveLength(0);
  });
});
