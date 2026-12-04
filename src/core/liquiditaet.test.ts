// Läuft ein Konto ins Minus? Die eine Frage, aus der Handlungsbedarf entsteht.

import { describe, expect, it } from "vitest";
import { handlungsbedarf, liquiditaetskurve, liquiditaetsvorschau } from "./liquiditaet";
import type { Zahlungskonto } from "./konten/konto";
import type { IstBuchung } from "./buchung/istbuchung";
import type { Zahlungsregel } from "./basis/zahlungsregel";
import type { Budget } from "./budgets/budget";
import type { Zustaendigkeitssicht } from "./zustaendigkeit";
import type { Kategorie } from "./kategorien/kategorie";
import type { Vormerkung } from "./konten/vormerkung";
import type { Vertragserkennung } from "./vertraege/vertragZuordnung";

const HEUTE = "2026-06-01";

const konto = (over: Partial<Zahlungskonto> = {}): Zahlungskonto => ({
  id: "giro",
  bezeichnung: "Giro",
  typ: "Giro",
  klasse: "liquide",
  inhaberIds: [],
  saldo: 100000,
  ...over,
});

const regel = (over: Partial<Zahlungsregel> = {}): Zahlungsregel => ({
  id: "r1",
  bezeichnung: "Miete",
  betrag: -80000,
  rhythmus: "monatlich",
  startdatum: "2026-06-05",
  charakter: "Aufwand",
  kontoId: "giro",
  ...over,
});

const KATEGORIEN: Kategorie[] = [{ id: "leben", name: "Lebenshaltung", defaultCharakter: "Aufwand" }];

const budget = (over: Partial<Budget> = {}): Budget => ({
  id: "b1",
  kategorieId: "leben",
  kontoId: "giro",
  art: "monatlich",
  start: "2026-01-01",
  betraege: [{ abMonat: "2026-01", betrag: 30000 }],
  ...over,
});

const sicht = (budgets: Budget[]): Zustaendigkeitssicht => ({
  buchungen: [],
  kategorien: KATEGORIEN,
  budgets,
  vertragsBuchungen: new Set(),
});

describe("liquiditaetsvorschau — die feste Linie", () => {
  it("startet beim realen Kontostand", () => {
    const [v] = liquiditaetsvorschau({ konten: [konto()], buchungen: [], regeln: [], heute: HEUTE, tage: 30 });
    expect(v.start).toBe(100000);
    expect(v.fest.minusAb).toBeUndefined();
  });

  /**
   * Eine Vormerkung ist SICHERER als jede Vertragsrate: sie ist bereits geschehen und
   * nur noch nicht verbucht. `realerKontostand` sieht sie nicht — er rechnet ueber
   * Buchungen —, und deshalb begaenne die Reihe ohne sie mit Geld, ueber das niemand
   * mehr verfuegt. Dasselbe meint die Bank mit „verfuegbarer Betrag" neben dem Saldo.
   */
  it("beginnt beim Stand ABZUEGLICH dessen, was die Bank schon kennt", () => {
    const vorgemerkt = {
      id: "vm1", zahlungskontoId: "giro", betrag: -15000, waehrung: "EUR",
      gegenpartei: "Kesselmann", verwendungszweck: "", erfasstAm: HEUTE,
    };
    const [v] = liquiditaetsvorschau({
      konten: [konto()], buchungen: [], regeln: [], heute: HEUTE, tage: 30,
      vormerkungen: [vorgemerkt],
    });
    expect(v.start).toBe(85000);
  });

  it("laesst die Vormerkung eines ANDEREN Kontos in Ruhe", () => {
    const fremd = {
      id: "vm1", zahlungskontoId: "anderes", betrag: -15000, waehrung: "EUR",
      gegenpartei: "Kesselmann", verwendungszweck: "", erfasstAm: HEUTE,
    };
    const [v] = liquiditaetsvorschau({
      konten: [konto()], buchungen: [], regeln: [], heute: HEUTE, tage: 30,
      vormerkungen: [fremd],
    });
    expect(v.start).toBe(100000);
  });

  it("zieht die fällige Vertragsrate am richtigen Tag ab", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto()], buchungen: [], regeln: [regel()], heute: HEUTE, tage: 30,
    });
    expect(v.fest.tiefstand).toBe(20000);
    expect(v.fest.tiefstandAm).toBe("2026-06-05");
  });

  it("meldet den ersten Tag im Minus", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto({ saldo: 50000 })], buchungen: [], regeln: [regel()], heute: HEUTE, tage: 30,
    });
    expect(v.fest.minusAb).toBe("2026-06-05");
    expect(v.fest.tiefstand).toBe(-30000);
  });

  /**
   * Das Fenster reicht über den Monatswechsel. Bis 2026-11-16 endete die Rechnung am
   * ersten Monatsende: ein Abbruch in der Schleife verglich einen Sortierschlüssel
   * (YYYYMMDD) wie einen Tageszähler. Kein Test fiel auf, weil alle am Monatsersten
   * begannen und der Termin im selben Monat lag.
   */
  it("rechnet über den Monatswechsel hinaus", () => {
    // Die Rate vom 05.06. ist gebucht (und der Anfangsbestand hier so gewählt, dass danach
    // 50000 dastehen) — offen wäre sie überfällig und ginge heute noch ab.
    const [v] = liquiditaetsvorschau({
      konten: [konto({ saldo: 130000 })],
      buchungen: [{ id: "juni", datum: "2026-06-05", betrag: -80000, kontoId: "giro", charakter: "Aufwand", quelle: "import" }],
      regeln: [regel({ vertragId: "v1" })],
      vertragJeBuchung: new Map([["juni", "v1"]]),
      heute: "2026-06-06",
      tage: 90,
    });
    // Die Rate vom 05.06. ist vorbei; die nächste am 05.07. liegt im Folgemonat.
    expect(v.fest.minusAb).toBe("2026-07-05");
    // Das Fenster endet am 04.09.: darin liegen die Raten vom 05.07. und 05.08.
    expect(v.fest.tiefstand).toBe(50000 - 2 * 80000);
    expect(v.fest.tiefstandAm).toBe("2026-08-05");
  });

  /**
   * Nur die Abflussseite einer geplanten Umbuchung zu rechnen hiesse, das Zielkonto
   * ärmer zu zeigen, als es sein wird — und genau das Rücklagenkonto sähe nach
   * Handlungsbedarf aus, auf das gerade eingezahlt wird.
   */
  it("rechnet eine geplante Umbuchung auf BEIDEN Konten", () => {
    const umbuchung = regel({
      betrag: -20000,
      charakter: "Umschichtung",
      kontoId: "giro",
      gegenkontoId: "tagesgeld",
    });
    const [giro, tagesgeld] = liquiditaetsvorschau({
      konten: [konto(), konto({ id: "tagesgeld", klasse: "ruecklage", saldo: 0 })],
      buchungen: [],
      regeln: [umbuchung],
      heute: HEUTE,
      tage: 30,
    });
    expect(giro.fest.tiefstand).toBe(80000);
    // Das Zielkonto steigt — sein Tiefstand ist der Startwert, nicht ein Abfluss.
    expect(tagesgeld.fest.tiefstand).toBe(0);
    expect(tagesgeld.fest.minusAb).toBeUndefined();
  });

  it("nimmt nur Termine im Fenster", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto()], buchungen: [], regeln: [regel({ startdatum: "2026-09-05" })], heute: HEUTE, tage: 30,
    });
    expect(v.fest.tiefstand).toBe(100000);
  });
});

describe("liquiditaetsvorschau — die erwartete Linie", () => {
  it("verteilt den Budgetrest über die verbleibenden Tage", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto()], buchungen: [], regeln: [],
      budgetsicht: sicht([budget()]),
      heute: HEUTE, tage: 29, // bis zum 30.06.
    });
    // 300 € auf 30 Junitage → 10 €/Tag; der laufende Tag zählt mit, also 30 Abzüge.
    expect(v.erwartet.tiefstand).toBe(70000);
    expect(v.fest.tiefstand).toBe(100000);
  });

  /**
   * Seine Rate wird nicht ausgegeben, sie bleibt liegen. Sie mitzurechnen hiesse, Geld
   * abfliessen zu lassen, das auf dem Konto bleibt.
   */
  it("lässt ein Budget mit Übertrag aussen vor (bis Migration 81 ein aufbauendes Budget)", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto()], buchungen: [], regeln: [],
      budgetsicht: { ...sicht([]), budgets: [{ id: "r", kategorieId: "k", kontoId: "giro", art: "uebertrag", start: "2026-01-01", betraege: [{ abMonat: "2026-01", betrag: 40000 }] }] },
      heute: HEUTE, tage: 29,
    });
    expect(v.erwartet.tiefstand).toBe(100000);
  });

  it("ist ohne Budgetsicht identisch mit der festen Linie", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto()], buchungen: [], regeln: [regel()], heute: HEUTE, tage: 30,
    });
    expect(v.erwartet).toEqual(v.fest);
  });

  /**
   * Was diesen Monat schon ausgegeben wurde, steht im Kontostand. Es noch einmal aus dem
   * Budget abzuziehen zöge es zweimal ab — und aus einem gesunden Konto würde eine
   * Warnung.
   */
  it("zieht im laufenden Monat nur den offenen Rest ab", () => {
    const verbraucht = {
      buchungen: [
        { id: "x", datum: "2026-06-01", betrag: -24000, kontoId: "giro", kategorieId: "leben", charakter: "Aufwand" as const, quelle: "manuell" as const },
      ],
      kategorien: KATEGORIEN,
      budgets: [budget()],
      vertragsBuchungen: new Set<string>(),
    };
    const [v] = liquiditaetsvorschau({
      konten: [konto()], buchungen: [], regeln: [],
      budgetsicht: verbraucht,
      heute: HEUTE, tage: 29,
    });
    // Von 300 € sind noch 60 € offen → 2 €/Tag über 30 Tage. Der Kontostand bleibt bei
    // 1000 €: die verbrauchte Buchung steht in der Budgetsicht, nicht im Ledger.
    expect(v.erwartet.tiefstand).toBe(94000);
  });

  it("nimmt ein Budget eines anderen Kontos nicht mit", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto()], buchungen: [], regeln: [],
      budgetsicht: sicht([budget({ kontoId: "anderes" })]),
      heute: HEUTE, tage: 29,
    });
    expect(v.erwartet.tiefstand).toBe(100000);
  });
});

describe("handlungsbedarf", () => {
  const ok = { kontoId: "a", start: 0, fest: { tiefstand: 100, tiefstandAm: HEUTE }, erwartet: { tiefstand: 50, tiefstandAm: HEUTE }, tage: [], posten: [] };
  const weich = { kontoId: "b", start: 0, fest: { tiefstand: 100, tiefstandAm: HEUTE }, erwartet: { tiefstand: -10, tiefstandAm: "2026-06-20", minusAb: "2026-06-20" }, tage: [], posten: [] };
  const hart = { kontoId: "c", start: 0, fest: { tiefstand: -50, tiefstandAm: "2026-06-25", minusAb: "2026-06-25" }, erwartet: { tiefstand: -80, tiefstandAm: "2026-06-25", minusAb: "2026-06-25" }, tage: [], posten: [] };

  it("nennt nur Konten, die ins Minus laufen", () => {
    expect(handlungsbedarf([ok, weich]).map((v) => v.kontoId)).toEqual(["b"]);
  });

  // Das eine ist ein Termin, das andere eine Annahme — und beim Ansehen zählt zuerst,
  // was ohne eigenes Zutun eintritt.
  it("stellt das sichere Minus vor das erwartete", () => {
    expect(handlungsbedarf([weich, hart]).map((v) => v.kontoId)).toEqual(["c", "b"]);
  });

  it("meldet nichts, wenn nichts ansteht", () => {
    expect(handlungsbedarf([ok])).toEqual([]);
  });
});

describe("liquiditaetsvorschau — stillgelegte Konten", () => {
  it("lässt ein stillgelegtes Konto aus", () => {
    // Die Vorausschau-Hälfte der Regel. Ein Konto, das niemand mehr führt, hat keine
    // nächsten 90 Tage; eine Warnung darüber wäre eine, an der man nichts tun kann — und
    // die Handlungsbedarf-Karte ist die einzige, die VERSCHWINDET, wenn nichts anliegt.
    // Eine Dauerzeile darin nähme ihr genau das, was sie wirksam macht.
    const zeilen = liquiditaetsvorschau({
      konten: [konto({ id: "giro" }), konto({ id: "alt", aktiv: false, saldo: -50000 })],
      buchungen: [], regeln: [], heute: HEUTE, tage: 30,
    });
    expect(zeilen.map((z) => z.kontoId)).toEqual(["giro"]);
  });

  it("meldet für ein stillgelegtes Konto keinen Handlungsbedarf", () => {
    const bedarf = handlungsbedarf(
      liquiditaetsvorschau({
        konten: [konto({ id: "alt", aktiv: false, saldo: -50000 })],
        buchungen: [], regeln: [], heute: HEUTE, tage: 30,
      }),
    );
    expect(bedarf).toEqual([]);
  });

  it("rechnet ein Konto OHNE Angabe weiter mit", () => {
    // Fehlend heisst JA — sonst fiele mit der Einführung des Feldes jedes Konto aus der
    // Vorschau, und die Karte wäre über Nacht stumm.
    const zeilen = liquiditaetsvorschau({
      konten: [konto()], buchungen: [], regeln: [], heute: HEUTE, tage: 30,
    });
    expect(zeilen).toHaveLength(1);
  });
});

describe("liquiditaetskurve — die Summe Tag fuer Tag", () => {
  it("fuehrt die Reihe, aus der die Befunde kommen, und die Posten mit Namen", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto()], buchungen: [], regeln: [regel({ bezeichnung: "Ohlert" })], heute: HEUTE, tage: 10,
    });
    expect(v.tage).toHaveLength(11);
    expect(v.tage[0]).toEqual({ datum: HEUTE, fest: 100000, erwartet: 100000, budgetanteil: 0 });
    // Die Stufe faellt auf den Tag der Faelligkeit, nicht davor.
    expect(v.tage[3].fest).toBe(100000);
    expect(v.tage[4]).toMatchObject({ datum: "2026-06-05", fest: 20000 });
    expect(v.posten).toEqual([{ datum: "2026-06-05", regelId: "r1", bezeichnung: "Ohlert", betrag: -80000 }]);
    // Der Tiefstand ist der niedrigste Punkt DIESER Reihe — beide stammen aus einer Rechnung.
    expect(Math.min(...v.tage.map((t) => t.fest))).toBe(v.fest.tiefstand);
  });

  it("weist den Budgetanteil je Tag aus — er ist der Abstand der beiden Linien", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto()], buchungen: [], regeln: [], budgetsicht: sicht([budget()]), heute: HEUTE, tage: 3,
    });
    // 300,00 auf 30 Junitage.
    expect(v.tage[0].budgetanteil).toBe(1000);
    expect(v.tage[2].fest - v.tage[2].erwartet).toBe(3000);
  });

  it("summiert die Konten und laesst eine Umbuchung zwischen ihnen heraus", () => {
    const vorschauen = liquiditaetsvorschau({
      konten: [konto(), konto({ id: "tagesgeld", bezeichnung: "Tagesgeld", saldo: 50000 })],
      buchungen: [],
      regeln: [
        regel({ id: "r-miete", bezeichnung: "Kesselmann" }),
        regel({
          id: "r-um", bezeichnung: "Vibora", betrag: -10000, charakter: "Umschichtung",
          kontoId: "giro", gegenkontoId: "tagesgeld", startdatum: "2026-06-05",
        }),
      ],
      heute: HEUTE,
      tage: 10,
    });
    const kurve = liquiditaetskurve(vorschauen);
    expect(kurve).toHaveLength(11);
    expect(kurve[0].fest).toBe(150000);
    const tag = kurve.find((t) => t.datum === "2026-06-05")!;
    // Nur die Miete aendert die Summe; die Umbuchung hebt sich auf.
    expect(tag.fest).toBe(70000);
    expect(tag.posten).toEqual([{ bezeichnung: "Kesselmann", betrag: -80000 }]);
  });

  it("behaelt eine Umbuchung auf ein Konto ausserhalb der Auswahl", () => {
    const vorschauen = liquiditaetsvorschau({
      konten: [konto()],
      buchungen: [],
      regeln: [regel({ id: "r-um", bezeichnung: "Brandauer", betrag: -10000, charakter: "Umschichtung", gegenkontoId: "depot" })],
      heute: HEUTE,
      tage: 10,
    });
    const tag = liquiditaetskurve(vorschauen).find((t) => t.datum === "2026-06-05")!;
    expect(tag.posten).toEqual([{ bezeichnung: "Brandauer", betrag: -10000 }]);
  });
});

/**
 * Eine Rate, die schon gebucht ist, steckt im Kontostand. Die Vorschau zog sie trotzdem
 * an ihrem Termin ab — am Tag der Abbuchung stand das Konto um eine ganze Rate zu tief.
 * Was „gebucht" heisst, entscheidet die Zuordnung der Buchung zum Vertrag, nicht ein
 * Betrag, der zufällig passt. Alle Werte erfunden.
 */
describe("liquiditaetsvorschau — eine schon gebuchte Fälligkeit", () => {
  const zahlung = (over: Partial<IstBuchung> = {}): IstBuchung => ({
    id: "z1",
    datum: HEUTE,
    betrag: -80000,
    kontoId: "giro",
    charakter: "Aufwand",
    quelle: "import",
    ...over,
  });
  const zugeordnet = (...ids: string[]) => new Map(ids.map((id) => [id, "v1"]));

  it("zieht die Rate von heute nicht ein zweites Mal ab", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto()],
      buchungen: [zahlung()],
      regeln: [regel({ bezeichnung: "Tannhoff", startdatum: HEUTE, vertragId: "v1" })],
      vertragJeBuchung: zugeordnet("z1"),
      heute: HEUTE,
      tage: 20,
    });
    expect(v.start).toBe(20000);
    expect(v.fest.tiefstand).toBe(20000);
    expect(v.tage[0].fest).toBe(20000);
    expect(v.posten).toEqual([]);
  });

  it("erkennt eine Rate, die die Bank einige Tage vor dem Termin eingezogen hat", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto()],
      buchungen: [zahlung({ datum: "2026-05-29" })],
      regeln: [regel({ bezeichnung: "Wessling", startdatum: "2026-01-03", vertragId: "v1" })],
      vertragJeBuchung: zugeordnet("z1"),
      heute: HEUTE,
      tage: 20,
    });
    expect(v.fest.tiefstand).toBe(20000);
    expect(v.posten).toEqual([]);
  });

  it("lässt die nächste Rate stehen", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto({ saldo: 200000 })],
      buchungen: [zahlung()],
      regeln: [regel({ bezeichnung: "Brunkhorst", startdatum: HEUTE, vertragId: "v1" })],
      vertragJeBuchung: zugeordnet("z1"),
      heute: HEUTE,
      tage: 40,
    });
    expect(v.posten.map((p) => p.datum)).toEqual(["2026-07-01"]);
    expect(v.fest).toMatchObject({ tiefstand: 40000, tiefstandAm: "2026-07-01" });
  });

  it("lässt eine Rate stehen, zu der es nur eine Buchung OHNE Zuordnung gibt", () => {
    // Derselbe Betrag am selben Tag ist keine Aussage — das kann eine andere Zahlung sein.
    const [v] = liquiditaetsvorschau({
      konten: [konto({ saldo: 200000 })],
      buchungen: [zahlung()],
      regeln: [regel({ bezeichnung: "Odenkirch", startdatum: HEUTE, vertragId: "v1" })],
      vertragJeBuchung: new Map(),
      heute: HEUTE,
      tage: 20,
    });
    expect(v.fest.tiefstand).toBe(40000);
  });

  it("zählt eine Erstattung des Vertrags nicht als Rate", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto()],
      buchungen: [zahlung({ betrag: 3000 })],
      regeln: [regel({ bezeichnung: "Halvert", startdatum: HEUTE, vertragId: "v1" })],
      vertragJeBuchung: zugeordnet("z1"),
      heute: HEUTE,
      tage: 20,
    });
    expect(v.fest.tiefstand).toBe(23000);
  });

  it("addiert eine Einnahme, die schon da ist, nicht noch einmal", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto({ saldo: 10000 })],
      buchungen: [zahlung({ betrag: 250000, charakter: "Ertrag" })],
      regeln: [regel({ bezeichnung: "Lindqvist", betrag: 250000, charakter: "Ertrag", startdatum: HEUTE, vertragId: "v1" })],
      vertragJeBuchung: zugeordnet("z1"),
      heute: HEUTE,
      tage: 20,
    });
    expect(v.tage[v.tage.length - 1].fest).toBe(260000);
  });

  it("nimmt eine gebuchte Umbuchung auf BEIDEN Konten heraus", () => {
    // Nur das abgehende Bein trägt die Zuordnung; die Fälligkeit ist trotzdem für beide
    // Seiten erledigt — sonst wüchse das Zielkonto um eine Rate, die schon darauf liegt.
    const vorschauen = liquiditaetsvorschau({
      konten: [konto(), konto({ id: "topf", klasse: "ruecklage", saldo: 0 })],
      buchungen: [
        zahlung({ id: "ab", betrag: -20000, charakter: "Umschichtung", gegenkontoId: "topf", transferId: "t1" }),
        zahlung({ id: "an", betrag: 20000, kontoId: "topf", charakter: "Umschichtung", gegenkontoId: "giro", transferId: "t1" }),
      ],
      regeln: [regel({ bezeichnung: "Sparrate", betrag: -20000, charakter: "Umschichtung", gegenkontoId: "topf", startdatum: HEUTE, vertragId: "v1" })],
      vertragJeBuchung: zugeordnet("ab"),
      heute: HEUTE,
      tage: 20,
    });
    expect(vorschauen.map((v) => [v.kontoId, v.tage[v.tage.length - 1].fest])).toEqual([
      ["giro", 80000],
      ["topf", 20000],
    ]);
  });
});

/**
 * Eine Rate, die die Bank schon VORGEMERKT hat, steckt im Startwert. Zugerechnet wird sie
 * über die Erkennung ihres Vertrags — nie über Betrag und Tag allein. Alle Werte erfunden.
 */
describe("liquiditaetsvorschau — eine Rate, die schon als Vormerkung bei der Bank liegt", () => {
  const vorgemerkt = (gegenpartei: string, over: Partial<Vormerkung> = {}): Vormerkung => ({
    id: "vm1", zahlungskontoId: "giro", betrag: -80000, waehrung: "EUR",
    gegenpartei, verwendungszweck: "", erfasstAm: HEUTE, ...over,
  });
  const erkennt = (vertragId: string, muster: string): Vertragserkennung => ({
    vertragId,
    merkmale: [{ art: "empfaenger", muster }],
  });

  it("zieht sie am Fälligkeitstag nicht ein zweites Mal ab", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto()],
      buchungen: [],
      regeln: [regel({ bezeichnung: "Neuenkirchen", startdatum: HEUTE, vertragId: "v1" })],
      vormerkungen: [vorgemerkt("Neuenkirchen Verwaltung")],
      erkennungen: [erkennt("v1", "Neuenkirchen*")],
      heute: HEUTE,
      tage: 20,
    });
    expect(v.start).toBe(20000);
    expect(v.fest.tiefstand).toBe(20000);
    expect(v.posten).toEqual([]);
  });

  it("erkennt die Rate auch, wenn die Bank sie einige Tage vorher vormerkt", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto()],
      buchungen: [],
      regeln: [regel({ bezeichnung: "Grasberg", startdatum: "2026-06-04", vertragId: "v1" })],
      vormerkungen: [vorgemerkt("Grasberg", { datum: "2026-06-02" })],
      erkennungen: [erkennt("v1", "Grasberg*")],
      heute: HEUTE,
      tage: 20,
    });
    expect(v.fest.tiefstand).toBe(20000);
  });

  it("lässt die folgende Rate stehen", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto({ saldo: 200000 })],
      buchungen: [],
      regeln: [regel({ bezeichnung: "Fintel", startdatum: HEUTE, vertragId: "v1" })],
      vormerkungen: [vorgemerkt("Fintel")],
      erkennungen: [erkennt("v1", "Fintel*")],
      heute: HEUTE,
      tage: 40,
    });
    expect(v.posten.map((p) => p.datum)).toEqual(["2026-07-01"]);
    expect(v.fest.tiefstand).toBe(40000);
  });

  it("rechnet nichts zu, nur weil Betrag und Tag passen", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto({ saldo: 200000 })],
      buchungen: [],
      regeln: [regel({ bezeichnung: "Bothel", startdatum: HEUTE, vertragId: "v1" })],
      vormerkungen: [vorgemerkt("Ganz Anderer")],
      erkennungen: [erkennt("v1", "Bothel*")],
      heute: HEUTE,
      tage: 20,
    });
    // Vormerkung UND Rate gehen ab: zwei verschiedene Zahlungen.
    expect(v.fest.tiefstand).toBe(40000);
  });

  it("rechnet nichts zu, wenn zwei Verträge die Vormerkung erkennen", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto({ saldo: 300000 })],
      buchungen: [],
      regeln: [
        regel({ id: "r1", bezeichnung: "Hemslingen A", startdatum: HEUTE, vertragId: "v1" }),
        regel({ id: "r2", bezeichnung: "Hemslingen B", startdatum: HEUTE, vertragId: "v2" }),
      ],
      vormerkungen: [vorgemerkt("Hemslingen")],
      erkennungen: [erkennt("v1", "Hemslingen*"), erkennt("v2", "Hemslingen*")],
      heute: HEUTE,
      tage: 20,
    });
    expect(v.fest.tiefstand).toBe(300000 - 80000 - 160000);
  });

  it("rechnet ohne Erkennungsregeln wie bisher", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto({ saldo: 200000 })],
      buchungen: [],
      regeln: [regel({ bezeichnung: "Kirchwalsede", startdatum: HEUTE, vertragId: "v1" })],
      vormerkungen: [vorgemerkt("Kirchwalsede")],
      heute: HEUTE,
      tage: 20,
    });
    expect(v.fest.tiefstand).toBe(40000);
  });
});

/**
 * Eine Rate, die vor heute fällig war und weder gebucht noch vorgemerkt ist, geht noch
 * ab. Sie stand bis 2026-12-04 in keiner Linie mehr. Alle Werte erfunden.
 */
describe("liquiditaetsvorschau — eine überfällige Rate", () => {
  it("setzt sie auf heute an und nennt ihren eigentlichen Tag", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto()],
      buchungen: [],
      regeln: [regel({ bezeichnung: "Wittorf", startdatum: "2026-05-28", vertragId: "v1" })],
      heute: HEUTE,
      tage: 20,
    });
    expect(v.start).toBe(100000);
    expect(v.tage[0].fest).toBe(20000);
    expect(v.posten).toEqual([
      { datum: HEUTE, regelId: "r1", bezeichnung: "Wittorf", betrag: -80000, ueberfaelligSeit: "2026-05-28" },
    ]);
  });

  it("lässt sie fallen, sobald sie gebucht ist — auch verspätet", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto()],
      buchungen: [{ id: "z1", datum: "2026-05-31", betrag: -80000, kontoId: "giro", charakter: "Aufwand", quelle: "import" }],
      regeln: [regel({ bezeichnung: "Ahausen", startdatum: "2026-05-28", vertragId: "v1" })],
      vertragJeBuchung: new Map([["z1", "v1"]]),
      heute: HEUTE,
      tage: 20,
    });
    expect(v.fest.tiefstand).toBe(20000);
    expect(v.posten).toEqual([]);
  });

  it("lässt sie fallen, wenn sie als Vormerkung schon im Startwert steckt", () => {
    const [v] = liquiditaetsvorschau({
      konten: [konto()],
      buchungen: [],
      regeln: [regel({ bezeichnung: "Reessum", startdatum: "2026-05-28", vertragId: "v1" })],
      vormerkungen: [{
        id: "vm1", zahlungskontoId: "giro", betrag: -80000, waehrung: "EUR",
        gegenpartei: "Reessum", verwendungszweck: "", erfasstAm: HEUTE,
      }],
      erkennungen: [{ vertragId: "v1", merkmale: [{ art: "empfaenger", muster: "Reessum*" }] }],
      heute: HEUTE,
      tage: 20,
    });
    expect(v.start).toBe(20000);
    expect(v.fest.tiefstand).toBe(20000);
  });

  it("reicht nicht weiter zurück als einen halben Takt", () => {
    // Am 01.06. liegt die Fälligkeit vom 10.05. weiter weg als die vom 10.06. — eine
    // Zahlung von heute zählte schon für die neue.
    const [v] = liquiditaetsvorschau({
      konten: [konto({ saldo: 200000 })],
      buchungen: [],
      regeln: [regel({ bezeichnung: "Horstedt", startdatum: "2026-01-10", vertragId: "v1" })],
      heute: HEUTE,
      tage: 20,
    });
    expect(v.posten.map((p) => [p.datum, p.ueberfaelligSeit])).toEqual([["2026-06-10", undefined]]);
  });

  it("setzt eine überfällige Umbuchung auf BEIDEN Konten an", () => {
    const vorschauen = liquiditaetsvorschau({
      konten: [konto(), konto({ id: "topf", klasse: "ruecklage", saldo: 0 })],
      buchungen: [],
      regeln: [regel({ bezeichnung: "Sparrate", betrag: -20000, charakter: "Umschichtung", gegenkontoId: "topf", startdatum: "2026-05-29", vertragId: "v1" })],
      heute: HEUTE,
      tage: 10,
    });
    expect(vorschauen.map((v) => [v.kontoId, v.tage[0].fest])).toEqual([
      ["giro", 80000],
      ["topf", 20000],
    ]);
  });

  it("reicht den eigentlichen Tag bis in die Kurve durch", () => {
    const kurve = liquiditaetskurve(
      liquiditaetsvorschau({
        konten: [konto()],
        buchungen: [],
        regeln: [regel({ bezeichnung: "Bötersen", startdatum: "2026-05-28", vertragId: "v1" })],
        heute: HEUTE,
        tage: 5,
      }),
    );
    expect(kurve[0].posten).toEqual([{ bezeichnung: "Bötersen", betrag: -80000, ueberfaelligSeit: "2026-05-28" }]);
  });
});
