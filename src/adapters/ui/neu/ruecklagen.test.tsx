/** @vitest-environment jsdom */
// Die Rücklagen im echten Rahmen, gegen die echte In-Memory-Datenbank mit dem erfundenen
// Spielstand: mit Daten, leer, mit Fehler, mit Doppeltipp, und dass jede Handlung genau das
// schreibt, was sie sagt. Ob die Zahlen stimmen, prüft `adapters/ruecklagenseiten.test.ts`.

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
    "ruecklagenseite", "ruecklagendetails", "ruecklageblatt", "ruecklageErstellen", "ruecklageAendern", "ruecklageAbschliessen",
    "ruecklageLoeschen", "ruecklageRateLoeschen", "ruecklageZuordnen",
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
const alterScreen = vi.fn();
const reihen = (sql: string) => db.exec(sql)[0]?.values ?? [];
const raten = (id: string) => reihen(`SELECT ab_monat, betrag FROM ruecklage_rate WHERE ruecklage_id = '${id}' ORDER BY ab_monat`);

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

function oeffnen(bereich: Parameters<typeof gehe>[0]["bereich"] = "ruecklagen") {
  act(() => gehe({ bereich }));
  vi.clearAllMocks();
  rendere(<NeueOberflaeche sperren={() => {}} onAlterScreen={alterScreen} />);
  return userEvent.setup();
}

type Nutzer = ReturnType<typeof userEvent.setup>;
const knopf = (name: string) => screen.findByRole("button", { name: new RegExp(name) });
const blaetter = () => screen.queryAllByRole("dialog");
/** Das Blatt mit diesem Titel. */
const blatt = async (titel: string) => within(await screen.findByRole("dialog", { name: titel }));
const text = (titel: string) => glatt(screen.getByRole("dialog", { name: titel }).textContent);

async function ruecklageOeffnen(name: string) {
  const u = oeffnen();
  await u.click(await within(await screen.findByRole("main")).findByRole("button", { name: new RegExp(`^${name}`) }));
  const b = await blatt(name);
  await b.findByText(t("neu.ruecklagen.blatt.liegtAuf"));
  return { u, b };
}

async function aendern(name: string) {
  const { u, b } = await ruecklageOeffnen(name);
  await u.click(b.getByRole("button", { name: t("neu.bearbeiten", { name }) }));
  return { u, b: await blatt(t("neu.ruecklagen.aendern", { name })) };
}

const aufklappen = async (u: Nutzer, b: Awaited<ReturnType<typeof blatt>>) => u.click(b.getByRole("button", { name: new RegExp(`${t("neu.aendern")}$`) }));
const feld = (b: Awaited<ReturnType<typeof blatt>>, schluessel: string) => b.getByRole("textbox", { name: t("neu.inWaehrung", { name: t(schluessel), symbol: "€" }) });
const speichern = (u: Nutzer, b: Awaited<ReturnType<typeof blatt>>) => u.click(b.getByRole("button", { name: t("neu.speichern") }));

describe("Stand", () => {
  it("zeigt je Rücklage, was da ist, was fehlt und wann es geschafft ist", async () => {
    spielstand();
    const s = await dienste.ruecklagenseite(HEUTE);
    oeffnen();
    const reise = s.ruecklagen.find((r) => r.name === "Sommerreise")!;
    const zeile = glatt((await within(await screen.findByRole("main")).findByRole("button", { name: /^Sommerreise/ })).textContent);
    for (const wort of [
      euro(reise.stand),
      t("neu.ruecklagen.von", { betrag: euro(240000) }),
      t("neu.ruecklagen.fehlen", { betrag: euro(reise.ziel!.fehlt) }),
      t("neu.ruecklagen.geschafftIm", { monat: "August 2026" }),
      t("neu.ruecklagen.schonAusgegeben", { betrag: euro(reise.ausgegeben) }),
    ]) expect(zeile).toContain(wort);
    for (const r of s.ruecklagen) expect(within(seite()).getByRole("button", { name: new RegExp(`^${r.name}`) })).toBeInTheDocument();
    const kamera = glatt(within(seite()).getByRole("button", { name: /^Kamera/ }).textContent);
    expect(kamera).toContain(`${euro(s.ruecklagen.find((r) => r.name === "Kamera")!.imMinus)} ${t("neu.ruecklagen.imMinus")}`);
    const alles = glatt(seite().textContent);
    expect(alles).toContain(t("neu.ruecklagen.summeStand") + euro(s.zurueckgelegt));
    expect(alles).toContain(t("neu.ruecklagen.summeJeMonat") + euro(s.jeMonat));
  });

  it("ordnet wartende Buchungen zu: ein Tipp je Buchung, auch beim Doppeltipp", async () => {
    spielstand();
    const u = oeffnen();
    await u.click(await knopf(t("neu.ruecklagen.wartend.titel", { count: 3 })));
    const b = await blatt(t("neu.ruecklagen.wartend.blatt"));
    const { zeilen } = (await dienste.ruecklagenseite(HEUTE)).wartend;
    const gruppe = (name: string) => within(b.getByRole("group", { name: t("neu.ruecklagen.wartend.frage", { name }) }));
    await u.dblClick(gruppe(zeilen[0]!.name).getByRole("button", { name: "Rennrad" }));
    await waitFor(() => expect(b.queryByRole("group", { name: t("neu.ruecklagen.wartend.frage", { name: zeilen[0]!.name }) })).toBeNull());
    expect(spion(dienste.ruecklageZuordnen).mock.calls).toEqual([[{ istbuchungId: zeilen[0]!.buchungId, kategorieId: "kat-sport", ruecklageId: "rue-fall-rennrad" }]]);
    // Die nächste liegt jetzt unter dem Finger; einen Augenblick lang gilt der Tipp nicht.
    await u.click(gruppe(zeilen[1]!.name).getByRole("button", { name: "Rennrad" }));
    expect(gezaehlt(dienste.ruecklageZuordnen)).toBe(1);
    for (const z of zeilen.slice(1)) {
      await new Promise((r) => setTimeout(r, 400));
      await u.click(gruppe(z.name).getByRole("button", { name: t("neu.ruecklagen.wartend.keine") }));
      await waitFor(() => expect(b.queryByRole("group", { name: t("neu.ruecklagen.wartend.frage", { name: z.name }) })).toBeNull());
    }
    expect(b.getByText(t("neu.ruecklagen.wartend.fertig"))).toBeInTheDocument();
    expect(spion(dienste.ruecklageZuordnen).mock.calls[2]![0]).toMatchObject({ ruecklageId: null });
  });

  it("leer: ein Satz, auch in den Details, und „Neue Rücklage“ geht auch ohne Konto", async () => {
    const u = oeffnen();
    expect(await screen.findByText(t("neu.ruecklagen.leer"))).toBeInTheDocument();
    await u.click(await knopf(t("neu.ruecklagen.neu")));
    const b = await blatt(t("neu.ruecklagen.neu"));
    await u.type(await b.findByRole("textbox", { name: t("neu.ruecklagen.wofuer") }), "Ohlert");
    await u.type(feld(b, "neu.ruecklagen.ziel"), "1200");
    expect(text(t("neu.ruecklagen.neu"))).toContain(t("neu.ruecklagen.aufKeinem"));
    await speichern(u, b);
    await waitFor(() => expect(blaetter()).toHaveLength(0));
    expect(reihen("SELECT bezeichnung, ziel, frist_monate, konto_id FROM ruecklage")).toEqual([["Ohlert", 120000, 12, null]]);
  });

  it.each([
    ["Stand", null, () => dienste.ruecklagenseite],
    ["Details", "details", () => dienste.ruecklagendetails],
  ] as const)("%s sagt, wenn es nicht geklappt hat, und holt es auf Wunsch noch einmal", async (_n, reiter, aufruf) => {
    spielstand();
    oeffnen("aufgaben");
    spion(aufruf()).mockRejectedValueOnce(new Error("kaputt"));
    const u = userEvent.setup();
    act(() => gehe({ bereich: "ruecklagen" }));
    if (reiter) await u.click(await screen.findByRole("tab", { name: t(`neu.seite.${reiter}`) }));
    await u.click(within(await screen.findByRole("alert")).getByRole("button", { name: t("neu.fehler.nochmal") }));
    expect((await screen.findAllByText("Sommerreise")).length).toBeGreaterThan(0);
  });
});

describe("Neue Rücklage", () => {
  const formular = async () => {
    const u = oeffnen();
    await u.click(await knopf(t("neu.ruecklagen.neu")));
    const b = await blatt(t("neu.ruecklagen.neu"));
    await u.type(await b.findByRole("textbox", { name: t("neu.ruecklagen.wofuer") }), "Ohlert");
    return { u, b };
  };

  it("auf ein Ziel hin: der Satz rechnet mit, und genau das wird angelegt, einmal", async () => {
    spielstand();
    const { u, b } = await formular();
    await u.type(feld(b, "neu.ruecklagen.ziel"), "2400");
    await auswahlWaehlen(u, t("neu.ruecklagen.bisWann"), "Dezember 2026");
    await aufklappen(u, b);
    await auswahlWaehlen(u, t("neu.ruecklagen.seitWann"), "März 2026");
    await u.type(feld(b, "neu.ruecklagen.schonAngespart"), "600");
    const satz = text(t("neu.ruecklagen.neu"));
    expect(satz).toContain(t("neu.ruecklagen.betragJeMonat", { betrag: euro(20000) }));
    expect(satz).toContain(t("neu.ruecklagen.heuteDa", { betrag: euro(120000) }));
    await u.dblClick(b.getByRole("button", { name: t("neu.speichern") }));
    await waitFor(() => expect(blaetter()).toHaveLength(0));
    expect(spion(dienste.ruecklageErstellen).mock.calls).toEqual([[{ name: "Ohlert", form: { ziel: 240000, bis: "2026-12" }, seit: "2026-03", angespart: 60000, kontoId: "konto-tagesgeld" }]]);
    expect(glatt((await within(seite()).findByRole("button", { name: /^Ohlert/ })).textContent)).toContain(euro(120000));
  });

  it("ein fester Betrag mit Kategorie; was dort schon hängt, steht vorher da", async () => {
    spielstand();
    const { u, b } = await formular();
    await u.click(b.getByRole("button", { name: t("neu.ruecklagen.festerBetrag") }));
    await speichern(u, b);
    expect(await b.findByText(t("neu.fehlt"))).toBeInTheDocument();
    await u.type(feld(b, "neu.ruecklagen.jeMonat"), "50");
    await aufklappen(u, b);
    await auswahlWaehlen(u, t("neu.ruecklagen.kategorieFrage"), "Sport");
    expect(b.getByText(t("neu.ruecklagen.schonBelegt", { name: "Sport", namen: "Rennrad, Trainingslager" }))).toBeInTheDocument();
    await speichern(u, b);
    await waitFor(() => expect(blaetter()).toHaveLength(0));
    expect(spion(dienste.ruecklageErstellen).mock.calls[0]![0]).toEqual({ name: "Ohlert", form: { jeMonat: 5000 }, seit: "2026-06", kontoId: "konto-tagesgeld", kategorieId: "kat-sport" });
  });

  it("eine Absage steht im Formular, und die Eingabe bleibt", async () => {
    spielstand();
    const { u, b } = await formular();
    await u.type(feld(b, "neu.ruecklagen.ziel"), "100");
    await aufklappen(u, b);
    await u.type(feld(b, "neu.ruecklagen.schonAngespart"), "200");
    await speichern(u, b);
    expect(await b.findByRole("alert")).toHaveTextContent(t("fehler.ruecklage.zielSchonDa"));
    expect(b.getByRole("textbox", { name: t("neu.ruecklagen.wofuer") })).toHaveValue("Ohlert");
  });

  it("der Ersatz einer Sache wird in der alten Oberfläche angelegt", async () => {
    spielstand();
    const { u, b } = await formular();
    await u.click(b.getByRole("button", { name: new RegExp(t("neu.ruecklagen.ersatz")) }));
    await u.click(await b.findByRole("button", { name: new RegExp(`^${t("neu.buchung.inDerAlten")}`) }));
    expect(alterScreen).toHaveBeenCalledWith("ruecklagen");
  });
});

describe("Das Blatt einer Rücklage", () => {
  it("zeigt Stand, Ziel, Buchungen und Verlauf; eine Buchung geht auf", async () => {
    spielstand();
    const soll = (await dienste.ruecklageblatt("rue-fall-reise", { ab: 0, anzahl: 12 }, HEUTE))!;
    const { u, b } = await ruecklageOeffnen("Sommerreise");
    const inhalt = text("Sommerreise");
    expect(inhalt).toContain(euro(soll.stand));
    expect(inhalt).toContain(t("neu.ruecklagen.blatt.geschafft") + "August 2026");
    expect(inhalt).toContain(t("neu.ruecklagen.blatt.nurDa", { betrag: euro(soll.nurDa!) }));
    expect(b.getByRole("meter", { name: t("neu.ruecklagen.blatt.balken") })).toBeInTheDocument();
    expect(within(b.getByRole("list", { name: t("neu.ruecklagen.blatt.verlauf", { symbol: "€" }) })).getAllByRole("listitem")).toHaveLength(6);
    await u.click(b.getByRole("button", { name: new RegExp(t("neu.ruecklagen.blatt.zustande")) }));
    expect(glatt((await b.findAllByText("Mai 2026"))[1]!.closest("li")!.textContent)).toContain(t("neu.ruecklagen.blatt.ausgegeben", { betrag: euro(28700) }));
    await u.click(b.getByRole("button", { name: new RegExp(soll.uebrige.zeilen[0]!.name) }));
    expect(await (await blatt(soll.uebrige.zeilen[0]!.name)).findByText(t("neu.buchung.kategorie"))).toBeInTheDocument();
  });

  it("die wartenden stehen auch hier, und zugeordnet sinkt der Stand", async () => {
    spielstand();
    const { u, b } = await ruecklageOeffnen("Trainingslager");
    expect(b.getByRole("heading", { name: t("neu.ruecklagen.wartend.titel", { count: 3 }) })).toBeInTheDocument();
    await u.click(b.getAllByRole("button", { name: "Trainingslager" })[0]!);
    expect(await b.findByRole("heading", { name: t("neu.ruecklagen.wartend.titel", { count: 2 }) })).toBeInTheDocument();
    const danach = (await dienste.ruecklageblatt("rue-fall-lager", { ab: 0, anzahl: 12 }, HEUTE))!;
    expect(danach.imMinus).toBeGreaterThan(0);
    expect(text("Trainingslager")).toContain(euro(danach.imMinus));
  });

  it("der Ersatz einer Sache nennt Wert, Wertverlust und was ein Verkauf bringen müsste", async () => {
    spielstand();
    const { wertverlust } = (await dienste.ruecklageblatt("rue-fall-fernseher", { ab: 0, anzahl: 12 }, HEUTE))!;
    await ruecklageOeffnen("Fernseher");
    expect(text("Fernseher")).toContain(t("neu.ruecklagen.blatt.wertverlust") + euro(wertverlust!.bisHeute));
    expect(text("Fernseher")).toContain(t("neu.ruecklagen.blatt.verkauf") + euro(wertverlust!.verkauf));
  });

  it("ohne Kategorie führt der Weg zum Zuordnen in die alten Buchungen", async () => {
    spielstand();
    const { u, b } = await ruecklageOeffnen("Teleskop");
    await u.click(b.getByRole("button", { name: new RegExp(t("neu.ruecklagen.blatt.zuordnen")) }));
    await u.click(await b.findByRole("button", { name: new RegExp(`^${t("neu.buchung.inDerAlten")}`) }));
    expect(alterScreen).toHaveBeenCalledWith("konten");
  });

  it("ein Fehler steht im Blatt; eine Rücklage, die es nicht mehr gibt, ebenso", async () => {
    spielstand();
    const u = oeffnen();
    const zeile = await within(await screen.findByRole("main")).findByRole("button", { name: /^Sommerreise/ });
    spion(dienste.ruecklageblatt).mockRejectedValueOnce(new Error("kaputt"));
    await u.click(zeile);
    const b = await blatt("Sommerreise");
    db.run("DELETE FROM ruecklage WHERE id = 'rue-fall-reise'");
    await u.click(await b.findByRole("button", { name: t("neu.fehler.nochmal") }));
    expect(await b.findByText(t("neu.ruecklagen.weg"))).toBeInTheDocument();
  });
});

describe("Ändern", () => {
  it("der feste Betrag gilt ab diesem Monat; ohne Änderung wird nichts geschrieben", async () => {
    spielstand();
    const { u, b } = await aendern("Trainingslager");
    await speichern(u, b);
    await waitFor(() => expect(blaetter()).toHaveLength(1));
    expect(gezaehlt(dienste.ruecklageAendern)).toBe(0);
    await u.click((await blatt("Trainingslager")).getByRole("button", { name: t("neu.bearbeiten", { name: "Trainingslager" }) }));
    const n = await blatt(t("neu.ruecklagen.aendern", { name: "Trainingslager" }));
    await u.clear(feld(n, "neu.ruecklagen.jeMonat"));
    await u.type(feld(n, "neu.ruecklagen.jeMonat"), "80");
    await u.dblClick(n.getByRole("button", { name: t("neu.speichern") }));
    await waitFor(() => expect(blaetter()).toHaveLength(1));
    expect(spion(dienste.ruecklageAendern).mock.calls).toEqual([["rue-fall-lager", { jeMonat: { cent: 8000, abMonat: "2026-06" } }]]);
    await waitFor(() => expect(text("Trainingslager")).toContain(t("neu.ruecklagen.jeMonat") + euro(8000)));
  });

  it("Gilt ab reicht nicht vor den Beginn, und ein falscher Betrag geht nach einer Rückfrage weg", async () => {
    spielstand();
    db.run("INSERT INTO ruecklage_rate (ruecklage_id, ab_monat, betrag) VALUES ('rue-fall-lager', '2026-05', 4000)");
    const { u, b } = await aendern("Trainingslager");
    await aufklappen(u, b);
    await u.click(b.getByRole("combobox", { name: t("neu.ruecklagen.giltAb") }));
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(expect.arrayContaining(["April 2026", "Juni 2026"]));
    expect(screen.queryByRole("option", { name: "März 2026" })).toBeNull();
    await u.click(screen.getByRole("option", { name: "April 2026" }));
    expect(await b.findByText((_, e) => e?.tagName === "P" && glatt(e.textContent) === t("neu.ruecklagen.dannWieder", { monat: "Mai 2026", betrag: euro(4000) }))).toBeInTheDocument();
    await u.click(b.getByRole("button", { name: new RegExp(`Mai 2026.*${t("neu.entfernen")}$`) }));
    const frage = await blatt(t("neu.ruecklagen.betragEntfernen"));
    expect(text(t("neu.ruecklagen.betragEntfernen"))).toContain(t("neu.ruecklagen.folge.davor", { monat: "Mai 2026", betrag: euro(3000), statt: euro(4000) }));
    await u.dblClick(frage.getByRole("button", { name: t("neu.entfernen") }));
    await waitFor(() => expect(raten("rue-fall-lager")).toEqual([["2026-04", 3000]]));
    expect(gezaehlt(dienste.ruecklageRateLoeschen)).toBe(1);
  });

  it("ein anderes Ziel gilt ab diesem Monat und sagt vorher, was bleibt und was dann dazukommt", async () => {
    spielstand();
    const vorher = (await dienste.ruecklagenseite(HEUTE)).ruecklagen.find((r) => r.id === "rue-fall-reise")!;
    const { u, b } = await aendern("Sommerreise");
    const titel = t("neu.ruecklagen.aendern", { name: "Sommerreise" });
    await u.clear(feld(b, "neu.ruecklagen.ziel"));
    await u.type(feld(b, "neu.ruecklagen.ziel"), "3000");
    // Zehn von zwölf Monaten sind vorbei: 2.000 bleiben, 1.000 fehlen, zwei Monate sind übrig.
    expect(vorher.zurueckgelegt).toBe(200000);
    expect(text(titel)).toContain(t("neu.ruecklagen.vorschau", { bleibt: euro(200000), monat: "Juni 2026", betrag: euro(50000) }));
    expect(text(titel)).not.toContain(euro(vorher.stand + 50000));
    await speichern(u, b);
    await waitFor(() => expect(blaetter()).toHaveLength(1));
    expect(spion(dienste.ruecklageAendern).mock.calls).toEqual([["rue-fall-reise", { ziel: { cent: 300000, bis: "2026-08", abMonat: "2026-06" } }]]);
    await waitFor(() => expect(text("Sommerreise")).toContain(t("neu.ruecklagen.jeMonat") + euro(50000)));
    expect(text("Sommerreise")).toContain(euro(vorher.stand));
  });

  it("Gilt ab einem früheren Monat: was heute damit da ist, was wegfällt, und die Ziele bisher", async () => {
    spielstand();
    db.run("INSERT INTO ruecklage_zielaenderung VALUES ('rue-fall-reise', '2026-05', 260000, '2026-08')");
    const { u, b } = await aendern("Sommerreise");
    const titel = t("neu.ruecklagen.aendern", { name: "Sommerreise" });
    // Das Ziel, das heute gilt, steht da; ohne Änderung wird nichts geschrieben.
    expect(feld(b, "neu.ruecklagen.ziel")).toHaveValue("2.600,00");
    await aufklappen(u, b);
    expect(text(titel)).toContain(`${t("neu.ruecklagen.abMonat", { monat: "August 2025" })}${t("neu.ruecklagen.zielBis", { monat: "August 2026" })}${euro(240000)}`);
    await auswahlWaehlen(u, t("neu.ruecklagen.giltAb"), "April 2026");
    await u.clear(feld(b, "neu.ruecklagen.ziel"));
    await u.type(feld(b, "neu.ruecklagen.ziel"), "1000");
    expect(text(titel)).toContain(t("neu.ruecklagen.vorschauFertig", { bleibt: euro(160000), monat: "April 2026" }));
    expect(text(titel)).toContain(t("neu.ruecklagen.faelltWeg", { monat: "Mai 2026" }));
    // Bis Ende April 1.800, im Mai ein Drittel von 800: das fällt mit der Änderung ab Mai weg.
    expect(text(titel)).toContain(t("neu.ruecklagen.vorschauHeute", { betrag: euro(160000), statt: euro(206667) }));
    await speichern(u, b);
    await waitFor(() => expect(reihen("SELECT ab_monat, ziel, bis_monat FROM ruecklage_zielaenderung")).toEqual([["2026-04", 100000, "2026-08"]]));
    await waitFor(() => expect(text("Sommerreise")).toContain(t("neu.ruecklagen.erreicht")));
  });

  it("bei einer, die noch ausgebucht wird, gilt das Ziel weiter seit dem Beginn, und das steht da", async () => {
    spielstand();
    const { u, b } = await aendern("Kuechenmaschine");
    await u.clear(feld(b, "neu.ruecklagen.ziel"));
    await u.type(feld(b, "neu.ruecklagen.ziel"), "960");
    expect(text(t("neu.ruecklagen.aendern", { name: "Kuechenmaschine" }))).toContain(t("neu.ruecklagen.neuGerechnet", { monat: "November 2025", betrag: "X", statt: "Y" }).split("X")[0]);
    await speichern(u, b);
    await waitFor(() => expect(gezaehlt(dienste.ruecklageAendern)).toBe(1));
    expect(spion(dienste.ruecklageAendern).mock.calls[0]![1]).toEqual({ ziel: { cent: 96000, bis: "2026-11" } });
  });

  it("beim Ersatz einer Sache nur Name und Konto, der Wert in der alten Oberfläche", async () => {
    spielstand();
    const { u, b } = await aendern("Fernseher");
    expect(b.queryByRole("textbox", { name: new RegExp(`^${t("neu.ruecklagen.ziel")}`) })).toBeNull();
    const name = b.getByRole("textbox", { name: t("neu.ruecklagen.wofuer") });
    await u.clear(name);
    await u.type(name, "Bildschirm");
    await aufklappen(u, b);
    await auswahlWaehlen(u, t("neu.ruecklagen.konto"), t("neu.ruecklagen.keinKonto"));
    await speichern(u, b);
    await waitFor(() => expect(spion(dienste.ruecklageAendern).mock.calls).toEqual([["rue-fall-fernseher", { name: "Bildschirm", kontoId: null }]]));
    await u.click((await blatt("Bildschirm")).getByRole("button", { name: t("neu.bearbeiten", { name: "Bildschirm" }) }));
    const nochmal = await blatt(t("neu.ruecklagen.aendern", { name: "Bildschirm" }));
    await aufklappen(u, nochmal);
    await u.click(nochmal.getByRole("button", { name: new RegExp(`^${t("neu.ruecklagen.alt.wertverlust")}`) }));
    expect(alterScreen).toHaveBeenCalledWith("ruecklagen");
  });

  it("die von früher wird nicht abgeschlossen, sondern in der alten Oberfläche ausgebucht", async () => {
    spielstand();
    const { u, b } = await aendern("Kuechenmaschine");
    await aufklappen(u, b);
    expect(b.queryByRole("button", { name: t("neu.ruecklagen.abschliessen") })).toBeNull();
    await u.click(b.getByRole("button", { name: new RegExp(`^${t("neu.ruecklagen.alt.ausbuchen")}`) }));
    expect(alterScreen).toHaveBeenCalledWith("ruecklagen");
  });

  it("abschliessen sagt, was frei wird, und beendet schliesst es auch das Blatt", async () => {
    spielstand();
    const frei = (await dienste.abschlussvorschau("rue-fall-reise", HEUTE))!.frei;
    const { u, b } = await aendern("Sommerreise");
    await aufklappen(u, b);
    await u.click(b.getByRole("button", { name: t("neu.ruecklagen.abschliessen") }));
    const titel = t("neu.ruecklagen.abschluss.titel", { name: "Sommerreise" });
    const a = await blatt(titel);
    await waitFor(() => expect(text(titel)).toContain(t("neu.ruecklagen.abschluss.frei", { betrag: euro(frei) })));
    expect(feld(a, "neu.ruecklagen.abschluss.neuesZiel")).toHaveValue("2.400,00");
    await auswahlWaehlen(u, t("neu.ruecklagen.abschluss.danach"), t("neu.ruecklagen.abschluss.ende"));
    await u.dblClick(a.getByRole("button", { name: t("neu.ruecklagen.abschliessen") }));
    await waitFor(() => expect(blaetter()).toHaveLength(0));
    expect(spion(dienste.ruecklageAbschliessen).mock.calls).toEqual([["rue-fall-reise", { datum: HEUTE, folge: "ende" }, HEUTE]]);
    await waitFor(() => expect(within(seite()).queryByRole("button", { name: /^Sommerreise/ })).toBeNull());
  });

  it("entfernt sie erst nach der Rückfrage; Buchungen bleiben", async () => {
    spielstand();
    const buchungen = reihen("SELECT count(*) FROM ist_buchung")[0]![0];
    const { u, b } = await aendern("Teleskop");
    await aufklappen(u, b);
    await u.click(b.getByRole("button", { name: t("neu.ruecklagen.entfernen") }));
    expect(gezaehlt(dienste.ruecklageLoeschen)).toBe(0);
    const frage = await blatt(t("neu.ruecklagen.wirklich", { name: "Teleskop" }));
    await u.dblClick(frage.getByRole("button", { name: t("neu.ruecklagen.entfernen") }));
    await waitFor(() => expect(blaetter()).toHaveLength(0));
    expect(gezaehlt(dienste.ruecklageLoeschen)).toBe(1);
    expect(reihen("SELECT count(*) FROM ist_buchung")[0]![0]).toBe(buchungen);
  });
});

describe("Details", () => {
  it("trennt die Arten, zeigt alle zusammen und was diesen Monat eingegangen ist", async () => {
    spielstand();
    const d = await dienste.ruecklagendetails(HEUTE);
    const u = oeffnen();
    await u.click(await screen.findByRole("tab", { name: t("neu.seite.details") }));
    const panel = within(await screen.findByRole("tabpanel", { name: t("neu.seite.details") }));
    for (const g of d.gruppen) {
      const block = within((await panel.findByRole("heading", { name: t(`neu.ruecklagen.art.${g.art}`) })).closest("section")!);
      expect(block.getAllByRole("listitem")).toHaveLength(g.ruecklagen.length);
    }
    const reise = glatt(panel.getByRole("button", { name: /^Sommerreise/ }).textContent);
    expect(reise).toContain(t("neu.ruecklagen.aufKonto", { konto: "Tagesgeld 2" }));
    expect(reise).toContain("Aug. 2026");
    expect(within(panel.getByRole("list", { name: t("neu.ruecklagen.zusammen", { symbol: "€" }) })).getAllByRole("listitem")).toHaveLength(6);
    const monat = glatt(panel.getByRole("heading", { name: t("neu.ruecklagen.imMonat", { monat: "Juni" }) }).closest("section")!.textContent);
    expect(monat).toContain(t("neu.ruecklagen.vorgesehen") + euro(d.monat.vorgesehen));
    expect(monat).toContain(t("neu.ruecklagen.eingegangen") + euro(d.monat.eingegangen));
    await u.click(panel.getByRole("button", { name: /^Sommerreise/ }));
    expect(await (await blatt("Sommerreise")).findByRole("meter")).toBeInTheDocument();
  });
});
