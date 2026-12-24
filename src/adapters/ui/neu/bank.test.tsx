/** @vitest-environment jsdom */
// Bank verbinden, abrufen und prüfen in der neuen Oberfläche: von der Maske bis in die
// Datenbank, gegen die Probebank (`adapters/fints/probebank.ts`). Es geht nichts hinaus.
//
// Im Server-Betrieb beantwortet eine Attrappe die Leitung; die Aufträge spielt der Test. Der
// echte Weg über HTTP steht in `server/abruf.test.ts` und `server/abrufclient.test.ts`.

import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell, adapter: null as unknown, nummer: true };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));
vi.mock("../../fints", () => ({
  fintsAbruf: { id: "probe", name: "Probe", anmelden: (...a: unknown[]) => (halter.adapter as { anmelden: (...a: unknown[]) => unknown }).anmelden(...a) },
  get fintsEinsatzbereit() {
    return halter.nummer;
  },
}));

import { FachlicherFehler, type TanFrager } from "../../../application";
import i18n from "../../../i18n/i18n";
import { auswahlWaehlen, frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { imUmschlag } from "../../../testwerkzeug/leitungsattrappe";
import { seedEinspielen } from "../../../testwerkzeug/seedDaten";
import * as dienste from "../../dienste";
import { betriebSetzen } from "../../dienstzugang";
import { PROBE_TAN, PROBEBANK_BLZ, PROBEBANK_URL, probebank } from "../../fints/probebank";
import { dekodieren, fehlerKodieren, kodieren } from "../../leitung/kodierung";
import { gehe } from "./bausteine/verlauf";
import { type Bankfrage, useBankfrage } from "./fints/Bankfrage";
import { NeueOberflaeche } from "./NeueOberflaeche";

const GETIPPT = "probe-pin-77";
const t = (k: string, w: Record<string, unknown> = {}) => String(i18n.t(k, w));
const b = (k: string, w: Record<string, unknown> = {}) => t(`neu.bank.${k}`, w);
const blatt = async (titel: string) => within(await screen.findByRole("dialog", { name: titel }));
const alterScreen = vi.fn();
/** Jeder Text, der in der Datenbank steht. Zahlen nicht: ein Kontostand sieht der TAN der Probebank zufällig gleich. */
const bestand = () =>
  db.exec("SELECT name FROM sqlite_master WHERE type = 'table'")[0].values.flatMap(([n]) => (db.exec(`SELECT * FROM ${n}`)[0]?.values ?? []).flat().filter((x) => typeof x === "string")).join("\n");
const wert = (sql: string) => db.exec(sql)[0]?.values[0]?.[0];

let db: Database;

beforeAll(sqlLaden);
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 5, 15, 12) });
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  halter.adapter = probebank({ decoupledMs: 400 });
  halter.nummer = true;
  alterScreen.mockClear();
  // Die Bankenliste liegt als Datei neben der App; hier eine erfundene.
  vi.spyOn(globalThis, "fetch").mockImplementation(async (eingabe) => {
    if (String(eingabe) !== "/bankenliste.json") throw new Error(`Unerwarteter Weg nach draussen: ${String(eingabe)}`);
    return new Response(JSON.stringify({ banken: [{ blz: PROBEBANK_BLZ, name: "Probebank", ort: "Musterstadt", url: PROBEBANK_URL, version: "FinTS V3.0" }] }));
  });
  act(() => gehe({ bereich: "uebersicht" }));
  await new Promise((r) => setTimeout(r, 20));
});
afterEach(() => {
  vi.useRealTimers();
  betriebSetzen({ art: "lokal" });
  vi.restoreAllMocks();
});

function oeffnen(bereich: Parameters<typeof gehe>[0]["bereich"], angabe?: string) {
  act(() => gehe({ bereich, angabe }));
  rendere(<NeueOberflaeche sperren={() => {}} onAlterScreen={alterScreen} />);
  return userEvent.setup();
}

async function anmeldenBei(u: ReturnType<typeof userEvent.setup>) {
  const s = await blatt(b("anlegen"));
  await u.type(await s.findByRole("combobox", { name: b("bank") }), "Probeb");
  await u.click(await screen.findByRole("option", { name: /Probebank/ }));
  await u.type(s.getByRole("textbox", { name: b("benutzer") }), "probe-name");
  const pin = s.getByLabelText(b("pin"));
  expect(pin).toHaveAttribute("type", "password");
  expect(pin).toHaveAttribute("autocomplete", "off");
  await u.type(pin, GETIPPT);
  await u.click(s.getByRole("button", { name: b("anmelden") }));
}

async function tanEingeben(u: ReturnType<typeof userEvent.setup>, tan: string) {
  const s = await blatt(b("fragt"));
  await u.type(await s.findByRole("textbox", { name: b("tan") }), tan);
  await u.click(s.getByRole("button", { name: b("bestaetigen") }));
}

describe("Ein neuer Nutzer", () => {
  it("kommt von der leeren Übersicht über die Bank bis zu seinen Buchungen", async () => {
    const u = oeffnen("uebersicht");
    await u.click(await screen.findByRole("button", { name: t("neu.konten.leerKnopf") }));
    await u.click((await blatt(t("neu.konto.neu"))).getByRole("button", { name: new RegExp(`^${t("neu.konto.vonBank")}`) }));
    await anmeldenBei(u);
    // Die Freigabe in der Banking-App: angezeigt, und von selbst wieder weg.
    expect(await screen.findByText(b("freigeben"))).toBeInTheDocument();

    const konten = await blatt(b("kontenDerBank"));
    await waitFor(() => expect(screen.queryByText(b("freigeben"))).toBeNull());
    // Ohne Antwort, wofür das Konto da ist, wird nichts angelegt.
    await u.click(await konten.findByRole("button", { name: b("uebernehmen") }));
    expect(await konten.findByText(b("wofuerFehlt", { name: "Probekonto A" }))).toBeInTheDocument();
    expect(wert("SELECT COUNT(*) FROM zahlungskonto")).toBe(0);

    await u.click(konten.getAllByRole("combobox", { name: t("neu.konto.wofuer") })[0]);
    await u.click(await screen.findByRole("option", { name: t("neu.konto.wofuerWahl.ruecklage") }));
    await auswahlWaehlen(u, b("wasTun", { name: "Probekonto B" }), b("nichtUebernehmen"));
    await u.click(konten.getByRole("button", { name: b("uebernehmen") }));

    // Die PIN ist noch da, niemand fragt ein zweites Mal.
    const abruf = await blatt(b("abrufen"));
    expect(abruf.queryByLabelText(b("pin"))).toBeNull();
    await u.click(await abruf.findByRole("button", { name: b("jetztAbrufen") }));
    await tanEingeben(u, PROBE_TAN);
    await u.click(await abruf.findByRole("button", { name: t("neu.ansehen") }, { timeout: 5000 }));

    expect(await screen.findByRole("heading", { name: t("neu.bereich.aufgaben") })).toBeInTheDocument();
    expect((await screen.findAllByText("Vibora Handel")).length).toBeGreaterThan(0);
    expect(db.exec("SELECT bezeichnung, klasse, kontostand FROM zahlungskonto")[0].values).toEqual([["Probekonto A", "ruecklage", 0]]);
    expect(Number(wert("SELECT COUNT(*) FROM ist_buchung"))).toBeGreaterThan(0);
    expect(alterScreen).not.toHaveBeenCalled();
    // Weder PIN noch TAN stehen irgendwo.
    expect(bestand()).not.toContain(GETIPPT);
    expect(bestand()).not.toContain(PROBE_TAN);
    expect(document.body.innerHTML).not.toContain(GETIPPT);
  }, 30_000);

  it("eine Bank, die sich nicht in der Liste findet: ohne Adresse geht es nicht weiter, und unverschlüsselt auch nicht", async () => {
    const u = oeffnen("konten");
    await u.click(await screen.findByRole("button", { name: t("neu.konten.leerKnopf") }));
    await u.click((await blatt(t("neu.konto.neu"))).getByRole("button", { name: new RegExp(`^${t("neu.konto.vonBank")}`) }));
    const s = await blatt(b("anlegen"));
    await u.type(await s.findByRole("textbox", { name: b("benutzer") }), "probe-name");
    await u.type(s.getByLabelText(b("pin")), GETIPPT);
    await u.click(s.getByRole("button", { name: b("anmelden") }));
    expect(await s.findByText(b("bankFehlt"))).toBeInTheDocument();
    await u.click(s.getByRole("button", { name: new RegExp(b("bankSelbst").replace("?", "\\?")) }));
    await u.type(await s.findByRole("textbox", { name: b("blz") }), "99999901");
    await u.type(s.getByRole("textbox", { name: b("adresse") }), "http://probebank.invalid/fints");
    await u.click(s.getByRole("button", { name: b("anmelden") }));
    expect(await s.findByText(b("bankFehlt"))).toBeInTheDocument();
    expect(wert("SELECT COUNT(*) FROM bankzugang")).toBe(0);
  });
});

/** Der Spielstand; sein Bankzugang wird mit der Probebank verbunden. */
function mitSpielstand() {
  seedEinspielen(db, new Date(2026, 5, 15));
}

describe("Abrufen", () => {
  it("eine falsche TAN: der Satz steht am Konto, ohne TAN und ohne PIN darin", async () => {
    mitSpielstand();
    db.run("DELETE FROM bankkonto_zuordnung");
    db.run("INSERT INTO bankkonto_zuordnung (zugang_id, schluessel, zahlungskonto_id) VALUES ('zugang-giro', '1000001|', 'konto-giro')");
    halter.adapter = geschwaetzig();
    const u = oeffnen("konten", "konto-giro");
    await u.click(await screen.findByRole("button", { name: b("abrufen") }));
    const s = await blatt(b("abrufen"));
    await u.type(await s.findByLabelText(b("pin")), GETIPPT);
    await u.click(s.getByRole("button", { name: b("jetztAbrufen") }));
    await tanEingeben(u, "987654");
    expect(await s.findByText(b("nichtAlles"), undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(s.getByText(/\*\*\*.*\*\*\*/)).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain("987654");
    expect(document.body.innerHTML).not.toContain(GETIPPT);
  });

  it("eine abgelehnte Anmeldung: die Maske bleibt stehen, geschwärzt, und fragt die PIN weiter", async () => {
    mitSpielstand();
    halter.adapter = { anmelden: async (_z: unknown, pin: string) => Promise.reject(new Error(`9942 PIN ${pin} ungültig`)) };
    const u = oeffnen("konten", "konto-giro");
    await u.click(await screen.findByRole("button", { name: b("abrufen") }));
    const s = await blatt(b("abrufen"));
    await u.type(await s.findByLabelText(b("pin")), GETIPPT);
    await u.click(s.getByRole("button", { name: b("jetztAbrufen") }));
    expect(await s.findByText("9942 PIN *** ungültig")).toBeInTheDocument();
    expect(s.getByLabelText(b("pin"))).toBeInTheDocument();
  });

  it("der Zeitraum: seit dem letzten Abruf vorbelegt, ein eigener muss eine Zahl sein, und was die Bank nicht hergibt, steht da", async () => {
    mitSpielstand();
    db.run("UPDATE bankzugang SET profil = ? WHERE id = 'zugang-giro'", [JSON.stringify({ tanVerfahren: [], vorfaelle: [{ segment: "HKKAZ", version: 7, speicherzeitraumTage: 90 }], kontoVorfaelle: {} })]);
    db.run("DELETE FROM bankkonto_zuordnung WHERE zahlungskonto_id <> 'konto-giro'");
    const gefragt = vi.fn();
    halter.adapter = {
      anmelden: async () => {
        const sitzung = await probebank({ ohneRueckfrage: true }).anmelden({} as never, "x", async () => undefined);
        return Object.assign(Object.create(sitzung as object), { konten: [{ ...sitzung.konten[0], schluessel: String(wert("SELECT schluessel FROM bankkonto_zuordnung WHERE zahlungskonto_id = 'konto-giro'")) }], umsaetze: async (_k: unknown, von: string, bis: string) => (gefragt(von, bis), { ergebnis: { quelle: "fints", umsaetze: [], warnungen: [] }, format: "MT940", hinweise: [], auszugsSalden: [], vormerkungen: [] }) });
      },
    };
    const u = oeffnen("konten", "konto-giro");
    await u.click(await screen.findByRole("button", { name: b("abrufen") }));
    const s = await blatt(b("abrufen"));
    await u.type(await s.findByLabelText(b("pin")), GETIPPT);
    await u.click(s.getByRole("button", { name: new RegExp(t("neu.aendern")) }));
    await auswahlWaehlen(u, b("zeitraum"), b("eigener"));
    await u.click(s.getByRole("button", { name: b("jetztAbrufen") }));
    expect(gefragt).not.toHaveBeenCalled();
    await u.type(s.getByRole("textbox", { name: b("wieVieleTage") }), "200");
    expect(await s.findByText(b("nurSoWeit", { count: 90 }))).toBeInTheDocument();
    await u.click(s.getByRole("button", { name: b("jetztAbrufen") }));
    await waitFor(() => expect(gefragt).toHaveBeenCalled());
    expect(await s.findByText(b("nichtsNeues"))).toBeInTheDocument();
  });

  it("ohne Produktnummer steht statt der Maske, warum es nicht geht", async () => {
    mitSpielstand();
    halter.nummer = false;
    const u = oeffnen("konten", "konto-giro");
    await u.click(await screen.findByRole("button", { name: b("abrufen") }));
    const s = await blatt(b("abrufen"));
    expect(await s.findByText(b("ohneNummer"))).toBeInTheDocument();
    expect(s.queryByLabelText(b("pin"))).toBeNull();
  });
});

/** Eine Bank, die in ihrer Absage wiederholt, was man ihr schickte. */
function geschwaetzig() {
  const echt = probebank({ ohneRueckfrage: true });
  return {
    anmelden: async (z: never, pin: string, fragen: TanFrager) => {
      const s = await echt.anmelden(z, pin, fragen);
      return Object.assign(Object.create(s as object), {
        umsaetze: async () => {
          const tan = await fragen({ text: "Probe", decoupled: false });
          throw new Error(`TAN ${tan} zu PIN ${pin} abgelehnt`);
        },
      });
    },
  };
}

describe("Die Rückfrage der Bank", () => {
  it("wer das Blatt schliesst, beantwortet sie als abgebrochen, und jede spätere auch", async () => {
    let bank!: Bankfrage;
    function Probe() {
      bank = useBankfrage();
      return null;
    }
    const { unmount } = render(<Probe />);
    let fragen!: TanFrager;
    let erste!: Promise<string | undefined>;
    act(() => {
      void bank.fuehren(GETIPPT, async (f) => {
        fragen = f;
        erste = f({ text: "Probe", decoupled: false });
        await erste;
      });
    });
    await waitFor(() => expect(bank.frage).not.toBeNull());
    unmount();
    await expect(erste).resolves.toBeUndefined();
    await expect(fragen({ text: "Noch einmal", decoupled: false })).resolves.toBeUndefined();
  });
});

describe("Bankzugang in den Einstellungen", () => {
  async function zugang() {
    mitSpielstand();
    const u = oeffnen("einstellungen");
    await u.click(await screen.findByRole("tab", { name: t("neu.seite.daten") }));
    await u.click(await screen.findByRole("button", { name: /^Hausbank/ }));
    return { u, s: await blatt("Hausbank") };
  }

  it("prüfen: zeigt, was die Bank meldet, und verbindet ein weiteres Konto mit einem vorhandenen", async () => {
    const { u, s } = await zugang();
    await u.click(s.getByRole("button", { name: new RegExp(`^${t("neu.einstellungen.pruefen")}`) }));
    const p = await blatt(b("pruefen"));
    await u.type(await p.findByLabelText(b("pin")), GETIPPT);
    await u.click(p.getByRole("button", { name: b("pruefenKnopf") }));
    expect(await p.findByText(b("anmeldungGeht"), undefined, { timeout: 5000 })).toBeInTheDocument();
    await auswahlWaehlen(u, b("wasTun", { name: "Probekonto A" }), b("istMein", { name: "Haushaltskasse" }));
    await auswahlWaehlen(u, b("wasTun", { name: "Probekonto B" }), b("nichtUebernehmen"));
    const vorher = wert("SELECT COUNT(*) FROM zahlungskonto");
    await u.click(p.getByRole("button", { name: b("uebernehmen") }));
    await waitFor(() => expect(wert("SELECT zahlungskonto_id FROM bankkonto_zuordnung WHERE schluessel = '1000001|'")).toBe("konto-bar"));
    expect(wert("SELECT COUNT(*) FROM zahlungskonto")).toBe(vorher);
    expect(await p.findByText(b("verbundenMit", { name: "Haushaltskasse" }))).toBeInTheDocument();
    expect(bestand()).not.toContain(GETIPPT);
  });

  it("ein Konto von der Bank lösen und sein Format festlegen: der Stand des Abrufs bleibt", async () => {
    const { u, s } = await zugang();
    const [schluessel, bis] = db.exec("SELECT schluessel, letzter_abruf_bis FROM bankkonto_zuordnung WHERE zugang_id = 'zugang-giro' AND zahlungskonto_id = 'konto-giro'")[0].values[0];
    await u.click(await s.findByRole("button", { name: /^Girokonto/ }));
    const v = await blatt("Girokonto");
    await u.click(v.getByRole("button", { name: new RegExp(b("fehlersuche").replace("?", "\\?")) }));
    await auswahlWaehlen(u, b("format"), b("formatNur", { format: "MT940" }));
    await u.click(v.getByRole("button", { name: t("neu.speichern") }));
    await waitFor(() => expect(db.exec("SELECT format_wahl, letzter_abruf_bis FROM bankkonto_zuordnung WHERE schluessel = ?", [schluessel])[0].values[0]).toEqual(["MT940", bis]));

    await u.click(await s.findByRole("button", { name: /^Girokonto/ }));
    await u.click((await blatt("Girokonto")).getByRole("button", { name: b("loesen") }));
    await u.click((await blatt(b("loesenTitel", { name: "Girokonto" }))).getByRole("button", { name: b("loesen") }));
    await waitFor(() => expect(wert("SELECT COUNT(*) FROM bankkonto_zuordnung WHERE zahlungskonto_id = 'konto-giro'")).toBe(0));
    expect(wert("SELECT COUNT(*) FROM zahlungskonto WHERE id = 'konto-giro'")).toBe(1);
  });
});

describe("Mit dem Server", () => {
  /** Beantwortet die Leitung aus der Testdatenbank und die Aufträge mit `auftrag`. */
  function server(auftrag: (pfad: string, koerper: Record<string, unknown>) => Response | null) {
    betriebSetzen({ art: "server", adresse: "http://127.0.0.1:3999", token: "S".repeat(43) });
    const vorher = vi.mocked(globalThis.fetch).getMockImplementation()!;
    vi.mocked(globalThis.fetch).mockImplementation(async (eingabe, init) => {
      if (String(eingabe).startsWith("/")) return vorher(eingabe, init);
      const pfad = new URL(String(eingabe)).pathname;
      const koerper = dekodieren(String(init?.body ?? "[]"));
      if (pfad.startsWith("/api/aufruf/")) {
        const name = decodeURIComponent(pfad.replace("/api/aufruf/", ""));
        return imUmschlag(name, Reflect.get(dienste, name) as (...a: never[]) => unknown, koerper as unknown[]);
      }
      return auftrag(pfad, koerper as Record<string, unknown>) ?? new Response("{}", { status: 404 });
    });
  }

  it("„Freigabe nötig“ steht in der Übersicht und führt zum Abruf bei dieser Bank, ohne PIN", async () => {
    mitSpielstand();
    db.run("INSERT INTO server_zeitplan_zugang (zugang_id, lauf_am, ergebnis, freigabe_seit) VALUES ('zugang-giro', '2026-06-14T04:00:00Z', 'freigabeNoetig', '2026-06-14T04:00:00Z')");
    const starts: unknown[] = [];
    let tan: unknown;
    const ok = (w: unknown) => new Response(kodieren(w));
    server((pfad, koerper) => {
      const stand = { art: "abruf", zugangId: "zugang-giro", gestartetVon: "Probe" };
      if (pfad === "/api/abruf/starten") return starts.push(koerper), ok({ auftrag: "a1" });
      if (pfad === "/api/abruf/tan") return (tan = koerper.tan), ok({});
      if (pfad !== "/api/abruf/stand") return null;
      return tan === undefined
        ? ok({ ...stand, zustand: "tanNoetig", frage: { id: "f1", text: "Probefrage", decoupled: false } })
        : ok({ ...stand, zustand: "fertig", ergebnis: { konten: [{ zahlungskontoId: "konto-giro", bezeichnung: "Girokonto", von: "2026-06-01", bis: "2026-06-15", ergebnis: { neu: 2 } }], depots: [] } });
    });
    const u = oeffnen("uebersicht");
    await u.click(await screen.findByRole("button", { name: new RegExp(b("jetztAbrufen")) }));
    const s = await blatt(b("abrufen"));
    expect(await s.findByText(b("pinServer"))).toBeInTheDocument();
    await u.click(s.getByRole("button", { name: b("jetztAbrufen") }));
    await tanEingeben(u, "424242");
    expect(await s.findByText(b("neue", { count: 2 }), undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(starts).toEqual([{ art: "abruf", zugangId: "zugang-giro", heute: "2026-06-15" }]);
    expect(tan).toBe("424242");
  }, 20_000);

  it("scheitert die erste Anmeldung, bleibt am Server kein halber Zugang liegen", async () => {
    server((pfad) => (pfad === "/api/abruf/starten" ? new Response(`{"fehler":${fehlerKodieren(new FachlicherFehler("server.abruf.fehlgeschlagen"))}}`, { status: 422 }) : null));
    const u = oeffnen("konten");
    await u.click(await screen.findByRole("button", { name: t("neu.konten.leerKnopf") }));
    await u.click((await blatt(t("neu.konto.neu"))).getByRole("button", { name: new RegExp(`^${t("neu.konto.vonBank")}`) }));
    await anmeldenBei(u);
    expect(await screen.findByText(t("fehler.server.abruf.fehlgeschlagen"))).toBeInTheDocument();
    expect(wert("SELECT COUNT(*) FROM bankzugang")).toBe(0);
  });
});
