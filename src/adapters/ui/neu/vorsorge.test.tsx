/** @vitest-environment jsdom */
// Die Vorsorge im echten Rahmen, gegen die echte In-Memory-Datenbank mit dem erfundenen
// Spielstand. Ob die Zahlen stimmen, prüft `adapters/vorsorgeseiten.test.ts`.

import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));
vi.mock("../../dienste", async (importOriginal) => {
  const echt = await importOriginal<typeof import("../../dienste")>();
  const namen = ["vorsorgeueberblick", "vorsorgedetails", "vorsorgeAendern", "vorsorgeAnnahmeLoeschen", "vorsorgezielFestlegen", "vorsorgezielLoeschen"] as const;
  return { ...echt, ...Object.fromEntries(namen.map((n) => [n, vi.fn(echt[n] as (...a: unknown[]) => unknown)])) };
});

import { geldFormatierenMitSymbol } from "../../../application";
import i18n from "../../../i18n/i18n";
import { auswahlWaehlen, frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { seedEinspielen } from "../../../testwerkzeug/seedDaten";
import * as dienste from "../../dienste";
import { gehe } from "./bausteine/verlauf";
import { NeueOberflaeche } from "./NeueOberflaeche";

const HEUTE = "2026-06-15";
const t = (k: string, w: Record<string, unknown> = {}) => String(i18n.t(k, w));
const glatt = (s: string | null | undefined) => (s ?? "").replace(/\s/g, " ");
const euro = (cent: number) => glatt(geldFormatierenMitSymbol(cent));
const spion = (f: unknown) => f as ReturnType<typeof vi.fn>;
const aufrufe = (f: unknown) => spion(f).mock.calls;

let db: Database;
const alterScreen = vi.fn();
const reihe = () => db.exec("SELECT ab_monat, ziel_monat, wunsch_monatlich, rente_monatlich, entnahme_monate, rendite_bp FROM vorsorgeziel_annahme ORDER BY ab_monat")[0]?.values ?? [];

beforeAll(sqlLaden);
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 5, 15, 12) });
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  alterScreen.mockClear();
  act(() => gehe({ bereich: "uebersicht" }));
  await new Promise((r) => setTimeout(r, 20));
});
afterEach(() => {
  vi.useRealTimers();
});

const spielstand = () => seedEinspielen(db, new Date(2026, 5, 15));

function oeffnen() {
  act(() => gehe({ bereich: "vorsorge" }));
  vi.clearAllMocks();
  rendere(<NeueOberflaeche sperren={() => {}} onAlterScreen={alterScreen} />);
  return userEvent.setup();
}

const blaetter = () => screen.queryAllByRole("dialog");
const blatt = async (titel: string) => within(await screen.findByRole("dialog", { name: titel }));
const geldfeld = (b: Awaited<ReturnType<typeof blatt>>, schluessel: string) => b.getByRole("textbox", { name: t("neu.inWaehrung", { name: t(schluessel), symbol: "€" }) });
const renditefeld = (b: Awaited<ReturnType<typeof blatt>>) => b.getByRole("textbox", { name: t("neu.inWaehrung", { name: t("neu.vorsorge.renditeFeld"), symbol: "%" }) });
const schreibe = async (u: ReturnType<typeof userEvent.setup>, feld: HTMLElement, text: string) => {
  await u.clear(feld);
  await u.type(feld, text);
};

async function aendern(aufgeklappt = true) {
  const u = oeffnen();
  await u.click(await screen.findByRole("button", { name: new RegExp(`^${t("neu.vorsorge.rechnung")}`) }));
  await u.click((await blatt(t("neu.vorsorge.rechnung"))).getByRole("button", { name: t("neu.bearbeiten", { name: t("neu.vorsorge.rechnung") }) }));
  const b = await blatt(t("neu.vorsorge.aendern"));
  if (aufgeklappt) await u.click(b.getByRole("button", { name: new RegExp(`${t("neu.aendern")}$`) }));
  return { u, b, speichern: () => u.click(b.getByRole("button", { name: t("neu.speichern") })) };
}

describe("Stand", () => {
  it("sagt, ob es reicht, was da ist und was dazukommt; die Rechnung liegt dahinter und geht auf", async () => {
    spielstand();
    const s = (await dienste.vorsorgeueberblick(HEUTE))!;
    const u = oeffnen();
    expect(await screen.findByText(t("neu.vorsorge.gedeckt", { jahr: "2048" }))).toBeInTheDocument();
    const text = glatt(document.querySelector("main")!.textContent);
    expect(text).toContain(`${s.aussicht.prozent} %`);
    expect(text).toContain(glatt(t("neu.vorsorge.mitMehr", { betrag: euro(s.aussicht.mehr!) })));
    expect(text).toContain(t("neu.vorsorge.angelegt") + euro(s.angelegt));
    expect(text).toContain(t("neu.vorsorge.jeMonat") + euro(0));
    await u.click(screen.getByRole("button", { name: new RegExp(`^${t("neu.vorsorge.rechnung")}`) }));
    await blatt(t("neu.vorsorge.rechnung"));
    const rechnung = glatt(screen.getByRole("dialog").textContent);
    for (const cent of [s.annahme.wunschMonatlich, s.stand.luecke, s.stand.kapitalbedarf, s.stand.hochgerechnet, s.aussicht.zusammen, -s.aussicht.uebrig, s.aussicht.monatlich]) expect(rechnung).toContain(euro(cent));
    expect(rechnung).toContain(t("neu.vorsorge.fehlt"));
  });

  it("zieht nach, wenn ein Sparplan dazukommt, und sagt dann, dass es reicht", async () => {
    spielstand();
    oeffnen();
    await screen.findByText(t("neu.vorsorge.gedeckt", { jahr: "2048" }));
    const { vertragErstellen } = await import("../../dienstzugang");
    await act(async () => void (await vertragErstellen({ name: "Ohlert", art: "umbuchung", betrag: 90000, rhythmus: "monatlich", naechste: "2026-06-28", kontoId: "konto-giro", nachKontoId: "konto-vorsorge" }, HEUTE)));
    expect(await screen.findByText(t("neu.vorsorge.reicht"))).toBeInTheDocument();
    expect(glatt(document.querySelector("main")!.textContent)).toContain(euro(90000));
  });

  it("ist der Zeitpunkt da und fehlt etwas, steht keine Rate da", async () => {
    spielstand();
    db.run("UPDATE vorsorgeziel_annahme SET ziel_monat = '2026-06'");
    oeffnen();
    expect(await screen.findByText(t("neu.vorsorge.zuSpaet"))).toBeInTheDocument();
  });

  it.each([
    ["Stand", null, (): unknown => dienste.vorsorgeueberblick, t("neu.vorsorge.gedeckt", { jahr: "2048" })],
    ["Details", "details", (): unknown => dienste.vorsorgedetails, "Kapitalversicherung"],
  ] as const)("%s sagt, wenn es nicht geklappt hat, und holt es auf Wunsch noch einmal", async (_n, reiter, aufruf, danach) => {
    spielstand();
    const u = oeffnen();
    if (!reiter) {
      act(() => gehe({ bereich: "uebersicht" }));
      spion(aufruf()).mockRejectedValueOnce(new Error("kaputt"));
      act(() => gehe({ bereich: "vorsorge" }));
    } else {
      spion(aufruf()).mockRejectedValueOnce(new Error("kaputt"));
      await u.click(await screen.findByRole("tab", { name: t(`neu.seite.${reiter}`) }));
    }
    await u.click(within(await screen.findByRole("alert")).getByRole("button", { name: t("neu.fehler.nochmal") }));
    expect(await screen.findByText(danach)).toBeInTheDocument();
  });
});

describe("Einrichten", () => {
  it("leer führt ins Formular; es fragt alles, belegt keine Rendite vor und legt genau das an", async () => {
    const u = oeffnen();
    await u.click(await screen.findByRole("button", { name: t("neu.vorsorge.neu") }));
    const b = await blatt(t("neu.vorsorge.neu"));
    expect(renditefeld(b)).toHaveValue("");
    await u.click(b.getByRole("button", { name: t("neu.speichern") }));
    expect(await b.findAllByText(t("neu.fehlt"))).toHaveLength(4);
    await u.type(geldfeld(b, "neu.vorsorge.wasWillstDu"), "2.500");
    await u.type(b.getByRole("textbox", { name: t("neu.vorsorge.jahrFeld") }), "2015");
    await u.type(b.getByRole("textbox", { name: t("neu.vorsorge.jahreFeld") }), "25");
    await u.type(renditefeld(b), "2,5");
    await u.click(b.getByRole("button", { name: t("neu.speichern") }));
    expect(await b.findByRole("alert")).toHaveTextContent(t("neu.vorsorge.jahrGeht", { von: 2026, bis: 2106 }));
    expect(aufrufe(dienste.vorsorgezielFestlegen)).toHaveLength(0);
    await schreibe(u, b.getByRole("textbox", { name: t("neu.vorsorge.jahrFeld") }), "2053");
    await u.dblClick(b.getByRole("button", { name: t("neu.speichern") }));
    await waitFor(() => expect(blaetter()).toHaveLength(0));
    expect(aufrufe(dienste.vorsorgezielFestlegen)).toHaveLength(1);
    expect(reihe()).toEqual([["2026-06", "2053-01", 250000, 0, 300, 250]]);
    expect(await screen.findByText(t("neu.vorsorge.gedeckt", { jahr: "2053" }))).toBeInTheDocument();
  });
});

describe("Ändern", () => {
  it("nur der Wunsch, ab diesem Monat; die Rechnung darunter zieht nach", async () => {
    spielstand();
    const vorher = reihe();
    const { u, b, speichern } = await aendern(false);
    await schreibe(u, geldfeld(b, "neu.vorsorge.wasWillstDu"), "2.000");
    await speichern();
    await waitFor(() => expect(blaetter()).toHaveLength(1));
    expect(aufrufe(dienste.vorsorgeAendern)).toEqual([["vorsorge-1", { abMonat: "2026-06", wunschMonatlich: 200000 }]]);
    expect(reihe().slice(0, 2)).toEqual(vorher);
    await waitFor(() => expect(glatt(screen.getByRole("dialog").textContent)).toContain(euro(200000)));
  });

  it("ein früherer Monat zeigt, was damals galt, und sagt, bis wann die Änderung reicht", async () => {
    spielstand();
    const { u, b, speichern } = await aendern();
    expect(renditefeld(b)).toHaveValue("2,5");
    await auswahlWaehlen(u, t("neu.vorsorge.giltAb"), "Januar 2026");
    expect(renditefeld(b)).toHaveValue("3,5");
    expect(b.getByText(t("neu.vorsorge.dannWieder", { monat: "März 2026" }))).toBeInTheDocument();
    await schreibe(u, renditefeld(b), "3");
    await schreibe(u, geldfeld(b, "neu.vorsorge.renteFeld"), "1.400");
    await speichern();
    await waitFor(() => expect(blaetter()).toHaveLength(1));
    expect(aufrufe(dienste.vorsorgeAendern)).toEqual([["vorsorge-1", { abMonat: "2026-01", renteMonatlich: 140000, renditeBp: 300 }]]);
  });

  it("ohne Änderung wird nichts geschrieben, und ein Fehler bleibt im Formular stehen", async () => {
    spielstand();
    const { u, b, speichern } = await aendern();
    await schreibe(u, renditefeld(b), "20");
    await speichern();
    expect(await b.findByRole("alert")).toHaveTextContent(t("fehler.vorsorge.renditeUngueltig"));
    await schreibe(u, renditefeld(b), "2,5");
    spion(dienste.vorsorgeAendern).mockClear();
    await speichern();
    await waitFor(() => expect(blaetter()).toHaveLength(1));
    expect(aufrufe(dienste.vorsorgeAendern)).toHaveLength(0);
  });

  it("nimmt einen Eintrag zurück; der letzte bietet es nicht an", async () => {
    spielstand();
    const { u, b } = await aendern();
    await u.click(b.getByRole("button", { name: new RegExp(`^${t("neu.vorsorge.abMonat", { monat: "März 2026" })}`) }));
    const frage = await blatt(t("neu.vorsorge.eintragEntfernen"));
    await u.dblClick(frage.getByRole("button", { name: t("neu.entfernen") }));
    await waitFor(() => expect(reihe()).toHaveLength(1));
    expect(aufrufe(dienste.vorsorgeAnnahmeLoeschen)).toEqual([["vorsorge-1", "2026-03", HEUTE]]);
    await waitFor(() => expect(b.queryByRole("heading", { name: t("neu.vorsorge.bisher") })).toBeNull());
  });

  it("entfernt die Vorsorge erst nach der Rückfrage, und die Konten bleiben", async () => {
    spielstand();
    const { u, b } = await aendern();
    await u.click(b.getByRole("button", { name: t("neu.vorsorge.entfernen") }));
    const frage = await blatt(t("neu.vorsorge.wirklich"));
    expect(aufrufe(dienste.vorsorgezielLoeschen)).toHaveLength(0);
    await u.click(frage.getByRole("button", { name: t("neu.vorsorge.entfernen") }));
    await waitFor(() => expect(blaetter()).toHaveLength(0));
    expect(await screen.findByText(t("neu.vorsorge.leer"))).toBeInTheDocument();
    expect(reihe()).toHaveLength(0);
  });
});

describe("Details", () => {
  const details = async () => {
    const u = oeffnen();
    await u.click(await screen.findByRole("tab", { name: t("neu.seite.details") }));
    await screen.findByText("Kapitalversicherung");
    return u;
  };

  it("zeigt, was zählt, und ändert es im Blatt des Vermögens", async () => {
    spielstand();
    // Das Verrechnungskonto verliert seine Klasse: es steht da, zählt aber nicht.
    db.run("UPDATE zahlungskonto SET klasse = 'liquide' WHERE id = 'konto-fall-verrechnung'");
    const u = await details();
    const konto = screen.getByRole("button", { name: /^Konto Depotbank/ });
    expect(konto).toHaveTextContent(t("neu.vorsorge.zaehltNicht"));
    expect(konto.closest("li")).toHaveAttribute("data-tiefe", "1");
    expect(within(screen.getByRole("list", { name: t("neu.vorsorge.verlauf", { symbol: "€" }) })).getAllByRole("listitem")).toHaveLength(6);
    await u.click(screen.getByRole("button", { name: t("neu.vorsorge.wasZaehlt") }));
    const wahl = await blatt(t("neu.vermoegen.wahlVorsorge.titel"));
    await u.click(await wahl.findByRole("button", { name: /^Kapitalversicherung/ }));
    await u.click(wahl.getByRole("button", { name: t("neu.schliessen") }));
    await waitFor(() => expect(screen.queryByText("Kapitalversicherung")).toBeNull());
    expect(alterScreen).not.toHaveBeenCalled();
  });

  it("öffnet den Vertrag, der einzahlt, und das Konto", async () => {
    spielstand();
    await dienste.vertragErstellen({ name: "Ohlert", art: "umbuchung", betrag: 9000, rhythmus: "monatlich", naechste: "2026-06-28", kontoId: "konto-giro", nachKontoId: "konto-vorsorge" }, HEUTE);
    const u = await details();
    await u.click(screen.getByRole("button", { name: /^Ohlert/ }));
    const v = await blatt("Ohlert");
    await u.click(v.getByRole("button", { name: t("neu.schliessen") }));
    await u.click(screen.getByRole("button", { name: /^Altersvorsorge/ }));
    expect(await screen.findByRole("heading", { level: 1, name: t("neu.bereich.konten") })).toBeInTheDocument();
  });
});
