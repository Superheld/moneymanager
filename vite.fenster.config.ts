import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Der Bau des Fensters: dieselbe Oberfläche, für den Browser eines Handys, ausgeliefert vom
// Server (`server/oberflaeche.ts`). Gebaut mit `npm run fenster:bauen` nach `dist-fenster/`.
//
// **Der Modus `fenster` ist die ausdrückliche Wahl** (`src/adapters/leitung/form.ts`): nur er
// macht aus der Oberfläche ein Fenster. Eine Oberfläche ohne Tauri ist sonst die Vorschau.
//
// **Dieser Bau trägt nie die Produktnummer der DK.** Zwei Sperren, weil eine allein nicht reicht:
// `envDir: false` lädt keine `.env`, und `envPrefix` ist ein Präfix, das keine Variable der
// Umgebung trägt — Vite setzt sonst auch `VITE_…` aus der Umgebung des Prozesses ein, nicht
// nur aus Dateien (ein `export VITE_FINTS_PRODUKT_ID=…` auf dem Bau-Rechner käme so ins
// Bündel). Der Server bringt keine Nummer mit, der Betreiber trägt sie ein
// (`server/CLAUDE.md`); `src/fenster.test.ts` baut mit gesetzter Variable und sucht nach ihr.

const ICONS = join(import.meta.dirname, "src-tauri", "icons");

// Farben des Startbildschirms, aus den Tokens (`src/styles/tokens/colors.css`: `--cream`,
// `--accent`) in Hex umgerechnet — ein Manifest kennt kein `oklch`.
const HINTERGRUND = "#f9f5ec";
const AKZENT = "#11846e";

const MANIFEST = {
  name: "Moneymanager",
  short_name: "Moneymanager",
  description: "Haushaltsfinanzen, mit dem Bestand auf dem eigenen Server.",
  lang: "de",
  start_url: "/",
  scope: "/",
  display: "standalone",
  background_color: HINTERGRUND,
  theme_color: AKZENT,
  icons: [
    { src: "/icons/icon-256.png", sizes: "256x256", type: "image/png" },
    { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
  ],
};

/**
 * Manifest und Symbole für den Startbildschirm. **Kein Service Worker**, mit Absicht: er
 * würde Antworten des Servers (und damit Finanzdaten) im Zwischenspeicher des Geräts
 * halten; die Seite soll offline nicht „funktionieren“, sondern sagen, dass der Server
 * fehlt. Die Symbole kommen aus denen der App und werden nicht ein zweites Mal abgelegt.
 */
function startbildschirm(): Plugin {
  return {
    name: "mm-startbildschirm",
    transformIndexHtml: () => [
      { tag: "link", attrs: { rel: "manifest", href: "/manifest.webmanifest" }, injectTo: "head" },
      // Ohne die Zeile fragt der Browser nach `/favicon.ico`, das es nicht gibt.
      { tag: "link", attrs: { rel: "icon", type: "image/png", href: "/icons/icon-256.png" }, injectTo: "head" },
      { tag: "link", attrs: { rel: "apple-touch-icon", href: "/icons/icon-512.png" }, injectTo: "head" },
      { tag: "meta", attrs: { name: "theme-color", content: AKZENT }, injectTo: "head" },
      { tag: "meta", attrs: { name: "mobile-web-app-capable", content: "yes" }, injectTo: "head" },
      { tag: "meta", attrs: { name: "apple-mobile-web-app-capable", content: "yes" }, injectTo: "head" },
    ],
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "manifest.webmanifest", source: JSON.stringify(MANIFEST, null, 2) });
      this.emitFile({ type: "asset", fileName: "icons/icon-256.png", source: readFileSync(join(ICONS, "128x128@2x.png")) });
      this.emitFile({ type: "asset", fileName: "icons/icon-512.png", source: readFileSync(join(ICONS, "icon.png")) });
    },
  };
}

export default defineConfig({
  mode: "fenster",
  plugins: [react(), startbildschirm()],
  envDir: false,
  envPrefix: "MM_FENSTER_",
  // Das `public/` der App gehört nicht dazu. Die Bankenliste (das einzige darin) legt das Image
  // daneben (`Dockerfile.server`): der Server prüft damit seine Bank-Endpunkte, das Fenster sucht darin.
  publicDir: false,
  // Keine Datei als `data:` ins CSS: eine Schrift sperrt die CSP dort (`vite.config.ts`).
  build: { outDir: "dist-fenster", emptyOutDir: true, assetsInlineLimit: 0 },
});
