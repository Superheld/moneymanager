/** @vitest-environment jsdom */
// Die Linie hinter den Balken hat je nach Art eine andere Form — und genau das ist ihre
// Aussage. Monatlich eine Grenze (Stufe über die ganze Breite eines Monats), bei einer Rücklage
// ein Stand (Linie durch die Monatsmitten, mit Punkten). Monate ohne Rahmen unterbrechen
// sie: dort gab es keinen Rahmen, und eine durchgezogene Linie behauptete einen.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "sql.js";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("../../persistence/db", () => ({ getDb: async () => halter.lesen() }));

import { waitFor } from "@testing-library/react";
import { frischeDb, pluginApi, rendere, sqlLaden } from "../../../testwerkzeug/harness";
import type { Fortschreibungsmonat } from "../../../application";
import { VerlaufChart } from "./VerlaufChart";
import i18n from "../../../i18n/i18n";

let db: Database;
beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
});

const monat = (i: number, verfuegbar: number, verbraucht: number, ohnePlan?: true): Fortschreibungsmonat => ({
  monat: `2026-0${i + 1}`, von: "", bis: "", uebertrag: 0, zufuehrung: 10000,
  verfuegbar, verbraucht, rest: verfuegbar - verbraucht, ...(ohnePlan ? { ohnePlan } : {}),
}) as Fortschreibungsmonat;

/** Die Linie — erst, wenn sie da ist. Ein leerer Pfad bestünde sonst jede Prüfung. */
async function linie(container: HTMLElement): Promise<string> {
  let d = "";
  await waitFor(() => {
    d = container.querySelector("svg path[d]")?.getAttribute("d") ?? "";
    expect(d).toMatch(/^M/);
  });
  return d;
}

describe("VerlaufChart — die Linie hinter den Balken", () => {
  const monate = [monat(0, 0, 5000, true), monat(1, 10000, 4000), monat(2, 10000, 12000), monat(3, 10000, 3000)];

  it("zeichnet beim monatlichen Budget eine Grenze, keinen Stand", async () => {
    const { container } = rendere(<VerlaufChart monate={monate} art="monatlich" />);
    const d = await linie(container);
    // Drei Monate mit Rahmen, je ein waagerechtes Stück: ein Anfang, fünf Linienzüge
    // (je Monat einer, dazwischen die senkrechten Verbindungen).
    expect(d.match(/M/g)).toHaveLength(1);
    expect(d.match(/L/g)).toHaveLength(5);
    expect(container.querySelectorAll("svg circle")).toHaveLength(0);
    expect(container.textContent).toMatch(/Rahmen/);
  });

  it("zeichnet bei einer Rücklage den Stand als Linie mit Punkten", async () => {
    const { container } = rendere(<VerlaufChart monate={monate} art="ruecklage" />);
    const d = await linie(container);
    expect(d.match(/M/g)).toHaveLength(1);
    expect(d.match(/L/g)).toHaveLength(2);
    // Ein Punkt je Monat mit Rahmen — der Monat davor hat keinen.
    expect(container.querySelectorAll("svg circle")).toHaveLength(3);
    expect(container.textContent).toMatch(/Stand/);
  });

  it("zeichnet eine zweite Linie, die vor dem ersten Monat beginnt — davor leere Monate", async () => {
    const reihe = [monat(2, 10000, 1000), monat(3, 10000, 0)];
    const punkte = ["2025-12", "2026-01", "2026-02", "2026-03", "2026-04"].map((m, i) => ({ monat: m, betrag: 2000 * (i + 1) }));
    const geklickt: number[] = [];
    const { container } = rendere(
      <VerlaufChart monate={reihe} art="ruecklage" zweiteLinie={{ name: "Wendhausen", punkte }} onMonatClick={(i) => geklickt.push(i)} />,
    );
    await waitFor(() => expect(container.querySelector("[data-zweite-linie]")).not.toBeNull());
    const d = container.querySelector("[data-zweite-linie]")!.getAttribute("d")!;
    expect(d.match(/M/g)).toHaveLength(1);
    expect(d.match(/L/g)).toHaveLength(4);
    // Die drei Monate davor stehen als Beschriftung da, ohne Balken und ohne Punkt.
    for (const m of ["2025-12", "2026-01", "2026-02"]) expect(container.textContent).toContain(m);
    expect(container.querySelectorAll("svg circle")).toHaveLength(2);
    expect(container.textContent).toContain("Wendhausen");
  });

  it("unterbricht die Linie an einem Monat ohne Rahmen", async () => {
    const mitLuecke = [monat(0, 10000, 1000), monat(1, 0, 2000, true), monat(2, 10000, 3000)];
    const { container } = rendere(<VerlaufChart monate={mitLuecke} art="ruecklage" />);
    const d = await linie(container);
    expect(d.match(/M/g)).toHaveLength(2);
  });
});

describe("VerlaufChart — was zurückkam", () => {
  /** Die Tooltips aller Monate, in der Reihenfolge der Balken. */
  async function tooltips(container: HTMLElement): Promise<string[]> {
    await waitFor(() => expect(container.querySelectorAll("svg title").length).toBeGreaterThan(0));
    return [...container.querySelectorAll("svg title")].map((x) => x.textContent ?? "");
  }

  it("nennt die grüne Farbe in der Legende, sobald ein Monat sie trägt", async () => {
    const { container } = rendere(<VerlaufChart monate={[monat(0, 10000, 4000), monat(1, 10000, -2500)]} art="monatlich" />);
    await tooltips(container);
    const eintrag = container.querySelector("[data-legende-zurueck]");
    expect(eintrag?.textContent).toBe(i18n.t("verlaufChart.legendeZurueck"));
  });

  it("lässt den Eintrag weg, wenn kein Balken grün ist", async () => {
    const { container } = rendere(<VerlaufChart monate={[monat(0, 10000, 4000), monat(1, 10000, 3000)]} art="ruecklage" />);
    await tooltips(container);
    expect(container.querySelector("[data-legende-zurueck]")).toBeNull();
  });

  it("nennt im Tooltip, was zurückkam, auch bei positivem Verbrauch", async () => {
    const mit = { ...monat(0, 10000, 4000), zurueck: 1500 };
    const { container } = rendere(<VerlaufChart monate={[mit, monat(1, 10000, 3000)]} art="monatlich" />);
    const [erster, zweiter] = await tooltips(container);
    // Vier Angaben statt drei: verfügbar, verbraucht, zurück, Rest.
    expect(erster).toContain("15,00");
    expect(erster).toContain("40,00");
    expect(zweiter).not.toContain("15,00");
  });

  /** Die Flächen eines Monats: die `rect` direkt in seinem `g` (das mit dem Tooltip). */
  const flaechen = (container: HTMLElement, i: number) =>
    [...container.querySelectorAll("svg > g")].filter((g) => g.querySelector(":scope > title"))[i].querySelectorAll<SVGRectElement>(":scope > rect");
  const zahl = (e: Element, attr: string) => Number(e.getAttribute(attr));

  it("stapelt über dem Nettobalken ein grünes Stück in der Höhe des Rückflusses", async () => {
    // Rahmen 100,00, netto 40,00, zurück 20,00: das Stück ist halb so hoch wie der Balken.
    const mit = { ...monat(0, 10000, 4000), zurueck: 2000 };
    const { container } = rendere(<VerlaufChart monate={[mit, monat(1, 10000, 3000)]} art="monatlich" />);
    await tooltips(container);
    const [balken, stueck] = flaechen(container, 0);
    expect(stueck.hasAttribute("data-zurueck")).toBe(true);
    // Direkt darüber, mit einem Pixel Fuge — und die Fuge geht vom Stück ab, nicht vom Balken.
    expect(zahl(stueck, "y") + zahl(stueck, "height") + 1).toBeCloseTo(zahl(balken, "y"));
    expect(zahl(stueck, "height") + 1).toBeCloseTo(zahl(balken, "height") / 2);
    // Der Monat ohne Rückfluss trägt keines, die Legende nennt die Farbe trotzdem.
    expect(container.querySelectorAll("svg [data-zurueck]")).toHaveLength(1);
    expect(container.querySelector("[data-legende-zurueck]")).not.toBeNull();
  });

  it("fasst netto und zurück in der Skala, auch über dem Rahmen", async () => {
    // Netto 90,00 und zurück 60,00 gegen einen Rahmen von 100,00: 150,00 müssen ins Bild.
    const mit = { ...monat(0, 10000, 9000), zurueck: 6000 };
    const { container } = rendere(<VerlaufChart monate={[mit]} art="monatlich" height={220} />);
    await tooltips(container);
    const stueck = container.querySelector("svg [data-zurueck]")!;
    // Die Oberkante des Stücks ist die Oberkante der Zeichenfläche (padT), nicht darüber.
    expect(zahl(stueck, "y")).toBeCloseTo(14);
  });

  it("lässt einen negativen Monat, wie er ist: ein grüner Balken nach unten, kein Stück", async () => {
    const negativ = { ...monat(0, 10000, -2500), zurueck: 6000 };
    const { container } = rendere(<VerlaufChart monate={[negativ]} art="monatlich" />);
    await tooltips(container);
    expect(container.querySelector("svg [data-zurueck]")).toBeNull();
    expect(container.querySelector("[data-legende-zurueck]")).not.toBeNull();
  });

  it("zeichnet ohne die Angabe kein Stück und rechnet die Skala wie zuvor", async () => {
    const { container } = rendere(<VerlaufChart monate={[monat(0, 10000, 4000)]} art="ruecklage" />);
    await tooltips(container);
    expect(container.querySelector("svg [data-zurueck]")).toBeNull();
    const [balken] = flaechen(container, 0);
    // Skala bis zum Verfügbaren: 40 % der Zeichenhöhe (220 − 14 − 26).
    expect(zahl(balken, "height")).toBeCloseTo(180 * 0.4);
  });

  it("bleibt ohne die Angabe beim alten Text — der Verlauf einer Rücklage liefert sie nicht", async () => {
    const { container } = rendere(<VerlaufChart monate={[monat(0, 10000, 4000)]} art="ruecklage" />);
    const [einziger] = await tooltips(container);
    const anfang = i18n.t("verlaufChart.tooltip", { verfuegbar: "\u0000", verbraucht: "", rest: "" }).split("\u0000")[0];
    expect(einziger).toContain(anfang);
    // Monat, verfügbar, verbraucht, Rest — und nichts dahinter.
    expect(einziger.match(/\d+,\d\d/g)).toHaveLength(3);
  });
});
