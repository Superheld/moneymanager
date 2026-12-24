/** @vitest-environment jsdom */
// Die Einstellungen im echten Rahmen, gegen die echte In-Memory-Datenbank mit dem erfundenen
// Spielstand, in jeder der vier Betriebsarten: jede zeigt nur, was in ihr geht.
//
// Die Betriebsart ist gestellt und die Verwaltung des Servers gefälscht; die Fachaufrufe laufen
// weiter gegen die Datenbank dieses Tests. Der Weg über eine echte Leitung steht in `server/`.

import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell, art: "allein" as "allein" | "amServer" | "fenster" | "vorschau" };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));
vi.mock("../bausteine/neuladen", () => ({ oberflaecheNeuLaden: vi.fn() }));
vi.mock("../../dienstzugang", async (importOriginal) => {
  const echt = await importOriginal<typeof import("../../dienstzugang")>();
  const gefaelscht = [
    "verwaltungIch", "verwaltungGeraete", "verwaltungWiderrufen", "verwaltungZeitplan", "verwaltungZeitplanSetzen",
    "serverExportAusgeben", "bestandExport", "konfigurationExport", "sicherungsstand", "fensterAbmelden",
    "aktualisierungJetztSuchen", "aktualisierungInstallieren", "aktualisierungSuchen",
  ] as const;
  return {
    ...echt,
    serverBetrieb: () => halter.art === "amServer" || halter.art === "fenster",
    fensterBetrieb: () => halter.art === "fenster",
    vorschauBetrieb: () => halter.art === "vorschau",
    ...Object.fromEntries(gefaelscht.map((n) => [n, vi.fn()])),
  };
});

import i18n from "../../../i18n/i18n";
import { auswahlWaehlen, frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { seedEinspielen } from "../../../testwerkzeug/seedDaten";
import { EXPORT_FASSUNG } from "../../../application";
import { APP_VERSION } from "../../../version";
import * as tuer from "../../dienstzugang";
import { oberflaecheNeuLaden } from "../bausteine/neuladen";
import { beiSperrfrist } from "../bausteine/sperrfrist";
import { gehe } from "./bausteine/verlauf";
import { NeueOberflaeche } from "./NeueOberflaeche";

const t = (k: string, w: Record<string, unknown> = {}) => String(i18n.t(`neu.${k}`, w));
const e = (k: string, w: Record<string, unknown> = {}) => t(`einstellungen.${k}`, w);
const spion = (f: unknown) => f as ReturnType<typeof vi.fn>;

const AGENT = { kennung: "ag-1", name: "Probe-Agent", art: "agent", rechte: ["lesen"], zustand: "freigegeben", angelegtAm: "2026-05-02T10:00:00.000Z", zuletztAm: null, dies: false, passkey: "keiner" };
const HANDY = { ...AGENT, kennung: "ge-1", name: "Probe-Handy", art: "geraet", rechte: ["verwalten"], dies: true };
const PLAN = { an: true, uhrzeit: "06:10", produktnummerFehlt: false, zugaenge: [] };

let db: Database;
const alterScreen = vi.fn();
const sperren = vi.fn();

beforeAll(sqlLaden);
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 5, 15, 12) });
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  seedEinspielen(db, new Date(2026, 5, 15));
  halter.art = "allein";
  vi.clearAllMocks();
  spion(tuer.verwaltungIch).mockResolvedValue({ kennung: "ge-1", rechte: ["verwalten"], passwortGesetzt: true });
  spion(tuer.verwaltungGeraete).mockResolvedValue([HANDY, AGENT]);
  spion(tuer.verwaltungWiderrufen).mockResolvedValue({});
  spion(tuer.verwaltungZeitplan).mockResolvedValue(PLAN);
  spion(tuer.verwaltungZeitplanSetzen).mockResolvedValue(PLAN);
  spion(tuer.sicherungsstand).mockResolvedValue({ anzahl: 7, neueste: "2026-06-15", aelteste: "2026-01-02" });
  spion(tuer.aktualisierungSuchen).mockResolvedValue(null);
  act(() => gehe({ bereich: "uebersicht" }));
  await new Promise((r) => setTimeout(r, 20));
});
afterEach(() => {
  vi.useRealTimers();
});

async function oeffnen(art: typeof halter.art, seite: "app" | "agent" | "daten") {
  halter.art = art;
  act(() => gehe({ bereich: "einstellungen" }));
  rendere(<NeueOberflaeche sperren={sperren} onAlterScreen={alterScreen} />);
  const u = userEvent.setup();
  await u.click(await screen.findByRole("tab", { name: t(`seite.${seite}`) }));
  return { u, s: within(await screen.findByRole("tabpanel", { name: t(`seite.${seite}`) })) };
}
const blatt = async (titel: string) => within(await screen.findByRole("dialog", { name: titel }));
const zeile = (name: string) => ({ name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) });
const wert = (sql: string) => db.exec(sql)[0]?.values[0]?.[0];

describe("App", () => {
  const SPERRFRIST = "sperrtNach";
  it.each([
    ["allein", [SPERRFRIST, "passphrase", "jetztSperren", "beimStart", "suchen"], ["abmelden", "entsperren"]],
    ["amServer", [SPERRFRIST, "passphrase", "jetztSperren", "beimStart", "suchen"], ["abmelden", "entsperren"]],
    ["fenster", ["entsperren", "abmelden", "jetztSperren"], [SPERRFRIST, "passphrase", "beimStart", "suchen"]],
    ["vorschau", [], [SPERRFRIST, "passphrase", "jetztSperren", "abmelden", "entsperren", "beimStart", "suchen"]],
  ] as const)("%s zeigt nur, was dort geht", async (art, da, nicht) => {
    const { s } = await oeffnen(art, "app");
    expect(await s.findByText(APP_VERSION)).toBeInTheDocument();
    expect(s.getByText(e("region"))).toBeInTheDocument();
    expect(s.getByRole("button", { name: t("zurAlten") })).toBeInTheDocument();
    for (const k of da) expect(await s.findByText(e(k)), k).toBeInTheDocument();
    for (const k of nicht) expect(s.queryByText(e(k)), k).toBeNull();
  });

  it("die Sperrfrist wird gewählt, gespeichert und der App sofort gemeldet", async () => {
    const gemeldet = vi.fn();
    const abmelden = beiSperrfrist(gemeldet);
    const { u, s } = await oeffnen("allein", "app");
    await s.findByText(e("minuten", { count: 15 }));
    await u.click(s.getByRole("button", zeile(e("sperrtNach"))));
    await u.click((await blatt(e("sperrtNach"))).getByRole("button", { name: e("minuten", { count: 5 }) }));
    expect(await s.findByText(e("minuten", { count: 5 }))).toBeInTheDocument();
    expect(wert("SELECT wert FROM einstellung WHERE schluessel = 'zeitsperreMinuten'")).toBe("5");
    expect(gemeldet).toHaveBeenCalledExactlyOnceWith(5);
    abmelden();
    await u.click(s.getByRole("button", { name: e("jetztSperren") }));
    expect(sperren).toHaveBeenCalledOnce();
  });

  it("Personen: anlegen, ändern, löschen erst nach der Rückfrage", async () => {
    const { u, s } = await oeffnen("allein", "app");
    await u.click(await s.findByRole("button", { name: new RegExp(t("selten")) }));
    await u.click(await s.findByRole("button", zeile(e("personen"))));
    const b = await blatt(e("personen"));
    await u.click(b.getByRole("button", { name: e("person.neu") }));
    let f = await blatt(e("person.neu"));
    // Ohne Namen geht es nicht, und das Blatt bleibt stehen.
    await u.click(f.getByRole("button", { name: t("speichern") }));
    expect(f.getByText(t("fehlt"))).toBeInTheDocument();
    await u.type(f.getByRole("textbox", { name: e("name") }), "Probe Person");
    await u.type(f.getByRole("textbox", { name: e("person.rolle") }), "Gast");
    await u.click(f.getByRole("button", { name: t("speichern") }));
    await u.click(await b.findByRole("button", zeile("Probe Person")));
    f = await blatt(e("person.aendern", { name: "Probe Person" }));
    await u.type(f.getByRole("textbox", { name: e("name") }), " B.");
    await u.click(f.getByRole("button", { name: t("speichern") }));
    await u.click(await b.findByRole("button", zeile("Probe Person B.")));
    expect(db.exec("SELECT name, rolle FROM person WHERE name LIKE 'Probe%'")[0].values).toEqual([["Probe Person B.", "Gast"]]);
    await u.click((await blatt(e("person.aendern", { name: "Probe Person B." }))).getByRole("button", { name: e("person.loeschen") }));
    expect(wert("SELECT COUNT(*) FROM person WHERE name LIKE 'Probe%'")).toBe(1);
    await u.click((await blatt(e("loeschenTitel", { name: "Probe Person B." }))).getByRole("button", { name: e("person.loeschen") }));
    await waitFor(() => expect(b.queryByRole("button", zeile("Probe Person B."))).toBeNull());
    expect(wert("SELECT COUNT(*) FROM person WHERE name LIKE 'Probe%'")).toBe(0);
  });

  it("Unfertiges: das Training lässt sich einschalten und erst dann öffnen; der Schalter überlebt", async () => {
    const { u, s } = await oeffnen("allein", "app");
    await u.click(await s.findByRole("button", { name: new RegExp(t("selten")) }));
    await u.click(await s.findByRole("button", zeile(e("unfertiges"))));
    const b = await blatt(e("unfertiges"));
    // Zwei, die noch etwas schalten; die Ausgabe von Dateien steht jedem offen.
    expect(b.getAllByRole("switch")).toHaveLength(2);
    expect(b.queryByRole("button", zeile(e("trainingOeffnen")))).toBeNull();
    await u.click(b.getByRole("switch", { name: e("experiment.training") }));
    await u.click(await b.findByRole("button", zeile(e("trainingOeffnen"))));
    expect(wert("SELECT wert FROM einstellung WHERE schluessel = 'experiment.training'")).toBe("an");
    await waitFor(() => expect(window.history.state.moneymanager).toMatchObject({ bereich: "einstellungen", training: true }));
  });

  it.each(["amServer", "fenster"] as const)("Unfertiges: der zweite Bankweg steht am Server nicht da, er schaltete dort nichts (%s)", async (art) => {
    const { u, s } = await oeffnen(art, "app");
    await u.click(await s.findByRole("button", { name: new RegExp(t("selten")) }));
    await u.click(await s.findByRole("button", zeile(e("unfertiges"))));
    const b = await blatt(e("unfertiges"));
    expect(b.getAllByRole("switch").map((x) => x.getAttribute("aria-label"))).toEqual([e("experiment.training")]);
  });

  it("die Suche beim Start lässt sich ausschalten; gesucht wird trotzdem auf Druck", async () => {
    spion(tuer.aktualisierungJetztSuchen).mockResolvedValue({ art: "neu", aktualisierung: { version: "9.9.9" } });
    const { u, s } = await oeffnen("allein", "app");
    const schalter = await s.findByRole("switch", { name: e("beimStart") });
    const vorher = schalter.getAttribute("aria-checked");
    await u.click(schalter);
    await waitFor(() => expect(s.getByRole("switch", { name: e("beimStart") }).getAttribute("aria-checked")).not.toBe(vorher));
    expect(tuer.aktualisierungJetztSuchen).not.toHaveBeenCalled();
    await u.click(s.getByRole("button", { name: e("suchen") }));
    await u.click(await s.findByRole("button", { name: e("installieren", { version: "9.9.9" }) }));
    expect(tuer.aktualisierungInstallieren).toHaveBeenCalledOnce();
  });

  it("im Fenster fragt das Abmelden nach und lädt danach neu", async () => {
    const { u, s } = await oeffnen("fenster", "app");
    await u.click(s.getByRole("button", zeile(e("abmelden"))));
    expect(tuer.fensterAbmelden).not.toHaveBeenCalled();
    await u.click((await blatt(e("abmelden"))).getByRole("button", { name: e("abmeldenKnopf") }));
    await waitFor(() => expect(oberflaecheNeuLaden).toHaveBeenCalledOnce());
    expect(tuer.fensterAbmelden).toHaveBeenCalledOnce();
  });
});

describe("Agent", () => {
  it.each(["allein", "vorschau"] as const)("%s: ohne Server liest keiner, und niemand fragt danach", async (art) => {
    const { s } = await oeffnen(art, "agent");
    expect(await s.findByText(e("agentOhneServer"))).toBeInTheDocument();
    expect(s.queryAllByRole("button")).toHaveLength(art === "allein" ? 1 : 0);
    expect(tuer.verwaltungIch).not.toHaveBeenCalled();
  });

  it.each(["amServer", "fenster"] as const)("%s: zeigt, was er liest, und nimmt einem Agenten den Zugang", async (art) => {
    const { u, s } = await oeffnen(art, "agent");
    expect(s.getByText(e("liest.buchungen"))).toBeInTheDocument();
    await u.click(await s.findByRole("button", zeile(AGENT.name)));
    // Ein Gerät ist kein Agent; seine Verwaltung bleibt, wo das Passwort abgefragt wird.
    expect(s.queryByText(HANDY.name)).toBeNull();
    await u.click((await blatt(AGENT.name)).getByRole("button", { name: e("entziehen") }));
    expect(tuer.verwaltungWiderrufen).not.toHaveBeenCalled();
    spion(tuer.verwaltungGeraete).mockResolvedValue([HANDY, { ...AGENT, zustand: "widerrufen" }]);
    await u.click((await blatt(e("entziehenTitel", { name: AGENT.name }))).getByRole("button", { name: e("entziehen") }));
    expect(await s.findByText(e("keinAgent"))).toBeInTheDocument();
    expect(tuer.verwaltungWiderrufen).toHaveBeenCalledExactlyOnceWith(AGENT.kennung);
  });

  it("ohne das Recht zu verwalten steht keine Liste da, und sie wird nicht geholt", async () => {
    spion(tuer.verwaltungIch).mockResolvedValue({ kennung: "x", rechte: [], passwortGesetzt: false });
    const { s } = await oeffnen("fenster", "agent");
    expect(await s.findByText(e("nurVerwalter"))).toBeInTheDocument();
    expect(tuer.verwaltungGeraete).not.toHaveBeenCalled();
  });
});

describe("Daten", () => {
  it.each([
    ["allein", ["letzteSicherung", "ausfuhr", "serverVerbinden"], ["uhrzeit", "server"]],
    ["amServer", ["letzteSicherung", "ausfuhr", "server", "uhrzeit"], ["serverVerbinden"]],
    ["fenster", ["letzteSicherung", "ausfuhr", "server", "uhrzeit"], ["serverVerbinden"]],
    ["vorschau", [], ["letzteSicherung", "ausfuhr", "serverVerbinden", "server", "uhrzeit"]],
  ] as const)("%s zeigt nur, was dort geht", async (art, da, nicht) => {
    const { s } = await oeffnen(art, "daten");
    expect(await s.findByText("Hausbank")).toBeInTheDocument();
    expect(s.getByText(e("kategorien"))).toBeInTheDocument();
    for (const k of da) expect(await s.findByText(e(k)), k).toBeInTheDocument();
    for (const k of nicht) expect(s.queryByText(e(k)), k).toBeNull();
  });

  it("ohne das Recht zu verwalten fehlt nur der tägliche Abruf des Servers", async () => {
    spion(tuer.verwaltungIch).mockResolvedValue({ kennung: "x", rechte: [], passwortGesetzt: false });
    const { u, s } = await oeffnen("fenster", "daten");
    await s.findByText("Hausbank");
    await waitFor(() => expect(tuer.verwaltungIch).toHaveBeenCalled());
    expect(s.queryByText(e("taeglich"))).toBeNull();
    expect(tuer.verwaltungZeitplan).not.toHaveBeenCalled();
    await u.click(s.getByRole("button", zeile(e("ausfuhr"))));
    const b = await blatt(e("ausfuhr"));
    expect(await b.findByText(e("ausfuhrKeinRecht"))).toBeInTheDocument();
    expect(b.queryByRole("button", { name: e("ausfuhrKnopf") })).toBeNull();
  });

  it("der tägliche Abruf: Schalter und Uhrzeit, eine krumme Zeit bleibt wählbar", async () => {
    const { u, s } = await oeffnen("amServer", "daten");
    await u.click(await s.findByRole("button", zeile(e("uhrzeit"))));
    const b = await blatt(e("uhrzeit"));
    expect(b.getByRole("button", { name: /^06:10\s*✓$/ })).toBeInTheDocument();
    await u.click(b.getByRole("button", { name: "07:00" }));
    await waitFor(() => expect(tuer.verwaltungZeitplanSetzen).toHaveBeenLastCalledWith({ uhrzeit: "07:00" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await u.click(s.getByRole("switch", { name: e("taeglichAbrufen") }));
    expect(tuer.verwaltungZeitplanSetzen).toHaveBeenLastCalledWith({ an: false });
  });

  it("ein Bankzugang: TAN-Verfahren hinter dem Stift, Löschen fragt nach und lässt die Konten stehen", async () => {
    db.run("UPDATE bankzugang SET tan_medium = 'Altes Gerät', profil = ? WHERE id = 'zugang-giro'", [
      JSON.stringify({ tanVerfahren: [{ id: 942, name: "Verfahren A", medien: ["Altes Gerät"] }, { id: 943, name: "Verfahren B", medien: [] }] }),
    ]);
    const { u, s } = await oeffnen("allein", "daten");
    await u.click(await s.findByRole("button", zeile("Hausbank")));
    const b = await blatt("Hausbank");
    expect(b.getByText("Verfahren A")).toBeInTheDocument();
    // Von selbst ruft nur der Server ab.
    expect(b.queryByRole("switch")).toBeNull();
    await u.click(b.getByRole("button", { name: t("bearbeiten", { name: "Hausbank" }) }));
    await blatt(e("zugangAendern", { name: "Hausbank" }));
    await auswahlWaehlen(u, e("tan"), "Verfahren B");
    await u.click(screen.getByRole("button", { name: t("speichern") }));
    expect(await b.findByText("Verfahren B")).toBeInTheDocument();
    expect(db.exec("SELECT tan_verfahren_id, tan_medium, benutzer FROM bankzugang WHERE id = 'zugang-giro'")[0].values[0]).toEqual([943, null, "spielstand"]);

    const konten = wert("SELECT COUNT(*) FROM zahlungskonto");
    await u.click(b.getByRole("button", { name: t("bearbeiten", { name: "Hausbank" }) }));
    await u.click((await blatt(e("zugangAendern", { name: "Hausbank" }))).getByRole("button", { name: e("zugangLoeschen") }));
    await u.click((await blatt(e("zugangLoeschenTitel", { name: "Hausbank" }))).getByRole("button", { name: e("zugangLoeschen") }));
    await waitFor(() => expect(s.queryByText("Hausbank")).toBeNull());
    expect(wert("SELECT COUNT(*) FROM bankzugang WHERE id = 'zugang-giro'")).toBe(0);
    expect(wert("SELECT COUNT(*) FROM zahlungskonto")).toBe(konten);
  });

  it("am Server schaltet das Blatt den täglichen Abruf eines Zugangs", async () => {
    const { u, s } = await oeffnen("fenster", "daten");
    await u.click(await s.findByRole("button", zeile("Hausbank")));
    const schalter = (await blatt("Hausbank")).getByRole("switch", { name: e("taeglichAbrufen") });
    expect(schalter).toHaveAttribute("aria-checked", "false");
    await u.click(schalter);
    await waitFor(() => expect(schalter).toHaveAttribute("aria-checked", "true"));
    expect(wert("SELECT taeglicher_abruf FROM bankzugang WHERE id = 'zugang-giro'")).toBe(1);
  });

  it("Kategorien: anlegen, umbenennen und woanders einhängen; unter sich selbst geht nicht", async () => {
    const { u, s } = await oeffnen("vorschau", "daten");
    await u.click(s.getByRole("button", zeile(e("kategorien"))));
    const b = await blatt(e("kategorien"));
    await u.click(await b.findByRole("button", { name: e("kategorieNeu") }));
    const neu = await blatt(e("kategorieNeu"));
    await u.type(neu.getByRole("textbox", { name: e("name") }), "Probe oben");
    await u.click(neu.getByRole("button", { name: t("speichern") }));
    await u.click(await b.findByRole("button", zeile("Probe oben")));

    const f = await blatt(e("kategorieAendern", { name: "Probe oben" }));
    const feld = f.getByRole("textbox", { name: e("name") });
    await u.clear(feld);
    await u.type(feld, "Probe unten");
    await u.click(f.getByRole("combobox", { name: e("gehoertZu") }));
    expect(screen.queryByRole("option", { name: "Probe oben" })).toBeNull();
    const ziel = String(wert("SELECT name FROM kategorie WHERE eltern_id IS NULL AND name NOT LIKE 'Probe%' ORDER BY name"));
    await u.click(await screen.findByRole("option", { name: ziel }));
    await u.click(f.getByRole("button", { name: t("speichern") }));
    expect(await b.findByRole("button", zeile("Probe unten"))).toBeInTheDocument();
    expect(wert("SELECT e.name FROM kategorie k JOIN kategorie e ON e.id = k.eltern_id WHERE k.name = 'Probe unten'")).toBe(ziel);
  });

  it("Kategorie löschen: erst die Folgen, dann bleibt die Buchung ohne Kategorie stehen", async () => {
    const [id, name] = db.exec(
      "SELECT k.id, k.name FROM kategorie k JOIN ist_buchung b ON b.kategorie_id = k.id WHERE k.id NOT IN (SELECT kategorie_id FROM ist_buchung_aufteilung) LIMIT 1",
    )[0].values[0].map(String);
    const gebucht = Number(wert("SELECT COUNT(*) FROM ist_buchung"));
    const { u, s } = await oeffnen("allein", "daten");
    await u.click(s.getByRole("button", zeile(e("kategorien"))));
    const b = await blatt(e("kategorien"));
    await u.click((await b.findAllByRole("button", { name: new RegExp(`^${name}`) }))[0]);
    await u.click((await blatt(e("kategorieAendern", { name }))).getByRole("button", { name: e("kategorieLoeschen") }));
    const frage = await blatt(e("loeschenTitel", { name }));
    expect(frage.getByText(e("kategorieLoeschenText"))).toBeInTheDocument();
    expect(wert(`SELECT COUNT(*) FROM kategorie WHERE id = '${id}'`)).toBe(1);
    await u.click(frage.getByRole("button", { name: e("kategorieLoeschen") }));
    await waitFor(() => expect(wert(`SELECT COUNT(*) FROM kategorie WHERE id = '${id}'`)).toBe(0));
    expect(wert("SELECT COUNT(*) FROM ist_buchung")).toBe(gebucht);
  });

  it("Kategorien einlesen: erst ansehen, geschrieben wird mit dem zweiten Tipp, geändert wird nichts", async () => {
    db.run("DELETE FROM kategorie");
    db.run("INSERT INTO kategorie (id, name, default_charakter) VALUES ('b1', 'Wohnen', 'Aufwand')");
    const datei = (inhalt: string) => new File([inhalt], "probe.json", { type: "application/json" });
    const { u, s } = await oeffnen("vorschau", "daten");
    await u.click(s.getByRole("button", zeile(e("kategorien"))));
    const k = await blatt(e("kategorien"));
    await u.click(await k.findByRole("button", { name: new RegExp(e("kategorienWeitergeben")) }));
    // Die Vorschau hat keinen Ort für eine Datei.
    expect(k.queryByRole("button", zeile(e("kategorienDatei")))).toBeNull();
    await u.click(await k.findByRole("button", zeile(e("einlesen"))));
    const b = await blatt(e("einlesen"));
    await u.upload(b.getByLabelText(e("dateiWaehlen")), datei("kein json"));
    expect(await b.findByRole("alert")).toHaveTextContent(String(i18n.t("fehler.import.keinJson")));
    await u.upload(
      b.getByLabelText(e("dateiWaehlen")),
      datei(
        JSON.stringify({
          fassung: EXPORT_FASSUNG,
          erzeugt: "2026-09-22T08:00:00.000Z",
          kategorien: [
            { id: "d1", name: "Wohnen", elternId: null, defaultCharakter: "Ertrag" },
            { id: "d2", name: "Miete", elternId: "d1", defaultCharakter: "Aufwand" },
          ],
        }),
      ),
    );
    const tun = await b.findByRole("button", { name: e("planTun", { count: 1 }) });
    expect(b.queryByRole("alert")).toBeNull();
    expect(b.getByText(e("bleibt", { datei: e("art.Ertrag"), hier: e("art.Aufwand") }))).toBeInTheDocument();
    expect(wert("SELECT COUNT(*) FROM kategorie")).toBe(1);
    await u.click(tun);
    expect(await b.findByText(e("planFertig", { count: 1 }))).toBeInTheDocument();
    // Unter der vorhandenen, und die ist, wie sie war.
    expect(wert("SELECT eltern_id FROM kategorie WHERE name = 'Miete'")).toBe("b1");
    expect(wert("SELECT default_charakter FROM kategorie WHERE id = 'b1'")).toBe("Aufwand");
  });

  it("Kategorien als Datei: eigene Datei, ohne die Warnung der Buchungen", async () => {
    spion(tuer.konfigurationExport).mockResolvedValue("/tmp/ordnung.json");
    const { u, s } = await oeffnen("allein", "daten");
    await u.click(s.getByRole("button", zeile(e("kategorien"))));
    const k = await blatt(e("kategorien"));
    await u.click(await k.findByRole("button", { name: new RegExp(e("kategorienWeitergeben")) }));
    await u.click(await k.findByRole("button", zeile(e("kategorienDatei"))));
    const b = await blatt(e("kategorienDatei"));
    expect(b.queryByText(e("ausfuhrWarnung"))).toBeNull();
    await u.click(await b.findByRole("button", { name: e("ausfuhrKnopf") }));
    expect(await b.findByText(/ordnung\.json/)).toBeInTheDocument();
    expect(tuer.bestandExport).not.toHaveBeenCalled();
  });

  it("ohne Kategorien stehen die üblichen einen Tipp entfernt", async () => {
    db.run("DELETE FROM kategorie");
    const { u, s } = await oeffnen("allein", "daten");
    await u.click(s.getByRole("button", zeile(e("kategorien"))));
    await u.click(await (await blatt(e("kategorien"))).findByRole("button", { name: e("standard") }));
    await waitFor(() => expect(Number(wert("SELECT COUNT(*) FROM kategorie"))).toBeGreaterThan(5));
  });

  it("die Ausfuhr allein: erst die Warnung, dann der Ort der Datei, ohne Passwort", async () => {
    spion(tuer.bestandExport).mockResolvedValue("/tmp/probe.json");
    const { u, s } = await oeffnen("allein", "daten");
    await u.click(s.getByRole("button", zeile(e("ausfuhr"))));
    const b = await blatt(e("ausfuhr"));
    expect(b.getByText(e("ausfuhrWarnung"))).toBeInTheDocument();
    await u.click(await b.findByRole("button", { name: e("ausfuhrKnopf") }));
    expect(await b.findByText(/\/tmp\/probe\.json/)).toBeInTheDocument();
    expect(tuer.serverExportAusgeben).not.toHaveBeenCalled();
  });

  it("die Ausfuhr am Server fragt das Passwort, zeigt es nie und behält es nicht", async () => {
    spion(tuer.serverExportAusgeben).mockRejectedValueOnce(new Error("falsch")).mockResolvedValue({ art: "download", name: "probe.json" });
    const { u, s } = await oeffnen("fenster", "daten");
    await u.click(s.getByRole("button", zeile(e("ausfuhr"))));
    await u.click(await (await blatt(e("ausfuhr"))).findByRole("button", { name: e("ausfuhrKnopf") }));
    expect(tuer.serverExportAusgeben).not.toHaveBeenCalled();
    const feld = await screen.findByLabelText(String(i18n.t("verwaltung.passwort")));
    expect(feld).toHaveAttribute("type", "password");
    expect(feld).toHaveAttribute("autocomplete", "off");
    await u.type(feld, "probe-wort");
    await u.click(screen.getByRole("button", { name: String(i18n.t("verwaltung.bestaetigen")) }));
    // Beim ersten Mal falsch: der Dialog bleibt stehen und sagt es.
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: String(i18n.t("verwaltung.bestaetigen")) }));
    expect(await screen.findByText(/probe\.json/)).toBeInTheDocument();
    expect(document.querySelector('input[type="password"]')).toBeNull();
    expect(document.body.textContent).not.toContain("probe-wort");
  });
});
