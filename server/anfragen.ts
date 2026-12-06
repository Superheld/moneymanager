// Die Anfragen des Servers: `/health` (offen, ohne Zahlen aus dem Bestand), alles unter
// `/api/` (die Leitung, siehe `leitung.ts` — angemeldet, ausser dem Anmelden selbst), `/mcp`
// (der Eingang für Agenten, `mcp/eingang.ts`) und,
// wenn der Betreiber sie nennt, die Dateien der Oberfläche (`oberflaeche.ts`).

import type { IncomingMessage, ServerResponse } from "node:http";
import { MIGRATIONS } from "../src/adapters/persistence/migrations";
import type { Datenbankzugang } from "../src/adapters/persistence/naht";
import { APP_VERSION } from "../src/version";
import { LEITUNG_VERSION } from "../src/adapters/leitung/version";
import { leitungBehandeln, LEITUNG_VORGABEN, type LeitungOptionen } from "./leitung";
import { mcpBehandeln } from "./mcp/eingang";
import { oberflaecheBehandeln, type Oberflaeche } from "./oberflaeche";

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
 * alles ausser `/health` und `/api/` ist dann 404, wie bisher.
 */
export function anfrageBehandeln(db: Datenbankzugang, leitung: LeitungOptionen = LEITUNG_VORGABEN, oberflaeche?: Oberflaeche) {
  return async (anfrage: IncomingMessage, antwort: ServerResponse): Promise<void> => {
    if (await leitungBehandeln(db, anfrage, antwort, leitung)) return;
    // Der Eingang für Agenten: eigenes Token, eigene Prüfung (`mcp/eingang.ts`).
    if (await mcpBehandeln(db, anfrage, antwort, { jetzt: leitung.jetzt })) return;
    const pfad = new URL(anfrage.url ?? "/", "http://lokal").pathname;
    if (pfad !== "/health") {
      if (oberflaeche) return oberflaecheBehandeln(oberflaeche, anfrage, antwort);
      return senden(antwort, 404, { fehler: "unbekannt" });
    }
    if (anfrage.method !== "GET" && anfrage.method !== "HEAD") {
      return senden(antwort, 405, { fehler: "nur GET" }, { allow: "GET, HEAD" });
    }
    try {
      const befund = await gesundheit(db);
      senden(antwort, befund.ok ? 200 : 503, befund);
    } catch (fehler) {
      // Die Meldung von SQLite bleibt im Log; nach aussen steht nur, DASS etwas fehlt.
      console.error("Gesundheitsprüfung gescheitert:", fehler instanceof Error ? fehler.message : fehler);
      senden(antwort, 503, { ok: false, fehler: "Datenbank nicht erreichbar" });
    }
  };
}
