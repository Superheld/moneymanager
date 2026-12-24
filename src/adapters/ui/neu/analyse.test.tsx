/** @vitest-environment jsdom */
// Die Analyse im echten Rahmen, gegen die echte In-Memory-Datenbank mit dem erfundenen
// Spielstand. Ob die Zahlen stimmen, prüft `adapters/analyseseiten.test.ts`.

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
  const namen = ["ohneBudget", "ausgabenmonat", "ausgabenblatt", "ausgabenverlauf", "geldausblick", "monatsplan"] as const;
  return { ...echt, ...Object.fromEntries(namen.map((n) => [n, vi.fn(echt[n] as (...a: unknown[]) => unknown)])) };
});

import { geldFormatierenMitSymbol } from "../../../application";
import i18n from "../../../i18n/i18n";
import { frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { seedEinspielen } from "../../../testwerkzeug/seedDaten";
import * as dienste from "../../dienste";
import { gehe } from "./bausteine/verlauf";
import { NeueOberflaeche } from "./NeueOberflaeche";

const HEUTE = "2026-06-15";
const t = (k: string, w: Record<string, unknown> = {}) => String(i18n.t(k, w));
const glatt = (s: string | null | undefined) => (s ?? "").replace(/\s/g, " ");
const euro = (cent: number) => glatt(geldFormatierenMitSymbol(cent));
const spion = (f: unknown) => f as ReturnType<typeof vi.fn>;

let db: Database;
const alterScreen = vi.fn();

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
  act(() => gehe({ bereich: "analyse" }));
  vi.clearAllMocks();
  rendere(<NeueOberflaeche sperren={() => {}} onAlterScreen={alterScreen} />);
  return userEvent.setup();
}
type Nutzer = ReturnType<typeof userEvent.setup>;
const seite = async (u: Nutzer, s: string) => u.click(await screen.findByRole("tab", { name: t(`neu.seite.${s}`) }));
const text = () => glatt(document.querySelector(".n-seite:not([inert])")!.textContent);
const oberstes = () => {
  const alle = screen.getAllByRole("dialog");
  return alle[alle.length - 1];
};
const zeile = (name: string) => screen.findByRole("button", { name: new RegExp(`^${name}`) });

describe("Ausgaben", () => {
  it("zeigt den laufenden Monat gegen den Schnitt und blättert zurück", async () => {
    spielstand();
    const [juni, mai] = [await dienste.ausgabenmonat("2026-06", HEUTE), await dienste.ausgabenmonat("2026-05", HEUTE)];
    const u = oeffnen();
    expect(await screen.findByText(t("neu.analyse.bisHeute"))).toBeInTheDocument();
    expect(text()).toContain(euro(juni.gesamt.betrag));
    // Der Monat läuft noch: dass es bisher weniger ist, sagt nichts.
    expect(juni.gesamt.betrag).toBeLessThan(juni.gesamt.schnitt);
    expect(text()).not.toContain(t("neu.analyse.weniger", { schnitt: "", betrag: "" }).trim().split(" ").pop());
    expect(screen.getByRole("button", { name: t("neu.weiter") })).toHaveAttribute("aria-disabled", "true");

    await u.click(screen.getByRole("button", { name: t("neu.zurueck") }));
    await screen.findByText(t("neu.analyse.ausgegeben"));
    for (const z of mai.zeilen) {
      expect(text()).toContain(euro(Math.abs(z.betrag)));
      if (z.schnitt !== 0) expect(text()).toContain(euro(z.schnitt));
    }
    expect(text()).toContain(t("neu.analyse.strich", { count: 5 }));
  });

  it("eine Kategorie zeigt Verlauf, Unterkategorien und Buchungen, bis hinein in eine Buchung", async () => {
    spielstand();
    const mai = await dienste.ausgabenmonat("2026-05", HEUTE);
    let oben = mai.zeilen[0];
    let b = (await dienste.ausgabenblatt(oben.kategorieId, "2026-05", { ab: 0, anzahl: 20 }, HEUTE))!;
    for (const z of mai.zeilen) {
      if (b.unter.length > 1) break;
      oben = z;
      b = (await dienste.ausgabenblatt(z.kategorieId, "2026-05", { ab: 0, anzahl: 20 }, HEUTE))!;
    }
    const u = oeffnen();
    await screen.findByText(t("neu.analyse.bisHeute"));
    await u.click(screen.getByRole("button", { name: t("neu.zurueck") }));
    await screen.findByText(t("neu.analyse.ausgegeben"));
    await u.click(await zeile(oben.name));
    await waitFor(() => expect(glatt(oberstes().textContent)).toContain(t("neu.analyse.blatt.davon")));
    const inhalt = glatt(oberstes().textContent);
    for (const x of b.unter) expect(inhalt).toContain(euro(Math.abs(x.betrag)));
    expect(within(oberstes()).getByRole("list", { name: t("neu.analyse.blatt.verlauf", { symbol: "€" }) }).children).toHaveLength(6);

    const kind = b.unter.find((x) => !x.direkt && x.betrag !== 0)!;
    await u.click(within(oberstes()).getByRole("button", { name: new RegExp(`^${kind.name}`) }));
    expect(screen.getAllByRole("dialog", { hidden: true }).length).toBeGreaterThan(1);
    const buchungen = await waitFor(() => {
      const da = within(oberstes()).getByRole("heading", { name: t("neu.analyse.blatt.buchungen", { monat: "Mai 2026" }) }).closest("section")!;
      expect(within(oberstes()).getByRole("heading", { level: 2, name: kind.name })).toBeInTheDocument();
      return within(da).getAllByRole("button");
    });
    await u.click(buchungen[0]);
    expect(await screen.findByText(t("neu.buchung.kategorie"))).toBeInTheDocument();
  });

  it("zieht nach, wenn eine Buchung eine andere Kategorie bekommt", async () => {
    spielstand();
    const vorher = await dienste.ausgabenmonat("2026-06", HEUTE);
    oeffnen();
    await screen.findByText(t("neu.analyse.bisHeute"));
    const id = String(db.exec("SELECT id FROM ist_buchung WHERE kategorie_id = 'kat-lebensmittel' AND datum BETWEEN '2026-06-01' AND '2026-06-15' LIMIT 1")[0].values[0][0]);
    const { kategorieSetzen } = await import("../../dienstzugang");
    await act(async () => void (await kategorieSetzen([id], "kat-steuern")));
    const nachher = await dienste.ausgabenmonat("2026-06", HEUTE);
    const geaendert = nachher.zeilen.find((z) => vorher.zeilen.every((v) => v.kategorieId !== z.kategorieId || v.betrag !== z.betrag))!;
    await waitFor(() => expect(text()).toContain(euro(geaendert.betrag)));
  });
});

describe("Ohne Budget", () => {
  it("zugeklappt; aufgeklappt je Kategorie bis zur Buchung, und das neue Budget kennt die Kategorie", async () => {
    spielstand();
    db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, kategorie_id, charakter, quelle, notiz) VALUES ('frei', '2026-06-02', -3300, 'konto-giro', 'kat-steuern', 'Aufwand', 'manuell', 'Ohlert')");
    const [juni, mai] = [await dienste.ohneBudget("2026-06", HEUTE), await dienste.ohneBudget("2026-05", HEUTE)];
    const steuern = juni.zeilen.find((z) => z.kategorieId === "kat-steuern")!;
    const u = oeffnen();
    const auf = await screen.findByRole("button", { name: new RegExp(`^${t("neu.analyse.ohneBudget.titel")}`) });
    expect(spion(dienste.ohneBudget)).not.toHaveBeenCalled();
    await u.click(auf);
    await screen.findByText(t("neu.analyse.ohneBudget.text"));
    const teil = () => within(auf.parentElement!);
    expect(glatt(auf.parentElement!.textContent)).toContain(euro(juni.betrag));
    await u.click(teil().getByRole("button", { name: new RegExp(`^${steuern.name}`) }));

    const b = within(await screen.findByRole("dialog", { name: steuern.name }));
    expect(await b.findByRole("button", { name: /^Ohlert/ })).toBeInTheDocument();
    await u.click(b.getByRole("button", { name: t("neu.budgets.neu") }));
    const neu = within(await screen.findByRole("dialog", { name: t("neu.budgets.neu") }));
    expect(await neu.findByRole("combobox", { name: t("neu.budgets.wofuer") })).toHaveValue(steuern.name);
    await u.keyboard("{Escape}{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // Beim Blättern bleibt es aufgeklappt und zeigt den anderen Monat.
    await u.click(screen.getByRole("button", { name: t("neu.zurueck") }));
    await waitFor(() => expect(teil().getAllByRole("listitem")).toHaveLength(mai.zeilen.length + (mai.zeilen.length > 1 ? 1 : 0)));
    expect(spion(dienste.ohneBudget).mock.lastCall![0]).toBe("2026-05");
  });
});

describe("Verlauf", () => {
  it("zeigt je Monat drei Zahlen, die aufgehen, und wechselt mit einem Tipp", async () => {
    spielstand();
    const v = await dienste.ausgabenverlauf("6", HEUTE);
    const u = oeffnen();
    await seite(u, "verlauf");
    const letzter = v.abschnitte[5];
    expect(await screen.findByRole("heading", { name: "Mai 2026" })).toBeInTheDocument();
    for (const cent of [letzter.eingenommen, letzter.gekostet, letzter.uebrig, ...letzter.kosten.map((k) => k.betrag), v.schnitt.uebrig]) expect(text()).toContain(euro(cent));

    await u.click(screen.getByRole("button", { name: /^März 2026/ }));
    expect(screen.getByRole("heading", { name: "März 2026" })).toBeInTheDocument();
    expect(text()).toContain(euro(v.abschnitte[3].gekostet));
  });

  it("zwölf Monate und Jahre; ein angefangenes Jahr sagt, wie weit es reicht", async () => {
    spielstand();
    const u = oeffnen();
    await seite(u, "verlauf");
    await u.click(await screen.findByRole("button", { name: t("neu.analyse.spanne.12") }));
    await waitFor(() => expect(within(screen.getByRole("group", { name: t("neu.analyse.uebrig", { symbol: "€" }) })).getAllByRole("button")).toHaveLength(12));
    await u.click(screen.getByRole("button", { name: t("neu.analyse.spanne.jahre") }));
    expect(await screen.findByRole("heading", { name: t("neu.analyse.teil", { jahr: "2026", von: "Januar", bis: "Mai" }) })).toBeInTheDocument();
  });
});

describe("Ausblick", () => {
  it("zeigt das Monatsende mit der Zahl der Übersicht und jede Woche als Schätzung", async () => {
    spielstand();
    const [p, a] = [await dienste.monatsplan(HEUTE), await dienste.geldausblick(null, HEUTE)];
    const u = oeffnen();
    await seite(u, "ausblick");
    expect(await screen.findByText(t("neu.analyse.amMonatsende", { monat: "Juni" }))).toBeInTheDocument();
    const saeulen = within(await screen.findByRole("group", { name: t("neu.analyse.jeWoche", { symbol: "€" }) })).getAllByRole("button");
    expect(saeulen).toHaveLength(a.wochen.length);
    expect(saeulen.every((s) => s.querySelector("i")!.hasAttribute("data-kommt"))).toBe(true);
    expect(text()).toContain(euro(p.uebrig.ende));
    expect(text()).toContain(euro(a.wochen[0].ende));

    await u.click(saeulen[2]);
    const woche = document.querySelector(".n-liste[data-geplant]")!;
    for (const x of a.wochen[2].posten) expect(woche.textContent).toContain(x.bezeichnung);
    expect(glatt(woche.textContent)).toContain(euro(a.wochen[2].ende));
  });

  it("wechselt das Konto und warnt, wenn es ins Minus geht", async () => {
    spielstand();
    db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle, notiz) VALUES ('gross', '2026-06-10', -5000000, 'konto-giro', 'Aufwand', 'manuell', 'Dessloch')");
    const giro = await dienste.geldausblick("konto-giro", HEUTE);
    expect(giro.minusAb).toBeDefined();
    const u = oeffnen();
    await seite(u, "ausblick");
    const alle = await screen.findByRole("button", { name: t("neu.analyse.alleKonten") });
    expect(alle).toHaveAttribute("aria-pressed", "true");
    await u.click(screen.getByRole("button", { name: giro.konten.find((k) => k.id === "konto-giro")!.name }));
    await waitFor(() => expect(text()).toContain(euro(giro.wochen[0].ende)));
    expect(spion(dienste.geldausblick).mock.calls.pop()![0]).toBe("konto-giro");
    expect(document.querySelector(".n-falsch")).not.toBeNull();
  });
});

describe("Ohne Daten und mit Fehler", () => {
  it("jede Seite sagt, was hierher gehört", async () => {
    const u = oeffnen();
    expect(await screen.findByText(t("neu.analyse.leer"))).toBeInTheDocument();
    await seite(u, "verlauf");
    expect(await screen.findByText(t("neu.analyse.nochKeinMonat"))).toBeInTheDocument();
    await seite(u, "ausblick");
    expect(await screen.findByText(t("neu.analyse.keinKonto"))).toBeInTheDocument();
  });

  it.each([
    ["ausgaben", () => dienste.ausgabenmonat],
    ["verlauf", () => dienste.ausgabenverlauf],
    ["ausblick", () => dienste.geldausblick],
    ["ausblick", () => dienste.monatsplan],
  ] as const)("%s sagt, wenn es nicht geklappt hat, und holt es auf Wunsch noch einmal", async (s, aufruf) => {
    spielstand();
    const u = oeffnen();
    await screen.findByRole("tab", { name: t("neu.seite.verlauf") });
    act(() => gehe({ bereich: "uebersicht" }));
    spion(aufruf()).mockRejectedValueOnce(new Error("kaputt"));
    act(() => gehe({ bereich: "analyse" }));
    if (s !== "ausgaben") await seite(u, s);
    await u.click(within(await screen.findByRole("alert")).getByRole("button", { name: t("neu.fehler.nochmal") }));
    await waitFor(() => expect(screen.queryByText(t("neu.fehler.titel"))).toBeNull());
  });
});
