/** @vitest-environment jsdom */
// Übersicht, Konten, „Zu erledigen" und das Blatt einer Buchung, im echten Rahmen und gegen
// die echte In-Memory-Datenbank mit dem erfundenen Spielstand: mit Daten, leer, mit Fehler, und
// dass jede Handlung genau das schreibt, was sie sagt.
//
// Die Zahlen werden mit der Antwort des Aufrufs verglichen, nicht abgeschrieben: ob sie
// stimmen, prüft `adapters/kontoseiten.test.ts`; hier geht es darum, dass sie dastehen.
//
// Gezählt wird an `dienste`: die Tür schlägt jeden Namen beim Aufruf dort nach. Die Spione
// reichen das Versprechen des echten Aufrufs durch, an ihm hängt die Änderungsmeldung.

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
    "uebersichtsstand", "kommtNoch", "monatsplan", "analysekosten", "kontostand", "kontomonat", "kontosuche", "kontowochen", "aufgaben", "buchungsblatt",
    "kategorienliste", "kategorieSetzen", "buchungenAbhaken", "dublettenFreigeben", "buchungEntfernen",
  ] as const;
  return { ...echt, ...Object.fromEntries(namen.map((n) => [n, vi.fn(echt[n] as (...a: unknown[]) => unknown)])) };
});

import { geldFormatierenMitSymbol } from "../../../application";
import i18n from "../../../i18n/i18n";
import { auswahlWaehlen, frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { seedEinspielen } from "../../../testwerkzeug/seedDaten";
import * as dienste from "../../dienste";
import { sqliteLedgerRepository } from "../../persistence/sqliteLedgerRepository";
import { sqliteZahlungskontoRepository } from "../../persistence/sqliteStammdatenRepositories";
import { ABFRAGEN } from "./bausteine/form";
import { gehe } from "./bausteine/verlauf";
import { NeueOberflaeche } from "./NeueOberflaeche";

const HEUTE = "2026-06-15";
const t = (k: string, w: Record<string, unknown> = {}) => String(i18n.t(k, w));
const glatt = (s: string | null | undefined) => (s ?? "").replace(/\s/g, " ");
const euro = (cent: number, mitVorzeichen = false) => glatt(geldFormatierenMitSymbol(cent, { mitVorzeichen }));
const spion = (f: unknown) => f as ReturnType<typeof vi.fn>;
const gezaehlt = (f: unknown) => spion(f).mock.calls.length;
const seite = () => document.querySelector<HTMLElement>("main")!;
const steht = (text: string) => waitFor(() => expect(glatt(seite().textContent)).toContain(text));

let db: Database;
const wert = (sql: string) => String(db.exec(sql)[0].values[0][0]);
const zeile = async (id: string) => (await sqliteLedgerRepository.nachIds([id]))[0];

beforeAll(sqlLaden);
beforeEach(async () => {
  // Nur die Uhr des Kalenders: echte Zeitgeber, sonst stünde alles, was wartet.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 5, 15, 12) });
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  act(() => gehe({ bereich: "uebersicht" }));
  await new Promise((r) => setTimeout(r, 20));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const spielstand = () => seedEinspielen(db, new Date(2026, 5, 15));

function oeffnen(bereich: Parameters<typeof gehe>[0]["bereich"], angabe?: string) {
  act(() => gehe({ bereich, angabe }));
  vi.clearAllMocks();
  rendere(<NeueOberflaeche sperren={() => {}} />);
  return userEvent.setup();
}

/** Eine Buchung von Hand, mit dem Marker. */
function buche(id: string, datum: string, betrag: number, konto = "konto-giro", ansehen = true) {
  db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle, notiz, zu_pruefen) VALUES (?, ?, ?, ?, 'Aufwand', 'manuell', ?, ?)", [id, datum, betrag, konto, `Name ${id}`, ansehen ? 1 : 0]);
}

/** Dieselbe Zahlung zweimal gebucht, aus zwei Läufen: die erste aus einem Abruf, die zweite aus einer Datei. */
function doppeltBuchen() {
  const laeufe = [wert("SELECT id FROM import_lauf WHERE quelle = 'fints' LIMIT 1"), wert("SELECT id FROM import_lauf WHERE quelle <> 'fints' LIMIT 1")];
  ["bank", "datei"].forEach((n, i) => {
    db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle) VALUES (?, ?, -4321, 'konto-giro', 'Aufwand', 'import')", [`zwei-${n}`, `2026-06-0${8 + i}`]);
    db.run(
      `INSERT INTO umsatz_roh (id, lauf_id, zahlung_id, buchungstag, betrag, waehrung, gegenpartei, verwendungszweck, roh_hash)
       VALUES (?, ?, ?, ?, -4321, 'EUR', 'Tielbeck', 'Probe', ?)`,
      [`u-${n}`, laeufe[i], `u-${n}`, `2026-06-0${8 + i}`, `h-${n}`],
    );
    db.run("INSERT INTO umsatz_verarbeitung (umsatz_id, zahlungskonto_id, status, istbuchung_id, geaendert_am) VALUES (?, 'konto-giro', 'verbucht', ?, '2026-06-09T00:00:00Z')", [`u-${n}`, `zwei-${n}`]);
  });
}

/** Eine Antwort, die erst kommt, wenn der Test sie freigibt. */
function verzoegern(f: unknown) {
  const echt = spion(f).getMockImplementation() as (...a: unknown[]) => Promise<unknown>;
  let frei!: () => void;
  const tor = new Promise<void>((r) => (frei = r));
  spion(f).mockImplementationOnce(async (...a: unknown[]) => {
    const antwort = await echt(...a);
    await tor;
    return antwort;
  });
  return async () => {
    await act(async () => {
      frei();
      await new Promise((r) => setTimeout(r, 10));
    });
  };
}

describe("Jede Seite sagt, wenn es nicht geklappt hat, und holt es auf Wunsch noch einmal", () => {
  it.each([
    ["uebersicht", null, () => dienste.uebersichtsstand],
    ["uebersicht", "details", () => dienste.analysekosten],
    ["uebersicht", "details", () => dienste.monatsplan],
    ["konten", null, () => dienste.kontostand],
    ["konten", "buchungen", () => dienste.kontomonat],
    ["aufgaben", null, () => dienste.aufgaben],
  ] as const)("%s %s", async (bereich, reiter, aufruf) => {
    spielstand();
    const u = oeffnen(bereich);
    if (reiter) await screen.findByRole("tab", { name: t(`neu.seite.${reiter}`) });
    else await waitFor(() => expect(document.querySelector("main")).not.toBeNull());
    // Neu zeichnen, diesmal mit einem Fehler beim ersten Versuch.
    act(() => gehe({ bereich: "budgets" }));
    spion(aufruf()).mockRejectedValueOnce(new Error("kaputt"));
    act(() => gehe({ bereich }));
    if (reiter) await u.click(await screen.findByRole("tab", { name: t(`neu.seite.${reiter}`) }));
    const klage = within(await screen.findByRole("alert"));
    await u.click(klage.getByRole("button", { name: t("neu.fehler.nochmal") }));
    await waitFor(() => expect(screen.queryByText(t("neu.fehler.titel"))).toBeNull());
  });
});

describe("Übersicht", () => {
  it("zeigt frei, Konten und Budgets und führt zu Aufgaben und Konto", async () => {
    spielstand();
    const s = await dienste.uebersichtsstand(HEUTE);
    const u = oeffnen("uebersicht");
    await steht(euro(s.frei));
    const text = glatt(seite().textContent);
    expect(text).toContain(t("neu.freiBis", { datum: "30.06." }));
    for (const b of s.budgets) expect(text).toContain(b.name);

    const kontozeile = (name: string) => glatt(within(seite()).getByRole("button", { name: new RegExp(`^${name}`) }).textContent);
    const giro = s.konten.find((k) => k.id === "konto-giro")!;
    expect(kontozeile(giro.name)).toBe(`${giro.name}${euro(giro.stand)}${t("neu.uebersicht.davonFrei")} ${euro(giro.frei)}`);
    const ohne = s.konten.find((k) => !k.liquide && !k.depot && k.frei === k.stand)!;
    expect(kontozeile(ohne.name)).toBe(`${ohne.name}${euro(ohne.stand)}`);

    await u.click(screen.getByRole("button", { name: new RegExp(t("neu.uebersicht.aufgaben", { count: s.aufgaben })) }));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(t("neu.bereich.aufgaben"));
    act(() => gehe({ bereich: "uebersicht" }));
    await u.click(await screen.findByRole("button", { name: /^Sparkonto/ }));
    await steht(euro(s.konten.find((k) => k.name === "Sparkonto")!.stand));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(t("neu.bereich.konten"));
  });

  /** Der Abschnitt mit dieser Überschrift. */
  const abschnitt = (titel: string) => screen.getByRole("heading", { name: titel }).closest("section")!;
  const zeilen = (e: HTMLElement) => within(e).queryAllByRole("listitem").map((l) => glatt(l.textContent));

  it("zuerst, was zuletzt gebucht wurde, dann, was noch kommt; ein Tipp öffnet das Blatt der Buchung", async () => {
    spielstand();
    const s = await dienste.uebersichtsstand(HEUTE);
    const u = oeffnen("uebersicht");
    await screen.findByRole("heading", { name: t("neu.uebersicht.zuletzt") });
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      t("neu.uebersicht.zuletzt"), t("neu.uebersicht.kommt", { datum: "30.06." }), t("neu.bereich.budgets"), t("neu.bereich.konten"),
    ]);
    expect(zeilen(abschnitt(t("neu.uebersicht.zuletzt")))).toEqual(
      s.zuletzt.map((z) => `${z.name}${z.datum.slice(8)}.06. ${z.nach ? t("neu.uebersicht.vonNach", { von: z.kontoName, nach: z.nach }) : z.kontoName}${euro(z.betrag, !z.nach)}`),
    );
    const kommt = abschnitt(t("neu.uebersicht.kommt", { datum: "30.06." }));
    expect(kommt.querySelector(".n-liste")).toHaveAttribute("data-geplant");
    expect(zeilen(kommt)).toHaveLength(6);
    // Was noch keine Buchung ist, lässt sich nicht öffnen.
    expect(within(kommt).getAllByRole("button")).toHaveLength(s.kommt.zeilen.filter((z) => z.buchungId).length + 1);
    expect(zeilen(kommt)[5]).toBe(
      `${t("neu.uebersicht.abgaenge")} ${euro(s.kommt.abgaenge)}${t("neu.uebersicht.eingaenge")} ${euro(s.kommt.eingaenge, true)}, ${t("neu.uebersicht.ohneUmbuchungen")}${t("neu.uebersicht.alleAnsehen")}`,
    );
    await u.click(within(abschnitt(t("neu.uebersicht.zuletzt"))).getAllByRole("button")[0]);
    await screen.findByRole("dialog", { name: s.zuletzt[0].name });
    expect(spion(dienste.buchungsblatt).mock.calls[0][0]).toBe(s.zuletzt[0].id);
  });

  it("nennt Überfälliges, Vorgemerktes, schon Gebuchtes und Umbuchungen beim Wort", async () => {
    spielstand();
    const echt = await dienste.uebersichtsstand(HEUTE);
    oeffnen("budgets");
    const z = { datum: "2026-06-18", kontoName: "Girokonto" };
    spion(dienste.uebersichtsstand).mockResolvedValueOnce({
      ...echt,
      kommt: {
        bis: "2026-06-30", anzahl: 4, abgaenge: -3500, eingaenge: 0, umbuchungen: 1, danach: 0,
        zeilen: [
          { ...z, id: "1", name: "Ohlert", betrag: -1000, datum: HEUTE, ueberfaelligSeit: "2026-06-03" },
          { ...z, id: "2", name: "Vibora", betrag: -2000, vorgemerkt: true },
          { ...z, id: "3", name: "Kesselmann", betrag: -500, buchungId: "3" },
          { ...z, id: "4", name: "Polster", betrag: 7000, nach: "Sparkonto" },
        ],
      },
    });
    act(() => gehe({ bereich: "uebersicht" }));
    await screen.findByText("Ohlert");
    expect(zeilen(abschnitt(t("neu.uebersicht.kommt", { datum: "30.06." }))).slice(0, 4)).toEqual([
      `Ohlert${t("neu.uebersicht.ueberfaellig", { datum: "03.06.2026" })}, Girokonto−10,00 €`,
      `Vibora18.06. ${t("neu.uebersicht.vorgemerkt")}, Girokonto−20,00 €`,
      `Kesselmann18.06. ${t("neu.uebersicht.schonGebucht")}, Girokonto−5,00 €`,
      `Polster18.06. ${t("neu.uebersicht.vonNach", { von: "Girokonto", nach: "Sparkonto" })}70,00 €`,
    ]);
  });

  it("am Monatsletzten ohne etwas Offenes sagt es das und führt zum nächsten Monat", async () => {
    vi.setSystemTime(new Date(2026, 5, 30, 12));
    seedEinspielen(db, new Date(2026, 5, 30));
    const u = oeffnen("uebersicht");
    const kommt = (await screen.findByRole("heading", { name: t("neu.uebersicht.kommt", { datum: "30.06." }) })).closest("section")!;
    expect(zeilen(kommt)).toEqual([t("neu.uebersicht.kommtNichts", { datum: "30.06." }), t("neu.uebersicht.danach") + t("neu.uebersicht.alleAnsehen")]);
    await u.click(within(kommt).getByRole("button"));
    const blatt = within(await screen.findByRole("dialog", { name: t("neu.uebersicht.kommtTitel") }));
    expect(await blatt.findByRole("heading", { name: "Juli 2026" })).toBeInTheDocument();
    expect(blatt.getByText(t("neu.uebersicht.monatNichts"))).toBeInTheDocument();
  });

  it("ein Konto ohne Buchungen und Verträge: beide Abschnitte sagen, dass nichts da ist", async () => {
    await sqliteZahlungskontoRepository.speichern({ id: "k", bezeichnung: "Alltag", typ: "Giro", klasse: "liquide", inhaberIds: [], saldo: 0 });
    oeffnen("uebersicht");
    expect(await screen.findByText(t("neu.uebersicht.nichtsGebucht"))).toBeInTheDocument();
    expect(zeilen(abschnitt(t("neu.uebersicht.kommt", { datum: "30.06." })))).toEqual([t("neu.uebersicht.kommtNichts", { datum: "30.06." })]);
  });

  it("Alle ansehen: beide Monate mit ihren Summen, seitenweise; nach einem Fehler noch einmal", async () => {
    spielstand();
    for (let i = 0; i < 30; i++) buche(`voraus-${String(i).padStart(2, "0")}`, "2026-07-10", -100, "konto-giro", false);
    const alles = await dienste.kommtNoch({ ab: 0, anzahl: 25 }, HEUTE);
    const u = oeffnen("uebersicht");
    const knopf = await screen.findByRole("button", { name: new RegExp(t("neu.uebersicht.alleAnsehen")) });
    expect(gezaehlt(dienste.kommtNoch)).toBe(0);
    spion(dienste.kommtNoch).mockRejectedValueOnce(new Error("kaputt"));
    await u.click(knopf);
    const blatt = within(await screen.findByRole("dialog", { name: t("neu.uebersicht.kommtTitel") }));
    await u.click(await blatt.findByRole("button", { name: t("neu.fehler.nochmal") }));
    const kopf = await blatt.findByRole("heading", { name: "Juli 2026" });
    const juli = kopf.closest("section")!;
    expect(zeilen(juli)[0]).toContain(euro(alles.monate[1].abgaenge));
    const juni = blatt.getByRole("heading", { name: t("neu.uebersicht.bis", { datum: "30.06." }) }).closest("section")!;
    expect(zeilen(juni)).toHaveLength(alles.monate[0].anzahl + 1);
    await u.click(blatt.getByRole("button", { name: t("neu.weitereLaden") }));
    await waitFor(() => expect(blatt.queryByRole("button", { name: t("neu.weitereLaden") })).toBeNull());
    expect(zeilen(juli)).toHaveLength(alles.monate[1].anzahl + 1);
    // Eine schon gebuchte Zeile öffnet ihr Blatt darüber.
    await u.click(within(juli).getAllByRole("button")[0]);
    await waitFor(() => expect(screen.getAllByRole("dialog").length).toBeGreaterThan(0));
    await waitFor(() => expect(gezaehlt(dienste.buchungsblatt)).toBe(1));
  });

  it("rückt ein Unterbudget ein und zeigt ein Depot mit dem Wert der Bank", async () => {
    spielstand();
    const echt = await dienste.uebersichtsstand(HEUTE);
    const depot = echt.konten.find((k) => k.id === "konto-depot")!;
    oeffnen("budgets");
    spion(dienste.uebersichtsstand).mockResolvedValueOnce({
      ...echt,
      konten: [{ ...depot, depot: { wert: 777700, stichtag: "2026-06-01" } }],
      budgets: [{ ...echt.budgets[0], name: "Oben", tiefe: 0 }, { ...echt.budgets[0], id: "unten", name: "Unten", tiefe: 1 }],
    });
    act(() => gehe({ bereich: "uebersicht" }));
    expect((await screen.findByText("Unten")).closest("li")).toHaveAttribute("data-tiefe", "1");
    expect(screen.getByText("Oben").closest("li")).not.toHaveAttribute("data-tiefe");
    const zeileDepot = glatt(screen.getByRole("button", { name: new RegExp(`^${depot.name}`) }).textContent);
    expect(zeileDepot).toContain("7.777,00 €");
    expect(zeileDepot).not.toContain(t("neu.uebersicht.davonFrei"));
  });

  it("sagt ohne Konto, was fehlt, und führt gleich zum Anlegen; ohne Aufgaben fehlt der Hinweis", async () => {
    const u = oeffnen("uebersicht");
    await u.click(await screen.findByRole("button", { name: t("neu.konten.leerKnopf") }));
    expect(await screen.findByRole("dialog", { name: t("neu.konto.neu") })).toBeInTheDocument();
  });

  it("nennt, was der App noch fehlt, in einer Zeile, und führt dorthin; fehlt nichts, fehlt die Zeile", async () => {
    spielstand();
    const u = oeffnen("uebersicht");
    const zeile = (was: string) => new RegExp(t("neu.uebersicht.fehlt.titel", { was: t(`neu.uebersicht.fehlt.${was}`) }));
    await screen.findByText(t("neu.uebersicht.zuletzt"));
    expect(screen.queryByRole("button", { name: zeile("budgets") })).toBeNull();
    const { budgetLoeschen } = await import("../../dienstzugang");
    for (const b of db.exec("SELECT id FROM budget")[0].values) await act(async () => void (await budgetLoeschen(String(b[0]))));
    await u.click(await screen.findByRole("button", { name: zeile("budgets") }));
    expect(await screen.findByRole("heading", { level: 1, name: t("neu.bereich.budgets") })).toBeInTheDocument();
  });

  it("Details: „Verträge“ zeigt, was abging und was noch kommt, mit denselben Summen", async () => {
    spielstand();
    const [plan, s] = [await dienste.monatsplan(HEUTE), await dienste.vertragsstand(HEUTE)];
    const v = plan.zeilen.find((z) => z.art === "vertraege")!;
    expect([Math.abs(v.gebucht), Math.abs(v.erwartet)]).toEqual([s.abgegangen, s.offen]);
    const u = oeffnen("uebersicht");
    await u.click(await screen.findByRole("tab", { name: t("neu.seite.details") }));
    const ende = (await screen.findByRole("heading", { name: t("neu.uebersicht.monatsende", { datum: "30.06." }) })).closest("section")!;
    await u.click(within(ende).getByRole("button", { name: /^Verträge/ }));
    const b = within(await screen.findByRole("dialog", { name: t("neu.bereich.vertraege") }));
    await b.findByRole("heading", { name: t("neu.vertraege.offenIm", { monat: "Juni" }) });
    expect(b.getAllByRole("listitem")).toHaveLength(s.offene.length + s.abgegangene.length);
  });

  it("Details: der laufende Monat bis heute und die Monate davor", async () => {
    spielstand();
    const p = await dienste.monatsplan(HEUTE);
    const u = oeffnen("uebersicht");
    // Erst beim Besuch geladen.
    await waitFor(() => expect(gezaehlt(dienste.uebersichtsstand)).toBe(1));
    expect(gezaehlt(dienste.analysekosten)).toBe(0);
    await u.click(screen.getByRole("tab", { name: t("neu.seite.details") }));
    await steht(t("neu.uebersicht.bisHeute", { monat: "Juni" }));
    const da = zeilen(abschnitt(t("neu.uebersicht.bisHeute", { monat: "Juni" })));
    const gebucht = p.zeilen.filter((z) => z.art === "einnahmen" || z.gebucht).map((z) => z.gebucht);
    expect(da).toHaveLength(gebucht.length + 1);
    [...gebucht, p.uebrig.gebucht].forEach((cent, i) => expect(da[i].endsWith(euro(cent)), da[i]).toBe(true));
    expect(within(screen.getByRole("list", { name: t("neu.uebersicht.monateDavor", { symbol: "€" }) })).getAllByRole("listitem")).toHaveLength(6);
  });

  it("Details: womit der Monat endet, je Zeile gebucht und noch erwartet", async () => {
    spielstand();
    const p = await dienste.monatsplan(HEUTE);
    const u = oeffnen("uebersicht");
    await u.click(await screen.findByRole("tab", { name: t("neu.seite.details") }));
    const block = (await screen.findByRole("heading", { name: t("neu.uebersicht.monatsende", { datum: "30.06." }) })).closest("section")!;
    const gezeigt = p.zeilen.filter((z) => z.art === "einnahmen" || z.gebucht || z.erwartet);
    const worte = (w: { gebucht: number; erwartet: number; ende: number }) =>
      `${t("neu.uebersicht.gebucht")} ${euro(w.gebucht)}${w.erwartet ? `, ${t("neu.uebersicht.noch")} ${euro(w.erwartet, true)}` : ""}${euro(w.ende)}`;
    const da = zeilen(block);
    expect(da).toHaveLength(gezeigt.length + 1);
    gezeigt.forEach((z, i) => expect(da[i].endsWith(worte(z)), da[i]).toBe(true));
    expect(da[da.length - 1]).toBe(t("neu.uebersicht.uebrigAmEnde") + worte(p.uebrig));
    expect(block.textContent).toContain(t("neu.uebersicht.monatsendeText"));
  });

  it("Details ohne Buchungen", async () => {
    const u = oeffnen("uebersicht");
    await u.click(await screen.findByRole("tab", { name: t("neu.seite.details") }));
    expect(await screen.findByText(t("neu.uebersicht.keineMonate"))).toBeInTheDocument();
  });
});

describe("Konten, Stand", () => {
  it("zeigt frei mit jeder Gruppe und jedem Posten; das Konto wechselt für beide Seiten", async () => {
    spielstand();
    const { konto } = await dienste.kontostand("konto-tagesgeld", HEUTE);
    expect(konto!.gruppen.length).toBeGreaterThan(0);
    const u = oeffnen("konten", "konto-giro");
    await steht(t("neu.konten.rechnung"));
    await auswahlWaehlen(u, t("neu.konten.waehlen"), konto!.name);
    await steht(euro(konto!.frei!));
    const text = glatt(seite().textContent);
    for (const g of konto!.gruppen) {
      expect(text).toContain(t(`neu.konten.gruppe.${g.art}`) + euro(-g.summe));
      for (const p of g.posten) expect(text).toContain(p.bezeichnung);
    }
    const stand = gezaehlt(dienste.kontostand);
    await u.click(screen.getByRole("tab", { name: t("neu.seite.buchungen") }));
    await waitFor(() => expect(spion(dienste.kontomonat).mock.calls[0][0]).toBe("konto-tagesgeld"));
    // Die Liste der Konten kommt vom Stand; ihn noch einmal zu rechnen, wäre teuer.
    expect(gezaehlt(dienste.kontostand)).toBe(stand);
  });

  it("nennt Überfälliges, Vorgemerktes, Unterwegs und Eingänge beim Wort, und ein Minus", async () => {
    spielstand();
    const echt = await dienste.kontostand("konto-giro", HEUTE);
    oeffnen("budgets");
    spion(dienste.kontostand).mockResolvedValueOnce({
      ...echt,
      konto: {
        ...echt.konto!, stand: 10000, frei: -15000, unterwegs: 5000,
        gruppen: [
          { art: "vertraege", summe: 20000, posten: [{ quelle: "vertrag", id: "v", bezeichnung: "Ohlert", betrag: 20000, datum: HEUTE, ueberfaelligSeit: "2026-06-03" }] },
          { art: "vorgemerkt", summe: 10000, posten: [{ quelle: "vormerkung", id: "m", bezeichnung: "Vibora", betrag: 10000, vorgemerkt: true }] },
        ],
        erwartet: [{ quelle: "vertrag", id: "e", bezeichnung: "Bezuege", betrag: 300000, datum: "2026-06-28", vonKontoId: "konto-tagesgeld", angerechnet: 5000 }],
      },
    });
    act(() => gehe({ bereich: "konten", angabe: "konto-giro" }));
    await steht("−150,00 €");
    const text = glatt(seite().textContent);
    expect(text).toContain(t("neu.konten.verplant"));
    expect(text).toContain(`Ohlert ${t("neu.konten.ueberfaellig", { datum: "03.06.2026" })}`);
    expect(text).toContain(`Vibora  ${t("neu.konten.vorgemerkt")}`);
    expect(text).toContain(t("neu.konten.unterwegsText"));
    const eingaenge = screen.getByRole("heading", { name: t("neu.konten.erwartet", { datum: "30.06." }) }).closest("section")!;
    expect(glatt(eingaenge.textContent)).toContain(t("neu.konten.erwartetText"));
    expect(glatt(eingaenge.textContent)).toContain("+3.000,00 €");
    expect(eingaenge.querySelector(".n-stark")).toBeNull();
  });

  it("ein stillgelegtes Konto zeigt seinen Stand und kein frei", async () => {
    spielstand();
    const { konto } = await dienste.kontostand("konto-alt", HEUTE);
    oeffnen("konten", "konto-alt");
    await steht(t("neu.konten.stillgelegt"));
    expect(glatt(seite().textContent)).toContain(euro(konto!.stand));
    expect(screen.queryByText(t("neu.konten.rechnung"))).toBeNull();
    expect(screen.queryByRole("button", { name: t("neu.konten.eintragen") })).toBeNull();
  });

  it("ohne Konto steht da, was hierher gehört", async () => {
    oeffnen("konten");
    expect(await screen.findByText(t("neu.konten.leer"))).toBeInTheDocument();
  });
});

describe("Konten, Buchungen", () => {
  const buchungen = async (konto = "konto-giro") => {
    const u = oeffnen("konten", konto);
    await u.click(await screen.findByRole("tab", { name: t("neu.seite.buchungen") }));
    return u;
  };
  const liste = () => within(screen.getByRole("tabpanel", { name: t("neu.seite.buchungen") }));

  it("neueste zuerst, mit Stand am Anfang und Ende; blättern, filtern, suchen", async () => {
    spielstand();
    const filter = { suche: "", art: "alle", waehrung: { code: "EUR", skala: 2 }, locale: "de-DE" } as const;
    const juni = (await dienste.kontomonat("konto-giro", "2026-06", filter, { ab: 0, anzahl: 25 }, HEUTE))!;
    const mai = (await dienste.kontomonat("konto-giro", "2026-05", filter, { ab: 0, anzahl: 25 }, HEUTE))!;
    const u = await buchungen();
    await steht(`${euro(juni.anfang)} ${t("neu.konten.amAnfang")}, ${euro(juni.ende)} ${t("neu.konten.heute")}`);
    const namen = () => liste().getAllByRole("listitem").map((l) => l.querySelector(".n-zeile-name")?.firstChild?.textContent);
    expect(namen()).toEqual(juni.zeilen.map((z) => z.name));
    expect(liste().getByRole("button", { name: t("neu.weiter") })).toHaveAttribute("aria-disabled", "true");

    await u.click(liste().getByRole("button", { name: t("neu.zurueck") }));
    await steht("Mai 2026");
    await waitFor(() => expect(namen()).toEqual(mai.zeilen.map((z) => z.name)));

    await u.click(liste().getByRole("button", { name: new RegExp(t("neu.konten.filtern")) }));
    await u.click(liste().getByRole("button", { name: t("neu.konten.art.einnahmen") }));
    await waitFor(() => expect(liste().getAllByRole("listitem").length).toBeLessThan(mai.zeilen.length));
    // Der Stand gehört dem Monat, nicht dem Filter.
    expect(glatt(seite().textContent)).toContain(euro(mai.ende));
  });

  it("sucht in allen Monaten, mit dem Jahr an jeder Zeile und ohne Kontostand; leer ist der Monat wieder da", async () => {
    spielstand();
    const filter = { suche: "Kolbeck", art: "alle", waehrung: { code: "EUR", skala: 2 }, locale: "de-DE" } as const;
    buche("alt", "2025-02-10", -1234, "konto-giro", false);
    db.run("UPDATE ist_buchung SET notiz = 'Kolbeck' WHERE id = 'alt'");
    const funde = (await dienste.kontosuche("konto-giro", filter, { ab: 0, anzahl: 25 }))!;
    const u = await buchungen();
    await steht(t("neu.konten.amAnfang"));
    await u.click(liste().getByRole("button", { name: new RegExp(t("neu.konten.filtern")) }));
    const feld = liste().getByRole("textbox", { name: t("neu.suchen") });
    await u.type(feld, "Kolbeck");
    await steht(t("neu.konten.gefunden", { count: funde.treffer }));
    await steht("10.02.2025");
    await steht(t("neu.konten.alleMonate"));
    expect(liste().getAllByRole("listitem")).toHaveLength(funde.zeilen.length);
    expect(glatt(seite().textContent)).not.toContain(t("neu.konten.amAnfang"));
    for (const name of [t("neu.zurueck"), t("neu.weiter")]) expect(liste().getByRole("button", { name })).toHaveAttribute("aria-disabled", "true");
    expect(gezaehlt(dienste.kontosuche), "eine Frage nach der Pause, nicht je Buchstabe").toBeLessThan(4);

    await u.type(feld, "gibtesnicht");
    expect(await screen.findByText(t("neu.konten.nirgendsGefunden"))).toBeInTheDocument();
    await u.clear(feld);
    await steht("Juni 2026");
    await steht(t("neu.konten.amAnfang"));
  });

  describe("neben dem Stand", () => {
    /** Ein Tablet, das sich drehen lässt. */
    const tablet = (quer: boolean) => {
      const hoerer = new Set<() => void>();
      vi.stubGlobal("matchMedia", (abfrage: string) => ({
        get matches() {
          return abfrage === ABFRAGEN.tablet || abfrage === ABFRAGEN.finger || (quer && abfrage === ABFRAGEN.zweiSpalten);
        },
        addEventListener: (_: string, h: () => void) => hoerer.add(h),
        removeEventListener: (_: string, h: () => void) => hoerer.delete(h),
      }));
      return (jetztQuer: boolean) =>
        act(() => {
          quer = jetztQuer;
          for (const h of [...hoerer]) h();
        });
    };
    const spalte = (name: string) => within(screen.getByRole("region", { name: t(`neu.seite.${name}`) }));
    const wahl = { name: t("neu.konten.waehlen") };
    const ueberschrift = (konto: string) => ({ name: t("neu.konten.buchungenAuf", { konto }) });

    it("in zwei Spalten wählt man das Konto nur links, und rechts wechselt es mit", async () => {
      spielstand();
      tablet(true);
      const { konten } = await dienste.kontostand(null, HEUTE);
      const u = oeffnen("konten");
      await screen.findByRole("heading", ueberschrift(konten[0].name));
      expect(spalte("buchungen").getByRole("heading", ueberschrift(konten[0].name))).toBeInTheDocument();
      expect(screen.getAllByRole("combobox", wahl)).toHaveLength(1);
      expect(spalte("stand").getByRole("combobox", wahl)).toHaveTextContent(konten[0].name);
      await auswahlWaehlen(u, wahl.name, konten[1].name);
      // Solange sich die Liste schliesst, ist der Rest für Vorlesehilfen weg.
      await waitFor(() => expect(spalte("buchungen").getByRole("heading", ueberschrift(konten[1].name))).toBeInTheDocument());
      await waitFor(() => expect(spion(dienste.kontomonat).mock.lastCall![0]).toBe(konten[1].id));
    });

    it("hochkant steht sie auf beiden Seiten, und beim Drehen bleibt der gewählte Monat", async () => {
      spielstand();
      const drehen = tablet(false);
      const u = await buchungen();
      expect(await liste().findByRole("combobox", wahl)).toBeInTheDocument();
      expect(screen.queryByRole("heading", ueberschrift(wert("SELECT bezeichnung FROM zahlungskonto WHERE id = 'konto-giro'")))).toBeNull();
      await u.click(liste().getByRole("button", { name: t("neu.zurueck") }));
      await steht("Mai 2026");
      drehen(true);
      expect(spalte("buchungen").queryByRole("combobox", wahl)).toBeNull();
      expect(spalte("buchungen").getByText("Mai 2026")).toBeInTheDocument();
    });
  });

  it("lädt weitere nach und hält nach einer Änderung, was geladen war", async () => {
    spielstand();
    for (let i = 0; i < 30; i++) buche(`viele-${String(i).padStart(2, "0")}`, "2026-06-10", -100 - i, "konto-sparen", false);
    const u = await buchungen("konto-sparen");
    await u.click(await screen.findByRole("button", { name: t("neu.weitereLaden") }));
    await waitFor(() => expect(screen.queryByRole("button", { name: t("neu.weitereLaden") })).toBeNull());
    const anzahl = liste().getAllByRole("listitem").length;
    expect(anzahl).toBeGreaterThanOrEqual(30);
    await act(async () => void (await (await import("../../dienstzugang")).kategorieSetzen(["viele-03"], "kat-steuern")));
    await waitFor(() => expect(glatt(screen.getByRole("button", { name: /^Name viele-03/ }).textContent)).toContain("Steuern"));
    expect(liste().getAllByRole("listitem")).toHaveLength(anzahl);
  });

  it("eine alte Antwort überschreibt nie die neue", async () => {
    spielstand();
    buche("nur-giro", "2026-06-10", -111, "konto-giro", false);
    buche("nur-spar", "2026-06-10", -222, "konto-sparen", false);
    oeffnen("konten", "konto-giro");
    await steht(t("neu.konten.rechnung"));
    const spaet = verzoegern(dienste.kontomonat);
    await userEvent.setup().click(screen.getByRole("tab", { name: t("neu.seite.buchungen") }));
    act(() => gehe({ bereich: "konten", angabe: "konto-sparen" }));
    await screen.findByText("Name nur-spar");
    await spaet();
    expect(screen.getByText("Name nur-spar")).toBeInTheDocument();
    expect(screen.queryByText("Name nur-giro")).toBeNull();
  });

  it("holt die nächsten Wochen erst beim Aufklappen", async () => {
    spielstand();
    const u = await buchungen();
    await steht(t("neu.konten.heute"));
    expect(gezaehlt(dienste.kontowochen)).toBe(0);
    await u.click(screen.getByRole("button", { name: new RegExp(t("neu.konten.wochen")) }));
    await steht(t("neu.konten.vonBis", { von: "15.06.", bis: "21.06." }));
    expect(gezaehlt(dienste.kontowochen)).toBe(1);
  });

  it("ein Monat ohne Buchungen sagt das", async () => {
    db.run("INSERT INTO zahlungskonto (id, bezeichnung, typ, klasse, kontostand) VALUES ('k1', 'Leerkonto', 'Giro', 'liquide', 0)");
    await buchungen("k1");
    expect(await screen.findByText(t("neu.konten.keineBuchungen"))).toBeInTheDocument();
  });
});

describe("Zu erledigen", () => {
  const offene = () => db.exec("SELECT id FROM ist_buchung WHERE zu_pruefen = 1 ORDER BY datum DESC, rowid DESC")[0]?.values.map((z) => String(z[0])) ?? [];
  const zeileVon = (name: string) => within(screen.getByText(name).closest("li")!);

  it("hakt eine einzelne ab und lässt die übrigen stehen", async () => {
    spielstand();
    buche("eine", "2026-06-14", -500);
    const vorher = offene();
    const davor = await zeile("eine");
    const u = oeffnen("aufgaben");
    await screen.findByText("Name eine");
    await u.dblClick(zeileVon("Name eine").getByRole("button", { name: new RegExp(t("neu.buchung.ohneKategorie")) }));
    await waitFor(() => expect(screen.queryByText("Name eine")).toBeNull());
    expect(gezaehlt(dienste.buchungenAbhaken)).toBe(1);
    expect(offene()).toEqual(vorher.filter((id) => id !== "eine"));
    expect(await zeile("eine")).toEqual({ ...davor, zuPruefen: undefined });
  });

  it("hakt alle ab, die zu sehen sind, sagt ihre Zahl, und der Rest rückt nach", async () => {
    spielstand();
    for (let i = 0; i < 25; i++) buche(`voll-${i}`, "2026-06-14", -500 - i);
    const vorher = offene().length;
    const u = oeffnen("aufgaben");
    await u.click(await screen.findByRole("button", { name: new RegExp(t("neu.abhaken.diese", { anzahl: 20 })) }));
    await waitFor(() => expect(offene()).toHaveLength(vorher - 20));
    expect(spion(dienste.buchungenAbhaken).mock.calls[0][0]).toHaveLength(20);
    // Der zweite Tipp eines Doppeltipps trifft die nachgerückten: er gilt nicht.
    const alle = await screen.findByRole("button", { name: new RegExp(t("neu.abhaken.alle")) });
    await u.click(alle);
    expect(offene()).toHaveLength(vorher - 20);
    await new Promise((r) => setTimeout(r, 400));
    await u.click(alle);
    await waitFor(() => expect(offene()).toEqual([]));
  });

  it("meldet einen Fehler an der Zeile, und nichts geht verloren", async () => {
    spielstand();
    buche("eine", "2026-06-14", -500);
    const u = oeffnen("aufgaben");
    await screen.findByText("Name eine");
    spion(dienste.buchungenAbhaken).mockRejectedValueOnce(new Error("Leitung weg"));
    const knopf = () => zeileVon("Name eine").getByRole("button", { name: new RegExp(t("neu.buchung.ohneKategorie")) });
    await u.click(knopf());
    expect(await zeileVon("Name eine").findByRole("alert")).toHaveTextContent("Leitung weg");
    expect(offene()).toContain("eine");
    await u.click(knopf());
    await waitFor(() => expect(offene()).not.toContain("eine"));
  });

  it("zwei gleiche: „Es sind zwei“ behält beide und fragt nicht wieder", async () => {
    spielstand();
    doppeltBuchen();
    const u = oeffnen("aufgaben");
    await u.click(await screen.findByRole("button", { name: t("neu.aufgaben.esSindZwei") }));
    await waitFor(() => expect(screen.queryByText(t("neu.aufgaben.doppelt"))).toBeNull());
    expect((await sqliteLedgerRepository.nachIds(["zwei-bank", "zwei-datei"])).length).toBe(2);
  });

  it("zwei gleiche: entfernen lässt sich nur, was nicht von der Bank kam", async () => {
    spielstand();
    doppeltBuchen();
    const u = oeffnen("aufgaben");
    await u.click(await screen.findByRole("button", { name: t("neu.aufgaben.vergleichen") }));
    const blatt = within(await screen.findByRole("dialog"));
    await u.click(await blatt.findByRole("button", { name: t("neu.aufgaben.dieseEntfernen") }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(gezaehlt(dienste.buchungEntfernen)).toBe(1);
    expect((await sqliteLedgerRepository.nachIds(["zwei-bank", "zwei-datei"])).map((b) => b.id)).toEqual(["zwei-bank"]);
    expect(wert("SELECT status FROM umsatz_verarbeitung WHERE umsatz_id = 'u-datei'")).toBe("neu");
  });

  it("zwei gleiche, beide von der Bank: es bleibt „Es sind zwei“", async () => {
    spielstand();
    doppeltBuchen();
    // Ein anderer Abruf: innerhalb eines Laufs gilt nichts als doppelt.
    db.run("INSERT INTO import_lauf (id, quelle, zeitpunkt) VALUES ('abruf-2', 'fints', '2026-06-10T00:00:00Z')");
    db.run("UPDATE umsatz_roh SET lauf_id = 'abruf-2' WHERE id = 'u-datei'");
    const u = oeffnen("aufgaben");
    await u.click(await screen.findByRole("button", { name: t("neu.aufgaben.vergleichen") }));
    const blatt = within(await screen.findByRole("dialog"));
    expect(await blatt.findByRole("button", { name: t("neu.aufgaben.esSindZwei") })).toBeInTheDocument();
    expect(blatt.queryByRole("button", { name: t("neu.aufgaben.dieseEntfernen") })).toBeNull();
    expect(blatt.queryByText(t("neu.aufgaben.folge"))).toBeNull();
  });

  it("sagt, wenn alles erledigt ist, und dann steht auch keine Zahl in „Mehr“", async () => {
    const u = oeffnen("aufgaben");
    expect(await screen.findByText(t("neu.aufgaben.fertig"))).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: t("neu.mehr") }));
    await waitFor(() => expect(gezaehlt(dienste.aufgaben)).toBe(2));
    expect(document.querySelector(".n-marke")).toBeNull();
  });

  it("die Marke in „Mehr“ nennt dieselbe Zahl wie die Übersicht", async () => {
    spielstand();
    const { aufgaben } = await dienste.uebersichtsstand(HEUTE);
    const u = oeffnen("uebersicht");
    await u.click(await screen.findByRole("button", { name: t("neu.mehr") }));
    await waitFor(() => expect(document.querySelector(".n-marke")).toHaveTextContent(String(aufgaben)));
  });
});

describe("Das Blatt einer Buchung", () => {
  const vonAufgaben = async (id: string) => {
    const u = oeffnen("aufgaben");
    await u.click(within((await screen.findByText(`Name ${id}`)).closest("li")!).getByRole("button", { name: t("neu.buchung.andere") }));
    return { u, blatt: within(await screen.findByRole("dialog")) };
  };
  /** Das Blatt einer beliebigen Buchung des Spielstands, über ihre Zeile im Konto. */
  const vomKonto = async (id: string) => {
    const b = await zeile(id);
    oeffnen("konten", b.kontoId);
    const u = userEvent.setup();
    db.run("UPDATE ist_buchung SET notiz = 'Gesucht', datum = '2026-06-15' WHERE id = ?", [id]);
    await u.click(await screen.findByRole("tab", { name: t("neu.seite.buchungen") }));
    await u.click(await screen.findByRole("button", { name: /^Gesucht/ }));
    return { u, blatt: within(await screen.findByRole("dialog")) };
  };

  it("ein Tipp ordnet zu und hakt ab, schreibt nur die Kategorie, und nur Betroffenes lädt neu", async () => {
    spielstand();
    buche("frisch", "2026-06-14", -1999);
    const davor = await zeile("frisch");
    const { u, blatt } = await vonAufgaben("frisch");
    const knoepfe = within(await blatt.findByRole("group", { name: t("neu.buchung.wofuer") })).getAllByRole("button");
    expect(knoepfe.length).toBeGreaterThan(1);
    expect(knoepfe.length).toBeLessThanOrEqual(5);
    const name = knoepfe[0].textContent!;
    vi.clearAllMocks();
    await u.dblClick(knoepfe[0]);
    // Das Blatt bleibt offen und zeigt jetzt, was gilt, mit dem Stift.
    await blatt.findByRole("button", { name: t("neu.bearbeiten", { name: "Name frisch" }) });
    expect(gezaehlt(dienste.kategorieSetzen)).toBe(1);
    const kategorieId = wert(`SELECT id FROM kategorie WHERE name = '${name}'`);
    expect(await zeile("frisch")).toEqual({ ...davor, kategorieId, kategorieHerkunft: "manuell", zuPruefen: undefined });
    expect(blatt.queryByRole("group", { name: t("neu.buchung.wofuer") })).toBeNull();
    await waitFor(() => expect(gezaehlt(dienste.aufgaben)).toBe(1));
    expect(gezaehlt(dienste.buchungsblatt)).toBe(1);
    for (const f of [dienste.kontostand, dienste.kontomonat, dienste.uebersichtsstand]) expect(gezaehlt(f)).toBe(0);
  });

  it("„Andere“ zeigt die ganze Liste zum Suchen; danach ist das Blatt noch offen", async () => {
    spielstand();
    buche("frisch", "2026-06-14", -1999);
    const { u, blatt } = await vonAufgaben("frisch");
    await u.click(within(await blatt.findByRole("group", { name: t("neu.buchung.wofuer") })).getByRole("button", { name: t("neu.buchung.andere") }));
    const wahl = within(await screen.findByRole("dialog", { name: t("neu.buchung.wofuer") }));
    await u.type(await wahl.findByRole("textbox", { name: t("neu.suchen") }), "steuern");
    // Umschichtungen stehen nicht zur Wahl: sie machten aus der Ausgabe eine Umbuchung ohne zweites Konto.
    await u.click(wahl.getByRole("button", { name: /^Steuern/ }));
    await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
    expect((await zeile("frisch")).kategorieId).toBe("kat-steuern");
  });

  it("ein Fehler steht im Blatt, geschrieben ist nichts, und die Wahl steht noch da", async () => {
    spielstand();
    buche("frisch", "2026-06-14", -1999);
    const { u, blatt } = await vonAufgaben("frisch");
    const gruppe = () => within(blatt.getByRole("group", { name: t("neu.buchung.wofuer") }));
    await blatt.findByRole("group", { name: t("neu.buchung.wofuer") });
    spion(dienste.kategorieSetzen).mockRejectedValueOnce(new Error("Leitung weg"));
    await u.click(gruppe().getAllByRole("button")[0]);
    expect(await blatt.findByRole("alert")).toHaveTextContent("Leitung weg");
    expect((await zeile("frisch")).zuPruefen).toBe(true);
    expect(gruppe().getAllByRole("button").length).toBeGreaterThan(1);
  });

  it.each([
    ["Umbuchung", "SELECT id FROM ist_buchung WHERE transfer_id IS NOT NULL AND konto_id = 'konto-giro' LIMIT 1"],
    ["aufgeteilte", "SELECT istbuchung_id FROM ist_buchung_aufteilung LIMIT 1"],
    ["Vertragszahlung", "SELECT id FROM ist_buchung WHERE vertrag_id = 'vertrag-miete' LIMIT 1"],
  ])("%s: keine Kategorie zu wählen, aber abhaken geht", async (_, sql) => {
    spielstand();
    const id = wert(sql);
    db.run("UPDATE ist_buchung SET zu_pruefen = 1 WHERE id = ?", [id]);
    const { u, blatt } = await vomKonto(id);
    await u.click(await blatt.findByRole("button", { name: new RegExp(t("neu.buchung.abhaken")) }));
    await waitFor(async () => expect((await zeile(id)).zuPruefen).toBeUndefined());
    await waitFor(() => expect(blatt.queryByRole("button", { name: new RegExp(t("neu.buchung.abhaken")) })).toBeNull());
    expect(blatt.queryByRole("group")).toBeNull();
    expect(blatt.queryByRole("button", { name: new RegExp(`^${t("neu.buchung.kategorie")}`) })).toBeNull();
  });

  it("nennt das Budget mit dem offenen Betrag und wechselt zu einer weiteren vom selben Empfänger", async () => {
    spielstand();
    const budget = (await dienste.budgetblatt("budget-lebensmittel", { ab: 0, anzahl: 12 }, HEUTE))!;
    const id = budget.uebrige.zeilen[0].id;
    const soll = (await dienste.buchungsblatt(id, HEUTE))!;
    expect(soll.weitere.length).toBeGreaterThan(0);
    const { u, blatt } = await vomKonto(id);
    await waitFor(() => expect(glatt(screen.getByRole("dialog").textContent)).toContain(euro(budget.offen)));
    const weitere = within(blatt.getByRole("heading", { name: t("neu.buchung.weitere") }).closest("section")!);
    await u.click(weitere.getAllByRole("button")[0]);
    await waitFor(() => expect(spion(dienste.buchungsblatt).mock.lastCall![0]).toBe(soll.weitere[0].id));
    await waitFor(() => expect(glatt(screen.getByRole("dialog").textContent)).toContain(euro(soll.weitere[0].betrag, true)));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });

  it("sagt, wenn es die Buchung nicht mehr gibt", async () => {
    spielstand();
    buche("frisch", "2026-06-14", -1999);
    oeffnen("aufgaben");
    const u = userEvent.setup();
    await screen.findByText("Name frisch");
    db.run("DELETE FROM ist_buchung WHERE id = 'frisch'");
    await u.click(within(screen.getByText("Name frisch").closest("li")!).getByRole("button", { name: t("neu.buchung.andere") }));
    expect(await screen.findByText(t("neu.buchung.weg"))).toBeInTheDocument();
  });
});
