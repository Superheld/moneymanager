/** @vitest-environment jsdom */
// Das Vermögen im echten Rahmen, gegen die echte In-Memory-Datenbank mit dem erfundenen
// Spielstand. Ob die Zahlen stimmen, prüft `adapters/vermoegensseiten.test.ts`.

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
    "vermoegensstand", "vermoegensdetails", "vermoegenswertErstellen", "schuldErstellen", "vermoegenswertAngabenAendern", "schuldAngabenAendern",
    "depotAngabenAendern", "vorsorgeZaehlt", "wertEintragen", "wertEntfernen", "vermoegenswertFuehren", "vermoegenswertLoeschen",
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
const v = (k: string, w: Record<string, unknown> = {}) => t(`neu.vermoegen.${k}`, w);
const glatt = (s: string | null | undefined) => (s ?? "").replace(/\s/g, " ");
const euro = (cent: number) => glatt(geldFormatierenMitSymbol(cent));
const aufrufe = (f: unknown) => (f as ReturnType<typeof vi.fn>).mock.calls;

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
function oeffnen(bereich: "vermoegen" | "vorsorge" = "vermoegen") {
  act(() => gehe({ bereich }));
  vi.clearAllMocks();
  rendere(<NeueOberflaeche sperren={() => {}} onAlterScreen={alterScreen} />);
  return userEvent.setup();
}
type U = ReturnType<typeof oeffnen>;

const blaetter = () => screen.queryAllByRole("dialog");
const blatt = async (titel: string) => within(await screen.findByRole("dialog", { name: titel }));
type B = Awaited<ReturnType<typeof blatt>>;
const zeile = (name: string) => screen.findByRole("button", { name: new RegExp(`^${name}`) });
const geldfeld = (b: B, art: string) => b.getByRole("textbox", { name: t("neu.inWaehrung", { name: v(`wert.${art}`), symbol: "€" }) });
const knopf = (b: B, name: string) => b.getByRole("button", { name });
const aufklappen = (u: U, b: B) => u.click(b.getByRole("button", { name: new RegExp(`${t("neu.aendern")}$`) }));

async function eintrag(name: string) {
  spielstand();
  const u = oeffnen();
  await u.click(await zeile(name));
  const b = await blatt(name);
  await b.findByRole("button", { name: t("neu.bearbeiten", { name }) });
  return { u, b };
}
async function stift(name: string) {
  const { u, b } = await eintrag(name);
  await u.click(knopf(b, t("neu.bearbeiten", { name })));
  const f = await blatt(t("neu.bearbeiten", { name }));
  return { u, b, f };
}

describe("Stand", () => {
  it("zeigt, was bleibt, was besessen und was geschuldet wird, und jede Zeile dazu", async () => {
    spielstand();
    const s = await dienste.vermoegensstand(HEUTE);
    oeffnen();
    await zeile("Kapitalversicherung");
    const text = glatt(document.querySelector("main")!.textContent);
    for (const teil of [v("alles") + euro(s.netto), v("besitzt") + euro(s.besitz), v("schuldest") + euro(s.schulden)]) expect(text).toContain(teil);
    for (const p of [...s.konten, ...s.depots, ...s.vermoegenswerte, ...s.offen]) expect(text).toContain(p.name);
  });

  it("ein Konto führt zu seinen Buchungen", async () => {
    spielstand();
    const u = oeffnen();
    await u.click(await zeile("Altersvorsorge"));
    expect(await screen.findByRole("heading", { level: 1, name: t("neu.bereich.konten") })).toBeInTheDocument();
  });

  it("leer sagt, was hierher gehört, und lässt eintragen: Art und Tag folgen von selbst", async () => {
    const u = oeffnen();
    await screen.findByText(v("leer"));
    await u.click(screen.getByRole("button", { name: v("eintragen") }));
    const b = await blatt(v("eintragen"));
    await u.click(await b.findByRole("button", { name: t("neu.speichern") }));
    expect(await b.findAllByText(t("neu.fehlt"))).toHaveLength(2);
    await u.type(b.getByRole("textbox", { name: v("name") }), "Lebensversicherung");
    expect(b.getByText(v("auszahlung"))).toBeInTheDocument();
    await u.type(geldfeld(b, "vermoegenswert"), "12.000");
    await u.dblClick(knopf(b, t("neu.speichern")));
    await waitFor(() => expect(blaetter()).toHaveLength(0));
    expect(aufrufe(dienste.vermoegenswertErstellen)).toEqual([[{ name: "Lebensversicherung", art: "versicherung", stichtag: HEUTE, betrag: 1200000 }, HEUTE]]);
    expect(await zeile("Lebensversicherung")).toBeInTheDocument();
  });

  it("eine Schuld nennt auf Wunsch, was damit bezahlt wurde", async () => {
    spielstand();
    const u = oeffnen();
    await u.click(await screen.findByRole("button", { name: v("eintragen") }));
    const b = await blatt(v("eintragen"));
    await u.click(await b.findByRole("button", { name: v("wahl.schuld") }));
    await u.type(b.getByRole("textbox", { name: v("name") }), "Autokredit");
    await u.type(geldfeld(b, "schuld"), "3.200");
    await aufklappen(u, b);
    await auswahlWaehlen(u, v("wofuer"), "Fahrzeug");
    await u.click(knopf(b, t("neu.speichern")));
    await waitFor(() => expect(blaetter()).toHaveLength(0));
    expect(aufrufe(dienste.schuldErstellen)).toEqual([[{ name: "Autokredit", art: "ratenkredit", stichtag: HEUTE, betrag: 320000, gegenstandId: "gegenstand-fahrzeug" }, HEUTE]]);
  });

  it("sagt, wenn es nicht geklappt hat, und holt es auf Wunsch noch einmal", async () => {
    spielstand();
    const u = oeffnen();
    await zeile("Kapitalversicherung");
    act(() => gehe({ bereich: "uebersicht" }));
    vi.mocked(dienste.vermoegensstand).mockRejectedValueOnce(new Error("kaputt"));
    act(() => gehe({ bereich: "vermoegen" }));
    await u.click(within(await screen.findByRole("alert")).getByRole("button", { name: t("neu.fehler.nochmal") }));
    expect(await zeile("Kapitalversicherung")).toBeInTheDocument();
  });
});

describe("Blatt eines Eintrags", () => {
  it("nimmt einen neuen Wert zu einem Tag; der vorige bleibt im Verlauf", async () => {
    const { u, b } = await eintrag("Fahrzeug");
    await u.click(knopf(b, v("neuerWert.vermoegenswert")));
    const f = await blatt(v("neuerWert.vermoegenswert"));
    await u.type(geldfeld(f, "vermoegenswert"), "15.000");
    await u.dblClick(knopf(f, t("neu.speichern")));
    await waitFor(() => expect(blaetter()).toHaveLength(1));
    expect(aufrufe(dienste.wertEintragen)).toEqual([["gegenstand-fahrzeug", { stichtag: HEUTE, betrag: 1500000 }, HEUTE]]);
    expect(await b.findByText(v("am.vermoegenswert", { datum: "15.06.2026" }))).toBeInTheDocument();
    expect(within(b.getByRole("list", { name: v("verlaufWerte.vermoegenswert", { symbol: "€" }) })).getAllByRole("listitem")).toHaveLength(5);
  });

  it("überschreibt keinen Tag, sondern sagt, was zu tun ist", async () => {
    const { u, b } = await eintrag("Fahrzeug");
    await dienste.wertEintragen("gegenstand-fahrzeug", { stichtag: HEUTE, betrag: 100 }, HEUTE);
    await u.click(knopf(b, v("neuerWert.vermoegenswert")));
    const f = await blatt(v("neuerWert.vermoegenswert"));
    await u.type(geldfeld(f, "vermoegenswert"), "15.000");
    await u.click(knopf(f, t("neu.speichern")));
    expect(await f.findByRole("alert")).toHaveTextContent(t("fehler.vermoegen.stichtagBelegt"));
  });

  it("entfernt einen falschen Eintrag nach der Rückfrage, die sagt, was danach gilt", async () => {
    const { u, b } = await eintrag("Fahrzeug");
    await u.click(b.getByRole("button", { name: new RegExp(`^${v("eingetragen")}`) }));
    await u.click(b.getByRole("button", { name: /^01\.12\.2025/ }));
    const frage = await blatt(v("falsch", { datum: "01.12.2025" }));
    expect(glatt(screen.getByRole("dialog", { name: v("falsch", { datum: "01.12.2025" }) }).textContent)).toContain(glatt(v("folge.davor", { datum: "01.12.2024", betrag: euro(1790000) })));
    await u.dblClick(knopf(frage, t("neu.entfernen")));
    await waitFor(() => expect(blaetter()).toHaveLength(1));
    expect(aufrufe(dienste.wertEntfernen)).toEqual([["gegenstand-fahrzeug", "2025-12-01"]]);
  });

  it("der Stift schickt nur, was anders ist", async () => {
    const { u, f } = await stift("Fahrzeug");
    await aufklappen(u, f);
    await auswahlWaehlen(u, v("vorsorge"), v("ja"));
    await u.click(knopf(f, t("neu.speichern")));
    await waitFor(() => expect(blaetter()).toHaveLength(1));
    expect(aufrufe(dienste.vermoegenswertAngabenAendern)).toEqual([["gegenstand-fahrzeug", { vorsorge: true }]]);
  });

  it("an der Schuld löst „Nichts davon“ den Verweis", async () => {
    const { u, f } = await stift("Ratenkredit");
    await aufklappen(u, f);
    await screen.findByRole("combobox", { name: v("wofuer") });
    await auswahlWaehlen(u, v("wofuer"), v("nichtsDavon"));
    await u.click(knopf(f, t("neu.speichern")));
    await waitFor(() => expect(blaetter()).toHaveLength(1));
    expect(aufrufe(dienste.schuldAngabenAendern)).toEqual([["schuld-ratenkredit", { gegenstandId: null }]]);
  });

  it("„Verkauft“ nimmt es aus der Summe und lässt es wiederfinden; Löschen fragt und nimmt alles mit", async () => {
    const { u, f } = await stift("Fahrzeug");
    await aufklappen(u, f);
    await u.click(knopf(f, v("beenden.vermoegenswert")));
    await u.click(knopf(await blatt(v("beendenFrage.vermoegenswert", { name: "Fahrzeug" })), v("beenden.vermoegenswert")));
    await waitFor(() => expect(blaetter()).toHaveLength(1));
    expect(aufrufe(dienste.vermoegenswertFuehren)).toEqual([["gegenstand-fahrzeug", false]]);
    await u.click(knopf(await blatt("Fahrzeug"), t("neu.schliessen")));
    await u.click(await zeile(v("beendete", { count: 1 })));
    await u.click(await zeile("Fahrzeug"));
    const b = await blatt("Fahrzeug");
    await u.click(await b.findByRole("button", { name: t("neu.bearbeiten", { name: "Fahrzeug" }) }));
    const noch = await blatt(t("neu.bearbeiten", { name: "Fahrzeug" }));
    await aufklappen(u, noch);
    expect(knopf(noch, v("dochNoch.vermoegenswert"))).toBeInTheDocument();
    await u.click(knopf(noch, v("loeschen")));
    const frage = await blatt(v("wirklich", { name: "Fahrzeug" }));
    expect(aufrufe(dienste.vermoegenswertLoeschen)).toHaveLength(0);
    await u.click(knopf(frage, v("loeschen")));
    await waitFor(() => expect(blaetter()).toHaveLength(0));
    expect(db.exec("SELECT COUNT(*) FROM vermoegenswert WHERE gegenstand_id = 'gegenstand-fahrzeug'")[0].values[0][0]).toBe(0);
  });
});

describe("Depot", () => {
  it("zeigt den Verlauf auch über Jahre, und je Papier ISIN, Kurs und Prozent", async () => {
    spielstand();
    db.run("UPDATE depotposition SET einstand_kurs = 100, stueck = 10, wert = 85000, kurs = 85, isin = 'XX0000000001' WHERE kennung = 'P2'");
    db.run("INSERT INTO depotwert (depot_id, stichtag, gesamtwert, erfasst_am) VALUES ('depot-1', '2023-11-30', 111100, '2023-11-30T00:00:00Z')");
    const jahre = await dienste.depotverlauf("depot-1", "jahre", HEUTE);
    const name = String(db.exec("SELECT bezeichnung FROM depot WHERE id = 'depot-1'")[0].values[0][0]);
    const u = oeffnen();
    // So heisst auch ein Konto.
    const depots = within((await screen.findByRole("heading", { name: v("depots") })).closest("section")!);
    await u.click(depots.getByRole("button", { name: new RegExp(`^${name}`) }));
    const b = await blatt(name);
    const text = () => glatt(screen.getAllByRole("dialog")[0].textContent);
    await waitFor(() => expect(text()).toContain("XX0000000001"));
    expect(text()).toContain(t("neu.vermoegen.kurs", { kurs: "85,00" }));
    expect(text()).toContain("−15 %");
    await u.click(b.getByRole("button", { name: v("spanne.jahre") }));
    const saeulen = () => within(b.getByRole("group", { name: v("depot.verlauf", { symbol: "€" }) })).getAllByRole("button");
    await waitFor(() => expect(saeulen()).toHaveLength(jahre.length));
    expect(jahre.length).toBeGreaterThan(1);
    await u.click(saeulen()[0]);
    expect(b.getByText(v("endeJahr", { jahr: jahre[0].id }))).toBeInTheDocument();
  });

  it("zeigt Wert, Konto und Papiere; der Stift ändert nur, was die Bank nicht weiss", async () => {
    const { u, b, f } = await stift("Zweitdepot");
    expect(b.getByText(v("keinePapiere"))).toBeInTheDocument();
    await auswahlWaehlen(u, v("depot.konto"), "Konto Depotbank");
    await u.click(knopf(f, t("neu.speichern")));
    await waitFor(() => expect(blaetter()).toHaveLength(1));
    expect(aufrufe(dienste.depotAngabenAendern)).toEqual([["depot-fall-2", { verrechnungskontoId: "konto-fall-verrechnung" }]]);
    expect(await b.findByText("Konto Depotbank")).toBeInTheDocument();
  });
});

describe("Details", () => {
  it("zeigen den Verlauf, auch über Jahre, woraus jede Säule besteht, und die Papiere", async () => {
    spielstand();
    const jahre = await dienste.vermoegensverlauf("jahre", HEUTE);
    const u = oeffnen();
    await u.click(await screen.findByRole("tab", { name: t("neu.seite.details") }));
    expect(await screen.findByText("Sammelanlage Breit")).toBeInTheDocument();
    const saeulen = () => screen.findByRole("group", { name: v("verlauf", { symbol: "€" }) });
    expect(within(await saeulen()).getAllByRole("button")).toHaveLength(6);
    await u.click(screen.getByRole("button", { name: v("spanne.jahre") }));
    await waitFor(async () => expect(within(await saeulen()).getAllByRole("button")).toHaveLength(jahre.length));
    await u.click(within(await saeulen()).getByRole("button", { name: new RegExp(`^${v("endeJahr", { jahr: "2025" })}`) }));
    const block = (await screen.findByRole("heading", { name: v("endeJahr", { jahr: "2025" }) })).closest("section")!;
    const soll = jahre.find((j) => j.id === "2025")!;
    expect(glatt(block.textContent)).toContain(v("alles") + euro(soll.netto));
    expect(glatt(block.textContent)).toContain(v("konten") + euro(soll.konten));
  });
});

describe("Was zur Vorsorge zählt", () => {
  const spalte = (b: B, name: string) => within(b.getByRole("heading", { name: v(`wahlVorsorge.${name}`) }).closest("section")!);
  // Rückt die Liste nach, gilt einen Augenblick lang kein Tipp.
  const ruhe = () => act(() => new Promise<void>((r) => setTimeout(r, 400)));

  it("ein Depot wechselt mit einem Tipp, ein Konto erst nach der Rückfrage", async () => {
    spielstand();
    const u = oeffnen();
    await u.click(await zeile(v("wahlVorsorge.titel")));
    const b = await blatt(v("wahlVorsorge.titel"));
    await b.findByText("Zweitdepot");
    await u.dblClick(spalte(b, "zaehltNicht").getByRole("button", { name: /^Zweitdepot/ }));
    expect(await spalte(b, "zaehlt").findByRole("button", { name: /^Zweitdepot/ })).toBeInTheDocument();
    expect(aufrufe(dienste.vorsorgeZaehlt)).toEqual([[{ art: "depot", id: "depot-fall-2" }, true]]);
    await ruhe();
    await u.click(spalte(b, "zaehlt").getByRole("button", { name: /^Altersvorsorge/ }));
    const frage = await blatt(v("wahlVorsorge.herausFrage", { name: "Altersvorsorge" }));
    expect(frage.getByText(v("wahlVorsorge.herausFolge"))).toBeInTheDocument();
    expect(aufrufe(dienste.vorsorgeZaehlt)).toHaveLength(1);
    await u.click(knopf(frage, v("wahlVorsorge.heraus")));
    expect(await spalte(b, "zaehltNicht").findByRole("button", { name: /^Altersvorsorge/ })).toBeInTheDocument();
  });

  it("jede Klasse, aus der ein Konto dazukommen kann, sagt, was sich dadurch ändert", () => {
    for (const klasse of ["liquide", "ruecklage", "sparen"]) for (const sprache of ["de", "en"]) expect(i18n.exists(`neu.vermoegen.wahlVorsorge.dazuVon.${klasse}`, { lng: sprache })).toBe(true);
  });
});
