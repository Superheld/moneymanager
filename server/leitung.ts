// Die Leitung: `POST /api/anmelden` und `POST /api/aufruf/<name>`.
//
// **Aufrufe, kein SQL.** Über die Leitung gehen Use-Case-Aufrufe aus `adapters/dienste.ts`,
// nie Abfragen. Ein Gerät, das SQL schicken dürfte, läse alles, was im Bestand steht —
// auch das, was in Stufe 3 hineinkommt (PIN, Produktnummer). Ein Aufruf liefert, was ein
// Use-Case für die Oberfläche zusammenstellt, und jeder davon steht ausdrücklich in
// `ERLAUBT` (`src/adapters/leitung/aufrufe.ts`); was dort nicht steht, ist nicht erreichbar.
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
import { FachlicherFehler } from "../src/application/index";
import { istAusgeschlossen, istErlaubt } from "../src/adapters/leitung/aufrufe";
import { dekodieren, fehlerKodieren, kodieren, KodierungsFehler } from "../src/adapters/leitung/kodierung";
import { angenommeneVersionen, KOPF_LEITUNG, LEITUNG_VERSION } from "../src/adapters/leitung/version";
import type { Datenbankzugang } from "../src/adapters/persistence/naht";
import { anmelden, GeraeteFehler, pruefen, WARTEZEIT_MS } from "./geraete";

export interface LeitungOptionen {
  /** Die grösste Anfrage, die gelesen wird. */
  maxKoerper: number;
  /** Die Uhr; ein Test setzt sie. */
  jetzt: () => Date;
}

export const LEITUNG_VORGABEN: LeitungOptionen = {
  // Ein Import trägt tausende Zeilen als Argument; eine Grenze gibt es, damit ein Gerät
  // den Prozess nicht mit einer einzigen Anfrage in den Speicher drückt.
  maxKoerper: 16 * 1024 * 1024,
  jetzt: () => new Date(),
};

/** Anmelden trägt einen Namen, nicht mehr. */
const MAX_KOERPER_ANMELDEN = 4 * 1024;
const PRAEFIX_AUFRUF = "/api/aufruf/";

class ZuGross extends Error {}

function senden(
  antwort: ServerResponse,
  status: number,
  text: string,
  schliessen = false,
  kopfzeilen: Record<string, string> = {},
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

const sendenJson = (
  antwort: ServerResponse,
  status: number,
  koerper: unknown,
  schliessen = false,
  kopfzeilen: Record<string, string> = {},
) => senden(antwort, status, JSON.stringify(koerper), schliessen, kopfzeilen);

function koerperLesen(anfrage: IncomingMessage, max: number): Promise<string> {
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

function bearerToken(anfrage: IncomingMessage): string | null {
  const kopf = anfrage.headers.authorization;
  const treffer = /^Bearer ([A-Za-z0-9_-]{20,128})$/.exec(kopf ?? "");
  return treffer ? treffer[1]! : null;
}

/** `null`, wenn die Version stimmt; sonst ist die Antwort schon gesendet. */
function versionPruefen(anfrage: IncomingMessage, antwort: ServerResponse): boolean {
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

function jsonTyp(anfrage: IncomingMessage): boolean {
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
  try {
    name = (JSON.parse(text) as { geraetename?: unknown } | null)?.geraetename;
  } catch {
    return sendenJson(antwort, 400, { fehler: "kein gültiges JSON" });
  }
  try {
    const angemeldet = await anmelden(db, name, optionen.jetzt());
    // Der Name des Geräts darf ins Protokoll (er steht erst nach der Prüfung fest und ist
    // frei von Steuerzeichen), der Code und das Token nie.
    console.log(`Gerät "${String(name).trim()}" wartet auf Freigabe.`);
    sendenJson(antwort, 201, {
      token: angemeldet.token,
      freigabecode: angemeldet.freigabecode,
      wartezeitMinuten: WARTEZEIT_MS / 60000,
    });
  } catch (fehler) {
    if (fehler instanceof GeraeteFehler) {
      return sendenJson(antwort, fehler.art === "zuViele" ? 429 : 400, { fehler: fehler.message });
    }
    console.error("Anmeldung gescheitert:", fehler instanceof Error ? fehler.message : "unbekannt");
    sendenJson(antwort, 500, { fehler: "Interner Fehler" });
  }
}

async function aufrufBehandeln(
  db: Datenbankzugang,
  name: string,
  anfrage: IncomingMessage,
  antwort: ServerResponse,
  optionen: LeitungOptionen,
): Promise<void> {
  const token = bearerToken(anfrage);
  let geraet: string | null = null;
  try {
    geraet = token ? await pruefen(db, token, optionen.jetzt()) : null;
  } catch (fehler) {
    console.error("Prüfung des Geräts gescheitert:", fehler instanceof Error ? fehler.message : "unbekannt");
    return sendenJson(antwort, 500, { fehler: "Interner Fehler" }, true);
  }
  // Immer dieselbe Antwort: kein Token, falsches, wartendes, widerrufenes.
  if (!geraet) return sendenJson(antwort, 401, { fehler: "nicht angemeldet" }, true);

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
    const aufruf = Reflect.get(dienste, name);
    if (typeof aufruf !== "function") throw new Error(`Aufruf ${name} ist keine Funktion.`);
    const ergebnis = await Reflect.apply(aufruf, undefined, argumente);
    senden(antwort, 200, kodieren(ergebnis));
  } catch (fehler) {
    if (fehler instanceof FachlicherFehler) return senden(antwort, 422, `{"fehler":${fehlerKodieren(fehler)}}`);
    // Nur Art und Text, nie das Objekt: eine Fehlerinstanz kann Teile ihrer Ursache mitführen.
    console.error(`Aufruf ${name} gescheitert:`, fehler instanceof Error ? `${fehler.name}: ${fehler.message}` : "unbekannt");
    senden(antwort, 500, `{"fehler":${fehlerKodieren(fehler)}}`);
  }
}

/**
 * Behandelt Anfragen unter `/api/`. Gibt `false` zurück, wenn der Pfad nicht zur Leitung
 * gehört (der Aufrufer antwortet dann selbst); sonst ist die Antwort Sache dieser Funktion.
 */
export async function leitungBehandeln(
  db: Datenbankzugang,
  anfrage: IncomingMessage,
  antwort: ServerResponse,
  optionen: LeitungOptionen = LEITUNG_VORGABEN,
): Promise<boolean> {
  const pfad = new URL(anfrage.url ?? "/", "http://lokal").pathname;
  const istAnmelden = pfad === "/api/anmelden";
  const istAufruf = pfad.startsWith(PRAEFIX_AUFRUF) && pfad.length > PRAEFIX_AUFRUF.length;
  if (!istAnmelden && !istAufruf) return false;

  if (anfrage.method !== "POST") {
    sendenJson(antwort, 405, { fehler: "nur POST" }, true, { allow: "POST" });
    return true;
  }
  if (istAnmelden) {
    await anmeldenBehandeln(db, anfrage, antwort, optionen);
    return true;
  }
  let name: string;
  try {
    name = decodeURIComponent(pfad.slice(PRAEFIX_AUFRUF.length));
  } catch {
    sendenJson(antwort, 404, { fehler: "unbekannter Aufruf" }, true);
    return true;
  }
  await aufrufBehandeln(db, name, anfrage, antwort, optionen);
  return true;
}
