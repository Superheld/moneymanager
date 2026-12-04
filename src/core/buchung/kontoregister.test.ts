import { describe, it, expect } from "vitest";
import { euroZuCent } from "../basis/geld";
import type { Zahlungskonto } from "../konten/konto";
import type { IstBuchung } from "./istbuchung";
import { kontoRegister } from "./kontoregister";

function konto(over: Partial<Zahlungskonto> = {}): Zahlungskonto {
  return { id: "k1", bezeichnung: "Giro", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: euroZuCent(1000), ...over };
}
function ist(over: Partial<IstBuchung> = {}): IstBuchung {
  return { id: "i1", datum: "2026-06-05", betrag: euroZuCent(-50), kontoId: "k1", charakter: "Aufwand", quelle: "manuell", ...over };
}

describe("kontoRegister — gebuchtes Ist", () => {
  it("rechnet den laufenden Saldo aus dem Anfangsbestand", () => {
    const r = kontoRegister(
      konto({ saldo: euroZuCent(1000) }),
      [ist({ id: "a", datum: "2026-06-05", betrag: euroZuCent(-50) }), ist({ id: "b", datum: "2026-06-10", betrag: euroZuCent(-30) })],
      "2026-06-15",
    );
    expect(r.gebucht.map((z) => z.saldo)).toEqual([euroZuCent(950), euroZuCent(920)]);
    expect(r.standHeute).toBe(euroZuCent(920));
  });

  it("nimmt nur Buchungen des eigenen Kontos und nutzt die Notiz als Bezeichnung", () => {
    const r = kontoRegister(
      konto(),
      [ist({ id: "a", notiz: "Bäcker", kontoId: "k1" }), ist({ id: "b", kontoId: "k2", betrag: euroZuCent(-999) })],
      "2026-06-15",
    );
    expect(r.gebucht).toHaveLength(1);
    expect(r.gebucht[0].bezeichnung).toBe("Bäcker");
    expect(r.gebucht[0].quelle).toBe("manuell");
  });

  it("benennt eine gebuchte Zeile ohne Notiz neutral", () => {
    // Sie hiess einmal wie die Zahlungsregel, wenn sie deren Fälligkeit bestätigte.
    // Diese Bestätigung gibt es nicht mehr (siehe `IstQuelle`), und aus dem blossen
    // Betrag eine Regel zu erraten wäre eine Zuordnung, die niemand getroffen hat.
    const r = kontoRegister(
      konto(),
      [ist({ id: "a", notiz: undefined, betrag: euroZuCent(-1200) })],
      "2026-06-15",
    );
    expect(r.gebucht[0].bezeichnung).toBe("Buchung");
  });
});

// Manche Banken vergeben fuer eine heute veranlasste Ueberweisung den Buchungstag von
// morgen und fuehren sie bereits im Saldo. Solche Zeilen sind GEBUCHT, nicht geplant —
// wer sie weglaesst, erzeugt eine Differenz zum Bankstand, die niemand erklaeren kann.
// Sichtbar unterscheidbar muessen sie trotzdem sein.
describe("kontoRegister — gebucht, aber Buchungstag in der Zukunft", () => {
  it("markiert eine Buchung nach heute als zukuenftig", () => {
    const r = kontoRegister(konto(), [ist({ id: "z", datum: "2026-06-20" })], "2026-06-15");
    expect(r.gebucht[0].zukuenftig).toBe(true);
  });

  it("markiert heute und frueher NICHT", () => {
    const r = kontoRegister(
      konto(),
      [ist({ id: "a", datum: "2026-06-10" }), ist({ id: "b", datum: "2026-06-15" })],
      "2026-06-15",
    );
    expect(r.gebucht.map((z) => z.zukuenftig)).toEqual([false, false]);
  });

  it("laesst sie im GEBUCHTEN Teil und im Saldo stehen", () => {
    // Der Kern der Sache: sie ist keine Vorhersage, und `standHeute` muss sie enthalten —
    // sonst laeuft der Stand von dem der Bank weg.
    const r = kontoRegister(
      konto({ saldo: euroZuCent(1000) }),
      [ist({ id: "z", datum: "2026-06-20", betrag: euroZuCent(-40) })],
      "2026-06-15",
    );
    expect(r.gebucht).toHaveLength(1);
    expect(r.standHeute).toBe(euroZuCent(960));
  });
});
