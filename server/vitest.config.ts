import { defineConfig } from "vitest/config";

// Eigene Konfiguration, getrennt von der Wurzel: die Server-Tests brauchen das native
// Modul aus `server/node_modules` und nichts von der Oberfläche (kein jsdom, kein Setup).
// Die Wurzel schliesst `server/` ihrerseits aus (`vitest.config.ts` dort).
export default defineConfig({
  test: {
    include: ["*.test.ts", "mcp/*.test.ts"],
    // Echte Dateien, echte Schlüsselableitung von SQLCipher (256000 Runden je Öffnung):
    // unter Last dauert das länger als die Vorgabe von fünf Sekunden.
    testTimeout: 20_000,
  },
});
