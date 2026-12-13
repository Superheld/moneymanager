// Der Client der Leitung: ein Aufruf, die Anmeldung, die Antwort zurück in dieselben Werte.
//
// **Er fällt nie still auf lokal zurück.** Zwei Bestände, die abwechselnd antworten, wären
// zwei Wahrheiten: was eben noch auf dem Server stand, fehlte beim nächsten Aufruf, weil
// der Server gerade nicht antwortete und die App stattdessen ihre eigene Datei las. Jeder
// Fehler hier ist deshalb ein Fehler, den die Oberfläche zeigt (`LeitungFehler`), und die
// Entscheidung „doch lokal" trifft der Nutzer mit einem Knopf, nicht dieser Code.
//
// **Ein `FachlicherFehler` bleibt einer.** Status 422 trägt Code und Werte, der Client
// wirft denselben Fehler wie ein lokaler Aufruf, und die Oberfläche übersetzt ihn über
// den Code wie bisher.
//
// Die Datei kennt weder Tauri noch React: Adresse und Token kommen herein, `fetch` lässt
// sich ersetzen. Ein Fenster im Browser (Handy) benutzt sie mit `cookie: true`: dann gibt
// es kein Token in JavaScript, der Browser schickt das Cookie des Servers selbst mit.

import type { Aenderungsmeldung } from "../../application";
import { dekodieren, kodieren } from "./kodierung";
import { sitzungsKopf, sitzungVergessen } from "./sitzungsspeicher";
import { KOPF_LEITUNG, LEITUNG_VERSION } from "./version";

/** Was schiefgehen kann, ohne dass der Use-Case etwas dafür kann. */
export type LeitungFehlerArt =
  /** Kein Token, ein falsches, ein wartendes oder ein widerrufenes Gerät — der Server sagt es nicht genauer. */
  | "nichtAngemeldet"
  /** Der Server versteht die Version dieser App nicht mehr: die App ist zu alt. */
  | "appZuAlt"
  /** Der Server ist älter als diese App. */
  | "serverZuAlt"
  /** Keine Antwort: Server aus, Tailscale getrennt, falsche Adresse, Zeit abgelaufen. */
  | "netz"
  /**
   * Nur im Fenster: das Gerät ist angemeldet, aber nicht entsperrt (kein Passkey bestätigt,
   * oder die Sitzung ist abgelaufen). Anders als `nichtAngemeldet`: der Server kennt das
   * Gerät, es muss sich nur ausweisen (`server/tor.ts`).
   */
  | "appGesperrt"
  /** Der Server hat einen Fehler im Programm gemeldet (500). */
  | "server"
  /** Die Antwort ist nicht, was die Leitung sendet (falscher Server, kaputte Kodierung). */
  | "antwort"
  /** Zu viele Geräte warten schon. */
  | "zuViele"
  /** Die Anmeldung wurde abgelehnt (Name leer oder unzulässig). */
  | "abgelehnt"
  /** Der Server kennt den Aufruf nicht oder gibt ihn nicht her. */
  | "aufrufUnbekannt";

export class LeitungFehler extends Error {
  constructor(
    public readonly art: LeitungFehlerArt,
    /** Der Status der Antwort, falls es eine gab. */
    public readonly status?: number,
  ) {
    // Ein fester Text je Art: nichts aus der Antwort wird übernommen, es könnte ein Wert
    // aus dem Bestand darin stehen.
    super(`Leitung: ${art}`);
    this.name = "LeitungFehler";
  }
}

export interface Verbindung {
  /** Ursprung des Servers, ohne Pfad (`adresseTesten` in der Anwendung liefert ihn). */
  readonly adresse: string;
  /** Das Token des Geräts; fehlt beim Anmelden und im Fenster. */
  readonly token?: string;
  /**
   * Das Fenster im Browser: die Anmeldung steht in einem Cookie des Servers, das der Browser
   * selbst mitschickt und das kein Skript lesen kann (`HttpOnly`). Gilt nur für denselben
   * Ursprung (`credentials: "same-origin"`); die Adresse ist dort der eigene Ursprung.
   */
  readonly cookie?: boolean;
  /** Ersetzbar für Tests; sonst das globale `fetch`. */
  readonly fetch?: typeof fetch;
  /** Wie lange eine Antwort dauern darf. */
  readonly zeitlimitMs?: number;
}

/** Ein Import trägt tausende Zeilen; eine Minute ist lang genug, ohne ewig zu warten. */
const ZEITLIMIT_MS = 60_000;

export async function senden(
  verbindung: Verbindung,
  pfad: string,
  koerper: string,
  kopfzeilen: Record<string, string>,
): Promise<{ status: number; text: string }> {
  const holen = verbindung.fetch ?? globalThis.fetch;
  const abbruch = new AbortController();
  const uhr = setTimeout(() => abbruch.abort(), verbindung.zeitlimitMs ?? ZEITLIMIT_MS);
  try {
    const antwort = await holen(`${verbindung.adresse}${pfad}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [KOPF_LEITUNG]: String(LEITUNG_VERSION),
        // Nur das Fenster hat eine Sitzung, und sie steht nur im Speicher dieser Seite. Hier, an der
        // einen Stelle, die jede Anfrage des Fensters nimmt (Aufrufe, Verwaltung, Passkey, Abmelden),
        // damit kein Weg sie vergisst.
        ...(verbindung.cookie ? sitzungsKopf() : {}),
        ...kopfzeilen,
      },
      body: koerper,
      signal: abbruch.signal,
      // Die Desktop-App schickt weder Cookies noch gespeicherte Anmeldedaten: ihre Anmeldung
      // ist das Token. Das Fenster schickt das Cookie des eigenen Servers und nur das.
      credentials: verbindung.cookie ? "same-origin" : "omit",
    });
    return { status: antwort.status, text: await antwort.text() };
  } catch {
    // Der Grund (DNS, Zertifikat, Abbruch) bleibt aussen vor: die Oberfläche kann ohnehin
    // nur „nicht erreichbar" sagen, und eine Meldung des Browsers trägt die Adresse.
    throw new LeitungFehler("netz");
  } finally {
    clearTimeout(uhr);
  }
}

/**
 * Der Fehler zu einer 401: der Server sagt `appGesperrt`, wenn er das Fenster kennt und nur
 * die Sitzung fehlt; alles andere ist dieselbe Antwort für jedes unbekannte Token.
 */
export function fehlerBei401(text: string): LeitungFehler {
  try {
    if ((JSON.parse(text) as { fehler?: unknown } | null)?.fehler === "appGesperrt") {
      // Der Server kennt die Sitzung nicht mehr (abgelaufen, zurückgesetzt): das Token taugt zu nichts.
      sitzungVergessen();
      return new LeitungFehler("appGesperrt", 401);
    }
  } catch {
    // fällt durch
  }
  return new LeitungFehler("nichtAngemeldet", 401);
}

/** Der Körper eines 426: wer ist zu alt? */
export function versionsfehler(text: string): LeitungFehler {
  try {
    const k = JSON.parse(text) as { leitung?: unknown; angenommen?: unknown; erhalten?: unknown };
    // Die Version, die der Server von uns gesehen hat: dieselbe wie unsere, ausser ein
    // Zwischenglied hat den Kopf verändert — dann ist sie die Wahrheit für den Vergleich.
    const meine = typeof k.erhalten === "number" ? k.erhalten : LEITUNG_VERSION;
    const angenommen = Array.isArray(k.angenommen) ? k.angenommen.filter((v): v is number => typeof v === "number") : [];
    if (angenommen.length > 0 && meine < Math.min(...angenommen)) return new LeitungFehler("appZuAlt", 426);
    if (typeof k.leitung === "number" && meine > k.leitung) return new LeitungFehler("serverZuAlt", 426);
  } catch {
    // fällt durch
  }
  return new LeitungFehler("antwort", 426);
}

/**
 * Ruft `name` aus `dienste` auf dem Server auf und liefert das Ergebnis, wie ein lokaler
 * Aufruf es geliefert hätte.
 */
export async function aufrufen(verbindung: Verbindung, name: string, argumente: readonly unknown[]): Promise<unknown> {
  return (await aufrufenMitMeldung(verbindung, name, argumente)).ergebnis;
}

/** Was ein Aufruf über die Leitung zurückbringt (seit Leitung 11). */
export interface Aufrufantwort {
  readonly ergebnis: unknown;
  /** Was ein Schreibaufruf geändert hat (`application/aenderungsmeldung.ts`); `null` bei einem lesenden. */
  readonly aenderung: Aenderungsmeldung | null;
}

/**
 * Wie `aufrufen`, samt der Änderungsmeldung, die der Server dem Ergebnis beilegt — die Tür
 * verteilt sie an die Oberfläche wie eine lokale (`weiche.ts`).
 */
export async function aufrufenMitMeldung(verbindung: Verbindung, name: string, argumente: readonly unknown[]): Promise<Aufrufantwort> {
  if (!verbindung.token && !verbindung.cookie) throw new LeitungFehler("nichtAngemeldet");
  let koerper: string;
  try {
    koerper = kodieren([...argumente]);
  } catch {
    // Etwas, das nicht über eine Leitung geht (eine Funktion als Argument): ein Fehler im
    // Aufrufer, nicht des Netzes.
    throw new LeitungFehler("antwort");
  }
  const { status, text } = await senden(
    verbindung,
    `/api/aufruf/${encodeURIComponent(name)}`,
    koerper,
    verbindung.token ? { authorization: `Bearer ${verbindung.token}` } : {},
  );
  const umschlag = antwortAuswerten(status, text) as Partial<Aufrufantwort> | null;
  // Ein Umschlag ohne beide Felder kommt nicht von dieser Leitung (oder von einer älteren —
  // die hätte die Version schon abgewiesen).
  if (!umschlag || typeof umschlag !== "object" || !("ergebnis" in umschlag) || !("aenderung" in umschlag)) {
    throw new LeitungFehler("antwort", status);
  }
  const aenderung = umschlag.aenderung;
  if (aenderung !== null && (typeof aenderung !== "object" || !Array.isArray(aenderung.bereiche))) {
    throw new LeitungFehler("antwort", status);
  }
  return { ergebnis: umschlag.ergebnis, aenderung: aenderung ?? null };
}

/**
 * Was eine Antwort der Leitung ergibt: das dekodierte Ergebnis oder der Fehler dazu. Die
 * Aufrufe und die Abrufaufträge (`abrufclient.ts`) sprechen dieselbe Kodierung und
 * dieselben Statuswerte und teilen sich deshalb diese eine Zuordnung.
 */
export function antwortAuswerten(status: number, text: string): unknown {
  switch (status) {
    case 200:
      try {
        return dekodieren(text);
      } catch {
        throw new LeitungFehler("antwort", status);
      }
    case 422: {
      let fehler: unknown;
      try {
        fehler = (dekodieren(text) as { fehler?: unknown } | null)?.fehler;
      } catch {
        throw new LeitungFehler("antwort", status);
      }
      if (fehler instanceof Error) throw fehler;
      throw new LeitungFehler("antwort", status);
    }
    case 401:
      throw fehlerBei401(text);
    case 426:
      throw versionsfehler(text);
    case 403:
    case 404:
      throw new LeitungFehler("aufrufUnbekannt", status);
    case 500:
      throw new LeitungFehler("server", status);
    default:
      throw new LeitungFehler("antwort", status);
  }
}

export interface Anmeldung {
  /** Das Token; im Fenster (`cookie`) gibt es keines: der Server legt es in ein Cookie, nicht in die Antwort. */
  readonly token: string | null;
  readonly freigabecode: string;
  readonly wartezeitMinuten: number;
}

/**
 * Meldet dieses Gerät an. Es wartet danach auf die Freigabe am Server. Mit `verbindung.cookie`
 * (Fenster) bittet es um das Cookie und bekommt nur den Code zurück.
 */
export async function anmelden(verbindung: Verbindung, geraetename: string): Promise<Anmeldung> {
  const { status, text } = await senden(
    verbindung,
    "/api/anmelden",
    JSON.stringify({ geraetename, ...(verbindung.cookie ? { cookie: true } : {}) }),
    {},
  );
  if (status === 429) throw new LeitungFehler("zuViele", status);
  if (status === 400) throw new LeitungFehler("abgelehnt", status);
  if (status === 426) throw versionsfehler(text);
  if (status !== 201) throw new LeitungFehler(status === 500 ? "server" : "antwort", status);
  try {
    const a = JSON.parse(text) as Partial<Anmeldung>;
    // Ein Token verlangt nur, wer eines bekommen soll: im Fenster wäre eines in der Antwort
    // ein Zeichen, dass dort etwas nicht stimmt, und es wird nicht übernommen.
    const tokenOk = verbindung.cookie ? true : typeof a.token === "string";
    if (tokenOk && typeof a.freigabecode === "string") {
      return {
        token: verbindung.cookie ? null : (a.token as string),
        freigabecode: a.freigabecode,
        wartezeitMinuten: Number(a.wartezeitMinuten) || 0,
      };
    }
  } catch {
    // fällt durch
  }
  throw new LeitungFehler("antwort", status);
}

/**
 * Löscht das Cookie dieses Browsers (`POST /api/abmelden`). Das Gerät bleibt am Server
 * freigegeben: widerrufen kann es nur der Betreiber dort.
 */
export async function abmelden(verbindung: Verbindung): Promise<void> {
  // Auch die Sitzung geht, am Server (er liest sie aus dem Kopf) und hier im Speicher.
  const { status, text } = await senden(verbindung, "/api/abmelden", "{}", {}).finally(sitzungVergessen);
  if (status === 426) throw versionsfehler(text);
  if (status !== 200) throw new LeitungFehler(status === 500 ? "server" : "antwort", status);
}
