// Der Start des Servers: Konfiguration lesen, Datei öffnen, Naht setzen, Migrationen,
// optional Spielstand, dann erst lauschen.
//
// Getrennt vom Prozess (`index.ts`), damit Tests ihn mit eigener Umgebung und einem
// zufälligen Port starten können.

import { createServer, type Server } from "node:http";
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { getDb, zugangVergessen } from "../src/adapters/persistence/db";
import { nahtSetzen } from "../src/adapters/persistence/naht";
import { seedEinspielen } from "../src/testwerkzeug/seedDaten";
import { anfrageBehandeln, gesundheit } from "./anfragen";
import { LEITUNG_VORGABEN, type LeitungOptionen } from "./leitung";
import { oberflaecheOeffnen } from "./oberflaeche";
import { binden, datenbankOeffnen, platzhalterUebersetzen, type KnotenDatenbank } from "./datenbank";
import { schluesselAusDatei } from "./schluessel";

export interface Konfiguration {
  /** Die Datenbankdatei. */
  datei: string;
  /** Die Datei mit dem Wiederherstellungscode. */
  schluesselDatei: string;
  /** Ob in eine NEUE Datei der erfundene Spielstand eingespielt wird. */
  spielstand: boolean;
  port: number;
  host: string;
  /** Weitere Herkünfte für CORS (`MM_HERKUNFT`, durch Komma getrennt), ausser denen der Tauri-App. */
  herkuenfte?: string[];
  /**
   * Das Verzeichnis mit der gebauten Oberfläche (`MM_OBERFLAECHE`). Ohne Angabe liefert der
   * Server keine Dateien aus: Tests und ein Betrieb ohne Handy-Fenster verhalten sich wie bisher.
   */
  oberflaeche?: string;
  /** Nur für Tests: kleinere Grenzen und eine feste Uhr für die Leitung. */
  leitung?: Partial<LeitungOptionen>;
}

/**
 * Die Konfiguration aus der Umgebung. Pflicht ist nur die Schlüsseldatei.
 *
 * `MM_CODE` (der Schlüssel selbst als Wert) wird nicht gelesen und führt zum Abbruch,
 * statt ihn stillschweigend zu übergehen: wer ihn setzt, glaubt, er werde benutzt, und hat
 * den Schlüssel dabei schon in die Umgebung des Prozesses gelegt.
 */
export function konfigurationLesen(umgebung: Record<string, string | undefined>): Konfiguration {
  if (umgebung.MM_CODE !== undefined) {
    throw new Error(
      "MM_CODE wird nicht gelesen: der Schlüssel gehört in eine Datei (MM_SCHLUESSELDATEI), nicht in die Umgebung.",
    );
  }
  const schluesselDatei = umgebung.MM_SCHLUESSELDATEI;
  if (!schluesselDatei) throw new Error("MM_SCHLUESSELDATEI fehlt (Pfad der Datei mit dem Wiederherstellungscode).");
  const port = Number(umgebung.MM_PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("MM_PORT ist keine Portnummer.");
  return {
    datei: umgebung.MM_DATEI ?? "./daten/moneymanager-server.db",
    schluesselDatei,
    spielstand: umgebung.MM_SPIELSTAND === "1",
    port,
    // Voreinstellung: nur von dieser Maschine aus erreichbar. Im Container steht
    // `MM_HOST=0.0.0.0` im Image, und Docker veröffentlicht den Port nur nach Wahl.
    host: umgebung.MM_HOST ?? "127.0.0.1",
    herkuenfte: (umgebung.MM_HERKUNFT ?? "")
      .split(",")
      .map((h) => h.trim())
      .filter(Boolean),
    oberflaeche: umgebung.MM_OBERFLAECHE || undefined,
  };
}

export interface LaufenderServer {
  readonly server: Server;
  readonly db: KnotenDatenbank;
  /** Die tatsächliche Adresse (bei Port 0 erst nach dem Lauschen bekannt). */
  readonly port: number;
  herunterfahren(): Promise<void>;
}

/**
 * Der Spielstand in EINEM Block. Aufgerufen wird nur für eine Datei, die es vorher nicht
 * gab: ein Spielstand ist erfunden, er überschreibt nichts und mischt sich in nichts.
 */
async function spielstandEinspielen(db: KnotenDatenbank): Promise<void> {
  await db.exklusiv((roh) => {
    roh.exec("BEGIN");
    try {
      seedEinspielen({
        run: (sql, werte) => {
          const u = platzhalterUebersetzen(sql, werte ?? []);
          return roh.prepare(u.sql).run(...binden(u.werte));
        },
      });
      roh.exec("COMMIT");
    } catch (fehler) {
      roh.exec("ROLLBACK");
      throw fehler;
    }
  });
}

export async function starten(konfig: Konfiguration): Promise<LaufenderServer> {
  // Wie die App (`dateirechte.rs`): was angelegt wird, gehört dem Benutzer allein —
  // auch `-wal` und `-shm`, die SQLite bei jedem Öffnen neu anlegt.
  process.umask(0o077);

  // Zuerst, bevor irgendetwas geöffnet wird: ein falscher Pfad ist ein Tippfehler des
  // Betreibers, und er soll ihn sehen, bevor die Migrationen laufen.
  const oberflaeche = konfig.oberflaeche ? oberflaecheOeffnen(konfig.oberflaeche) : undefined;

  const neu = !existsSync(konfig.datei);
  // Vor dem Öffnen, nicht danach: wer einen Spielstand verlangt und eine vorhandene Datei
  // nennt, hat sich vertippt — und soll das erfahren, bevor die Migrationen daran liefen.
  if (konfig.spielstand && !neu) throw new Error("MM_SPIELSTAND ist gesetzt, aber die Datei gibt es schon.");
  if (neu) mkdirSync(dirname(konfig.datei), { recursive: true, mode: 0o700 });

  const schluessel = schluesselAusDatei(konfig.schluesselDatei);
  let db: KnotenDatenbank;
  try {
    db = datenbankOeffnen(konfig.datei, schluessel, neu);
  } finally {
    // Soweit sich das in JavaScript erreichen lässt: der Schlüssel liegt nicht länger im
    // Speicher, als die Öffnung dauert. Der Hex-Text für das Pragma bleibt Sache des
    // Garbage Collectors — Zeichenketten lassen sich nicht überschreiben.
    schluessel.fill(0);
  }

  try {
    nahtSetzen(db);
    // Dieselbe Strecke wie in der App: (Sicherung entfällt, die Naht trägt keine), dann
    // `migrate` in der Schemasitzung, mit Fremdschlüsselprüfung danach.
    await getDb();
    if (konfig.spielstand) {
      await spielstandEinspielen(db);
      console.log("Spielstand eingespielt.");
    }
    const befund = await gesundheit(db);
    console.log(`Datenbank offen (${konfig.datei}), Migration ${befund.migration}.`);
  } catch (fehler) {
    nahtSetzen(null);
    zugangVergessen();
    await db.schliessen();
    throw fehler;
  }

  const behandeln = anfrageBehandeln(
    db,
    { ...LEITUNG_VORGABEN, herkuenfte: konfig.herkuenfte ?? [], ...konfig.leitung },
    oberflaeche,
  );
  const server = createServer((anfrage, antwort) => {
    // Eine Anfrage, die scheitert, beendet nicht den Prozess: ein nicht gefangener Fehler in
    // einem Versprechen täte genau das.
    behandeln(anfrage, antwort).catch((fehler) => {
      console.error("Anfrage gescheitert:", fehler instanceof Error ? fehler.message : "unbekannt");
      if (!antwort.headersSent) antwort.writeHead(500, { "content-type": "application/json; charset=utf-8" });
      antwort.end('{"fehler":"Interner Fehler"}');
    });
  });
  await new Promise<void>((fertig, fehler) => {
    server.once("error", fehler);
    server.listen(konfig.port, konfig.host, () => fertig());
  });
  const adresse = server.address();
  const port = typeof adresse === "object" && adresse ? adresse.port : konfig.port;
  console.log(`Server bereit auf ${konfig.host}:${port}${oberflaeche ? ", mit Oberfläche" : ""}.`);

  return {
    server,
    db,
    port,
    async herunterfahren() {
      const zu = new Promise<void>((fertig) => server.close(() => fertig()));
      // Eine offene Verbindung (Keep-Alive) hielte das Schliessen sonst bis zu ihrem Ablauf auf.
      server.closeAllConnections();
      await zu;
      await db.schliessen();
      nahtSetzen(null);
      zugangVergessen();
    },
  };
}
