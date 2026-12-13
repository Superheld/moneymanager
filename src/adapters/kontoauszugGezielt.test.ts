// Kontoauszug und Buchungsdialog lesen gezielt (seit 2026-12-13) — und ergeben dasselbe.
//
// `kontoauszugLaden`, `kontoauszugzeilenLaden` und `buchungsdetailLaden` holten bis dahin
// jede Buchung, jeden Beleg, jeden Lauf und jede Zuordnung des Bestands und suchten sich
// darin, was sie brauchten. Jetzt lesen sie über kleine Ports (`ports.ts`, „Gezielt lesen")
// nur das Konto, die Zeile und das Umfeld, das die Dublettenprüfung über sie braucht. Im
// Server-Betrieb liest jede Frage nach einem Schreiben kalt; „alles" war dort jedes Mal der
// ganze Bestand.
//
// Drei Zusicherungen, gegen den erfundenen Spielstand samt ein paar Fällen, die er nicht hat
// (`faelleAnlegen`):
//
// 1. **Gezielt wie voll.** Dieselben Use-Cases, einmal über die SQLite-Ports und einmal über
//    Ports, die dasselbe aus `alle()` heraussuchen. Für jedes Konto und mehrere Filter Seite
//    für Seite, für einzelne Zeilen, und für den Buchungsdialog gegen die alte Rechnung
//    (`altesDetail`, die Fassung bis 2026-12-13 über den ganzen Bestand).
// 2. **Was gelesen wird.** Die drei Use-Cases fragen `alle()` von Buchungen, Belegen, Läufen
//    und Zuordnungen nicht mehr — gezählt an den Ports, mit Gegenprobe.
// 3. **Die Abfragen selbst.** Jede neue Abfrage liefert, was `alle()` mit einem Filter
//    liefert, in derselben Reihenfolge.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type SqlJsStatic } from "sql.js";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import { sqliteLedgerRepository } from "./persistence/sqliteLedgerRepository";
import { sqliteKategorieRepository, sqliteZahlungskontoRepository } from "./persistence/sqliteStammdatenRepositories";
import { sqliteBudgetRepository } from "./persistence/sqliteBudgetRepository";
import { sqliteVertragszuordnungRepository } from "./persistence/sqliteVertragZuordnungRepositories";
import { sqliteVertragRepository } from "./persistence/sqliteVertragRepository";
import { sqliteRuecklagenRepository } from "./persistence/sqliteRuecklagenRepository";
import { sqliteRuecklagenzuordnungRepository } from "./persistence/sqliteRuecklagenzuordnungRepository";
import { sqliteKontostandsankerRepository } from "./persistence/sqliteKontostandRepository";
import { sqliteVormerkungRepository } from "./persistence/sqliteVormerkungRepository";
import { sqliteDepotRepository } from "./persistence/sqliteDepotRepository";
import { sqliteKontozuordnungRepository } from "./persistence/sqliteBankzugangRepositories";
import {
  sqliteDublettenfreigabeRepository,
  sqliteImportLaufRepository,
  sqliteUmsatzRepository,
} from "./persistence/sqliteImportRepositories";
import type { IstBuchung } from "../core";
import type { Umsatz } from "../application/import";
import { belegSchluessel } from "../application/import/rohHash";
import { belegZuBuchung } from "../application/buchung/belegZuBuchung";
import {
  entwurfVerdacht,
  freigegebenePaare,
  ledgerVerdacht,
} from "../application/dubletten/dublettensicht";
import { einordnungJeBuchung, einordnungVon } from "../application/einordnungssicht";
import { alleRuecklagen, ruecklagenbestandLaden } from "../application/ruecklagen/ruecklagenbestand";
import { ruecklagenwahlJeBuchung } from "../application/ruecklagen/ruecklageZuordnen";
import {
  buchungsbestandLaden,
  kontenLaden,
  kontoauszugLaden,
  kontoauszugzeilenLaden,
  type KontenDeps,
} from "../application/kontensichten";
import {
  buchungsdetailLaden,
  type Buchungsdetail,
  type BuchungsdetailDeps,
  type Buchungsdetailfrage,
} from "../application/buchungsdetail";
import type { Registerfilter } from "../application";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

const STICHTAG = new Date(2026, 5, 15);
const HEUTE = "2026-06-15";

const OHNE_FILTER: Registerfilter = {
  suche: "", art: "alle", kategorie: "alle", nurDubletten: false,
  waehrung: { code: "EUR", skala: 2 }, locale: "de-DE",
};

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
  await faelleAnlegen();
});

// ── Die Fälle, die der Spielstand nicht hat ─────────────────────────────────────────────
//
// Er kennt keine native Id (also keinen Zwilling über die Kontogrenze), kein verbuchtes
// Paar aus zwei Läufen auf einem Konto, keinen verbuchten Beleg ohne Buchung und keine
// Zahlung mit zwei Belegen. Genau an diesen Stellen liest das gezielte Umfeld anders als
// `alle()` — also müssen sie im Bestand liegen. Namen erfunden, nur hier benutzt.

const LAUF_BANK = "lauf-gz-bank";
const LAUF_DATEI = "lauf-gz-datei";

function buchung(id: string, kontoId: string, datum: string, betrag: number): IstBuchung {
  return { id, kontoId, datum, betrag, charakter: "Aufwand", quelle: "import" };
}

function beleg(
  id: string,
  e: { lauf: string; konto: string; tag: string; betrag: number; partei: string; nativeId?: string; ist?: string },
): Umsatz {
  return {
    id,
    laufId: e.lauf,
    zahlungskontoId: e.konto,
    buchungstag: e.tag,
    betrag: e.betrag,
    waehrung: "EUR",
    gegenpartei: e.partei,
    verwendungszweck: `Vorgang ${id}`,
    rohHash: `hash-${id}`,
    ...(e.nativeId ? { nativeId: e.nativeId } : {}),
    status: e.ist ? "verbucht" : "neu",
    ...(e.ist ? { istbuchungId: e.ist } : {}),
  };
}

async function gebucht(b: IstBuchung, u: Omit<Parameters<typeof beleg>[1], "konto" | "tag" | "betrag" | "ist">, id = `u-${b.id}`) {
  await sqliteLedgerRepository.speichern(b);
  await sqliteUmsatzRepository.anlegen(beleg(id, { ...u, konto: b.kontoId, tag: b.datum, betrag: b.betrag, ist: b.id }));
}

async function faelleAnlegen() {
  await sqliteImportLaufRepository.speichern({ id: LAUF_BANK, quelle: "fints", zeitpunkt: "2026-06-10T06:00:00.000Z", eingelesen: 0, neu: 0, duplikate: 0 });
  await sqliteImportLaufRepository.speichern({ id: LAUF_DATEI, quelle: "finanzguru", zeitpunkt: "2026-06-11T06:00:00.000Z", eingelesen: 0, neu: 0, duplikate: 0 });

  // L — dieselbe Zahlung zweimal verbucht auf EINEM Konto, aus zwei Läufen.
  await gebucht(buchung("gz-l1", "konto-giro", "2026-05-20", -7131), { lauf: LAUF_BANK, partei: "Quarnbeck" });
  await gebucht(buchung("gz-l2", "konto-giro", "2026-05-21", -7131), { lauf: LAUF_DATEI, partei: "Quarnbeck" });

  // Q — dieselbe Quellzeile auf drei Konten; das Paar Giro/Tagesgeld ist freigegeben, also
  // findet das Giro den Zwilling auf der Kreditkarte.
  await gebucht(buchung("gz-q-giro", "konto-giro", "2026-04-11", -2277), { lauf: LAUF_BANK, partei: "Liessmar", nativeId: "gz-ref-1" });
  await gebucht(buchung("gz-q-tg", "konto-tagesgeld", "2026-04-11", -2277), { lauf: LAUF_BANK, partei: "Liessmar", nativeId: "gz-ref-1" });
  await gebucht(buchung("gz-q-kk", "konto-kk", "2026-04-11", -2277), { lauf: LAUF_BANK, partei: "Liessmar", nativeId: "gz-ref-1" });
  await sqliteDublettenfreigabeRepository.speichern({ umsatzA: "u-gz-q-giro", umsatzB: "u-gz-q-tg", angelegt: "2026-06-12T08:00:00.000Z" });

  // W — ein verbuchter Beleg, dessen Buchung es nicht mehr gibt, neben einem Zwilling.
  await gebucht(buchung("gz-w1", "konto-giro", "2026-03-03", -4419), { lauf: LAUF_BANK, partei: "Ohvenstedt" });
  await sqliteUmsatzRepository.anlegen(beleg("u-gz-w-weg", { lauf: LAUF_DATEI, konto: "konto-giro", tag: "2026-03-04", betrag: -4419, partei: "Ohvenstedt", ist: "gz-weg" }));

  // Z — eine Zahlung mit zwei Belegen; nur der zweite trägt die Quellzeile, die auch auf
  // dem Bargeldkonto liegt.
  await gebucht(buchung("gz-z", "konto-giro", "2026-02-14", -1843), { lauf: LAUF_DATEI, partei: "Taplow" });
  await sqliteUmsatzRepository.belegAnhaengen("u-gz-z", beleg("u-gz-z-bank", { lauf: LAUF_BANK, konto: "konto-giro", tag: "2026-02-14", betrag: -1843, partei: "Taplow", nativeId: "gz-ref-2" }));
  await gebucht(buchung("gz-z-bar", "konto-bar", "2026-02-14", -1843), { lauf: LAUF_BANK, partei: "Taplow", nativeId: "gz-ref-2" });

  // E — ein Entwurf in der Inbox, dessen Quellzeile auf einem anderen Konto verbucht ist.
  await gebucht(buchung("gz-e-giro", "konto-giro", "2026-06-02", -997), { lauf: LAUF_BANK, partei: "Vennhus", nativeId: "gz-ref-3" });
  await sqliteUmsatzRepository.anlegen(beleg("u-gz-e", { lauf: LAUF_BANK, konto: "konto-kk", tag: "2026-06-02", betrag: -997, partei: "Vennhus", nativeId: "gz-ref-3" }));
}

// ── Die Ports, gezielt und voll ─────────────────────────────────────────────────────────

/** Wie in `dienste.ts` (`KONTEN_DEPS`, `buchungsdetail`). */
function gezielteDeps(): KontenDeps & BuchungsdetailDeps {
  return {
    kontoRepo: sqliteZahlungskontoRepository,
    ledger: sqliteLedgerRepository,
    kategorieRepo: sqliteKategorieRepository,
    umsatzRepo: sqliteUmsatzRepository,
    laufRepo: sqliteImportLaufRepository,
    freigabeRepo: sqliteDublettenfreigabeRepository,
    ankerRepo: sqliteKontostandsankerRepository,
    vormerkungRepo: sqliteVormerkungRepository,
    kontozuordnungen: () => sqliteKontozuordnungRepository.alle(),
    depotRepo: sqliteDepotRepository,
    zuordnungRepo: sqliteVertragszuordnungRepository,
    vertragRepo: sqliteVertragRepository,
    budgetRepo: sqliteBudgetRepository,
    ruecklagenRepo: sqliteRuecklagenRepository,
    ruecklagenzuordnungRepo: sqliteRuecklagenzuordnungRepository,
  };
}

/**
 * Dieselben Ports, aber jede gezielte Frage aus `alle()` herausgesucht — in dessen
 * Reihenfolge. Das Umfeld der Dublettenprüfung ist hier der ganze Bestand: so rechnete es
 * vorher, und mehr als nötig zu liefern ist nach dem Vertrag von `BelegeImUmfeld` erlaubt.
 */
function volleDeps(): KontenDeps & BuchungsdetailDeps {
  const g = gezielteDeps();
  const L = sqliteLedgerRepository;
  const U = sqliteUmsatzRepository;
  const enthalten = (ids: readonly string[]) => new Set(ids);
  return {
    ...g,
    ledger: {
      ...L,
      nachIds: async (ids) => (await L.alle()).filter((b) => enthalten(ids).has(b.id)),
      nachKonto: async (k) => (await L.alle()).filter((b) => b.kontoId === k),
      nachTransfer: async (t) => (await L.alle()).filter((b) => b.transferId === t),
      vorhandene: async (ids) => {
        const da = new Set((await L.alle()).map((b) => b.id));
        return new Set(ids.filter((id) => da.has(id)));
      },
    },
    umsatzRepo: {
      ...U,
      zuBuchungen: async (ids) => (await U.alle()).filter((u) => !!u.istbuchungId && enthalten(ids).has(u.istbuchungId)),
      umfeldDesKontos: () => U.alle(),
      umfeldDerBuchungen: () => U.alle(),
      umfeldDesEntwurfs: () => U.alle(),
    },
    laufRepo: {
      ...sqliteImportLaufRepository,
      nachIds: async (ids) => (await sqliteImportLaufRepository.alle()).filter((l) => enthalten(ids).has(l.id)),
    },
    zuordnungRepo: {
      ...sqliteVertragszuordnungRepository,
      zuBuchungen: async (ids) => (await sqliteVertragszuordnungRepository.alle()).filter((z) => enthalten(ids).has(z.istbuchungId)),
    },
    ruecklagenzuordnungRepo: {
      ...sqliteRuecklagenzuordnungRepository,
      zuBuchungen: async (ids) => (await sqliteRuecklagenzuordnungRepository.alle()).filter((z) => enthalten(ids).has(z.istbuchungId)),
    },
  };
}

// ── Die alte Rechnung des Buchungsdialogs ───────────────────────────────────────────────

/** Alles, was `buchungsdetailLaden` bis 2026-12-13 bei JEDEM Aufruf las — hier einmal. */
async function alterBestand() {
  const [konten, kategorien, umsaetze, laeufe, buchungen, vertraege, zuordnungen, freigaben, budgets, online, rb] =
    await Promise.all([
      sqliteZahlungskontoRepository.alle(),
      sqliteKategorieRepository.alle(),
      sqliteUmsatzRepository.alle(),
      sqliteImportLaufRepository.alle(),
      sqliteLedgerRepository.alle(),
      sqliteVertragRepository.alle(),
      sqliteVertragszuordnungRepository.alle(),
      sqliteDublettenfreigabeRepository.alle(),
      sqliteBudgetRepository.alle(),
      sqliteKontozuordnungRepository.alle(),
      ruecklagenbestandLaden(sqliteRuecklagenRepository, sqliteRuecklagenzuordnungRepository),
    ]);
  const freigegeben = freigegebenePaare(freigaben);
  return {
    konten, kategorien, umsaetze, laeufe, buchungen, vertraege, zuordnungen, freigaben, budgets, online, rb, freigegeben,
    umsatzZuBuchung: belegZuBuchung(umsaetze),
    // Über den ganzen Bestand und ohne `nurFuer`, wie vorher — einmal statt je Aufruf.
    ledgerUrteil: ledgerVerdacht(umsaetze, new Set(buchungen.map((b) => b.id)), freigegeben),
  };
}

/** `buchungsdetailLaden` in der Fassung bis 2026-12-13, über den geladenen Bestand. */
function altesDetail(a: Awaited<ReturnType<typeof alterBestand>>, frage: Buchungsdetailfrage): Buchungsdetail {
  const KEINE: readonly never[] = [];
  const auswahl = {
    konten: a.konten, kategorien: a.kategorien, vertraege: a.vertraege,
    onlineKonten: new Set(a.online.map((z) => z.zahlungskontoId)),
  };
  const buchung = frage.istId ? a.buchungen.find((b) => b.id === frage.istId) : undefined;
  const entwurf = frage.umsatzId ? a.umsaetze.find((u) => u.id === frage.umsatzId) : undefined;
  if (!buchung && !entwurf) return { ...auswahl, einordnung: KEINE, ruecklagenwahl: KEINE, belege: KEINE };

  const beleg = buchung ? a.umsatzZuBuchung.get(buchung.id) : undefined;
  const eigener = entwurf ?? beleg;
  const verdacht = entwurf
    ? entwurfVerdacht(entwurf, a.umsaetze, a.freigegeben)
    : buchung ? a.ledgerUrteil.get(buchung.id) : undefined;
  const zwilling = verdacht ? a.umsaetze.find((u) => u.id === verdacht.zwillingUmsatzId) : undefined;
  const zwillingBuchung = zwilling?.istbuchungId ? a.buchungen.find((b) => b.id === zwilling.istbuchungId) : undefined;
  const zuordnung = buchung ? a.zuordnungen.find((z) => z.istbuchungId === buchung.id) : undefined;
  const beine = buchung?.transferId ? a.buchungen.filter((b) => b.transferId === buchung.transferId) : buchung ? [buchung] : [];

  let einordnung: Buchungsdetail["einordnung"] = KEINE;
  let ruecklagenwahl: Buchungsdetail["ruecklagenwahl"] = KEINE;
  if (buchung) {
    const e = { kategorien: a.kategorien, budgets: a.budgets, konten: a.konten, zuordnungen: a.zuordnungen, vertraege: a.vertraege };
    einordnung = einordnungVon(einordnungJeBuchung({ buchungen: [buchung], ...e, ...a.rb }), buchung.id);
    const wartend = new Set<string>();
    for (const x of einordnung) if (x.wartetAuf) wartend.add(`${buchung.id}\u0000${x.kategorieId ?? ""}`);
    const wahl = ruecklagenwahlJeBuchung(
      [buchung], a.kategorien, alleRuecklagen(a.rb), a.rb.ruecklagenzuordnungen, wartend,
      new Set(a.zuordnungen.filter((z) => z.vertragId).map((z) => z.istbuchungId)),
    );
    ruecklagenwahl = wahl.get(buchung.id) ?? KEINE;
  }

  return {
    ...auswahl,
    buchung,
    entwurf,
    beleg,
    lauf: eigener ? a.laeufe.find((l) => l.id === eigener.laufId) : undefined,
    gegenbuchung: buchung?.transferId
      ? a.buchungen.find((b) => b.transferId === buchung.transferId && b.id !== buchung.id)
      : undefined,
    dublette: verdacht && zwilling ? { verdacht, zwilling, zwillingBuchung } : undefined,
    freigabe: eigener ? a.freigaben.find((f) => f.umsatzA === eigener.id || f.umsatzB === eigener.id) : undefined,
    zuordnung,
    vertrag: zuordnung?.vertragId ? a.vertraege.find((v) => v.id === zuordnung.vertragId) : undefined,
    einordnung,
    ruecklagenwahl,
    belege: beine.flatMap((b) => {
      const u = a.umsatzZuBuchung.get(b.id);
      return u ? [u] : [];
    }),
  };
}

// ── 1. Gezielt wie voll ─────────────────────────────────────────────────────────────────

describe("gezielt gelesen ergibt dasselbe wie über den ganzen Bestand", () => {
  it("die Fälle liegen im Bestand, und die Prüfung über den Bestand sieht sie", async () => {
    const a = await alterBestand();
    // Ohne diese Urteile bewiese der Vergleich unten an genau den heiklen Stellen nichts.
    expect(a.ledgerUrteil.get("gz-l1")?.zwillingIstId).toBe("gz-l2");
    expect(a.ledgerUrteil.get("gz-l2")?.zwillingIstId).toBe("gz-l1");
    expect(a.ledgerUrteil.get("gz-q-giro")?.zwillingKontoId).toBe("konto-kk");
    expect(a.ledgerUrteil.get("gz-q-tg")?.zwillingKontoId).toBe("konto-kk");
    expect(a.ledgerUrteil.get("gz-q-kk")?.zwillingKontoId).toBe("konto-giro");
    expect(a.ledgerUrteil.has("gz-w1")).toBe(false);
    expect(a.ledgerUrteil.get("gz-z")?.zwillingIstId).toBe("gz-z-bar");
    expect(a.ledgerUrteil.get("gz-z-bar")?.zwillingIstId).toBe("gz-z");
    expect(a.umsaetze.find((u) => u.id === "u-gz-z")?.belege).toHaveLength(2);
    const entwurf = a.umsaetze.find((u) => u.id === "u-gz-e")!;
    expect(entwurfVerdacht(entwurf, a.umsaetze, a.freigegeben)?.zwillingUmsatzId).toBe("u-gz-e-giro");

    // Und was der Spielstand selbst mitbringt.
    const mitBeleg = new Set(a.umsaetze.flatMap((u) => (u.istbuchungId ? [u.istbuchungId] : [])));
    expect(a.buchungen.some((b) => !mitBeleg.has(b.id))).toBe(true);
    expect(a.buchungen.some((b) => b.transferId)).toBe(true);
    expect(a.buchungen.some((b) => (b.aufteilungen?.length ?? 0) > 0)).toBe(true);
    expect(a.rb.ruecklagenzuordnungen.length).toBeGreaterThan(0);
    expect(a.zuordnungen.some((z) => z.vertragId)).toBe(true);
    expect(a.umsaetze.some((u) => u.status === "neu")).toBe(true);
    expect(a.freigaben.length).toBeGreaterThan(1);
    // Gleichstände im Datum auf einem Konto: dort entscheidet die Reihenfolge der Eingabe
    // über den laufenden Saldo, und gezielt muss sie gleich sein.
    const tage = new Set<string>();
    expect(a.buchungen.some((b) => tage.size === tage.add(`${b.kontoId}|${b.datum}`).size)).toBe(true);
  });

  it("kontoauszug: jedes Konto, mehrere Filter, Seite für Seite", async () => {
    const gezielt = gezielteDeps();
    const voll = volleDeps();
    const filter: Partial<Registerfilter>[] = [
      {}, { nurDubletten: true }, { art: "umbuchung" }, { art: "ausgaben" }, { kategorie: "__ohne" }, { suche: "liessmar" },
    ];
    let seiten = 0;
    for (const k of await sqliteZahlungskontoRepository.alle()) {
      for (const teil of filter) {
        const f = { ...OHNE_FILTER, ...teil };
        for (let ab = 0; ; ab += 40) {
          const g = await kontoauszugLaden(gezielt, k.id, f, { ab, anzahl: 40 }, HEUTE);
          const v = await kontoauszugLaden(voll, k.id, f, { ab, anzahl: 40 }, HEUTE);
          expect(g, `${k.id} ${JSON.stringify(teil)} ab ${ab}`).toEqual(v);
          seiten++;
          if (!g || ab + 40 >= g.treffer) break;
        }
      }
    }
    expect(seiten).toBeGreaterThan(50);
  });

  it("kontoauszug: das Dublettenurteil jeder Zeile ist das über den ganzen Bestand", async () => {
    const a = await alterBestand();
    let markiert = 0;
    for (const k of a.konten) {
      const seite = await kontoauszugLaden(gezielteDeps(), k.id, OHNE_FILTER, { ab: 0, anzahl: 10_000 }, HEUTE);
      for (const z of seite?.zeilen ?? []) {
        expect(z.dublette, z.buchung.id).toEqual(a.ledgerUrteil.get(z.buchung.id));
        if (z.dublette) markiert++;
      }
    }
    // L, Q und Z: sieben markierte Zeilen allein aus den angelegten Fällen.
    expect(markiert).toBeGreaterThanOrEqual(7);
  });

  it("kontoauszugzeilen: jede Zeile jedes Kontos, und was dort nicht steht", async () => {
    const alle = await sqliteLedgerRepository.alle();
    for (const k of await sqliteZahlungskontoRepository.alle()) {
      const ids = alle.filter((b) => b.kontoId === k.id).map((b) => b.id);
      // Dazu eine unbekannte Kennung und eine Buchung eines anderen Kontos: beide fehlen.
      const fremde = alle.find((b) => b.kontoId !== k.id)!.id;
      const frage = [...ids, "weg", fremde];
      const g = await kontoauszugzeilenLaden(gezielteDeps(), k.id, frage, OHNE_FILTER, HEUTE);
      expect(g, k.id).toEqual(await kontoauszugzeilenLaden(volleDeps(), k.id, frage, OHNE_FILTER, HEUTE));
      expect(g?.zeilen.length).toBe(ids.length);
    }
  });

  it("buchungsdetail: jede Buchung, jeder Entwurf und ihre Mischung wie die alte Rechnung", async () => {
    const a = await alterBestand();
    const fragen: Buchungsdetailfrage[] = [
      ...a.buchungen.map((b) => ({ istId: b.id })),
      ...a.umsaetze.filter((u) => u.status !== "verbucht").map((u) => ({ umsatzId: u.id })),
      // Beides zugleich: der Entwurf entscheidet die Dublettenfrage, die Buchung den Rest.
      { istId: "gz-q-giro", umsatzId: "u-gz-e" },
      { istId: "weg" },
      { umsatzId: "weg" },
      {},
    ];
    const deps = gezielteDeps();
    for (const frage of fragen) {
      expect(await buchungsdetailLaden(deps, frage), JSON.stringify(frage)).toEqual(altesDetail(a, frage));
    }
    // Die heiklen Fälle tragen, was sie tragen sollen — sonst wäre die Gleichheit leer.
    const q = await buchungsdetailLaden(deps, { istId: "gz-q-giro" });
    expect(q.dublette?.zwillingBuchung?.id).toBe("gz-q-kk");
    expect(q.freigabe).toBeDefined();
    const z = await buchungsdetailLaden(deps, { istId: "gz-z" });
    expect(z.beleg?.belege).toHaveLength(2);
    expect(z.dublette?.zwilling.id).toBe("u-gz-z-bar");
    expect((await buchungsdetailLaden(deps, { umsatzId: "u-gz-e" })).dublette?.zwillingBuchung?.id).toBe("gz-e-giro");
    const bein = a.buchungen.find((b) => b.transferId)!;
    expect((await buchungsdetailLaden(deps, { istId: bein.id })).gegenbuchung?.transferId).toBe(bein.transferId);
  });
});

// ── 2. Was gelesen wird ─────────────────────────────────────────────────────────────────

/** Schreibt jeden Methodenaufruf eines Ports als `name.methode` mit. */
function gezaehlt<T extends object>(name: string, port: T, log: string[]): T {
  return new Proxy(port, {
    get(ziel, schluessel, empfaenger) {
      const wert = Reflect.get(ziel, schluessel, empfaenger);
      if (typeof wert !== "function") return wert;
      return (...args: unknown[]) => {
        log.push(`${name}.${String(schluessel)}`);
        return wert.apply(ziel, args);
      };
    },
  });
}

function gezaehlteDeps(log: string[]): KontenDeps & BuchungsdetailDeps {
  const g = gezielteDeps();
  return {
    ...g,
    ledger: gezaehlt("ledger", g.ledger, log),
    umsatzRepo: gezaehlt("umsatzRepo", g.umsatzRepo, log),
    laufRepo: gezaehlt("laufRepo", g.laufRepo, log),
    zuordnungRepo: gezaehlt("zuordnungRepo", g.zuordnungRepo, log),
    ruecklagenzuordnungRepo: gezaehlt("ruecklagenzuordnungRepo", g.ruecklagenzuordnungRepo, log),
  };
}

/** Was mit dem Bestand wächst — nichts davon darf ein gezielter Use-Case ganz lesen. */
const GANZ = ["ledger.alle", "umsatzRepo.alle", "laufRepo.alle", "zuordnungRepo.alle", "ruecklagenzuordnungRepo.alle"];

describe("die drei Use-Cases lesen den Bestand nicht mehr ganz", () => {
  it("kontoauszug, kontoauszugzeilen und buchungsdetail fragen kein alle()", async () => {
    const faelle: [string, (d: KontenDeps & BuchungsdetailDeps) => Promise<unknown>][] = [
      ["kontoauszug", (d) => kontoauszugLaden(d, "konto-giro", OHNE_FILTER, { ab: 0, anzahl: 50 }, HEUTE)],
      ["kontoauszug, nur Dubletten", (d) => kontoauszugLaden(d, "konto-giro", { ...OHNE_FILTER, nurDubletten: true }, { ab: 0, anzahl: 50 }, HEUTE)],
      ["kontoauszugzeilen", (d) => kontoauszugzeilenLaden(d, "konto-giro", ["gz-l1", "gz-q-giro"], OHNE_FILTER, HEUTE)],
      ["buchungsdetail, Buchung", (d) => buchungsdetailLaden(d, { istId: "gz-q-giro" })],
      ["buchungsdetail, Umbuchung", async (d) => buchungsdetailLaden(d, { istId: (await sqliteLedgerRepository.alle()).find((b) => b.transferId)!.id })],
      ["buchungsdetail, Entwurf", (d) => buchungsdetailLaden(d, { umsatzId: "u-gz-e" })],
    ];
    for (const [name, aufruf] of faelle) {
      const log: string[] = [];
      await aufruf(gezaehlteDeps(log));
      expect(log.length, name).toBeGreaterThan(0);
      expect(log.filter((x) => GANZ.includes(x)), name).toEqual([]);
    }
  });

  it("Gegenprobe: der Zähler sieht ein alle(), wo eines gefragt wird", async () => {
    const log: string[] = [];
    const d = gezaehlteDeps(log);
    await buchungsbestandLaden(d);
    expect(log).toEqual(expect.arrayContaining(["ledger.alle", "umsatzRepo.alle"]));
    log.length = 0;
    await kontenLaden(d);
    expect(log).toContain("ledger.alle");
  });
});

// ── 3. Die Abfragen selbst ──────────────────────────────────────────────────────────────

describe("die gezielten Abfragen liefern, was alle() mit einem Filter liefert", () => {
  it("Buchungen nach Konto und nach Umbuchung — mit Gleichständen in derselben Reihenfolge", async () => {
    const alle = await sqliteLedgerRepository.alle();
    for (const k of await sqliteZahlungskontoRepository.alle()) {
      expect(await sqliteLedgerRepository.nachKonto(k.id), k.id).toEqual(alle.filter((b) => b.kontoId === k.id));
    }
    const transfers = [...new Set(alle.flatMap((b) => (b.transferId ? [b.transferId] : [])))];
    expect(transfers.length).toBeGreaterThan(0);
    for (const t of transfers) expect(await sqliteLedgerRepository.nachTransfer(t)).toEqual(alle.filter((b) => b.transferId === t));
    // Die Aufteilungen kommen mit: eine geteilte Buchung sieht gezielt aus wie in alle().
    expect(alle.some((b) => (b.aufteilungen?.length ?? 0) > 0)).toBe(true);
    expect(await sqliteLedgerRepository.nachKonto("weg")).toEqual([]);
  });

  it("welche Buchungen es gibt — auch über mehr Kennungen, als eine Abfrage Platzhalter nimmt", async () => {
    const ids = (await sqliteLedgerRepository.alle()).map((b) => b.id);
    // Aufgefüllt mit Kennungen, die es nicht gibt: die Frage geht dann in mehreren Stücken.
    const frage = [...ids, "gz-weg", ...Array.from({ length: 600 }, (_, i) => `weg-${i}`)];
    expect(await sqliteLedgerRepository.vorhandene(frage)).toEqual(new Set(ids));
    expect(await sqliteLedgerRepository.vorhandene([])).toEqual(new Set());
  });

  it("Läufe, Vertrags- und Rücklagen-Zuordnungen nach Kennung, auch in Stücken", async () => {
    const laeufe = await sqliteImportLaufRepository.alle();
    const zwei = [laeufe[laeufe.length - 1].id, laeufe[0].id, "weg"];
    expect(await sqliteImportLaufRepository.nachIds(zwei)).toEqual(laeufe.filter((l) => zwei.includes(l.id)));

    const ids = [...(await sqliteLedgerRepository.alle()).map((b) => b.id), ...Array.from({ length: 600 }, (_, i) => `weg-${i}`)];
    const vz = await sqliteVertragszuordnungRepository.alle();
    expect(vz.length).toBeGreaterThan(0);
    const nachId = (x: { istbuchungId: string }, y: { istbuchungId: string }) => x.istbuchungId.localeCompare(y.istbuchungId);
    expect([...(await sqliteVertragszuordnungRepository.zuBuchungen(ids))].sort(nachId)).toEqual([...vz].sort(nachId));

    const rz = await sqliteRuecklagenzuordnungRepository.alle();
    expect(rz.length).toBeGreaterThan(0);
    expect(await sqliteRuecklagenzuordnungRepository.zuBuchungen(ids)).toEqual(rz);
    const eine = rz[0].istbuchungId;
    expect(await sqliteRuecklagenzuordnungRepository.zuBuchungen([eine])).toEqual(rz.filter((z) => z.istbuchungId === eine));
    expect(await sqliteRuecklagenzuordnungRepository.zuBuchungen([])).toEqual([]);
  });

  /**
   * Das Umfeld, ausgeschrieben über `alle()` — die Regel aus `umfeldAbfrage`: die Start-
   * zahlungen, auf ihren Konten jede Zahlung mit einem ihrer Beträge, und jede Zahlung mit
   * einer ihrer Quellzeilen; aus dem Umfeld (nicht aus dem Start) bei `nurVerbuchtes` nur
   * Verbuchtes mit Buchung.
   */
  function umfeld(alle: readonly Umsatz[], start: (u: Umsatz) => boolean, nurVerbuchtes: boolean): Umsatz[] {
    const anfang = alle.filter(start);
    const konten = new Set(anfang.map((u) => u.zahlungskontoId));
    const betraege = new Set(anfang.flatMap((u) => (u.belege ?? []).map((b) => b.betrag)));
    const quellen = new Set(anfang.flatMap((u) => (u.belege ?? []).flatMap((b) => (b.nativeId ? [belegSchluessel(b.quelle, b.nativeId)] : []))));
    const zaehlt = (u: Umsatz) => !nurVerbuchtes || (u.status === "verbucht" && !!u.istbuchungId);
    return alle.filter(
      (u) =>
        start(u) ||
        (zaehlt(u) && konten.has(u.zahlungskontoId) && (u.belege ?? []).some((b) => betraege.has(b.betrag))) ||
        (zaehlt(u) && (u.belege ?? []).some((b) => !!b.nativeId && quellen.has(belegSchluessel(b.quelle, b.nativeId)))),
    );
  }

  it("das Umfeld eines Kontos, einer Buchung und eines Entwurfs", async () => {
    const alle = await sqliteUmsatzRepository.alle();
    const buchungen = await sqliteLedgerRepository.alle();
    for (const k of await sqliteZahlungskontoRepository.alle()) {
      const eigene = new Set(buchungen.filter((b) => b.kontoId === k.id).map((b) => b.id));
      expect(await sqliteUmsatzRepository.umfeldDesKontos(k.id), k.id)
        .toEqual(umfeld(alle, (u) => !!u.istbuchungId && eigene.has(u.istbuchungId), true));
    }
    for (const id of ["gz-q-giro", "gz-z", "gz-w1", "gz-l1", buchungen[0].id]) {
      expect(await sqliteUmsatzRepository.umfeldDerBuchungen([id]), id).toEqual(umfeld(alle, (u) => u.istbuchungId === id, true));
    }
    expect(await sqliteUmsatzRepository.umfeldDerBuchungen([])).toEqual([]);
    for (const u of alle.filter((x) => x.status !== "verbucht")) {
      expect(await sqliteUmsatzRepository.umfeldDesEntwurfs(u.id), u.id).toEqual(umfeld(alle, (x) => x.id === u.id, false));
    }
    // Die Quellzeile geht über die Kontogrenze, der Betrag nicht.
    const q = await sqliteUmsatzRepository.umfeldDerBuchungen(["gz-q-giro"]);
    expect(q.map((u) => u.id)).toEqual(expect.arrayContaining(["u-gz-q-giro", "u-gz-q-tg", "u-gz-q-kk"]));
    expect(q.every((u) => u.zahlungskontoId === "konto-giro" || u.belege?.some((b) => b.nativeId === "gz-ref-1"))).toBe(true);
    // Und ein Konto liest nicht den ganzen Bestand.
    expect((await sqliteUmsatzRepository.umfeldDesKontos("konto-tagesgeld")).length).toBeLessThan(alle.length / 2);
  });
});
