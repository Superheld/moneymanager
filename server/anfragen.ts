// Die Anfragen des Servers, an ZWEI Lauschern (`start.ts`):
//
// - der App-Lauscher (`anfrageBehandeln`): `/health` (offen, ohne Zahlen aus dem Bestand),
//   alles unter `/api/` (die Leitung, siehe `leitung.ts` — angemeldet, ausser dem Anmelden
//   selbst; dazu `/api/verwaltung/*`, siehe `verwaltung.ts`, `/api/abruf/*` (die Abrufaufträge,
//   `abruf.ts`) und `/api/passkey/*`, siehe
//   `passkeyEndpunkte.ts`; ein Fenster kommt nur mit Passkey-Sitzung durch, `tor.ts`) und, wenn der Betreiber sie nennt, die Dateien der Oberfläche (`oberflaeche.ts`).
//   `/mcp` gibt es hier NICHT: dieser Port geht über `tailscale serve` ins Tailnet.
// - der MCP-Lauscher (`mcpAnfrageBehandeln`): `/mcp` (der Eingang für Agenten,
//   `mcp/eingang.ts`) und `/health`, sonst nichts. Er hängt nur an dieser Maschine.

import type { IncomingMessage, ServerResponse } from "node:http";
import { MIGRATIONS } from "../src/adapters/persistence/migrations";
import type { Datenbankzugang } from "../src/adapters/persistence/naht";
import { APP_VERSION } from "../src/version";
import { LEITUNG_VERSION } from "../src/adapters/leitung/version";
import { abrufBehandeln, type AbrufEinrichtung } from "./abruf";
import { leitungBehandeln, LEITUNG_VORGABEN, type LeitungOptionen } from "./leitung";
import { mcpBehandeln } from "./mcp/eingang";
import { oberflaecheBehandeln, type Oberflaeche } from "./oberflaeche";
import { passkeyBehandeln } from "./passkeyEndpunkte";
import { neuesTor } from "./tor";
import { neueSperren, verwaltungBehandeln } from "./verwaltung";

/** Was `/health` meldet. Keine Pfade, keine Zählungen aus dem Bestand: der Endpunkt ist offen für jeden, der den Port erreicht. */
export interface Gesundheit {
  ok: boolean;
  version: string;
  /** Die Version der Leitung (`LEITUNG_VERSION`): was ein Gerät wissen muss, bevor es etwas aufruft. */
  leitung: number;
  /** Der Stand des Schemas in der Datenbank. */
  migration: number;
  /** Der Stand, den dieser Code erwartet. Gleich heisst: die Kette ist durch. */
  erwartet: number;
  /**
   * Ob für den heutigen Tag eine Sicherung vorliegt — ja oder nein, kein Pfad, kein Name.
   * Eine fehlende Sicherung macht den Server nicht „ungesund": der Dienst läuft, und ein
   * Neustart durch den HEALTHCHECK wäre die falsche Antwort auf eine Sicherung, die nicht klappt.
   */
  sicherungHeute?: boolean;
}

/** Was `/health` über die Sicherung wissen will. */
export interface SicherungsAuskunft {
  heuteGesichert(): Promise<boolean>;
}

export const ERWARTETE_MIGRATION = MIGRATIONS.reduce((hoechste, m) => Math.max(hoechste, m.version), 0);

export async function gesundheit(db: Datenbankzugang): Promise<Gesundheit> {
  const zeilen = await db.select<{ v: number }[]>("SELECT COALESCE(MAX(version), 0) AS v FROM _migration");
  const migration = zeilen[0]?.v ?? 0;
  return { ok: migration === ERWARTETE_MIGRATION, version: APP_VERSION, leitung: LEITUNG_VERSION, migration, erwartet: ERWARTETE_MIGRATION };
}

function senden(antwort: ServerResponse, status: number, koerper: unknown, kopfzeilen: Record<string, string> = {}): void {
  antwort.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    // Ein Zwischenspeicher darf einen Gesundheitsbefund nie wiederholen.
    "cache-control": "no-store",
    ...kopfzeilen,
  });
  antwort.end(JSON.stringify(koerper));
}

/**
 * Der Handler für `node:http`. Eine Datenbank, die nicht antwortet, ist „nicht gesund" und kein Absturz.
 *
 * Ohne `oberflaeche` liefert der Server keine Dateien aus (`MM_OBERFLAECHE` nicht gesetzt):
 * alles ausser `/health` und `/api/` ist dann 404 — auch `/mcp`, das hat einen eigenen Lauscher.
 */
export function anfrageBehandeln(
  db: Datenbankzugang,
  leitung: LeitungOptionen = LEITUNG_VORGABEN,
  oberflaeche?: Oberflaeche,
  sicherung?: SicherungsAuskunft,
  abruf?: AbrufEinrichtung,
) {
  // Die Zähler der Fehlversuche leben so lang wie dieser Handler, also wie der Server.
  const sperren = neueSperren();
  // Das Tor (Sitzungen, Herausforderungen) lebt ebenso lang wie der Server: ein Neustart beendet alle Sitzungen.
  const tor = neuesTor(leitung.ursprung);
  return async (anfrage: IncomingMessage, antwort: ServerResponse): Promise<void> => {
    if (leitung.messen) anfrageMessen(anfrage, antwort);
    if (await leitungBehandeln(db, anfrage, antwort, leitung, tor)) return;
    // Die Verwaltung hängt an `/api/` und hat CORS und Vorabfrage von der Leitung geerbt.
    if (await verwaltungBehandeln(db, anfrage, antwort, leitung, sperren, tor, abruf)) return;
    // Die Abrufaufträge ebenso (`abruf.ts`): dasselbe Tor, jedes entsperrte Gerät.
    if (abruf && (await abrufBehandeln(db, anfrage, antwort, leitung, tor, abruf))) return;
    // Der Passkey ebenso: er steht VOR dem Tor (er öffnet es), prüft aber selbst das Geräte-Cookie.
    if (await passkeyBehandeln(db, anfrage, antwort, leitung, tor)) return;
    const pfad = new URL(anfrage.url ?? "/", "http://lokal").pathname;
    if (pfad !== "/health") {
      if (oberflaeche) return oberflaecheBehandeln(oberflaeche, anfrage, antwort);
      return senden(antwort, 404, { fehler: "unbekannt" });
    }
    return gesundheitBeantworten(db, anfrage, antwort, sicherung);
  };
}

/**
 * Eine Zeile je Anfrage, wenn sie fertig ist: Methode, Pfad (ohne Abfrage), Status, Dauer vom
 * Eintreffen bis zum letzten Byte. Der Pfad nennt nur einen Aufruf oder eine Datei der
 * Oberfläche, nie einen Wert; Köpfe (Token, Cookie, Sitzung) stehen nie darin. Mit den
 * Zeitstempeln von Docker (`logs -t`) zeigt das, wie viele Anfragen ein Klick auslöst und ob
 * sie nacheinander warten.
 */
function anfrageMessen(anfrage: IncomingMessage, antwort: ServerResponse): void {
  const start = performance.now();
  const pfad = new URL(anfrage.url ?? "/", "http://lokal").pathname;
  antwort.on("finish", () => {
    console.log(`Anfrage ${anfrage.method ?? "?"} ${pfad}: ${antwort.statusCode}, ${Math.round(performance.now() - start)} ms`);
  });
}

async function gesundheitBeantworten(
  db: Datenbankzugang,
  anfrage: IncomingMessage,
  antwort: ServerResponse,
  sicherung?: SicherungsAuskunft,
): Promise<void> {
  if (anfrage.method !== "GET" && anfrage.method !== "HEAD") {
    return senden(antwort, 405, { fehler: "nur GET" }, { allow: "GET, HEAD" });
  }
  try {
    const befund = await gesundheit(db);
    if (sicherung) befund.sicherungHeute = await sicherung.heuteGesichert();
    senden(antwort, befund.ok ? 200 : 503, befund);
  } catch (fehler) {
    // Die Meldung von SQLite bleibt im Log; nach aussen steht nur, DASS etwas fehlt.
    console.error("Gesundheitsprüfung gescheitert:", fehler instanceof Error ? fehler.message : fehler);
    senden(antwort, 503, { ok: false, fehler: "Datenbank nicht erreichbar" });
  }
}

/**
 * Der Handler des MCP-Lauschers: `/mcp` und `/health`, alles andere 404 — auch `/api/` und
 * die Oberfläche. Der Lauscher ist nur für den Agenten auf diesem Rechner da und soll nichts
 * beantworten, was zur App gehört.
 */
export function mcpAnfrageBehandeln(db: Datenbankzugang, optionen: { jetzt: () => Date }, sicherung?: SicherungsAuskunft) {
  return async (anfrage: IncomingMessage, antwort: ServerResponse): Promise<void> => {
    if (await mcpBehandeln(db, anfrage, antwort, optionen)) return;
    const pfad = new URL(anfrage.url ?? "/", "http://lokal").pathname;
    if (pfad === "/health") return gesundheitBeantworten(db, anfrage, antwort, sicherung);
    return senden(antwort, 404, { fehler: "unbekannt" });
  };
}
