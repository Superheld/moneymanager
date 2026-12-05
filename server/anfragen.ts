// Die Anfragen des Servers — Stufe 1 kennt genau eine: `/health`.
//
// Alles Weitere (die Leitung zu den Geräten, Anmeldung) ist Stufe 2 und steht bewusst
// noch nicht hier: ein Endpunkt, der halb gedacht ist, wird benutzt, bevor er bewacht ist.

import type { IncomingMessage, ServerResponse } from "node:http";
import { MIGRATIONS } from "../src/adapters/persistence/migrations";
import type { Datenbankzugang } from "../src/adapters/persistence/naht";
import { APP_VERSION } from "../src/version";

/** Was `/health` meldet. Keine Pfade, keine Zählungen aus dem Bestand: der Endpunkt ist offen für jeden, der den Port erreicht. */
export interface Gesundheit {
  ok: boolean;
  version: string;
  /** Der Stand des Schemas in der Datenbank. */
  migration: number;
  /** Der Stand, den dieser Code erwartet. Gleich heisst: die Kette ist durch. */
  erwartet: number;
}

export const ERWARTETE_MIGRATION = MIGRATIONS.reduce((hoechste, m) => Math.max(hoechste, m.version), 0);

export async function gesundheit(db: Datenbankzugang): Promise<Gesundheit> {
  const zeilen = await db.select<{ v: number }[]>("SELECT COALESCE(MAX(version), 0) AS v FROM _migration");
  const migration = zeilen[0]?.v ?? 0;
  return { ok: migration === ERWARTETE_MIGRATION, version: APP_VERSION, migration, erwartet: ERWARTETE_MIGRATION };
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

/** Der Handler für `node:http`. Eine Datenbank, die nicht antwortet, ist „nicht gesund" und kein Absturz. */
export function anfrageBehandeln(db: Datenbankzugang) {
  return async (anfrage: IncomingMessage, antwort: ServerResponse): Promise<void> => {
    const pfad = new URL(anfrage.url ?? "/", "http://lokal").pathname;
    if (pfad !== "/health") return senden(antwort, 404, { fehler: "unbekannt" });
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
