/** @vitest-environment jsdom */
// `useNachladen` — die Mechanik, mit der Übersicht, Budgets, Rücklagen und Analyse
// nachfragen. Hier die beiden Arten, eine neue Frage zu stellen: ohne `behalten` ist die
// alte Antwort weg, bis die neue kommt (ein anderes Budget zeigt nie die Zahlen des
// vorigen); mit `behalten` bleibt sie stehen (ein anderer Zeitraum der Analyse ersetzt ein
// Diagramm durch das nächste, ohne Zwischenstand).

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useNachladen } from "./useNachladen";

/** Eine Antwort, die erst kommt, wenn der Test sie freigibt. */
function aufschub<T>() {
  let freigeben!: (wert: T) => void;
  const versprechen = new Promise<T>((r) => (freigeben = r));
  return { versprechen, freigeben };
}

describe("useNachladen", () => {
  it("vergisst ohne `behalten` die alte Antwort, bis die neue da ist", async () => {
    const erste = aufschub<string>();
    const zweite = aufschub<string>();
    const { result, rerender } = renderHook(({ frage }) => useNachladen(() => (frage === 1 ? erste : zweite).versprechen, [frage]), {
      initialProps: { frage: 1 },
    });
    await act(async () => erste.freigeben("eins"));
    expect(result.current).toEqual({ wert: "eins", laedt: false });
    rerender({ frage: 2 });
    expect(result.current).toEqual({ wert: null, laedt: true });
    await act(async () => zweite.freigeben("zwei"));
    expect(result.current).toEqual({ wert: "zwei", laedt: false });
  });

  it("lässt mit `behalten` die alte Antwort stehen, bis die neue da ist", async () => {
    const erste = aufschub<string>();
    const zweite = aufschub<string>();
    const { result, rerender } = renderHook(
      ({ frage }) => useNachladen(() => (frage === 1 ? erste : zweite).versprechen, [frage], { behalten: true }),
      { initialProps: { frage: 1 } },
    );
    expect(result.current).toEqual({ wert: null, laedt: true });
    await act(async () => erste.freigeben("eins"));
    rerender({ frage: 2 });
    expect(result.current).toEqual({ wert: "eins", laedt: true });
    await act(async () => zweite.freigeben("zwei"));
    expect(result.current).toEqual({ wert: "zwei", laedt: false });
  });

  it("lässt auch mit `behalten` eine überholte Antwort fallen — die jüngste Frage gewinnt", async () => {
    const erste = aufschub<string>();
    const zweite = aufschub<string>();
    const { result, rerender } = renderHook(
      ({ frage }) => useNachladen(() => (frage === 1 ? erste : zweite).versprechen, [frage], { behalten: true }),
      { initialProps: { frage: 1 } },
    );
    rerender({ frage: 2 });
    await act(async () => zweite.freigeben("zwei"));
    await act(async () => erste.freigeben("eins"));
    expect(result.current).toEqual({ wert: "zwei", laedt: false });
  });
});
