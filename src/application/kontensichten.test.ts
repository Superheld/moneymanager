// Tests der Konten-Sicht — Schwerpunkt Dublettenmarkierung im Ledger.
//
// Die Beträge und Namen sind erfunden; nachgebaut ist nur die FORM, in der die beiden
// Quellen sich unterscheiden (Finanzguru hängt den Kartennummern-Block an, die Bank
// stellt den Buchungstext voran) — das Repo ist öffentlich.

import { describe, expect, it } from "vitest";
import {
  dublettenvergleichLaden,
  kontenLaden,
  kontoauszugLaden,
  kontoauszugzeilenLaden,
  type KontenDeps,
  type Registerfilter,
  type Registerzeile,
} from "./kontensichten";
import type { ImportLauf, Umsatz } from "./import";
import type { IstBuchung, Vertrag, Vertragszuordnung, Zahlungskonto } from "../core";
import { freigabeAus, type Dublettenfreigabe, type Dublettenverdacht } from "./dubletten/dublettensicht";

const KONTO: Zahlungskonto = {
  id: "giro", bezeichnung: "Girokonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0,
};

const LAEUFE: ImportLauf[] = [
  { id: "l-datei", quelle: "finanzguru", zeitpunkt: "2026-08-18T09:00:00.000Z", eingelesen: 2, neu: 2, duplikate: 0 },
  { id: "l-bank", quelle: "fints", zeitpunkt: "2026-08-19T09:00:00.000Z", eingelesen: 2, neu: 2, duplikate: 0 },
];

function buchung(over: Partial<IstBuchung> = {}): IstBuchung {
  return {
    id: "b1", datum: "2026-08-11", betrag: -5700, kontoId: "giro",
    charakter: "Aufwand", quelle: "import", ...over,
  };
}

function umsatz(over: Partial<Umsatz> = {}): Umsatz {
  return {
    id: "u1", laufId: "l-datei", zahlungskontoId: "giro", buchungstag: "2026-08-11",
    betrag: -5700, waehrung: "EUR", gegenpartei: "Musterladen",
    verwendungszweck: "Musterladen, Musterstadt", rohHash: "h1",
    status: "verbucht", istbuchungId: "b1", ...over,
  };
}

function deps(
  buchungen: IstBuchung[],
  umsaetze: Umsatz[],
  freigaben: Dublettenfreigabe[] = [],
  vertraege: { zuordnungen?: Vertragszuordnung[]; vertraege?: Vertrag[] } = {},
): KontenDeps {
  return {
    kontoRepo: { async alle() { return [KONTO]; }, async speichern() {}, async aktivSetzen() {}, async loeschen() {} },
    // Die kleinen Ports des gezielten Lesens als Filter über dieselben Listen — in der
    // Reihenfolge der Liste, wie `alle()`. Das Umfeld der Dublettenprüfung darf mehr liefern
    // als nötig (`BelegeImUmfeld`), hier also alles.
    ledger: {
      async alle() { return buchungen; },
      async nachKonto(kontoId: string) { return buchungen.filter((b) => b.kontoId === kontoId); },
      async vorhandene(ids: readonly string[]) { return new Set(ids.filter((id) => buchungen.some((b) => b.id === id))); },
      async speichern() {}, async loeschen() {},
    } as unknown as KontenDeps["ledger"],
    kategorieRepo: { async alle() { return []; }, async speichern() {}, async loeschen() {} },
    umsatzRepo: {
      async alle() { return umsaetze; },
      async umfeldDesKontos() { return umsaetze; },
      async offene() { return umsaetze.filter((u) => u.status === "neu"); },
    } as unknown as KontenDeps["umsatzRepo"],
    laufRepo: {
      async alle() { return LAEUFE; },
      async nachIds(ids: readonly string[]) { return LAEUFE.filter((l) => ids.includes(l.id)); },
      async speichern() {}, async loeschen() {},
    },
    freigabeRepo: {
      async alle() { return freigaben; },
      async speichern() {}, async entfernen() {},
    },
    ankerRepo: { async alle() { return []; }, async speichern() {}, async entfernen() {} },
    kontozuordnungen: async () => [],
    zuordnungRepo: {
      async alle() { return vertraege.zuordnungen ?? []; },
      async zuBuchungen(ids: readonly string[]) { return (vertraege.zuordnungen ?? []).filter((z) => ids.includes(z.istbuchungId)); },
      async speichern() {}, async loeschen() {},
    },
    vertragRepo: {
      async alle() { return vertraege.vertraege ?? []; },
      async speichern() {}, async loeschen() {},
    } as unknown as KontenDeps["vertragRepo"],
    budgetRepo: { async alle() { return []; } } as unknown as KontenDeps["budgetRepo"],
    ruecklagenRepo: {
      async alle() { return []; }, async beendete() { return []; }, async ausbuchungen() { return []; },
    } as unknown as KontenDeps["ruecklagenRepo"],
    ruecklagenzuordnungRepo: { async alle() { return []; }, async zuBuchungen() { return []; }, async setzen() {}, async entfernen() {} },
  };
}

/** Der Filter ohne Eingabe, wie die Oberfläche ihn beim Öffnen schickt. */
const OHNE_FILTER: Registerfilter = {
  suche: "", art: "alle", kategorie: "alle", nurDubletten: false,
  waehrung: { code: "EUR", skala: 2 }, locale: "de-DE",
};

/** Das Gebuchte des Kontos „giro", eine grosse Seite — die Zeilen, neueste zuerst. */
async function auszug(d: KontenDeps, filter: Partial<Registerfilter> = {}): Promise<readonly Registerzeile[]> {
  const seite = await kontoauszugLaden(d, "giro", { ...OHNE_FILTER, ...filter }, { ab: 0, anzahl: 500 }, "2026-08-20");
  return seite!.zeilen;
}

/** Der Dublettenverdacht je Buchung, wie er an den Zeilen des Auszugs steht. */
async function verdacht(d: KontenDeps): Promise<Map<string, Dublettenverdacht>> {
  return new Map((await auszug(d)).flatMap((r) => (r.dublette ? [[r.buchung.id, r.dublette] as const] : [])));
}

/** Dieselbe Zahlung, einmal aus der Datei und einmal von der Bank. */
const AUS_DATEI = umsatz({ id: "u-datei", laufId: "l-datei", istbuchungId: "b-datei" });
const AUS_BANK = umsatz({
  id: "u-bank", laufId: "l-bank", istbuchungId: "b-bank", rohHash: "h2",
  verwendungszweck: "Musterladen, Musterstadt DEKarte Nr 1",
});

describe("Dublettenmarkierung im Ledger", () => {
  it("markiert BEIDE Zeilen — es gibt kein Original", async () => {
    const v = await verdacht(
      deps([buchung({ id: "b-datei" }), buchung({ id: "b-bank" })], [AUS_DATEI, AUS_BANK]),
    );
    expect(v.get("b-datei")?.zwillingIstId).toBe("b-bank");
    expect(v.get("b-bank")?.zwillingIstId).toBe("b-datei");
  });

  it("schweigt bei zwei gleichen Zahlungen AUS DEMSELBEN Lauf", async () => {
    // Der Import hat über genau diese Menge schon entschieden und beide durchgelassen.
    // Am echten Bestand waren solche Paare durchweg echte Mehrfachzahlungen: derselbe
    // Übertrag mehrmals an einem Tag, zweimal derselbe Anbieter.
    const a = umsatz({ id: "u-a", istbuchungId: "b-a" });
    const b = umsatz({ id: "u-b", istbuchungId: "b-b", rohHash: "h2" });
    const v = await verdacht(
      deps([buchung({ id: "b-a" }), buchung({ id: "b-b" })], [a, b]),
    );
    expect(v.size).toBe(0);
  });

  it("prüft je Konto getrennt", async () => {
    const fremd = umsatz({ id: "u-fremd", laufId: "l-bank", zahlungskontoId: "bar", istbuchungId: "b-fremd" });
    const v = await verdacht(
      deps([buchung({ id: "b-datei" }), buchung({ id: "b-fremd", kontoId: "bar" })], [AUS_DATEI, fremd]),
    );
    expect(v.size).toBe(0);
  });

  it("lässt noch offene Zeilen aus — sie stehen nicht im Saldo", async () => {
    const offen = umsatz({ id: "u-offen", laufId: "l-bank", status: "neu", istbuchungId: undefined });
    const v = await verdacht(deps([buchung({ id: "b-datei" })], [AUS_DATEI, offen]));
    expect(v.size).toBe(0);
  });

  it("schweigt, wenn die zweite Buchung gelöscht wurde", async () => {
    // Der gemeldete Fall: das Duplikat war aus dem Ledger entfernt, der Umsatz stand aber
    // weiter auf „verbucht" und zeigte auf eine Buchung, die es nicht mehr gibt. Im
    // Ledger war nichts mehr doppelt — angemahnt wurde es trotzdem.
    const v = await verdacht(
      deps([buchung({ id: "b-datei" })], [AUS_DATEI, AUS_BANK]), // „b-bank" fehlt im Ledger
    );
    expect(v.size).toBe(0);
  });

  it("schweigt bei einem Paar, das von Hand freigegeben wurde", async () => {
    const v = await verdacht(
      deps(
        [buchung({ id: "b-datei" }), buchung({ id: "b-bank" })],
        [AUS_DATEI, AUS_BANK],
        [freigabeAus(AUS_BANK.id, AUS_DATEI.id, "2026-08-20T10:00:00.000Z")],
      ),
    );
    // Auch in der anderen Richtung angelegt — der Schlüssel ist richtungslos.
    expect(v.size).toBe(0);
  });

  it("hängt den Befund an die Registerzeile", async () => {
    const zeilen = await auszug(
      deps([buchung({ id: "b-datei" }), buchung({ id: "b-bank" })], [AUS_DATEI, AUS_BANK]),
    );
    expect(zeilen).toHaveLength(2);
    for (const zeile of zeilen) {
      expect(zeile.dublette?.urteil).toBe("identisch");
      expect(zeile.dublette?.gruende.length).toBeGreaterThan(0);
    }
  });
});

/**
 * Die Beschriftung einer Registerzeile fällt über mehrere Stufen zurück. Sie ist keine
 * Kosmetik: eine Zeile ohne jede Beschriftung sieht im Register aus wie ein Datenfehler,
 * obwohl die Angabe da ist — nur in einem anderen Feld.
 */
describe("Bezeichnung der Registerzeile", () => {
  function ersteZeile(b: IstBuchung, u: Umsatz) {
    return auszug(deps([b], [u])).then((zeilen) => zeilen[0]);
  }

  it("nimmt den Verwendungszweck, wenn die Bank keinen Empfänger mitschickt", async () => {
    const zeile = await ersteZeile(
      buchung({ id: "b1" }),
      umsatz({ gegenpartei: "", verwendungszweck: "Kartenzahlung Beleg 4711" }),
    );
    expect(zeile.bezeichnung).toBe("Kartenzahlung Beleg 4711");
  });

  it("lässt dem Empfänger den Vortritt, solange es einen gibt", async () => {
    const zeile = await ersteZeile(
      buchung({ id: "b1" }),
      umsatz({ gegenpartei: "Kesselmann", verwendungszweck: "Rechnung 4711" }),
    );
    expect(zeile.bezeichnung).toBe("Kesselmann");
  });

  it("lässt die eigene Bezeichnung gegen beides gewinnen", async () => {
    const zeile = await ersteZeile(
      buchung({ id: "b1", notiz: "Talmberg" }),
      umsatz({ gegenpartei: "Kesselmann", verwendungszweck: "Rechnung 4711" }),
    );
    expect(zeile.bezeichnung).toBe("Talmberg");
  });

  it("bleibt leer, wenn die Quelle gar nichts geliefert hat", async () => {
    const zeile = await ersteZeile(
      buchung({ id: "b1" }),
      umsatz({ gegenpartei: "", verwendungszweck: "" }),
    );
    expect(zeile.bezeichnung).toBe("");
  });
});

/**
 * Die Vertragsmarkierung im Auszug.
 *
 * Die Zuordnung stand seit jeher an der Buchung — sichtbar war sie nur im Dialog. In der
 * Liste musste man jede Zeile einzeln öffnen, um zu erfahren, ob sie zu einem Vertrag
 * gehört; genau die Frage, die man in einer Liste nebenbei beantwortet haben will.
 */
describe("Vertragsmarkierung", () => {
  const buchung: IstBuchung = {
    id: "b1", datum: "2026-08-11", betrag: -5700, kontoId: "giro",
    charakter: "Aufwand", quelle: "import",
  };
  const vertrag = { id: "v1", anbieter: "Ohlert", beginn: "2024-01-01",
    verlaengerung: "automatisch", status: "aktiv" } as Vertrag;

  it("hängt den Anbieternamen an die Registerzeile", async () => {
    const zeilen = await auszug(
      deps([buchung], [], [], {
        zuordnungen: [{ istbuchungId: "b1", vertragId: "v1", herkunft: "automatisch" }],
        vertraege: [vertrag],
      }),
    );
    expect(zeilen[0].vertragsname).toBe("Ohlert");
  });

  /**
   * `vertragId: null` ist kein fehlender Wert, sondern die Aussage „gehört ausdrücklich
   * zu keinem Vertrag". Sie darf keine Markierung erzeugen — sonst behauptete die Liste
   * das Gegenteil dessen, was jemand entschieden hat.
   */
  it("markiert nicht, wo ausdrücklich kein Vertrag gilt", async () => {
    const zeilen = await auszug(
      deps([buchung], [], [], {
        zuordnungen: [{ istbuchungId: "b1", vertragId: null, herkunft: "manuell" }],
        vertraege: [vertrag],
      }),
    );
    expect(zeilen[0].vertragsname).toBeUndefined();
  });

  it("markiert nicht bei einem Verweis auf einen Vertrag, den es nicht mehr gibt", async () => {
    const zeilen = await auszug(
      deps([buchung], [], [], {
        zuordnungen: [{ istbuchungId: "b1", vertragId: "weg", herkunft: "automatisch" }],
        vertraege: [vertrag],
      }),
    );
    expect(zeilen[0].vertragsname).toBeUndefined();
  });
});

/**
 * Der Auszug kommt seitenweise, und gefiltert wird über das GANZE Register — nicht über
 * die geladene Seite (seit 2026-12-07). Sonst fände eine Suche nur, was zufällig schon
 * geladen ist, und die Trefferzahl hiesse „auf dieser Seite".
 */
describe("Der Auszug in Seiten", () => {
  /** Zehn Buchungen an zehn Tagen, die älteste zuerst; jede dritte geht an „Varnhorn". */
  function zehn(): IstBuchung[] {
    return Array.from({ length: 10 }, (_, i) => ({
      id: `b${i}`, datum: `2026-08-${String(i + 1).padStart(2, "0")}`, betrag: i % 2 ? 1000 : -500,
      kontoId: "giro", charakter: i % 2 ? "Ertrag" : "Aufwand", quelle: "manuell",
      notiz: i % 3 === 0 ? "Varnhorn" : `Zeile ${i}`,
    }) as IstBuchung);
  }

  it("liefert die neuesten zuerst, eine Seite und die Zahl aller Treffer", async () => {
    const seite = await kontoauszugLaden(deps(zehn(), []), "giro", OHNE_FILTER, { ab: 0, anzahl: 4 }, "2026-08-20");
    expect(seite!.zeilen.map((r) => r.buchung.id)).toEqual(["b9", "b8", "b7", "b6"]);
    expect(seite!.treffer).toBe(10);
    expect(seite!.gebucht).toBe(10);
  });

  it("rechnet den laufenden Saldo über das ganze Register, auch auf einer Folgeseite", async () => {
    const d = deps(zehn(), []);
    const ganz = await auszug(d);
    const folge = await kontoauszugLaden(d, "giro", OHNE_FILTER, { ab: 4, anzahl: 4 }, "2026-08-20");
    expect(folge!.zeilen).toEqual(ganz.slice(4, 8));
    // Die jüngste Zeile trägt den Stand von heute.
    expect(ganz[0].saldo).toBe(folge!.standHeute);
  });

  it("sucht über alle Zeilen, nicht nur über die erste Seite", async () => {
    const seite = await kontoauszugLaden(deps(zehn(), []), "giro", { ...OHNE_FILTER, suche: "varnhorn" }, { ab: 0, anzahl: 2 }, "2026-08-20");
    expect(seite!.treffer).toBe(4);
    expect(seite!.zeilen.map((r) => r.buchung.id)).toEqual(["b9", "b6"]);
    // Ohne Filter bleibt die Zahl des ganzen Registers: der leere Zustand hängt an ihr.
    expect(seite!.gebucht).toBe(10);
  });

  it("filtert nach Art über alle Zeilen", async () => {
    const seite = await kontoauszugLaden(deps(zehn(), []), "giro", { ...OHNE_FILTER, art: "einnahmen" }, { ab: 0, anzahl: 100 }, "2026-08-20");
    expect(seite!.zeilen.every((r) => r.buchung.betrag > 0)).toBe(true);
    expect(seite!.treffer).toBe(5);
  });

  it("weist eine unsinnige Seitenwahl ab", async () => {
    await expect(kontoauszugLaden(deps(zehn(), []), "giro", OHNE_FILTER, { ab: -1, anzahl: 10 }, "2026-08-20")).rejects.toThrow();
    await expect(kontoauszugLaden(deps(zehn(), []), "giro", OHNE_FILTER, { ab: 0, anzahl: 0 }, "2026-08-20")).rejects.toThrow();
  });

  it("kennt kein fremdes Konto", async () => {
    expect(await kontoauszugLaden(deps(zehn(), []), "weg", OHNE_FILTER, { ab: 0, anzahl: 10 }, "2026-08-20")).toBeNull();
  });

  it("sagt an jeder Zeile, ob die Bank sie geliefert hat (Löschschutz)", async () => {
    const zeilen = await auszug(
      deps([buchung({ id: "b-datei" }), buchung({ id: "b-bank" })], [AUS_DATEI, AUS_BANK]),
    );
    const ausBank = new Map(zeilen.map((r) => [r.buchung.id, r.ausBankabruf]));
    expect(ausBank.get("b-bank")).toBe(true);
    expect(ausBank.get("b-datei")).toBe(false);
  });

  it("trägt den Verwendungszweck nicht hinaus — die Suche findet ihn trotzdem", async () => {
    const zeilen = await auszug(deps([buchung({ id: "b-datei", notiz: undefined })], [AUS_DATEI]));
    expect(Object.keys(zeilen[0])).not.toContain("verwendungszweck");
    expect(Object.keys(zeilen[0])).not.toContain("zeile");
    const seite = await kontoauszugLaden(
      deps([buchung({ id: "b-datei", notiz: undefined })], [AUS_DATEI]),
      "giro", { ...OHNE_FILTER, suche: "musterstadt" }, { ab: 0, anzahl: 10 }, "2026-08-20",
    );
    expect(seite!.treffer).toBe(1);
  });
});

/**
 * Einzelne Zeilen nach einer Änderung, die nur sie betrifft (seit Leitung 9, mit Filter und
 * Kopf seit Leitung 11). Dass sie dieselben sind wie aus einer Seite, prüft
 * `adapters/kontoauszugSeiten.test.ts` gegen den Spielstand; hier die Form der Antwort.
 */
describe("kontoauszugzeilenLaden", () => {
  function drei(): IstBuchung[] {
    return ["z0", "z1", "z2"].map((id, i) => buchung({ id, datum: `2026-08-0${i + 1}`, betrag: -100 * (i + 1), notiz: `Ohlert ${i}` }));
  }

  it("liefert in der Reihenfolge der Treffer, mit Stelle, laufendem Saldo und Einordnung wie die Seite", async () => {
    const d = deps(drei(), []);
    const seite = await auszug(d);
    const antwort = await kontoauszugzeilenLaden(d, "giro", ["z0", "z2"], OHNE_FILTER, "2026-08-20");
    // Neueste zuerst: z2 steht an Stelle 0, z0 an Stelle 2.
    expect(antwort!.zeilen).toEqual([
      { zeile: seite.find((r) => r.buchung.id === "z2"), stelle: 0 },
      { zeile: seite.find((r) => r.buchung.id === "z0"), stelle: 2 },
    ]);
  });

  it("nimmt den Filter: eine Zeile, die nicht passt, fehlt, und Stelle und Kopf zählen nur Treffer", async () => {
    const d = deps(drei(), []);
    const filter = { ...OHNE_FILTER, suche: "ohlert 0" };
    const antwort = await kontoauszugzeilenLaden(d, "giro", ["z0", "z1"], filter, "2026-08-20");
    const seite = await kontoauszugLaden(d, "giro", filter, { ab: 0, anzahl: 10 }, "2026-08-20");
    expect(antwort!.zeilen.map((z) => [z.zeile.buchung.id, z.stelle])).toEqual([["z0", 0]]);
    const { zeilen: _z, ab: _ab, ...kopf } = seite!;
    expect(antwort!.kopf).toEqual(kopf);
    expect(antwort!.kopf.treffer).toBe(1);
  });

  it("lässt weg, was es auf diesem Konto nicht gibt", async () => {
    const d = deps(drei(), []);
    expect((await kontoauszugzeilenLaden(d, "giro", ["z1", "weg"], OHNE_FILTER, "2026-08-20"))!.zeilen.map((z) => z.zeile.buchung.id)).toEqual(["z1"]);
    expect(await kontoauszugzeilenLaden(d, "anderes", ["z1"], OHNE_FILTER, "2026-08-20")).toBeNull();
  });

  it("weist eine Frage ab, die keine Liste von Kennungen ist", async () => {
    const d = deps(drei(), []);
    await expect(kontoauszugzeilenLaden(d, "giro", "z1" as unknown as string[], OHNE_FILTER, "2026-08-20")).rejects.toThrow();
    await expect(kontoauszugzeilenLaden(d, "giro", [1] as unknown as string[], OHNE_FILTER, "2026-08-20")).rejects.toThrow();
  });
});

/**
 * Der Vergleich eines Verdachts holt beide Seiten am Ort der Daten: der Zwilling kann auf
 * einer Seite stehen, die nicht geladen ist.
 */
describe("dublettenvergleichLaden", () => {
  it("stellt die ältere Zeile links, egal welche man öffnet", async () => {
    const d = deps(
      [buchung({ id: "b-datei", datum: "2026-08-11" }), buchung({ id: "b-bank", datum: "2026-08-12" })],
      [AUS_DATEI, { ...AUS_BANK, buchungstag: "2026-08-12" }],
    );
    for (const id of ["b-datei", "b-bank"]) {
      const v = await dublettenvergleichLaden(d, id);
      expect(v?.links.buchung.id).toBe("b-datei");
      expect(v?.rechts.buchung.id).toBe("b-bank");
      expect(v?.links.lauf?.id).toBe("l-datei");
      expect(v?.rechts.kontoName).toBe("Girokonto");
    }
  });

  it("liefert nichts ohne Verdacht", async () => {
    expect(await dublettenvergleichLaden(deps([buchung({ id: "b-datei" })], [AUS_DATEI]), "b-datei")).toBeNull();
  });
});

/**
 * Die Kontoliste trägt, was der Kontoauszug beim Öffnen zeigt, und keine Buchung: das
 * Gebuchte kommt seitenweise (oben). Ein Feld mit allen Buchungen, „damit die Oberfläche
 * selbst rechnen kann", wäre der Weg zurück (`adapters/ui/CLAUDE.md`, „Laden").
 */
describe("kontenLaden", () => {
  it("liefert Konten mit Stand, aber keine Buchungsliste", async () => {
    const sicht = await kontenLaden(deps([buchung({ id: "b1", betrag: -700 })], []));
    expect(Object.keys(sicht)).toEqual(["zeilen"]);
    expect(sicht.zeilen[0].realerStand).toBe(-700);
  });
});
