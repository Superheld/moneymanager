// Die Oberfläche: der Server liefert die gebaute App aus, damit ein Handy sie im Browser
// öffnet (das „Fenster“, Stufe 2b-2).
//
// **Nur statische Dateien aus EINEM Verzeichnis.** Der Server hat dafür keine Logik und
// kein Routing: eine Anfrage wird auf eine Datei unter der Wurzel abgebildet oder ist 404.
// Die App kennt keine Adressen (die Bereiche sind ein Zustand, kein Pfad, siehe
// `adapters/ui/CLAUDE.md`), also gibt es auch keinen Rückfall auf `index.html` für
// unbekannte Pfade — ein Rückfall würde jeden Tippfehler als „200 mit einer Seite“ melden
// und einem Prüfer vorgaukeln, es gäbe dort etwas.
//
// **Pfad-Ausbruch ist der Fehler, auf den es ankommt.** Der Pfad wird zweimal geprüft:
// lexikalisch (nach dem Auflösen von `..` muss er unter der Wurzel liegen) und nach dem
// Auflösen von Symlinks (`realpath`) noch einmal. Ein kodiertes `..` (`%2e%2e`) ist nach
// dem Dekodieren ein `..` und fällt in die erste Prüfung; ein Symlink im Verzeichnis, der
// hinausführt, in die zweite. Dazu: kein NUL, kein Rückwärtsstrich, und kein Pfadteil, der
// mit einem Punkt beginnt — ein Build-Verzeichnis hat keine Punktdateien, und eine, die
// sich dort einfindet (`.env`), soll nie ausgeliefert werden.
//
// **Die Köpfe** sind die der Tauri-App (CSP), mit einer Ausnahme: `connect-src 'self'`.
// Die App darf im Fenster nur zu dem Server sprechen, von dem sie kommt. Dieselbe
// Prüfung wie `absicherung.test.ts` für die App steht in `oberflaeche.test.ts`.

import type { IncomingMessage, ServerResponse } from "node:http";
import { realpathSync, statSync } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";

/**
 * Die CSP des Fensters: die der App (`src-tauri/tauri.conf.json`), nur ohne Tauri-IPC und
 * ohne die drei Adressen für den Server — `connect-src` ist `'self'`, sonst nichts.
 * `oberflaeche.test.ts` hält fest, dass beide sich nur in dieser einen Direktive
 * unterscheiden.
 */
export const FENSTER_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'none'";

const TYPEN: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
};

/** Was Vite mit Inhaltsprüfsumme benennt (`index-DkR3x9aB.js`): ändert sich der Inhalt, ändert sich der Name. */
const GEHASHT = /^\/assets\/.+-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/;

export interface Oberflaeche {
  /** Der aufgelöste Pfad der Wurzel (ohne Symlinks). */
  readonly wurzel: string;
}

/**
 * Öffnet das Verzeichnis. Scheitert laut, wenn es keines ist oder keine `index.html` trägt:
 * wer `MM_OBERFLAECHE` setzt, will die Oberfläche, und ein Server, der sie dann still nicht
 * ausliefert, meldet sich „gesund“ und zeigt dem Handy eine leere Seite.
 */
export function oberflaecheOeffnen(verzeichnis: string): Oberflaeche {
  let wurzel: string;
  try {
    wurzel = realpathSync(verzeichnis);
    if (!statSync(wurzel).isDirectory()) throw new Error("kein Verzeichnis");
    if (!statSync(resolve(wurzel, "index.html")).isFile()) throw new Error("keine index.html");
  } catch {
    // Der Pfad bleibt aus der Meldung: sie landet im Protokoll, und ein Pfad ist dort kein Gewinn.
    throw new Error("MM_OBERFLAECHE nennt kein Verzeichnis mit einer index.html.");
  }
  return { wurzel };
}

function koepfe(typ: string, cache: string, laenge: number): Record<string, string> {
  return {
    "content-type": typ,
    "content-length": String(laenge),
    "cache-control": cache,
    "content-security-policy": FENSTER_CSP,
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    // `frame-ancestors` in der CSP ist das Maß; ältere Browser kennen nur diesen.
    "x-frame-options": "DENY",
  };
}

function fehler(antwort: ServerResponse, status: number, text: string, kopfzeilen: Record<string, string> = {}): void {
  const koerper = JSON.stringify({ fehler: text });
  antwort.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": String(Buffer.byteLength(koerper)),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...kopfzeilen,
  });
  antwort.end(koerper);
}

/** Der Pfad der Anfrage, dekodiert; `null`, wenn er nicht infrage kommt. */
function pfadLesen(anfrage: IncomingMessage): string | null {
  // Nicht über `new URL`: ein Pfad, der mit `//` beginnt, wäre dort ein Rechnername.
  const roh = (anfrage.url ?? "/").split(/[?#]/, 1)[0] ?? "/";
  if (!roh.startsWith("/")) return null;
  let pfad: string;
  try {
    pfad = decodeURIComponent(roh);
  } catch {
    return null;
  }
  if (pfad.includes("\0") || pfad.includes("\\")) return null;
  if (pfad.split("/").some((teil) => teil.startsWith("."))) return null;
  return pfad === "/" ? "/index.html" : pfad;
}

/**
 * Beantwortet eine Anfrage mit einer Datei der Oberfläche. Nur `GET` und `HEAD`; alles
 * andere ist 405, was nicht darunter liegt 404 — dieselbe Antwort für „gibt es nicht“ und
 * „liegt ausserhalb“, damit sie nicht verrät, was es gäbe.
 */
export async function oberflaecheBehandeln(o: Oberflaeche, anfrage: IncomingMessage, antwort: ServerResponse): Promise<void> {
  if (anfrage.method !== "GET" && anfrage.method !== "HEAD") {
    return fehler(antwort, 405, "nur GET", { allow: "GET, HEAD" });
  }
  const pfad = pfadLesen(anfrage);
  if (pfad === null) return fehler(antwort, 404, "unbekannt");

  // Erste Prüfung: lexikalisch, nach dem Auflösen von `..`.
  const kandidat = resolve(o.wurzel, `.${pfad}`);
  if (!kandidat.startsWith(o.wurzel + sep)) return fehler(antwort, 404, "unbekannt");

  try {
    // Zweite Prüfung: nach dem Auflösen von Symlinks.
    const echt = await realpath(kandidat);
    if (!echt.startsWith(o.wurzel + sep)) return fehler(antwort, 404, "unbekannt");
    if (!(await stat(echt)).isFile()) return fehler(antwort, 404, "unbekannt");
    const inhalt = await readFile(echt);
    const typ = TYPEN[extname(echt).toLowerCase()] ?? "application/octet-stream";
    // Die Einstiegsseite nie zwischenspeichern: sie nennt die Dateinamen der aktuellen
    // Fassung, und eine alte nennt Dateien, die es nicht mehr gibt.
    const cache = pfad === "/index.html" ? "no-store" : GEHASHT.test(pfad) ? "public, max-age=31536000, immutable" : "no-cache";
    antwort.writeHead(200, koepfe(typ, cache, inhalt.length));
    antwort.end(anfrage.method === "HEAD" ? undefined : inhalt);
  } catch {
    // Gibt es nicht (ENOENT, ENOTDIR) oder ist nicht lesbar: dasselbe 404.
    fehler(antwort, 404, "unbekannt");
  }
}
