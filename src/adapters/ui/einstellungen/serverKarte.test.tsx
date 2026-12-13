/** @vitest-environment jsdom */
// Die Karte „Server“: anmelden, Code zeigen, Freigabe prüfen, einschalten, abmelden — und
// eine Adresse ausserhalb der erlaubten wird abgelehnt, bevor etwas das Netz berührt.
//
// `fetch` ist gefälscht (es gibt hier keinen Server; der echte Weg steht in
// `server/client.test.ts`), die lokale Datenbank ist echt (sql.js).

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));
const neuladen = vi.hoisted(() => ({ aufgerufen: vi.fn() }));
vi.mock("../bausteine/neuladen", () => ({ oberflaecheNeuLaden: neuladen.aufgerufen }));

import { frischeDb, pluginApi, registerWaehlen, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { aufrufantwort } from "../../../testwerkzeug/leitungsattrappe";
import { EinstellungenScreen } from "./EinstellungenScreen";
import { betriebSetzen } from "../../dienstzugang";
import { sqliteEinstellungenRepository } from "../../persistence/sqliteEinstellungenRepository";
import i18n from "../../../i18n/i18n";

let db: Database;

beforeAll(sqlLaden);
beforeEach(() => {
  // Vitest läuft mit `DEV` an; die Karte soll hier wie in der ausgelieferten App prüfen.
  // Der Entwicklungs-Build hat seinen eigenen Test unten.
  vi.stubEnv("DEV", false);
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  neuladen.aufgerufen.mockClear();
});
afterEach(() => {
  vi.unstubAllEnvs();
  betriebSetzen({ art: "lokal" });
  vi.restoreAllMocks();
});

const TOKEN = "K".repeat(43);
const ADRESSE = "https://pi.beispiel.ts.net";

/** Was der Server auf `/api/anmelden` und `/api/aufruf/…` antwortet — je Test gesetzt. */
function serverAttrappe(freigegeben: () => boolean) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (eingabe) => {
    const url = String(eingabe);
    if (url.endsWith("/api/anmelden")) {
      return new Response(JSON.stringify({ token: TOKEN, freigabecode: "ABC-DEF", wartezeitMinuten: 60 }), { status: 201 });
    }
    return freigegeben() ? aufrufantwort(null) : new Response('{"fehler":"nicht angemeldet"}', { status: 401 });
  });
}

async function karteOeffnen() {
  const nutzer = userEvent.setup();
  rendere(<EinstellungenScreen />);
  await registerWaehlen(nutzer, i18n.t("einstellungen.app.titel"));
  await screen.findByText(i18n.t("server.erklaerung"));
  return nutzer;
}

async function anmelden(nutzer: ReturnType<typeof userEvent.setup>, adresse = ADRESSE) {
  await nutzer.type(screen.getByLabelText(i18n.t("server.adresse")), adresse);
  await nutzer.click(screen.getByRole("button", { name: i18n.t("server.anmelden") }));
}

describe("Karte Server", () => {
  it("lehnt eine Adresse ausserhalb der erlaubten ab, bevor etwas das Netz berührt", async () => {
    const netz = serverAttrappe(() => true);
    const nutzer = await karteOeffnen();
    await anmelden(nutzer, "https://example.org");
    expect(await screen.findByRole("alert")).toHaveTextContent(i18n.t("server.adresseAbgelehnt.nichtErlaubt"));
    expect(netz).not.toHaveBeenCalled();
    // Und nichts steht im Bestand.
    expect(await sqliteEinstellungenRepository.lesen()).not.toHaveProperty("server.token");
  });

  it("im Entwicklungs-Build lehnt sie eine Tailnet-Adresse mit eigenem Grund ab, ohne das Netz zu berühren", async () => {
    vi.stubEnv("DEV", true);
    const netz = serverAttrappe(() => true);
    const nutzer = await karteOeffnen();
    await anmelden(nutzer, ADRESSE);
    expect(await screen.findByRole("alert")).toHaveTextContent(i18n.t("server.adresseAbgelehnt.entwicklung"));
    expect(netz).not.toHaveBeenCalled();
    expect(await sqliteEinstellungenRepository.lesen()).not.toHaveProperty("server.token");
  });

  it("der Weg: anmelden, Code und Befehl, Freigabe prüfen, einschalten, abmelden", async () => {
    let frei = false;
    const netz = serverAttrappe(() => frei);
    const nutzer = await karteOeffnen();

    await anmelden(nutzer);
    // Der Code steht gross da, darunter der Befehl zum Kopieren.
    expect(await screen.findByTestId("freigabecode")).toHaveTextContent("ABC-DEF");
    expect(screen.getByTestId("freigabebefehl")).toHaveTextContent("docker exec <container> node server.mjs geraete freigeben ABC-DEF");
    // Gerätename vorbelegt: er ging mit.
    const anmeldeAufruf = netz.mock.calls[0]!;
    expect(JSON.parse(String((anmeldeAufruf[1] as RequestInit).body))).toEqual({ geraetename: i18n.t("server.geraetenameVorgabe") });
    // Im lokalen, verschlüsselten Bestand — nicht im Browser-Speicher.
    const kv = await sqliteEinstellungenRepository.lesen();
    expect(kv["server.token"]).toBe(TOKEN);
    expect(kv["server.adresse"]).toBe(ADRESSE);
    expect(window.localStorage.length).toBe(0);
    // Noch kein Schalter: das Gerät wartet.
    expect(screen.queryByRole("switch", { name: i18n.t("server.schalter") })).toBeNull();

    // Kein Nachfragen im Hintergrund: seit dem Anmelden ging genau ein Aufruf hinaus.
    expect(netz).toHaveBeenCalledTimes(1);

    await nutzer.click(screen.getByRole("button", { name: i18n.t("server.pruefen") }));
    expect(await screen.findByText(i18n.t("server.nochNicht"))).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: i18n.t("server.schalter") })).toBeNull();

    frei = true;
    await nutzer.click(screen.getByRole("button", { name: i18n.t("server.pruefen") }));
    const schalter = await screen.findByRole("switch", { name: i18n.t("server.schalter") });
    expect(schalter).not.toBeChecked();
    // Der Code ist erledigt.
    expect(screen.queryByTestId("freigabecode")).toBeNull();

    await nutzer.click(schalter);
    await waitFor(() => expect(neuladen.aufgerufen).toHaveBeenCalledTimes(1));
    expect((await sqliteEinstellungenRepository.lesen())["server.betrieb"]).toBe("an");

    await nutzer.click(screen.getByRole("button", { name: i18n.t("server.abmelden") }));
    await waitFor(() => expect(screen.getByLabelText(i18n.t("server.adresse"))).toBeInTheDocument());
    const danach = await sqliteEinstellungenRepository.lesen();
    expect(danach["server.token"]).toBe("");
    expect(danach["server.adresse"]).toBe("");
    // Wer mit dem Server gearbeitet hat, sieht danach wieder den eigenen Bestand: Neuladen.
    expect(neuladen.aufgerufen).toHaveBeenCalledTimes(2);
  });

  it("zeigt den Fehler des Servers mit eigenem Satz, wenn er nicht antwortet", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("kein Netz"));
    const nutzer = await karteOeffnen();
    await anmelden(nutzer);
    expect(await screen.findByRole("alert")).toHaveTextContent(i18n.t("server.fehler.netz"));
    expect(await sqliteEinstellungenRepository.lesen()).not.toHaveProperty("server.token");
  });

  it("das Token steht nirgends auf dem Bildschirm", async () => {
    serverAttrappe(() => true);
    const nutzer = await karteOeffnen();
    await anmelden(nutzer);
    await screen.findByTestId("freigabecode");
    expect(document.body.textContent).not.toContain(TOKEN);
  });
});
