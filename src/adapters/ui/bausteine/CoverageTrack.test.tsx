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

  it("schneidet das Stück am Ziel ab, statt über den Balken hinauszuzeichnen", () => {
    const { container } = render(<CoverageTrack name="Balken" value={150} max={200} zurueck={120} />);
    expect(gruen(container)!.style.width).toBe("25%");
    // Ein voller Balken hat dahinter keinen Platz mehr.
    const voll = render(<CoverageTrack name="Voll" value={200} max={200} zurueck={40} />);
    expect(gruen(voll.container)).toBeNull();
  });

  it("meldet der Vorlesehilfe weiter den Stand netto", () => {
    const { container } = render(<CoverageTrack name="Balken" value={50} max={200} zurueck={30} />);
    const meter = container.querySelector("[role=meter]")!;
    expect(meter.getAttribute("aria-valuenow")).toBe("50");
    expect(meter.getAttribute("aria-label")).toBe("Balken");
  });
});
