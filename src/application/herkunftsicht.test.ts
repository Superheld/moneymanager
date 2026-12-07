import { describe, expect, it } from "vitest";
import { herkunftslaeufeLaden, herkunftszeilenLaden, type HerkunftDeps, type Herkunftsfilter } from "./herkunftsicht";
import type { ImportLauf, Umsatz } from "./import";
import type { IstBuchung, Zahlungskonto } from "../core";

const GIRO: Zahlungskonto = {
  id: "giro", bezeichnung: "Girokonto", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0,
};
const BAR: Zahlungskonto = {
  id: "bar", bezeichnung: "Bargeld", typ: "Bargeld", klasse: "liquide", inhaberIds: [], saldo: 0,
};

const LAEUFE: ImportLauf[] = [
  { id: "l-datei", quelle: "finanzguru", zeitpunkt: "2026-08-10T09:00:00.000Z", eingelesen: 3, neu: 3, duplikate: 0 },
  { id: "l-abruf", quelle: "fints", zugangId: "zugang-x", zeitpunkt: "2026-08-20T09:00:00.000Z", eingelesen: 9, neu: 0, duplikate: 9 },
];

function umsatz(over: Partial<Umsatz> & { id: string }): Umsatz {
  return {
    laufId: "l-datei", zahlungskontoId: "giro", buchungstag: "2026-08-01",
    betrag: -1250, waehrung: "EUR", gegenpartei: "Kesselmann", verwendungszweck: "Rechnung",
    rohHash: `h-${over.id}`, status: "verbucht", ...over,
  };
}

function deps(umsaetze: Umsatz[], buchungen: IstBuchung[] = []): HerkunftDeps {
  return {
    kontoRepo: { async alle() { return [GIRO, BAR]; }, async speichern() {}, async aktivSetzen() {}, async loeschen() {} },
    umsatzRepo: { async alle() { return umsaetze; } } as unknown as HerkunftDeps["umsatzRepo"],
    laufRepo: { async alle() { return LAEUFE; }, async speichern() {}, async loeschen() {} },
    ledger: { async alle() { return buchungen; }, async speichern() {}, async loeschen() {} },
  };
}

const ALLE: Herkunftsfilter = { status: "alle" };
const GROSS = { ab: 0, anzahl: 100 };

/** Alle Rohzeilen eines Kontos, eine grosse Seite. */
async function zeilen(d: HerkunftDeps, kontoId = "giro", filter: Herkunftsfilter = ALLE) {
  return (await herkunftszeilenLaden(d, kontoId, filter, GROSS))!.zeilen;
}

describe("herkunftszeilenLaden", () => {
  it("zeigt die Rohzeilen DIESES Kontos — auch die weggelegten", async () => {
    const d = deps([
      umsatz({ id: "u1" }),
      umsatz({ id: "u2", status: "verworfen", istbuchungId: undefined }),
      umsatz({ id: "u3", zahlungskontoId: "bar" }),
    ]);
    const giro = await zeilen(d);
    expect(giro).toHaveLength(2);
    expect(await zeilen(d, "bar")).toHaveLength(1);
    // Der Punkt der ganzen Sicht: die weggelegte Zeile ist dabei.
    expect(giro.some((z) => z.umsatz.status === "verworfen")).toBe(true);
  });

  it("sortiert die neuesten nach oben", async () => {
    const giro = await zeilen(
      deps([
        umsatz({ id: "alt", buchungstag: "2026-07-01" }),
        umsatz({ id: "neu", buchungstag: "2026-08-15" }),
      ]),
    );
    expect(giro.map((z) => z.umsatz.id)).toEqual(["neu", "alt"]);
  });

  /**
   * Der Widerspruch, den man sonst nie sieht: der Umsatz sagt „verbucht", die Buchung
   * dazu gibt es nicht mehr. Genau dieser Zustand entstand früher beim Löschen einer
   * importierten Zeile und musste einmal per Migration aufgeräumt werden.
   */
  it("erkennt, wenn die verbuchte Zeile keine Buchung mehr hat", async () => {
    const buchung: IstBuchung = {
      id: "b1", datum: "2026-08-01", betrag: -1250, kontoId: "giro",
      charakter: "Aufwand", quelle: "import",
    };
    const giro = await zeilen(
      deps(
        [umsatz({ id: "u1", istbuchungId: "b1" }), umsatz({ id: "u2", istbuchungId: "weg" })],
        [buchung],
      ),
    );
    expect(giro.find((z) => z.umsatz.id === "u1")?.gebucht).toBe(true);
    expect(giro.find((z) => z.umsatz.id === "u2")?.gebucht).toBe(false);
  });

  /**
   * Ein Umsatz, dessen Lauf nicht mehr existiert, ist eine Altlast und kein Fehler. Er
   * darf die Sicht nicht kippen.
   */
  it("zeigt eine Zeile, deren Lauf es nicht mehr gibt, ohne Lauf", async () => {
    const giro = await zeilen(deps([umsatz({ id: "u1", laufId: "verschwunden" })]));
    expect(giro).toHaveLength(1);
    expect(giro[0].lauf).toBeUndefined();
  });

  it("liefert ein Konto ohne Zeilen als leer, ein unbekanntes gar nicht", async () => {
    expect(await zeilen(deps([]))).toEqual([]);
    expect(await herkunftszeilenLaden(deps([]), "weg", ALLE, GROSS)).toBeNull();
  });

  it("filtert über ALLE Zeilen und liefert eine Seite davon samt Trefferzahl", async () => {
    const d = deps([
      umsatz({ id: "a", buchungstag: "2026-08-05", status: "neu" }),
      umsatz({ id: "b", buchungstag: "2026-08-04" }),
      umsatz({ id: "c", buchungstag: "2026-08-03", status: "neu" }),
      umsatz({ id: "d", buchungstag: "2026-08-02", status: "duplikat" }),
      umsatz({ id: "e", buchungstag: "2026-08-01", status: "neu" }),
    ]);
    const offen = await herkunftszeilenLaden(d, "giro", { status: "offen" }, { ab: 1, anzahl: 1 });
    expect(offen!.treffer).toBe(3);
    expect(offen!.zeilen.map((z) => z.umsatz.id)).toEqual(["c"]);
    expect((await zeilen(d, "giro", { status: "weggelegt" })).map((z) => z.umsatz.id)).toEqual(["d"]);
  });

  it("grenzt nach Zugang, Lauf und Quelle ein und nennt die Quellen des Kontos", async () => {
    const d = deps([
      umsatz({ id: "u1", laufId: "l-datei" }),
      umsatz({ id: "u2", laufId: "l-abruf" }),
    ]);
    expect((await zeilen(d, "giro", { status: "alle", quelle: "fints" })).map((z) => z.umsatz.id)).toEqual(["u2"]);
    expect((await zeilen(d, "giro", { status: "alle", laufId: "l-datei" })).map((z) => z.umsatz.id)).toEqual(["u1"]);
    expect((await zeilen(d, "giro", { status: "alle", zugangId: "zugang-x" })).map((z) => z.umsatz.id)).toEqual(["u2"]);
    expect([...(await herkunftszeilenLaden(d, "giro", ALLE, GROSS))!.quellen].sort()).toEqual(["finanzguru", "fints"]);
  });

  it("weist eine unsinnige Seitenwahl ab", async () => {
    await expect(herkunftszeilenLaden(deps([]), "giro", ALLE, { ab: 0, anzahl: 0 })).rejects.toThrow();
  });
});

describe("herkunftslaeufeLaden", () => {
  it("zählt je Lauf, was FÜR DIESES KONTO ankam", async () => {
    const { laeufe } = await herkunftslaeufeLaden(
      deps([
        umsatz({ id: "u1", laufId: "l-datei" }),
        umsatz({ id: "u2", laufId: "l-datei", status: "verworfen" }),
        umsatz({ id: "u3", laufId: "l-abruf", status: "neu" }),
        // Zählt für das andere Konto und darf hier nicht mitgerechnet werden.
        umsatz({ id: "u4", laufId: "l-datei", zahlungskontoId: "bar" }),
      ]),
      "giro", undefined, GROSS,
    );
    expect(laeufe.find((l) => l.lauf.id === "l-datei")).toMatchObject({ zeilen: 2, verbucht: 1, weggelegt: 1, offen: 0 });
    expect(laeufe.find((l) => l.lauf.id === "l-abruf")).toMatchObject({ offen: 1 });
  });

  it("stellt die neuesten Läufe nach vorn und liefert sie seitenweise", async () => {
    const d = deps([umsatz({ id: "u1", laufId: "l-datei" }), umsatz({ id: "u2", laufId: "l-abruf" })]);
    expect((await herkunftslaeufeLaden(d, "giro", undefined, GROSS)).laeufe.map((l) => l.lauf.id)).toEqual(["l-abruf", "l-datei"]);
    const zweite = await herkunftslaeufeLaden(d, "giro", undefined, { ab: 1, anzahl: 1 });
    expect(zweite.laeufe.map((l) => l.lauf.id)).toEqual(["l-datei"]);
    expect(zweite.treffer).toBe(2);
  });

  it("zeigt unter einem Zugang nur dessen Läufe", async () => {
    const d = deps([umsatz({ id: "u1", laufId: "l-datei" }), umsatz({ id: "u2", laufId: "l-abruf" })]);
    expect((await herkunftslaeufeLaden(d, "giro", "zugang-x", GROSS)).laeufe.map((l) => l.lauf.id)).toEqual(["l-abruf"]);
  });

  it("übergeht einen Lauf, den es nicht mehr gibt", async () => {
    const { laeufe } = await herkunftslaeufeLaden(deps([umsatz({ id: "u1", laufId: "verschwunden" })]), "giro", undefined, GROSS);
    expect(laeufe).toHaveLength(0);
  });
});
