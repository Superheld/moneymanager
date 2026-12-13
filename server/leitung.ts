// Die Leitung: `POST /api/anmelden` und `POST /api/aufruf/<name>`.
//
// **Aufrufe, kein SQL.** Über die Leitung gehen Use-Case-Aufrufe aus `adapters/dienste.ts`,
// nie Abfragen. Ein Gerät, das SQL schicken dürfte, läse alles, was im Bestand steht —
// auch das, was in Stufe 3 hineinkommt (PIN, Produktnummer). Ein Aufruf liefert, was ein
// Use-Case für die Oberfläche zusammenstellt, und jeder davon steht ausdrücklich in
// `ERLAUBT` (`src/adapters/leitung/aufrufe.ts`); was dort nicht steht, ist nicht erreichbar.
//
// **Zwei Wege, sich auszuweisen, dasselbe Token.** Die Desktop-App schickt es im Kopf
// `Authorization: Bearer`. Ein Browser (das Fenster, Stufe 2b-2) bekommt es als Cookie,
// das er selbst mitschickt und dessen Wert kein Skript der Seite lesen kann (`HttpOnly`):
// der Körper der Anmeldung trägt es dann nicht. Beides wird gegen denselben Hash in
// `geraet` geprüft. **Was ein Gerät darf, hängt von den Rechten ab — ob es überhaupt
// durchkommt, vom Weg:** ein Fenster braucht zusätzlich eine Sitzung, die sein Passkey
// eröffnet hat (`tor.ts`: dort steht auch, warum sich das nicht umgehen lässt).
//
// **Reihenfolge der Prüfungen** (jede Zeile sagt weniger als die nächste): Methode, dann
// Anmeldung (401, ohne zu sagen, ob es das Gerät gibt), dann Version (426), Inhaltstyp
// (415), Aufruf (404/403), Körpergrösse (413), Kodierung (400). Wer nicht angemeldet ist,
// erfährt nichts über die Aufrufe, und sein Körper wird nicht einmal gelesen.
//
// **Fehler.** Ein Domänenfehler (`FachlicherFehler`) geht mit Code und Werten zurück (422)
// und kommt beim Client als derselbe Fehler an. Alles andere ist ein Fehler im Programm:
// nach aussen steht nur „Interner Fehler" (500); der Text bleibt im Protokoll, ohne
// Stacktrace — er kann Pfade tragen. Nie im Protokoll: Token, Freigabecode, Argumente.

import type { IncomingMessage, ServerResponse } from "node:http";
import * as dienste from "../src/adapters/dienste";
import { meldungZu } from "../src/adapters/aenderungen";
import { FachlicherFehler } from "../src/application/index";
import { istAusgeschlossen, istErlaubt } from "../src/adapters/leitung/aufrufe";
import { dekodieren, fehlerKodieren, kodieren, KodierungsFehler } from "../src/adapters/leitung/kodierung";
import { angenommeneVersionen, KOPF_LEITUNG, LEITUNG_VERSION } from "../src/adapters/leitung/version";
import type { Datenbankzugang } from "../src/adapters/persistence/naht";
import { anmelden, GeraeteFehler, WARTEZEIT_MS } from "./geraete";
import { mitLesezeit } from "./lesezeit";
import type { Ursprung } from "./passkey";
import { geschnitten } from "./schnitt";
import { altesSitzungsCookie, cookieSitzungLoeschen, sitzungsToken } from "./sitzung";
import { abweisung, geraetAusweisen, type Tor } from "./tor";

export interface LeitungOptionen {
  /** Die grösste Anfrage, die gelesen wird. */
  maxKoerper: number;
  /** Die Uhr; ein Test setzt sie. */
  jetzt: () => Date;
  /** Herkünfte ausser den der Tauri-App, die die Leitung aus einem Browser rufen dürfen (`MM_HERKUNFT`). */
  herkuenfte: readonly string[];
  /**
   * Der Name dieses Servers für WebAuthn (`MM_URSPRUNG`), oder `null`: dann gibt es keine
   * Passkeys, und ein Fenster-Gerät bleibt gesperrt (`tor.ts`).
   */
  ursprung: Ursprung | null;
  /**
   * Die Kennung dieses Bestands im Namen einer Exportdatei (der Dateiname der Datenbank).
   * Ohne sie heisst er `server`. Sie trennt Exporte zweier Server voneinander, wie die
   * Kennung in der App den Spielstand vom echten Bestand (`exportDateiname`).
   */
  exportKennung?: string;
  /**
   * Ab wann ein Aufruf mit Dauer und Grösse im Protokoll steht (`aufrufMessen`). Fehlt sie,
   * gelten `MESSSCHWELLE_VORGABE`; ein Test setzt beides auf 0.
   */
  messschwelle?: { ms: number; bytes: number };
  /** Jede Anfrage mit Pfad, Status und Dauer ins Protokoll (`MM_MESSEN=alle`, `anfrageBehandeln`). */
  messen?: boolean;
}

/**
 * Ein Aufruf steht im Protokoll, wenn er mindestens so lange braucht ODER so viel liefert.
 * Darunter nicht: jeder Bildschirm macht mehrere Aufrufe, und Docker rotiert sein Log nicht
 * von selbst. Beides zusammen findet die Aufrufe, die ein Gerät langsam machen: einen, der
 * lange rechnet, und einen, der viel schickt (das kostet Übertragung und Auspacken am Gerät,
 * nicht Zeit am Server).
 */
export const MESSSCHWELLE_VORGABE = { ms: 200, bytes: 256 * 1024 };

/**
 * Die Herkünfte der Desktop-App: `tauri://localhost` (macOS, Linux), `http://tauri.localhost`
 * und `https://tauri.localhost` (Windows, je nach Einstellung). Ein Webview ruft den Server
 * von dort aus, und ohne eine Freigabe verwirft der Browser die Antwort.
 */
export const TAURI_HERKUENFTE: readonly string[] = ["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"];

export const LEITUNG_VORGABEN: LeitungOptionen = {
  // Ein Import trägt tausende Zeilen als Argument; eine Grenze gibt es, damit ein Gerät
  // den Prozess nicht mit einer einzigen Anfrage in den Speicher drückt.
  maxKoerper: 16 * 1024 * 1024,
  jetzt: () => new Date(),
  herkuenfte: [],
  ursprung: null,
};

/** Anmelden trägt einen Namen, nicht mehr. */
const MAX_KOERPER_ANMELDEN = 4 * 1024;
const PRAEFIX_AUFRUF = "/api/aufruf/";

/**
 * Das Cookie des Fensters. `Path=/api`: es geht nur an die Leitung, nie an die Dateien der
 * Oberfläche. `HttpOnly`: kein Skript der Seite liest das Token, auch keines, das sich
 * durch eine Abhängigkeit einschleicht. `Secure`: nie über eine unverschlüsselte
 * Verbindung (Chrome und Firefox behandeln `localhost` und `127.0.0.1` dafür als sicher;
 * für Safari ist es nicht geprüft, dort hilft die Adresse über Tailscale mit Zertifikat). `SameSite=Strict`: eine fremde Seite löst keinen Aufruf
 * mit diesem Cookie aus. Es läuft nach einem Jahr ab; widerrufen wird am Server.
 */
export const COOKIE_GERAET = "mm_geraet";
const COOKIE_ATTRIBUTE = "HttpOnly; Secure; SameSite=Strict; Path=/api";
const COOKIE_LEBENSDAUER_S = 365 * 24 * 60 * 60;

export class ZuGross extends Error {}

/**
 * CORS nur für die Herkünfte der Tauri-App und die, die der Betreiber ausdrücklich nennt
 * (`MM_HERKUNFT`, etwa `http://localhost:1420` für `npm run tauri dev`). Alles andere
 * bekommt keinen CORS-Kopf, und der Browser verwirft die Antwort.
 *
 * **Warum das keine Sicherheitsgrenze ist:** CORS schützt den Nutzer eines Browsers vor
 * einer fremden Seite, die mit seinen Anmeldedaten ruft. Die Desktop-App schickt das Token
 * im Kopf `Authorization`, und das hat keine fremde Seite. Das Cookie des Fensters bleibt
 * ausserhalb: die Antworten tragen nie `access-control-allow-credentials`, ein Browser
 * schickt es einer fremden Herkunft also nicht mit, und `SameSite=Strict` hält es von
 * fremden Seiten ohnehin fern. Die Freigabe hält die Leitung deshalb nicht offener, als
 * sie ist; sie lässt nur die eigene App durch. Dass sie nicht schon in Stufe 2a stand, war richtig: ohne Client
 * gab es niemanden, der sie brauchte, und eine Freigabe lässt sich nachziehen.
 */
function herkunftFreigeben(anfrage: IncomingMessage, antwort: ServerResponse, optionen: LeitungOptionen): boolean {
  const herkunft = anfrage.headers.origin;
  if (typeof herkunft !== "string") return false;
  if (!TAURI_HERKUENFTE.includes(herkunft) && !optionen.herkuenfte.includes(herkunft)) return false;
  // Genau diese Herkunft, nie `*`: die Antwort hängt von ihr ab, also auch der Zwischenspeicher (`vary`).
  antwort.setHeader("access-control-allow-origin", herkunft);
  antwort.setHeader("vary", "Origin");
  return true;
}

function senden(
  antwort: ServerResponse,
  status: number,
  text: string,
  schliessen = false,
  kopfzeilen: Record<string, string | string[]> = {},
): void {
  antwort.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    // Wo der Körper ungelesen bleibt, soll die Verbindung nicht weiterbenutzt werden.
    ...(schliessen ? { connection: "close" } : {}),
    ...kopfzeilen,
  });
  antwort.end(text);
}

export const sendenJson = (
  antwort: ServerResponse,
  status: number,
  koerper: unknown,
  schliessen = false,
  kopfzeilen: Record<string, string | string[]> = {},
) => senden(antwort, status, JSON.stringify(koerper), schliessen, kopfzeilen);

export function koerperLesen(anfrage: IncomingMessage, max: number): Promise<string> {
  return new Promise((erfuellt, abgelehnt) => {
    const laenge = Number(anfrage.headers["content-length"]);
    if (Number.isFinite(laenge) && laenge > max) return abgelehnt(new ZuGross());
    const stuecke: Buffer[] = [];
    let summe = 0;
    anfrage.on("data", (stueck: Buffer) => {
      summe += stueck.length;
      if (summe > max) {
        // Weiterlesen hiesse, die Grenze nur zu behaupten. Zerstört wird die Verbindung hier
        // nicht: der Client soll das 413 noch lesen; die Antwort schliesst sie (`connection: close`).
        anfrage.pause();
        return abgelehnt(new ZuGross());
      }
      stuecke.push(stueck);
    });
    anfrage.on("end", () => erfuellt(Buffer.concat(stuecke).toString("utf8")));
    anfrage.on("error", abgelehnt);
    anfrage.on("close", () => abgelehnt(new Error("Verbindung abgebrochen.")));
  });
}

const cookieSetzen = (token: string) => `${COOKIE_GERAET}=${token}; ${COOKIE_ATTRIBUTE}; Max-Age=${COOKIE_LEBENSDAUER_S}`;
const cookieLoeschen = () => `${COOKIE_GERAET}=; ${COOKIE_ATTRIBUTE}; Max-Age=0`;

/** `null`, wenn die Version stimmt; sonst ist die Antwort schon gesendet. */
export function versionPruefen(anfrage: IncomingMessage, antwort: ServerResponse): boolean {
  const roh = anfrage.headers[KOPF_LEITUNG];
  const version = typeof roh === "string" && /^\d{1,6}$/.test(roh) ? Number(roh) : null;
  if (version !== null && angenommeneVersionen().includes(version)) return true;
  sendenJson(
    antwort,
    426,
    { fehler: "Version der Leitung", leitung: LEITUNG_VERSION, angenommen: angenommeneVersionen(), erhalten: version },
    true,
  );
  return false;
}

export function jsonTyp(anfrage: IncomingMessage): boolean {
  return /^application\/json\s*(;|$)/i.test(anfrage.headers["content-type"] ?? "");
}

async function anmeldenBehandeln(
  db: Datenbankzugang,
  anfrage: IncomingMessage,
  antwort: ServerResponse,
  optionen: LeitungOptionen,
): Promise<void> {
  if (!versionPruefen(anfrage, antwort)) return;
  if (!jsonTyp(anfrage)) return sendenJson(antwort, 415, { fehler: "nur application/json" }, true);
  let text: string;
  try {
    text = await koerperLesen(anfrage, MAX_KOERPER_ANMELDEN);
  } catch (fehler) {
    if (fehler instanceof ZuGross) return sendenJson(antwort, 413, { fehler: "zu gross" }, true);
    return sendenJson(antwort, 400, { fehler: "Anfrage nicht lesbar" }, true);
  }
  let name: unknown;
  let alsCookie = false;
  try {
    const roh = JSON.parse(text) as { geraetename?: unknown; cookie?: unknown } | null;
    name = roh?.geraetename;
    // Nur ein Browser verlangt das Cookie; die Desktop-App schickt das Feld nicht und
    // bekommt das Token im Körper, wie bisher.
    alsCookie = roh?.cookie === true;
  } catch {
    return sendenJson(antwort, 400, { fehler: "kein gültiges JSON" });
  }
  try {
    // Wie sich das Gerät anmeldet, hält der Server fest: ein Fenster (Cookie) ruft nie mit dem Token im Kopf (`tor.ts`).
    const angemeldet = await anmelden(db, name, optionen.jetzt(), alsCookie ? "fenster" : "app");
    // Der Name des Geräts darf ins Protokoll (er steht erst nach der Prüfung fest und ist
    // frei von Steuerzeichen), der Code und das Token nie.
    console.log(`Gerät "${String(name).trim()}" wartet auf Freigabe.`);
    // Im Cookie-Fall steht das Token nirgends im Körper: das Skript der Seite sieht nur
    // den Code, den es dem Betreiber zeigen muss.
    sendenJson(
      antwort,
      201,
      {
        ...(alsCookie ? {} : { token: angemeldet.token }),
        freigabecode: angemeldet.freigabecode,
        wartezeitMinuten: WARTEZEIT_MS / 60000,
      },
      false,
      alsCookie ? { "set-cookie": cookieSetzen(angemeldet.token) } : {},
    );
  } catch (fehler) {
    if (fehler instanceof GeraeteFehler) {
      return sendenJson(antwort, fehler.art === "zuViele" ? 429 : 400, { fehler: fehler.message });
    }
    console.error("Anmeldung gescheitert:", fehler instanceof Error ? fehler.message : "unbekannt");
    sendenJson(antwort, 500, { fehler: "Interner Fehler" });
  }
}

/**
 * `POST /api/abmelden`: löscht das Cookie dieses Browsers. Das Gerät bleibt freigegeben —
 * widerrufen kann der Betreiber am Server (`geraete widerrufen`) oder ein Verwaltungsgerät
 * (`verwaltung.ts`); ein Aufruf, den jedes Gerät machen dürfte und der Freigaben zurücknähme,
 * wäre ein Weg, jedes Gerät aus dem Server zu werfen.
 * Ohne Anmeldung, weil es nichts preisgibt und nichts verändert, was dem Server gehört.
 */
async function abmeldenBehandeln(anfrage: IncomingMessage, antwort: ServerResponse, tor: Tor): Promise<void> {
  if (!versionPruefen(anfrage, antwort)) return;
  if (!jsonTyp(anfrage)) return sendenJson(antwort, 415, { fehler: "nur application/json" }, true);
  try {
    await koerperLesen(anfrage, MAX_KOERPER_ANMELDEN);
  } catch {
    return sendenJson(antwort, 413, { fehler: "zu gross oder nicht lesbar" }, true);
  }
  // Auch die Sitzung (aus dem Kopf) geht: wer sich abmeldet, will nicht, dass sie noch eine Viertelstunde offen steht.
  const sitzung = sitzungsToken(anfrage);
  if (sitzung) tor.sitzungen.beenden(sitzung);
  sendenJson(antwort, 200, {}, false, {
    "set-cookie": [cookieLoeschen(), cookieSitzungLoeschen(tor.ursprung?.sicher ?? true)],
  });
}

async function aufrufBehandeln(
  db: Datenbankzugang,
  name: string,
  anfrage: IncomingMessage,
  antwort: ServerResponse,
  optionen: LeitungOptionen,
  tor: Tor,
): Promise<void> {
  let ausweis;
  try {
    ausweis = await geraetAusweisen(db, anfrage, tor, optionen.jetzt());
  } catch (fehler) {
    console.error("Prüfung des Geräts gescheitert:", fehler instanceof Error ? fehler.message : "unbekannt");
    return sendenJson(antwort, 500, { fehler: "Interner Fehler" }, true);
  }
  // Kein Token, falsches, wartendes, widerrufenes, ein Fenster mit Token im Kopf: dieselbe
  // Antwort. Ein Fenster ohne Sitzung bekommt `appGesperrt` — es WEISS ja, wer es ist.
  if (ausweis.art !== "ok") {
    const { status, koerper } = abweisung(ausweis);
    return sendenJson(antwort, status, koerper, true);
  }

  if (!versionPruefen(anfrage, antwort)) return;
  if (!jsonTyp(anfrage)) return sendenJson(antwort, 415, { fehler: "nur application/json" }, true);
  if (!istErlaubt(name)) {
    return istAusgeschlossen(name)
      ? sendenJson(antwort, 403, { fehler: "Aufruf gehört nicht zur Leitung" }, true)
      : sendenJson(antwort, 404, { fehler: "unbekannter Aufruf" }, true);
  }

  let text: string;
  try {
    text = await koerperLesen(anfrage, optionen.maxKoerper);
  } catch (fehler) {
    if (fehler instanceof ZuGross) return sendenJson(antwort, 413, { fehler: "zu gross" }, true);
    return sendenJson(antwort, 400, { fehler: "Anfrage nicht lesbar" }, true);
  }

  let argumente: unknown;
  try {
    argumente = dekodieren(text);
  } catch (fehler) {
    return sendenJson(antwort, 400, { fehler: fehler instanceof KodierungsFehler ? fehler.message : "ungültig" });
  }
  if (!Array.isArray(argumente)) return sendenJson(antwort, 400, { fehler: "Argumente müssen eine Liste sein" });

  try {
    // `ERLAUBT` ist geprüft (`aufrufe.test.ts`) gegen die Exporte; `Reflect.get` statt eines
    // Typs, weil der Name erst zur Laufzeit feststeht.
    // Die Bankzugänge schneidet der Server selbst zu (`schnitt.ts`): kein Ausweis hinaus oder
    // herein, und eine gelöschte PIN mit dem Zugang.
    const aufruf = geschnitten(db, name) ?? Reflect.get(dienste, name);
    if (typeof aufruf !== "function") throw new Error(`Aufruf ${name} ist keine Funktion.`);
    const start = performance.now();
    // Das Versprechen selbst wird gebraucht, nicht nur sein Wert: an ihm hängt die
    // Änderungsmeldung des Aufrufs (`adapters/aenderungen.ts`). Zwei Geräte, die
    // gleichzeitig schreiben, haben je ihr eigenes — ihre Meldungen mischen sich nicht.
    let versprechen: unknown;
    const { ergebnis, lesenMs } = await mitLesezeit(async () => {
      versprechen = Reflect.apply(aufruf, undefined, argumente);
      return (await versprechen) as unknown;
    });
    // Seit Leitung 11 ein Umschlag: das Ergebnis und, bei einem Schreibaufruf, was er
    // geändert hat. Das Fenster bekommt die Meldung damit auf demselben Weg wie die App
    // lokal, ohne dass sich der Rückgabewert eines Schreibaufrufs ändert.
    const aenderung = (await meldungZu(name, versprechen)) ?? null;
    const gerechnet = performance.now();
    const text = kodieren({ ergebnis, aenderung });
    const kodiert = performance.now();
    senden(antwort, 200, text);
    aufrufMessen(name, { rechnenMs: gerechnet - start, lesenMs, kodierenMs: kodiert - gerechnet, bytes: Buffer.byteLength(text) }, optionen.messschwelle ?? MESSSCHWELLE_VORGABE);
  } catch (fehler) {
    if (fehler instanceof FachlicherFehler) return senden(antwort, 422, `{"fehler":${fehlerKodieren(fehler)}}`);
    // Nur Art und Text, nie das Objekt: eine Fehlerinstanz kann Teile ihrer Ursache mitführen.
    console.error(`Aufruf ${name} gescheitert:`, fehler instanceof Error ? `${fehler.name}: ${fehler.message}` : "unbekannt");
    senden(antwort, 500, `{"fehler":${fehlerKodieren(fehler)}}`);
  }
}

/**
 * Eine Zeile je teurem Aufruf: Name, Zeit im Use-Case und wie viel davon in der Datenbank
 * gelesen wurde (`lesezeit.ts`), Zeit für die Kodierung, Grösse der Antwort. Nie Argumente
 * oder Inhalt (sie tragen Werte aus dem Bestand); der Name ist ein Export von `dienste` aus
 * `ERLAUBT`, kein Text des Aufrufers. Gelesen mit
 * `sudo docker compose -f /opt/moneymanager/compose.yaml logs | grep Aufruf`.
 */
function aufrufMessen(
  name: string,
  m: { rechnenMs: number; lesenMs: number; kodierenMs: number; bytes: number },
  schwelle: { ms: number; bytes: number },
): void {
  if (m.rechnenMs + m.kodierenMs < schwelle.ms && m.bytes < schwelle.bytes) return;
  console.log(
    `Aufruf ${name}: ${Math.round(m.rechnenMs)} ms gerechnet, davon ${Math.round(m.lesenMs)} ms gelesen, ${Math.round(m.kodierenMs)} ms kodiert, ${Math.round(m.bytes / 1024)} kB`,
  );
}

/**
 * Behandelt Anfragen unter `/api/`. Gibt `false` zurück, wenn der Pfad nicht zur Leitung
 * gehört (der Aufrufer antwortet dann selbst); sonst ist die Antwort Sache dieser Funktion.
 */
export async function leitungBehandeln(
  db: Datenbankzugang,
  anfrage: IncomingMessage,
  antwort: ServerResponse,
  optionen: LeitungOptionen,
  tor: Tor,
): Promise<boolean> {
  const pfad = new URL(anfrage.url ?? "/", "http://lokal").pathname;
  const istAnmelden = pfad === "/api/anmelden";
  const istAbmelden = pfad === "/api/abmelden";
  const istAufruf = pfad.startsWith(PRAEFIX_AUFRUF) && pfad.length > PRAEFIX_AUFRUF.length;
  const istApi = pfad.startsWith("/api/");
  if (!istApi) return false;

  const freigegeben = herkunftFreigeben(anfrage, antwort, optionen);
  // Das Sitzungs-Cookie von früher gilt nicht mehr (die Sitzung lebt im Speicher der Seite).
  // Es liegt sonst bis zu zwölf Stunden im Browser; der Server räumt es beim nächsten Kontakt
  // ab. Gesetzt wird es hier für alle Wege unter `/api/`; Antworten, die selbst `set-cookie`
  // tragen (Anmelden, Abmelden), ersetzen es, Abmelden löscht es ohnehin mit.
  if (altesSitzungsCookie(anfrage)) antwort.setHeader("set-cookie", cookieSitzungLoeschen(tor.ursprung?.sicher ?? true));
  if (anfrage.method === "OPTIONS") {
    // Die Vorabfrage des Browsers: sie trägt weder Token noch Körper und verrät nichts. Eine
    // fremde Herkunft bekommt dieselbe leere Antwort, nur ohne die Köpfe, die sie bräuchte.
    if (freigegeben) {
      antwort.setHeader("access-control-allow-methods", "POST");
      antwort.setHeader("access-control-allow-headers", `authorization, content-type, ${KOPF_LEITUNG}`);
      antwort.setHeader("access-control-max-age", "600");
    }
    antwort.writeHead(204, { "cache-control": "no-store" });
    antwort.end();
    return true;
  }
  if (!istAnmelden && !istAbmelden && !istAufruf) return false;

  if (anfrage.method !== "POST") {
    sendenJson(antwort, 405, { fehler: "nur POST" }, true, { allow: "POST" });
    return true;
  }
  if (istAnmelden) {
    await anmeldenBehandeln(db, anfrage, antwort, optionen);
    return true;
  }
  if (istAbmelden) {
    await abmeldenBehandeln(anfrage, antwort, tor);
    return true;
  }
  let name: string;
  try {
    name = decodeURIComponent(pfad.slice(PRAEFIX_AUFRUF.length));
  } catch {
    sendenJson(antwort, 404, { fehler: "unbekannter Aufruf" }, true);
    return true;
  }
  await aufrufBehandeln(db, name, anfrage, antwort, optionen, tor);
  return true;
}
