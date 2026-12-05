// Bündelt den Server zu EINER Datei (server/dist/server.mjs) — mit Vite (SSR-Build), das
// ohnehin im Projekt steckt. Läuft mit dem `node_modules` der WURZEL: gebündelt wird auch
// `src/`, und das braucht dessen Abhängigkeiten (der Bau-Schritt des Dockerfiles installiert
// sie). Zur Laufzeit gehört nur das native Modul ins Image.
//
// Es wird NICHTS umgebogen: der Server setzt seine Datenbank über die Naht
// (`src/adapters/persistence/naht.ts`), das Bündel enthält die Repositories, wie sie sind.

import { build } from "vite";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const hier = dirname(fileURLToPath(import.meta.url));

await build({
  root: join(hier, ".."),
  configFile: false,
  // Keine `.env` laden: Vite würde jede `VITE_…`-Variable aus ihr in den Quelltext
  // einsetzen, wo sie referenziert wird — auch die FinTS-Produktnummer. Der Server braucht
  // keine, und eine Datei, die auf dem Bau-Rechner zufällig daliegt, gehört nicht ins Bündel.
  envDir: false,
  // Das `public/` der Oberfläche (Bankenliste, Symbole) gehört nicht zum Server.
  publicDir: false,
  logLevel: "warn",
  build: {
    ssr: join(hier, "index.ts"),
    outDir: join(hier, "dist"),
    emptyOutDir: true,
    target: "node24",
    minify: false,
    rollupOptions: {
      // Auch hier und nicht nur unter `ssr.external`: im Bau-Schritt des Images gibt es das
      // Modul nicht (es steht erst im Laufzeit-Schritt), und ein Import, der sich dort nicht
      // auflösen lässt, bricht den Bau ab, statt als „extern" durchzugehen.
      external: ["better-sqlite3-multiple-ciphers"],
      output: { entryFileNames: "server.mjs", format: "esm" },
    },
  },
  ssr: {
    // Alles ausser dem nativen Modul in die Datei — das Image braucht dann kein
    // `node_modules` des Projekts. Das native Modul lässt sich nicht bündeln (es lädt seine
    // `.node`-Datei zur Laufzeit) und steht im Image als einziges Paket.
    noExternal: true,
    external: ["better-sqlite3-multiple-ciphers"],
  },
});
console.log("server/dist/server.mjs gebaut.");
