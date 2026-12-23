// Welche Fälligkeit noch aussteht — die eine Regel für jede Vorschau. Alle Werte erfunden.

import { describe, expect, it } from "vitest";
import type { Zahlungsregel } from "../basis/zahlungsregel";
import type { Zahlungskonto } from "../konten/konto";
import type { Vormerkung } from "../konten/vormerkung";
import {
  erledigteFaelligkeiten,
  offeneFaelligkeiten,
  offeneZahlungen,
  ueberfaelligeFaelligkeit,
  vertragFuerVormerkung,
  vorschauAlleKonten,
} from "./offeneFaelligkeiten";
import type { Vertragserkennung } from "./vertragZuordnung";

const regel = (over: Partial<Zahlungsregel> = {}): Zahlungsregel => ({
  id: "v1",
  vertragId: "v1",
  bezeichnung: "Vertrag",
  betrag: -80000,
  rhythmus: "monatlich",
  startdatum: "2026-01-10",
  charakter: "Aufwand",
  kontoId: "k1",
  ...over,
});

const konto = (over: Partial<Zahlungskonto> = {}): Zahlungskonto => ({
  id: "k1",
  bezeichnung: "Giro",
  typ: "Giro",
  klasse: "liquide",
  inhaberIds: [],
  saldo: 100000,
  ...over,
});

const vormerkung = (over: Partial<Vormerkung> = {}): Vormerkung => ({
  id: "vm1",
  zahlungskontoId: "k1",
  betrag: -80000,
  waehrung: "EUR",
  gegenpartei: "",
  verwendungszweck: "",
  erfasstAm: "2026-06-10",
  ...over,
});

const erkennung = (vertragId: string, muster: string, over: Partial<Vertragserkennung> = {}): Vertragserkennung => ({
  vertragId,
  merkmale: [{ art: "empfaenger", muster }],
  ...over,
});

describe("ueberfaelligeFaelligkeit", () => {
  it("nennt die Fälligkeit vor heute, zu der nichts gebucht ist", () => {
    expect(ueberfaelligeFaelligkeit(regel(), "2026-06-13")).toBe("2026-06-10");
  });

  it("nennt nichts, wenn sie erledigt ist", () => {
    expect(ueberfaelligeFaelligkeit(regel(), "2026-06-13", new Set(["2026-06-10"]))).toBeUndefined();
  });

  it("nennt nichts am Tag der Fälligkeit selbst — die steht in der Projektion", () => {
    expect(ueberfaelligeFaelligkeit(regel(), "2026-06-10")).toBeUndefined();
  });

  /**
   * Die Grenze ist dieselbe wie bei der Zuordnung einer Zahlung: sobald heute näher an
   * der folgenden Fälligkeit liegt, zählte eine Zahlung für die — die alte könnte nie
   * mehr als erledigt gelten.
   */
  it("reicht höchstens einen halben Takt zurück", () => {
    expect(ueberfaelligeFaelligkeit(regel(), "2026-06-24")).toBe("2026-06-10");
    expect(ueberfaelligeFaelligkeit(regel(), "2026-06-27")).toBeUndefined();
  });

  it("misst den halben Takt am Rhythmus der Regel", () => {
    const jaehrlich = regel({ rhythmus: "jaehrlich", startdatum: "2025-03-01" });
    expect(ueberfaelligeFaelligkeit(jaehrlich, "2026-06-01")).toBe("2026-03-01");
    expect(ueberfaelligeFaelligkeit(jaehrlich, "2026-10-01")).toBeUndefined();
  });

  it("kennt keine Fälligkeit vor dem Beginn der Regel", () => {
    // Der Takt wird für die Messung rückwärts verlängert; fällig war dort nichts.
    expect(ueberfaelligeFaelligkeit(regel({ startdatum: "2026-06-25" }), "2026-06-01")).toBeUndefined();
  });

  it("kennt keine Fälligkeit nach dem Ende der Regel", () => {
    const beendet = regel({ vertragsende: "2026-05-31" });
    expect(ueberfaelligeFaelligkeit(beendet, "2026-06-13")).toBeUndefined();
  });

  it("behält die letzte Fälligkeit VOR dem Ende, solange sie offen ist", () => {
    const gekuendigt = regel({ vertragsende: "2026-06-11" });
    expect(ueberfaelligeFaelligkeit(gekuendigt, "2026-06-13")).toBe("2026-06-10");
  });
});

describe("offeneFaelligkeiten", () => {
  it("setzt die überfällige auf heute an und nennt ihren eigentlichen Tag", () => {
    const offen = offeneFaelligkeiten(regel({ bezeichnung: "Ruhland" }), "2026-06-13", 1);
    expect(offen.map((p) => [p.datum, p.ueberfaelligSeit, p.betrag])).toEqual([
      ["2026-06-13", "2026-06-10", -80000],
      ["2026-07-10", undefined, -80000],
    ]);
  });

  it("lässt eine erledigte Fälligkeit im Fenster aus", () => {
    const offen = offeneFaelligkeiten(regel({ bezeichnung: "Pernau" }), "2026-06-08", 2, new Set(["2026-06-10"]));
    expect(offen.map((p) => p.datum)).toEqual(["2026-07-10"]);
  });
});

describe("vertragFuerVormerkung", () => {
  it("rechnet die Vormerkung dem Vertrag zu, dessen Merkmal sie trifft", () => {
    const v = vormerkung({ gegenpartei: "Albersloh Service" });
    expect(vertragFuerVormerkung([erkennung("v1", "Albersloh*"), erkennung("v2", "Timmerlah*")], v, "2026-06-10")).toBe("v1");
  });

  it("erkennt auch über den Verwendungszweck", () => {
    const v = vormerkung({ gegenpartei: "Jemand", verwendungszweck: "Kundennr 55-KX" });
    const e: Vertragserkennung = { vertragId: "v1", merkmale: [{ art: "verwendungszweck", muster: "*55-KX*" }] };
    expect(vertragFuerVormerkung([e], v, "2026-06-10")).toBe("v1");
  });

  it("rechnet nichts zu, wenn kein Vertrag sie erkennt — auch bei gleichem Betrag", () => {
    const v = vormerkung({ gegenpartei: "Unbekannt" });
    expect(vertragFuerVormerkung([erkennung("v1", "Albersloh*")], v, "2026-06-10")).toBeNull();
  });

  it("rechnet nichts zu, wenn ZWEI Verträge sie erkennen", () => {
    // Bei einer Buchung entschiede hier `besser`, und ein Fehlgriff stünde sichtbar an
    // der Buchung. Diese Zurechnung sieht niemand — also wird nicht gewählt.
    const v = vormerkung({ gegenpartei: "Tannwald Zentrale" });
    expect(
      vertragFuerVormerkung([erkennung("v1", "Tannwald*"), erkennung("v2", "Tannwald*")], v, "2026-06-10"),
    ).toBeNull();
  });

  it("hält die Betragsspanne der Erkennung ein", () => {
    const v = vormerkung({ gegenpartei: "Hesselbach", betrag: -1500 });
    const e = erkennung("v1", "Hesselbach*", { betragVon: 48000, betragBis: 144000 });
    expect(vertragFuerVormerkung([e], v, "2026-06-10")).toBeNull();
  });

  it("hält das Konto der Erkennung ein", () => {
    const v = vormerkung({ gegenpartei: "Wietmarschen", zahlungskontoId: "k2" });
    expect(vertragFuerVormerkung([erkennung("v1", "Wietmarschen*", { kontoId: "k1" })], v, "2026-06-10")).toBeNull();
  });

  it("misst eine Vormerkung ohne Datum an heute", () => {
    const v = vormerkung({ gegenpartei: "Lutterbeck" });
    const e = erkennung("v1", "Lutterbeck*", { tagVon: 8, tagBis: 12 });
    expect(vertragFuerVormerkung([e], v, "2026-06-10")).toBe("v1");
    expect(vertragFuerVormerkung([e], v, "2026-06-20")).toBeNull();
  });

  it("lässt eine Zeile aus, die die Bank nicht buchen wird", () => {
    const v = vormerkung({ gegenpartei: "Osterwick", buchungsstand: "INFO" });
    expect(vertragFuerVormerkung([erkennung("v1", "Osterwick*")], v, "2026-06-10")).toBeNull();
  });
});

describe("vertragFuerVormerkung — Gläubiger-ID und Umbuchung", () => {
  const idErkennung = (muster: string): Vertragserkennung => ({
    vertragId: "v1",
    merkmale: [{ art: "glaeubigerId", muster }],
  });

  it("erkennt einen Vertrag, der nur an der Gläubiger-ID hängt", () => {
    const v = vormerkung({ gegenpartei: "Ganz Anders", glaeubigerId: "DE98ZZZ09999999902" });
    expect(vertragFuerVormerkung([idErkennung("DE98ZZZ09999999902")], v, "2026-06-10")).toBe("v1");
  });

  it("rechnet ohne Gläubiger-ID an der Vormerkung nichts zu", () => {
    const v = vormerkung({ gegenpartei: "Ganz Anders" });
    expect(vertragFuerVormerkung([idErkennung("DE98ZZZ09999999902")], v, "2026-06-10")).toBeNull();
  });

  const giro = konto({ id: "giro", iban: "DE31999999980000000002" });
  const tages = konto({ id: "tages", iban: "DE66999999970000000003" });
  const umbuchung = (over: Partial<Zahlungsregel> = {}) =>
    regel({ id: "u1", vertragId: "u1", betrag: -20000, charakter: "Umschichtung", kontoId: "giro", gegenkontoId: "tages", ...over });
  const ziel = (regeln: Zahlungsregel[], konten = [giro, tages]) => ({ regeln, konten });

  it("erkennt eine geplante Umbuchung am Weg: Gegen-IBAN ist ein eigenes Konto", () => {
    const v = vormerkung({ zahlungskontoId: "giro", betrag: -20000, datum: "2026-06-10", gegenparteiIban: "DE66 9999 9997 0000 0000 03" });
    expect(vertragFuerVormerkung([], v, "2026-06-10", ziel([umbuchung({ startdatum: "2026-01-10" })]))).toBe("u1");
  });

  it("erkennt sie nicht, wenn der Betrag nicht genau passt", () => {
    const v = vormerkung({ zahlungskontoId: "giro", betrag: -20500, datum: "2026-06-10", gegenparteiIban: "DE66999999970000000003" });
    expect(vertragFuerVormerkung([], v, "2026-06-10", ziel([umbuchung({ startdatum: "2026-01-10" })]))).toBeNull();
  });

  it("erkennt sie nicht, wenn die Gegen-IBAN keinem eigenen Konto gehört", () => {
    const v = vormerkung({ zahlungskontoId: "giro", betrag: -20000, datum: "2026-06-10", gegenparteiIban: "DE02999999960000000004" });
    expect(vertragFuerVormerkung([], v, "2026-06-10", ziel([umbuchung({ startdatum: "2026-01-10" })]))).toBeNull();
  });

  it("erkennt sie nicht ohne Gegen-IBAN — nichts wird erraten", () => {
    const v = vormerkung({ zahlungskontoId: "giro", betrag: -20000, datum: "2026-06-10" });
    expect(vertragFuerVormerkung([], v, "2026-06-10", ziel([umbuchung({ startdatum: "2026-01-10" })]))).toBeNull();
  });

  it("erledigt die Fälligkeit des Umbuchungsvertrags, sodass sie nicht noch einmal abgeht", () => {
    const regeln = [umbuchung({ startdatum: "2026-01-10" })];
    const erledigt = erledigteFaelligkeiten({
      regeln,
      buchungen: [],
      vormerkungen: [vormerkung({ zahlungskontoId: "giro", betrag: -20000, datum: "2026-06-09", gegenparteiIban: "DE66999999970000000003" })],
      konten: [giro, tages],
      heute: "2026-06-09",
    });
    expect([...(erledigt.get("u1") ?? [])]).toEqual(["2026-06-10"]);
  });

  it("lässt die Umbuchung ohne die Konten offen", () => {
    const erledigt = erledigteFaelligkeiten({
      regeln: [umbuchung({ startdatum: "2026-01-10" })],
      buchungen: [],
      vormerkungen: [vormerkung({ zahlungskontoId: "giro", betrag: -20000, datum: "2026-06-09", gegenparteiIban: "DE66999999970000000003" })],
      heute: "2026-06-09",
    });
    expect(erledigt.size).toBe(0);
  });
});

describe("erledigteFaelligkeiten", () => {
  it("erledigt über eine Vormerkung die nächstgelegene Fälligkeit", () => {
    const erledigt = erledigteFaelligkeiten({
      regeln: [regel()],
      buchungen: [],
      vormerkungen: [vormerkung({ gegenpartei: "Bramstedt", datum: "2026-06-08" })],
      erkennungen: [erkennung("v1", "Bramstedt*")],
      heute: "2026-06-08",
    });
    expect([...(erledigt.get("v1") ?? [])]).toEqual(["2026-06-10"]);
  });

  it("nimmt für eine Vormerkung ohne Datum heute", () => {
    const erledigt = erledigteFaelligkeiten({
      regeln: [regel()],
      buchungen: [],
      vormerkungen: [vormerkung({ gegenpartei: "Hollenstedt" })],
      erkennungen: [erkennung("v1", "Hollenstedt*")],
      heute: "2026-07-09",
    });
    expect([...(erledigt.get("v1") ?? [])]).toEqual(["2026-07-10"]);
  });

  it("erledigt nichts über eine Vormerkung in der falschen Richtung", () => {
    const erledigt = erledigteFaelligkeiten({
      regeln: [regel()],
      buchungen: [],
      vormerkungen: [vormerkung({ gegenpartei: "Rosche", betrag: 80000 })],
      erkennungen: [erkennung("v1", "Rosche*")],
      heute: "2026-06-10",
    });
    expect(erledigt.get("v1")?.size ?? 0).toBe(0);
  });

  it("erledigt ohne Erkennungsregeln nichts über Vormerkungen", () => {
    const erledigt = erledigteFaelligkeiten({
      regeln: [regel()],
      buchungen: [],
      vormerkungen: [vormerkung({ gegenpartei: "Vertrag" })],
      heute: "2026-06-10",
    });
    expect(erledigt.size).toBe(0);
  });
});

/**
 * Die kontoübergreifende Vorschau — was die Übersicht unter „Was noch kommt" zeigt.
 *
 * Bis 2026-12-04 rechnete sie über das Konto-Register und projizierte dort selbst. Eine
 * schon gebuchte Rate stand deshalb noch einmal als kommend da.
 */
describe("vorschauAlleKonten", () => {
  const giro = konto({ id: "k1", bezeichnung: "Giro" });
  const zweit = konto({ id: "k2", bezeichnung: "Zweitkonto" });

  it("führt die Fälligkeiten mehrerer Konten chronologisch zusammen", () => {
    const zeilen = vorschauAlleKonten({
      konten: [giro, zweit],
      buchungen: [],
      regeln: [
        regel({ id: "r-spaet", bezeichnung: "Spät", startdatum: "2026-06-20", kontoId: "k1" }),
        regel({ id: "r-frueh", bezeichnung: "Früh", startdatum: "2026-06-10", kontoId: "k2" }),
      ],
      heute: "2026-06-01",
      tage: 30,
    });
    expect(zeilen.map((z) => [z.datum, z.kontoId])).toEqual([
      ["2026-06-10", "k2"],
      ["2026-06-20", "k1"],
    ]);
    expect(zeilen[0].planRef).toEqual({ quelleId: "r-frueh", faelligkeit: "2026-06-10" });
  });

  it("nimmt nur Regeln, deren Konto in der Liste steht", () => {
    const zeilen = vorschauAlleKonten({
      konten: [giro],
      buchungen: [],
      regeln: [regel({ id: "fremd", startdatum: "2026-06-10", kontoId: "k9" })],
      heute: "2026-06-01",
      tage: 30,
    });
    expect(zeilen).toHaveLength(0);
  });

  it("lässt ein stillgelegtes Konto aus", () => {
    const zeilen = vorschauAlleKonten({
      konten: [konto({ aktiv: false })],
      buchungen: [],
      regeln: [regel({ startdatum: "2026-06-10" })],
      heute: "2026-06-01",
      tage: 30,
    });
    expect(zeilen).toHaveLength(0);
  });

  it("liefert bei gleichem Tag eine stabile Reihenfolge, unabhängig von der Kontenliste", () => {
    const regeln = [
      regel({ id: "ra", startdatum: "2026-06-10", kontoId: "k1" }),
      regel({ id: "rb", startdatum: "2026-06-10", kontoId: "k2" }),
    ];
    const vorwaerts = vorschauAlleKonten({ konten: [giro, zweit], buchungen: [], regeln, heute: "2026-06-01", tage: 30 });
    const rueckwaerts = vorschauAlleKonten({ konten: [zweit, giro], buchungen: [], regeln, heute: "2026-06-01", tage: 30 });
    expect(vorwaerts.map((z) => z.kontoId)).toEqual(rueckwaerts.map((z) => z.kontoId));
  });

  it("schneidet am Tagesfenster ab und nimmt den letzten Tag mit", () => {
    const eingabe = {
      konten: [giro],
      buchungen: [],
      regeln: [regel({ id: "r1", startdatum: "2026-06-25", kontoId: "k1" })],
      heute: "2026-06-01",
    };
    expect(vorschauAlleKonten({ ...eingabe, tage: 10 })).toHaveLength(0);
    expect(vorschauAlleKonten({ ...eingabe, tage: 24 })).toHaveLength(1);
  });

  it("zeigt eine Rate nicht noch einmal, die schon gebucht und zugeordnet ist", () => {
    const zeilen = vorschauAlleKonten({
      konten: [giro],
      buchungen: [{ id: "z1", datum: "2026-06-10", betrag: -80000 }],
      regeln: [regel({ bezeichnung: "Elsdorf" })],
      vertragJeBuchung: new Map([["z1", "v1"]]),
      heute: "2026-06-10",
      tage: 20,
    });
    expect(zeilen).toEqual([]);
  });

  it("zeigt sie weiter, wenn die Buchung keinem Vertrag zugeordnet ist", () => {
    const zeilen = vorschauAlleKonten({
      konten: [giro],
      buchungen: [{ id: "z1", datum: "2026-06-10", betrag: -80000 }],
      regeln: [regel({ bezeichnung: "Kirchlinteln" })],
      heute: "2026-06-10",
      tage: 20,
    });
    expect(zeilen.map((z) => z.datum)).toEqual(["2026-06-10"]);
  });

  it("zeigt eine überfällige Rate unter heute, mit ihrem eigentlichen Tag", () => {
    const zeilen = vorschauAlleKonten({
      konten: [giro],
      buchungen: [],
      regeln: [regel({ bezeichnung: "Schwarmstedt" })],
      heute: "2026-06-13",
      tage: 20,
    });
    expect(zeilen).toHaveLength(1);
    expect(zeilen[0]).toMatchObject({
      datum: "2026-06-13",
      ueberfaelligSeit: "2026-06-10",
      betrag: -80000,
      planRef: { quelleId: "v1", faelligkeit: "2026-06-10" },
    });
  });
});

describe("vorschauAlleKonten — Vormerkungen", () => {
  it("setzt die Vormerkung an die Stelle der Rate und behält deren Vertrag", () => {
    const zeilen = vorschauAlleKonten({
      konten: [konto()],
      buchungen: [],
      regeln: [regel({ bezeichnung: "Visselhövede", startdatum: "2026-01-15" })],
      vormerkungen: [vormerkung({ gegenpartei: "Visselhövede Zentrale", datum: "2026-06-14", betrag: -81000 })],
      erkennungen: [erkennung("v1", "Visselhövede*")],
      heute: "2026-06-13",
      tage: 20,
    });
    expect(zeilen).toEqual([
      {
        datum: "2026-06-14",
        bezeichnung: "Visselhövede",
        betrag: -81000,
        charakter: "Aufwand",
        kontoId: "k1",
        planRef: { quelleId: "v1", faelligkeit: "2026-06-15" },
        vorgemerkt: true,
      },
    ]);
  });
});

describe("offeneZahlungen", () => {
  const basis = { konten: [konto()], buchungen: [], heute: "2026-06-13" };

  it("überspringt eine Rate, die vor ihrem Termin gebucht wurde", () => {
    const { naechste, bisMonatsende } = offeneZahlungen({
      ...basis,
      regeln: [regel({ startdatum: "2026-01-15" })],
      buchungen: [{ id: "z1", datum: "2026-06-12", betrag: -80000 }],
      vertragJeBuchung: new Map([["z1", "v1"]]),
    });
    expect(naechste.get("v1")).toEqual({ datum: "2026-07-15", betrag: -80000 });
    expect(bisMonatsende).toBe(0);
  });

  it("nennt eine überfällige Rate heute, mit ihrem eigentlichen Tag, und zählt sie zum Monat", () => {
    const { naechste, bisMonatsende } = offeneZahlungen({ ...basis, regeln: [regel()] });
    expect(naechste.get("v1")).toEqual({ datum: "2026-06-13", betrag: -80000, ueberfaelligSeit: "2026-06-10" });
    expect(bisMonatsende).toBe(-80000);
  });

  it("nimmt Tag und Betrag der Bank, wenn die Rate vorgemerkt ist", () => {
    const { naechste, bisMonatsende } = offeneZahlungen({
      ...basis,
      regeln: [regel({ startdatum: "2026-01-15" })],
      vormerkungen: [vormerkung({ gegenpartei: "Dorfmark", datum: "2026-06-14", betrag: -81000 })],
      erkennungen: [erkennung("v1", "Dorfmark*")],
    });
    expect(naechste.get("v1")).toEqual({ datum: "2026-06-14", betrag: -81000, vorgemerkt: true });
    expect(bisMonatsende).toBe(-81000);
  });

  it("summiert bis zum Monatsletzten nur Aufwand: keine Einnahme, keine Umbuchung, nichts danach", () => {
    const { naechste, bisMonatsende } = offeneZahlungen({
      ...basis,
      konten: [konto(), konto({ id: "k2" })],
      regeln: [
        regel({ id: "letzter", vertragId: "letzter", betrag: -1000, startdatum: "2026-06-30" }),
        regel({ id: "danach", vertragId: "danach", betrag: -2000, startdatum: "2026-07-01" }),
        regel({ id: "ein", vertragId: "ein", betrag: 4000, startdatum: "2026-01-20", charakter: "Ertrag" }),
        regel({ id: "um", vertragId: "um", betrag: -8000, startdatum: "2026-01-20", charakter: "Umschichtung", gegenkontoId: "k2" }),
      ],
    });
    expect(bisMonatsende).toBe(-1000);
    expect(naechste.size).toBe(4);
  });

  it("eine auf morgen gebuchte Rate geht noch ab, und zwar einmal; morgen ist sie bezahlt", () => {
    const am = (heute: string) =>
      offeneZahlungen({
        ...basis,
        heute,
        regeln: [regel({ betrag: -70000, startdatum: "2026-01-15" })],
        buchungen: [{ id: "z1", datum: "2026-06-14", betrag: -70000 }, { id: "z2", datum: "2026-06-20", betrag: 500 }],
        vertragJeBuchung: new Map([["z1", "v1"], ["z2", "v1"]]),
      });
    expect(am("2026-06-13").naechste.get("v1")).toEqual({ datum: "2026-06-14", betrag: -70000, gebucht: true });
    // Die Erstattung danach senkt, was noch abgeht, ist aber keine nächste Zahlung.
    expect(am("2026-06-13").bisMonatsende).toBe(-69500);
    expect(am("2026-06-14").naechste.get("v1")).toEqual({ datum: "2026-07-15", betrag: -70000 });
    expect(am("2026-06-14").bisMonatsende).toBe(500);
  });

  it("findet die nächste auch bei einem bezahlten Jahresvertrag und bei einem fernen Beginn", () => {
    const { naechste } = offeneZahlungen({
      ...basis,
      regeln: [
        regel({ id: "jahr", vertragId: "jahr", rhythmus: "jaehrlich", startdatum: "2025-06-20" }),
        regel({ id: "fern", vertragId: "fern", startdatum: "2031-03-01" }),
      ],
      buchungen: [{ id: "z1", datum: "2026-06-12", betrag: -80000 }],
      vertragJeBuchung: new Map([["z1", "jahr"]]),
    });
    expect(naechste.get("jahr")?.datum).toBe("2027-06-20");
    expect(naechste.get("fern")?.datum).toBe("2031-03-01");
  });

  it("erwartet nichts nach dem Ende, ohne Konto und auf einem stillgelegten", () => {
    const { naechste } = offeneZahlungen({
      ...basis,
      konten: [konto(), konto({ id: "still", aktiv: false })],
      regeln: [
        regel({ id: "beendet", vertragsende: "2026-05-31" }),
        regel({ id: "ohne", kontoId: undefined }),
        regel({ id: "still", kontoId: "still", startdatum: "2031-03-01" }),
      ],
    });
    expect(naechste.size).toBe(0);
  });
});
