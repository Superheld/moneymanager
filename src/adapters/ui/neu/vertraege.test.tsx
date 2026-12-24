/** @vitest-environment jsdom */
// Die Verträge im echten Rahmen, gegen die echte In-Memory-Datenbank mit dem erfundenen
// Spielstand: mit Daten, leer, mit Fehler, mit Doppeltipp, und dass jede Handlung genau das
// schreibt, was sie sagt. Ob die Zahlen stimmen, prüft `adapters/vertragsseiten.test.ts`.

import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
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
    "vertragsstand", "vertragsjahr", "vertragsmonat", "vertragsuebersicht", "vertragsblatt", "vertragsannahme", "vertragErstellen", "vertragAendern",
    "vertragLoeschen", "vertragsvorschlagIgnorieren", "vertragZuordnenVonHand", "zuordnungsvorschlaege", "buchungenAbhaken",
    "vertragsregelAendern", "vertragskategorieUebertragen",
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

const spielstand = () => {
  seedEinspielen(db, new Date(2026, 5, 15));
  // Endet am 1. Oktober, zu kündigen bis 1. Juli.
  db.run("UPDATE vertrag SET beginn = '2024-10-01', mindestlaufzeit_monate = 24, verlaengerung_monate = 12, kuendigungsfrist_monate = 3 WHERE id = 'vertrag-internet'");
};

function oeffnen(bereich: Parameters<typeof gehe>[0]["bereich"] = "vertraege") {
  act(() => gehe({ bereich }));
  vi.clearAllMocks();
  rendere(<NeueOberflaeche sperren={() => {}} />);
  return userEvent.setup();
}

const blaetter = () => screen.queryAllByRole("dialog");
/** Das oberste Blatt mit diesem Titel. */
const blatt = async (titel: string) => within(await screen.findByRole("dialog", { name: titel }));
type Blatt = Awaited<ReturnType<typeof blatt>>;
const abschnitt = async (titel: string) => within((await screen.findByRole("heading", { name: titel })).closest("section")!);
const zeileVon = (b: Blatt, name: string) => within(b.getByText(name).closest("li")!);
const aufklappen = (u: ReturnType<typeof userEvent.setup>, b: Blatt, text = `${t("neu.aendern")}$`) => u.click(b.getByRole("button", { name: new RegExp(text) }));
const betragsfeld = (b: Blatt) => b.getByRole("textbox", { name: t("neu.inWaehrung", { name: t("neu.vertraege.betrag"), symbol: "€" }) });
const speichern = (b: Blatt) => b.getByRole("button", { name: t("neu.speichern") });

async function alleVertraege() {
  const u = oeffnen();
  await u.click(await screen.findByRole("tab", { name: t("neu.seite.alle") }));
  return { u, alle: await abschnitt(t("neu.vertraege.alle")) };
}

async function vertragOeffnen(name: string) {
  const { u, alle } = await alleVertraege();
  await u.click(alle.getByRole("button", { name: new RegExp(`^${name}`) }));
  const b = await blatt(name);
  await b.findByRole("heading", { name: t("neu.vertraege.bisher") });
  return { u, b };
}

async function aendern(name: string) {
  const { u, b } = await vertragOeffnen(name);
  await u.click(b.getByRole("button", { name: t("neu.bearbeiten", { name }) }));
  const form = await blatt(t("neu.vertraege.aendern", { name }));
  await form.findByRole("button", { name: t("neu.speichern") });
  return { u, b, form };
}

describe("Stand", () => {
  it("zeigt, was noch abgeht und was schon abging, mit Turnus, letzter und nächster Buchung", async () => {
    spielstand();
    const s = await dienste.vertragsstand(HEUTE);
    oeffnen();
    const offen = await abschnitt(t("neu.vertraege.offenIm", { monat: "Juni" }));
    const ab = await abschnitt(t("neu.vertraege.abgegangenIm", { monat: "Juni" }));
    expect(offen.getAllByRole("listitem")).toHaveLength(s.offene.length);
    expect(ab.getAllByRole("listitem")).toHaveLength(s.abgegangene.length);
    const text = glatt(seite().textContent);
    expect(text).toContain(t("neu.vertraege.nochOffen") + euro(s.offen));
    expect(text).toContain(t("neu.vertraege.abgegangen") + euro(s.abgegangen));
    const miete = glatt(ab.getByRole("button", { name: /^Steenbeck/ }).textContent);
    expect(miete).toBe(`Steenbeck${t("neu.vertraege.am", { datum: "01.06." })}, ${t("neu.vertraege.wieder", { datum: "01.07." })}${euro(98000)}${t("neu.vertraege.turnus.monatlich")}`);
  });

  it("eine Zahlung aus dem Vorjahr trägt ihr Jahr", async () => {
    spielstand();
    oeffnen();
    const offen = await abschnitt(t("neu.vertraege.offenIm", { monat: "Juni" }));
    const s = await dienste.vertragsstand(HEUTE);
    const beitrag = s.offene.find((p) => p.rhythmus === "jaehrlich")!;
    const z = glatt(offen.getByRole("button", { name: new RegExp(`^${beitrag.name}`) }).textContent);
    if (beitrag.zuletzt && beitrag.zuletzt < "2026") expect(z).toContain(beitrag.zuletzt.slice(0, 4));
    else expect(z).not.toContain("2026");
  });

  it("leer: ein Satz und „Neuer Vertrag“; ohne Konto führt das Formular zuerst dorthin", async () => {
    const u = oeffnen();
    expect(await screen.findByText(t("neu.vertraege.leer"))).toBeInTheDocument();
    await u.click(await screen.findByRole("button", { name: t("neu.vertraege.neu") }));
    await u.click(await (await blatt(t("neu.vertraege.neu"))).findByRole("button", { name: t("neu.konten.leerKnopf") }));
    expect(await blatt(t("neu.konto.neu"))).toBeTruthy();
  });

  it.each([
    ["Stand", null, () => dienste.vertragsstand],
    ["Alle", "alle", () => dienste.vertragsuebersicht],
    ["das Jahr", "details", () => dienste.vertragsjahr],
    ["der Monat", "details", () => dienste.vertragsmonat],
  ] as const)("%s: sagt, wenn es nicht geklappt hat, und holt es auf Wunsch noch einmal", async (_n, reiter, aufruf) => {
    spielstand();
    oeffnen("aufgaben");
    spion(aufruf()).mockRejectedValueOnce(new Error("kaputt"));
    const u = userEvent.setup();
    act(() => gehe({ bereich: "vertraege" }));
    if (reiter) await u.click(await screen.findByRole("tab", { name: t(`neu.seite.${reiter}`) }));
    await u.click(within(await screen.findByRole("alert")).getByRole("button", { name: t("neu.fehler.nochmal") }));
    await waitFor(() => expect(within(seite()).queryAllByText("Steenbeck").length).toBeGreaterThan(0));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

});

describe("Vorschläge", () => {
  it("Nein merkt sich genau den einen und kommt nicht wieder", async () => {
    spielstand();
    const [idee] = (await dienste.vertragsstand(HEUTE)).ideen;
    const u = oeffnen();
    const karte = within((await screen.findByText(t("neu.vertraege.idee", { name: idee.name }))).closest("section")!);
    await u.dblClick(karte.getByRole("button", { name: t("neu.nein") }));
    await waitFor(() => expect(screen.queryByText(t("neu.vertraege.idee", { name: idee.name }))).toBeNull());
    expect(spion(dienste.vertragsvorschlagIgnorieren).mock.calls).toEqual([[idee.schluessel]]);
  });

  it("Ja öffnet das vorbelegte Formular; Speichern legt genau das an", async () => {
    spielstand();
    const [idee] = (await dienste.vertragsstand(HEUTE)).ideen;
    const u = oeffnen();
    await u.click(within((await screen.findByText(t("neu.vertraege.idee", { name: idee.name }))).closest("section")!).getByRole("button", { name: t("neu.ja") }));
    const b = await blatt(t("neu.vertraege.neu"));
    expect(await b.findByRole("combobox", { name: t("neu.vertraege.beiWem") })).toHaveValue(idee.name);
    expect(await b.findByText(t("neu.vertraege.soVielBisher"))).toBeInTheDocument();
    expect(betragsfeld(b)).toHaveValue((idee.betrag / 100).toFixed(2).replace(".", ","));
    await u.dblClick(speichern(b));
    await waitFor(() => expect(blaetter()).toHaveLength(0));
    expect(gezaehlt(dienste.vertragErstellen)).toBe(1);
    expect(reihen(`SELECT betrag, rhythmus, beginn FROM vertrag WHERE anbieter = '${idee.name}'`)).toEqual([[-idee.betrag, idee.rhythmus, idee.seit]]);
    await waitFor(() => expect(screen.queryByText(t("neu.vertraege.idee", { name: idee.name }))).toBeNull());
  });
});

describe("Neuer Vertrag", () => {
  const formular = async () => {
    const u = oeffnen();
    await u.click(await screen.findByRole("button", { name: t("neu.vertraege.neu") }));
    const b = await blatt(t("neu.vertraege.neu"));
    return { u, b, wer: await b.findByRole("combobox", { name: t("neu.vertraege.beiWem") }) };
  };
  /** Bis die Annahme zum getippten Namen da ist. */
  const nachgesehen = (name: string) =>
    waitFor(async () => {
      expect(spion(dienste.vertragsannahme).mock.lastCall![0]).toBe(name);
      await act(async () => void (await spion(dienste.vertragsannahme).mock.lastCall && spion(dienste.vertragsannahme).mock.results[spion(dienste.vertragsannahme).mock.results.length - 1].value));
    }, { timeout: 2000 });

  it("fragt nur Name und Betrag; den Rest sagt der Satz", async () => {
    spielstand();
    const { u, b, wer } = await formular();
    expect(b.getAllByRole("textbox").length + b.getAllByRole("combobox").length).toBe(2);
    await u.type(wer, "Quellwitz");
    await nachgesehen("Quellwitz");
    await u.type(betragsfeld(b), "13");
    const satz = [t("neu.vertraege.turnus.monatlich"), t("neu.vertraege.naechsteAm", { datum: "15.07.2026" })];
    for (const s of satz) expect(b.getByRole("button", { name: new RegExp(`${t("neu.aendern")}$`) }).textContent!.toLowerCase()).toContain(s.toLowerCase());
    await u.click(speichern(b));
    await waitFor(() => expect(blaetter()).toHaveLength(0));
    expect(spion(dienste.vertragErstellen).mock.calls).toEqual([[{ name: "Quellwitz", art: "ausgabe", betrag: 1300, rhythmus: "monatlich", naechste: "2026-07-15", kontoId: "konto-giro" }, HEUTE]]);
  });

  it("speichert nicht, solange die App noch nachsieht", async () => {
    spielstand();
    const { u, b, wer } = await formular();
    await u.type(betragsfeld(b), "13");
    await u.type(wer, "Quellwitz");
    await u.click(speichern(b));
    expect(await b.findByText(t("neu.vertraege.gleich"))).toBeInTheDocument();
    expect(gezaehlt(dienste.vertragErstellen)).toBe(0);
  });

  it("eine Umbuchung fragt nach dem anderen Konto statt nach der Kategorie", async () => {
    spielstand();
    const { u, b, wer } = await formular();
    await u.type(wer, "Polster");
    await nachgesehen("Polster");
    await u.type(betragsfeld(b), "50");
    await aufklappen(u, b);
    await auswahlWaehlen(u, t("neu.vertraege.was"), t("neu.vertraege.art.umbuchung"), b);
    expect(b.queryByRole("combobox", { name: t("neu.vertraege.kategorie") })).toBeNull();
    await u.click(speichern(b));
    expect(await b.findByText(t("neu.vertraege.nachFehlt"))).toBeInTheDocument();
    const [[ziel]] = reihen("SELECT bezeichnung FROM zahlungskonto WHERE id = 'konto-tagesgeld'");
    await auswahlWaehlen(u, t("neu.vertraege.nachKonto"), String(ziel), b);
    await u.click(speichern(b));
    await waitFor(() => expect(blaetter()).toHaveLength(0));
    expect(reihen("SELECT art, charakter, gegenkonto_id FROM vertrag WHERE anbieter = 'Polster'")).toEqual([["umbuchung", "Umschichtung", "konto-tagesgeld"]]);
  });

  it("einen Namen, den es schon gibt, weist es am Ort ab", async () => {
    spielstand();
    const { u, b, wer } = await formular();
    await u.type(wer, "Halvern");
    await nachgesehen("Halvern");
    await u.clear(betragsfeld(b));
    await u.type(betragsfeld(b), "13");
    await u.click(speichern(b));
    expect(await b.findByText(t("fehler.vertrag.nameGibtEs"))).toBeInTheDocument();
    expect(blaetter()).toHaveLength(1);
  });
});

describe("Details und Alle", () => {
  it("ein angetippter Monat zeigt seine Zahlungen; blättern wechselt das Jahr", async () => {
    spielstand();
    const jahr = await dienste.vertragsjahr(2026, HEUTE);
    const u = oeffnen();
    await u.click(await screen.findByRole("tab", { name: t("neu.seite.details") }));
    const text = () => glatt(seite().textContent);
    await waitFor(() => expect(text()).toContain(t("neu.vertraege.imJahr") + euro(jahr.summe)));
    expect(text()).toContain(t("neu.vertraege.imSchnitt") + euro(jahr.schnitt));
    const saeulen = within(screen.getByRole("group", { name: t("neu.vertraege.jeMonat", { jahr: 2026, symbol: "€" }) }));
    expect(saeulen.getAllByRole("button")).toHaveLength(12);
    expect(saeulen.getByRole("button", { name: /^Juni/ })).toHaveAttribute("aria-pressed", "true");
    await u.click(saeulen.getByRole("button", { name: /^März/ }));
    const maerz = await abschnitt(t("neu.vertraege.monatssumme", { monat: "März", betrag: geldFormatierenMitSymbol(jahr.monate[2].summe) }));
    expect(await maerz.findByRole("button", { name: /^Steenbeck/ })).toHaveTextContent(t("neu.vertraege.am", { datum: "01.03." }));
    // Im laufenden Monat steht für sich, was noch abgeht.
    await u.click(saeulen.getByRole("button", { name: /^Juni/ }));
    const s = await dienste.vertragsstand(HEUTE);
    const liste = async (titel: string) => within((await screen.findByRole("heading", { level: 3, name: titel })).nextElementSibling as HTMLElement).getAllByRole("listitem");
    expect(await liste(t("neu.vertraege.nochOffen"))).toHaveLength(s.offene.length);
    expect(await liste(t("neu.vertraege.abgegangen"))).toHaveLength(s.abgegangene.length);
    await u.click(screen.getByRole("button", { name: t("neu.weiter") }));
    expect(await screen.findByText(t("neu.vertraege.jahr", { jahr: 2027 }))).toBeInTheDocument();
    await screen.findByRole("group", { name: t("neu.vertraege.jeMonat", { jahr: 2027, symbol: "€" }) });
    expect(screen.getByRole("button", { name: t("neu.weiter") })).toHaveAttribute("aria-disabled", "true");
  });

  it("filtert, und ein beendeter Vertrag steht eingeklappt darunter", async () => {
    spielstand();
    db.run("UPDATE vertrag SET ende = '2026-05-31' WHERE id = 'vertrag-versicherung'");
    const { u, alle } = await alleVertraege();
    const namen = () => alle.getAllByRole("listitem").map((z) => z.querySelector(".n-zeile-name")!.firstChild!.textContent);
    expect(namen()).toHaveLength(5);
    const filter = within(alle.getByRole("group", { name: t("neu.vertraege.filtern") }));
    await u.click(filter.getByRole("button", { name: t("neu.vertraege.filter.seltener") }));
    expect(namen()).toEqual(["Jahresbeitrag"]);
    await u.click(filter.getByRole("button", { name: t("neu.vertraege.filter.einnahme") }));
    expect(namen()).toEqual(["Varnhorn"]);
    expect(glatt(alle.getByRole("button", { name: /^Varnhorn/ }).textContent)).toContain(`+${euro(315000)}`);
    await u.click(filter.getByRole("button", { name: t("neu.vertraege.filter.umbuchung") }));
    expect(namen()).toEqual(["Sparrate aufs Tagesgeld"]);
    await u.click(alle.getByRole("button", { name: new RegExp(t("neu.vertraege.beendete", { count: 1 })) }));
    expect(await alle.findByRole("button", { name: /^Mordhorst/ })).toHaveTextContent(t("neu.vertraege.endete", { datum: "31.05." }));
  });
});

describe("Das Blatt", () => {
  it("zeigt Betrag, Turnus, Konto, nächste Zahlung, Kündigung und die Buchungen", async () => {
    spielstand();
    const { b } = await vertragOeffnen("Halvern");
    const text = glatt(screen.getByRole("dialog").textContent);
    expect(text).toContain(euro(4500));
    expect(text).toContain(t("neu.vertraege.turnus.monatlich"));
    expect(zeileVon(b, t("neu.vertraege.naechste")).getByText("05.07.2026")).toBeInTheDocument();
    expect(zeileVon(b, t("neu.vertraege.kuendbarBis")).getByText("01.07.2026")).toBeInTheDocument();
    expect(b.getByRole("list", { name: t("neu.vertraege.verlauf", { symbol: "€" }) }).querySelectorAll("li")).toHaveLength(6);
    expect(b.getByText(t("neu.geladen", { geladen: 12, treffer: (await dienste.vertragsblatt("vertrag-internet", { ab: 0, anzahl: 1 }, HEUTE))!.uebrige.treffer }))).toBeInTheDocument();
  });

  it("neue Buchungen: einzeln und alle abhaken", async () => {
    spielstand();
    db.run("UPDATE ist_buchung SET zu_pruefen = 1 WHERE vertrag_id = 'vertrag-internet' AND datum > '2026-03-01'");
    const { u, b } = await vertragOeffnen("Halvern");
    const offen = () => reihen("SELECT count(*) FROM ist_buchung WHERE vertrag_id = 'vertrag-internet' AND zu_pruefen = 1")[0][0];
    const vorher = Number(offen());
    expect(vorher).toBeGreaterThan(2);
    const neue = within((await b.findByRole("heading", { name: t("neu.vertraege.ansehen", { count: vorher }) })).closest("section")!);
    await u.click(within(neue.getAllByRole("listitem")[0]).getAllByRole("button")[0]);
    await waitFor(() => expect(offen()).toBe(vorher - 1));
    await b.findByRole("heading", { name: t("neu.vertraege.ansehen", { count: vorher - 1 }) });
    await new Promise((r) => setTimeout(r, 400));
    await u.click(b.getByRole("button", { name: new RegExp(t("neu.abhaken.alle")) }));
    await waitFor(() => expect(offen()).toBe(0));
  });

  it("„Vertrag beenden“ schlägt den Termin vor; danach läuft er bis dahin, und „Läuft doch weiter“ nimmt es zurück", async () => {
    spielstand();
    const { u, b } = await vertragOeffnen("Halvern");
    await u.click(b.getByRole("button", { name: t("neu.vertraege.beenden") }));
    const ende = await blatt(t("neu.vertraege.beendenTitel", { name: "Halvern" }));
    expect(ende.getByRole("textbox", { name: t("neu.vertraege.letzterTag") })).toHaveValue("01.10.2026");
    await u.dblClick(speichern(ende));
    await blatt("Halvern");
    expect(spion(dienste.vertragAendern).mock.calls).toEqual([["vertrag-internet", { ende: "2026-10-01" }, HEUTE]]);
    expect(await b.findByText(t("neu.vertraege.laeuftBis"))).toBeInTheDocument();
    expect(b.queryByRole("button", { name: t("neu.vertraege.beenden") })).toBeNull();
    await u.click(b.getByRole("button", { name: t("neu.bearbeiten", { name: "Halvern" }) }));
    const form = await blatt(t("neu.vertraege.aendern", { name: "Halvern" }));
    await form.findByRole("button", { name: t("neu.speichern") });
    await aufklappen(u, form);
    await u.click(form.getByRole("button", { name: t("neu.vertraege.dochWeiter") }));
    await waitFor(() => expect(reihen("SELECT ende FROM vertrag WHERE id = 'vertrag-internet'")).toEqual([[null]]));
  });

  it("ohne Angaben zur Kündigung lässt er sich genauso beenden, vorgeschlagen ist heute", async () => {
    spielstand();
    db.run("UPDATE vertrag SET mindestlaufzeit_monate = NULL, verlaengerung_monate = NULL, kuendigungsfrist_monate = NULL WHERE id = 'vertrag-internet'");
    const { u, b } = await vertragOeffnen("Halvern");
    await u.click(b.getByRole("button", { name: t("neu.vertraege.beenden") }));
    const ende = await blatt(t("neu.vertraege.beendenTitel", { name: "Halvern" }));
    expect(ende.getByRole("textbox", { name: t("neu.vertraege.letzterTag") })).toHaveValue("15.06.2026");
    await u.click(speichern(ende));
    await waitFor(() => expect(reihen("SELECT ende FROM vertrag WHERE id = 'vertrag-internet'")).toEqual([[HEUTE]]));
  });

  it("öffnet sich aus dem Blatt einer Buchung, und von dort nicht noch einmal", async () => {
    spielstand();
    const { u, b } = await vertragOeffnen("Steenbeck");
    await u.click(within(b.getByRole("heading", { name: t("neu.vertraege.bisher") }).closest("section")!).getAllByRole("button")[0]);
    // Das untere Blatt ist für Vorlesehilfen weg, solange eines darüber liegt.
    const buchung = within(await screen.findByRole("dialog", { name: "Monatsmiete" }).catch(() => screen.getByRole("dialog")));
    expect((await buchung.findByText(t("neu.buchung.vertrag"))).closest("button")).toBeNull();
  });

  it("eine fehlende Buchung lässt sich dazunehmen; geholt wird erst beim Aufklappen", async () => {
    spielstand();
    db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, kategorie_id, charakter, quelle, notiz) VALUES ('fehlt', '2026-06-05', -4600, 'konto-giro', 'kat-internet-telefon', 'Aufwand', 'manuell', 'Von Hand')");
    const { u, b } = await vertragOeffnen("Halvern");
    expect(gezaehlt(dienste.zuordnungsvorschlaege)).toBe(0);
    await aufklappen(u, b, t("neu.vertraege.fehltEine").replace("?", "\\?"));
    await b.findByText("Von Hand");
    await new Promise((r) => setTimeout(r, 400));
    await u.dblClick(zeileVon(b, "Von Hand").getByRole("button", { name: t("neu.vertraege.gehoertDazu") }));
    await waitFor(() => expect(reihen("SELECT vertrag_id, vertrag_herkunft FROM ist_buchung WHERE id = 'fehlt'")).toEqual([["vertrag-internet", "manuell"]]));
    expect(gezaehlt(dienste.vertragZuordnenVonHand)).toBe(1);
  });

  it("die Erkennung: die Probe zählt vor dem Speichern mit, und geschickt wird nur, was sich geändert hat", async () => {
    spielstand();
    const { u, b } = await vertragOeffnen("Halvern");
    await aufklappen(u, b, t("neu.selten"));
    await u.click(b.getByRole("button", { name: new RegExp(t("neu.vertraege.erkennung")) }));
    const e = await blatt(t("neu.vertraege.erkennung"));
    const { regel } = await dienste.vertragsregel("vertrag-internet");
    const probe = await dienste.erkennungsprobe(regel);
    expect(await e.findByRole("heading", { name: t("neu.vertraege.regel.treffer", { count: probe.anzahl }) })).toBeInTheDocument();
    await u.click(e.getByRole("button", { name: t("neu.vertraege.regel.dazu") }));
    const m = await blatt(t("neu.vertraege.regel.dazu"));
    await u.type(m.getByRole("textbox", { name: t("neu.vertraege.regel.was") }), "Nirgends*");
    await auswahlWaehlen(u, t("neu.vertraege.regel.pflicht"), t("neu.vertraege.regel.pflichtJa"));
    await u.click(m.getByRole("button", { name: t("neu.vertraege.regel.uebernehmen") }));
    const wieder = await blatt(t("neu.vertraege.erkennung"));
    expect(await wieder.findByRole("heading", { name: t("neu.vertraege.regel.treffer", { count: 0 }) })).toBeInTheDocument();
    expect(await wieder.findByText(t("neu.vertraege.regel.passtNie"))).toBeInTheDocument();
    await u.click(wieder.getByRole("button", { name: /^Nirgends/ }));
    await u.click((await blatt(t("neu.vertraege.regel.steht"))).getByRole("button", { name: t("neu.entfernen") }));
    const drittes = await blatt(t("neu.vertraege.erkennung"));
    expect(drittes.queryByRole("button", { name: /^Nirgends/ })).toBeNull();
    await u.click(drittes.getAllByRole("button", { name: new RegExp(`${t("neu.aendern")}$`) }).slice(-1)[0]!);
    await auswahlWaehlen(u, t("neu.vertraege.regel.tagVon"), "1.");
    await u.click(speichern(drittes));
    expect(await drittes.findByRole("alert")).toHaveTextContent(t("fehler.vertrag.fensterHalb"));
    await auswahlWaehlen(u, t("neu.vertraege.regel.tagBis"), "9.");
    await u.dblClick(speichern(drittes));
    await waitFor(() => expect(blaetter()).toHaveLength(1));
    expect(spion(dienste.vertragsregelAendern).mock.calls.slice(-1)).toEqual([["vertrag-internet", { tagVon: 1, tagBis: 9 }]]);
    expect((await dienste.vertragsregel("vertrag-internet")).regel).toEqual({ ...regel, tagVon: 1, tagBis: 9 });
  });

  it("die Kategorie geht erst nach der Rückfrage auf alle Zahlungen", async () => {
    spielstand();
    db.run("UPDATE ist_buchung SET kategorie_id = 'kat-sport' WHERE vertrag_id = 'vertrag-internet'");
    const { u, b } = await vertragOeffnen("Halvern");
    await aufklappen(u, b, t("neu.selten"));
    const name = zeileVon(b, t("neu.vertraege.uebertragen.titel")).getByRole("button").querySelector("small")!.textContent!;
    await u.click(b.getByRole("button", { name: new RegExp(t("neu.vertraege.uebertragen.titel")) }));
    const f = await blatt(t("neu.vertraege.uebertragen.frage", { name }));
    expect(gezaehlt(dienste.vertragskategorieUebertragen)).toBe(0);
    await u.dblClick(f.getByRole("button", { name: t("neu.vertraege.uebertragen.knopf") }));
    await waitFor(() => expect(blaetter()).toHaveLength(1));
    expect(gezaehlt(dienste.vertragskategorieUebertragen)).toBe(1);
    expect(reihen("SELECT count(*) FROM ist_buchung WHERE vertrag_id = 'vertrag-internet' AND kategorie_id = 'kat-sport'")).toEqual([[0]]);
  });

  it("Vertragsnummer, Notizen und Inhaber stehen da, wenn es sie gibt", async () => {
    spielstand();
    db.run("INSERT INTO person (id, name) VALUES ('person-probe', 'Ohlertine')");
    db.run("UPDATE vertrag SET vertragsnummer = 'K-77', notizen = 'Erst nach Rückruf', inhaber_id = 'person-probe' WHERE id = 'vertrag-internet'");
    const { b } = await vertragOeffnen("Halvern");
    expect(zeileVon(b, t("neu.vertraege.nummer")).getByText("K-77")).toBeInTheDocument();
    expect(b.getByText("Erst nach Rückruf")).toBeInTheDocument();
    expect(zeileVon(b, t("neu.vertraege.inhaber")).getByText("Ohlertine")).toBeInTheDocument();
  });

  it("sagt, wenn es den Vertrag nicht mehr gibt", async () => {
    spielstand();
    const { u, alle } = await alleVertraege();
    spion(dienste.vertragsblatt).mockResolvedValueOnce(null);
    await u.click(alle.getByRole("button", { name: /^Halvern/ }));
    expect(await screen.findByText(t("neu.vertraege.weg"))).toBeInTheDocument();
  });
});

describe("Ändern", () => {
  it("schickt nur, was geändert wurde, und ohne Änderung nichts", async () => {
    spielstand();
    const { u, form } = await aendern("Halvern");
    await u.click(speichern(form));
    await blatt("Halvern");
    expect(gezaehlt(dienste.vertragAendern)).toBe(0);
    await u.click((await blatt("Halvern")).getByRole("button", { name: t("neu.bearbeiten", { name: "Halvern" }) }));
    const noch = await blatt(t("neu.vertraege.aendern", { name: "Halvern" }));
    await noch.findByRole("button", { name: t("neu.speichern") });
    await u.clear(betragsfeld(noch));
    await u.type(betragsfeld(noch), "49");
    await u.dblClick(speichern(noch));
    await blatt("Halvern");
    expect(spion(dienste.vertragAendern).mock.calls).toEqual([["vertrag-internet", { betrag: 4900 }, HEUTE]]);
  });

  it("Turnus und Kündigung stehen dahinter; ein neuer Turnus zählt vom gezeigten Tag", async () => {
    spielstand();
    const { u, form } = await aendern("Halvern");
    await aufklappen(u, form);
    await auswahlWaehlen(u, t("neu.vertraege.wieOft"), t("neu.vertraege.turnus.quartalsweise"), form);
    await aufklappen(u, form, `^${t("neu.vertraege.kuendigung")}`);
    const frist = form.getByRole("textbox", { name: t("neu.vertraege.fristMonate") });
    expect(frist).toHaveValue("3");
    await u.clear(frist);
    await u.type(frist, "1");
    await u.click(speichern(form));
    await blatt("Halvern");
    expect(spion(dienste.vertragAendern).mock.calls).toEqual([["vertrag-internet", { rhythmus: "quartalsweise", naechste: "2026-07-05", kuendigung: { fristMonate: 1 } }, HEUTE]]);
  });

  it("wem er gehört, fragt der Stift nur, wenn es mehr als eine Person gibt", async () => {
    spielstand();
    const { u, form } = await aendern("Halvern");
    await aufklappen(u, form);
    expect(form.queryByText(t("neu.vertraege.inhaber"))).toBeNull();
    cleanup();
    db.run("INSERT INTO person (id, name, rolle) VALUES ('person-2', 'Ostrander', 'erwachsen')");
    const zu = await aendern("Halvern");
    await aufklappen(zu.u, zu.form);
    await auswahlWaehlen(zu.u, t("neu.vertraege.inhaber"), "Ostrander", zu.form);
    await zu.u.click(speichern(zu.form));
    await blatt("Halvern");
    expect(spion(dienste.vertragAendern).mock.calls).toEqual([["vertrag-internet", { inhaberId: "person-2" }, HEUTE]]);
  });

  it("Löschen fragt nach, nimmt den Vertrag und lässt die Buchungen", async () => {
    spielstand();
    const { u, form } = await aendern("Halvern");
    const buchungen = reihen("SELECT count(*) FROM ist_buchung");
    await aufklappen(u, form);
    await u.click(form.getByRole("button", { name: t("neu.vertraege.loeschen") }));
    const frage = await blatt(t("neu.vertraege.wirklich", { name: "Halvern" }));
    expect(gezaehlt(dienste.vertragLoeschen)).toBe(0);
    await u.click(frage.getByRole("button", { name: t("neu.vertraege.loeschen") }));
    await waitFor(() => expect(blaetter()).toHaveLength(0));
    expect(reihen("SELECT id FROM vertrag WHERE id = 'vertrag-internet'")).toEqual([]);
    expect(reihen("SELECT count(*) FROM ist_buchung")).toEqual(buchungen);
  });
});
