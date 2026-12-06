/** @vitest-environment jsdom */
// „Bankabruf auf dem Server“ in „Server verwalten“: Produktnummer und PIN werden eingetragen und
// entfernt, aber nie angezeigt. `fetch` ist gefälscht (der echte Weg gegen einen echten Server
// steht in `server/bankgeheimnisse.test.ts`); der Test hält fest, was die Oberfläche schickt, zeigt
// und danach NICHT mehr hält.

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

import { frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { STANDARD_EINSTELLUNGEN } from "../../../application";
import { betriebSetzen } from "../../dienstzugang";
import { kodieren } from "../../leitung/kodierung";
import i18n from "../../../i18n/i18n";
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
  await new Promise((r) => setTimeout(r, 30));
  vi.unstubAllEnvs();
  betriebSetzen({ art: "lokal" });
  vi.restoreAllMocks();
});

// Erfundene Werte, auffällig; keine Form einer echten Produktnummer.
const NUMMER = "Quatschnummer-Zebra-4711";
const PIN = "Pin-Giraffe-0815"; // privacy-ok
const SERVERPASSWORT = "richtiges-passwort"; // privacy-ok

const ICH = { kennung: "ich-1111", rechte: ["verwalten"], passwortGesetzt: true };
const GERAETE = [
  { kennung: "ich-1111", name: "Dieses Telefon", art: "geraet", rechte: ["verwalten"], zustand: "freigegeben", dies: true, angelegtAm: "2026-12-06T10:00:00.000Z", zuletztAm: null },
];

interface Aufruf {
  aktion: string;
  koerper: Record<string, unknown>;
}

/** Ein Server, der die Auskunft hält und Aufrufe mitschreibt; die Bankzugänge kommen über die Leitung. */
function bankserver(anfangs: { produktnummerSeit: string | null; pins: { zugang: string; seit: string }[] }) {
  const stand = { ...anfangs, pins: [...anfangs.pins] };
  const aufrufe: Aufruf[] = [];
  const zugaenge = [
    { id: "zg-eins", bezeichnung: "Testbank Eins", art: "fints", url: "https://bank.beispiel.invalid/fints", blz: "99999901", benutzer: "u1" },
    { id: "zg-zwei", bezeichnung: "Testbank Zwei", art: "fints", url: "https://bank.beispiel.invalid/fints", blz: "99999902", benutzer: "u2" },
  ];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (eingabe, init) => {
    const u = String(eingabe);
    if (u.includes("/api/aufruf/bankzugaenge")) return new Response(kodieren(zugaenge), { status: 200 });
    if (!u.includes("/api/verwaltung/")) return new Response(kodieren(STANDARD_EINSTELLUNGEN), { status: 200 });
    const aktion = u.split("/api/verwaltung/")[1]!;
    const koerper = JSON.parse(String((init as RequestInit).body ?? "{}")) as Record<string, unknown>;
    aufrufe.push({ aktion, koerper });
    if (aktion === "ich") return new Response(JSON.stringify(ICH), { status: 200 });
    if (aktion === "geraete") return new Response(JSON.stringify({ geraete: GERAETE }), { status: 200 });
    if (aktion === "geheimnisse") return new Response(JSON.stringify(stand), { status: 200 });
    if (koerper.passwort !== SERVERPASSWORT) {
      return new Response(JSON.stringify({ fehler: "passwortFalsch", meldung: "nie angezeigt" }), { status: 403 });
    }
    const jetzt = "2026-12-07T08:00:00.000Z";
    if (aktion === "produktnummer-setzen") stand.produktnummerSeit = jetzt;
    if (aktion === "produktnummer-loeschen") stand.produktnummerSeit = null;
    if (aktion === "pin-setzen") stand.pins = [...stand.pins.filter((p) => p.zugang !== koerper.zugang), { zugang: String(koerper.zugang), seit: jetzt }];
    if (aktion === "pin-loeschen") stand.pins = stand.pins.filter((p) => p.zugang !== koerper.zugang);
    return new Response(JSON.stringify(stand), { status: 200 });
  });
  return aufrufe;
}

describe("Server verwalten — Bankabruf auf dem Server", () => {
  it("zeigt je Produktnummer und Bankzugang „hinterlegt seit …“ oder „fehlt“ — und nie einen Wert", async () => {
    bankserver({ produktnummerSeit: "2026-12-06T12:00:00.000Z", pins: [{ zugang: "zg-zwei", seit: "2026-12-06T12:00:00.000Z" }] });
    rendere(<ServerVerwaltung aktiv />);
    const nummer = within(await screen.findByTestId("geheimnis-produktnummer"));
    expect(await nummer.findByRole("button", { name: i18n.t("verwaltung.bank.ersetzen") })).toBeInTheDocument();
    expect(nummer.getByRole("button", { name: i18n.t("verwaltung.bank.entfernen") })).toBeInTheDocument();
    expect(nummer.queryByText(i18n.t("verwaltung.bank.fehlt"))).toBeNull();

    const eins = within(await screen.findByTestId("geheimnis-pin-zg-eins"));
    expect(eins.getByText(i18n.t("verwaltung.bank.fehlt"))).toBeInTheDocument();
    expect(eins.getByRole("button", { name: i18n.t("verwaltung.bank.hinterlegen") })).toBeInTheDocument();
    expect(eins.queryByRole("button", { name: i18n.t("verwaltung.bank.entfernen") })).toBeNull();
    const zwei = within(screen.getByTestId("geheimnis-pin-zg-zwei"));
    expect(zwei.getByRole("button", { name: i18n.t("verwaltung.bank.ersetzen") })).toBeInTheDocument();
  });

  it("trägt eine Produktnummer ein: Passwortfelder ohne Autofill, der Wert geht einmal hin, danach hält ihn nichts", async () => {
    const aufrufe = bankserver({ produktnummerSeit: null, pins: [] });
    const nutzer = userEvent.setup();
    rendere(<ServerVerwaltung aktiv />);
    const zeile = within(await screen.findByTestId("geheimnis-produktnummer"));
    expect(await zeile.findByText(i18n.t("verwaltung.bank.fehlt"))).toBeInTheDocument();
    await nutzer.click(zeile.getByRole("button", { name: i18n.t("verwaltung.bank.eintragen") }));

    const dialog = await screen.findByRole("dialog");
    const wertFeld = within(dialog).getByLabelText(i18n.t("verwaltung.bank.produktnummer"));
    const passwortFeld = within(dialog).getByLabelText(i18n.t("verwaltung.passwort"));
    for (const feld of [wertFeld, passwortFeld]) {
      expect(feld).toHaveAttribute("type", "password");
      expect(feld.getAttribute("autocomplete")).toBe("new-password");
    }
    const bestaetigen = within(dialog).getByRole("button", { name: i18n.t("verwaltung.bestaetigen") });
    await nutzer.type(wertFeld, NUMMER);
    expect(bestaetigen).toHaveAttribute("data-disabled"); // ohne Passwort kein Senden
    await nutzer.type(passwortFeld, SERVERPASSWORT);
    await nutzer.click(bestaetigen);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(aufrufe.filter((a) => a.aktion === "produktnummer-setzen")).toEqual([
      { aktion: "produktnummer-setzen", koerper: { produktnummer: NUMMER, passwort: SERVERPASSWORT } },
    ]);
    expect(await screen.findByText(i18n.t("verwaltung.bank.produktnummerGesetzt"))).toBeInTheDocument();
    // Danach steht der Wert nirgends: nicht im Dokument, in keinem Feld, nicht im Browser-Speicher.
    expect(document.body.textContent).not.toContain(NUMMER);
    expect(document.body.textContent).not.toContain(SERVERPASSWORT);
    expect([...document.querySelectorAll("input")].every((i) => i.value === "")).toBe(true);
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("ein falsches Server-Passwort lässt den Dialog stehen und leert beide Felder", async () => {
    bankserver({ produktnummerSeit: null, pins: [] });
    const nutzer = userEvent.setup();
    rendere(<ServerVerwaltung aktiv />);
    const zeile = within(await screen.findByTestId("geheimnis-pin-zg-eins"));
    await nutzer.click(await zeile.findByRole("button", { name: i18n.t("verwaltung.bank.hinterlegen") }));
    const dialog = await screen.findByRole("dialog");
    await nutzer.type(within(dialog).getByLabelText(i18n.t("verwaltung.bank.pin")), PIN);
    await nutzer.type(within(dialog).getByLabelText(i18n.t("verwaltung.passwort")), "falsches-passwort"); // privacy-ok
    await nutzer.click(within(dialog).getByRole("button", { name: i18n.t("verwaltung.bestaetigen") }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(i18n.t("verwaltung.fehler.passwortFalsch"));
    expect(within(dialog).getByLabelText(i18n.t("verwaltung.bank.pin"))).toHaveValue("");
    expect(within(dialog).getByLabelText(i18n.t("verwaltung.passwort"))).toHaveValue("");
    expect(document.body.textContent).not.toContain(PIN);
  });

  it("hinterlegt eine PIN je Bankzugang und entfernt sie wieder, beides mit dem Passwort", async () => {
    const aufrufe = bankserver({ produktnummerSeit: null, pins: [] });
    const nutzer = userEvent.setup();
    rendere(<ServerVerwaltung aktiv />);
    const eins = () => within(screen.getByTestId("geheimnis-pin-zg-eins"));
    await nutzer.click(await within(await screen.findByTestId("geheimnis-pin-zg-eins")).findByRole("button", { name: i18n.t("verwaltung.bank.hinterlegen") }));
    let dialog = await screen.findByRole("dialog");
    await nutzer.type(within(dialog).getByLabelText(i18n.t("verwaltung.bank.pin")), PIN);
    await nutzer.type(within(dialog).getByLabelText(i18n.t("verwaltung.passwort")), SERVERPASSWORT);
    await nutzer.click(within(dialog).getByRole("button", { name: i18n.t("verwaltung.bestaetigen") }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(aufrufe.find((a) => a.aktion === "pin-setzen")?.koerper).toEqual({ zugang: "zg-eins", pin: PIN, passwort: SERVERPASSWORT });
    expect(await eins().findByRole("button", { name: i18n.t("verwaltung.bank.entfernen") })).toBeInTheDocument();
    // Die andere Bank ist unberührt.
    expect(within(screen.getByTestId("geheimnis-pin-zg-zwei")).getByText(i18n.t("verwaltung.bank.fehlt"))).toBeInTheDocument();

    await nutzer.click(eins().getByRole("button", { name: i18n.t("verwaltung.bank.entfernen") }));
    dialog = await screen.findByRole("dialog");
    // Beim Entfernen gibt es kein Wertfeld, nur das Passwort.
    expect(within(dialog).queryByLabelText(i18n.t("verwaltung.bank.pin"))).toBeNull();
    await nutzer.type(within(dialog).getByLabelText(i18n.t("verwaltung.passwort")), SERVERPASSWORT);
    await nutzer.click(within(dialog).getByRole("button", { name: i18n.t("verwaltung.bestaetigen") }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(aufrufe.find((a) => a.aktion === "pin-loeschen")?.koerper).toEqual({ zugang: "zg-eins", passwort: SERVERPASSWORT });
    expect(await eins().findByText(i18n.t("verwaltung.bank.fehlt"))).toBeInTheDocument();
  });

  it("entfernt die Produktnummer nur mit dem Passwort", async () => {
    const aufrufe = bankserver({ produktnummerSeit: "2026-12-06T12:00:00.000Z", pins: [] });
    const nutzer = userEvent.setup();
    rendere(<ServerVerwaltung aktiv />);
    const zeile = within(await screen.findByTestId("geheimnis-produktnummer"));
    await nutzer.click(await zeile.findByRole("button", { name: i18n.t("verwaltung.bank.entfernen") }));
    expect(aufrufe.some((a) => a.aktion === "produktnummer-loeschen")).toBe(false);
    const dialog = await screen.findByRole("dialog");
    await nutzer.type(within(dialog).getByLabelText(i18n.t("verwaltung.passwort")), SERVERPASSWORT);
    await nutzer.click(within(dialog).getByRole("button", { name: i18n.t("verwaltung.bestaetigen") }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(aufrufe.find((a) => a.aktion === "produktnummer-loeschen")?.koerper).toEqual({ passwort: SERVERPASSWORT });
    expect(await zeile.findByText(i18n.t("verwaltung.bank.fehlt"))).toBeInTheDocument();
  });
});
