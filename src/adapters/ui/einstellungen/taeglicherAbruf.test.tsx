/** @vitest-environment jsdom */
// „Täglicher Abruf“ in „Server verwalten“ und die Frage beim Einrichten / Umstellen am Zugang.
// `fetch` ist gefälscht (der echte Weg gegen einen echten Server steht in
// `server/zeitplan.test.ts`); der Test hält fest, was die Oberfläche zeigt und schickt.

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
import { TaeglicherAbrufFrage } from "../bausteine/TaeglicherAbrufFrage";
import { TaeglicherAbrufKarte } from "./TaeglicherAbrufKarte";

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

interface Aufruf {
  aktion: string;
  koerper: Record<string, unknown>;
}

function zeitplanserver() {
  const stand = {
    an: true,
    uhrzeit: "06:00",
    produktnummerFehlt: false,
    zugaenge: [
      { zugangId: "z-a", bezeichnung: "Testbank A", taeglich: true, laufAm: "2026-12-07T05:00:00.000Z", ergebnis: "freigabeNoetig", fehler: null, freigabeSeit: "2026-12-07T05:00:00.000Z" },
      { zugangId: "z-b", bezeichnung: "Testbank B", taeglich: false, laufAm: null, ergebnis: null, fehler: null, freigabeSeit: null },
    ],
  };
  const aufrufe: Aufruf[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (eingabe, init) => {
    const u = String(eingabe);
    if (!u.includes("/api/verwaltung/")) return new Response(kodieren(STANDARD_EINSTELLUNGEN), { status: 200 });
    const aktion = u.split("/api/verwaltung/")[1]!;
    const k = JSON.parse(String((init as RequestInit).body ?? "{}")) as Record<string, unknown>;
    aufrufe.push({ aktion, koerper: k });
    if (aktion === "zeitplan-setzen") {
      if (typeof k.an === "boolean") stand.an = k.an;
      if (typeof k.uhrzeit === "string") stand.uhrzeit = k.uhrzeit;
      if (typeof k.zugang === "string") {
        const z = stand.zugaenge.find((x) => x.zugangId === k.zugang)!;
        z.taeglich = k.taeglich as boolean;
        if (!z.taeglich) z.freigabeSeit = null;
      }
    }
    return new Response(JSON.stringify(stand), { status: 200 });
  });
  return aufrufe;
}

describe("Server verwalten — Täglicher Abruf", () => {
  it("zeigt Schalter, Uhrzeit und je Zugang Schalter und letzten Lauf", async () => {
    zeitplanserver();
    rendere(<TaeglicherAbrufKarte />);
    const a = within(await screen.findByTestId("taeglich-z-a"));
    expect(a.getByRole("checkbox", { name: /Testbank A/ })).toBeChecked();
    expect(a.getByText(i18n.t("taeglicherAbruf.ergebnis.freigabeNoetig"))).toBeInTheDocument();
    const b = within(screen.getByTestId("taeglich-z-b"));
    expect(b.getByRole("checkbox", { name: /Testbank B/ })).not.toBeChecked();
    expect(b.getByText(i18n.t("taeglicherAbruf.nochNie"))).toBeInTheDocument();
    expect(screen.getByDisplayValue("06:00")).toBeInTheDocument();
  });

  it("stellt die Uhrzeit um und schaltet einen Zugang um — ohne Passwort", async () => {
    const aufrufe = zeitplanserver();
    const nutzer = userEvent.setup();
    rendere(<TaeglicherAbrufKarte />);
    const feld = await screen.findByDisplayValue("06:00");
    await nutzer.clear(feld);
    await nutzer.type(feld, "07:30");
    await nutzer.click(screen.getByRole("button", { name: i18n.t("taeglicherAbruf.uhrzeitSetzen") }));
    await waitFor(() => expect(aufrufe.some((a) => a.aktion === "zeitplan-setzen" && a.koerper.uhrzeit === "07:30")).toBe(true));

    await nutzer.click(within(screen.getByTestId("taeglich-z-b")).getByRole("checkbox", { name: /Testbank B/ }));
    await waitFor(() => expect(aufrufe).toContainEqual({ aktion: "zeitplan-setzen", koerper: { zugang: "z-b", taeglich: true } }));
    expect(aufrufe.every((a) => !("passwort" in a.koerper))).toBe(true);
  });
});

describe("Beim Einrichten", () => {
  it("fragt „Täglich automatisch abrufen?“ mit beiden Sätzen, wann es passt und wann nicht; Vorgabe aus", async () => {
    zeitplanserver();
    const aenderung = vi.fn();
    const nutzer = userEvent.setup();
    rendere(<TaeglicherAbrufFrage an={false} aufAendern={aenderung} />);
    const kaestchen = await screen.findByRole("checkbox", { name: i18n.t("taeglicherAbruf.frage") });
    expect(kaestchen).not.toBeChecked();
    expect(screen.getByText(i18n.t("taeglicherAbruf.hinweis"))).toBeInTheDocument();
    await nutzer.click(kaestchen);
    expect(aenderung).toHaveBeenCalledWith(true);
  });
});
