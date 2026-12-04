/** @vitest-environment jsdom */
// Der Balken mit dem grünen Stück für das, was zurückkam. Geprüft wird die Zeichnung an
// ihren Breiten: die Füllung bleibt der Stand netto, das Stück dahinter ist die
// Erstattung, und ohne die Angabe ändert sich am Balken nichts.

import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { CoverageTrack } from "./CoverageTrack";

const gruen = (c: HTMLElement) => c.querySelector<HTMLElement>("[data-zurueck]");
/** Die Füllung: das Element in der Spur, das eine Breite in Prozent trägt und nicht das grüne Stück ist. */
function fuellung(c: HTMLElement): HTMLElement {
  const treffer = [...c.querySelectorAll<HTMLElement>("[role=meter] *")].find(
    (e) => e.style.width.endsWith("%") && !e.hasAttribute("data-zurueck"),
  );
  if (!treffer) throw new Error("Füllung nicht gefunden");
  return treffer;
}

describe("CoverageTrack — was zurückkam", () => {
  it("zeichnet ohne die Angabe wie bisher: eine Füllung, kein zweites Stück", () => {
    const { container } = render(<CoverageTrack name="Balken" value={50} max={200} />);
    expect(gruen(container)).toBeNull();
    expect(fuellung(container).style.width).toBe("25%");
    expect(fuellung(container).parentElement!.style.display).toBe("");
  });

  it("bleibt auch bei null zurück beim alten Bild", () => {
    const { container } = render(<CoverageTrack name="Balken" value={50} max={200} zurueck={0} />);
    expect(gruen(container)).toBeNull();
    expect(fuellung(container).parentElement!.style.display).toBe("");
  });

  it("stellt das grüne Stück hinter die Füllung, in der Länge der Erstattung", () => {
    const { container } = render(<CoverageTrack name="Balken" value={50} max={200} zurueck={30} />);
    expect(fuellung(container).style.width).toBe("25%");
    const stueck = gruen(container)!;
    expect(stueck.style.width).toBe("15%");
    // Dahinter heisst: im selben Balken, nach der Füllung.
    expect(fuellung(container).nextElementSibling).toBe(stueck);
    // Zeichnung — der Betrag steht als Text beim Aufrufer.
    expect(stueck.getAttribute("aria-hidden")).toBe("true");
  });

  it("zeigt bei negativem Stand nur das grüne Stück", () => {
    const { container } = render(<CoverageTrack name="Balken" value={0} max={200} zurueck={80} />);
    expect(fuellung(container).style.width).toBe("0%");
    expect(gruen(container)!.style.width).toBe("40%");
  });

  it("wechselt die Skala auf das Ausgegebene, wenn beide Stücke nicht in die Länge passen", () => {
    // Netto unter dem Ziel, mit dem Rückfluss darüber: 150 + 50 von zusammen 200 gegen 160.
    const { container } = render(<CoverageTrack name="Balken" value={150} max={160} zurueck={50} />);
    expect(fuellung(container).style.width).toBe("75%");
    expect(gruen(container)!.style.width).toBe("25%");
    // Nicht überzogen: netto liegt unter dem Ziel, die Füllung bleibt in der Akzentfarbe.
    expect(fuellung(container).hasAttribute("data-ueber")).toBe(false);
  });

  it("zeigt das Stück auch im vollen und im überzogenen Balken", () => {
    const voll = render(<CoverageTrack name="Voll" value={200} max={200} zurueck={50} />);
    expect(fuellung(voll.container).style.width).toBe("80%");
    expect(gruen(voll.container)!.style.width).toBe("20%");

    const drueber = render(<CoverageTrack name="Drüber" value={300} max={200} zurueck={100} />);
    expect(fuellung(drueber.container).style.width).toBe("75%");
    expect(gruen(drueber.container)!.style.width).toBe("25%");
    // Die Überziehung bleibt an der Füllung ablesbar.
    expect(fuellung(drueber.container).hasAttribute("data-ueber")).toBe(true);
    // Die Vorlesehilfe erfährt vom Wechsel der Skala nichts: Wert gekappt am Ziel.
    const meter = drueber.container.querySelector("[role=meter]")!;
    expect(meter.getAttribute("aria-valuenow")).toBe("200");
    expect(meter.getAttribute("aria-valuemax")).toBe("200");
  });

  it("lässt die Füllung nachgeben, damit ein kleines Stück seine Mindestbreite behält", () => {
    const { container } = render(<CoverageTrack name="Balken" value={400} max={200} zurueck={1} />);
    expect(gruen(container)!.style.minWidth).toBe("3px");
    expect(fuellung(container).style.flexShrink).toBe("1");
    expect(gruen(container)!.style.flexShrink).toBe("0");
  });

  it("lässt einen überzogenen Balken ohne die Angabe, wie er war", () => {
    const { container } = render(<CoverageTrack name="Balken" value={300} max={200} />);
    expect(fuellung(container).style.width).toBe("100%");
    expect(gruen(container)).toBeNull();
  });

  it("setzt die Marke auf die gewechselte Skala", () => {
    const { container } = render(<CoverageTrack name="Balken" value={300} max={200} zurueck={100} marke={100} />);
    const strich = [...container.querySelectorAll<HTMLElement>("span[aria-hidden]")].find((e) => !e.hasAttribute("data-zurueck"))!;
    expect(strich.style.left).toBe("calc(25% - 1px)");
  });

  it("meldet der Vorlesehilfe weiter den Stand netto", () => {
    const { container } = render(<CoverageTrack name="Balken" value={50} max={200} zurueck={30} />);
    const meter = container.querySelector("[role=meter]")!;
    expect(meter.getAttribute("aria-valuenow")).toBe("50");
    expect(meter.getAttribute("aria-label")).toBe("Balken");
  });
});
