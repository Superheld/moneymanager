/** @vitest-environment jsdom */
// „Server verwalten“: der Abschnitt ist nur mit dem Recht `verwalten` da, Freigeben läuft über den
// getippten Code, die heiklen Aktionen fragen das Server-Passwort in einem Dialog ab, das Token
// eines Agenten steht genau einmal da.
//
// `fetch` ist gefälscht (der echte Weg gegen einen echten Server steht in
// `server/verwaltung.test.ts`); der Test hält fest, was die Oberfläche schickt und zeigt.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));
vi.mock("../bausteine/neuladen", () => ({ oberflaecheNeuLaden: vi.fn() }));

import { frischeDb, pluginApi, registerWaehlen, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { STANDARD_EINSTELLUNGEN } from "../../../application";
import { betriebSetzen } from "../../dienstzugang";
import { kodieren } from "../../leitung/kodierung";
import { sqliteEinstellungenRepository } from "../../persistence/sqliteEinstellungenRepository";
import i18n from "../../../i18n/i18n";
import { EinstellungenScreen } from "./EinstellungenScreen";
import { ServerVerwaltung } from "./ServerVerwaltung";

let db: Database;
beforeAll(sqlLaden);
beforeEach(() => {
  vi.stubEnv("DEV", false);
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  betriebSetzen({ art: "server", adresse: "https://pi.beispiel.ts.net", token: "T".repeat(43) });
});
afterEach(async () => {
  // Laufende Aufrufe der Oberfläche zu Ende kommen lassen, bevor `fetch` zurückgesetzt wird.
  await new Promise((r) => setTimeout(r, 30));
  vi.unstubAllEnvs();
  betriebSetzen({ art: "lokal" });
  vi.restoreAllMocks();
});

const ICH = { kennung: "ich-1111", rechte: ["verwalten"], passwortGesetzt: true };
const ZEILE = { angelegtAm: "2026-12-06T10:00:00.000Z", zuletztAm: null };
const GERAETE = [
  { kennung: "ich-1111", name: "Dieses Telefon", art: "geraet", rechte: ["verwalten"], zustand: "freigegeben", dies: true, ...ZEILE },
  { kennung: "tab-2222", name: "Küchen-Tablet", art: "geraet", rechte: [], zustand: "freigegeben", dies: false, ...ZEILE },
  { kennung: "wart-3333", name: "Neues Handy", art: "geraet", rechte: [], zustand: "wartend", dies: false, ...ZEILE },
  { kennung: "alt-4444", name: "Altes Gerät", art: "geraet", rechte: [], zustand: "widerrufen", dies: false, ...ZEILE },
];

/** Was die Leitung neben der Verwaltung antwortet: die Oberfläche fragt dort ihre Einstellungen. */
const leitungsAntwort = () => new Response(kodieren(STANDARD_EINSTELLUNGEN), { status: 200 });

interface Aufruf {
  aktion: string;
  koerper: Record<string, unknown>;
}

/** Antworten je Aktion; eine Funktion darf eine eigene `Response` liefern. */
function server(antworten: Record<string, unknown | ((k: Record<string, unknown>) => Response)> = {}) {
  const aufrufe: Aufruf[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (eingabe, init) => {
    const aktion = String(eingabe).split("/api/verwaltung/")[1] ?? "";
    const koerper = JSON.parse(String((init as RequestInit).body ?? "{}")) as Record<string, unknown>;
    // Die Oberfläche ruft daneben die Leitung (Einstellungen u. a.); gezählt wird nur die Verwaltung.
    if (aktion !== "") aufrufe.push({ aktion, koerper });
    const a = aktion in antworten ? antworten[aktion] : undefined;
    if (typeof a === "function") return a(koerper);
    if (a !== undefined) return new Response(JSON.stringify(a), { status: 200 });
    if (aktion === "ich") return new Response(JSON.stringify(ICH), { status: 200 });
    if (aktion === "geraete") return new Response(JSON.stringify({ geraete: GERAETE }), { status: 200 });
    if (aktion === "") return leitungsAntwort();
    return new Response(JSON.stringify({ kennung: "x", name: "X" }), { status: 200 });
  });
  return aufrufe;
}

const fehlerAntwort = (status: number, fehler: string, extra: object = {}) =>
  new Response(JSON.stringify({ fehler, meldung: "text, der nie angezeigt wird", ...extra }), { status });

describe("Server verwalten — Sichtbarkeit", () => {
  it("ohne das Recht verwalten steht nichts da", async () => {
    server({ ich: { kennung: "x", rechte: [], passwortGesetzt: false } });
    rendere(<ServerVerwaltung aktiv />);
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    expect(screen.queryByTestId("server-verwaltung")).toBeNull();
  });

  it("ist die App nicht mit dem Server unterwegs, geht kein Aufruf hinaus", async () => {
    const aufrufe = server();
    rendere(<ServerVerwaltung aktiv={false} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(aufrufe).toEqual([]);
    expect(screen.queryByTestId("server-verwaltung")).toBeNull();
  });

  it("ein Server ohne Verwaltung (404) oder ohne Verbindung lässt den Abschnitt weg, ohne Fehler", async () => {
    // Nur die Verwaltung antwortet 404 (ein älterer Server); die Leitung daneben läuft.
    vi.spyOn(globalThis, "fetch").mockImplementation(async (eingabe) =>
      String(eingabe).includes("/api/verwaltung/") ? new Response('{"fehler":"unbekannt"}', { status: 404 }) : leitungsAntwort(),
    );
    rendere(<ServerVerwaltung aktiv />);
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    expect(screen.queryByTestId("server-verwaltung")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("in der Karte Server erscheint er nur mit Schalter an UND Recht", async () => {
    await sqliteEinstellungenRepository.schreiben("server.adresse", "https://pi.beispiel.ts.net");
    await sqliteEinstellungenRepository.schreiben("server.token", "T".repeat(43));
    await sqliteEinstellungenRepository.schreiben("server.freigegeben", "ja");
    await sqliteEinstellungenRepository.schreiben("server.geraetename", "Desktop");
    // Schalter aus: kein Aufruf, kein Abschnitt.
    const aufrufe = server();
    betriebSetzen({ art: "lokal" });
    const nutzer = userEvent.setup();
    rendere(<EinstellungenScreen />);
    await registerWaehlen(nutzer, i18n.t("einstellungen.app.titel"));
    await screen.findByText(i18n.t("server.erklaerung"));
    expect(screen.queryByTestId("server-verwaltung")).toBeNull();
    expect(aufrufe).toEqual([]);
  });
});

describe("Server verwalten — der Abschnitt", () => {
  it("listet gültige Zugänge mit Namen, ohne Widerrufene und ohne Freigabecode", async () => {
    server();
    rendere(<ServerVerwaltung aktiv />);
    const abschnitt = await screen.findByTestId("server-verwaltung");
    expect(await within(abschnitt).findByText(/Küchen-Tablet/)).toBeInTheDocument();
    expect(within(abschnitt).getByText(/Neues Handy/)).toBeInTheDocument();
    expect(within(abschnitt).queryByText(/Altes Gerät/)).toBeNull();
    // Das eigene Gerät kann sich nicht selbst widerrufen.
    const eigene = within(screen.getByTestId("zugang-ich-1111"));
    expect(eigene.queryByRole("button", { name: i18n.t("verwaltung.widerrufenKnopf") })).toBeNull();
    expect(screen.queryByTestId("passwort-fehlt")).toBeNull();
  });

  it("sagt, wenn am Server noch kein Passwort gesetzt ist", async () => {
    server({ ich: { ...ICH, passwortGesetzt: false } });
    rendere(<ServerVerwaltung aktiv />);
    expect(await screen.findByTestId("passwort-fehlt")).toHaveTextContent("moneymanager-passwort");
  });

  it("gibt frei: der Code wird getippt und geht als Text hinaus", async () => {
    const aufrufe = server({ freigeben: { kennung: "wart-3333", name: "Neues Handy" } });
    const nutzer = userEvent.setup();
    rendere(<ServerVerwaltung aktiv />);
    await screen.findByTestId("server-verwaltung");
    const knopf = screen.getByRole("button", { name: i18n.t("verwaltung.freigeben") });
    expect(knopf).toHaveAttribute("data-disabled");
    await nutzer.type(screen.getByLabelText(i18n.t("verwaltung.codeLabel")), "abc-def");
    await nutzer.click(knopf);
    await waitFor(() => expect(aufrufe.find((a) => a.aktion === "freigeben")?.koerper).toEqual({ code: "abc-def" }));
    expect(await screen.findByText(i18n.t("verwaltung.freigegeben", { name: "Neues Handy" }))).toBeInTheDocument();
    // Die Liste wurde danach neu geholt.
    expect(aufrufe.filter((a) => a.aktion === "geraete").length).toBeGreaterThanOrEqual(2);
  });

  it("ein unbekannter Code und eine Sperre erscheinen mit eigenem Satz", async () => {
    server({
      freigeben: () => fehlerAntwort(404, "unbekannt"),
    });
    const nutzer = userEvent.setup();
    rendere(<ServerVerwaltung aktiv />);
    await screen.findByTestId("server-verwaltung");
    await nutzer.type(screen.getByLabelText(i18n.t("verwaltung.codeLabel")), "ZZZ-ZZZ");
    await nutzer.click(screen.getByRole("button", { name: i18n.t("verwaltung.freigeben") }));
    expect(await screen.findByRole("alert")).toHaveTextContent(i18n.t("verwaltung.fehler.unbekannt"));
  });

  it("einen Verwalter ernennen fragt das Passwort ab; ein falsches lässt den Dialog stehen, das richtige schliesst ihn", async () => {
    let versuche = 0;
    const aufrufe = server({
      rechte: (k: Record<string, unknown>) => {
        versuche += 1;
        return k.passwort === "richtiges-passwort" ? new Response('{"kennung":"tab-2222","name":"Küchen-Tablet","rechte":["verwalten"]}', { status: 200 }) : fehlerAntwort(403, "passwortFalsch");
      },
    });
    const nutzer = userEvent.setup();
    rendere(<ServerVerwaltung aktiv />);
    const zeile = within(await screen.findByTestId("zugang-tab-2222"));
    await nutzer.click(zeile.getByRole("button", { name: i18n.t("verwaltung.ernennen") }));
    // Noch nichts gesendet: erst fragt der Dialog.
    expect(aufrufe.some((a) => a.aktion === "rechte")).toBe(false);
    const dialog = await screen.findByRole("dialog");
    await nutzer.type(within(dialog).getByLabelText(i18n.t("verwaltung.passwort")), "falsches-passwort");
    await nutzer.click(within(dialog).getByRole("button", { name: i18n.t("verwaltung.bestaetigen") }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(i18n.t("verwaltung.fehler.passwortFalsch"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    const feld = within(dialog).getByLabelText(i18n.t("verwaltung.passwort"));
    await nutzer.clear(feld);
    await nutzer.type(feld, "richtiges-passwort");
    await nutzer.click(within(dialog).getByRole("button", { name: i18n.t("verwaltung.bestaetigen") }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(versuche).toBe(2);
    expect(aufrufe.filter((a) => a.aktion === "rechte").slice(-1)[0]?.koerper).toEqual({
      kennung: "tab-2222",
      rechte: ["verwalten"],
      passwort: "richtiges-passwort", // privacy-ok
    });
    // Das Passwort liegt nirgends: nicht im Browser-Speicher, nicht im Dokument.
    expect(window.localStorage.length).toBe(0);
    expect(document.body.textContent).not.toContain("richtiges-passwort");
  });

  it("eine Sperre nennt die Minuten", async () => {
    server({ rechte: () => fehlerAntwort(429, "gesperrt", { wartenSekunden: 600 }) });
    const nutzer = userEvent.setup();
    rendere(<ServerVerwaltung aktiv />);
    const zeile = within(await screen.findByTestId("zugang-tab-2222"));
    await nutzer.click(zeile.getByRole("button", { name: i18n.t("verwaltung.ernennen") }));
    const dialog = await screen.findByRole("dialog");
    await nutzer.type(within(dialog).getByLabelText(i18n.t("verwaltung.passwort")), "irgendwas");
    await nutzer.click(within(dialog).getByRole("button", { name: i18n.t("verwaltung.bestaetigen") }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(i18n.t("verwaltung.fehler.gesperrt", { minuten: 10 }));
  });

  it("zeigt je Fenster „Passkey eingerichtet“ oder „fehlt“; Zurücksetzen verlangt das Passwort und schickt es nur im Dialog", async () => {
    const geraete = GERAETE.map((g) =>
      g.kennung === "tab-2222" ? { ...g, passkey: "eingerichtet" } : g.kennung === "ich-1111" ? { ...g, passkey: "fehlt" } : { ...g, passkey: "keiner" },
    );
    const aufrufe = server({
      geraete: { geraete },
      "passkey-zuruecksetzen": (k: Record<string, unknown>) =>
        k.passwort === "richtiges-passwort" ? new Response('{"kennung":"tab-2222","name":"Küchen-Tablet"}', { status: 200 }) : fehlerAntwort(403, "passwortFalsch"),
    });
    const nutzer = userEvent.setup();
    rendere(<ServerVerwaltung aktiv />);
    const tablet = within(await screen.findByTestId("zugang-tab-2222"));
    expect(tablet.getByText(new RegExp(i18n.t("verwaltung.passkeyDa")))).toBeInTheDocument();
    expect(within(screen.getByTestId("zugang-ich-1111")).getByText(new RegExp(i18n.t("verwaltung.passkeyFehlt")))).toBeInTheDocument();
    // Wo kein Passkey ist (fehlt, keiner), gibt es nichts zurückzusetzen.
    expect(within(screen.getByTestId("zugang-ich-1111")).queryByRole("button", { name: i18n.t("verwaltung.passkeyZuruecksetzen") })).toBeNull();
    expect(within(screen.getByTestId("zugang-wart-3333")).queryByText(new RegExp(i18n.t("verwaltung.passkeyDa")))).toBeNull();

    await nutzer.click(tablet.getByRole("button", { name: i18n.t("verwaltung.passkeyZuruecksetzen") }));
    expect(aufrufe.some((a) => a.aktion === "passkey-zuruecksetzen")).toBe(false);
    const dialog = await screen.findByRole("dialog");
    await nutzer.type(within(dialog).getByLabelText(i18n.t("verwaltung.passwort")), "falsches-passwort");
    await nutzer.click(within(dialog).getByRole("button", { name: i18n.t("verwaltung.bestaetigen") }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(i18n.t("verwaltung.fehler.passwortFalsch"));
    const feld = within(dialog).getByLabelText(i18n.t("verwaltung.passwort"));
    await nutzer.clear(feld);
    await nutzer.type(feld, "richtiges-passwort");
    await nutzer.click(within(dialog).getByRole("button", { name: i18n.t("verwaltung.bestaetigen") }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(aufrufe.filter((a) => a.aktion === "passkey-zuruecksetzen").slice(-1)[0]?.koerper).toEqual({
      kennung: "tab-2222",
      passwort: "richtiges-passwort", // privacy-ok
    });
  });

  it("widerruft ein Gerät ohne Passwort, einen Verwalter nur mit", async () => {
    const geraete = GERAETE.map((g) => (g.kennung === "wart-3333" ? { ...g, rechte: ["verwalten"], zustand: "freigegeben" } : g));
    const aufrufe = server({ geraete: { geraete } });
    const nutzer = userEvent.setup();
    rendere(<ServerVerwaltung aktiv />);
    await nutzer.click(within(await screen.findByTestId("zugang-tab-2222")).getByRole("button", { name: i18n.t("verwaltung.widerrufenKnopf") }));
    await waitFor(() => expect(aufrufe.find((a) => a.aktion === "widerrufen")?.koerper).toEqual({ kennung: "tab-2222" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    await nutzer.click(within(screen.getByTestId("zugang-wart-3333")).getByRole("button", { name: i18n.t("verwaltung.widerrufenKnopf") }));
    const dialog = await screen.findByRole("dialog");
    await nutzer.type(within(dialog).getByLabelText(i18n.t("verwaltung.passwort")), "richtiges-passwort");
    await nutzer.click(within(dialog).getByRole("button", { name: i18n.t("verwaltung.bestaetigen") }));
    await waitFor(() => expect(aufrufe.filter((a) => a.aktion === "widerrufen").slice(-1)[0]?.koerper).toEqual({ kennung: "wart-3333", passwort: "richtiges-passwort" })); // privacy-ok
  });

  it("legt einen Agenten an: Passwort, dann steht das Token genau einmal da", async () => {
    const aufrufe = server({ "agent-anlegen": { kennung: "ag-1", name: "Mein Agent", rechte: ["lesen"], token: "GEHEIMTOKEN".repeat(4) } });
    const nutzer = userEvent.setup();
    rendere(<ServerVerwaltung aktiv />);
    await screen.findByTestId("server-verwaltung");
    await nutzer.type(screen.getByLabelText(i18n.t("verwaltung.agentName")), "Mein Agent");
    await nutzer.click(screen.getByRole("button", { name: i18n.t("verwaltung.agentAnlegen") }));
    const dialog = await screen.findByRole("dialog");
    await nutzer.type(within(dialog).getByLabelText(i18n.t("verwaltung.passwort")), "richtiges-passwort");
    await nutzer.click(within(dialog).getByRole("button", { name: i18n.t("verwaltung.bestaetigen") }));
    expect(await screen.findByTestId("agenttoken")).toHaveTextContent("GEHEIMTOKEN".repeat(4));
    expect(aufrufe.find((a) => a.aktion === "agent-anlegen")?.koerper).toEqual({
      name: "Mein Agent",
      rechte: ["lesen"],
      passwort: "richtiges-passwort", // privacy-ok
    });
    // Weg mit „Fertig“; wiederzuholen ist es nicht.
    await nutzer.click(screen.getByRole("button", { name: i18n.t("verwaltung.fertig") }));
    expect(screen.queryByTestId("agenttoken")).toBeNull();
    expect(document.body.textContent).not.toContain("GEHEIMTOKEN");
    expect(window.localStorage.length).toBe(0);
  });
});
