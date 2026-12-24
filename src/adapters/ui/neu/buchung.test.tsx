/** @vitest-environment jsdom */
// Was man mit einer Buchung tut, im echten Rahmen und bis ins Schema: eintragen, ändern,
// aufteilen, umbuchen, Vertrag und Rücklage, merken, vergleichen, zurücknehmen, löschen.
//
// Welche Regeln dabei gelten, prüft `adapters/buchungspflege.test.ts`; hier geht es darum, dass
// jede Handlung zu finden ist und genau das schreibt, was sie sagt.

import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Database } from "sql.js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));

import { geldFormatierenMitSymbol } from "../../../application";
import i18n from "../../../i18n/i18n";
import { auswahlWaehlen, frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import { seedEinspielen } from "../../../testwerkzeug/seedDaten";
import * as dienste from "../../dienste";
import { sqliteLedgerRepository } from "../../persistence/sqliteLedgerRepository";
import { gehe } from "./bausteine/verlauf";
import { NeueOberflaeche } from "./NeueOberflaeche";

const t = (k: string, w: Record<string, unknown> = {}) => String(i18n.t(k, w));
const glatt = (s: string | null | undefined) => (s ?? "").replace(/\s/g, " ");
const euro = (cent: number) => glatt(geldFormatierenMitSymbol(cent, { mitVorzeichen: true }));
const anfang = (k: string, w?: Record<string, unknown>) => new RegExp(`^${t(k, w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);

let db: Database;
const wert = (sql: string) => String(db.exec(sql)[0]?.values[0]?.[0]);
const buchung = async (id: string) => (await sqliteLedgerRepository.nachIds([id]))[0];
const alterScreen = vi.fn();

beforeAll(sqlLaden);
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 5, 15, 12) });
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  alterScreen.mockClear();
  seedEinspielen(db, new Date(2026, 5, 15));
  act(() => gehe({ bereich: "uebersicht" }));
  await new Promise((r) => setTimeout(r, 20));
});
afterEach(() => {
  // Aus diesem Bereich führt nichts mehr in die alte Oberfläche.
  expect(alterScreen).not.toHaveBeenCalled();
  vi.useRealTimers();
});

const dialog = async (name: string | RegExp) => within(await screen.findByRole("dialog", { name }));
const nurEins = () => waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));

/** Eine Buchung im Konto antippen. */
async function blattVon(id: string, name = "Gesucht") {
  const b = await buchung(id);
  db.run("UPDATE ist_buchung SET notiz = ?, datum = '2026-06-15' WHERE id = ?", [name, id]);
  act(() => gehe({ bereich: "konten", angabe: b.kontoId }));
  rendere(<NeueOberflaeche sperren={() => {}} onAlterScreen={alterScreen} />);
  const u = userEvent.setup();
  await u.click(await screen.findByRole("tab", { name: t("neu.seite.buchungen") }));
  await u.click(await screen.findByRole("button", { name: new RegExp(`^${name}`) }));
  const blatt = await dialog(name);
  await blatt.findByText(t("neu.buchung.mehr"));
  return { u, blatt };
}
async function mehrVon(id: string) {
  const { u, blatt } = await blattVon(id);
  await u.click(blatt.getByRole("button", { name: anfang("neu.buchung.mehr") }));
  await blatt.findByRole("switch", { name: t("neu.buchung.merken") });
  return { u, blatt };
}
const bar = async (betrag = -1500, kategorieId: string | undefined = "kat-haushalt") =>
  (await dienste.buchungErfassen({ kontoId: "konto-bar", datum: "2026-06-14", betrag, charakter: "Aufwand", ...(kategorieId ? { kategorieId } : {}) })).id;

async function kategorieWaehlen(u: ReturnType<typeof userEvent.setup>, knopf: HTMLElement, name: string) {
  await u.click(knopf);
  const wahl = await dialog(t("neu.buchung.wofuer"));
  await u.type(await wahl.findByRole("textbox", { name: t("neu.suchen") }), name);
  await u.click(wahl.getByRole("button", { name: new RegExp(`^${name}`) }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: t("neu.buchung.wofuer") })).toBeNull());
}
const katfeld = (d: ReturnType<typeof within>) => d.getAllByRole("button", { name: anfang("neu.buchung.kategorie") });

describe("Buchung eintragen", () => {
  async function formular(konto = "konto-bar") {
    act(() => gehe({ bereich: "konten", angabe: konto }));
    rendere(<NeueOberflaeche sperren={() => {}} onAlterScreen={alterScreen} />);
    const u = userEvent.setup();
    await u.click(await screen.findByRole("button", { name: t("neu.konten.eintragen") }));
    const d = await dialog(t("neu.konten.eintragen"));
    await d.findByRole("textbox", { name: anfang("neu.buchung.betrag") });
    const vorher = new Set((await sqliteLedgerRepository.alle()).map((b) => b.id));
    const speichern = async () => {
      await u.click(d.getByRole("button", { name: t("neu.speichern") }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      return (await sqliteLedgerRepository.alle()).filter((b) => !vorher.has(b.id));
    };
    return { u, d, speichern };
  }

  it("eine Ausgabe mit Betrag, Name und Kategorie; Tag und Konto nimmt die App an", async () => {
    const { u, d, speichern } = await formular();
    expect(d.getByText(new RegExp("Haushaltskasse"))).toBeInTheDocument();
    await u.type(d.getByRole("textbox", { name: anfang("neu.buchung.betrag") }), "12,50");
    await u.type(d.getByRole("textbox", { name: t("neu.buchung.wofuerName") }), "Vibora");
    await kategorieWaehlen(u, katfeld(d)[0], "Haushalt");
    const neu = await speichern();
    expect(neu).toHaveLength(1);
    expect(neu[0]).toMatchObject({ betrag: -1250, kontoId: "konto-bar", datum: "2026-06-15", notiz: "Vibora", kategorieId: "kat-haushalt", charakter: "Aufwand", quelle: "manuell" });
  });

  it("die Richtung folgt der Kategorie, bis jemand sie wählt; ein getipptes Vorzeichen zählt als Wahl", async () => {
    const { u, d, speichern } = await formular();
    const richtung = (r: string) => d.getByRole("button", { name: t(`neu.buchung.art.${r}`) });
    await kategorieWaehlen(u, katfeld(d)[0], "Gehalt");
    expect(richtung("einnahme")).toHaveAttribute("aria-pressed", "true");
    const feld = d.getByRole("textbox", { name: anfang("neu.buchung.betrag") });
    await u.type(feld, "-20");
    expect(feld).toHaveValue("20");
    expect(richtung("ausgabe")).toHaveAttribute("aria-pressed", "true");
    await kategorieWaehlen(u, katfeld(d)[0], "Gehalt");
    expect((await speichern())[0]).toMatchObject({ betrag: -2000, kategorieId: "kat-gehalt" });
  });

  it("eine Einnahme ohne Kategorie", async () => {
    const { u, d, speichern } = await formular();
    await u.click(d.getByRole("button", { name: t("neu.buchung.art.einnahme") }));
    await u.type(d.getByRole("textbox", { name: anfang("neu.buchung.betrag") }), "30");
    const [neu] = await speichern();
    expect(neu).toMatchObject({ betrag: 3000, charakter: "Ertrag" });
    expect(neu.kategorieId).toBeUndefined();
  });

  it("eine Umbuchung zwischen eigenen Konten schreibt beide Seiten", async () => {
    const { u, d, speichern } = await formular();
    await u.click(d.getByRole("button", { name: t("neu.buchung.art.umbuchung") }));
    await u.type(d.getByRole("textbox", { name: anfang("neu.buchung.betrag") }), "40");
    await auswahlWaehlen(u, t("neu.buchung.nachKonto"), "Sparkonto");
    const neu = await speichern();
    expect(neu.map((b) => [b.kontoId, b.betrag]).sort()).toEqual([["konto-bar", -4000], ["konto-sparen", 4000]]);
    expect(neu[0].transferId).toBe(neu[1].transferId);
  });

  it("ohne Betrag wird nichts geschrieben", async () => {
    const { u, d } = await formular();
    const vorher = (await sqliteLedgerRepository.alle()).length;
    await u.click(d.getByRole("button", { name: t("neu.speichern") }));
    expect(await d.findByText(t("neu.fehlt"))).toBeInTheDocument();
    expect(await sqliteLedgerRepository.alle()).toHaveLength(vorher);
  });

  it("sind alle Konten an der Bank, sagt es das", async () => {
    db.run("UPDATE zahlungskonto SET aktiv = 0 WHERE id NOT IN (SELECT zahlungskonto_id FROM bankkonto_zuordnung)");
    act(() => gehe({ bereich: "konten", angabe: wert("SELECT zahlungskonto_id FROM bankkonto_zuordnung LIMIT 1") }));
    rendere(<NeueOberflaeche sperren={() => {}} onAlterScreen={alterScreen} />);
    await userEvent.setup().click(await screen.findByRole("button", { name: t("neu.konten.eintragen") }));
    expect(await screen.findByText(t("neu.buchung.nurBankkonten"))).toBeInTheDocument();
  });
});

describe("Ändern", () => {
  const stift = (u: ReturnType<typeof userEvent.setup>, blatt: ReturnType<typeof within>) => u.click(blatt.getByRole("button", { name: t("neu.bearbeiten", { name: "Gesucht" }) }));

  it("ein Tipp auf die Kategorie ändert sie, ohne den Stift", async () => {
    const id = await bar();
    const { u, blatt } = await blattVon(id);
    await kategorieWaehlen(u, blatt.getByRole("button", { name: anfang("neu.buchung.kategorie") }), "Steuern");
    await waitFor(async () => expect((await buchung(id)).kategorieId).toBe("kat-steuern"));
  });

  it("der Stift ändert Bezeichnung, Betrag, Richtung, Konto und Kategorie", async () => {
    const id = await bar();
    const { u, blatt } = await blattVon(id);
    await stift(u, blatt);
    const d = await dialog(t("neu.buchung.aendern"));
    const name = await d.findByRole("textbox", { name: t("neu.buchung.bezeichnung") });
    await u.clear(name);
    await u.type(name, "Kesselmann");
    const betrag = d.getByRole("textbox", { name: anfang("neu.buchung.betrag") });
    await u.clear(betrag);
    await u.type(betrag, "22");
    await u.click(d.getByRole("button", { name: t("neu.buchung.art.einnahme") }));
    await auswahlWaehlen(u, t("neu.buchung.konto"), "Sparkonto");
    await kategorieWaehlen(u, katfeld(d)[0], "Steuern");
    await u.click(d.getByRole("button", { name: t("neu.speichern") }));
    await nurEins();
    expect(await buchung(id)).toMatchObject({ notiz: "Kesselmann", betrag: 2200, kontoId: "konto-sparen", kategorieId: "kat-steuern", datum: "2026-06-15", charakter: "Aufwand" });
  });

  it("an der Bank stehen Tag und Betrag da, ohne Feld", async () => {
    const konto = wert("SELECT zahlungskonto_id FROM bankkonto_zuordnung LIMIT 1");
    const id = wert(`SELECT id FROM ist_buchung WHERE konto_id = '${konto}' AND transfer_id IS NULL AND quelle = 'import' AND vertrag_id IS NULL LIMIT 1`);
    const { betrag } = await buchung(id);
    const { u, blatt } = await blattVon(id);
    await stift(u, blatt);
    const d = await dialog(t("neu.buchung.aendern"));
    await d.findAllByText(t("neu.buchung.sagtDieBank"));
    expect(d.queryByRole("textbox", { name: anfang("neu.buchung.betrag") })).toBeNull();
    expect(d.queryByLabelText(t("neu.buchung.tag"))).toBeNull();
    expect(glatt(screen.getByRole("dialog", { name: t("neu.buchung.aendern") }).textContent)).toContain(euro(betrag));
    expect(d.getByRole("textbox", { name: t("neu.buchung.bezeichnung") })).toBeInTheDocument();
  });
});

describe("Aufteilen", () => {
  it("der erste Teil bekommt den Rest; danach lässt es sich ändern und aufheben", async () => {
    const id = await bar(-1500);
    const { u, blatt } = await mehrVon(id);
    await u.click(blatt.getByRole("button", { name: new RegExp(`${t("neu.buchung.aufteilenKlein")}$`) }));
    const d = await dialog(t("neu.buchung.aufteilen"));
    const davon = await d.findByRole("textbox", { name: anfang("neu.buchung.davon") });
    await u.type(davon, "20");
    await u.click(d.getByRole("button", { name: t("neu.speichern") }));
    expect(await d.findByRole("alert")).toHaveTextContent(/15,00/);
    await u.clear(davon);
    await u.type(davon, "5");
    await u.click(d.getByRole("button", { name: t("neu.speichern") }));
    expect(await d.findByText(t("neu.buchung.teilOhneKategorie"))).toBeInTheDocument();
    await kategorieWaehlen(u, katfeld(d)[0], "Steuern");
    await u.click(d.getByRole("button", { name: t("neu.speichern") }));
    await nurEins();
    const teile = async () => ((await buchung(id)).aufteilungen ?? []).map((a) => [a.kategorieId, a.betrag]).sort();
    expect(await teile()).toEqual([["kat-haushalt", -1000], ["kat-steuern", -500]]);

    await u.click(await blatt.findByRole("button", { name: anfang("neu.buchung.aufteilungAendern") }));
    const e = await dialog(t("neu.buchung.aufteilen"));
    await u.click(await e.findByRole("button", { name: t("neu.buchung.nichtAufteilen") }));
    await nurEins();
    expect(await teile()).toEqual([]);
  });
});

describe("Warum sie so zählt", () => {
  it("steht als ein Satz im Aufklapper und folgt der Kategorie", async () => {
    const { u, blatt } = await mehrVon(await bar(-1500, "kat-steuern"));
    expect(blatt.getByText(t("neu.buchung.zaehltWeil.ungeplant"))).toBeInTheDocument();
    await kategorieWaehlen(u, blatt.getByRole("button", { name: anfang("neu.buchung.kategorie") }), "Lebensmittel");
    expect(await blatt.findByText(t("neu.buchung.zaehltWeil.laufend", { name: "Lebensmittel" }))).toBeInTheDocument();
  });

  it("jede Einordnung hat einen Satz, in beiden Sprachen", () => {
    for (const art of ["einnahme", "fixkosten", "vertragOhneName", "laufend", "uebertrag", "ruecklage", "ruecklageOhneName", "vorsorgeKonto", "vorsorge", "umbuchung", "ungeplant", "wartet"])
      for (const lng of ["de", "en"]) expect(i18n.exists(`neu.buchung.zaehltWeil.${art}`, { lng, fallbackLng: [] }), `${lng} ${art}`).toBe(true);
  });
});

describe("Die Notiz an einem Teil", () => {
  it("lässt sich ändern und an einem anderen dazuschreiben", async () => {
    const id = await bar(-1500);
    await dienste.buchungAufteilen(id, [{ kategorieId: "kat-haushalt", betrag: 1000 }, { kategorieId: "kat-steuern", betrag: 500, notiz: "Kesselmann" }]);
    const { u, blatt } = await mehrVon(id);
    await u.click(blatt.getByRole("button", { name: anfang("neu.buchung.aufteilungAendern") }));
    const d = await dialog(t("neu.buchung.aufteilen"));
    const da = await d.findByRole("textbox", { name: t("neu.buchung.teilNotiz") });
    await u.clear(da);
    await u.type(da, "Vibora");
    await u.click(d.getByRole("button", { name: anfang("neu.buchung.teilNotizDazu") }));
    await u.type(d.getAllByRole("textbox", { name: t("neu.buchung.teilNotiz") })[1], "Ohlert");
    await u.click(d.getByRole("button", { name: t("neu.speichern") }));
    await nurEins();
    expect(((await buchung(id)).aufteilungen ?? []).map((a) => [a.kategorieId, a.notiz]).sort()).toEqual([["kat-haushalt", "Ohlert"], ["kat-steuern", "Vibora"]]);
  });

  it("steht im Blatt neben ihrer Kategorie", async () => {
    const id = await bar(-1500);
    await dienste.buchungAufteilen(id, [{ kategorieId: "kat-haushalt", betrag: 1000, notiz: "Kesselmann" }, { kategorieId: "kat-steuern", betrag: 500 }]);
    const { blatt } = await blattVon(id);
    expect(blatt.getByText("Kesselmann").closest("li")).toHaveTextContent(/10,00/);
  });
});

describe("Umbuchen", () => {
  it("die andere Seite antippen; danach hinüberwechseln und trennen", async () => {
    const id = await bar(-1500);
    db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle, notiz) VALUES ('drueben', '2026-06-13', 1500, 'konto-sparen', 'Ertrag', 'manuell', 'Einzahlung')");
    const { u, blatt } = await mehrVon(id);
    await u.click(blatt.getByRole("button", { name: anfang("neu.buchung.nurUmbuchung") }));
    const d = await dialog(t("neu.buchung.nurUmbuchung"));
    expect(d.getByText(t("neu.buchung.umbuchungOhneKategorie"))).toBeInTheDocument();
    await u.click(await d.findByRole("button", { name: /^Einzahlung/ }));
    await nurEins();
    expect((await buchung(id)).gegenkontoId).toBe("konto-sparen");

    await u.click(await blatt.findByRole("button", { name: anfang("neu.buchung.zurAnderen") }));
    const andere = await dialog("Einzahlung");
    await u.click(await andere.findByRole("button", { name: anfang("neu.buchung.mehr") }));
    await u.click(await andere.findByRole("button", { name: anfang("neu.buchung.loesen") }));
    await u.click((await dialog(t("neu.buchung.loesen"))).getByRole("button", { name: t("neu.buchung.loesenKnopf") }));
    await nurEins();
    expect((await buchung(id)).transferId).toBeUndefined();
    expect((await buchung("drueben")).transferId).toBeUndefined();
  });

  it("fehlt sie, entsteht sie auf einem Konto ohne Bankzugang", async () => {
    const id = await bar(-1777);
    const { u, blatt } = await mehrVon(id);
    await u.click(blatt.getByRole("button", { name: anfang("neu.buchung.nurUmbuchung") }));
    const d = await dialog(t("neu.buchung.nurUmbuchung"));
    await u.click(await d.findByRole("button", { name: anfang("neu.buchung.gingAuf", { konto: "Sparkonto" }) }));
    await nurEins();
    const { transferId } = await buchung(id);
    expect(wert(`SELECT betrag FROM ist_buchung WHERE transfer_id = '${transferId}' AND konto_id = 'konto-sparen'`)).toBe("1777");
  });
});

describe("Vertrag, Rücklage, merken", () => {
  const zuordnung = (id: string) => db.exec(`SELECT vertrag_id, vertrag_herkunft FROM ist_buchung WHERE id = '${id}'`)[0].values[0];

  it("Vertrag wählen, keiner, und wieder die App", async () => {
    const id = await bar();
    const { u, blatt } = await mehrVon(id);
    const waehlen = async (name: RegExp) => {
      await u.click(await blatt.findByRole("button", { name: anfang("neu.buchung.vertrag") }));
      await u.click((await dialog(t("neu.buchung.welcherVertrag"))).getByRole("button", { name }));
      await nurEins();
    };
    await waehlen(/^Halvern/);
    expect(zuordnung(id)).toEqual(["vertrag-internet", "manuell"]);
    // Am Blatt steht er jetzt auch oben; im Aufklapper sagt die Zeile, wer entschieden hat.
    await blatt.findByText(t("neu.buchung.vonDir"));
    await u.click(blatt.getByText(t("neu.buchung.vonDir")).closest("button")!);
    await u.click((await dialog(t("neu.buchung.welcherVertrag"))).getByRole("button", { name: t("neu.buchung.zuKeinem") }));
    await nurEins();
    expect(zuordnung(id)).toEqual([null, "manuell"]);
    await waehlen(anfang("neu.buchung.appEntscheidet"));
    expect(zuordnung(id)[1]).not.toBe("manuell");
  });

  it("eine Rücklage wählen und die Wahl wieder lösen", async () => {
    const id = await bar();
    const { u, blatt } = await mehrVon(id);
    const { ruecklagen } = (await dienste.buchungsbearbeitung(id))!;
    const r = [...ruecklagen[0].ruecklagen, ...ruecklagen[0].weitere][0];
    const oeffnen = async () => {
      await u.click(await blatt.findByRole("button", { name: anfang("neu.buchung.ruecklage") }));
      return dialog(t("neu.buchung.welcheRuecklage"));
    };
    await u.click((await oeffnen()).getByRole("button", { name: r.bezeichnung }));
    await nurEins();
    expect(wert(`SELECT ruecklage_id FROM ruecklage_zuordnung WHERE istbuchung_id = '${id}'`)).toBe(r.id);
    await blatt.findByText(r.bezeichnung);
    await u.click((await oeffnen()).getByRole("button", { name: t("neu.buchung.kategorieEntscheidet") }));
    await nurEins();
    expect(wert(`SELECT count(*) FROM ruecklage_zuordnung WHERE istbuchung_id = '${id}'`)).toBe("0");
  });

  it("merken zum späteren Ansehen, sofort", async () => {
    const id = await bar();
    const { u, blatt } = await mehrVon(id);
    await u.click(blatt.getByRole("switch", { name: t("neu.buchung.merken") }));
    await waitFor(async () => expect((await buchung(id)).zuPruefen).toBe(true));
  });
});

describe("Woher, was geändert wurde, und weg damit", () => {
  it("zeigt, was die Bank geschickt hat, und bietet dort kein Löschen an", async () => {
    db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle) VALUES ('bank', '2026-06-08', -4321, 'konto-giro', 'Aufwand', 'import')");
    db.run(
      `INSERT INTO umsatz_roh (id, lauf_id, zahlung_id, buchungstag, betrag, waehrung, gegenpartei, verwendungszweck, roh_hash)
       VALUES ('u-bank', (SELECT id FROM import_lauf WHERE quelle = 'fints' LIMIT 1), 'u-bank', '2026-06-08', -4321, 'EUR', 'Ohlert', 'Probezweck', 'h')`,
    );
    db.run("INSERT INTO umsatz_verarbeitung (umsatz_id, zahlungskonto_id, status, istbuchung_id, geaendert_am) VALUES ('u-bank', 'konto-giro', 'verbucht', 'bank', '2026-06-09T00:00:00Z')");
    const { u, blatt } = await mehrVon("bank");
    await u.click(blatt.getByRole("button", { name: anfang("neu.buchung.vonDerBank") }));
    const d = await dialog(t("neu.buchung.vonDerBank"));
    expect(d.getByText("Ohlert")).toBeInTheDocument();
    expect(d.getByText("Probezweck")).toBeInTheDocument();
    await u.click(d.getByRole("button", { name: t("neu.schliessen") }));
    for (const k of ["loeschen", "umbuchungLoeschen"]) expect(blatt.queryByRole("button", { name: t(`neu.buchung.${k}`) })).toBeNull();
  });

  it("eine von Hand eingetragene lässt sich löschen", async () => {
    const id = await bar();
    const { u, blatt } = await mehrVon(id);
    await u.click(blatt.getByRole("button", { name: t("neu.buchung.loeschen") }));
    await u.click((await dialog(t("neu.buchung.wirklich", { name: "Gesucht" }))).getByRole("button", { name: t("neu.buchung.loeschen") }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await buchung(id)).toBeUndefined();
  });

  it("nennt die Änderungen und nimmt sie nach einer Rückfrage zurück", async () => {
    const id = await bar(-1500);
    await dienste.buchungAendern(id, { betrag: -1700, kategorieId: "kat-steuern" });
    const { u, blatt } = await mehrVon(id);
    await u.click(blatt.getByRole("button", { name: anfang("neu.buchung.verlauf") }));
    const d = await dialog(t("neu.buchung.verlauf"));
    expect(await d.findByText(`${t("neu.buchung.feld.betrag")}, ${t("neu.buchung.feld.kategorieId")}`)).toBeInTheDocument();
    await u.click(d.getByRole("button", { name: t("neu.buchung.allesZurueck") }));
    const frage = await dialog(t("neu.buchung.allesZurueck"));
    expect(frage.getByText("Haushalt")).toBeInTheDocument();
    expect(frage.getByText(t("neu.buchung.jetzt", { wert: "Steuern" }))).toBeInTheDocument();
    expect((await buchung(id)).betrag).toBe(-1700);
    await u.click(frage.getByRole("button", { name: t("neu.buchung.zuruecknehmen") }));
    await nurEins();
    expect(await buchung(id)).toMatchObject({ betrag: -1500, kategorieId: "kat-haushalt" });
  });

  it("vielleicht doppelt: vergleichen, „es sind zwei“, und das zurücknehmen", async () => {
    const laeufe = [wert("SELECT id FROM import_lauf WHERE quelle = 'fints' LIMIT 1"), wert("SELECT id FROM import_lauf WHERE quelle <> 'fints' LIMIT 1")];
    ["eins", "zwei"].forEach((n, i) => {
      db.run("INSERT INTO ist_buchung (id, datum, betrag, konto_id, charakter, quelle) VALUES (?, '2026-06-15', -4321, 'konto-giro', 'Aufwand', 'import')", [n]);
      db.run(
        `INSERT INTO umsatz_roh (id, lauf_id, zahlung_id, buchungstag, betrag, waehrung, gegenpartei, verwendungszweck, roh_hash) VALUES (?, ?, ?, '2026-06-15', -4321, 'EUR', 'Tielbeck', 'Probe', ?)`,
        [`u-${n}`, laeufe[i], `u-${n}`, `h-${n}`],
      );
      db.run("INSERT INTO umsatz_verarbeitung (umsatz_id, zahlungskonto_id, status, istbuchung_id, geaendert_am) VALUES (?, 'konto-giro', 'verbucht', ?, '2026-06-15T00:00:00Z')", [`u-${n}`, n]);
    });
    const { u, blatt } = await mehrVon("eins");
    await u.click(blatt.getByRole("button", { name: anfang("neu.buchung.doppelt") }));
    const d = await dialog(t("neu.aufgaben.doppelt"));
    expect(await d.findAllByText("Tielbeck")).toHaveLength(2);
    await u.click(d.getByRole("button", { name: t("neu.aufgaben.esSindZwei") }));
    await nurEins();
    await waitFor(() => expect(blatt.queryByRole("button", { name: anfang("neu.buchung.doppelt") })).toBeNull());
    await u.click(await blatt.findByRole("button", { name: anfang("neu.buchung.nichtDoppelt") }));
    expect(await blatt.findByRole("button", { name: anfang("neu.buchung.doppelt") })).toBeInTheDocument();
  });
});
