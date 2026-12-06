// Die Kommandozeile des Servers: `geraete liste | freigeben | widerrufen | agent-anlegen | rechte`.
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
import { agentAnlegen, auflisten, freigeben, GeraeteFehler, rechteSetzen, widerrufen } from "./geraete";
import { RECHTE_NAMEN, rechteZerlegen } from "./mcp/rechte";
import { schluesselAusDatei } from "./schluessel";
import { konfigurationLesen } from "./start";

export const HILFE = `Aufruf: node server.mjs geraete <befehl>

  liste                              alle Zugänge mit Kennung, Zustand, Art und Rechten
  freigeben <code>                   gibt das wartende Gerät frei, dessen Code am Gerät angezeigt wird
  widerrufen <kennung>               sperrt ein Gerät oder einen Agenten (Kennung oder ihr Anfang aus der Liste)
  agent-anlegen <name> --rechte <r>  legt einen Agent-Zugang an (sofort frei) und zeigt sein Token EINMAL
  rechte <kennung> <rechte>          setzt die Rechte eines Agenten (kommagetrennt)

Bekannte Rechte: ${RECHTE_NAMEN.join(", ")}
Im Container: docker exec <container> node /app/server.mjs geraete liste`;

export interface BefehlsUmgebung {
  umgebung: Record<string, string | undefined>;
  ausgabe: (zeile: string) => void;
  jetzt?: () => Date;
}

type Befehl =
  | { art: "liste" }
  | { art: "freigeben"; wert: string }
  | { art: "widerrufen"; wert: string }
  | { art: "agent-anlegen"; name: string; rechte: string[] }
  | { art: "rechte"; kennung: string; rechte: string[] };

/** Zerlegt die Argumente; `null`, wenn sie zu keinem Befehl passen (dann steht die Hilfe da). */
function befehlLesen(argumente: readonly string[]): Befehl | null {
  const [befehl, ...rest] = argumente;
  if (befehl === "liste" && rest.length === 0) return { art: "liste" };
  if (befehl === "freigeben" && rest.length === 1) return { art: "freigeben", wert: rest[0]! };
  if (befehl === "widerrufen" && rest.length === 1) return { art: "widerrufen", wert: rest[0]! };
  if (befehl === "rechte" && rest.length === 2) return { art: "rechte", kennung: rest[0]!, rechte: rechteZerlegen(rest[1]!) };
  if (befehl === "agent-anlegen") {
    const i = rest.indexOf("--rechte");
    // Ohne `--rechte` gibt es keinen Befehl: ein Zugang ohne ausdrückliche Rechte soll nicht
    // aus einem Vergessen entstehen, auch nicht mit der kleinsten.
    if (i < 0 || rest.length !== 3 || i > 1) return null;
    const name = rest[i === 0 ? 2 : 0]!;
    return { art: "agent-anlegen", name, rechte: rechteZerlegen(rest[i + 1]!) };
  }
  return null;
}

/** Führt einen Befehl aus. Rückgabe ist der Exit-Code; Fehler für den Betreiber gehen als Zeile in `ausgabe`. */
export async function geraeteBefehl(argumente: readonly string[], u: BefehlsUmgebung): Promise<number> {
  const befehl = befehlLesen(argumente);
  if (!befehl) {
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
    // Die Spalte `art` (Migration 93) gehört zum Stand, den dieser Code braucht.
    const hat = await db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM pragma_table_info('geraet') WHERE name = 'art'");
    if (hat[0]?.n !== 1) {
      u.ausgabe("Die Tabelle der Geräte fehlt oder ist zu alt. Der Server muss in dieser Fassung einmal gestartet sein (Migration).");
      return 1;
    }
    const jetzt = (u.jetzt ?? (() => new Date()))();
    if (befehl.art === "liste") {
      const zeilen = await auflisten(db, jetzt);
      if (zeilen.length === 0) u.ausgabe("Keine Geräte.");
      for (const z of zeilen) {
        const seit = z.zuletztAm ? `, zuletzt ${z.zuletztAm}` : "";
        const art = z.art === "agent" ? `agent[${z.rechte.join(",")}]` : "gerät";
        u.ausgabe(`${z.id}  ${z.zustand.padEnd(11)}  ${art.padEnd(12)}  ${z.name}  (angelegt ${z.angelegtAm}${seit})`);
      }
    } else if (befehl.art === "freigeben") {
      const g = await freigeben(db, befehl.wert, jetzt);
      u.ausgabe(`Freigegeben: ${g.name} (${g.id}).`);
    } else if (befehl.art === "widerrufen") {
      const g = await widerrufen(db, befehl.wert, jetzt);
      u.ausgabe(`Widerrufen: ${g.name} (${g.id}).`);
    } else if (befehl.art === "agent-anlegen") {
      const a = await agentAnlegen(db, befehl.name, befehl.rechte, jetzt);
      u.ausgabe(`Agent angelegt: ${a.name} (${a.id}), Rechte: ${a.rechte.join(", ")}.`);
      u.ausgabe("Dieses Token wird nur jetzt angezeigt und nicht gespeichert (nur sein Hash). Es gilt nur für /mcp:");
      u.ausgabe(a.token);
    } else {
      const g = await rechteSetzen(db, befehl.kennung, befehl.rechte);
      u.ausgabe(`Rechte von ${g.name} (${g.id}): ${g.rechte.join(", ")}.`);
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
