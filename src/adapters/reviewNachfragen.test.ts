// Die Review-Inbox fragt nach — seit 2026-12-07 bekommt sie eine Seite mit Dublettenverdacht
// und Begründung je Zeile (`inbox`), den Rückweg seitenweise (`weggelegte`), und schreibt
// über die ganze Inbox (`inboxVerbuchen`, `inboxRestVerwerfen`). Wer ein Konto
// mit der Bank verbindet, braucht je Konto den jüngsten Belegtag (`letzterBelegtagLaden`).
//
// Die Zusicherung, gegen den erfundenen Spielstand und einen eigenen erfundenen Stapel
// darüber — wie `vertraegeNachfragen.test.ts`: **dasselbe wie vorher.** Die Referenz rechnet
// so, wie es der Bildschirm bis dahin tat: `umsaetze` (jeder Beleg), `offeneUmsaetze` und
// `importLaeufe` (der Stapel ohne Bankabrufe), `stapelVerdacht` über den ganzen Stapel, der
// Filter über das Geladene, die Begründung aus `vorschlagsbefundFuer` mit den Quellen der
// Kategorisierungskette — und für das Anlegen eines Kontos der jüngste Tag aus allen Belegen.
// Die Seiten zusammengehängt ergeben die alte Liste.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import initSqlJs, { type SqlJsStatic } from "sql.js";
import { MIGRATIONS } from "./persistence/migrations";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import { pluginApi } from "../testwerkzeug/harness";
import * as dienste from "./dienste";
import { sqliteImportLaufRepository, sqliteUmsatzRepository } from "./persistence/sqliteImportRepositories";
import { sqliteKategorieRepository } from "./persistence/sqliteStammdatenRepositories";
import { sqliteVertragRepository } from "./persistence/sqliteVertragRepository";
import { sqliteVertragserkennungRepository } from "./persistence/sqliteVertragZuordnungRepositories";
import { sqliteKlassifikatorRepository } from "./persistence/sqliteKlassifikatorRepository";
import { sqliteMerkmalskonfigurationRepository } from "./persistence/sqliteMerkmalskonfigurationRepository";
import { merkmalsbefund, trainieren, STANDARD_KONFIGURATION } from "../core";
import { ABRUF_QUELLEN, type Umsatz } from "../application/import";
import { stapelVerdacht } from "../application/dubletten/dublettensicht";
import { vorschlagsbefundFuer } from "../application/klassifikator/vorschlag";
import { kategorisierungsquellen } from "../application/klassifikator/kategorisierungsquellen";
import { letzterBelegtagLaden } from "../application/import/letzterBelegtag";
import { inboxLaden, type Inboxfilter, type Inboxzeile } from "../application/inboxsicht";
import type { Seitenwahl } from "../application/seitenwahl";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

/** Fester Stichtag, wie im Wächter über den Spielstand (`seed.test.ts`). */
const STICHTAG = new Date(2026, 5, 15);

/** Die Seite der Inbox, aus der `entwuerfe` seine gekürzte macht — mit der Kette für die Begründung. */
const inbox = (filter: Inboxfilter, seite: Seitenwahl) =>
  inboxLaden(
    {
      umsatzRepo: sqliteUmsatzRepository,
      laufRepo: sqliteImportLaufRepository,
      kette: {
        kategorieRepo: sqliteKategorieRepository,
        vertragRepo: sqliteVertragRepository,
        erkennungRepo: sqliteVertragserkennungRepository,
        klassifikatorRepo: sqliteKlassifikatorRepository,
        merkmalRepo: sqliteMerkmalskonfigurationRepository,
      },
    },
    filter,
    seite,
  );

const OHNE_FILTER: Inboxfilter = { kontoId: "alle", status: "alle", suche: "" };

/**
 * Die Inbox, wie der Bildschirm sie bis 2026-12-07 rechnete — die Zeilen mit Verdacht und
 * Begründung, die Zähler, der Rückweg.
 */
async function alteInbox(filter: Inboxfilter) {
  const [offene, laeufe, bestand] = await Promise.all([
    sqliteUmsatzRepository.offene(),
    sqliteImportLaufRepository.alle(),
    sqliteUmsatzRepository.alle(),
  ]);
  const abruf = new Set(laeufe.filter((l) => ABRUF_QUELLEN.has(l.quelle)).map((l) => l.id));
  const umsaetze = offene.filter((x) => !abruf.has(x.laufId));
  const kontext = await kategorisierungsquellen({
    kategorieRepo: sqliteKategorieRepository,
    vertragRepo: sqliteVertragRepository,
    erkennungRepo: sqliteVertragserkennungRepository,
    klassifikatorRepo: sqliteKlassifikatorRepository,
    merkmalRepo: sqliteMerkmalskonfigurationRepository,
  });

  const q = filter.suche.trim().toLowerCase();
  const gefiltert = umsaetze.filter((u) => {
    if (filter.kontoId !== "alle" && u.zahlungskontoId !== filter.kontoId) return false;
    if (filter.status === "offen" && u.vorschlag) return false;
    if (filter.status === "fertig" && !u.vorschlag) return false;
    if (q && !`${u.gegenpartei} ${u.verwendungszweck}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const eigene = new Set(umsaetze.map((u) => u.id));
  const verdaechtig = stapelVerdacht(umsaetze, bestand.filter((u) => !eigene.has(u.id)));
  const zwillingVon = (id: string) => bestand.find((u) => u.id === id);

  // Was `Herkunft` daraus zeigte: Sicherheit, Ausschlag, Grundneigung, Kandidaten im Titel.
  const begruendung = (u: Umsatz) => {
    if (u.vorschlag?.quelle !== "ki") return undefined;
    const befund = vorschlagsbefundFuer(u, kontext, u.zahlungskontoId);
    const passt = befund.vorschlag?.kategorieId === u.vorschlag.kategorieId;
    if (!passt || befund.sicherheit === undefined) return undefined;
    const e = befund.erklaerung;
    const ausschlag = e ? e.posten.filter((p) => p.differenz > 0).slice(0, 3).map((p) => p.merkmal) : [];
    return {
      sicherheit: befund.sicherheit,
      ausschlag,
      grundneigung: !!e && e.grundneigung.differenz > 0 && ausschlag.length < 3,
      kandidaten: e?.kandidaten,
    };
  };

  const fertig = umsaetze.filter((u) => u.vorschlag).length;
  return {
    zeilen: gefiltert.map((u) => {
      const v = verdaechtig.get(u.id);
      return {
        umsatz: u,
        verdacht: v ? { ...v, zwillingStatus: zwillingVon(v.zwillingUmsatzId)?.status } : undefined,
        begruendung: begruendung(u),
      };
    }),
    trefferOhneKategorie: gefiltert.filter((u) => !u.vorschlag).length,
    offen: umsaetze.length - fertig,
    fertig,
    weggelegte: bestand
      .filter((u) => (u.status === "verworfen" || u.status === "duplikat") && !abruf.has(u.laufId))
      .sort((a, b) => b.buchungstag.localeCompare(a.buchungstag)),
  };
}

/** Alle Seiten einer Liste hintereinander, wie „Weitere laden" sie anhängt. */
async function alleSeiten<S extends { zeilen: readonly unknown[]; treffer: number }>(
  laden: (seite: Seitenwahl) => Promise<S>,
  anzahl: number,
) {
  const zeilen: S["zeilen"][number][] = [];
  const seiten: S[] = [];
  for (let ab = 0; ; ab += anzahl) {
    const seite = await laden({ ab, anzahl });
    expect(seite.zeilen.length).toBeLessThanOrEqual(anzahl);
    seiten.push(seite);
    zeilen.push(...seite.zeilen);
    if (ab + anzahl >= seite.treffer) break;
  }
  return { zeilen, seiten };
}

/** Eine Zeile der neuen Antwort in der Form der Referenz — fehlende Felder als `undefined`. */
const vergleichbar = (z: Inboxzeile) => ({
  umsatz: z.umsatz,
  verdacht: z.verdacht,
  begruendung: z.begruendung && { ...z.begruendung, kandidaten: z.begruendung.kandidaten },
});

/** Was das Modell über eine Zeile sieht — dieselbe Merkmalsbildung wie beim Vorschlagen. */
const merkmaleVon = (gegenpartei: string, verwendungszweck: string, betrag: number) =>
  merkmalsbefund({ gegenpartei, verwendungszweck, betrag }, STANDARD_KONFIGURATION).merkmale;

const LAUF_PROBE = "lauf-probe-datei";

/**
 * Ein erfundener Stapel über den Spielstand: ein Dateiimport, der mehr als eine Seite bringt,
 * mit Vorschlägen des Modells (passend und nicht mehr passend), von Hand und ohne, Zeilen auf
 * einem zweiten Konto, Wiedergängern schon gebuchter Belege (zwei auf denselben, für die
 * 1:1-Regel) und weggelegten Zeilen. Der Spielstand allein hat kein Modell und nur zwei
 * Zeilen in der Inbox.
 */
async function stapelAnlegen() {
  await sqliteKlassifikatorRepository.speichern({
    modell: trainieren([
      { merkmale: merkmaleVon("Ohlert", "Ruvelo", -1250), kategorieId: "kat-lebensmittel" },
      { merkmale: merkmaleVon("Ohlert", "Ruvelo Tamsel", -1400), kategorieId: "kat-lebensmittel" },
      { merkmale: merkmaleVon("Vibora", "Tamsel", -1250), kategorieId: "kat-miete-nebenkosten" },
    ]),
    trainiertAm: "2026-06-01T08:00:00.000Z",
  });
  await sqliteImportLaufRepository.speichern({
    id: LAUF_PROBE, quelle: "csv", zeitpunkt: "2026-06-14T09:00:00.000Z", dateiname: "probe.csv",
    eingelesen: 0, neu: 0, duplikate: 0,
  });
  const zeilen: Umsatz[] = [];
  const zeile = (n: number, over: Partial<Umsatz>): Umsatz => ({
    id: `probe-${n}`, laufId: LAUF_PROBE, zahlungskontoId: "konto-giro",
    buchungstag: `2026-0${1 + (n % 5)}-${String(1 + (n % 27)).padStart(2, "0")}`,
    betrag: -(500 + n * 7), waehrung: "EUR", gegenpartei: `Halvern ${n}`, verwendungszweck: `Beleg ${n}`,
    rohHash: `hash-probe-${n}`, status: "neu", ...over,
  });
  for (let n = 0; n < 130; n++) {
    const art = n % 6;
    if (art === 0) zeilen.push(zeile(n, { gegenpartei: "Ohlert", verwendungszweck: "Ruvelo", vorschlag: { kategorieId: "kat-lebensmittel", charakter: "Aufwand", quelle: "ki" } }));
    // Ein Vorschlag, den das Modell heute anders träfe: ohne Begründung.
    else if (art === 1) zeilen.push(zeile(n, { gegenpartei: "Vibora", verwendungszweck: "Tamsel", vorschlag: { kategorieId: "kat-lebensmittel", charakter: "Aufwand", quelle: "ki" } }));
    else if (art === 2) zeilen.push(zeile(n, { vorschlag: { kategorieId: "kat-miete-nebenkosten", charakter: "Aufwand", quelle: "manuell" } }));
    else if (art === 3) zeilen.push(zeile(n, { zahlungskontoId: "konto-tagesgeld" }));
    else zeilen.push(zeile(n, {}));
  }
  // Wiedergänger: gebuchte Belege des Spielstands noch einmal, aus der Datei.
  const gebucht = (await sqliteUmsatzRepository.alle()).filter((u) => u.status === "verbucht").slice(0, 4);
  expect(gebucht.length).toBe(4);
  gebucht.forEach((u, i) =>
    zeilen.push({ ...u, id: `probe-wieder-${i}`, laufId: LAUF_PROBE, rohHash: `hash-wieder-${i}`, status: "neu", istbuchungId: undefined, vorschlag: undefined }),
  );
  zeilen.push({ ...gebucht[0], id: "probe-wieder-zwei", laufId: LAUF_PROBE, rohHash: "hash-wieder-zwei", status: "neu", istbuchungId: undefined, vorschlag: undefined });
  // Weggelegt, aus der Datei.
  for (let n = 0; n < 9; n++) zeilen.push(zeile(200 + n, { status: n % 2 ? "duplikat" : "verworfen" }));
  await sqliteUmsatzRepository.anlegenViele(zeilen);
}

let SQL: SqlJsStatic;
beforeAll(async () => {
  const require = createRequire(import.meta.url);
  SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
});
/** Ein frischer Spielstand je Test. */
function spielstand() {
  const db = new SQL.Database();
  for (const m of MIGRATIONS) for (const sql of m.sql) db.run(sql);
  seedEinspielen(db, STICHTAG);
  halter.setzen(pluginApi(db));
}
beforeEach(spielstand);

/** Was ein Schreibweg an den Belegen hinterlässt — ohne die frisch vergebenen Buchungs-Ids. */
async function belegstand() {
  return (await sqliteUmsatzRepository.alle())
    .map((u) => ({ id: u.id, status: u.status, vorschlag: u.vorschlag, gebucht: !!u.istbuchungId }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Prüft die Inbox für einen Filter Seite an Seite gegen die Referenz. */
async function gleich(filter: Inboxfilter, anzahl: number) {
  const alt = await alteInbox(filter);
  const { zeilen, seiten } = await alleSeiten((seite) => inbox(filter, seite), anzahl);
  expect(zeilen.map(vergleichbar), JSON.stringify(filter)).toEqual(alt.zeilen);
  for (const s of seiten) {
    expect(s.treffer).toBe(alt.zeilen.length);
    expect(s.trefferOhneKategorie).toBe(alt.trefferOhneKategorie);
    expect(s.offen).toBe(alt.offen);
    expect(s.fertig).toBe(alt.fertig);
    expect(s.weggelegt).toBe(alt.weggelegte.length);
  }
  return { alt, zeilen, seiten };
}

describe("Dasselbe wie vorher", () => {
  it("der Spielstand: die Inbox mit ihren Dubletten, der Rückweg", async () => {
    const { zeilen } = await gleich(OHNE_FILTER, 100);
    // Der Spielstand trägt zwei Zeilen mit Zwilling in der Inbox — ohne sie bewiese der
    // Vergleich des Verdachts nichts.
    expect(zeilen.filter((z) => z.verdacht).length).toBe(2);
    expect(zeilen.every((z) => z.verdacht?.zwillingStatus)).toBe(true);
    const alt = await alteInbox(OHNE_FILTER);
    const weg = await alleSeiten((seite) => dienste.weggelegte(seite), 100);
    expect(weg.zeilen).toEqual(alt.weggelegte);
    expect(weg.zeilen.length).toBeGreaterThan(0);
  });

  it("ein Stapel über mehrere Seiten: Verdacht, Begründung und Zähler für jeden Filter", async () => {
    await stapelAnlegen();
    const filter: Inboxfilter[] = [
      OHNE_FILTER,
      { kontoId: "konto-giro", status: "alle", suche: "" },
      { kontoId: "konto-tagesgeld", status: "offen", suche: "" },
      { kontoId: "alle", status: "fertig", suche: "" },
      { kontoId: "alle", status: "alle", suche: "  OHLERT " },
      { kontoId: "alle", status: "offen", suche: "beleg 1" },
      { kontoId: "konto-giro", status: "fertig", suche: "ruvelo" },
      { kontoId: "unbekannt", status: "alle", suche: "" },
    ];
    for (const f of filter) await gleich(f, 25);
    // Eine Zeile je Seite: die beiden Wiedergänger desselben Belegs stehen dann sicher auf
    // verschiedenen Seiten, und nur ein Verdacht über den ganzen Stapel hält die 1:1-Regel.
    await gleich({ kontoId: "alle", status: "offen", suche: "" }, 1);

    // Was der Stapel vorführen soll, steht auch da — sonst bewiese der Vergleich nichts.
    const { zeilen, seiten } = await gleich(OHNE_FILTER, 40);
    expect(seiten.length).toBeGreaterThan(2);
    expect(zeilen.filter((z) => z.begruendung).length).toBeGreaterThan(10);
    expect(zeilen.filter((z) => z.umsatz.vorschlag?.quelle === "ki" && !z.begruendung).length).toBeGreaterThan(10);
    expect(zeilen.filter((z) => z.begruendung?.ausschlag.length).length).toBeGreaterThan(0);
    expect(zeilen.filter((z) => z.verdacht && z.umsatz.laufId === LAUF_PROBE).length).toBeGreaterThanOrEqual(4);
    // Die 1:1-Regel: zwei Wiedergänger desselben Belegs zeigen nicht beide auf ihn.
    const zwillinge = zeilen.flatMap((z) => (z.verdacht ? [z.verdacht.zwillingUmsatzId] : []));
    expect(new Set(zwillinge).size).toBe(zwillinge.length);

    const alt = await alteInbox(OHNE_FILTER);
    const weg = await alleSeiten((seite) => dienste.weggelegte(seite), 4);
    expect(weg.zeilen).toEqual(alt.weggelegte);
    expect(weg.seiten.length).toBeGreaterThan(2);
  });

  it("Rest weglegen trifft, was der Bildschirm Zeile für Zeile weglegte — auch was nicht geladen war", async () => {
    await stapelAnlegen();
    const filter: Inboxfilter = { kontoId: "konto-giro", status: "alle", suche: "halvern" };
    const alt = await alteInbox(filter);
    const erwartet = alt.zeilen.filter((z) => !z.umsatz.vorschlag).map((z) => z.umsatz.id).sort();
    expect(erwartet.length).toBeGreaterThan(25);

    expect(await dienste.inboxRestVerwerfen(filter)).toBe(erwartet.length);

    const danach = await sqliteUmsatzRepository.alle();
    const verworfen = danach.filter((u) => erwartet.includes(u.id));
    expect(verworfen.every((u) => u.status === "verworfen")).toBe(true);
    // Und nichts sonst: die Zeilen mit Vorschlag und die ausserhalb des Filters bleiben offen.
    const neu = await alteInbox(OHNE_FILTER);
    expect(neu.offen + neu.fertig).toBe(alt.offen + alt.fertig - erwartet.length);
    expect(neu.fertig).toBe(alt.fertig);
  });

  it("Verbuchen bucht, was in der ganzen Inbox eine Kategorie trägt, und nichts sonst", async () => {
    await stapelAnlegen();
    const alt = await alteInbox(OHNE_FILTER);
    const vorher = await belegstand();
    const mitKategorie = new Set(alt.zeilen.filter((z) => z.umsatz.vorschlag).map((z) => z.umsatz.id));

    const ergebnis = await dienste.inboxVerbuchen();

    expect(ergebnis.verbucht).toBeGreaterThan(40);
    expect(ergebnis.verbucht).toBe(mitKategorie.size);
    const nachher = await belegstand();
    expect(nachher.filter((u) => mitKategorie.has(u.id)).every((u) => u.status === "verbucht" && u.gebucht)).toBe(true);
    expect(nachher.filter((u) => !mitKategorie.has(u.id))).toEqual(vorher.filter((u) => !mitKategorie.has(u.id)));
  });

  it("der jüngste Belegtag je Konto ist der aus allen Belegen — gleich welcher Status", async () => {
    await stapelAnlegen();
    const bestand = await sqliteUmsatzRepository.alle();
    const konten = [...new Set(bestand.map((u) => u.zahlungskontoId)), "konto-ohne-belege"];
    for (const kontoId of konten) {
      const alt = bestand
        .filter((u) => u.zahlungskontoId === kontoId)
        .map((u) => u.buchungstag)
        .sort()
        .pop();
      expect(await letzterBelegtagLaden(sqliteUmsatzRepository, kontoId), kontoId).toBe(alt);
    }
  });

  it("weist eine unsinnige Seitenwahl und einen Filter ohne Form ab", async () => {
    await expect(inbox(OHNE_FILTER, { ab: -1, anzahl: 5 })).rejects.toThrow();
    await expect(dienste.weggelegte({ ab: 0, anzahl: 0 })).rejects.toThrow();
    await expect(inbox({ ...OHNE_FILTER, status: "irgendwas" as "alle" }, { ab: 0, anzahl: 5 })).rejects.toThrow();
    await expect(dienste.inboxRestVerwerfen({ kontoId: 3 } as unknown as Inboxfilter)).rejects.toThrow();
  });
});
