// Die Leitung im Ganzen: echtes SQLCipher, der erfundene Spielstand in einer frischen Datei,
// ein echter `node:http`-Server auf Port 0, echte `fetch`-Aufrufe. Nichts ist ersetzt —
// auch `dienste` nicht: der Beweis ist, dass ein Aufruf über das Netz dasselbe liefert wie
// derselbe Aufruf im selben Prozess.

import { request } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as dienste from "../src/adapters/dienste";
import { FachlicherFehler, type Aenderungsmeldung } from "../src/application/index";
import { meldungZu } from "../src/adapters/aenderungen";
import { dekodieren, kodieren } from "../src/adapters/leitung/kodierung";
import { KOPF_LEITUNG, LEITUNG_VERSION } from "../src/adapters/leitung/version";
import { versionsfehler } from "../src/adapters/leitung/client";
import { geraeteBefehl } from "./befehle";
import { anmelden, auflisten, freigeben, MAX_WARTENDE, WARTEZEIT_MS, widerrufen } from "./geraete";
import { codeAusSchluessel } from "./schluessel";
import { konfigurationLesen, starten, type Konfiguration, type LaufenderServer } from "./start";

const TESTCODE = codeAusSchluessel(new Uint8Array(32).fill(0x3c));

const ordner = mkdtempSync(join(tmpdir(), "mm-leitung-"));
afterAll(() => rmSync(ordner, { recursive: true, force: true }));

let zaehler = 0;
let uhr = new Date("2026-12-06T12:00:00.000Z");
const MAX_KOERPER_TEST = 20_000;

function konfig(): Konfiguration {
  const nr = zaehler++;
  const schluesselDatei = join(ordner, `code${nr}`);
  writeFileSync(schluesselDatei, `${TESTCODE}\n`);
  return {
    datei: join(ordner, `db${nr}.db`),
    schluesselDatei,
    spielstand: true,
    port: 0,
    host: "127.0.0.1",
    leitung: { jetzt: () => uhr, maxKoerper: MAX_KOERPER_TEST },
  };
}

let laufend: LaufenderServer;
let aktuelleKonfig: Konfiguration;
const protokoll: string[] = [];

beforeEach(async () => {
  uhr = new Date("2026-12-06T12:00:00.000Z");
  protokoll.length = 0;
  for (const art of ["log", "error", "warn"] as const) {
    vi.spyOn(console, art).mockImplementation((...a: unknown[]) => void protokoll.push(a.map(String).join(" ")));
  }
  aktuelleKonfig = konfig();
  laufend = await starten(aktuelleKonfig);
});
afterEach(async () => {
  await laufend.herunterfahren();
  vi.restoreAllMocks();
});

const url = (pfad: string) => `http://127.0.0.1:${laufend.port}${pfad}`;

interface Anfrage {
  token?: string | null;
  version?: string | null;
  typ?: string | null;
  koerper?: string;
  method?: string;
}

function senden(pfad: string, a: Anfrage = {}): Promise<Response> {
  const kopf: Record<string, string> = {};
  if (a.token) kopf.authorization = `Bearer ${a.token}`;
  if (a.version !== null) kopf[KOPF_LEITUNG] = a.version ?? String(LEITUNG_VERSION);
  if (a.typ !== null) kopf["content-type"] = a.typ ?? "application/json";
  return fetch(url(pfad), { method: a.method ?? "POST", headers: kopf, body: a.method === "GET" || a.method === "HEAD" ? undefined : (a.koerper ?? "[]") });
}

/** Ein Gerät, angemeldet über HTTP, am Server freigegeben. */
async function angemeldetesGeraet(name = "Testgerät"): Promise<string> {
  const antwort = await senden("/api/anmelden", { koerper: JSON.stringify({ geraetename: name }) });
  expect(antwort.status).toBe(201);
  const { token, freigabecode } = (await antwort.json()) as { token: string; freigabecode: string };
  await freigeben(laufend.db, freigabecode, uhr);
  return token;
}

async function aufruf(token: string, name: string, argumente: unknown[] = []): Promise<Response> {
  return senden(`/api/aufruf/${name}`, { token, koerper: kodieren(argumente) });
}

/** Der Umschlag einer Antwort (seit Leitung 11): das Ergebnis und die Änderungsmeldung. */
async function umschlag(antwort: Response): Promise<{ ergebnis: unknown; aenderung: Aenderungsmeldung | null }> {
  const u = dekodieren(await antwort.text()) as { ergebnis: unknown; aenderung: Aenderungsmeldung | null };
  expect(Object.keys(u).sort()).toEqual(["aenderung", "ergebnis"]);
  return u;
}

/** Nur das Ergebnis einer Antwort. */
async function ergebnis(antwort: Response): Promise<unknown> {
  return (await umschlag(antwort)).ergebnis;
}

const heute = "2026-12-06";
/** Eine Buchung des Bestands, für die Werte vor einer Änderung. */
const buchung = async (id: string) => (await dienste.buchungsbestand()).buchungen.find((b) => b.id === id)!;

describe("Der Beweis: derselbe Aufruf, über das Netz und im Prozess", () => {
  const LESEND: [string, unknown[]][] = [
    ["kategorienliste", []],
    ["stammdaten", []],
    ["einstellungen", []],
    ["paarungskandidaten", ["buchung-0001"]],
    ["abschlussvorschau", ["rue-fall-reise", heute]],
    ["buchungswahl", ["rue-fall-kueche"]],
    ["kaufsuche", ["0", undefined, undefined]],
    // Der Spielstand hat keinen Verdacht zwischen zwei gebuchten Zeilen; geprüft wird hier
    // nur der Weg. Was die Antwort trägt, prüft `application/kontensichten.test.ts`.
    ["dublettenvergleich", ["konto-giro-unbekannt"]],
    ["analysekosten", ["24", heute]],
    ["zuordnungsvorschlaege", ["vertrag-miete", { ab: 0, anzahl: 10 }]],
    ["erkennungsprobe", [{ vertragId: "entwurf", merkmale: [{ art: "empfaenger", muster: "*" }] }]],
    ["merkmalsvorschlag", ["vertrag-miete"]],
    ["weggelegte", [{ ab: 0, anzahl: 100 }]],
    // Die Werkbank des Trainings: Zahlen über das Material, eine Seite der Wörter (auch
    // gefiltert und sortiert), das Modell ohne Gewichte, die Läufe, der Abgleich. Die Zeilen
    // hinter einem Verwechslungspaar hängen an einem Training; eigener Test unten.
    ["merkmalskonfiguration", []],
    ["trainingsdaten", [{ ausschluesse: [], herkuenfte: ["empGanz", "vwz"] }]],
    ["wortbestand", [{ suche: "", zustand: "", herkunft: "", mitStandard: false }, null, { ab: 0, anzahl: 50 }]],
    ["wortbestand", [{ suche: "e", zustand: "genutzt", herkunft: "vwz", mitStandard: true }, { spalte: "belege", richtung: "ab" }, { ab: 5, anzahl: 10 }]],
    ["laufhistorie", []],
    ["kategorieAbgleichVorschau", []],
  ];

  it.each(LESEND)("%s liefert über die Leitung dasselbe wie direkt", async (name, argumente) => {
    const token = await angemeldetesGeraet();
    const antwort = await aufruf(token, name, argumente);
    expect(antwort.status).toBe(200);
    const { ergebnis: ueberNetz, aenderung } = await umschlag(antwort);
    const direkt = await Reflect.apply(Reflect.get(dienste, name), undefined, argumente);
    expect(ueberNetz).toEqual(direkt);
    // Ein Lesen meldet keine Änderung.
    expect(aenderung).toBeNull();
    // Nicht leer: der Vergleich zweier leerer Ergebnisse bewiese nichts.
    if (["stammdaten", "kategorienliste", "analysekosten", "erkennungsprobe", "wortbestand", "merkmalskonfiguration"].includes(name)) expect(JSON.stringify(direkt).length).toBeGreaterThan(500);
  });

  it("ein Training über die Leitung, dann die Zeilen hinter seinem häufigsten Paar — dieselben wie direkt", async () => {
    const token = await angemeldetesGeraet();
    const { konfiguration } = await dienste.merkmalskonfiguration();
    const antwort = await aufruf(token, "modellTrainieren", [konfiguration]);
    expect(antwort.status).toBe(200);
    const training = (await ergebnis(antwort)) as Awaited<ReturnType<typeof dienste.modellTrainieren>>;
    const verwechslung = training.verwechslung;
    if (!verwechslung?.paare.length) throw new Error("Der Spielstand trägt kein Verwechslungspaar mehr.");
    const argumente = [verwechslung.laufId, verwechslung.paare[0], { ab: 0, anzahl: 10 }];
    const zeilen = await aufruf(token, "verwechslungszeilen", argumente);
    expect(zeilen.status).toBe(200);
    const ueberNetz = await ergebnis(zeilen);
    expect(ueberNetz).toEqual(await Reflect.apply(dienste.verwechslungszeilen, undefined, argumente));
    expect((ueberNetz as { treffer: number }).treffer).toBe(verwechslung.paare[0].anzahl);
    // Ein anderer Lauf: ein Fachfehler mit Code, kein leeres Ergebnis.
    const fremd = await aufruf(token, "verwechslungszeilen", ["anderer-lauf", verwechslung.paare[0], { ab: 0, anzahl: 10 }]);
    expect(fremd.status).toBe(422);
  });

  it("die Seiten der Oberfläche antworten über die Leitung wie im Prozess", async () => {
    const token = await angemeldetesGeraet();
    const konto = (await dienste.kontostand(null, heute)).konto!.id;
    const filter = { suche: "", art: "alle", waehrung: { code: "EUR", skala: 2 }, locale: "de-DE" };
    const seite = { ab: 0, anzahl: 10 };
    const lauf = (await dienste.kontolaeufe("konto-giro", seite)).zeilen[0].id;
    const aufrufe: [string, unknown[]][] = [
      ["uebersichtsstand", [heute]],
      ["kommtNoch", [seite, heute]],
      ["monatsplan", [heute]],
      ["kontostand", [null, heute]],
      ["kontomonat", [konto, heute.slice(0, 7), filter, seite, heute]],
      ["kontosuche", [konto, { ...filter, suche: "e" }, seite]],
      ["kontolaeufe", ["konto-giro", seite]],
      ["kontolauf", ["konto-giro", lauf, seite]],
      ["kontowochen", [konto, heute]],
      ["ausgabenmonat", [heute.slice(0, 7), heute]],
      ["ausgabenblatt", [null, heute.slice(0, 7), seite, heute]],
      ["ohneBudget", [heute.slice(0, 7), heute]],
      ["ohneBudgetBlatt", [null, heute.slice(0, 7), seite, heute]],
      ["ausgabenverlauf", ["jahre", heute]],
      ["geldausblick", [null, heute]],
      ["aufgaben", [seite, heute]],
      ["buchungsblatt", ["buchung-0001", heute]],
      ["budgetsstand", [heute]],
      ["budgetjahr", [Number(heute.slice(0, 4)), heute]],
      ["budgetdetails", [heute.slice(0, 7), heute]],
      ["budgetbedarf", [heute]],
      ["budgetliste", [heute]],
      ["budgetblatt", ["budget-lebensmittel", { ab: 0, anzahl: 5 }, heute]],
      ["budgetwahl", [heute]],
      ["budgetannahme", ["kat-schule-lernen", heute]],
      ["ruecklagenseite", [heute]],
      ["ruecklagenjahr", [Number(heute.slice(0, 4)), heute]],
      ["ruecklagenmonat", [heute.slice(0, 7), heute]],
      ["ruecklagendetails", [heute]],
      ["ruecklageblatt", ["rue-fall-reise", { ab: 0, anzahl: 5 }, heute]],
      ["ruecklagenformular", []],
      ["ruecklagengeschichte", []],
      ["zuordenbareBuchungen", ["rue-fall-teleskop", ""]],
      ["vorsorgeueberblick", [heute]],
      ["vorsorgedetails", [heute]],
      ["vermoegensstand", [heute]],
      ["vermoegensdetails", []],
      ["vermoegensverlauf", ["jahre", heute]],
      ["vermoegensblatt", ["vermoegenswert", "gegenstand-fahrzeug", heute]],
      ["vermoegenswahl", [null, heute]],
      ["depotblatt", ["depot-1", heute]],
      ["depotverlauf", ["depot-1", "jahre", heute]],
      ["vorsorgewahl", [heute]],
      ["vertragsstand", [heute]],
      ["vertragsjahr", [Number(heute.slice(0, 4)), heute]],
      ["vertragsmonat", [heute.slice(0, 7), heute]],
      ["vertragsuebersicht", [heute]],
      ["vertragsblatt", ["vertrag-miete", { ab: 0, anzahl: 5 }, heute]],
      ["vertragswahl", [heute]],
      ["vertragsregel", ["vertrag-miete"]],
      ["vertragsannahme", ["Steenbeck", null, heute]],
    ];
    for (const [name, argumente] of aufrufe) {
      const antwort = await aufruf(token, name, argumente);
      expect(antwort.status, name).toBe(200);
      const direkt = await (Reflect.apply(Reflect.get(dienste, name), undefined, argumente) as Promise<unknown>);
      expect(direkt, name).not.toBeNull();
      expect(await ergebnis(antwort), name).toEqual(direkt);
    }
  });

  it("ein schreibender Aufruf ist danach lesend sichtbar", async () => {
    const token = await angemeldetesGeraet();
    const vorher = (await ergebnis(await aufruf(token, "stammdaten"))) as Awaited<ReturnType<typeof dienste.stammdaten>>;
    expect(vorher.personen.map((p) => p.id)).not.toContain("person-ueber-leitung");

    const antwort = await aufruf(token, "personAnlegen", [{ name: "Ohlertine Brandt" }, "person-ueber-leitung"]);
    expect(antwort.status).toBe(200);
    const { ergebnis: angelegt, aenderung } = await umschlag(antwort);
    expect(angelegt).toMatchObject({ id: "person-ueber-leitung", name: "Ohlertine Brandt" });
    expect(aenderung).toEqual({ buchungen: [], konten: [], reichweite: null, bereiche: ["stammdaten"] });

    const nachher = (await ergebnis(await aufruf(token, "stammdaten"))) as Awaited<ReturnType<typeof dienste.stammdaten>>;
    expect(nachher.personen.map((p) => p.id)).toContain("person-ueber-leitung");
    // Und es steht wirklich im Bestand, nicht nur in einer Antwort.
    expect((await dienste.stammdaten()).personen.map((p) => p.id)).toContain("person-ueber-leitung");
  });

  /**
   * Die Änderungsmeldung (seit Leitung 11) ist über die Leitung dieselbe wie im Prozess: jeder
   * Fall läuft erst lokal (Meldung über `meldungZu`, wie die Tür sie liest), wird zurückgesetzt
   * und läuft dann über das Netz. Dieselbe Änderung, dieselbe Meldung — Buchungen, Konten,
   * Reichweite und Bereiche.
   */
  it.each([
    {
      fall: "Prüf-Marker (nur die Zeile)",
      name: "pruefmarkerSetzen",
      argumente: async (): Promise<unknown[]> => ["buchung-0001", true],
      zurueck: async (): Promise<void> => void (await dienste.pruefmarkerSetzen("buchung-0001", false)),
    },
    {
      fall: "Mehrere abhaken (nur die Zeilen)",
      name: "buchungenAbhaken",
      argumente: async (): Promise<unknown[]> => {
        for (const id of ["buchung-0001", "buchung-0002"]) await dienste.pruefmarkerSetzen(id, true);
        return [["buchung-0001", "buchung-0002"]];
      },
      zurueck: async (): Promise<void> => undefined,
    },
    {
      fall: "Kategorie zuordnen (Summen über Buchungen)",
      name: "kategorieSetzen",
      argumente: async (): Promise<unknown[]> => [["buchung-0002"], "kat-steuern"],
      zurueck: async (): Promise<void> => {
        await dienste.kategorieSetzen(["buchung-0002"], null);
      },
    },
    {
      fall: "Notiz ändern (nur die Zeile)",
      name: "buchungAendern",
      argumente: async (): Promise<unknown[]> => ["buchung-0002", { notiz: "Brunnmeier Probe" }],
      zurueck: async (): Promise<void> => dienste.buchungAendern("buchung-0002", { notiz: "" }),
    },
    {
      fall: "Betrag ändern (Saldo und Reihenfolge)",
      name: "buchungAendern",
      argumente: async (): Promise<unknown[]> => {
        // Auf einem Konto an der Bank steht der Betrag fest.
        await laufend.db.execute("DELETE FROM bankkonto_zuordnung");
        return ["buchung-0003", { betrag: (await buchung("buchung-0003")).betrag - 100 }];
      },
      zurueck: async (): Promise<void> => dienste.buchungAendern("buchung-0003", { betrag: (await buchung("buchung-0003")).betrag + 100 }),
    },
  ])("$fall: dieselbe Meldung über die Leitung wie im Prozess", async ({ name, argumente, zurueck }) => {
    const token = await angemeldetesGeraet();
    await dienste.pruefmarkerSetzen("buchung-0001", false);
    await dienste.buchungAendern("buchung-0002", { notiz: "" });

    const versprechen = Reflect.apply(Reflect.get(dienste, name), undefined, await argumente()) as Promise<unknown>;
    await versprechen;
    const lokal = await meldungZu(name, versprechen);
    await zurueck();

    const antwort = await aufruf(token, name, await argumente());
    expect(antwort.status).toBe(200);
    const { aenderung } = await umschlag(antwort);
    expect(lokal).not.toBeNull();
    expect(lokal!.reichweite).not.toBeNull();
    expect(aenderung).toEqual(lokal);
  });

  it("ein teurer Aufruf steht mit Dauer und Grösse im Protokoll, nie mit Argumenten oder Inhalt", async () => {
    // Unter der Vorgabe-Schwelle bleibt das Protokoll still (der Spielstand ist klein und schnell).
    const token = await angemeldetesGeraet();
    expect((await aufruf(token, "stammdaten")).status).toBe(200);
    expect(protokoll.filter((z) => z.startsWith("Aufruf "))).toEqual([]);

    // Mit Schwelle 0 steht jeder Aufruf da.
    await laufend.herunterfahren();
    aktuelleKonfig = { ...konfig(), leitung: { jetzt: () => uhr, maxKoerper: MAX_KOERPER_TEST, messschwelle: { ms: 0, bytes: 0 } } };
    laufend = await starten(aktuelleKonfig);
    const neu = await angemeldetesGeraet();
    expect((await aufruf(neu, "personAnlegen", [{ name: "Kesselmann Messprobe" }, "person-messprobe"])).status).toBe(200);
    const zeilen = protokoll.filter((z) => z.startsWith("Aufruf "));
    expect(zeilen).toHaveLength(1);
    expect(zeilen[0]).toMatch(/^Aufruf personAnlegen: \d+ ms gerechnet, davon \d+ ms gelesen, \d+ ms kodiert, \d+ kB$/);
    expect(protokoll.join("\n")).not.toMatch(/Kesselmann|person-messprobe/);
  });

  it("MM_MESSEN=alle: jede Anfrage mit Pfad, Status und Dauer, jeder Aufruf mit Grösse; nie Werte", async () => {
    const { konfigurationLesen } = await import("./start");
    const basis = { MM_SCHLUESSELDATEI: "/x" };
    expect(konfigurationLesen({ ...basis, MM_MESSEN: "alle" }).messen).toBe(true);
    expect(konfigurationLesen({ ...basis, MM_MESSEN: "1" }).messen).toBe(false);
    expect(konfigurationLesen(basis).messen).toBe(false);

    await laufend.herunterfahren();
    aktuelleKonfig = { ...konfig(), messen: true };
    laufend = await starten(aktuelleKonfig);
    const token = await angemeldetesGeraet();
    protokoll.length = 0;
    expect((await aufruf(token, "personAnlegen", [{ name: "Vibora Zeitprobe" }, "person-zeitprobe"])).status).toBe(200);
    expect(protokoll.some((z) => /^Aufruf personAnlegen: \d+ ms gerechnet, davon \d+ ms gelesen, \d+ ms kodiert, \d+ kB$/.test(z))).toBe(true);
    expect(protokoll.some((z) => /^Anfrage POST \/api\/aufruf\/personAnlegen: 200, \d+ ms$/.test(z))).toBe(true);
    expect(protokoll.join("\n")).not.toMatch(/Vibora|person-zeitprobe|Bearer|mm_geraet/);
  });

  it("Argumente mit Set, Map und undefined kommen an", async () => {
    const token = await angemeldetesGeraet();
    // Kein Aufruf nimmt heute ein Set oder eine Map; `stammdaten` übergeht, was es nicht kennt.
    // Es geht um die Kodierung: was der Server nicht lesen kann, ist eine 400.
    expect((await aufruf(token, "stammdaten", [new Set(["a", "b"]), new Map([["a", 1]]), undefined])).status).toBe(200);
  });

  it("ein Domänenfehler kommt als derselbe Fehler an (422, Code und Werte)", async () => {
    const token = await angemeldetesGeraet();
    const antwort = await aufruf(token, "personAnlegen", [{ name: "   " }]);
    expect(antwort.status).toBe(422);
    const { fehler } = JSON.parse(await antwort.text()) as { fehler: unknown };
    const fehlerObjekt = dekodieren(JSON.stringify(fehler));
    expect(fehlerObjekt).toBeInstanceOf(FachlicherFehler);
    // Derselbe, den der direkte Aufruf wirft.
    const direkt = await dienste.personAnlegen({ name: "   " }).catch((e: unknown) => e);
    expect(direkt).toBeInstanceOf(FachlicherFehler);
    expect((fehlerObjekt as FachlicherFehler).code).toBe((direkt as FachlicherFehler).code);
    expect((fehlerObjekt as FachlicherFehler).werte).toEqual((direkt as FachlicherFehler).werte);
  });

  it("ein Fehler im Programm kommt als allgemeiner Fehler, ohne Text aus dem Bestand und ohne Stacktrace", async () => {
    const token = await angemeldetesGeraet();
    // Eine Seite, die keine ist: der Use-Case scheitert irgendwo tief mit einem TypeError.
    const antwort = await aufruf(token, "kommtNoch", [null, "2026-12-06"]);
    expect(antwort.status).toBe(500);
    const text = await antwort.text();
    expect(text).toBe('{"fehler":{"$mm":"fehler"}}');
    const zurueck = dekodieren(JSON.stringify((JSON.parse(text) as { fehler: unknown }).fehler));
    expect(zurueck).toBeInstanceOf(Error);
    expect(zurueck).not.toBeInstanceOf(FachlicherFehler);
    // Der Text bleibt im Protokoll des Servers, aber ohne Stacktrace.
    expect(protokoll.some((z) => z.includes("Aufruf kommtNoch gescheitert"))).toBe(true);
    expect(protokoll.join("\n")).not.toMatch(/\n\s+at /);
  });
});

describe("Ablehnungen", () => {
  it("ohne Token, mit falschem, wartendem und widerrufenem Gerät: dieselbe 401, ohne Unterschied", async () => {
    const wartend = await senden("/api/anmelden", { koerper: JSON.stringify({ geraetename: "Wartend" }) });
    const wartendesToken = ((await wartend.json()) as { token: string }).token;
    const widerrufenesToken = await angemeldetesGeraet("Später widerrufen");
    const geraete = await auflisten(laufend.db, uhr);
    await widerrufen(laufend.db, geraete.find((g) => g.name === "Später widerrufen")!.id, uhr);

    const antworten: [number, string][] = [];
    for (const token of [null, "falsch-falsch-falsch-falsch-falsch", wartendesToken, widerrufenesToken]) {
      const a = await senden("/api/aufruf/einstellungen", { token, koerper: kodieren([]) });
      antworten.push([a.status, await a.text()]);
    }
    expect(antworten.map(([s]) => s)).toEqual([401, 401, 401, 401]);
    expect(new Set(antworten.map(([, t]) => t)).size).toBe(1);
    expect(antworten[0]![1]).not.toMatch(/Gerät|widerrufen|wartend/i);
  });

  it("ein Token, das nie angemeldet war, aber richtig geformt ist, bekommt 401", async () => {
    const a = await senden("/api/aufruf/einstellungen", { token: "A".repeat(43) });
    expect(a.status).toBe(401);
  });

  it("unbekannter Aufruf: 404, auch für Namen aus dem Prototyp", async () => {
    const token = await angemeldetesGeraet();
    for (const name of ["gibtEsNicht", "constructor", "__proto__", "toString", "..%2Fhealth"]) {
      const a = await aufruf(token, name);
      expect(a.status, name).toBe(404);
    }
  });

  it("ausgeschlossener Aufruf: 403 — und er läuft nicht", async () => {
    const token = await angemeldetesGeraet();
    for (const name of ["bankAbrufen", "abrufAdapterFuer", "zugangCodeZeigen", "konfigurationExport"]) {
      const a = await aufruf(token, name);
      expect(a.status, name).toBe(403);
    }
  });

  it("falsche oder fehlende Version: 426 mit beiden Versionen im Körper", async () => {
    const token = await angemeldetesGeraet();
    for (const version of ["99", "0", "abc", "-1", null]) {
      const a = await senden("/api/aufruf/einstellungen", { token, version, koerper: kodieren([]) });
      expect(a.status, String(version)).toBe(426);
      expect(await a.json()).toMatchObject({ leitung: LEITUNG_VERSION, angenommen: [LEITUNG_VERSION] });
    }
    // Und beim Anmelden ebenso.
    const b = await senden("/api/anmelden", { version: "99", koerper: JSON.stringify({ geraetename: "x" }) });
    expect(b.status).toBe(426);
  });

  it("jede ältere Version wird abgewiesen, und der Client liest daraus: die App ist zu alt", async () => {
    expect(LEITUNG_VERSION).toBe(14);
    const token = await angemeldetesGeraet();
    for (const alt of Array.from({ length: 13 }, (_, i) => String(i + 1))) {
      const a = await senden("/api/aufruf/stammdaten", { token, version: alt, koerper: kodieren([]) });
      expect(a.status, alt).toBe(426);
      const koerper = await a.text();
      expect(JSON.parse(koerper)).toMatchObject({ leitung: 14, angenommen: [14], erhalten: Number(alt) });
      expect(versionsfehler(koerper).art).toBe("appZuAlt");
    }
  });

  it("zu grosser Körper: 413, mit Content-Length und ohne (gestückelt)", async () => {
    const token = await angemeldetesGeraet();
    const gross = kodieren(["x".repeat(MAX_KOERPER_TEST + 10)]);
    const a = await senden("/api/aufruf/stammdaten", { token, koerper: gross });
    expect(a.status).toBe(413);

    // Ohne Content-Length: der Server zählt mit und bricht ab.
    const status = await new Promise<number>((erfuellt, abgelehnt) => {
      const r = request(
        url("/api/aufruf/stammdaten"),
        {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, [KOPF_LEITUNG]: String(LEITUNG_VERSION), "content-type": "application/json", "transfer-encoding": "chunked" },
        },
        (res) => {
          res.resume();
          erfuellt(res.statusCode ?? 0);
        },
      );
      // Der Server liest nicht weiter, sondern antwortet und schliesst; ein Client, der noch
      // schreibt, darf dabei auf einen Abbruch stossen — die Antwort kommt trotzdem an.
      r.on("error", abgelehnt);
      for (let i = 0; i < 5; i++) r.write("x".repeat(MAX_KOERPER_TEST / 2));
      r.end();
    });
    expect(status).toBe(413);
    // Der Server lebt weiter.
    expect((await fetch(url("/health"))).status).toBe(200);
  });

  it("GET und andere Methoden statt POST: 405", async () => {
    const token = await angemeldetesGeraet();
    for (const method of ["GET", "PUT", "DELETE", "HEAD"]) {
      const a = await senden("/api/aufruf/einstellungen", { token, method });
      expect(a.status, method).toBe(405);
      expect(a.headers.get("allow")).toBe("POST");
    }
    const b = await senden("/api/anmelden", { method: "GET" });
    expect(b.status).toBe(405);
  });

  it("falscher Inhaltstyp: 415; kaputtes JSON, keine Liste, unbekanntes Tag: 400", async () => {
    const token = await angemeldetesGeraet();
    expect((await senden("/api/aufruf/einstellungen", { token, typ: "text/plain" })).status).toBe(415);
    expect((await senden("/api/aufruf/einstellungen", { token, typ: null })).status).toBe(415);
    expect((await senden("/api/aufruf/einstellungen", { token, koerper: "{kaputt" })).status).toBe(400);
    expect((await senden("/api/aufruf/einstellungen", { token, koerper: '{"a":1}' })).status).toBe(400);
    expect((await senden("/api/aufruf/einstellungen", { token, koerper: '[{"$mm":"gibtEsNicht"}]' })).status).toBe(400);
  });

  const CORS_KOEPFE = (a: Response) => [...a.headers.keys()].filter((k) => k.startsWith("access-control"));

  it("CORS: nur eine fremde Herkunft bekommt keinen CORS-Kopf, auch die Antwort selbst bleibt unverändert", async () => {
    const token = await angemeldetesGeraet();
    const a = await fetch(url("/api/aufruf/einstellungen"), {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, [KOPF_LEITUNG]: String(LEITUNG_VERSION), "content-type": "application/json", origin: "https://fremd.example" },
      body: "[]",
    });
    expect(a.status).toBe(200);
    expect(CORS_KOEPFE(a)).toEqual([]);
  });

  it("CORS: die Herkünfte der Tauri-App bekommen genau ihre Herkunft zurück, nie *", async () => {
    const token = await angemeldetesGeraet();
    for (const origin of ["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"]) {
      const a = await fetch(url("/api/aufruf/einstellungen"), {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, [KOPF_LEITUNG]: String(LEITUNG_VERSION), "content-type": "application/json", origin },
        body: "[]",
      });
      expect(a.status, origin).toBe(200);
      expect(a.headers.get("access-control-allow-origin"), origin).toBe(origin);
      expect(a.headers.get("vary")).toBe("Origin");
    }
    // Auch eine Abweisung trägt den Kopf, sonst sähe die App nur „Netz" statt 401.
    const ohne = await fetch(url("/api/aufruf/einstellungen"), {
      method: "POST",
      headers: { [KOPF_LEITUNG]: String(LEITUNG_VERSION), "content-type": "application/json", origin: "tauri://localhost" },
      body: "[]",
    });
    expect(ohne.status).toBe(401);
    expect(ohne.headers.get("access-control-allow-origin")).toBe("tauri://localhost");
  });

  it("CORS: die Vorabfrage (OPTIONS) auf /api/* nennt Methode und Köpfe, ohne Token und ohne Körper", async () => {
    for (const pfad of ["/api/anmelden", "/api/aufruf/uebersichtsstand", "/api/irgendwas"]) {
      const a = await fetch(url(pfad), {
        method: "OPTIONS",
        headers: { origin: "tauri://localhost", "access-control-request-method": "POST", "access-control-request-headers": "authorization" },
      });
      expect(a.status, pfad).toBe(204);
      expect(a.headers.get("access-control-allow-origin")).toBe("tauri://localhost");
      expect(a.headers.get("access-control-allow-methods")).toBe("POST");
      const erlaubt = (a.headers.get("access-control-allow-headers") ?? "").split(",").map((k) => k.trim());
      expect(erlaubt).toEqual(["authorization", "content-type", KOPF_LEITUNG]);
    }
  });

  it("CORS: die Vorabfrage einer fremden Herkunft bekommt keinen CORS-Kopf; ausserhalb von /api gibt es keine", async () => {
    const fremd = await fetch(url("/api/aufruf/uebersichtsstand"), { method: "OPTIONS", headers: { origin: "https://fremd.example" } });
    expect(fremd.status).toBe(204);
    expect(CORS_KOEPFE(fremd)).toEqual([]);
    const health = await fetch(url("/health"), { headers: { origin: "tauri://localhost" } });
    expect(CORS_KOEPFE(health)).toEqual([]);
  });

  it("CORS: MM_HERKUNFT öffnet zusätzliche Herkünfte, und nur die", async () => {
    await laufend.herunterfahren();
    aktuelleKonfig = { ...konfig(), herkuenfte: ["http://localhost:1420"] };
    laufend = await starten(aktuelleKonfig);
    const mit = await fetch(url("/api/aufruf/uebersichtsstand"), { method: "OPTIONS", headers: { origin: "http://localhost:1420" } });
    expect(mit.headers.get("access-control-allow-origin")).toBe("http://localhost:1420");
    const andere = await fetch(url("/api/aufruf/uebersichtsstand"), { method: "OPTIONS", headers: { origin: "http://localhost:1421" } });
    expect(CORS_KOEPFE(andere)).toEqual([]);
    const tauri = await fetch(url("/api/aufruf/uebersichtsstand"), { method: "OPTIONS", headers: { origin: "tauri://localhost" } });
    expect(tauri.headers.get("access-control-allow-origin")).toBe("tauri://localhost");
  });

  it("MM_HERKUNFT wird aus der Umgebung gelesen", () => {
    const basis = { MM_SCHLUESSELDATEI: "/x" };
    expect(konfigurationLesen(basis).herkuenfte).toEqual([]);
    expect(konfigurationLesen({ ...basis, MM_HERKUNFT: "http://localhost:1420, http://a.example " }).herkuenfte).toEqual([
      "http://localhost:1420",
      "http://a.example",
    ]);
  });

  it("unbekannte Pfade unter /api: 404", async () => {
    expect((await senden("/api/irgendwas", { method: "POST" })).status).toBe(404);
    expect((await senden("/api/aufruf/", { method: "POST" })).status).toBe(404);
  });
});

describe("Anmeldung", () => {
  it("legt ein wartendes Gerät an: Token und kurzer Code, und das Token öffnet nichts, solange niemand freigibt", async () => {
    const a = await senden("/api/anmelden", { koerper: JSON.stringify({ geraetename: "Handy" }) });
    expect(a.status).toBe(201);
    const { token, freigabecode } = (await a.json()) as { token: string; freigabecode: string };
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(freigabecode).toMatch(/^[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$/);
    expect((await aufruf(token, "einstellungen")).status).toBe(401);

    await freigeben(laufend.db, freigabecode, uhr);
    expect((await aufruf(token, "einstellungen")).status).toBe(200);
  });

  it("speichert nur den Hash: im Bestand steht das Token nirgends", async () => {
    const a = await senden("/api/anmelden", { koerper: JSON.stringify({ geraetename: "Handy" }) });
    const { token } = (await a.json()) as { token: string };
    const zeilen = await laufend.db.select<Record<string, unknown>[]>("SELECT * FROM geraet");
    expect(JSON.stringify(zeilen)).not.toContain(token);
    expect(zeilen[0]!.token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("begrenzt die Wartenden, und alte verfallen", async () => {
    for (let i = 0; i < MAX_WARTENDE; i++) {
      expect((await senden("/api/anmelden", { koerper: JSON.stringify({ geraetename: `G${i}` }) })).status).toBe(201);
    }
    const zuViele = await senden("/api/anmelden", { koerper: JSON.stringify({ geraetename: "zu viel" }) });
    expect(zuViele.status).toBe(429);

    // Eine Stunde später sind die ersten verfallen, und es ist wieder Platz.
    uhr = new Date(uhr.getTime() + WARTEZEIT_MS + 1000);
    const neu = await senden("/api/anmelden", { koerper: JSON.stringify({ geraetename: "neu" }) });
    expect(neu.status).toBe(201);
    expect((await auflisten(laufend.db, uhr)).filter((g) => g.zustand === "wartend").map((g) => g.name)).toEqual(["neu"]);
  });

  it("ein verfallener Code lässt sich nicht mehr freigeben", async () => {
    const a = await senden("/api/anmelden", { koerper: JSON.stringify({ geraetename: "spät" }) });
    const { freigabecode } = (await a.json()) as { freigabecode: string };
    uhr = new Date(uhr.getTime() + WARTEZEIT_MS + 1000);
    await expect(freigeben(laufend.db, freigabecode, uhr)).rejects.toThrow("verfallen");
  });

  it("gleichzeitige Anmeldungen überschreiten die Grenze nicht", async () => {
    const antworten = await Promise.all(
      Array.from({ length: MAX_WARTENDE + 4 }, (_, i) => senden("/api/anmelden", { koerper: JSON.stringify({ geraetename: `P${i}` }) })),
    );
    const stati = antworten.map((a) => a.status);
    expect(stati.filter((s) => s === 201)).toHaveLength(MAX_WARTENDE);
    expect(stati.filter((s) => s === 429)).toHaveLength(4);
  });

  it("weist schlechte Namen ab: leer, zu lang, mit Steuerzeichen, kein Text", async () => {
    for (const name of ["", "   ", "x".repeat(61), "mit\u001b[31mEscape", 42, null]) {
      const a = await senden("/api/anmelden", { koerper: JSON.stringify({ geraetename: name }) });
      expect(a.status, JSON.stringify(name)).toBe(400);
    }
    expect((await senden("/api/anmelden", { koerper: "{kaputt" })).status).toBe(400);
    expect((await senden("/api/anmelden", { typ: "text/plain" })).status).toBe(415);
  });

  it("schreibt zuletzt_am fort, aber nicht bei jedem Aufruf", async () => {
    const token = await angemeldetesGeraet();
    expect((await auflisten(laufend.db, uhr))[0]!.zuletztAm).toBeNull();
    await aufruf(token, "einstellungen");
    expect((await auflisten(laufend.db, uhr))[0]!.zuletztAm).toBe(uhr.toISOString());
    const erste = uhr.toISOString();
    uhr = new Date(uhr.getTime() + 5000);
    await aufruf(token, "einstellungen");
    expect((await auflisten(laufend.db, uhr))[0]!.zuletztAm).toBe(erste);
    uhr = new Date(uhr.getTime() + 120_000);
    await aufruf(token, "einstellungen");
    expect((await auflisten(laufend.db, uhr))[0]!.zuletztAm).toBe(uhr.toISOString());
  });
});

describe("Gesundheit bleibt offen und ohne Zahlen aus dem Bestand", () => {
  it("/health braucht keine Anmeldung und meldet die Version der Leitung", async () => {
    const a = await fetch(url("/health"));
    expect(a.status).toBe(200);
    const koerper = (await a.json()) as Record<string, unknown>;
    expect(koerper.leitung).toBe(LEITUNG_VERSION);
    expect(Object.keys(koerper).sort()).toEqual(["erwartet", "leitung", "migration", "ok", "sicherungHeute", "version"]);
    // Ein Wahrheitswert, kein Pfad und kein Name.
    expect(typeof koerper.sicherungHeute).toBe("boolean");
  });
});

describe("Die Kommandozeile gibt frei und widerruft — neben dem laufenden Server", () => {
  const umgebung = () => ({ MM_SCHLUESSELDATEI: aktuelleKonfig.schluesselDatei, MM_DATEI: aktuelleKonfig.datei });
  async function befehl(...argumente: string[]) {
    const ausgabe: string[] = [];
    const code = await geraeteBefehl(argumente, { umgebung: umgebung(), ausgabe: (z) => void ausgabe.push(z), jetzt: () => uhr });
    return { code, ausgabe };
  }

  it("liste, freigeben (mit und ohne Strich, klein geschrieben), widerrufen (mit Anfang der Kennung)", async () => {
    const a = await senden("/api/anmelden", { koerper: JSON.stringify({ geraetename: "Küchen-Tablet" }) });
    const { token, freigabecode } = (await a.json()) as { token: string; freigabecode: string };

    const liste1 = await befehl("liste");
    expect(liste1.code).toBe(0);
    expect(liste1.ausgabe.join("\n")).toContain("wartend");
    expect(liste1.ausgabe.join("\n")).toContain("Küchen-Tablet");
    // Der Code gehört dem Gerät: die Liste zeigt ihn nicht.
    expect(liste1.ausgabe.join("\n")).not.toContain(freigabecode);
    expect(liste1.ausgabe.join("\n")).not.toContain(token);

    const falsch = await befehl("freigeben", "ZZZ-ZZZ");
    expect(falsch.code).toBe(1);

    const frei = await befehl("freigeben", freigabecode.replace("-", "").toLowerCase());
    expect(frei.code).toBe(0);
    expect(frei.ausgabe.join("\n")).toContain("Küchen-Tablet");
    expect((await aufruf(token, "einstellungen")).status).toBe(200);
    // Ein zweites Mal geht nicht: der Code ist mit der Freigabe verbraucht.
    expect((await befehl("freigeben", freigabecode)).code).toBe(1);

    const id = (await auflisten(laufend.db, uhr))[0]!.id;
    const weg = await befehl("widerrufen", id.slice(0, 8));
    expect(weg.code).toBe(0);
    expect((await aufruf(token, "einstellungen")).status).toBe(401);
    expect((await befehl("liste")).ausgabe.join("\n")).toContain("widerrufen");
    expect((await befehl("widerrufen", id.slice(0, 8))).code).toBe(1);
  });

  it("verlangt Argumente, eine lange genug Kennung und eine vorhandene Datei", async () => {
    expect((await befehl()).code).toBe(2);
    expect((await befehl("freigeben")).code).toBe(2);
    expect((await befehl("unfug")).code).toBe(2);
    expect((await befehl("widerrufen", "ab")).code).toBe(1);

    const ausgabe: string[] = [];
    const code = await geraeteBefehl(["liste"], {
      umgebung: { ...umgebung(), MM_DATEI: join(ordner, "gibt-es-nicht.db") },
      ausgabe: (z) => void ausgabe.push(z),
    });
    expect(code).toBe(1);
    expect(ausgabe.join("\n")).toContain("gibt es nicht");
  });
});

describe("Protokoll", () => {
  it("enthält weder ein Token noch einen Freigabecode noch Argumente", async () => {
    const a = await senden("/api/anmelden", { koerper: JSON.stringify({ geraetename: "Protokollprobe" }) });
    const { token, freigabecode } = (await a.json()) as { token: string; freigabecode: string };
    await freigeben(laufend.db, freigabecode, uhr);
    await aufruf(token, "einstellungen");
    await aufruf(token, "personAnlegen", [{ name: "   " }]);
    await aufruf(token, "personAnlegen", [{ name: "Geheimnamen-Zeile" }, "geheime-id-123"]);
    await senden("/api/aufruf/einstellungen", { token: "F".repeat(43) });
    await befehl2(["liste"]);

    const alles = protokoll.join("\n");
    expect(alles).not.toContain(token);
    expect(alles).not.toContain(freigabecode);
    expect(alles).not.toContain(freigabecode.replace("-", ""));
    expect(alles).not.toContain("Geheimnamen-Zeile");
    expect(alles).not.toContain("geheime-id-123");
    expect(alles).not.toContain(TESTCODE.slice(0, 9));
    // Dass das Gerät wartet, darf dastehen — mit Namen.
    expect(alles).toContain("Protokollprobe");
  });

  async function befehl2(argumente: string[]) {
    return geraeteBefehl(argumente, {
      umgebung: { MM_SCHLUESSELDATEI: aktuelleKonfig.schluesselDatei, MM_DATEI: aktuelleKonfig.datei },
      ausgabe: (z) => void protokoll.push(z),
      jetzt: () => uhr,
    });
  }
});

describe("Funktionen der Geräteverwaltung", () => {
  it("anmelden/freigeben/widerrufen direkt: ein widerrufenes wartendes Gerät lässt sich nicht mehr freigeben", async () => {
    const { freigabecode } = await anmelden(laufend.db, "Direkt", uhr);
    const [zeile] = await auflisten(laufend.db, uhr);
    await widerrufen(laufend.db, zeile!.id, uhr);
    await expect(freigeben(laufend.db, freigabecode, uhr)).rejects.toThrow("Kein wartendes Gerät");
  });
});
