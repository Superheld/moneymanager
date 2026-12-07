// Der Buchungsdialog fragt für EINE Zeile — `buchungsdetail(frage)`, `gegenbeinkandidaten`
// und `paarungskandidaten` liefern seit 2026-12-07, was er zeigt. Bis dahin kam mit
// `buchungsdetail()` jede Buchung, jeder Beleg, jeder Lauf, jede Freigabe und die Einordnung
// aller Buchungen, und die Oberfläche suchte daraus Beleg, Gegenbein, Dublette, Einordnung
// und die Kandidaten einer Umbuchung selbst heraus (`BuchungDetail`, `useGegenbeinwahl`,
// `ZurUmbuchungModal`).
//
// Zwei Zusicherungen, gegen den erfundenen Spielstand — wie `kontoauszugSeiten.test.ts`:
//
// 1. **Dasselbe wie vorher.** Die Referenz baut die alte Sicht hier aus den Repositories
//    nach (über den GANZEN Bestand) und leitet daraus ab, was die Oberfläche daraus nahm.
//    Für Buchungen mit und ohne Beleg, geteilt, als Umbuchungsbein, mit Vertrag, mit
//    Dublettenverdacht und für einen Entwurf muss die neue Antwort dasselbe tragen.
// 2. **Der Wächter:** die Sicht trägt keine Liste aus dem Bestand mehr.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import { sqliteLedgerRepository } from "./persistence/sqliteLedgerRepository";
import { sqliteKategorieRepository, sqliteZahlungskontoRepository } from "./persistence/sqliteStammdatenRepositories";
import { sqliteBudgetRepository } from "./persistence/sqliteBudgetRepository";
import { sqliteVertragszuordnungRepository } from "./persistence/sqliteVertragZuordnungRepositories";
import { sqliteVertragRepository } from "./persistence/sqliteVertragRepository";
import { sqliteRuecklagenRepository } from "./persistence/sqliteRuecklagenRepository";
import { sqliteRuecklagenzuordnungRepository } from "./persistence/sqliteRuecklagenzuordnungRepository";
import { sqliteKontozuordnungRepository } from "./persistence/sqliteBankzugangRepositories";
import {
  sqliteDublettenfreigabeRepository,
  sqliteImportLaufRepository,
  sqliteUmsatzRepository,
} from "./persistence/sqliteImportRepositories";
import type { IstBuchung } from "../core";
import type { Umsatz } from "../application/import";
import { entwurfVerdacht, freigegebenePaare, ledgerVerdacht } from "../application/dubletten/dublettensicht";
import { einordnungJeBuchung, einordnungVon } from "../application/einordnungssicht";
import { alleRuecklagen, ruecklagenbestandLaden } from "../application/ruecklagen/ruecklagenbestand";
import { ruecklagenwahlJeBuchung } from "../application/ruecklagen/ruecklageZuordnen";
import { paarungsKandidaten } from "../application/buchung/umbuchungAusBuchung";
import { passtAlsGegenbein } from "../application/buchung/umsatzVerbuchen";
import { MAX_GEGENBEINKANDIDATEN } from "../application/buchung/gegenbeinkandidaten";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

/** Fester Stichtag, wie im Wächter über den Spielstand (`seed.test.ts`). */
const STICHTAG = new Date(2026, 5, 15);

let SQL: SqlJsStatic;
let db: Database;
beforeAll(async () => {
  const require = createRequire(import.meta.url);
  SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
});
beforeEach(() => {
  db = new SQL.Database();
  for (const m of MIGRATIONS) for (const sql of m.sql) db.run(sql);
  seedEinspielen(db, STICHTAG);
  halter.setzen(pluginApi(db));
});

/**
 * Die Sicht, wie die Oberfläche sie bis 2026-12-07 bekam (`buchungsdetailLaden` ohne
 * Frage): alles aus dem ganzen Bestand, Einordnung und Rücklagenwahl über jede Buchung.
 */
async function alteSicht() {
  const [konten, kategorien, umsaetze, laeufe, buchungen, vertraege, zuordnungen, freigaben, budgets, online] =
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
    ]);
  const rb = await ruecklagenbestandLaden(sqliteRuecklagenRepository, sqliteRuecklagenzuordnungRepository);
  const einordnungen = einordnungJeBuchung({ buchungen, kategorien, budgets, konten, zuordnungen, vertraege, ...rb });
  const wartend = new Set<string>();
  for (const [id, liste] of einordnungen) for (const e of liste) if (e.wartetAuf) wartend.add(`${id}\u0000${e.kategorieId ?? ""}`);
  const freigegeben = freigegebenePaare(freigaben);
  // Die Karte der Oberfläche: der LETZTE Beleg je Buchung gewann (`umsatzByIst`).
  const umsatzByIst = new Map<string, Umsatz>();
  for (const u of umsaetze) if (u.istbuchungId) umsatzByIst.set(u.istbuchungId, u);
  return {
    konten, kategorien, umsaetze, laeufe, buchungen, vertraege, zuordnungen, freigaben, freigegeben,
    umsatzByIst,
    onlineKonten: new Set(online.map((z) => z.zahlungskontoId)),
    dublettenverdacht: ledgerVerdacht(umsaetze, new Set(buchungen.map((b) => b.id)), freigegeben),
    einordnungen,
    ruecklagenwahl: ruecklagenwahlJeBuchung(
      buchungen, kategorien, alleRuecklagen(rb), rb.ruecklagenzuordnungen, wartend,
      new Set(zuordnungen.filter((z) => z.vertragId).map((z) => z.istbuchungId)),
    ),
  };
}
type Alt = Awaited<ReturnType<typeof alteSicht>>;

/** Was der Dialog bis 2026-12-07 aus der alten Sicht für EINE Zeile ableitete. */
function altFuer(alt: Alt, aktuelle: IstBuchung | undefined, entwurf: Umsatz | undefined) {
  const umsatz = aktuelle ? alt.umsatzByIst.get(aktuelle.id) : undefined;
  const aktuellerEntwurf = entwurf ? (alt.umsaetze.find((u) => u.id === entwurf.id) ?? entwurf) : undefined;
  const verdacht = aktuellerEntwurf
    ? entwurfVerdacht(aktuellerEntwurf, alt.umsaetze, alt.freigegeben)
    : aktuelle ? alt.dublettenverdacht.get(aktuelle.id) : undefined;
  const zwilling = verdacht && alt.umsaetze.find((u) => u.id === verdacht.zwillingUmsatzId);
  const eigener = aktuellerEntwurf ?? umsatz;
  const zuordnung = aktuelle ? alt.zuordnungen.find((z) => z.istbuchungId === aktuelle.id) : undefined;
  // Beim Löschen: je Bein der erste Beleg (`umsaetzeZuruecksetzen`).
  const beine = aktuelle?.transferId ? alt.buchungen.filter((x) => x.transferId === aktuelle.transferId) : aktuelle ? [aktuelle] : [];
  return {
    beleg: umsatz,
    entwurf: entwurf ? aktuellerEntwurf : undefined,
    lauf: eigener ? alt.laeufe.find((l) => l.id === eigener.laufId) : undefined,
    gegenbuchung: aktuelle?.transferId
      ? alt.buchungen.find((x) => x.transferId === aktuelle.transferId && x.id !== aktuelle.id)
      : undefined,
    dublette: verdacht && zwilling
      ? {
          verdacht,
          zwilling,
          zwillingBuchung: zwilling.istbuchungId ? alt.buchungen.find((x) => x.id === zwilling.istbuchungId) : undefined,
        }
      : undefined,
    freigabe: eigener ? alt.freigaben.find((f) => f.umsatzA === eigener.id || f.umsatzB === eigener.id) : undefined,
    zuordnung,
    vertrag: zuordnung?.vertragId ? alt.vertraege.find((v) => v.id === zuordnung.vertragId) : undefined,
    einordnung: aktuelle ? einordnungVon(alt.einordnungen, aktuelle.id) : [],
    ruecklagenwahl: (aktuelle && alt.ruecklagenwahl.get(aktuelle.id)) || [],
    belege: beine.flatMap((x) => {
      const u = alt.umsaetze.find((y) => y.istbuchungId === x.id);
      return u ? [u] : [];
    }),
  };
}

/** Die neue Antwort, auf dieselben Felder gebracht (die Auswahlen prüft ein eigener Fall). */
async function neuFuer(istId: string | undefined, umsatzId: string | undefined) {
  const s = await dienste.buchungsdetail({ istId, umsatzId });
  return {
    beleg: s.beleg,
    entwurf: s.entwurf,
    lauf: s.lauf,
    gegenbuchung: s.gegenbuchung,
    dublette: s.dublette,
    freigabe: s.freigabe,
    zuordnung: s.zuordnung,
    vertrag: s.vertrag,
    einordnung: s.einordnung,
    ruecklagenwahl: s.ruecklagenwahl,
    belege: s.belege,
  };
}

/** Die Fälle aus dem Spielstand, je mit Namen — fehlt einer, sagt der Test es. */
function faelle(alt: Alt): Record<string, IstBuchung> {
  const finde = (name: string, f: (b: IstBuchung) => boolean) => {
    const b = alt.buchungen.find(f);
    if (!b) throw new Error(`Der Spielstand trägt keinen Fall „${name}" mehr.`);
    return b;
  };
  const dubA = alt.umsaetze.find((u) => u.gegenpartei === "Aukamp" && u.istbuchungId);
  return {
    mitBeleg: finde("mit Beleg", (b) => !b.transferId && alt.umsatzByIst.has(b.id)),
    ohneBeleg: finde("ohne Beleg", (b) => !b.transferId && !alt.umsatzByIst.has(b.id)),
    geteilt: finde("geteilt", (b) => (b.aufteilungen?.length ?? 0) > 0),
    umbuchung: finde("Umbuchungsbein", (b) => !!b.transferId),
    mitVertrag: finde("mit Vertrag", (b) => alt.zuordnungen.some((z) => z.istbuchungId === b.id && z.vertragId)),
    wartetAufRuecklage: finde("wartet auf Zuordnung", (b) => einordnungVon(alt.einordnungen, b.id).some((e) => e.wartetAuf)),
    mitRuecklagenwahl: finde("Rücklagenwahl", (b) => (alt.ruecklagenwahl.get(b.id)?.length ?? 0) > 0),
    zwillingEinesEntwurfs: finde("Zwilling eines Entwurfs", (b) => b.id === dubA?.istbuchungId),
  };
}

describe("buchungsdetail: dasselbe wie die Rechnung der Oberfläche vorher", () => {
  it("für Buchungen mit und ohne Beleg, geteilt, als Umbuchung, mit Vertrag und mit Rücklagenwahl", async () => {
    const alt = await alteSicht();
    for (const [name, b] of Object.entries(faelle(alt))) {
      expect(await neuFuer(b.id, undefined), name).toEqual(altFuer(alt, b, undefined));
    }
  });

  it("für zwei gebuchte Zwillinge — der Verdacht, der im Saldo doppelt zählte", async () => {
    // Der Spielstand hat keinen Verdacht zwischen zwei GEBUCHTEN Zeilen (seine Zwillinge
    // liegen im Eingang). Hier wird der Entwurf aus Paar A verbucht, wie es ein
    // unachtsames „Übernehmen" täte.
    const vorher = await alteSicht();
    const entwurf = vorher.umsaetze.find((u) => u.gegenpartei === "Aukamp" && u.status === "neu")!;
    db.run(
      "INSERT INTO ist_buchung (id, datum, betrag, konto_id, kategorie_id, charakter, quelle, kategorie_herkunft, zu_pruefen) VALUES ('dub-zweite', ?, ?, ?, 'kat-lebensmittel', 'Aufwand', 'import', 'automatisch', 0)",
      [entwurf.buchungstag, entwurf.betrag, entwurf.zahlungskontoId],
    );
    db.run("UPDATE umsatz_verarbeitung SET status = 'verbucht', istbuchung_id = 'dub-zweite' WHERE umsatz_id = ?", [entwurf.id]);
    const alt = await alteSicht();
    const zweite = alt.buchungen.find((b) => b.id === "dub-zweite")!;
    const erste = alt.buchungen.find((b) => b.id === vorher.umsaetze.find((u) => u.gegenpartei === "Aukamp" && u.istbuchungId)!.istbuchungId)!;
    for (const b of [zweite, erste]) {
      const neu = await neuFuer(b.id, undefined);
      expect(neu.dublette, b.id).toBeDefined();
      expect(neu.dublette?.zwillingBuchung).toBeDefined();
      expect(neu, b.id).toEqual(altFuer(alt, b, undefined));
    }
  });

  it("für jede siebte Buchung des Bestands", async () => {
    const alt = await alteSicht();
    const stichprobe = alt.buchungen.filter((_, i) => i % 7 === 0);
    expect(stichprobe.length).toBeGreaterThan(20);
    for (const b of stichprobe) expect(await neuFuer(b.id, undefined), b.id).toEqual(altFuer(alt, b, undefined));
  });

  it("für einen Entwurf mit Dublettenverdacht, allein und mit geöffnetem Zwilling", async () => {
    const alt = await alteSicht();
    const entwurf = alt.umsaetze.find((u) => u.gegenpartei === "Aukamp" && u.status === "neu");
    expect(entwurf, "Paar A im Spielstand").toBeDefined();
    const neu = await neuFuer(undefined, entwurf!.id);
    expect(neu).toEqual(altFuer(alt, undefined, entwurf));
    // Der Verdacht nennt den Zwilling samt seiner Buchung — „Gegenstück ansehen" öffnet sie.
    expect(neu.dublette?.zwillingBuchung).toBeDefined();
    const zwilling = neu.dublette!.zwillingBuchung!;
    expect(await neuFuer(zwilling.id, entwurf!.id)).toEqual(altFuer(alt, zwilling, entwurf));
  });

  it("für jeden offenen Entwurf", async () => {
    const alt = await alteSicht();
    const offen = alt.umsaetze.filter((u) => u.status === "neu");
    expect(offen.length).toBeGreaterThan(3);
    for (const u of offen) expect(await neuFuer(undefined, u.id), u.id).toEqual(altFuer(alt, undefined, u));
  });

  it("trägt dieselben Auswahlen — und ohne Frage nur sie", async () => {
    const alt = await alteSicht();
    const s = await dienste.buchungsdetail({});
    expect(s.konten).toEqual(alt.konten);
    expect(s.kategorien).toEqual(alt.kategorien);
    expect(s.vertraege).toEqual(alt.vertraege);
    expect(s.onlineKonten).toEqual(alt.onlineKonten);
    expect(s.onlineKonten.size).toBeGreaterThan(0);
    expect(s.buchung).toBeUndefined();
    expect(s.einordnung).toEqual([]);
  });

  it("liefert die Buchung im frischen Stand", async () => {
    const alt = await alteSicht();
    const b = alt.buchungen[0];
    expect((await dienste.buchungsdetail({ istId: b.id })).buchung).toEqual(b);
  });
});

/** Zwei freie Beine mit Gegenbetrag und ein offener Entwurf dazu — der Spielstand paart alles. */
function kandidatenAnlegen() {
  const buchung = (id: string, datum: string, betrag: number, konto: string) =>
    db.run(
      "INSERT INTO ist_buchung (id, datum, betrag, konto_id, kategorie_id, charakter, quelle, kategorie_herkunft, zu_pruefen, notiz) VALUES (?, ?, ?, ?, NULL, 'Umschichtung', 'manuell', 'manuell', 0, ?)",
      [id, datum, betrag, konto, `Vibora ${id}`],
    );
  buchung("kand-ab", "2026-06-08", -47110, "konto-giro");
  buchung("kand-zu-nah", "2026-06-09", 47110, "konto-tagesgeld");
  buchung("kand-zu-fern", "2026-06-01", 47110, "konto-kk");
  buchung("kand-zu-ausserhalb", "2026-05-01", 47110, "konto-tagesgeld");
  const umsatz = (id: string, datum: string, betrag: number, konto: string, status = "neu") => {
    db.run(
      "INSERT INTO umsatz_roh (id, lauf_id, zahlung_id, buchungstag, valuta, betrag, waehrung, gegenpartei, verwendungszweck, roh_hash) VALUES (?, 'lauf-fg-1', ?, ?, ?, ?, 'EUR', 'Ohlert', 'Uebertrag', ?)",
      [id, id, datum, datum, betrag, `hash-${id}`],
    );
    db.run(
      "INSERT INTO umsatz_verarbeitung (umsatz_id, zahlungskonto_id, status, geaendert_am) VALUES (?, ?, ?, '2026-06-15T00:00:00.000Z')",
      [id, konto, status],
    );
  };
  umsatz("kand-entwurf", "2026-06-10", -47110, "konto-giro");
  umsatz("kand-entwurf-gegen-1", "2026-06-11", 47110, "konto-tagesgeld");
  umsatz("kand-entwurf-gegen-2", "2026-06-10", 47110, "konto-kk");
  // Weggelegt passt nach Betrag und Tag, ist aber kein offener Entwurf mehr.
  umsatz("kand-entwurf-verworfen", "2026-06-10", 47110, "konto-tagesgeld", "verworfen");
}

describe("Die Gegenseiten einer Umbuchung", () => {
  it("paarungskandidaten: dieselben Gegenbuchungen wie vorher, nach Nähe, mit dem Empfänger", async () => {
    kandidatenAnlegen();
    const alt = await alteSicht();
    for (const b of alt.buchungen.filter((x, i) => x.id.startsWith("kand-") || i % 11 === 0)) {
      const vorher = paarungsKandidaten(alt.buchungen, b).slice(0, MAX_GEGENBEINKANDIDATEN);
      const jetzt = await dienste.paarungskandidaten(b.id);
      expect(jetzt.map((k) => k.buchung), b.id).toEqual(vorher);
      expect(jetzt.map((k) => k.bezeichnung)).toEqual(vorher.map((k) => alt.umsatzByIst.get(k.id)?.gegenpartei || k.notiz || ""));
    }
    expect((await dienste.paarungskandidaten("kand-ab")).map((k) => k.buchung.id)).toEqual(["kand-zu-nah", "kand-zu-fern"]);
  });

  // Vergleicht für jeden offenen Entwurf und jedes Konto über den ganzen Spielstand; die
  // Vorgabe von fünf Sekunden reichte unter der Last eines vollen Testlaufs nicht immer.
  it("gegenbeinkandidaten: dieselben Entwürfe und Buchungen wie in useGegenbeinwahl, je Konto", async () => {
    kandidatenAnlegen();
    const alt = await alteSicht();
    const offen = alt.umsaetze.filter((u) => u.status === "neu");
    let gefunden = 0;
    for (const entwurf of offen) {
      for (const konto of alt.konten) {
        const mitKonto = { ...entwurf, zahlungskontoId: konto.id };
        const andere = alt.umsaetze.filter((u) => u.status === "neu" && u.id !== entwurf.id);
        const vorherEntwuerfe = andere.filter((x) => passtAlsGegenbein(mitKonto, x));
        const vorherBuchungen = paarungsKandidaten(alt.buchungen, {
          id: "", datum: entwurf.buchungstag, betrag: entwurf.betrag, kontoId: konto.id, charakter: "Umschichtung", quelle: "import",
        });
        const jetzt = await dienste.gegenbeinkandidaten(entwurf.id, konto.id);
        // Die Entwürfe kommen jetzt nach Nähe sortiert (vorher in der Reihenfolge des
        // Bestands) — die Menge ist dieselbe.
        expect(jetzt.entwuerfe.map((u) => u.id).sort(), `${entwurf.id} ${konto.id}`).toEqual(vorherEntwuerfe.map((u) => u.id).sort());
        expect(jetzt.buchungen).toEqual(vorherBuchungen);
        gefunden += jetzt.entwuerfe.length + jetzt.buchungen.length;
      }
    }
    expect(gefunden).toBeGreaterThan(0);
    const fuerEntwurf = await dienste.gegenbeinkandidaten("kand-entwurf", "konto-giro");
    // Der nächste Entwurf zuerst — dieselbe Wahl, die das Verbuchen trifft (`gegenbeinFuer`).
    expect(fuerEntwurf.entwuerfe.map((u) => u.id)).toEqual(["kand-entwurf-gegen-2", "kand-entwurf-gegen-1"]);
    expect(fuerEntwurf.buchungen.map((b) => b.id)).toEqual(["kand-zu-nah", "kand-zu-fern"]);
  }, 30_000);

  it("bleibt unter der Obergrenze, auch wenn viele passen", async () => {
    for (let i = 0; i < MAX_GEGENBEINKANDIDATEN + 5; i++) {
      db.run(
        "INSERT INTO ist_buchung (id, datum, betrag, konto_id, kategorie_id, charakter, quelle, kategorie_herkunft, zu_pruefen) VALUES (?, '2026-06-09', 31337, 'konto-tagesgeld', NULL, 'Umschichtung', 'manuell', 'manuell', 0)",
        [`viele-${String(i).padStart(2, "0")}`],
      );
    }
    db.run(
      "INSERT INTO ist_buchung (id, datum, betrag, konto_id, kategorie_id, charakter, quelle, kategorie_herkunft, zu_pruefen) VALUES ('viele-ab', '2026-06-09', -31337, 'konto-giro', NULL, 'Umschichtung', 'manuell', 'manuell', 0)",
    );
    expect(await dienste.paarungskandidaten("viele-ab")).toHaveLength(MAX_GEGENBEINKANDIDATEN);
  });
});

describe("Der Wächter", () => {
  it("die Sicht des Buchungsdialogs trägt keine Liste aus dem Bestand mehr", async () => {
    const alt = await alteSicht();
    const s = await dienste.buchungsdetail({ istId: faelle(alt).umbuchung.id });
    // Nur die Auswahlen und was über DIESE Zeile bekannt ist — keine Buchungen, Belege,
    // Läufe, Freigaben oder Einordnungen anderer Zeilen.
    expect(Object.keys(s).sort()).toEqual(
      ["belege", "buchung", "dublette", "einordnung", "entwurf", "freigabe", "gegenbuchung", "kategorien", "konten",
        "lauf", "onlineKonten", "ruecklagenwahl", "vertraege", "vertrag", "zuordnung", "beleg"].sort(),
    );
    // Die Belege sind die der Beine, mehr nicht.
    expect(s.belege.length).toBeLessThanOrEqual(2);
  });
});
