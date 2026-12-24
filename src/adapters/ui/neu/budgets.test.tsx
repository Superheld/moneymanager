/** @vitest-environment jsdom */
// Die Budgets im echten Rahmen, gegen die echte In-Memory-Datenbank mit dem erfundenen
// Spielstand: mit Daten, leer, mit Fehler, mit Doppeltipp, und dass jede Handlung genau das
// schreibt, was sie sagt. Ob die Zahlen stimmen, prüft `adapters/budgetseiten.test.ts`.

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
  const namen = [
    "budgetsstand", "budgetjahr", "budgetdetails", "budgetbedarf", "budgetliste", "budgetblatt", "budgetwahl", "budgetannahme", "budgetErstellen", "budgetAendern",
    "budgetLoeschen", "budgetBetragLoeschen", "budgetvorschlagVerwerfen", "uebertragvorschlagVerwerfen", "buchungenAbhaken",
  ] as const;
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
const gezaehlt = (f: unknown) => spion(f).mock.calls.length;
const seite = () => document.querySelector<HTMLElement>("main")!;

let db: Database;
const reihen = (sql: string) => db.exec(sql)[0]?.values ?? [];
const betraege = (id: string) => reihen(`SELECT ab_monat, betrag FROM budget_betrag WHERE budget_id = '${id}' ORDER BY ab_monat`);

beforeAll(sqlLaden);
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 5, 15, 12) });
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  act(() => gehe({ bereich: "uebersicht" }));
  await new Promise((r) => setTimeout(r, 20));
});
afterEach(() => {
  vi.useRealTimers();
});

const spielstand = () => seedEinspielen(db, new Date(2026, 5, 15));

function oeffnen(bereich: Parameters<typeof gehe>[0]["bereich"] = "budgets") {
  act(() => gehe({ bereich }));
  vi.clearAllMocks();
  rendere(<NeueOberflaeche sperren={() => {}} />);
  return userEvent.setup();
}

const knopf = (name: string) => screen.findByRole("button", { name: new RegExp(name) });
const blaetter = () => screen.queryAllByRole("dialog");
/** Das oberste Blatt mit diesem Titel. */
const blatt = async (titel: string) => within(await screen.findByRole("dialog", { name: titel }));

async function budgetOeffnen(name: string) {
  const u = oeffnen();
  await u.click(await within(await screen.findByRole("main")).findByRole("button", { name: new RegExp(`^${name}`) }));
  const b = await blatt(name);
  await b.findByRole("heading", { name: t("neu.budgets.blatt.buchungen", { monat: "Juni" }) });
  return { u, b };
}

async function aendern(name: string) {
  const { u, b } = await budgetOeffnen(name);
  await u.click(b.getByRole("button", { name: t("neu.bearbeiten", { name }) }));
  return { u, b: await blatt(t("neu.budgets.aendern", { name })) };
}

/** Klappt die Annahmen eines Formulars auf. */
const aufklappen = async (u: ReturnType<typeof userEvent.setup>, b: Awaited<ReturnType<typeof blatt>>) =>
  u.click(b.getByRole("button", { name: new RegExp(`${t("neu.aendern")}$`) }));

const feld = (b: Awaited<ReturnType<typeof blatt>>, schluessel: string) => b.getByRole("textbox", { name: t("neu.inWaehrung", { name: t(schluessel), symbol: "€" }) });

function buche(id: string, kategorie: string, betrag = -500, ansehen = 1, datum = "2026-06-14") {
  db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, kategorie_id, charakter, quelle, notiz, zu_pruefen) VALUES (?, ?, ?, 'konto-giro', ?, 'Aufwand', 'manuell', ?, ?)", [id, datum, betrag, kategorie, `Name ${id}`, ansehen]);
}

describe("Stand", () => {
  it("zeigt beide Arten getrennt, mit den Summen darüber", async () => {
    spielstand();
    const s = await dienste.budgetsstand(HEUTE);
    oeffnen();
    const monatlich = within((await screen.findByRole("heading", { name: t("neu.budgets.monatlich") })).closest("section")!);
    const sammelnd = within(screen.getByRole("heading", { name: t("neu.budgets.uebertrag") }).closest("section")!);
    expect(monatlich.getAllByRole("listitem")).toHaveLength(s.monatlich.length);
    expect(sammelnd.getAllByRole("listitem")).toHaveLength(s.sammelnd.length);
    const text = glatt(seite().textContent);
    expect(text).toContain(t("neu.budgets.summeOffen") + euro(s.offen));
    expect(text).toContain(t("neu.budgets.summeAngespart") + euro(s.angespart));
    for (const b of s.monatlich) expect(glatt(monatlich.getByRole("button", { name: new RegExp(`^${b.name}`) }).textContent)).toContain(euro(b.verbraucht > b.betrag ? b.verbraucht - b.betrag : b.offen));
    for (const b of s.sammelnd) {
      const z = glatt(sammelnd.getByRole("button", { name: new RegExp(`^${b.name}`) }).textContent);
      expect(z).toContain(b.imMinus ? euro(b.imMinus) + t("neu.budgets.imMinus") : euro(b.angespart) + t("neu.budgets.angespart"));
    }
  });

  it("rückt ein Unterbudget ein, und eines, das erst beginnt, sagt das", async () => {
    spielstand();
    await dienste.budgetErstellen({ wofuer: { kategorieId: "kat-steuern" }, art: "monatlich", betrag: 5000, kontoId: "konto-giro", abMonat: "2026-08" });
    db.run("UPDATE kategorie SET eltern_id = 'kat-gesundheit' WHERE id = 'kat-steuern'");
    oeffnen();
    const z = (await screen.findByText(/^Steuern/)).closest("li")!;
    expect(z).toHaveAttribute("data-tiefe", "1");
    expect(z).toHaveTextContent(t("neu.budgets.beginnt", { monat: "August 2026" }));
  });

  it("leer: ein Satz und „Neues Budget“; ohne Konto führt das Formular zuerst dorthin", async () => {
    const u = oeffnen();
    expect(await screen.findByText(t("neu.budgets.leer"))).toBeInTheDocument();
    await u.click(await knopf(t("neu.budgets.neu")));
    await u.click(await (await blatt(t("neu.budgets.neu"))).findByRole("button", { name: t("neu.konten.leerKnopf") }));
    expect(await blatt(t("neu.konto.neu"))).toBeTruthy();
  });

  it.each([
    ["Stand", null, () => dienste.budgetsstand],
    ["das Jahr", "details", () => dienste.budgetjahr],
    ["der Monat", "details", () => dienste.budgetdetails],
    ["die Konten", "details", () => dienste.budgetbedarf],
    ["Alle", "alle", () => dienste.budgetliste],
  ] as const)("%s sagt, wenn es nicht geklappt hat, und holt es auf Wunsch noch einmal", async (_n, reiter, aufruf) => {
    spielstand();
    oeffnen("aufgaben");
    spion(aufruf()).mockRejectedValueOnce(new Error("kaputt"));
    const u = userEvent.setup();
    act(() => gehe({ bereich: "budgets" }));
    if (reiter) await u.click(await screen.findByRole("tab", { name: t(`neu.seite.${reiter}`) }));
    await u.click(within(await screen.findByRole("alert")).getByRole("button", { name: t("neu.fehler.nochmal") }));
    expect((await screen.findAllByText("Lebensmittel")).length).toBeGreaterThan(0);
  });
});

describe("Vorschläge", () => {
  it("Nein merkt sich genau den einen, auch beim Doppeltipp; der nachgerückte bleibt", async () => {
    spielstand();
    const { ideen } = await dienste.budgetsstand(HEUTE);
    const drei = [...ideen, { kategorieId: "kat-dritte", name: "Dritte", art: "monatlich" as const, betrag: 1000 }, { kategorieId: "kat-vierte", name: "Vierte", art: "monatlich" as const, betrag: 900 }];
    const echt = spion(dienste.budgetsstand).getMockImplementation() as typeof dienste.budgetsstand;
    let liste = drei;
    spion(dienste.budgetsstand).mockImplementation(async (h: string) => ({ ...(await echt(h)), ideen: liste }));
    try {
      const u = oeffnen();
      expect(await screen.findAllByRole("button", { name: t("neu.nein") })).toHaveLength(2);
      expect(screen.getByRole("button", { name: new RegExp(t("neu.budgets.weitereIdeen", { count: 2 })) })).toBeInTheDocument();
      liste = drei.slice(1);
      await u.dblClick(screen.getAllByRole("button", { name: t("neu.nein") })[0]);
      await waitFor(() => expect(screen.queryByText(t("neu.budgets.idee", { name: drei[0].name }))).toBeNull());
      // Der nächste liegt jetzt unter dem Finger.
      await u.click(screen.getAllByRole("button", { name: t("neu.nein") })[0]);
      expect(gezaehlt(dienste.budgetvorschlagVerwerfen) + gezaehlt(dienste.uebertragvorschlagVerwerfen)).toBe(1);
      expect(spion(drei[0].art === "monatlich" ? dienste.budgetvorschlagVerwerfen : dienste.uebertragvorschlagVerwerfen).mock.calls[0]).toEqual([drei[0].kategorieId]);
    } finally {
      spion(dienste.budgetsstand).mockImplementation(echt);
    }
  });

  it("Ja öffnet das vorbelegte Formular; Speichern legt genau das an", async () => {
    spielstand();
    const { ideen } = await dienste.budgetsstand(HEUTE);
    const idee = ideen.find((i) => i.art === "uebertrag")!;
    const u = oeffnen();
    const karte = (await screen.findByText(t("neu.budgets.idee", { name: idee.name }))).closest("section")!;
    await u.click(within(karte).getByRole("button", { name: t("neu.ja") }));
    const b = await blatt(t("neu.budgets.neu"));
    expect(await b.findByRole("combobox", { name: t("neu.budgets.wofuer") })).toHaveValue(idee.name);
    expect(feld(b, "neu.budgets.jeMonatDazu")).toHaveValue((idee.betrag / 100).toFixed(2).replace(".", ","));
    await waitFor(() => expect(gezaehlt(dienste.budgetannahme)).toBe(1));
    await act(async () => void (await spion(dienste.budgetannahme).mock.results[0].value));
    await u.dblClick(b.getByRole("button", { name: t("neu.speichern") }));
    await waitFor(() => expect(blaetter()).toHaveLength(0));
    expect(gezaehlt(dienste.budgetErstellen)).toBe(1);
    expect(reihen(`SELECT art, konto_id, start FROM budget WHERE kategorie_id = '${idee.kategorieId}'`)).toEqual([["uebertrag", "konto-giro", "2026-06-01"]]);
    await waitFor(() => expect(screen.queryByText(t("neu.budgets.idee", { name: idee.name }))).toBeNull());
    expect(await within(seite()).findByRole("button", { name: new RegExp(`^${idee.name}`) })).toBeInTheDocument();
  });
});

describe("Neues Budget", () => {
  const formular = async () => {
    const u = oeffnen();
    await u.click(await knopf(t("neu.budgets.neu")));
    const b = await blatt(t("neu.budgets.neu"));
    return { u, b, wofuer: await b.findByRole("combobox", { name: t("neu.budgets.wofuer") }) };
  };

  it("bietet nur an, was geht, und nimmt zur Kategorie Betrag, Art und Konto an", async () => {
    spielstand();
    const soll = await dienste.budgetannahme("kat-schule-lernen", HEUTE);
    const name = String(reihen("SELECT name FROM kategorie WHERE id = 'kat-schule-lernen'")[0][0]);
    const { u, b, wofuer } = await formular();
    const angebot = [...document.querySelectorAll("datalist option")].map((o) => o.getAttribute("value"));
    expect(angebot).toContain(name);
    for (const nicht of ["Lebensmittel", "Haushalt"]) expect(angebot).not.toContain(nicht);
    await u.type(wofuer, name.toLowerCase());
    await waitFor(() => expect(feld(b, "neu.budgets.jeMonat")).toHaveValue((soll.schnitt!.betrag / 100).toFixed(2).replace(".", ",")));
    expect(b.getByText(t("neu.budgets.soVielBisher"))).toBeInTheDocument();
    // Was jemand selbst eingetragen hat, bleibt.
    await u.clear(feld(b, "neu.budgets.jeMonat"));
    await u.type(feld(b, "neu.budgets.jeMonat"), "33");
    await aufklappen(u, b);
    await auswahlWaehlen(u, t("neu.budgets.rest"), t("neu.budgets.art.uebertrag"));
    await auswahlWaehlen(u, t("neu.budgets.seitWann"), "April 2026");
    await u.type(feld(b, "neu.budgets.schonAngespart"), "300");
    expect(glatt(screen.getByRole("dialog").textContent)).toContain(t("neu.budgets.mitAngespartem", { betrag: euro(30000) }));
    await u.click(b.getByRole("button", { name: t("neu.speichern") }));
    await waitFor(() => expect(blaetter()).toHaveLength(0));
    const [[id, art, anfang]] = reihen("SELECT id, art, anfangsbestand FROM budget WHERE kategorie_id = 'kat-schule-lernen'");
    expect([art, anfang]).toEqual(["uebertrag", 30000]);
    expect(betraege(String(id))).toEqual([["2026-04", 3300]]);
  });

  it("ein neuer Name legt die Kategorie mit an, und das steht vorher da", async () => {
    spielstand();
    const { u, b, wofuer } = await formular();
    await u.type(wofuer, "Ohlert");
    expect(b.getByText(new RegExp(t("neu.budgets.neueKategorie", { name: "Ohlert" })))).toBeInTheDocument();
    await u.click(b.getByRole("button", { name: t("neu.speichern") }));
    expect(await b.findByText(t("neu.fehlt"))).toBeInTheDocument();
    expect(gezaehlt(dienste.budgetErstellen)).toBe(0);
    await u.type(feld(b, "neu.budgets.jeMonat"), "50");
    await u.click(b.getByRole("button", { name: t("neu.speichern") }));
    await waitFor(() => expect(blaetter()).toHaveLength(0));
    expect(reihen("SELECT k.name, b.art FROM budget b JOIN kategorie k ON k.id = b.kategorie_id WHERE k.name = 'Ohlert'")).toEqual([["Ohlert", "monatlich"]]);
  });

  it.each([
    ["ein Budget", "Lebensmittel", () => t("neu.budgets.hindernis.budget", { name: "Lebensmittel" })],
    ["eine Rücklage", "Haushalt", () => t("neu.budgets.hindernis.ruecklage", { name: "Haushalt", ruecklage: "Fernseher" })],
  ])("sagt vor dem Speichern, dass es %s schon gibt, und speichert dann nicht", async (_n, name, satz) => {
    spielstand();
    const { u, b, wofuer } = await formular();
    await u.type(wofuer, name);
    expect(await b.findByText(satz())).toBeInTheDocument();
    await u.type(feld(b, "neu.budgets.jeMonat"), "50");
    await u.click(b.getByRole("button", { name: t("neu.speichern") }));
    expect(await b.findByRole("alert")).toHaveTextContent(satz());
    expect(gezaehlt(dienste.budgetErstellen)).toBe(0);
  });

  it("ein Fehler beim Speichern steht im Formular, und die Eingabe bleibt", async () => {
    spielstand();
    const { u, b, wofuer } = await formular();
    await u.type(wofuer, "Ohlert");
    await u.type(feld(b, "neu.budgets.jeMonat"), "50");
    spion(dienste.budgetErstellen).mockRejectedValueOnce(new Error("Leitung weg"));
    await u.click(b.getByRole("button", { name: t("neu.speichern") }));
    expect(await b.findByRole("alert")).toHaveTextContent("Leitung weg");
    expect(wofuer).toHaveValue("Ohlert");
  });
});

describe("Das Blatt eines Budgets", () => {
  it("zeigt offen, Buchungen und Säulen; eine Buchung geht auf und führt nicht im Kreis", async () => {
    spielstand();
    const soll = (await dienste.budgetblatt("budget-lebensmittel", { ab: 0, anzahl: 12 }, HEUTE))!;
    const { u, b } = await budgetOeffnen("Lebensmittel");
    expect(glatt(screen.getByRole("dialog").textContent)).toContain(euro(soll.ueber || soll.offen));
    expect(b.getByRole("meter", { name: t("neu.budgets.blatt.balken") })).toBeInTheDocument();
    expect(within(b.getByRole("list", { name: t("neu.budgets.blatt.verlauf", { symbol: "€" }) })).getAllByRole("listitem")).toHaveLength(6);
    const eine = soll.uebrige.zeilen[0];
    await u.click(b.getAllByRole("button", { name: new RegExp(eine.name) })[0]);
    const buchung = await blatt(eine.name);
    await buchung.findByText(t("neu.buchung.budget"));
    // Das Budget steht da, ist hier aber kein Knopf: sein Blatt liegt schon darunter.
    expect(buchung.queryByRole("button", { name: new RegExp(`^${t("neu.buchung.budget")}`) })).toBeNull();
  });

  it("hakt eine ab, dann alle gezeigten; der Doppeltipp trifft nicht die nachgerückten", async () => {
    spielstand();
    for (let i = 0; i < 12; i++) buche(`n${i}`, "kat-lebensmittel");
    const { u, b } = await budgetOeffnen("Lebensmittel");
    const offene = () => reihen("SELECT id FROM ist_buchung WHERE zu_pruefen = 1 AND id LIKE 'n%'").length;
    const erste = b.getByText("Name n11").closest("li")!;
    await u.click(within(erste).getByRole("button", { name: /^✓/ }));
    await waitFor(() => expect(offene()).toBe(11));
    await waitFor(() => expect(within(b.getByRole("heading", { name: t("neu.budgets.blatt.ansehen", { count: 11 }) }).closest("section")!).queryByText("Name n11")).toBeNull());
    await new Promise((r) => setTimeout(r, 400));
    await u.dblClick(b.getByRole("button", { name: new RegExp(t("neu.abhaken.diese", { anzahl: 8 })) }));
    await waitFor(() => expect(offene()).toBe(3));
    const alle = await b.findByRole("button", { name: new RegExp(t("neu.abhaken.alle")) });
    await u.click(alle);
    expect(offene()).toBe(3);
    await new Promise((r) => setTimeout(r, 400));
    await u.click(alle);
    await waitFor(() => expect(offene()).toBe(0));
    await waitFor(() => expect(b.queryByRole("button", { name: new RegExp(t("neu.abhaken.alle")) })).toBeNull());
  });

  it("sagt, wenn es an keinem Konto hängt, und sonst nichts dazu", async () => {
    spielstand();
    await budgetOeffnen("Lebensmittel");
    expect(screen.queryByText(t("neu.budgets.keinKonto"))).toBeNull();
    // Eines von früher; heute verlangt ein monatliches ein Konto.
    db.run("UPDATE budget SET konto_id = NULL WHERE id = 'budget-lebensmittel'");
    await act(async () => void (await (await import("../../dienstzugang")).budgetAendern("budget-lebensmittel", { betrag: { cent: 12300, abMonat: "2026-06" } })));
    expect(await screen.findByText(t("neu.budgets.keinKonto"))).toBeInTheDocument();
  });

  it("lädt weitere Buchungen nach", async () => {
    spielstand();
    for (let i = 0; i < 20; i++) buche(`viele-${i}`, "kat-lebensmittel", -100 - i, 0);
    const { u, b } = await budgetOeffnen("Lebensmittel");
    const zaehle = () => b.getAllByRole("button", { name: /^Name viele-/ }).length;
    expect(zaehle()).toBeLessThan(20);
    await u.click(b.getByRole("button", { name: t("neu.weitereLaden") }));
    await waitFor(() => expect(zaehle()).toBe(20));
  });

  it("mit Übertrag: Monat für Monat, was dazukam, ausgegeben wurde und da war", async () => {
    spielstand();
    const { verlauf } = (await dienste.budgetblatt("budget-anschaffung", { ab: 0, anzahl: 12 }, HEUTE))!;
    const { b } = await budgetOeffnen("Anschaffungen");
    const zeilen = within(b.getByRole("heading", { name: t("neu.budgets.blatt.zustande") }).closest("section")!).getAllByRole("listitem");
    expect(zeilen).toHaveLength(verlauf.length);
    const letzter = verlauf[verlauf.length - 1];
    expect(glatt(zeilen[0].textContent)).toContain("Juni 2026");
    expect(glatt(zeilen[0].textContent)).toContain(t("neu.budgets.blatt.dazu", { betrag: euro(letzter.dazu) }));
    expect(glatt(zeilen[0].textContent)).toContain(euro(letzter.danach));
    expect(b.queryByRole("meter")).toBeNull();
  });

  it("öffnet sich aus der Übersicht und aus dem Blatt einer Buchung", async () => {
    spielstand();
    buche("frisch", "kat-lebensmittel");
    const u = oeffnen("uebersicht");
    await u.click(await within(await screen.findByRole("main")).findByRole("button", { name: /^Gesundheit/ }));
    await (await blatt("Gesundheit")).findByText(new RegExp("Arzt & Apotheke"));
    act(() => gehe({ bereich: "aufgaben" }));
    await u.click(within((await screen.findByText("Name frisch")).closest("li")!).getByRole("button", { name: t("neu.buchung.andere") }));
    await u.click(await (await blatt("Name frisch")).findByRole("button", { name: new RegExp(`^${t("neu.buchung.budget")}Lebensmittel`) }));
    expect(await (await blatt("Lebensmittel")).findByRole("meter")).toBeInTheDocument();
  });

  it("ein Fehler steht im Blatt; ein Budget, das es nicht mehr gibt, ebenso", async () => {
    spielstand();
    const u = oeffnen();
    const zeile = await within(await screen.findByRole("main")).findByRole("button", { name: /^Lebensmittel/ });
    spion(dienste.budgetblatt).mockRejectedValueOnce(new Error("kaputt"));
    await u.click(zeile);
    const b = await blatt("Lebensmittel");
    db.run("DELETE FROM budget WHERE id = 'budget-lebensmittel'");
    await u.click(await b.findByRole("button", { name: t("neu.fehler.nochmal") }));
    expect(await b.findByText(t("neu.budgets.weg"))).toBeInTheDocument();
  });
});

describe("Ändern", () => {
  it("nur der Betrag, ab diesem Monat; das Blatt darunter zieht nach", async () => {
    spielstand();
    const vorher = betraege("budget-lebensmittel");
    const { u, b } = await aendern("Lebensmittel");
    expect(b.getByText(new RegExp(t("neu.budgets.abMonat", { monat: "Juni 2026" })))).toBeInTheDocument();
    await u.clear(feld(b, "neu.budgets.jeMonat"));
    await u.type(feld(b, "neu.budgets.jeMonat"), "1.200");
    await u.dblClick(b.getByRole("button", { name: t("neu.speichern") }));
    await waitFor(() => expect(blaetter()).toHaveLength(1));
    expect(gezaehlt(dienste.budgetAendern)).toBe(1);
    expect(spion(dienste.budgetAendern).mock.calls[0]).toEqual(["budget-lebensmittel", { betrag: { cent: 120000, abMonat: "2026-06" } }]);
    expect(betraege("budget-lebensmittel")).toEqual([...vorher, ["2026-06", 120000]]);
    await waitFor(() => expect(glatt(screen.getByRole("dialog").textContent)).toContain(euro(120000)));
  });

  it("nur das Konto; ohne Änderung wird nichts geschrieben", async () => {
    spielstand();
    const { u, b } = await aendern("Lebensmittel");
    await aufklappen(u, b);
    await auswahlWaehlen(u, t("neu.budgets.konto"), "Kreditkarte");
    await u.click(b.getByRole("button", { name: t("neu.speichern") }));
    await waitFor(() => expect(blaetter()).toHaveLength(1));
    expect(spion(dienste.budgetAendern).mock.calls).toEqual([["budget-lebensmittel", { kontoId: "konto-kk" }]]);
    await u.click((await blatt("Lebensmittel")).getByRole("button", { name: t("neu.bearbeiten", { name: "Lebensmittel" }) }));
    await u.click((await blatt(t("neu.budgets.aendern", { name: "Lebensmittel" }))).getByRole("button", { name: t("neu.speichern") }));
    await waitFor(() => expect(blaetter()).toHaveLength(1));
    expect(gezaehlt(dienste.budgetAendern)).toBe(1);
  });

  it("fragt nach Angespartem nur, was sich ansammelt, und schickt es sonst nicht mit", async () => {
    spielstand();
    const u = oeffnen();
    await u.click(await knopf(t("neu.budgets.neu")));
    const b = await blatt(t("neu.budgets.neu"));
    await u.type(await b.findByRole("combobox", { name: t("neu.budgets.wofuer") }), "Ohlert");
    await u.type(feld(b, "neu.budgets.jeMonat"), "50");
    await aufklappen(u, b);
    expect(b.queryByRole("textbox", { name: new RegExp(t("neu.budgets.schonAngespart")) })).toBeNull();
    await auswahlWaehlen(u, t("neu.budgets.rest"), t("neu.budgets.art.uebertrag"));
    await u.type(feld(b, "neu.budgets.schonAngespart"), "300");
    await auswahlWaehlen(u, t("neu.budgets.rest"), t("neu.budgets.art.monatlich"));
    await u.click(b.getByRole("button", { name: t("neu.speichern") }));
    await waitFor(() => expect(blaetter()).toHaveLength(0));
    expect(spion(dienste.budgetErstellen).mock.calls[0]![0]).not.toHaveProperty("angespart");
  });

  it("Betrag und Art ab EINEM Monat; davor bleibt, was war, und das Feld zeigt es wieder", async () => {
    spielstand();
    const { u, b } = await aendern("Lebensmittel");
    await aufklappen(u, b);
    await auswahlWaehlen(u, t("neu.budgets.rest"), t("neu.budgets.art.uebertrag"));
    await auswahlWaehlen(u, t("neu.budgets.giltAb"), "Mai 2026");
    await u.clear(feld(b, "neu.budgets.jeMonatDazu"));
    await u.type(feld(b, "neu.budgets.jeMonatDazu"), "600");
    await u.click(b.getByRole("button", { name: t("neu.speichern") }));
    await waitFor(() => expect(blaetter()).toHaveLength(1));
    expect(spion(dienste.budgetAendern).mock.calls).toEqual([["budget-lebensmittel", { betrag: { cent: 60000, abMonat: "2026-05" }, art: { art: "uebertrag", abMonat: "2026-05" } }]]);
    const danach = await blatt("Lebensmittel");
    // „So kam es zustande" nennt nur die Monate, in denen es sammelt.
    const liste = (await danach.findByRole("heading", { name: t("neu.budgets.blatt.zustande") })).closest("section")!;
    expect(within(liste).getAllByRole("listitem")).toHaveLength(2);
    await u.click(danach.getByRole("button", { name: t("neu.bearbeiten", { name: "Lebensmittel" }) }));
    const nochmal = await blatt(t("neu.budgets.aendern", { name: "Lebensmittel" }));
    await aufklappen(u, nochmal);
    await auswahlWaehlen(u, t("neu.budgets.giltAb"), "April 2026");
    expect(nochmal.getByRole("combobox", { name: t("neu.budgets.rest") })).toHaveTextContent(t("neu.budgets.art.monatlich"));
    expect(nochmal.getByText(t("neu.budgets.dannArt", { monat: "Mai 2026", art: t("neu.budgets.art.uebertrag") }))).toBeInTheDocument();
  });

  it("einen falschen Betrag nimmt es nach einer Rückfrage weg", async () => {
    spielstand();
    const [alt, neu] = betraege("budget-lebensmittel");
    const { u, b } = await aendern("Lebensmittel");
    await aufklappen(u, b);
    await u.click(b.getByRole("button", { name: new RegExp(`April 2026.*${t("neu.entfernen")}$`) }));
    const frage = await blatt(t("neu.budgets.betragEntfernen"));
    expect(glatt(screen.getByRole("dialog", { name: t("neu.budgets.betragEntfernen") }).textContent)).toContain(
      t("neu.budgets.folge.davor", { monat: "April 2026", betrag: euro(Number(alt[1])), statt: euro(Number(neu[1])) }),
    );
    await u.dblClick(frage.getByRole("button", { name: t("neu.entfernen") }));
    await waitFor(() => expect(betraege("budget-lebensmittel")).toEqual([alt]));
    expect(gezaehlt(dienste.budgetBetragLoeschen)).toBe(1);
    // Der letzte lässt sich nicht wegnehmen.
    await waitFor(() => expect(b.queryByText(t("neu.budgets.betraege"))).toBeNull());
  });

  it("entfernt das Budget erst nach der Rückfrage, die sagt, was verloren geht; Buchungen bleiben", async () => {
    spielstand();
    const buchungen = reihen("SELECT count(*) FROM ist_buchung")[0][0];
    const angespart = (await dienste.budgetsstand(HEUTE)).sammelnd.find((x) => x.id === "budget-fall-beitraege")!.angespart;
    const { u, b } = await aendern("Mitgliedschaften");
    await aufklappen(u, b);
    await u.click(b.getByRole("button", { name: t("neu.budgets.entfernen") }));
    expect(reihen("SELECT id FROM budget WHERE id = 'budget-fall-beitraege'")).toHaveLength(1);
    const frage = await blatt(t("neu.budgets.wirklich", { name: "Mitgliedschaften" }));
    expect(glatt(screen.getByRole("dialog", { name: t("neu.budgets.wirklich", { name: "Mitgliedschaften" }) }).textContent)).toContain(t("neu.budgets.folge.angespart", { betrag: euro(angespart) }));
    await u.dblClick(frage.getByRole("button", { name: t("neu.budgets.entfernen") }));
    await waitFor(() => expect(blaetter()).toHaveLength(0));
    expect(gezaehlt(dienste.budgetLoeschen)).toBe(1);
    expect(betraege("budget-fall-beitraege")).toEqual([]);
    expect(reihen("SELECT count(*) FROM ist_buchung")[0][0]).toBe(buchungen);
    await waitFor(() => expect(within(seite()).queryByRole("button", { name: /^Mitgliedschaften/ })).toBeNull());
  });
});

describe("Details und Alle", () => {
  const abschnitt = async (titel: string) => within((await screen.findByRole("heading", { level: 2, name: (n) => glatt(n) === glatt(titel) })).closest("section")!);
  const zeilentext = (e: HTMLElement) => glatt(e.textContent);

  it("ein angetippter Monat zeigt seine Budgets, ein kommender den Plan; blättern wechselt das Jahr", async () => {
    spielstand();
    const jahr = await dienste.budgetjahr(2026, HEUTE);
    const u = oeffnen();
    await u.click(await screen.findByRole("tab", { name: t("neu.seite.details") }));
    const text = () => glatt(seite().textContent);
    await waitFor(() => expect(text()).toContain(t("neu.budgets.imJahr") + euro(jahr.summe)));
    expect(text()).toContain(t("neu.budgets.imSchnitt") + euro(jahr.schnitt));
    const saeulen = within(screen.getByRole("group", { name: t("neu.budgets.jeMonatImJahr", { jahr: 2026, symbol: "€" }) }));
    expect(saeulen.getAllByRole("button")).toHaveLength(12);
    const [maerz, juni, august] = [2, 5, 7].map((i) => jahr.monate[i]);
    expect(glatt(saeulen.getByRole("button", { name: /^Juni/, pressed: true }).getAttribute("aria-label"))).toBe(
      `Juni: ${euro(juni.summe)}, ${t("neu.budgets.uebertrag")} ${euro(juni.dazu)}, ${t("neu.budgets.monatlich")} ${euro(juni.verbraucht)}`,
    );
    const monat = (name: string, m: typeof juni) => abschnitt(t("neu.budgets.monatssumme", { monat: name, betrag: euro(m.summe) }));

    await u.click(saeulen.getByRole("button", { name: /^März/ }));
    let b = await monat("März", maerz);
    const lebensmittel = (await dienste.budgetdetails("2026-03", HEUTE)).monatlich.find((x) => x.id === "budget-lebensmittel")!;
    const zeile = zeilentext(await b.findByRole("button", { name: /^Lebensmittel/ }));
    expect(zeile).toContain(euro(lebensmittel.verbraucht));
    expect(zeile).toContain(euro(45000));
    expect(screen.queryByRole("heading", { name: t("neu.budgets.aufKonten") })).toBeNull();

    await u.click(saeulen.getByRole("button", { name: /^August/ }));
    b = await monat("August", august);
    await b.findByRole("heading", { level: 3, name: (n) => glatt(n) === t("neu.budgets.monatlichPlan", { betrag: euro(august.betrag) }) });
    expect(b.getAllByRole("list").every((l) => l.hasAttribute("data-geplant"))).toBe(true);
    await u.click(b.getByRole("button", { name: /^Lebensmittel/ }));
    await blatt("Lebensmittel");
    act(() => gehe({ bereich: "budgets" }));

    await u.click(await screen.findByRole("button", { name: t("neu.weiter") }));
    await screen.findByRole("group", { name: t("neu.budgets.jeMonatImJahr", { jahr: 2027, symbol: "€" }) });
    expect(screen.getByRole("button", { name: t("neu.weiter") })).toHaveAttribute("aria-disabled", "true");
    await u.click(screen.getByRole("button", { name: t("neu.zurueck") }));
    // Zurück im laufenden Jahr ist der laufende Monat gewählt.
    await monat("Juni", juni);
  });

  it("nennt beim laufenden Monat je Konto, was dort sein muss, und was fehlt", async () => {
    spielstand();
    db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle, zu_pruefen) VALUES ('leer', '2026-06-10', -99900000, 'konto-giro', 'Aufwand', 'manuell', 0)");
    const { konten } = await dienste.budgetbedarf(HEUTE);
    const u = oeffnen();
    await u.click(await screen.findByRole("tab", { name: t("neu.seite.details") }));
    const b = await abschnitt(t("neu.budgets.aufKonten"));
    for (const k of konten) {
      const z = zeilentext((await b.findByText(k.name)).closest("li")!);
      expect(z).toContain(euro(k.summe));
      expect(z).toContain(t("neu.budgets.kontostand", { betrag: euro(k.stand) }));
      expect(z.includes(t("neu.budgets.esFehlen", { betrag: euro(k.fehlt) }))).toBe(k.fehlt > 0);
    }
    expect(konten.find((k) => k.kontoId === "konto-giro")!.fehlt).toBeGreaterThan(0);
  });

  it("Alle: jedes Budget mit Betrag, Beginn und Konto; antippen öffnet sein Blatt mit dem Stift", async () => {
    spielstand();
    await dienste.budgetErstellen({ wofuer: { neu: "Ohlert" }, art: "monatlich", betrag: 5000, kontoId: "konto-giro", abMonat: "2026-08" });
    const l = await dienste.budgetliste(HEUTE);
    const u = oeffnen();
    await u.click(await screen.findByRole("tab", { name: t("neu.seite.alle") }));
    const panel = within(await screen.findByRole("tabpanel", { name: t("neu.seite.alle") }));
    const ohlert = zeilentext(await panel.findByRole("button", { name: /^Ohlert/ }));
    expect(ohlert).toContain(t("neu.budgets.beginnt", { monat: "August 2026" }));
    expect(ohlert).toContain(euro(5000));
    expect(panel.getAllByRole("listitem")).toHaveLength(l.monatlich.length + l.sammelnd.length);
    await u.click(panel.getByRole("button", { name: /^Lebensmittel/ }));
    expect(await (await blatt("Lebensmittel")).findByRole("button", { name: t("neu.bearbeiten", { name: "Lebensmittel" }) })).toBeInTheDocument();
  });

  it.each(["details", "alle"])("ohne Budget steht in %s dasselbe da wie im Stand", async (reiter) => {
    const u = oeffnen();
    await u.click(await screen.findByRole("tab", { name: t(`neu.seite.${reiter}`) }));
    await waitFor(() => expect(screen.getAllByText(t("neu.budgets.leer"))).toHaveLength(2));
  });
});
