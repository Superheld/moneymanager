/** @vitest-environment jsdom */
// Mit dem Server verbinden, ihn verwalten, einen Agenten anlegen: was die Oberfläche SCHICKT, zeigt
// und danach nicht mehr hält. `fetch` ist gefälscht, die lokale Datenbank ist echt (sql.js); der
// Weg gegen einen echten Server steht in `server/`. Alle Werte sind erfunden.

import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../../persistence/db", () => ({ getDb: async () => halter.lesen() }));
const neuladen = vi.hoisted(() => vi.fn());
vi.mock("../../bausteine/neuladen", () => ({ oberflaecheNeuLaden: neuladen }));

import { STANDARD_EINSTELLUNGEN } from "../../../../application";
import i18n from "../../../../i18n/i18n";
import { frischeDb, pluginApi, rendere, sqlLaden } from "../../../../testwerkzeug/harness";
import { aufrufantwort } from "../../../../testwerkzeug/leitungsattrappe";
import { betriebSetzen } from "../../../dienstzugang";
import { sqliteEinstellungenRepository } from "../../../persistence/sqliteEinstellungenRepository";
import { EinstellungenAgent } from "./EinstellungenAgent";
import { Server } from "./Server";

const e = (k: string, w: Record<string, unknown> = {}) => String(i18n.t(`neu.einstellungen.${k}`, w));
const alt = (k: string, w: Record<string, unknown> = {}) => String(i18n.t(k, w));
const zeile = (name: string) => ({ name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) });
const blatt = async (titel: string) => within(await screen.findByRole("dialog", { name: titel }));

const ADRESSE = "https://pi.beispiel.ts.net";
const TOKEN = "K".repeat(43);
const PASSWORT = "richtiges-passwort"; // privacy-ok

let db: Database;
beforeAll(sqlLaden);
beforeEach(() => {
  // Wie in der ausgelieferten App; der Entwicklungs-Build hat seinen eigenen Fall.
  vi.stubEnv("DEV", false);
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  neuladen.mockClear();
});
afterEach(async () => {
  // Laufende Aufrufe zu Ende kommen lassen, bevor `fetch` zurückgesetzt wird.
  await new Promise((r) => setTimeout(r, 30));
  // Nichts davon darf im Browser-Speicher liegen, nach keinem Fall.
  expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
  vi.unstubAllEnvs();
  betriebSetzen({ art: "lokal" });
  vi.restoreAllMocks();
});

describe("Verbinden", () => {
  function server(frei: () => boolean) {
    return vi.spyOn(globalThis, "fetch").mockImplementation(async (eingabe) =>
      String(eingabe).endsWith("/api/anmelden")
        ? new Response(JSON.stringify({ token: TOKEN, freigabecode: "ABC-DEF", wartezeitMinuten: 60 }), { status: 201 })
        : frei()
          ? aufrufantwort(null)
          : new Response('{"fehler":"nicht angemeldet"}', { status: 401 }),
    );
  }
  async function oeffnen(adresse: string) {
    const u = userEvent.setup();
    rendere(<Server onSchliessen={() => {}} />);
    const b = await blatt(e("serverVerbinden"));
    await u.type(await b.findByLabelText(e("anschluss.adresse")), adresse);
    await u.click(b.getByRole("button", { name: e("anschluss.verbinden") }));
    return { u, b };
  }

  it.each([
    ["eine fremde Adresse", "https://example.org", false, "nichtErlaubt"],
    ["im Entwicklungs-Build auch das Tailnet", ADRESSE, true, "entwicklung"],
  ])("lehnt %s ab, bevor etwas das Netz berührt", async (_name, adresse, dev, grund) => {
    vi.stubEnv("DEV", dev);
    const netz = server(() => true);
    const { b } = await oeffnen(adresse);
    expect(await b.findByRole("alert")).toHaveTextContent(alt(`server.adresseAbgelehnt.${grund}`));
    expect(netz).not.toHaveBeenCalled();
    expect(await sqliteEinstellungenRepository.lesen()).not.toHaveProperty("server.token");
  });

  it("der Weg: verbinden, Code, Freigabe prüfen, einschalten, trennen", async () => {
    let frei = false;
    const netz = server(() => frei);
    const { u, b } = await oeffnen(ADRESSE);
    expect(await b.findByTestId("freigabecode")).toHaveTextContent("ABC-DEF");
    expect(b.getByTestId("freigabebefehl")).toHaveTextContent("docker exec <container> node server.mjs geraete freigeben ABC-DEF");
    expect(JSON.parse(String((netz.mock.calls[0][1] as RequestInit).body))).toEqual({ geraetename: e("anschluss.geraetVorgabe") });
    expect(await sqliteEinstellungenRepository.lesen()).toMatchObject({ "server.token": TOKEN, "server.adresse": ADRESSE });
    expect(document.body.textContent).not.toContain(TOKEN);
    // Von selbst fragt niemand nach.
    expect(netz).toHaveBeenCalledTimes(1);

    await u.click(b.getByRole("button", { name: e("anschluss.pruefen") }));
    expect(await b.findByText(e("anschluss.nochNicht"))).toBeInTheDocument();
    expect(b.queryByRole("switch")).toBeNull();

    frei = true;
    await u.click(b.getByRole("button", { name: e("anschluss.pruefen") }));
    const schalter = await b.findByRole("switch", { name: e("anschluss.arbeiten") });
    expect(schalter).not.toBeChecked();
    expect(b.queryByTestId("freigabecode")).toBeNull();
    await u.click(schalter);
    await waitFor(() => expect(neuladen).toHaveBeenCalledTimes(1));
    expect((await sqliteEinstellungenRepository.lesen())["server.betrieb"]).toBe("an");

    await waitFor(() => expect(b.getByRole("switch")).toBeChecked());
    await u.click(b.getByRole("button", zeile(e("anschluss.trennen"))));
    await u.click((await blatt(e("anschluss.trennen"))).getByRole("button", { name: e("anschluss.trennenKnopf") }));
    expect(await b.findByLabelText(e("anschluss.adresse"))).toBeInTheDocument();
    expect(await sqliteEinstellungenRepository.lesen()).toMatchObject({ "server.token": "", "server.adresse": "" });
    // Danach gilt wieder der eigene Bestand.
    expect(neuladen).toHaveBeenCalledTimes(2);
  });

  it("antwortet der Server nicht, steht das da, und nichts ist gespeichert", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("kein Netz"));
    const { b } = await oeffnen(ADRESSE);
    expect(await b.findByRole("alert")).toHaveTextContent(alt("server.fehler.netz"));
    expect(await sqliteEinstellungenRepository.lesen()).not.toHaveProperty("server.token");
  });
});

// --- Verwalten ---------------------------------------------------------------

const ZEILE = { art: "geraet", rechte: [] as string[], dies: false, passkey: "keiner", angelegtAm: "2026-12-06T10:00:00.000Z", zuletztAm: null };
const GERAETE = [
  { ...ZEILE, kennung: "ich-1111", name: "Dieses Telefon", rechte: ["verwalten"], zustand: "freigegeben", dies: true, passkey: "fehlt" },
  { ...ZEILE, kennung: "tab-2222", name: "Küchen-Tablet", zustand: "freigegeben", passkey: "eingerichtet" },
  { ...ZEILE, kennung: "ver-5555", name: "Zweites Telefon", rechte: ["verwalten"], zustand: "freigegeben" },
  { ...ZEILE, kennung: "wart-3333", name: "Neues Handy", zustand: "wartend" },
  { ...ZEILE, kennung: "alt-4444", name: "Altes Gerät", zustand: "widerrufen" },
  { ...ZEILE, kennung: "ag-6666", name: "Probe-Agent", art: "agent", rechte: ["lesen"], zustand: "freigegeben" },
];
const BANKEN = [
  { id: "zg-eins", name: "Testbank Eins", konten: [], tanVerfahren: [] },
  { id: "zg-zwei", name: "Testbank Zwei", konten: [], tanVerfahren: [] },
];
const fehler = (status: number, code: string, extra: object = {}) => new Response(JSON.stringify({ fehler: code, meldung: "nie angezeigt", ...extra }), { status });
const FREI_OHNE_PASSWORT = ["ich", "geraete", "geheimnisse", "freigeben"];

type Koerper = Record<string, unknown>;

/** Ein Server, der mitschreibt und bei heiklen Aktionen das Passwort prüft; `antworten` geht vor. */
function verwaltung(antworten: Record<string, (k: Koerper) => Response> = {}) {
  betriebSetzen({ art: "fenster", adresse: ADRESSE });
  const stand = { produktnummerSeit: null as string | null, pins: [] as { zugang: string; seit: string }[] };
  const aufrufe: { aktion: string; koerper: Koerper }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (eingabe, init) => {
    const url = String(eingabe);
    if (url.includes("/api/aufruf/bankzugangsseite")) return aufrufantwort(BANKEN);
    const aktion = url.split("/api/verwaltung/")[1];
    if (!aktion) return aufrufantwort(STANDARD_EINSTELLUNGEN);
    const k = JSON.parse(String((init as RequestInit).body ?? "{}")) as Koerper;
    aufrufe.push({ aktion, koerper: k });
    if (antworten[aktion]) return antworten[aktion](k);
    if (!FREI_OHNE_PASSWORT.includes(aktion) && !(aktion === "widerrufen" && k.kennung === "tab-2222") && k.passwort !== PASSWORT) return fehler(403, "passwortFalsch");
    const jetzt = "2026-12-07T08:00:00.000Z";
    if (aktion === "produktnummer-setzen") stand.produktnummerSeit = jetzt;
    if (aktion === "produktnummer-loeschen") stand.produktnummerSeit = null;
    if (aktion === "pin-setzen") stand.pins = [{ zugang: String(k.zugang), seit: jetzt }];
    if (aktion === "pin-loeschen") stand.pins = [];
    const antwort =
      aktion === "ich"
        ? { kennung: "ich-1111", rechte: ["verwalten"], passwortGesetzt: true }
        : aktion === "geraete"
          ? { geraete: GERAETE }
          : aktion.startsWith("pin") || aktion.startsWith("produktnummer") || aktion === "geheimnisse"
            ? stand
            : aktion === "agent-anlegen"
              ? { kennung: "ag-1", name: k.name, rechte: ["lesen"], token: "GEHEIMTOKEN".repeat(4) }
              : { kennung: k.kennung ?? "wart-3333", name: "Neues Handy", rechte: [] };
    return new Response(JSON.stringify(antwort), { status: 200 });
  });
  return { aufrufe, von: (aktion: string) => aufrufe.filter((a) => a.aktion === aktion).map((a) => a.koerper) };
}

async function verwalten() {
  const u = userEvent.setup();
  rendere(<Server onSchliessen={() => {}} />);
  return { u, b: await blatt(e("server")) };
}
type Nutzer = ReturnType<typeof userEvent.setup>;

async function bestaetigen(u: Nutzer, titel: string, passwort = PASSWORT, wert?: { feld: string; text: string }) {
  const d = await blatt(titel);
  if (wert) await u.type(d.getByLabelText(wert.feld), wert.text);
  await u.type(d.getByLabelText(alt("verwaltung.passwort")), passwort);
  await u.click(d.getByRole("button", { name: alt("verwaltung.bestaetigen") }));
  return d;
}

describe("Verwalten", () => {
  it("ohne das Recht steht nur ein Satz da, und nach Geräten und Geheimnissen fragt niemand", async () => {
    const { aufrufe } = verwaltung({ ich: () => new Response(JSON.stringify({ kennung: "x", rechte: [], passwortGesetzt: false })) });
    const { b } = await verwalten();
    expect(await b.findByText(e("verwaltung.keinRecht"))).toBeInTheDocument();
    expect(aufrufe.map((a) => a.aktion)).toEqual(["ich"]);
  });

  it("arbeitet die App ohne Server, geht kein Aufruf hinaus", async () => {
    const netz = vi.spyOn(globalThis, "fetch");
    rendere(<Server onSchliessen={() => {}} />);
    await (await blatt(e("serverVerbinden"))).findByLabelText(e("anschluss.adresse"));
    expect(netz).not.toHaveBeenCalled();
  });

  it("zeigt die gültigen Geräte, ohne Code; das eigene kann sich nicht sperren", async () => {
    verwaltung();
    const { u, b } = await verwalten();
    expect(await b.findByRole("button", zeile("Küchen-Tablet"))).toBeInTheDocument();
    expect(b.getByRole("button", { name: new RegExp(`Neues Handy.*${e("verwaltung.wartet")}`) })).toBeInTheDocument();
    expect(b.queryByText("Altes Gerät")).toBeNull();
    expect(b.queryByText("Probe-Agent")).toBeNull();
    await u.click(b.getByRole("button", zeile("Dieses Telefon")));
    const g = await blatt("Dieses Telefon");
    expect(g.queryByRole("button", { name: e("verwaltung.sperren") })).toBeNull();
    // Ohne Passkey gibt es keinen zurückzusetzen.
    expect(g.queryByRole("button", { name: e("verwaltung.passkey") })).toBeNull();
  });

  it("sagt, wenn am Server noch kein Passwort gesetzt ist", async () => {
    verwaltung({ ich: () => new Response(JSON.stringify({ kennung: "ich-1111", rechte: ["verwalten"], passwortGesetzt: false })) });
    expect(await (await verwalten()).b.findByText(e("verwaltung.ohnePasswort"))).toHaveTextContent("moneymanager-passwort");
  });

  it("gibt frei: der Code wird getippt; ein falscher bleibt mit einem Satz stehen", async () => {
    let falsch = true;
    const s = verwaltung({ freigeben: () => (falsch ? fehler(404, "unbekannt") : new Response('{"kennung":"wart-3333","name":"Neues Handy"}')) });
    const { u, b } = await verwalten();
    await u.click(await b.findByRole("button", { name: e("verwaltung.freigeben") }));
    const f = await blatt(e("verwaltung.freigeben"));
    await u.type(f.getByLabelText(e("verwaltung.code")), "abc-def");
    await u.click(f.getByRole("button", { name: e("verwaltung.freigebenKnopf") }));
    expect(await f.findByRole("alert")).toHaveTextContent(alt("verwaltung.fehler.unbekannt"));
    falsch = false;
    await u.click(f.getByRole("button", { name: e("verwaltung.freigebenKnopf") }));
    expect(await b.findByText(e("verwaltung.freigegeben", { name: "Neues Handy" }))).toBeInTheDocument();
    expect(s.von("freigeben")).toEqual([{ code: "abc-def" }, { code: "abc-def" }]);
    expect(s.von("geraete").length).toBeGreaterThanOrEqual(2);
  });

  it("einen Verwalter ernennen verlangt das Passwort; ein falsches lässt den Dialog stehen", async () => {
    const s = verwaltung();
    const { u, b } = await verwalten();
    await u.click(await b.findByRole("button", zeile("Küchen-Tablet")));
    await u.click((await blatt("Küchen-Tablet")).getByRole("button", { name: e("verwaltung.ernennen") }));
    const titel = e("verwaltung.ernennenTitel", { name: "Küchen-Tablet" });
    const d = await bestaetigen(u, titel, "falsches-passwort"); // privacy-ok
    expect(await d.findByRole("alert")).toHaveTextContent(alt("verwaltung.fehler.passwortFalsch"));
    await u.clear(d.getByLabelText(alt("verwaltung.passwort")));
    await bestaetigen(u, titel);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: titel })).toBeNull());
    expect(s.von("rechte")[1]).toEqual({ kennung: "tab-2222", rechte: ["verwalten"], passwort: PASSWORT });
    expect(document.body.textContent).not.toContain(PASSWORT);
  });

  it("eine Sperre nach Fehlversuchen nennt die Minuten", async () => {
    verwaltung({ "passkey-zuruecksetzen": () => fehler(429, "gesperrt", { wartenSekunden: 600 }) });
    const { u, b } = await verwalten();
    await u.click(await b.findByRole("button", zeile("Küchen-Tablet")));
    await u.click((await blatt("Küchen-Tablet")).getByRole("button", { name: e("verwaltung.passkey") }));
    const d = await bestaetigen(u, e("verwaltung.passkeyTitel", { name: "Küchen-Tablet" }));
    expect(await d.findByRole("alert")).toHaveTextContent(alt("verwaltung.fehler.gesperrt", { minuten: 10 }));
  });

  it("sperrt ein Gerät nach einer Rückfrage, einen Verwalter nur mit dem Passwort", async () => {
    const s = verwaltung();
    const { u, b } = await verwalten();
    const sperren = async (name: string) => {
      await u.click(await b.findByRole("button", zeile(name)));
      await u.click((await blatt(name)).getByRole("button", { name: e("verwaltung.sperren") }));
    };
    await sperren("Küchen-Tablet");
    expect(s.von("widerrufen")).toEqual([]);
    await u.click((await blatt(e("verwaltung.sperrenTitel", { name: "Küchen-Tablet" }))).getByRole("button", { name: e("verwaltung.sperren") }));
    await waitFor(() => expect(s.von("widerrufen")).toEqual([{ kennung: "tab-2222" }]));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Küchen-Tablet" })).toBeNull());
    await sperren("Zweites Telefon");
    expect(s.von("widerrufen")).toHaveLength(1);
    await bestaetigen(u, e("verwaltung.sperrenTitel", { name: "Zweites Telefon" }));
    await waitFor(() => expect(s.von("widerrufen")[1]).toEqual({ kennung: "ver-5555", passwort: PASSWORT }));
  });
});

describe("PIN und Produktnummer", () => {
  const PIN = "Pin-Giraffe-0815"; // privacy-ok
  const NUMMER = "Quatschnummer-Zebra-4711";
  const feldPin = { feld: e("geheimnis.pin"), text: PIN };

  it("eine PIN geht einmal hin und steht danach nirgends mehr; entfernt wird sie mit dem Passwort", async () => {
    const s = verwaltung();
    const { u, b } = await verwalten();
    const name = e("geheimnis.pinFuer", { name: "Testbank Eins" });
    await u.click(await b.findByRole("button", zeile(name)));
    const g = await blatt(name);
    expect(g.queryByRole("button", { name: e("geheimnis.entfernen") })).toBeNull();
    await u.click(g.getByRole("button", { name: e("geheimnis.eintragen") }));

    // Der Dialog trägt denselben Namen wie das Blatt darunter: gemeint ist der mit dem Feld.
    const feld = await screen.findByLabelText(e("geheimnis.pin"));
    const d = within(feld.closest<HTMLElement>('[role="dialog"]')!);
    const passwort = d.getByLabelText(alt("verwaltung.passwort"));
    for (const f of [feld, passwort]) {
      expect(f).toHaveAttribute("type", "password");
      expect(f).toHaveAttribute("autocomplete", "new-password");
    }
    const knopf = d.getByRole("button", { name: alt("verwaltung.bestaetigen") });
    await u.type(feld, PIN);
    expect(knopf).toHaveAttribute("data-disabled");
    // Falsch: beide Felder sind danach leer, der Dialog steht noch.
    await u.type(passwort, "falsches-passwort"); // privacy-ok
    await u.click(knopf);
    expect(await d.findByRole("alert")).toHaveTextContent(alt("verwaltung.fehler.passwortFalsch"));
    expect(feld).toHaveValue("");
    expect(passwort).toHaveValue("");
    await u.type(feld, feldPin.text);
    await u.type(passwort, PASSWORT);
    await u.click(knopf);

    expect(await g.findByRole("button", { name: e("geheimnis.entfernen") })).toBeInTheDocument();
    expect(s.von("pin-setzen")[1]).toEqual({ zugang: "zg-eins", pin: PIN, passwort: PASSWORT });
    expect(document.body.textContent).not.toContain(PIN);
    expect([...document.querySelectorAll("input")].every((i) => i.value === "")).toBe(true);

    await u.click(g.getByRole("button", { name: e("geheimnis.entfernen") }));
    const weg = e("geheimnis.entfernenTitel", { name });
    expect((await blatt(weg)).queryByLabelText(e("geheimnis.pin"))).toBeNull();
    await bestaetigen(u, weg);
    await waitFor(() => expect(s.von("pin-loeschen")).toEqual([{ zugang: "zg-eins", passwort: PASSWORT }]));
    expect(await g.findByText(e("geheimnis.fehlt"))).toBeInTheDocument();
  });

  it("die Produktnummer ebenso, auch wenn sich die Bankzugänge nicht holen lassen", async () => {
    const s = verwaltung();
    const netz = vi.mocked(globalThis.fetch).getMockImplementation()!;
    vi.mocked(globalThis.fetch).mockImplementation(async (a, i) => (String(a).includes("bankzugangsseite") ? new Response("{}", { status: 500 }) : netz(a, i)));
    const { u, b } = await verwalten();
    await u.click(await b.findByRole("button", zeile(e("geheimnis.produktnummer"))));
    await u.click((await blatt(e("geheimnis.produktnummer"))).getByRole("button", { name: e("geheimnis.eintragen") }));
    await u.type(await screen.findByLabelText(e("geheimnis.produktnummer"), { selector: "input" }), NUMMER);
    await u.type(screen.getByLabelText(alt("verwaltung.passwort")), PASSWORT);
    await u.click(screen.getByRole("button", { name: alt("verwaltung.bestaetigen") }));
    await waitFor(() => expect(s.von("produktnummer-setzen")).toEqual([{ produktnummer: NUMMER, passwort: PASSWORT }]));
    await waitFor(() => expect(document.querySelector('input[type="password"]')).toBeNull());
    expect(document.body.textContent).not.toContain(NUMMER);
  });
});

describe("Agent anlegen", () => {
  const agentToken = "GEHEIMTOKEN".repeat(4);

  it("Name, Passwort, dann steht das Token genau einmal da, auch wenn die Liste danach ausfällt", async () => {
    let geholt = 0;
    const s = verwaltung({ geraete: () => (geholt++ === 0 ? new Response(JSON.stringify({ geraete: GERAETE })) : fehler(500, "server")) });
    const u = userEvent.setup();
    rendere(<EinstellungenAgent />);
    await u.click(await screen.findByRole("button", { name: e("agentAnlegen") }));
    const b = await blatt(e("agentAnlegen"));
    await u.type(b.getByLabelText(e("agentName")), "Mein Agent");
    await u.click(b.getByRole("button", { name: e("agentAnlegen") }));
    await u.type(await screen.findByLabelText(alt("verwaltung.passwort")), PASSWORT);
    expect(s.von("agent-anlegen")).toEqual([]);
    await u.click(screen.getByRole("button", { name: alt("verwaltung.bestaetigen") }));
    expect(await screen.findByTestId("agenttoken")).toHaveTextContent(agentToken);
    expect(s.von("agent-anlegen")).toEqual([{ name: "Mein Agent", rechte: ["lesen"], passwort: PASSWORT }]);
    await waitFor(() => expect(geholt).toBeGreaterThan(1));
    expect(screen.getByTestId("agenttoken")).toBeInTheDocument();
    await u.click(b.getByRole("button", { name: alt("neu.schliessen") }));
    await waitFor(() => expect(screen.queryByTestId("agenttoken")).toBeNull());
    expect(document.body.textContent).not.toContain("GEHEIMTOKEN");
  });
});
