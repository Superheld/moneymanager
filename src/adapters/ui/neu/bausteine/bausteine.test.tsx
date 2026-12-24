/** @vitest-environment jsdom */
// Die Grundbausteine der Oberfläche, an dem gemessen, was sie zusagen: gefragt wird
// nur das Nötige, die Annahmen stehen als Satz da, Beträge gehen als Cent hinein und hinaus.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { parseBetrag } from "../../../../application";
import i18n from "../../../../i18n/i18n";
import { auswahlWaehlen } from "../../../../testwerkzeug/harness";
import { Aufklapper, Blaettern, Wahlknoepfe } from "./Bedienung";
import { betragLesen, Betragsfeld, Formular, Textfeld, useAnnahmen, Wahlfeld } from "./Formular";
import { Balken, BalkenZeile, Liste, Zeile } from "./Liste";
import { Saeulen } from "./Saeulen";
import { Betrag } from "./Zahlen";
import { Geladenes } from "./Zustaende";

const t = (k: string, w: Record<string, unknown> = {}) => String(i18n.t(k, w));
const glatt = (s: string | null) => (s ?? "").replace(/\s/g, " ");

describe("Formular", () => {
  const TAKT = [
    { wert: "1", text: "monatlich" },
    { wert: "12", text: "jährlich" },
  ];
  function Probe({ speichern }: { speichern: (x: unknown) => Promise<string | void> | string | void }) {
    const [name, setName] = useState("");
    const [cent, setCent] = useState<number | null>(null);
    const { werte, aendern } = useAnnahmen({ takt: name.includes("Jahr") ? "12" : "1" });
    return (
      <Formular
        satz={`${TAKT.find((x) => x.wert === werte.takt)!.text}, vom Girokonto`}
        annahmen={<Wahlfeld name="Wie oft?" wert={werte.takt} optionen={TAKT} onAendern={(w) => aendern("takt", w)} />}
        onSpeichern={() => speichern({ name, cent, takt: werte.takt })}
      >
        <Textfeld name="Wofür?" pflicht wert={name} onAendern={setName} />
        <Betragsfeld name="Betrag" pflicht cent={cent} onAendern={setCent} />
      </Formular>
    );
  }
  const wofuer = () => screen.getByRole("textbox", { name: "Wofür?" });
  const betrag = () => screen.getByRole("textbox", { name: /^Betrag/ });
  const speichernKnopf = () => screen.getByRole("button", { name: t("neu.speichern") });

  it("sagt die Annahme als Satz, folgt der Eingabe, und lässt stehen, was jemand geändert hat", async () => {
    const u = userEvent.setup();
    render(<Probe speichern={() => {}} />);
    expect(screen.getByText("Monatlich, vom Girokonto")).toBeInTheDocument();
    // Nach den Annahmen wird nicht gefragt.
    expect(screen.queryByText("Wie oft?")).toBeNull();
    await u.type(wofuer(), "Jahresbeitrag");
    expect(screen.getByText("Jährlich, vom Girokonto")).toBeInTheDocument();

    await u.click(screen.getByRole("button", { name: /Girokonto/ }));
    await auswahlWaehlen(u, "Wie oft?", "monatlich");
    await u.type(wofuer(), " Jahr");
    expect(screen.getByText("Monatlich, vom Girokonto")).toBeInTheDocument();
  });

  it("speichert mit Enter in Cent", async () => {
    const u = userEvent.setup();
    const speichern = vi.fn();
    render(<Probe speichern={speichern} />);
    await u.type(wofuer(), "Ohlert");
    await u.type(betrag(), "12,5{Enter}");
    await waitFor(() => expect(speichern).toHaveBeenCalledWith({ name: "Ohlert", cent: 1250, takt: "1" }));
  });

  it("fragt nach, was fehlt, setzt den Fokus dorthin und speichert nicht", async () => {
    const u = userEvent.setup();
    const speichern = vi.fn();
    render(<Probe speichern={speichern} />);
    await u.type(wofuer(), "Ohlert");
    await u.type(betrag(), "viel");
    await u.click(speichernKnopf());
    expect(await screen.findByText(t("neu.keinBetrag"))).toBeInTheDocument();
    expect(betrag()).toHaveFocus();
    await u.clear(betrag());
    await u.click(speichernKnopf());
    expect(await screen.findByText(t("neu.fehlt"))).toBeInTheDocument();
    expect(speichern).not.toHaveBeenCalled();
  });

  it("zeigt beim Verlassen, welcher Betrag verstanden wurde", async () => {
    const u = userEvent.setup();
    render(<Probe speichern={() => {}} />);
    await u.type(betrag(), "1.200");
    await u.tab();
    expect(betrag()).toHaveValue("1.200,00");
    await u.clear(betrag());
    await u.type(betrag(), "1.2");
    await u.tab();
    expect(betrag()).toHaveValue("1,20");
  });

  it.each([
    ["de-DE", "1.200", 120000], ["de-DE", "12.345", 1234500], ["de-DE", "1.234.567", 123456700], ["de-DE", "-1.200 €", -120000],
    ["de-DE", "1.200,50", 120050], ["de-DE", "1.20", 120], ["de-DE", "0.500", 50], ["de-DE", "1,200", 120], ["de-DE", "1200", 120000], ["de-DE", "1.23.456", null],
    ["en-US", "1,200", 120000], ["en-US", "$12,345", 1234500], ["en-US", "1.200", 120], ["en-US", "1,200.50", 120050],
    ["de-AT", "1.200", 120000], ["de-CH", "1'200", 120000], ["de-CH", "1.200", 120],
  ])("liest in %s: %s", (locale, text, cent) => {
    expect(betragLesen(text, { locale, parse: (x) => parseBetrag(x) })).toBe(cent);
  });

  it("zeigt Absage und Fehler über dem Knopf, und ein Doppeltipp schreibt einmal", async () => {
    const u = userEvent.setup();
    let fertig: (s: string) => void = () => {};
    const speichern = vi.fn(() => new Promise<string>((r) => (fertig = r)));
    render(<Probe speichern={speichern} />);
    await u.type(wofuer(), "Ohlert");
    await u.type(betrag(), "5");
    await u.dblClick(speichernKnopf());
    expect(speichern).toHaveBeenCalledTimes(1);
    fertig("Den Namen gibt es schon.");
    expect(await screen.findByRole("alert")).toHaveTextContent("Den Namen gibt es schon.");

    speichern.mockImplementation(() => Promise.reject(new Error("kaputt")));
    await u.click(speichernKnopf());
    expect(await screen.findByText("kaputt")).toBeInTheDocument();
  });
});

describe("Listen und Zahlen", () => {
  it("eine Zeile ist ein Knopf oder nur Anzeige; ohne Zeilen steht ein Satz da", async () => {
    const u = userEvent.setup();
    const klick = vi.fn();
    const { rerender } = render(
      <Liste>
        <Zeile name="Vibora" klein="monatlich" wert={<Betrag cent={-4000} />} onKlick={klick} />
        <Zeile name="Nur Anzeige" />
        <BalkenZeile name="Tanken" wert={<Betrag cent={1800} />} wertZusatz="drüber" anteil={1.4} ueber />
      </Liste>,
    );
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(glatt(screen.getByRole("button").textContent)).toContain("−40,00 €");
    await u.click(screen.getByRole("button"));
    expect(klick).toHaveBeenCalled();
    rerender(<Liste>{false}</Liste>);
    expect(screen.getByText(t("neu.nichtsDabei"))).toBeInTheDocument();
  });

  it("ein Balken mit Namen meldet seinen Anteil und läuft nicht über", () => {
    render(<Balken name="Gedeckt" anteil={1.7} />);
    expect(screen.getByRole("meter", { name: "Gedeckt" })).toHaveAttribute("aria-valuenow", "100");
  });

  it("Säulen: gerundet beschriftet oder antippbar mit dem genauen Betrag, und eine bleibt gewählt", async () => {
    const u = userEvent.setup();
    const wahl = vi.fn();
    const saeulen = [
      { id: "11", kurz: "N", name: "November", cent: 123456 },
      { id: "12", kurz: "D", name: "Dezember", cent: -5050 },
    ];
    const { rerender } = render(<Saeulen name="Übrig" saeulen={saeulen} />);
    const liste = within(screen.getByRole("list", { name: "Übrig" }));
    expect(liste.getByText("1.235")).toBeInTheDocument();
    expect(liste.getByText("−51")).toBeInTheDocument();
    rerender(<Saeulen name="Übrig" saeulen={saeulen} gewaehlt="11" onWahl={wahl} />);
    await u.click(screen.getByRole("button", { name: /November/, pressed: true }));
    expect(wahl).not.toHaveBeenCalled();
    await u.click(screen.getByRole("button", { name: /^Dezember: .50,50/ }));
    expect(wahl).toHaveBeenCalledWith("12");
  });
});

describe("Bedienteile", () => {
  it("Wahlknöpfe halten genau einen gewählt", async () => {
    const u = userEvent.setup();
    const wahl = vi.fn();
    render(<Wahlknoepfe name="Filter" wert="a" onWahl={wahl} optionen={[{ wert: "a", text: "Alle" }, { wert: "b", text: "Kündbar" }]} />);
    await u.click(screen.getByRole("button", { name: "Alle" }));
    expect(wahl).not.toHaveBeenCalled();
    await u.click(screen.getByRole("button", { name: "Kündbar" }));
    expect(wahl).toHaveBeenCalledWith("b");
  });

  it("bis sechs Säulen tragen ihren Betrag, auch wenn sie antippbar sind; mehr nennen ihn im Namen", async () => {
    const u = userEvent.setup();
    const waehlen = vi.fn();
    const reihe = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, kurz: "M", name: `Monat ${i}`, cent: (i + 1) * 10000 }));
    const { container, rerender } = render(<Saeulen name="Probe" saeulen={reihe(6)} gewaehlt="m5" onWahl={waehlen} />);
    expect([...container.querySelectorAll(".n-saeule-zahl")].map((x) => x.textContent)).toEqual(["100", "200", "300", "400", "500", "600"]);
    rerender(<Saeulen name="Probe" saeulen={reihe(12)} gewaehlt="m5" onWahl={waehlen} />);
    expect(container.querySelector(".n-saeule-zahl")).toBeNull();
    await u.click(screen.getByRole("button", { name: /^Monat 0: 100,00/ }));
    expect(waehlen).toHaveBeenCalledWith("m0");
  });

  it("Säulen aus zwei Teilen stehen aufeinander, nennen beide im Namen und in der Legende", () => {
    const saeulen = [
      { id: "a", kurz: "A", name: "April", cent: 40000, davon: [10000, 30000] as const },
      { id: "b", kurz: "M", name: "Mai", cent: 0, davon: [10000, -10000] as const },
      { id: "c", kurz: "J", name: "Juni", cent: 0, davon: [0, 0] as const },
    ];
    const { container } = render(<Saeulen name="Probe" teile={["Unten", "Oben"]} saeulen={saeulen} gewaehlt="a" onWahl={vi.fn()} />);
    const stuecke = (name: RegExp) => [...screen.getByRole("button", { name }).querySelectorAll<HTMLElement>("i")].map((i) => [i.dataset.teil, i.style.bottom, i.style.height]);
    // Die Null liegt bei 10000 von 50000.
    const p = (cent: number) => `${(cent / 50000) * 100}%`;
    expect(stuecke(/^April: 400,00.*Unten 100,00.*Oben 300,00/)).toEqual([["1", p(10000), `max(2px, ${p(10000)})`], ["2", p(20000), `max(2px, ${p(30000)})`]]);
    expect(stuecke(/^Mai/)).toEqual([["1", p(10000), `max(2px, ${p(10000)})`], ["2", p(0), `max(2px, ${p(10000)})`]]);
    expect(stuecke(/^Juni/)).toHaveLength(1);
    expect(container.querySelector(".n-legende")!.textContent).toBe("UntenOben");
  });

  it("der Strich im Balken bleibt darin, und ohne Vergleich gibt es keinen", () => {
    const { container, rerender } = render(<Balken anteil={0.4} marke={1.5} />);
    expect(container.querySelector<HTMLElement>(".n-balken > b")!.style.left).toBe("calc(100% - 3px)");
    rerender(<Balken anteil={0.4} marke={0} />);
    expect(container.querySelector(".n-balken > b")).toBeNull();
  });

  it("Blättern sperrt den Pfeil, hinter dem nichts kommt, und lässt ihn stehen", async () => {
    const u = userEvent.setup();
    const zurueck = vi.fn();
    render(<Blaettern text="Dezember" onZurueck={zurueck} />);
    expect(screen.getByRole("button", { name: t("neu.weiter") })).toHaveAttribute("aria-disabled", "true");
    await u.click(screen.getByRole("button", { name: t("neu.zurueck") }));
    expect(zurueck).toHaveBeenCalled();
  });

  it("der Aufklapper zeigt seinen Inhalt erst auf Wunsch", async () => {
    const u = userEvent.setup();
    render(<Aufklapper>Konto stilllegen</Aufklapper>);
    expect(screen.queryByText("Konto stilllegen")).toBeNull();
    await u.click(screen.getByRole("button", { name: new RegExp(t("neu.selten")) }));
    expect(screen.getByText("Konto stilllegen")).toBeInTheDocument();
  });

  it("Geladenes zeigt laden, den Fehler mit Wiederholung und dann den Wert", async () => {
    const u = userEvent.setup();
    const nochmal = vi.fn();
    const { rerender } = render(<Geladenes stand={{ wert: null as string | null, laedt: true }}>{(w) => w}</Geladenes>);
    expect(screen.getByRole("status")).toHaveTextContent(t("neu.laedt"));
    rerender(<Geladenes stand={{ wert: null as string | null, laedt: false }} onNochmal={nochmal}>{(w) => w}</Geladenes>);
    await u.click(within(screen.getByRole("alert")).getByRole("button"));
    expect(nochmal).toHaveBeenCalled();
    rerender(<Geladenes stand={{ wert: "da" as string | null, laedt: true }}>{(w) => w}</Geladenes>);
    expect(screen.getByText("da")).toBeInTheDocument();
  });
});

// Dieselbe Art Wächter wie `trefferflaechen.test.ts`, für das Stylesheet der neuen
// Oberfläche: jsdom rechnet kein Layout, also wird geprüft, was in den Regeln steht.
describe("neu.css", () => {
  const css = readFileSync(join(__dirname, "../neu.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

  // Ab hier gelten die kleineren Masse von Tablet und Rechner.
  const [handy, gross] = css.split(/(?=:root\[data-neu-leiste\] \{\s*--fs-)/);
  // Nur mit der Maus; alles andere muss ein Finger treffen.
  const maus = /@media \(pointer: fine\) \{[\s\S]*?\n\}/.exec(gross)?.[0] ?? "";
  const finger = css.replace(maus, "");

  it("setzt am Handy keine Schrift unter 14 px, auf Tablet und Rechner keine unter 12", () => {
    const groessen = (teil: string) => [...teil.matchAll(/(?:--fs-[\w-]+|--n-[\w-]*schrift|font-size):\s*(?:min\()?([\d.]+)px/g)].map((m) => Number(m[1]));
    expect(groessen(handy).length).toBeGreaterThan(12);
    expect(Math.min(...groessen(handy))).toBeGreaterThanOrEqual(14);
    expect(groessen(gross).length).toBeGreaterThan(12);
    expect(Math.min(...groessen(gross))).toBeGreaterThanOrEqual(12);
  });

  it("gibt Eingaben mindestens 16 px", () => {
    const regeln = [...css.matchAll(/([^{}]*(?:input|eingabe)[^{}]*)\{([^}]*)\}/g)].flatMap(([, , regel]) => /font-size:\s*([^;]+);/.exec(regel)?.[1] ?? []);
    expect(new Set(regeln)).toEqual(new Set(["var(--n-feld-schrift)"]));
    const felder = [...css.matchAll(/--n-feld-schrift:\s*(\d+)px/g)].map((m) => m[1]);
    expect(felder).toHaveLength(2);
    for (const f of felder) expect(Number(f)).toBeGreaterThanOrEqual(16);
  });

  it("gibt keiner Fläche, die ein Finger trifft, weniger als 44 px", () => {
    expect(maus).toContain("--n-knopf");
    const hoehen = [...finger.matchAll(/(?:min-height|--n-(?:zeile|zeile-dicht|knopf|rund|wahl|aufklapper|feld|seitenwahl|auswahl)):\s*(\d+)px/g)].map((m) => Number(m[1]));
    expect(hoehen.length).toBeGreaterThan(16);
    expect(Math.min(...hoehen)).toBeGreaterThanOrEqual(44);
  });
});
