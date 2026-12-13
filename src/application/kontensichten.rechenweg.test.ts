// Der Rechenweg der Kontoliste, ohne Zeitmessung: jede Regel des Kerns bekommt je Konto nur
// dessen Buchungen und Anker.
//
// `kontenLaden` rechnete bis Leitung 10 jede Regel über den ganzen Bestand und für die
// Lücken über jedes Ankerpaar mal jede Buchung. Ob es schnell ist, misst kein Test
// verlässlich; ob es den ganzen Bestand je Konto noch einmal durchgeht, lässt sich aber
// zählen — an dem, was die Regeln hereinbekommen. Die Werte selbst prüft
// `adapters/kontenliste.test.ts` gegen die alte Rechnung.

import { describe, expect, it, vi } from "vitest";
import type * as Kern from "../core";

const kern = vi.hoisted(() => ({ aufrufe: [] as { regel: string; kontoId: string; kontenDerEingabe: string[]; anzahl: number }[] }));
vi.mock("../core", async (original) => {
  const echt = await original<typeof Kern>();
  // Je Regel, für welches Konto sie gefragt wurde und von welchen Konten ihre Eingabe stammt.
  const mitschreiben =
    <A extends unknown[], R>(regel: string, f: (...a: A) => R, wer: (...a: A) => { kontoId: string; eingabe: readonly { kontoId: string }[] }) =>
    (...a: A): R => {
      const { kontoId, eingabe } = wer(...a);
      kern.aufrufe.push({ regel, kontoId, kontenDerEingabe: [...new Set(eingabe.map((x) => x.kontoId))], anzahl: eingabe.length });
      return f(...a);
    };
  return {
    ...echt,
    istSummeKonto: mitschreiben("istSummeKonto", echt.istSummeKonto, (b, kontoId) => ({ kontoId, eingabe: b })),
    realerKontostand: mitschreiben("realerKontostand", echt.realerKontostand, (k, b) => ({ kontoId: k.id, eingabe: b })),
    juengsterAnker: mitschreiben("juengsterAnker", echt.juengsterAnker, (a, kontoId) => ({ kontoId, eingabe: a })),
    ankerAbweichung: mitschreiben("ankerAbweichung", echt.ankerAbweichung, (k, b) => ({ kontoId: k.id, eingabe: b })),
    abweichungsfenster: mitschreiben("abweichungsfenster", echt.abweichungsfenster, (b, _a, kontoId) => ({ kontoId, eingabe: b })),
    anfangsbestandAusAnker: mitschreiben("anfangsbestandAusAnker", echt.anfangsbestandAusAnker, (b, a) => ({ kontoId: a.kontoId, eingabe: b })),
  };
});

import { kontenLaden, type KontenDeps } from "./kontensichten";
import type { IstBuchung, Kontostandsanker, Zahlungskonto } from "../core";

const konto = (id: string): Zahlungskonto => ({ id, bezeichnung: id, typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 1000 });
const KONTEN = ["k-eins", "k-zwei", "k-drei"].map(konto);

function buchung(id: string, kontoId: string, betrag: number, datum: string, gegen?: string): IstBuchung {
  return { id, datum, betrag, kontoId, charakter: gegen ? "Umschichtung" : "Aufwand", quelle: "manuell", ...(gegen ? { gegenkontoId: gegen, transferId: `t-${id}` } : {}) };
}

/** Buchungen auf allen drei Konten, darunter eine Umbuchung mit einem Bein je Konto. */
const BUCHUNGEN: IstBuchung[] = [
  buchung("b1", "k-eins", -300, "2026-03-02"),
  buchung("b2", "k-zwei", -120, "2026-03-04"),
  buchung("b3", "k-eins", -5000, "2026-03-05", "k-drei"),
  buchung("b4", "k-drei", 5000, "2026-03-05", "k-eins"),
  buchung("b5", "k-zwei", 800, "2026-03-09"),
  buchung("b6", "k-drei", -45, "2026-03-11"),
];
const ANKER: Kontostandsanker[] = [
  { kontoId: "k-eins", datum: "2026-03-03", herkunft: "bank", betrag: 700, erfasstAm: "2026-03-04T06:00:00Z" },
  { kontoId: "k-eins", datum: "2026-03-10", herkunft: "bank", betrag: -4300, erfasstAm: "2026-03-11T06:00:00Z" },
  { kontoId: "k-drei", datum: "2026-03-10", herkunft: "hand", betrag: 6000, erfasstAm: "2026-03-10T20:00:00Z" },
];

function deps(): Pick<KontenDeps, "kontoRepo" | "ledger" | "ankerRepo" | "kontozuordnungen" | "depotRepo"> {
  return {
    kontoRepo: { async alle() { return KONTEN; } } as unknown as KontenDeps["kontoRepo"],
    ledger: { async alle() { return BUCHUNGEN; } } as unknown as KontenDeps["ledger"],
    ankerRepo: { async alle() { return ANKER; } } as unknown as KontenDeps["ankerRepo"],
    kontozuordnungen: async () => [],
  };
}

describe("Der Rechenweg der Kontoliste", () => {
  it("jede Regel bekommt je Konto nur dessen Buchungen und Anker — auch bei einer Umbuchung", async () => {
    kern.aufrufe.length = 0;
    const sicht = await kontenLaden(deps());
    expect(sicht.zeilen).toHaveLength(3);
    // Die Probe sieht etwas: jede Regel, die die Zeile braucht, lief für jedes Konto.
    for (const regel of ["istSummeKonto", "realerKontostand", "juengsterAnker"]) {
      expect(kern.aufrufe.filter((a) => a.regel === regel).map((a) => a.kontoId).sort(), regel).toEqual(["k-drei", "k-eins", "k-zwei"]);
    }
    expect(kern.aufrufe.filter((a) => a.regel === "ankerAbweichung").map((a) => a.kontoId).sort()).toEqual(["k-drei", "k-eins"]);
    for (const a of kern.aufrufe) {
      expect(a.kontenDerEingabe.every((k) => k === a.kontoId), `${a.regel} für ${a.kontoId} bekam ${a.kontenDerEingabe.join(", ")}`).toBe(true);
    }
    // Das Bein auf `k-eins` zählt dort, das auf `k-drei` dort — jedes genau einmal.
    const summe = (kontoId: string) => kern.aufrufe.find((a) => a.regel === "istSummeKonto" && a.kontoId === kontoId)!.anzahl;
    expect([summe("k-eins"), summe("k-zwei"), summe("k-drei")]).toEqual([2, 2, 2]);
  });

  it("Lücken und Anfangsbestandsvorschlag rechnet die Kontoliste gar nicht mehr — die zeigt der Abgleich", async () => {
    kern.aufrufe.length = 0;
    await kontenLaden(deps());
    expect(kern.aufrufe.filter((a) => a.regel === "abweichungsfenster" || a.regel === "anfangsbestandAusAnker")).toEqual([]);
  });
});
