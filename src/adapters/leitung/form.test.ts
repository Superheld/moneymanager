// Die Form der Oberfläche wird gewählt, nicht erraten: „kein Tauri“ ist nicht „Fenster“.

import { describe, expect, it } from "vitest";
import { MODUS_FENSTER, oberflaechenform } from "./form";

describe("oberflaechenform", () => {
  it("die Vorschau (Entwicklung, ohne Tauri) bleibt die Vorschau und wird nie zum Fenster", () => {
    expect(oberflaechenform({ mode: "development", dev: true }, false)).toBe("vorschau");
  });

  it("ein gebautes Bündel ohne Tauri und ohne den Modus ist weiter die App, nicht das Fenster", () => {
    expect(oberflaechenform({ mode: "production", dev: false }, false)).toBe("tauri");
  });

  it("in Tauri, in der Entwicklung wie gebaut, ist es Tauri", () => {
    expect(oberflaechenform({ mode: "development", dev: true }, true)).toBe("tauri");
    expect(oberflaechenform({ mode: "production", dev: false }, true)).toBe("tauri");
  });

  it("das Fenster kommt nur aus dem ausdrücklichen Modus", () => {
    expect(MODUS_FENSTER).toBe("fenster");
    expect(oberflaechenform({ mode: "fenster", dev: false }, false)).toBe("fenster");
  });
});
