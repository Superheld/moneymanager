/** @vitest-environment jsdom */
// Die Spalte „Täglicher Abruf“ in den Bankzugängen: nur im Server-Betrieb (nur der Server ruft
// ohne Menschen ab), Vorgabe aus, umstellbar je Zugang. `fetch` ist gefälscht; die Aufrufe der
// Leitung tragen die Argumentliste kodiert im Körper.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));
vi.mock("../bausteine/neuladen", () => ({ oberflaecheNeuLaden: vi.fn() }));

import { frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { STANDARD_EINSTELLUNGEN, type Bankzugang } from "../../../application";
import { betriebSetzen } from "../../dienstzugang";
import { dekodieren, kodieren } from "../../leitung/kodierung";
import i18n from "../../../i18n/i18n";
import { BankzugaengeScreen } from "./BankzugaengeScreen";

let db: Database;
beforeAll(sqlLaden);
beforeEach(() => {
  vi.stubEnv("DEV", false);
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
});
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 30));
  vi.unstubAllEnvs();
  betriebSetzen({ art: "lokal" });
  vi.restoreAllMocks();
});

function leitung(zugaenge: Bankzugang[]) {
  const gespeichert: Bankzugang[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (eingabe, init) => {
    const u = String(eingabe);
    if (u.includes("/api/aufruf/bankzugaenge")) return new Response(kodieren(zugaenge), { status: 200 });
    if (u.includes("/api/aufruf/kontozuordnungen")) return new Response(kodieren([]), { status: 200 });
    if (u.includes("/api/aufruf/bankzugangSpeichern")) {
      const args = dekodieren(String((init as RequestInit).body)) as [Bankzugang];
      gespeichert.push(args[0]);
      return new Response(kodieren(undefined), { status: 200 });
    }
    return new Response(kodieren(STANDARD_EINSTELLUNGEN), { status: 200 });
  });
  return gespeichert;
}

const BANK: Bankzugang = { id: "z-1", bezeichnung: "Kesselmann Bank", art: "fints", url: "https://bank.example/fints", blz: "99999900", benutzer: "u" };

describe("Bankzugänge — Täglicher Abruf", () => {
  it("gibt es lokal nicht", async () => {
    betriebSetzen({ art: "lokal" });
    await (await import("../../persistence/sqliteBankzugangRepositories")).sqliteBankzugangRepository.speichern(BANK);
    rendere(<BankzugaengeScreen />);
    await screen.findByText("Kesselmann Bank");
    expect(screen.queryByText(i18n.t("taeglicherAbruf.spalte"))).toBeNull();
  });

  it("im Server-Betrieb: Vorgabe aus, und ein Klick schaltet ihn ein und speichert den Zugang", async () => {
    betriebSetzen({ art: "server", adresse: "https://pi.beispiel.ts.net", token: "T".repeat(43) });
    const gespeichert = leitung([BANK]);
    const nutzer = userEvent.setup();
    rendere(<BankzugaengeScreen />);
    const kaestchen = await screen.findByRole("checkbox", { name: /Kesselmann Bank/ });
    expect(kaestchen).not.toBeChecked();
    await nutzer.click(kaestchen);
    await waitFor(() => expect(gespeichert).toHaveLength(1));
    expect(gespeichert[0]).toMatchObject({ id: "z-1", taeglicherAbruf: true });
  });
});
