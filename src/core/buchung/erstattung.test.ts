// Der Rückfluss — ein Aufwand, bei dem das Geld HEREINkam.
//
// Er ist der eine Fall, in dem Einordnung und Richtung auseinanderfallen. „Aufwand" sagt,
// WOFÜR das Geld war; das Vorzeichen sagt, wohin es floss. Bei einer Erstattung zeigen
// beide in verschiedene Richtungen, und deshalb steht sie als **Aufwand mit positivem
// Betrag** da.
//
// Warum diese Datei quer über mehrere Bereiche testet, statt die Fälle je Modul zu
// verteilen: der Fehler ist nie „eine Funktion ist falsch", sondern immer derselbe Griff —
// jemand leitet das Vorzeichen aus dem Charakter ab (oder aus dem `defaultCharakter` der
// Kategorie), statt das vorhandene zu nehmen. Der Griff wandert, und er wandert genau
// dorthin, wo gerade kein Test steht. Ein Ort, an dem alle Rechenwege mit demselben Fall
// beschossen werden, findet die nächste Stelle; fünf verstreute Fälle finden sie nicht.
//
// Alle Beträge hier sind erfunden.

import { describe, expect, it } from "vitest";
import { ergebnisbasis, monatsErgebnis } from "../ergebnis";
import type { IstBuchung } from "./istbuchung";
import type { Kategorie } from "../kategorien/kategorie";
import type { Zahlungskonto } from "../konten/konto";

function konto(saldo: number): Zahlungskonto {
  return { id: "k1", bezeichnung: "Giro", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo };
}

function buchung(
  datum: string,
  betrag: number,
  charakter: IstBuchung["charakter"],
  kategorieId?: string,
): IstBuchung {
  return { id: datum + betrag, datum, betrag, kontoId: "k1", charakter, quelle: "import", kategorieId };
}

/** Die Kategorie der Ausgabe — ihre Vorgabe ist „Aufwand", auch für den Rückfluss. */
const LEBENSMITTEL: Kategorie = { id: "le", name: "Lebensmittel", defaultCharakter: "Aufwand" };

describe("Rückfluss in der Ergebnisrechnung", () => {
  // Die Einordnung verzweigt auf den Charakter, die Ergebnisrechnung summiert danach.
  // Ein Rückfluss bleibt in der Art seiner Ausgabe und trägt sein Vorzeichen bis in die
  // Überleitung — dreht ihn eine der beiden Stellen, läuft die Probe gegen die Buchungen
  // um das Doppelte weg.
  const rechne = (ist: IstBuchung[]) =>
    monatsErgebnis(
      ergebnisbasis({
        regeln: [],
        budgets: [],
        ruecklagen: [],
        ausbuchungen: [],
        ruecklagenzuordnungen: [],
        ist,
        kategorien: [LEBENSMITTEL],
        konten: [konto(0)],
        vertragJeBuchung: new Map(),
        heute: "2022-03-31",
      }),
      "2022-03-01",
    );

  it("hebt das Ergebnis um seinen Betrag und zählt nicht zu den Einnahmen", () => {
    const r = rechne([buchung("2022-03-19", 3000, "Aufwand", "le")]);
    expect(r.ergebnis.ist).toBe(3000);
    expect(r.zeilen.find((z) => z.id === "einnahmen")?.ist).toBe(0);
    expect(r.zeilen.find((z) => z.id === "ungeplant")?.ist).toBe(3000);
  });

  it("geht in der Überleitung mit seinem Vorzeichen auf", () => {
    const r = rechne([buchung("2022-03-04", -4200, "Aufwand", "le"), buchung("2022-03-19", 3000, "Aufwand", "le")]);
    expect(r.ueberleitung?.kontoaenderung).toBe(-1200);
  });
});
