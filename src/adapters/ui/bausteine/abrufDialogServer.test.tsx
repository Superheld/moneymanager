/** @vitest-environment jsdom */
// Der Abruf-Dialog im Server-Betrieb, gegen einen gefälschten `fetch`: dieselben Dialoge wie
// lokal — nur dass die PIN freiwillig ist (der Server hält eine), die TAN-Frage vom Server
// kommt und die getippte TAN dorthin zurückgeht, und die Prüfung eines Bankzugangs wieder da
// ist. Der echte Weg über HTTP steht in `server/abruf.test.ts` und `server/abrufclient.test.ts`.
//
// Alle Werte sind erfunden, auch die Bankleitzahl (Bereich 999999xx — es gibt sie nicht).

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));

import i18n from "../../../i18n/i18n";
import type { Bankzugang } from "../../../application";
import { betriebSetzen } from "../../dienstzugang";
import * as dienste from "../../dienste";
import { dekodieren, fehlerKodieren, kodieren } from "../../leitung/kodierung";
import { imUmschlag } from "../../../testwerkzeug/leitungsattrappe";
import { FachlicherFehler } from "../../../application";
import { sqliteBankzugangRepository } from "../../persistence/sqliteBankzugangRepositories";
import { frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { BankzugaengeScreen } from "../fints/BankzugaengeScreen";
import { AbrufDialog } from "./AbrufDialog";

let db: Database;
beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  betriebSetzen({ art: "server", adresse: "http://127.0.0.1:3999", token: "S".repeat(43) });
});
afterEach(() => {
  betriebSetzen({ art: "lokal" });
  vi.restoreAllMocks();
});

const ZUGANG: Bankzugang = { id: "z1", bezeichnung: "Kesselmann Bank", art: "fints", url: "https://fints.example/fints", blz: "99999901", benutzer: "10203040" };

/**
 * Die Aufrufe der Leitung beantwortet der Server im Prozess (`dienste` gegen die Test-Datenbank,
 * wie `leitungsattrappe`); die Abrufaufträge spielt der jeweilige Test.
 */
async function aufrufBeantworten(pfad: string, koerper: unknown): Promise<Response | null> {
  if (!pfad.startsWith("/api/aufruf/")) return null;
  const name = decodeURIComponent(pfad.replace("/api/aufruf/", ""));
  const aufruf = (dienste as unknown as Record<string, unknown>)[name];
  if (typeof aufruf !== "function") return new Response("{}", { status: 404 });
  return imUmschlag(name, aufruf as (...a: never[]) => unknown, koerper as unknown[]);
}

/** Ein Server, der einen Abruf mit einer TAN-Frage führt. */
function serverMitTanFrage() {
  const erhalten = { start: undefined as Record<string, unknown> | undefined, tan: undefined as string | undefined, frage: undefined as string | undefined };
  const aufrufe: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (eingabe, init) => {
    const pfad = new URL(String(eingabe)).pathname;
    aufrufe.push(pfad);
    const koerper = dekodieren(String(init?.body ?? "[]")) as Record<string, unknown>;
    const ok = (wert: unknown) => new Response(kodieren(wert), { status: 200 });
    const antwort = await aufrufBeantworten(pfad, koerper);
    if (antwort) return antwort;
    if (pfad === "/api/abruf/starten") {
      erhalten.start = koerper;
      return ok({ auftrag: "a1" });
    }
    if (pfad === "/api/abruf/stand") {
      const basis = { art: "abruf", zugangId: "z1", gestartetVon: "Handy" };
      if (erhalten.tan === undefined) return ok({ ...basis, zustand: "tanNoetig", frage: { id: "f1", text: "Gib die TAN 424242 ein.", decoupled: false } });
      return ok({
        ...basis,
        zustand: "fertig",
        ergebnis: {
          konten: [{ zahlungskontoId: "k1", bezeichnung: "Probekonto Ohlert", von: "2026-11-01", bis: "2026-12-06", format: "MT940", ergebnis: { eingelesen: 7, neu: 5, ergaenzt: 1, duplikate: 1 } }],
          depots: [],
        },
      });
    }
    if (pfad === "/api/abruf/tan") {
      erhalten.tan = String(koerper.tan);
      erhalten.frage = String(koerper.frage);
      return ok({});
    }
    return new Response("{}", { status: 404 });
  });
  return { erhalten, aufrufe };
}

describe("Abruf im Server-Betrieb", () => {
  it("die PIN ist freiwillig; die TAN-Frage kommt vom Server, die getippte TAN geht zurück, das Ergebnis erscheint", async () => {
    await sqliteBankzugangRepository.speichern(ZUGANG);
    const { erhalten, aufrufe } = serverMitTanFrage();
    const nutzer = userEvent.setup();
    rendere(<AbrufDialog onClose={() => {}} onFertig={() => {}} />);

    // Kein PIN-Pflichtfeld: das Feld sagt, dass eine am Server hinterlegte gilt.
    expect(await screen.findByText(i18n.t("bankabruf.feldPinServerHinweis"))).toBeInTheDocument();
    await nutzer.click(screen.getByRole("button", { name: i18n.t("konten.abruf.starten") }));

    // Die Frage des Servers steht im selben Dialog wie lokal.
    const dialog = within(await screen.findByText(/Gib die TAN 424242 ein/, undefined, { timeout: 5000 }).then((e) => e.closest("[role=dialog]") as HTMLElement));
    await nutzer.type(dialog.getByRole("textbox"), "424242");
    await nutzer.click(dialog.getByRole("button", { name: i18n.t("bankabruf.tanBestaetigen") }));

    expect(await screen.findByText("Probekonto Ohlert", undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(erhalten.tan).toBe("424242");
    expect(erhalten.frage).toBe("f1");
    // Der Auftrag trägt die Kennung des Zugangs, aber keine PIN (es wurde keine getippt) und nicht den Zugang selbst.
    expect(erhalten.start).toEqual({ art: "abruf", zugangId: "z1", heute: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    expect(aufrufe).not.toContain("/api/aufruf/bankAbrufen");
  }, 20000);

  it("ein Fehler des Servers erscheint als übersetzter Satz, nicht als roher Text", async () => {
    await sqliteBankzugangRepository.speichern(ZUGANG);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (eingabe, init) => {
      const pfad = new URL(String(eingabe)).pathname;
      const antwort = await aufrufBeantworten(pfad, dekodieren(String(init?.body ?? "[]")));
      if (antwort) return antwort;
      if (pfad === "/api/abruf/starten") {
        return new Response(`{"fehler":${fehlerKodieren(new FachlicherFehler("server.abruf.pinFehlt"))}}`, { status: 422 });
      }
      return new Response("{}");
    });
    const nutzer = userEvent.setup();
    rendere(<AbrufDialog onClose={() => {}} onFertig={() => {}} />);
    await screen.findByText(i18n.t("bankabruf.feldPinServerHinweis"));
    await nutzer.click(screen.getByRole("button", { name: i18n.t("konten.abruf.starten") }));
    expect(await screen.findByText(i18n.t("fehler.server.abruf.pinFehlt"))).toBeInTheDocument();
  });
});

describe("Prüfen im Server-Betrieb", () => {
  it("der Knopf „Prüfen“ ist da (er fehlte, solange der Abruf nicht über den Server ging)", async () => {
    await sqliteBankzugangRepository.speichern(ZUGANG);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (eingabe, init) => {
      const antwort = await aufrufBeantworten(new URL(String(eingabe)).pathname, dekodieren(String(init?.body ?? "[]")));
      return antwort ?? new Response(kodieren(null));
    });
    rendere(<BankzugaengeScreen />);
    await waitFor(() => expect(screen.getByRole("button", { name: i18n.t("bankzugaenge.pruefen") })).toBeInTheDocument());
    expect(screen.queryByText(/kommt noch/i)).toBeNull();
  });
});
