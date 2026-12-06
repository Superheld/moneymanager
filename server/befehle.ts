// Die Kommandozeile des Servers: `geraete liste | freigeben | widerrufen | agent-anlegen | rechte | passkey-zuruecksetzen`
// und `passwort-setzen`.
//
// Sie ist der Anker der Verwaltung: wer den Port erreicht, kann ein Gerät anmelden, aber nicht
// freigeben; dafür braucht es Zugriff auf den Container (`docker exec`), und damit den, der
// den Server betreibt. Hier entsteht auch das ERSTE Verwaltungsgerät (`freigeben --verwalter`,
// `rechte <kennung> verwalten`) — ohne diesen Anker könnte sich kein Gerät selbst erheben —
// und hier, nur hier, wird das Server-Passwort gesetzt (`passwort-setzen`).
//
// Der Befehl öffnet die Datenbank selbst, mit demselben Schlüssel aus derselben Datei, und
// läuft neben dem laufenden Server (zweiter Prozess, zweite Verbindung; WAL erlaubt das, die
// Wartezeit von fünf Sekunden fängt einen Schreibzugriff des Servers ab). Er fährt keine
// Migrationen: die Tabellen legt der Server beim Start an, und ein Befehl, der das Schema
// verändert, gehört nicht in ein Verwaltungswerkzeug.

import { existsSync } from "node:fs";
import { datenbankOeffnen, type KnotenDatenbank } from "./datenbank";
import { agentAnlegen, auflisten, freigeben, GeraeteFehler, rechteSetzen, widerrufen, zugangZurKennung } from "./geraete";
import { GERAETE_RECHTE_NAMEN, RECHTE_NAMEN, rechteZerlegen } from "./mcp/rechte";
import { PasswortFehler, passwortGesetzt, passwortSetzen } from "./passwort";
import { passkeysZuruecksetzen } from "./passkey";
import { schluesselAusDatei } from "./schluessel";
import { konfigurationLesen } from "./start";
import { passwortEinlesen } from "./terminal";

export const HILFE = `Aufruf: node server.mjs geraete <befehl>

  liste                              alle Zugänge mit Kennung, Zustand, Art und Rechten
  freigeben <code> [--verwalter]     gibt das wartende Gerät frei, dessen Code am Gerät angezeigt wird;
                                     mit --verwalter darf es danach Zugänge verwalten (das ERSTE bestimmst du hier)
  widerrufen <kennung>               sperrt ein Gerät oder einen Agenten (Kennung oder ihr Anfang aus der Liste)
  agent-anlegen <name> --rechte <r>  legt einen Agent-Zugang an (sofort frei) und zeigt sein Token EINMAL
  rechte <kennung> <rechte>          setzt die Rechte (kommagetrennt); bei einem Gerät "keine" für alle wegnehmen
  passkey-zuruecksetzen <kennung>    löscht die Passkeys eines Geräts (Browser, "Fenster"); es richtet beim nächsten
                                     Öffnen einen neuen ein. Nur für ein Gerät, das du in der Hand hast —
                                     ist es verloren, nimm "widerrufen"

Bekannte Rechte für Agenten: ${RECHTE_NAMEN.join(", ")}
Bekannte Rechte für Geräte:  ${GERAETE_RECHTE_NAMEN.join(", ")}
Im Container: docker exec <container> node /app/server.mjs geraete liste

Das Server-Passwort (für heikle Aktionen in der Verwaltung) setzt:  node server.mjs passwort-setzen
  Es kommt von einem Terminal ohne Echo (zweimal) oder aus stdin; nie als Argument.`;

export interface BefehlsUmgebung {
  umgebung: Record<string, string | undefined>;
  ausgabe: (zeile: string) => void;
  jetzt?: () => Date;
  /** Wie das Passwort hereinkommt; ein Test setzt es. Vorgabe: Terminal ohne Echo oder stdin. */
  passwortLesen?: () => Promise<string>;
}

type Befehl =
  | { art: "liste" }
  | { art: "freigeben"; wert: string; verwalter: boolean }
  | { art: "widerrufen"; wert: string }
  | { art: "agent-anlegen"; name: string; rechte: string[] }
  | { art: "rechte"; kennung: string; rechte: string[] }
  | { art: "passkey-zuruecksetzen"; kennung: string };

/** Zerlegt die Argumente; `null`, wenn sie zu keinem Befehl passen (dann steht die Hilfe da). */
function befehlLesen(argumente: readonly string[]): Befehl | null {
  const [befehl, ...rest] = argumente;
  if (befehl === "liste" && rest.length === 0) return { art: "liste" };
  if (befehl === "freigeben") {
    const code = rest.filter((a) => a !== "--verwalter");
    const verwalter = rest.length - code.length;
    if (code.length !== 1 || verwalter > 1) return null;
    return { art: "freigeben", wert: code[0]!, verwalter: verwalter === 1 };
  }
  if (befehl === "passkey-zuruecksetzen" && rest.length === 1) return { art: "passkey-zuruecksetzen", kennung: rest[0]! };
  if (befehl === "widerrufen" && rest.length === 1) return { art: "widerrufen", wert: rest[0]! };
  if (befehl === "rechte" && rest.length === 2) {
    // `keine` ist die ausdrückliche Art, einem Gerät alle Rechte zu nehmen; leer lassen gilt nicht
    // (ein Vertipper soll kein Recht entziehen).
    const rechte = rest[1] === "keine" ? [] : rechteZerlegen(rest[1]!);
    return { art: "rechte", kennung: rest[0]!, rechte };
  }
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

/**
 * Öffnet die Datenbank für einen Befehl. Eine Datei, die es nicht gibt, wird nicht angelegt:
 * der Befehl soll nicht eine zweite, leere Datenbank neben der richtigen erzeugen, weil sich
 * jemand im Pfad vertippt hat. `tabelle` ist die, die dieser Befehl braucht und die der
 * Server beim Start (Migration) anlegt.
 */
async function oeffnen(u: BefehlsUmgebung, tabelle: { name: string; spalte?: string }): Promise<KnotenDatenbank | number> {
  const konfig = konfigurationLesen(u.umgebung);
  if (!existsSync(konfig.datei)) {
    u.ausgabe(`Die Datenbank ${konfig.datei} gibt es nicht. Der Server muss einmal gestartet sein.`);
    return 1;
  }
  const schluessel = schluesselAusDatei(konfig.schluesselDatei);
  const db = datenbankOeffnen(konfig.datei, schluessel, false);
  schluessel.fill(0);
  const hat = await db.select<{ n: number }[]>(
    `SELECT COUNT(*) AS n FROM pragma_table_info('${tabelle.name}')${tabelle.spalte ? ` WHERE name = '${tabelle.spalte}'` : ""}`,
  );
  if ((hat[0]?.n ?? 0) < 1) {
    await db.schliessen();
    u.ausgabe(`Die Tabelle ${tabelle.name} fehlt oder ist zu alt. Der Server muss in dieser Fassung einmal gestartet sein (Migration).`);
    return 1;
  }
  return db;
}

/** Führt einen Befehl aus. Rückgabe ist der Exit-Code; Fehler für den Betreiber gehen als Zeile in `ausgabe`. */
export async function geraeteBefehl(argumente: readonly string[], u: BefehlsUmgebung): Promise<number> {
  const befehl = befehlLesen(argumente);
  if (!befehl) {
    u.ausgabe(HILFE);
    return 2;
  }

  // Die Spalte `eingang` (Migration 95) gehört zum Stand, den dieser Code braucht (Liste und Passkeys).
  const db = await oeffnen(u, { name: "geraet", spalte: "eingang" });
  if (typeof db === "number") return db;
  try {
    const jetzt = (u.jetzt ?? (() => new Date()))();
    if (befehl.art === "liste") {
      const zeilen = await auflisten(db, jetzt);
      if (zeilen.length === 0) u.ausgabe("Keine Geräte.");
      for (const z of zeilen) {
        const seit = z.zuletztAm ? `, zuletzt ${z.zuletztAm}` : "";
        const art = z.art === "agent" ? `agent[${z.rechte.join(",")}]` : z.rechte.length > 0 ? `gerät[${z.rechte.join(",")}]` : "gerät";
        // Nur ein Fenster hat einen Passkey; die Desktop-App entsperrt sich mit ihrer Passphrase.
        const passkey = z.art === "geraet" && z.eingang === "fenster" ? (z.passkeys > 0 ? ", Passkey" : ", Passkey fehlt") : "";
        u.ausgabe(`${z.id}  ${z.zustand.padEnd(11)}  ${art.padEnd(16)}  ${z.name}  (angelegt ${z.angelegtAm}${seit}${passkey})`);
      }
    } else if (befehl.art === "freigeben") {
      const g = await freigeben(db, befehl.wert, jetzt, befehl.verwalter ? ["verwalten"] : []);
      u.ausgabe(`Freigegeben: ${g.name} (${g.id})${befehl.verwalter ? ", als Verwaltungsgerät" : ""}.`);
      if (befehl.verwalter) u.ausgabe("Ohne Server-Passwort sind die heiklen Aktionen dort gesperrt: node server.mjs passwort-setzen");
    } else if (befehl.art === "widerrufen") {
      const g = await widerrufen(db, befehl.wert, jetzt);
      u.ausgabe(`Widerrufen: ${g.name} (${g.id}).`);
    } else if (befehl.art === "passkey-zuruecksetzen") {
      const g = await zugangZurKennung(db, befehl.kennung);
      if (g.art !== "geraet") {
        u.ausgabe("Nur ein Gerät hat Passkeys, kein Agent.");
        return 1;
      }
      const n = await passkeysZuruecksetzen(db, g.id);
      u.ausgabe(`Passkeys von ${g.name} (${g.id}) zurückgesetzt (${n}). Es richtet beim nächsten Öffnen einen neuen ein.`);
      u.ausgabe("Laufende Sitzungen des Servers enden damit sofort (er prüft den Passkey bei jeder Anfrage).");
    } else if (befehl.art === "agent-anlegen") {
      const a = await agentAnlegen(db, befehl.name, befehl.rechte, jetzt);
      u.ausgabe(`Agent angelegt: ${a.name} (${a.id}), Rechte: ${a.rechte.join(", ")}.`);
      u.ausgabe("Dieses Token wird nur jetzt angezeigt und nicht gespeichert (nur sein Hash). Es gilt nur für /mcp:");
      u.ausgabe(a.token);
    } else {
      const g = await rechteSetzen(db, befehl.kennung, befehl.rechte);
      u.ausgabe(`Rechte von ${g.name} (${g.id}): ${g.rechte.length > 0 ? g.rechte.join(", ") : "keine"}.`);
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

/**
 * `passwort-setzen`: legt das Server-Passwort fest oder ersetzt es. Das Passwort steht
 * nirgends in der Ausgabe und kommt nie als Argument (Prozessliste) oder aus der Umgebung
 * (`docker inspect`): vom Terminal ohne Echo, bei einer Pipe aus stdin.
 */
export async function passwortBefehl(argumente: readonly string[], u: BefehlsUmgebung): Promise<number> {
  if (argumente.length > 0) {
    // Ein Argument ist fast sicher das Passwort selbst — das gehört nie in eine Befehlszeile.
    u.ausgabe("Das Passwort wird nicht als Argument genommen (es stünde in der Prozessliste und im Verlauf).");
    u.ausgabe(HILFE);
    return 2;
  }
  const db = await oeffnen(u, { name: "server_geheimnis" });
  if (typeof db === "number") return db;
  try {
    const passwort = await (u.passwortLesen ?? (() => passwortEinlesen(process.stdin, process.stdout)))();
    // Vorher fragen, nicht nachher: danach gibt es immer eines, und „ersetzt“ wäre dann immer wahr.
    const hatteEines = await passwortGesetzt(db);
    await passwortSetzen(db, passwort, (u.jetzt ?? (() => new Date()))());
    u.ausgabe(hatteEines ? "Server-Passwort gesetzt. Das frühere ist damit ersetzt." : "Server-Passwort gesetzt.");
    return 0;
  } catch (fehler) {
    if (fehler instanceof PasswortFehler) {
      u.ausgabe(fehler.message);
      return 1;
    }
    throw fehler;
  } finally {
    await db.schliessen();
  }
}
