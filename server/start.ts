// Der Start des Servers: Konfiguration lesen, Datei öffnen, Naht setzen, Migrationen,
// optional Spielstand, dann erst lauschen.
//
// Getrennt vom Prozess (`index.ts`), damit Tests ihn mit eigener Umgebung und einem
// zufälligen Port starten können.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { existsSync, mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { getDb, zugangVergessen } from "../src/adapters/persistence/db";
import { nahtSetzen, type Datenbanknaht } from "../src/adapters/persistence/naht";
import { seedEinspielen } from "../src/testwerkzeug/seedDaten";
import { Auftraege, type AuftraegeEinstellungen } from "./abrufauftraege";
import { adapterWahl, bankenlisteLesen, type AbrufKonfiguration } from "./abrufadapter";
import { geheimnisLesen, geheimnisSetzen } from "./geheimnisse";
import { anfrageBehandeln, gesundheit, mcpAnfrageBehandeln } from "./anfragen";
import { LEITUNG_VORGABEN, type LeitungOptionen } from "./leitung";
import { oberflaecheOeffnen } from "./oberflaeche";
import { ursprungLesen, type Ursprung } from "./passkey";
import { binden, datenbankOeffnen, platzhalterUebersetzen, type KnotenDatenbank } from "./datenbank";
import { heuteInBerlin } from "./mcp/heute";
import { schluesselAusDatei } from "./schluessel";
import { sicherungPflegen } from "../src/application/sicherung";
import { tagessicherungStarten, type Tagessicherung } from "./sicherung";
import { zeitplanStarten, type Zeitplan } from "./zeitplan";

/**
 * Der Merker, dass dieser Bestand als Spielstand angelegt wurde (Tabelle `server_geheimnis`).
 * Er entsteht beim Einspielen und nie sonst; die Probebank verlangt ihn (siehe `starten`).
 * Dort und nicht in `einstellung`: die Tabelle gehört dem Server, und kein Export der App
 * trägt den Merker in einen anderen Bestand.
 */
export const GEHEIMNIS_SPIELSTAND = "server.spielstand";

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
  /**
   * Der Entwicklungsserver mit Probebank (`MM_PROBEBANK=1`): der Abruf geht an eine erfundene
   * Bank statt an eine echte. **Nur auf einem Bestand, der als Spielstand angelegt wurde** —
   * sonst bricht der Start ab (`starten`).
   */
  probebank?: boolean;
  /**
   * Nur mit `probebank` (`MM_PROBEBANK_NACHTS=frei`): die Probebank fragt dem täglichen Abruf
   * nichts, sein Lauf geht ohne Freigabe durch — so lässt sich auch ein ERFOLGREICHER
   * nächtlicher Lauf ansehen. Ohne den Schalter endet er mit „Freigabe nötig".
   */
  probebankNachts?: boolean;
  /**
   * Die Datei mit der DK-Bankenliste (`MM_BANKENLISTE`); ohne Angabe die neben der Oberfläche
   * (`<MM_OBERFLAECHE>/bankenliste.json`, im Image vorhanden). Ohne Liste ruft der Server bei
   * keiner Bank ab.
   */
  bankenliste?: string;
  /**
   * Jede Anfrage ins Protokoll (`MM_MESSEN=alle`): Methode, Pfad, Status, Dauer; dazu jeder Aufruf
   * mit Zeit und Grösse (`aufrufMessen` ohne Schwelle). Zum Suchen, wo ein Gerät wartet; im
   * Betrieb aus, weil Docker sein Log nicht von selbst rotiert.
   */
  messen?: boolean;
  /** Nur für Tests: ein eigener Adapter, eine eigene Liste, kürzere Fristen. */
  abruf?: Pick<AbrufKonfiguration, "adapterBauen" | "bankenliste" | "probebankDecoupledMs"> & Partial<AuftraegeEinstellungen>;
  /** Nur für Tests: kleinere Grenzen und eine feste Uhr für die Leitung (die Uhr gilt auch für die Sicherungen). */
  leitung?: Partial<LeitungOptionen>;
  /** Nur für Tests: wie oft der Zeitgeber der Tagessicherung nachsieht. */
  sicherungsintervallMs?: number;
  /** Nur für Tests: wie oft der Zeitgeber des täglichen Abrufs nachsieht. */
  zeitplanIntervallMs?: number;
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
    probebank: umgebung.MM_PROBEBANK === "1",
    probebankNachts: umgebung.MM_PROBEBANK_NACHTS === "frei",
    bankenliste: umgebung.MM_BANKENLISTE || (umgebung.MM_OBERFLAECHE ? join(umgebung.MM_OBERFLAECHE, "bankenliste.json") : undefined),
    ...(umgebung.MM_URSPRUNG ? { ursprung: ursprungLesen(umgebung.MM_URSPRUNG) } : {}),
    messen: umgebung.MM_MESSEN === "alle",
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
  /** Die Abrufaufträge (im Speicher). */
  readonly auftraege: Auftraege;
  /** Der Zeitgeber des täglichen Abrufs (Stufe 3d). */
  readonly zeitplan: Zeitplan;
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
      // Der Merker, dass dieser Bestand erfunden ist: nur er erlaubt die Probebank (unten).
      await geheimnisSetzen(db, GEHEIMNIS_SPIELSTAND, "1", jetzt());
      console.log("Spielstand eingespielt.");
    }
    // **Die Probebank füllt nie einen echten Bestand.** Sie legt erfundene Buchungen an; ein
    // falsch gesetztes `MM_PROBEBANK` auf dem Pi hiesse, sie in die echte Datei zu schreiben.
    // Deshalb gilt sie nur, wenn der Bestand beim Einspielen des Spielstands den Merker bekam —
    // fehlt er, bricht der Start ab, mit dem Satz, was zu tun ist.
    if (konfig.probebank && (await geheimnisLesen(db, GEHEIMNIS_SPIELSTAND)) === null) {
      throw new Error(
        "MM_PROBEBANK=1 ist gesetzt, aber dieser Bestand wurde nicht als Spielstand angelegt. " +
          "Die Probebank legt erfundene Buchungen an und darf nie in einen echten Bestand schreiben. " +
          "Nimm MM_PROBEBANK weg, oder lege den Entwicklungsserver neu an (npm run server:neu).",
      );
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

  // Die Bankenliste: ohne sie ruft der Server bei keiner Bank ab (fail closed), und der
  // Betreiber soll es beim Start lesen, nicht beim ersten Abruf.
  let bankenliste: AbrufKonfiguration["bankenliste"] = konfig.abruf?.bankenliste;
  if (!bankenliste && konfig.bankenliste) {
    try {
      bankenliste = bankenlisteLesen(konfig.bankenliste);
    } catch {
      console.warn("Die Bankenliste der DK ist nicht lesbar: der Server ruft bei keiner Bank ab.");
    }
  }
  const auftraege = new Auftraege(konfig.abruf);
  const abruf = {
    auftraege,
    probebank: konfig.probebank === true,
    adapterFuer: adapterWahl(db, {
      probebank: konfig.probebank,
      bankenliste: bankenliste ?? [],
      adapterBauen: konfig.abruf?.adapterBauen,
      probebankDecoupledMs: konfig.abruf?.probebankDecoupledMs,
      probebankNachtsOhneRueckfrage: konfig.probebankNachts,
    }),
  };
  // Der tägliche Abruf: derselbe Takt-Gedanke wie die Tagessicherung, dieselbe Uhr. Er sichert
  // vor dem ersten Abruf des Tages selbst (`sichern`), über denselben Port wie die Naht.
  const zeitplan = zeitplanStarten({
    db,
    abruf,
    jetzt,
    sichern: async () => void (await sicherungPflegen(db.sicherung, stichtag())),
    intervallMs: konfig.zeitplanIntervallMs,
  });
  if (konfig.probebank) console.log("Probebank an: der Abruf geht an eine erfundene Bank, nie an eine echte.");

  if (konfig.messen) console.log("Messen an: jede Anfrage steht mit Dauer im Protokoll (MM_MESSEN=alle).");
  const behandeln = anfrageBehandeln(
    db,
    {
      ...LEITUNG_VORGABEN,
      exportKennung: basename(konfig.datei),
      herkuenfte: konfig.herkuenfte ?? [],
      ursprung: konfig.ursprung ?? null,
      ...(konfig.messen ? { messschwelle: { ms: 0, bytes: 0 }, messen: true } : {}),
      ...konfig.leitung,
    },
    oberflaeche,
    tagessicherung,
    abruf,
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
    await zeitplan.beenden();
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
    auftraege,
    zeitplan,
    async herunterfahren() {
      // Zuerst die Aufträge: eine offene Rückfrage hielte sonst den Lauf in der Luft.
      auftraege.stoppen();
      // Dann der Zeitplan: er startet keinen weiteren Zugang und wartet kurz auf den laufenden.
      await zeitplan.beenden();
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
