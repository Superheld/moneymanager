// Der Start des Servers: Konfiguration lesen, Datei öffnen, Naht setzen, Migrationen,
// optional Spielstand, dann erst lauschen.
//
// Getrennt vom Prozess (`index.ts`), damit Tests ihn mit eigener Umgebung und einem
// zufälligen Port starten können.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { getDb, zugangVergessen } from "../src/adapters/persistence/db";
import { nahtSetzen, type Datenbanknaht } from "../src/adapters/persistence/naht";
import { seedEinspielen } from "../src/testwerkzeug/seedDaten";
import { anfrageBehandeln, gesundheit, mcpAnfrageBehandeln } from "./anfragen";
import { LEITUNG_VORGABEN, type LeitungOptionen } from "./leitung";
import { oberflaecheOeffnen } from "./oberflaeche";
import { ursprungLesen, type Ursprung } from "./passkey";
import { binden, datenbankOeffnen, platzhalterUebersetzen, type KnotenDatenbank } from "./datenbank";
import { heuteInBerlin } from "./mcp/heute";
import { schluesselAusDatei } from "./schluessel";
import { tagessicherungStarten, type Tagessicherung } from "./sicherung";

export interface Konfiguration {
  /** Die Datenbankdatei. */
  datei: string;
  /** Die Datei mit dem Wiederherstellungscode. */
  schluesselDatei: string;
  /** Ob in eine NEUE Datei der erfundene Spielstand eingespielt wird. */
  spielstand: boolean;
  port: number;
  host: string;
  /**
   * Der Port des MCP-Lauschers (`MM_MCP_PORT`). Ohne Angabe gibt es keinen: MCP ist aus.
   * Ein eigener Port, weil der App-Port über `tailscale serve` ins Tailnet geht und `/mcp`
   * dort nie erreichbar sein soll.
   */
  mcpPort?: number;
  /** Die Adresse des MCP-Lauschers (`MM_MCP_HOST`), wie `host`: nur diese Maschine, solange nichts anderes steht. */
  mcpHost?: string;
  /** Weitere Herkünfte für CORS (`MM_HERKUNFT`, durch Komma getrennt), ausser denen der Tauri-App. */
  herkuenfte?: string[];
  /**
   * Der Name dieses Servers für Passkeys (`MM_URSPRUNG`, z. B. `https://pi.beispiel.ts.net:8443`):
   * daraus kommen die erwartete Herkunft und die RP-ID von WebAuthn, nie aus dem `Host`-Kopf.
   * Ohne ihn bleibt das Fenster gesperrt (`server/tor.ts`).
   */
  ursprung?: Ursprung;
  /**
   * Das Verzeichnis mit der gebauten Oberfläche (`MM_OBERFLAECHE`). Ohne Angabe liefert der
   * Server keine Dateien aus: Tests und ein Betrieb ohne Handy-Fenster verhalten sich wie bisher.
   */
  oberflaeche?: string;
  /** Nur für Tests: kleinere Grenzen und eine feste Uhr für die Leitung (die Uhr gilt auch für die Sicherungen). */
  leitung?: Partial<LeitungOptionen>;
  /** Nur für Tests: wie oft der Zeitgeber der Tagessicherung nachsieht. */
  sicherungsintervallMs?: number;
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
  let mcpPort: number | undefined;
  if (umgebung.MM_MCP_PORT !== undefined && umgebung.MM_MCP_PORT !== "") {
    mcpPort = Number(umgebung.MM_MCP_PORT);
    if (!Number.isInteger(mcpPort) || mcpPort < 0 || mcpPort > 65535) throw new Error("MM_MCP_PORT ist keine Portnummer.");
    // Port 0 heisst „irgendeiner" und kann nicht kollidieren; jeder andere gleiche Port schon,
    // und das Lauschen scheiterte erst spät und mit einer Meldung des Betriebssystems.
    if (mcpPort !== 0 && mcpPort === port) throw new Error("MM_MCP_PORT und MM_PORT sind gleich: der MCP-Eingang braucht einen eigenen Port.");
  }
  return {
    datei: umgebung.MM_DATEI ?? "./daten/moneymanager-server.db",
    schluesselDatei,
    spielstand: umgebung.MM_SPIELSTAND === "1",
    port,
    // Voreinstellung: nur von dieser Maschine aus erreichbar. Im Container steht
    // `MM_HOST=0.0.0.0` im Image, und Docker veröffentlicht den Port nur nach Wahl.
    host: umgebung.MM_HOST ?? "127.0.0.1",
    ...(mcpPort !== undefined ? { mcpPort, mcpHost: umgebung.MM_MCP_HOST ?? "127.0.0.1" } : {}),
    herkuenfte: (umgebung.MM_HERKUNFT ?? "")
      .split(",")
      .map((h) => h.trim())
      .filter(Boolean),
    oberflaeche: umgebung.MM_OBERFLAECHE || undefined,
    ...(umgebung.MM_URSPRUNG ? { ursprung: ursprungLesen(umgebung.MM_URSPRUNG) } : {}),
  };
}

export interface LaufenderServer {
  readonly server: Server;
  readonly db: KnotenDatenbank;
  /** Die tatsächliche Adresse (bei Port 0 erst nach dem Lauschen bekannt). */
  readonly port: number;
  /** Der MCP-Lauscher, falls es einen gibt. */
  readonly mcpServer?: Server;
  /** Die tatsächliche Adresse des MCP-Lauschers; nur mit `mcpServer`. */
  readonly mcpPort?: number;
  /** Der Zeitgeber der Tagessicherung im Betrieb. */
  readonly tagessicherung: Tagessicherung;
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
  let db: ReturnType<typeof datenbankOeffnen>;
  try {
    db = datenbankOeffnen(konfig.datei, schluessel, neu);
  } finally {
    // Soweit sich das in JavaScript erreichen lässt: der Schlüssel liegt nicht länger im
    // Speicher, als die Öffnung dauert. Der Hex-Text für das Pragma bleibt Sache des
    // Garbage Collectors — Zeichenketten lassen sich nicht überschreiben.
    schluessel.fill(0);
  }

  const jetzt = konfig.leitung?.jetzt ?? LEITUNG_VORGABEN.jetzt;
  const stichtag = () => heuteInBerlin(jetzt());
  try {
    // **Eine NEUE Datei wird vor ihren ersten Migrationen nicht gesichert.** Es gäbe nichts
    // zu sichern, aber eine leere Sicherung mit dem Namen von heute: der Zeitgeber hielte den
    // Tag dann für erledigt und legte die erste echte erst morgen an. (Die App sichert auch
    // eine frische Datei; sie startet täglich neu, der Server nicht.)
    const kern: Datenbanknaht = { ...db, stichtag, sicherung: neu ? undefined : db.sicherung };
    nahtSetzen(kern);
    // Dieselbe Strecke wie in der App: Tagessicherung VOR den Migrationen (`getDb`, über
    // `kern.sicherung`), dann `migrate` in der Schemasitzung, mit Fremdschlüsselprüfung danach.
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

  // Im Betrieb einmal je Tag, weil der Server wochenlang läuft. Der Port ist derselbe wie
  // der der Naht; der Zeitgeber sitzt erst hier, damit ein gescheiterter Start keinen
  // Timer zurücklässt.
  const tagessicherung = tagessicherungStarten(db.sicherung, stichtag, { intervallMs: konfig.sicherungsintervallMs });

  const behandeln = anfrageBehandeln(
    db,
    { ...LEITUNG_VORGABEN, herkuenfte: konfig.herkuenfte ?? [], ursprung: konfig.ursprung ?? null, ...konfig.leitung },
    oberflaeche,
    tagessicherung,
  );
  // Beide Lauscher fangen einen gescheiterten Handler ab: ein nicht gefangener Fehler in
  // einem Versprechen beendete sonst den Prozess.
  const lauscher = (handler: (a: IncomingMessage, b: ServerResponse) => Promise<void>) =>
    createServer((anfrage, antwort) => {
      handler(anfrage, antwort).catch((fehler) => {
        console.error("Anfrage gescheitert:", fehler instanceof Error ? fehler.message : "unbekannt");
        if (!antwort.headersSent) antwort.writeHead(500, { "content-type": "application/json; charset=utf-8" });
        antwort.end('{"fehler":"Interner Fehler"}');
      });
    });
  const lauschen = (s: Server, wo: number, host: string) =>
    new Promise<number>((fertig, fehler) => {
      s.once("error", fehler);
      s.listen(wo, host, () => {
        const adresse = s.address();
        fertig(typeof adresse === "object" && adresse ? adresse.port : wo);
      });
    });

  const server = lauscher(behandeln);
  const mcpServer =
    konfig.mcpPort !== undefined
      ? lauscher(mcpAnfrageBehandeln(db, { jetzt }, tagessicherung))
      : undefined;
  const lauschende = () => [server, mcpServer].filter((s): s is Server => s !== undefined);
  let port: number;
  let mcpPort: number | undefined;
  try {
    port = await lauschen(server, konfig.port, konfig.host);
    if (mcpServer) mcpPort = await lauschen(mcpServer, konfig.mcpPort!, konfig.mcpHost ?? "127.0.0.1");
  } catch (fehler) {
    // Schlug der zweite Lauscher fehl, darf der erste nicht offen bleiben.
    for (const s of lauschende()) if (s.listening) s.close();
    await tagessicherung.beenden();
    nahtSetzen(null);
    zugangVergessen();
    await db.schliessen();
    throw fehler;
  }
  console.log(`Server bereit auf ${konfig.host}:${port}${oberflaeche ? ", mit Oberfläche" : ""}.`);
  // Laut und beim Start, nicht erst, wenn ein Handy anklopft: ohne Ursprung lässt sich das
  // Fenster nie entsperren, und der Betreiber soll nicht nach dem Grund suchen müssen.
  if (oberflaeche && !konfig.ursprung) {
    console.warn("MM_URSPRUNG fehlt: das Fenster (Browser) bleibt gesperrt, Passkeys brauchen den Namen dieses Servers (https://<name>.ts.net).");
  }
  if (mcpServer) console.log(`MCP-Eingang bereit auf ${konfig.mcpHost ?? "127.0.0.1"}:${mcpPort} (nur /mcp).`);

  return {
    server,
    db,
    port,
    mcpServer,
    mcpPort,
    tagessicherung,
    async herunterfahren() {
      // Zuerst: ein laufender Lauf hält die Warteschlange, und `schliessen` wartet auf sie.
      await tagessicherung.beenden();
      const zu = lauschende().map((s) => new Promise<void>((fertig) => s.close(() => fertig())));
      // Eine offene Verbindung (Keep-Alive) hielte das Schliessen sonst bis zu ihrem Ablauf auf.
      for (const s of lauschende()) s.closeAllConnections();
      await Promise.all(zu);
      await db.schliessen();
      nahtSetzen(null);
      zugangVergessen();
    },
  };
}
