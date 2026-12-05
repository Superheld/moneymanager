// Der Prozess: Umgebung lesen, starten, auf SIGTERM/SIGINT sauber herunterfahren.
//
// Umgebung (alles Weitere steht in `start.ts` und `CLAUDE.md` des Servers):
//   MM_SCHLUESSELDATEI  Pfad der Datei mit dem Wiederherstellungscode (Pflicht)
//   MM_DATEI            Datenbankdatei (./daten/moneymanager-server.db)
//   MM_SPIELSTAND=1     erfundenen Spielstand in eine NEUE Datei einspielen
//   MM_PORT, MM_HOST    3000, 127.0.0.1

import { konfigurationLesen, starten } from "./start";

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
