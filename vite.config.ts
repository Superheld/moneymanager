import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [react()],

  // Vite legt Dateien unter 4 KiB sonst als `data:` ins CSS. Der kleinste Schnitt der Schrift
  // liegt darunter, und die CSP lässt Schriften nur aus der App selbst zu (`font-src 'self'`):
  // seine Zeichen kämen aus einer Ersatzschrift, und jeder Start meldete einen Verstoss.
  build: { assetsInlineLimit: 0 },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      //
      // `coverage/` ebenso: `npm run coverage` schreibt dort eine HTML-Datei je Quelldatei,
      // und der Dev-Server schob danach für jede einzelne einen Page-Reload nach — Hunderte
      // Zeilen Log und ein Fenster, das minutenlang neu lädt, ohne dass sich Code geändert
      // hätte. `dist/` aus demselben Grund.
      ignored: ["**/src-tauri/**", "**/coverage/**", "**/dist/**"],
    },
  },
}));
