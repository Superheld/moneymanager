// Die Verträge fragen nach, was aufgeht — seit 2026-12-07 trägt eine Vertragszeile ihre
// Zahlungen und Zuordnungskandidaten nur als Zahl, und der Vertragsdialog bekommt keine
// Zahlungsspuren und Zuordnungen mehr, sondern fragt Probe und Merkmalsvorschlag nach
// (`vertragszahlungen`, `zuordnungsvorschlaege`, `erkennungsprobe`, `merkmalsvorschlag`).
//
// Zwei Zusicherungen, gegen den erfundenen Spielstand — wie `analyseNachfragen.test.ts`:
//
// 1. **Dasselbe wie vorher.** Die Referenz rechnet so, wie es bis dahin geschah: die Listen
//    an der Vertragszeile so, wie `vertraegeLaden` sie baute, Probe und Vorschlag so, wie der
//    Dialog sie aus allen Spuren (`zahlungsspuren`) und allen Zuordnungen rechnete. Die
//    Seiten zusammengehängt ergeben die alte Liste, die Probe die ersten Treffer der alten.
// 2. **Die Sicht trägt keine Liste mehr** über Zahlungen oder Kandidaten.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type SqlJsStatic } from "sql.js";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import { sqliteLedgerRepository } from "./persistence/sqliteLedgerRepository";
import { sqliteUmsatzRepository } from "./persistence/sqliteImportRepositories";
import { sqliteVertragszuordnungRepository } from "./persistence/sqliteVertragZuordnungRepositories";
import { sqliteVertragRepository } from "./persistence/sqliteVertragRepository";
import { sqliteZahlungsregelRepository } from "./persistence/sqliteZahlungsregelRepository";
import { zuordnungskandidaten, type IstBuchung, type Vertragserkennung, type Zahlungsregel } from "../core";
import { spurenAus, zahlungsspuren } from "../application/buchung/zahlungsspuren";
import { erkennungProbieren, merkmaleVorschlagen, ERKENNUNGSPROBE_HOECHSTENS } from "../application/vertraege/vertragssichten";
import type { Seitenwahl } from "../application/seitenwahl";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

/** Fester Stichtag, wie im Wächter über den Spielstand (`seed.test.ts`). */
const STICHTAG = new Date(2026, 5, 15);
const HEUTE = "2026-06-15";

/** Die Listen je Vertrag, wie `vertraegeLaden` sie bis 2026-12-07 an jede Zeile hängte. */
async function alteListen() {
  const [vertraege, regeln, zuordnungen, buchungen, umsaetze] = await Promise.all([
    sqliteVertragRepository.alle(),
    sqliteZahlungsregelRepository.alle(),
    sqliteVertragszuordnungRepository.alle(),
    sqliteLedgerRepository.alle(),
    sqliteUmsatzRepository.alle(),
  ]);
  const regelZuVertrag = new Map<string, Zahlungsregel>();
  for (const r of regeln) if (r.vertragId) regelZuVertrag.set(r.vertragId, r);
  const buchungJeId = new Map(buchungen.map((b) => [b.id, b]));
  const zahlungenJeVertrag = new Map<string, IstBuchung[]>();
  for (const z of zuordnungen) {
    if (!z.vertragId) continue;
    const b = buchungJeId.get(z.istbuchungId);
    if (!b) continue;
    const liste = zahlungenJeVertrag.get(z.vertragId) ?? [];
    liste.push(b);
    zahlungenJeVertrag.set(z.vertragId, liste);
  }
  for (const liste of zahlungenJeVertrag.values()) liste.sort((a, b) => b.datum.localeCompare(a.datum));
  const spurJeBuchung = new Map(spurenAus(buchungen, umsaetze).map((s) => [s.id, s]));
  return new Map(
    vertraege.map((vertrag) => {
      const regel = regelZuVertrag.get(vertrag.id);
      const kandidaten = regel
        ? zuordnungskandidaten(regel, buchungen, zuordnungen, regel.kategorieId ?? vertrag.kategorieId)
        : [];
      return [
        vertrag.id,
        {
          zahlungsliste: zahlungenJeVertrag.get(vertrag.id) ?? [],
          kandidaten: kandidaten.map((k) => ({
            ...k,
            gegenpartei: spurJeBuchung.get(k.buchung.id)?.gegenpartei ?? "",
            verwendungszweck: spurJeBuchung.get(k.buchung.id)?.verwendungszweck ?? "",
          })),
        },
      ];
    }),
  );
}

/** Alle Seiten einer Liste hintereinander, wie „Weitere laden" sie anhängt. */
async function alleSeiten<Z>(laden: (seite: Seitenwahl) => Promise<{ zeilen: readonly Z[]; treffer: number }>, anzahl: number) {
  const zeilen: Z[] = [];
  let treffer = 0;
  for (let ab = 0; ; ab += anzahl) {
    const seite = await laden({ ab, anzahl });
    treffer = seite.treffer;
    expect(seite.zeilen.length).toBeLessThanOrEqual(anzahl);
    zeilen.push(...seite.zeilen);
    if (ab + anzahl >= seite.treffer) break;
  }
  return { zeilen, treffer };
}

let SQL: SqlJsStatic;
beforeAll(async () => {
  const require = createRequire(import.meta.url);
  SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
});
beforeEach(async () => {
  const db = new SQL.Database();
  for (const m of MIGRATIONS) for (const sql of m.sql) db.run(sql);
  seedEinspielen(db, STICHTAG);
  halter.setzen(pluginApi(db));
  // Der Spielstand schreibt Zuordnungen direkt; der Start bringt ihn auf Stand, wie in der App.
  await dienste.appStarten();
});

describe("Die Vertragszeile", () => {
  it("trägt Zahlungen und Kandidaten nur als Zahl — dieselbe wie die alte Liste lang war", async () => {
    const alt = await alteListen();
    const sicht = await dienste.vertraege(HEUTE);
    expect(sicht.zeilen.length).toBeGreaterThan(3);
    for (const z of sicht.zeilen) {
      expect(Object.keys(z)).not.toContain("zahlungsliste");
      expect(typeof z.kandidaten).toBe("number");
      expect(z.zahlungen, z.vertrag.anbieter).toBe(alt.get(z.vertrag.id)!.zahlungsliste.length);
      expect(z.kandidaten, z.vertrag.anbieter).toBe(alt.get(z.vertrag.id)!.kandidaten.length);
    }
  });
});

describe("Letzte Buchung und offene Zahlung", () => {
  it("die letzte Buchung ist die jüngste zugeordnete bis heute, sonst null", async () => {
    const alt = await alteListen();
    const sicht = await dienste.vertraege(HEUTE);
    for (const z of sicht.zeilen) {
      const b = alt.get(z.vertrag.id)!.zahlungsliste.find((x) => x.datum <= HEUTE);
      expect(z.letzteBuchung, z.vertrag.anbieter).toEqual(b ? { datum: b.datum, betrag: b.betrag } : null);
    }
    expect(sicht.zeilen.some((z) => z.letzteBuchung)).toBe(true);

    // Vor jeder Buchung des Bestands gefragt, ist noch nichts gebucht.
    const frueher = await dienste.vertraege("2000-01-01");
    expect(frueher.zeilen.every((z) => z.letzteBuchung === null)).toBe(true);
  });

  it("nennt für jeden Vertrag denselben Tag und Betrag wie die Vorschau der Übersicht", async () => {
    // Mehrere Tage, damit kommende, überfällige und schon vorausdatiert gebuchte vorkommen.
    const alt = await alteListen();
    let vorausdatiert = 0;
    let verglichen = 0;
    let ueberfaellig = 0;
    for (const tag of ["2026-06-02", HEUTE, "2026-06-28", "2026-07-08"]) {
      const sicht = await dienste.vertraege(tag);
      const { vorschau } = await dienste.uebersicht(tag);
      for (const z of sicht.zeilen) {
        const erste = vorschau.find((v) => v.planRef?.quelleId === z.vertrag.id);
        if (!erste) continue;
        // Eine Buchung mit einem Tag danach geht noch ab; der Vorschau gilt ihre Rate als erledigt.
        const gebucht = alt.get(z.vertrag.id)!.zahlungsliste.filter((x) => x.datum > tag).pop();
        if (gebucht && gebucht.datum <= erste.datum) {
          expect(z.offeneZahlung, `${z.vertrag.anbieter} am ${tag}`).toEqual({ datum: gebucht.datum, betrag: gebucht.betrag, gebucht: true });
          vorausdatiert++;
          continue;
        }
        expect(z.offeneZahlung, `${z.vertrag.anbieter} am ${tag}`).toMatchObject({ datum: erste.datum, betrag: erste.betrag });
        expect(z.offeneZahlung?.ueberfaelligSeit).toBe(erste.ueberfaelligSeit);
        expect(z.offeneZahlung?.vorgemerkt).toBe(erste.vorgemerkt);
        verglichen++;
        if (erste.ueberfaelligSeit) ueberfaellig++;
      }
    }
    expect(verglichen).toBeGreaterThan(0);
    expect(ueberfaellig).toBeGreaterThan(0);
    expect(vorausdatiert).toBeGreaterThan(0);
  });
});

describe("Dasselbe wie vorher", () => {
  it("die Zahlungen eines Vertrags, Seite an Seite, sind die alte Liste — für jeden Vertrag", async () => {
    const alt = await alteListen();
    let mitZahlungen = 0;
    for (const [id, listen] of alt) {
      const neu = await alleSeiten((seite) => dienste.vertragszahlungen(id, seite), 7);
      expect(neu.treffer, id).toBe(listen.zahlungsliste.length);
      expect(neu.zeilen, id).toEqual(listen.zahlungsliste);
      if (listen.zahlungsliste.length > 7) mitZahlungen++;
    }
    // Mindestens ein Vertrag braucht mehrere Seiten — sonst bewiese das Zusammenhängen nichts.
    expect(mitZahlungen).toBeGreaterThan(0);
  });

  it("die Kandidaten eines Vertrags, Seite an Seite, sind die alte Liste — auch mit offenen Kandidaten", async () => {
    // Offene Kandidaten entstehen, wo die Regel nicht greift; hier, indem einem Vertrag ein
    // paar seiner Zahlungen genommen werden, ohne dass danach gepflegt wird.
    const sicht = await dienste.vertraege(HEUTE);
    const mitZahlungen = sicht.zeilen.find((z) => z.zahlungen > 4 && z.regel)!;
    const zahlungen = await dienste.vertragszahlungen(mitZahlungen.vertrag.id, { ab: 0, anzahl: 4 });
    for (const b of zahlungen.zeilen) await sqliteVertragszuordnungRepository.loeschen(b.id);
    const alt = await alteListen();
    expect(alt.get(mitZahlungen.vertrag.id)!.kandidaten.length).toBeGreaterThan(0);
    for (const [id, listen] of alt) {
      const neu = await alleSeiten((seite) => dienste.zuordnungsvorschlaege(id, seite), 2);
      expect(neu.treffer, id).toBe(listen.kandidaten.length);
      expect(neu.zeilen, id).toEqual(listen.kandidaten);
    }
  });

  it("die Probe einer Regel ist die alte, mit den jüngsten Treffern und der Zahl aller", async () => {
    const spuren = await zahlungsspuren(sqliteLedgerRepository, sqliteUmsatzRepository);
    const gespeichert = await dienste.vertragserkennungen();
    const regeln: (Vertragserkennung | null)[] = [
      ...gespeichert,
      // Was der Dialog beim Tippen schickt: eine Regel, die viel trifft, eine ohne Merkmal, keine.
      { vertragId: "entwurf", merkmale: [{ art: "empfaenger", muster: "*" }] },
      { vertragId: "entwurf", merkmale: [] },
      null,
      // Eine Spanne, die etwas wegnimmt — dann schlägt die Probe eine weitere vor.
      { ...gespeichert[0], betragVon: 1, betragBis: 2 },
    ];
    let gekuerzt = 0;
    for (const regel of regeln) {
      const alt = erkennungProbieren(regel, spuren);
      const neu = await dienste.erkennungsprobe(regel);
      expect(neu).toEqual({ ...alt, treffer: alt.treffer.slice(0, ERKENNUNGSPROBE_HOECHSTENS) });
      expect(neu.anzahl).toBe(alt.treffer.length);
      if (alt.treffer.length > ERKENNUNGSPROBE_HOECHSTENS) gekuerzt++;
    }
    expect(gekuerzt).toBeGreaterThan(0);
  });

  it("der Merkmalsvorschlag eines Vertrags ist der alte, auch mit Handzuordnungen", async () => {
    // Belege für einen Vorschlag sind nur Handzuordnungen; der Spielstand setzt keine.
    const sicht = await dienste.vertraege(HEUTE);
    const mitZahlungen = sicht.zeilen.find((z) => z.zahlungen > 2)!;
    const zahlungen = await dienste.vertragszahlungen(mitZahlungen.vertrag.id, { ab: 0, anzahl: 3 });
    for (const b of zahlungen.zeilen) await dienste.vertragZuordnenVonHand(b.id, mitZahlungen.vertrag.id);

    const spuren = await zahlungsspuren(sqliteLedgerRepository, sqliteUmsatzRepository);
    const zuordnungen = await sqliteVertragszuordnungRepository.alle();
    let mitBelegen = 0;
    for (const z of sicht.zeilen) {
      const neu = await dienste.merkmalsvorschlag(z.vertrag.id);
      expect(neu, z.vertrag.anbieter).toEqual(merkmaleVorschlagen(z.vertrag.id, spuren, zuordnungen));
      expect(neu.zugeordnet).toBe(zuordnungen.filter((x) => x.vertragId === z.vertrag.id).length);
      if (neu.belege > 0 && neu.kandidaten.length > 0) mitBelegen++;
    }
    expect(mitBelegen).toBeGreaterThan(0);
  });

  it("weist eine unsinnige Seitenwahl und eine Regel ohne Form ab", async () => {
    await expect(dienste.vertragszahlungen("vertrag-miete", { ab: -1, anzahl: 5 })).rejects.toThrow();
    await expect(dienste.zuordnungsvorschlaege("vertrag-miete", { ab: 0, anzahl: 0 })).rejects.toThrow();
    await expect(dienste.erkennungsprobe({ vertragId: "x" } as unknown as Vertragserkennung)).rejects.toThrow();
  });
});
