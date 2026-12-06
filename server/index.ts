// Der Prozess: Umgebung lesen, starten, auf SIGTERM/SIGINT sauber herunterfahren.
//
// Umgebung (alles Weitere steht in `start.ts` und `CLAUDE.md` des Servers):
//   MM_SCHLUESSELDATEI  Pfad der Datei mit dem Wiederherstellungscode (Pflicht)
//   MM_DATEI            Datenbankdatei (./daten/moneymanager-server.db)
//   MM_SPIELSTAND=1     erfundenen Spielstand in eine NEUE Datei einspielen
//   MM_PORT, MM_HOST    3000, 127.0.0.1
//   MM_MCP_PORT         eigener Lauscher NUR für /mcp (Agent auf demselben Rechner); ohne ihn ist MCP aus
//   MM_MCP_HOST         127.0.0.1 (im Image 0.0.0.0, damit Docker hineinkommt)
//   MM_OBERFLAECHE      Verzeichnis mit der gebauten Oberfläche (Fenster fürs Handy); ohne sie keine Auslieferung
//   MM_HERKUNFT         weitere Herkünfte für CORS, durch Komma getrennt (nur zum Entwickeln)
//
// Mit dem Wort `geraete` oder `passwort-setzen` als erstem Argument startet kein Server,
// sondern ein Befehl der Verwaltung (`befehle.ts`): `node server.mjs geraete liste`.

import { geraeteBefehl, passwortBefehl } from "./befehle";
import { konfigurationLesen, starten } from "./start";

if (process.argv[2] === "geraete" || process.argv[2] === "passwort-setzen") {
  try {
    const befehl = process.argv[2] === "geraete" ? geraeteBefehl : passwortBefehl;
    process.exitCode = await befehl(process.argv.slice(3), { umgebung: process.env, ausgabe: console.log });
  } catch (fehler) {
    console.error("Befehl gescheitert:", fehler instanceof Error ? fehler.message : String(fehler));
    process.exitCode = 1;
  }
} else {
  try {
    const laufend = await starten(konfigurationLesen(process.env));
    const beenden = (signal: string) => {
      console.log(`${signal}: fahre herunter.`);
      laufend.herunterfahren().then(
        () => process.exit(0),
        (fehler) => {
          console.error("Herunterfahren gescheitert:", fehler instanceof Error ? fehler.message : fehler);
          process.exit(1);
        },
      );
    };
    process.once("SIGTERM", () => beenden("SIGTERM"));
    process.once("SIGINT", () => beenden("SIGINT"));
  } catch (fehler) {
    // Nur die Meldung, nie das Objekt: eine Fehlerinstanz kann Teile ihrer Ursache mitführen.
    console.error("Start gescheitert:", fehler instanceof Error ? fehler.message : String(fehler));
    process.exit(1);
  }
}
