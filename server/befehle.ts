// Die Kommandozeile des Servers: `geraete liste | freigeben <code> | widerrufen <kennung>`.
//
// Sie ist der EINZIGE Weg, ein Gerät freizugeben — das Netz kennt ihn nicht. Wer den Port
// erreicht, kann ein Gerät anmelden, aber nicht freigeben; dafür braucht es Zugriff auf den
// Container (`docker exec`), und damit den, der den Server betreibt.
//
// Der Befehl öffnet die Datenbank selbst, mit demselben Schlüssel aus derselben Datei, und
// läuft neben dem laufenden Server (zweiter Prozess, zweite Verbindung; WAL erlaubt das, die
// Wartezeit von fünf Sekunden fängt einen Schreibzugriff des Servers ab). Er fährt keine
// Migrationen: die Tabelle legt der Server beim Start an, und ein Befehl, der das Schema
// verändert, gehört nicht in ein Verwaltungswerkzeug.

import { existsSync } from "node:fs";
import { datenbankOeffnen } from "./datenbank";
import { auflisten, freigeben, GeraeteFehler, widerrufen } from "./geraete";
import { schluesselAusDatei } from "./schluessel";
import { konfigurationLesen } from "./start";

export const HILFE = `Aufruf: node server.mjs geraete <befehl>

  liste                 alle Geräte mit Kennung und Zustand
  freigeben <code>      gibt das wartende Gerät frei, dessen Code am Gerät angezeigt wird
  widerrufen <kennung>  sperrt ein Gerät (Kennung oder ihr Anfang aus der Liste)

Im Container: docker exec <container> node /app/server.mjs geraete liste`;

export interface BefehlsUmgebung {
  umgebung: Record<string, string | undefined>;
  ausgabe: (zeile: string) => void;
  jetzt?: () => Date;
}

/** Führt einen Befehl aus. Rückgabe ist der Exit-Code; Fehler für den Betreiber gehen als Zeile in `ausgabe`. */
export async function geraeteBefehl(argumente: readonly string[], u: BefehlsUmgebung): Promise<number> {
  const [befehl, wert, ...rest] = argumente;
  const stimmt =
    (befehl === "liste" && wert === undefined) ||
    ((befehl === "freigeben" || befehl === "widerrufen") && wert !== undefined && rest.length === 0);
  if (!stimmt) {
    u.ausgabe(HILFE);
    return 2;
  }

  const konfig = konfigurationLesen(u.umgebung);
  // Eine Datei, die es nicht gibt, wird nicht angelegt: der Befehl soll nicht eine zweite,
  // leere Datenbank neben der richtigen erzeugen, weil sich jemand im Pfad vertippt hat.
  if (!existsSync(konfig.datei)) {
    u.ausgabe(`Die Datenbank ${konfig.datei} gibt es nicht. Der Server muss einmal gestartet sein.`);
    return 1;
  }
  const schluessel = schluesselAusDatei(konfig.schluesselDatei);
  const db = datenbankOeffnen(konfig.datei, schluessel, false);
  schluessel.fill(0);
  try {
    const hat = await db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'geraet'");
    if (hat[0]?.n !== 1) {
      u.ausgabe("Die Tabelle der Geräte fehlt. Der Server muss in dieser Fassung einmal gestartet sein (Migration).");
      return 1;
    }
    const jetzt = (u.jetzt ?? (() => new Date()))();
    if (befehl === "liste") {
      const zeilen = await auflisten(db, jetzt);
      if (zeilen.length === 0) u.ausgabe("Keine Geräte.");
      for (const z of zeilen) {
        const seit = z.zuletztAm ? `, zuletzt ${z.zuletztAm}` : "";
        u.ausgabe(`${z.id}  ${z.zustand.padEnd(11)}  ${z.name}  (angelegt ${z.angelegtAm}${seit})`);
      }
    } else if (befehl === "freigeben") {
      const g = await freigeben(db, wert!, jetzt);
      u.ausgabe(`Freigegeben: ${g.name} (${g.id}).`);
    } else {
      const g = await widerrufen(db, wert!, jetzt);
      u.ausgabe(`Widerrufen: ${g.name} (${g.id}).`);
    }
    return 0;
  } catch (fehler) {
    if (fehler instanceof GeraeteFehler) {
      u.ausgabe(fehler.message);
      return 1;
    }
    throw fehler;
  } finally {
    await db.schliessen();
  }
}
