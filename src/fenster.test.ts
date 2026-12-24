// Der Bau des Fensters (`vite.fenster.config.ts`): was herauskommt und was nie hineingehört.
//
// Der wichtigste Satz: **der Fenster-Build trägt nie die Produktnummer der DK.** Der Test
// baut wirklich, mit einer gesetzten Variable und einer `.env`-Datei im Weg, und sucht nach
// dem Wert im Ergebnis — eine Prüfung der Konfiguration allein bewiese nur, dass jemand
// etwas hineingeschrieben hat.

import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, loadConfigFromFile, type UserConfig } from "vite";

const WURZEL = join(import.meta.dirname, "..");
const AUSGABE = mkdtempSync(join(tmpdir(), "mm-fenster-bau-"));
const NUMMER = "TESTNUMMER-NIE-IM-BUENDEL-4711";

// Über Vite gelesen und nicht importiert: die Datei gehört zu `tsconfig.node.json`, nicht zu `src`.
const geladen = await loadConfigFromFile({ command: "build", mode: "fenster" }, join(WURZEL, "vite.fenster.config.ts"));
const konfiguration: UserConfig = geladen!.config;

function dateien(verzeichnis: string): string[] {
  return readdirSync(verzeichnis, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? dateien(join(verzeichnis, e.name)).map((d) => `${e.name}/${d}`) : [e.name],
  );
}

describe("vite.fenster.config.ts", () => {
  it("läuft im Modus „fenster“, lädt keine .env und gibt keiner VITE_-Variable den Weg ins Bündel frei", () => {
    expect(konfiguration.mode).toBe("fenster");
    expect(konfiguration.envDir).toBe(false);
    // Der Präfix ist einer, den keine Variable der Umgebung trägt: Vite setzt sonst auch
    // `VITE_…` aus der Umgebung des Prozesses ein, nicht nur aus Dateien.
    expect("VITE_FINTS_PRODUKT_ID".startsWith(String(konfiguration.envPrefix))).toBe(false);
    expect(konfiguration.publicDir).toBe(false);
  });
});

describe("vite.config.ts", () => {
  it("legt wie der Bau des Fensters keine Datei als data: ins CSS: die Desktop-App hat dieselbe CSP", async () => {
    const app = await loadConfigFromFile({ command: "build", mode: "production" }, join(WURZEL, "vite.config.ts"));
    expect(app!.config.build?.assetsInlineLimit).toBe(0);
    expect(konfiguration.build?.assetsInlineLimit).toBe(0);
  });
});

describe("der gebaute Fenster-Bündel", () => {
  let vorher: string | undefined;
  let vorherModus: string | undefined;
  beforeAll(async () => {
    vorher = process.env.VITE_FINTS_PRODUKT_ID;
    // Vitest setzt NODE_ENV auf „test“, und dann gilt `import.meta.env.DEV` — der Bau zöge die
    // Vorschau (sql.js, Spielstand) mit hinein, die es im Fenster nicht gibt. Ein echter Bau
    // läuft als „production“.
    vorherModus = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    // Auch in der Umgebung des Prozesses, wo Vite sie ebenfalls sähe.
    process.env.VITE_FINTS_PRODUKT_ID = NUMMER;
    await build({
      ...konfiguration,
      configFile: false,
      root: WURZEL,
      logLevel: "silent",
      build: { ...konfiguration.build, outDir: AUSGABE, emptyOutDir: true },
    });
  }, 120_000);
  afterAll(() => {
    if (vorherModus === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = vorherModus;
    if (vorher === undefined) delete process.env.VITE_FINTS_PRODUKT_ID;
    else process.env.VITE_FINTS_PRODUKT_ID = vorher;
    rmSync(AUSGABE, { recursive: true, force: true });
  });

  it("trägt die Produktnummer nirgends — auch nicht, wenn sie in der Umgebung steht", () => {
    for (const datei of dateien(AUSGABE)) {
      if (/\.(png|woff2?)$/.test(datei)) continue;
      expect(readFileSync(join(AUSGABE, datei), "utf8"), datei).not.toContain(NUMMER);
    }
  });

  it("enthält weder die Vorschau (sql.js, Spielstand) noch einen Service Worker", () => {
    const alle = dateien(AUSGABE);
    expect(alle).toContain("index.html");
    expect(alle.filter((d) => /sw\.js|service-?worker|\.wasm$/i.test(d))).toEqual([]);
    const js = alle.filter((d) => d.endsWith(".js")).map((d) => readFileSync(join(AUSGABE, d), "utf8")).join("\n");
    expect(js).not.toContain("sql-wasm");
    expect(js).not.toContain("serviceWorker.register");
  });

  it("die Seite hat nur Skripte aus Dateien (die CSP erlaubt kein Inline) und verweist auf das Manifest", () => {
    const html = readFileSync(join(AUSGABE, "index.html"), "utf8");
    const skripte = [...html.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1]!);
    expect(skripte.length).toBeGreaterThan(0);
    for (const s of skripte) expect(s).toMatch(/\bsrc="\/assets\//);
    expect(html).not.toMatch(/<script[^>]*>[^<\s]/);
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(html).toContain('rel="apple-touch-icon"');
  });

  it("trägt keine Schrift als data: im CSS — die CSP lässt sie nur als Datei zu", () => {
    const css = dateien(AUSGABE).filter((d) => d.endsWith(".css"));
    expect(css.length).toBeGreaterThan(0);
    for (const d of css) expect(readFileSync(join(AUSGABE, d), "utf8"), d).not.toMatch(/data:(font|application)/);
  });

  it("nennt ihr Symbol selbst, sonst sucht der Browser ein favicon.ico", () => {
    const href = /rel="icon"[^>]*href="\/([^"]+)"/.exec(readFileSync(join(AUSGABE, "index.html"), "utf8"))?.[1];
    expect(dateien(AUSGABE)).toContain(href);
  });

  it("das Manifest: eigenständig dargestellt, Symbole vorhanden, Farben aus den Tokens, kein Dienst im Hintergrund", () => {
    const manifest = JSON.parse(readFileSync(join(AUSGABE, "manifest.webmanifest"), "utf8")) as {
      display: string;
      name: string;
      start_url: string;
      theme_color: string;
      background_color: string;
      icons: { src: string; sizes: string }[];
    };
    expect(manifest.display).toBe("standalone");
    expect(manifest.name).toBe("Moneymanager");
    expect(manifest.start_url).toBe("/");
    expect(manifest.icons.length).toBeGreaterThan(0);
    for (const icon of manifest.icons) expect(dateien(AUSGABE), icon.src).toContain(icon.src.slice(1));
    // Hex, weil ein Manifest kein oklch kennt; die Tokens stehen in `styles/tokens/colors.css`.
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/);
    expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/);
    const farben = readFileSync(join(WURZEL, "src", "styles", "tokens", "colors.css"), "utf8");
    expect(farben).toContain("--cream:        oklch(0.97 0.013 85)");
    expect(farben).toContain("--accent:       oklch(0.55 0.10 175)");
  });

  it("jede Datei, die der Server gehasht ausliefert, trägt ihren Hash im Namen (sonst wäre „immutable“ falsch)", () => {
    const assets = dateien(AUSGABE).filter((d) => d.startsWith("assets/"));
    expect(assets.length).toBeGreaterThan(0);
    for (const a of assets) expect(a, a).toMatch(/-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/);
  });
});
