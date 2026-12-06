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
// sich ersetzen. Ein Fenster im Browser (Handy) kann sie unverändert benutzen.

import { dekodieren, kodieren } from "./kodierung";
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
  /** Das Token des Geräts; fehlt beim Anmelden. */
  readonly token?: string;
  /** Ersetzbar für Tests; sonst das globale `fetch`. */
  readonly fetch?: typeof fetch;
  /** Wie lange eine Antwort dauern darf. */
  readonly zeitlimitMs?: number;
}

/** Ein Import trägt tausende Zeilen; eine Minute ist lang genug, ohne ewig zu warten. */
const ZEITLIMIT_MS = 60_000;

async function senden(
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
      headers: { "content-type": "application/json", [KOPF_LEITUNG]: String(LEITUNG_VERSION), ...kopfzeilen },
      body: koerper,
      signal: abbruch.signal,
      // Weder Cookies noch gespeicherte Anmeldedaten: die Anmeldung ist das Token.
      credentials: "omit",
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

/** Der Körper eines 426: wer ist zu alt? */
function versionsfehler(text: string): LeitungFehler {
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
  if (!verbindung.token) throw new LeitungFehler("nichtAngemeldet");
  let koerper: string;
  try {
    koerper = kodieren([...argumente]);
  } catch {
    // Etwas, das nicht über eine Leitung geht (eine Funktion als Argument): ein Fehler im
    // Aufrufer, nicht des Netzes.
    throw new LeitungFehler("antwort");
  }
  const { status, text } = await senden(verbindung, `/api/aufruf/${encodeURIComponent(name)}`, koerper, {
    authorization: `Bearer ${verbindung.token}`,
  });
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
      throw new LeitungFehler("nichtAngemeldet", status);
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
  readonly token: string;
  readonly freigabecode: string;
  readonly wartezeitMinuten: number;
}

/** Meldet dieses Gerät an. Es wartet danach auf die Freigabe am Server. */
export async function anmelden(verbindung: Verbindung, geraetename: string): Promise<Anmeldung> {
  const { status, text } = await senden(verbindung, "/api/anmelden", JSON.stringify({ geraetename }), {});
  if (status === 429) throw new LeitungFehler("zuViele", status);
  if (status === 400) throw new LeitungFehler("abgelehnt", status);
  if (status === 426) throw versionsfehler(text);
  if (status !== 201) throw new LeitungFehler(status === 500 ? "server" : "antwort", status);
  try {
    const a = JSON.parse(text) as Partial<Anmeldung>;
    if (typeof a.token === "string" && typeof a.freigabecode === "string") {
      return { token: a.token, freigabecode: a.freigabecode, wartezeitMinuten: Number(a.wartezeitMinuten) || 0 };
    }
  } catch {
    // fällt durch
  }
  throw new LeitungFehler("antwort", status);
}
