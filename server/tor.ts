// Das Tor: wer an die Leitung, die Verwaltung und alles unter `/api/` darf — und wie.
//
// **Zwei Wege herein, und der Server unterscheidet sie am Weg, nicht am Wunsch des Aufrufers.**
//
// - *Token im Kopf* (`Authorization: Bearer`): die Desktop-App. Ihr Token liegt in ihrem
//   lokalen, verschlüsselten Bestand hinter der Passphrase (`src/application/serveranschluss.ts`);
//   wer es hat, hat die App entsperrt. Dieser Weg bleibt, wie er war.
// - *Geräte-Cookie* (`mm_geraet`): das Fenster im Browser. Das Cookie ist `HttpOnly`, das
//   Token kommt nie in ein Skript. Dieser Weg braucht ZUSÄTZLICH eine Sitzung (`sitzung.ts`),
//   die ein Passkey eröffnet hat.
//
// **Warum das Fenster nicht einfach sein Token in den Kopf setzen kann, um die Sitzung zu
// umgehen.** Drei Sperren, jede für sich ausreichend, zusammen ohne Lücke:
//
// 1. Das Token eines Fenster-Geräts erreicht nie ein Skript: es steht nur im `HttpOnly`-
//    Cookie, und die Antwort der Anmeldung trägt es im Cookie-Fall nicht im Körper
//    (`leitung.ts`). Wer es nicht kennt, kann es nicht in einen Kopf setzen.
// 2. Der Server merkt sich je Gerät, wie es angemeldet wurde (`geraet.eingang`, Migration 95):
//    ein Gerät, das sich als `fenster` angemeldet hat, wird mit dem Token im Kopf
//    **abgewiesen** — mit derselben Antwort wie ein unbekanntes Token. Auch ein abgegriffenes
//    Token (Zwischenhändler, Protokoll eines Proxys) öffnet damit nichts.
// 3. Ein Gerät aus der Zeit vor Migration 95 hat keinen Eingang (`null`). Ruft es zum ersten
//    Mal mit dem Cookie, wird es zum Fenster hochgestuft: wer das Cookie hat, ist ein
//    Browser, und ab dann gilt (2). Die Desktop-App schickt nie ein Cookie (`credentials:
//    "omit"`), ihre Geräte bleiben `null` oder `app` und rufen mit dem Kopf wie bisher.
//
// Das umgekehrte Gerät, `app` mit Cookie, gibt es nicht: es wird abgewiesen. Jede Art hat
// genau einen Weg.
//
// **Agenten (`/mcp`) kommen hier nie vorbei.** Sie haben einen eigenen Lauscher und ein
// eigenes Token, das nur dort gilt (`mcp/eingang.ts`); `geraetPruefen` kennt sie nicht.
//
// **Kein stiller Rückfall.** Fehlt `MM_URSPRUNG`, kann kein Passkey geprüft werden — das
// Fenster bleibt dann gesperrt (`nichtKonfiguriert`), es öffnet sich nicht „ohne“.

import type { IncomingMessage } from "node:http";
import type { Datenbankzugang } from "../src/adapters/persistence/naht";
import { geraetPruefen, type Zugang } from "./geraete";
import type { GeraeteRecht } from "./mcp/rechte";
import { Herausforderungen, passkeysZaehlen, type MoeglicherUrsprung } from "./passkey";
import { Sitzungen, sitzungsToken } from "./sitzung";
import { Sperre } from "./sperre";

/** Alles, was das Tor über die Laufzeit des Servers hinweg merkt (im Speicher). */
export interface Tor {
  readonly sitzungen: Sitzungen;
  readonly herausforderungen: Herausforderungen;
  /** Fehlversuche beim Bestätigen, je Gerät (`sperre.ts`): ein Passkey lässt sich nicht erraten, aber nicht ungebremst bedrängen. */
  readonly bestaetigung: Sperre;
  /** Der Name des Servers für WebAuthn; `null`, wenn der Betreiber keinen eingetragen hat. */
  readonly ursprung: MoeglicherUrsprung;
}

export const neuesTor = (ursprung: MoeglicherUrsprung): Tor => ({
  sitzungen: new Sitzungen(),
  herausforderungen: new Herausforderungen(),
  bestaetigung: new Sperre(),
  ursprung,
});

export type Quelle = "kopf" | "cookie";

const TOKEN_FORM = "[A-Za-z0-9_-]{20,128}";
const COOKIE_GERAET = "mm_geraet";

/**
 * Das Token der Anfrage und woher es kam: `Authorization: Bearer` (Desktop-App) oder das
 * Cookie (Fenster). Steht beides da, gilt der Kopf: wer ihn ausdrücklich schickt, meint ihn
 * — und dann gilt für ihn die Regel des Kopfes, auch wenn das Cookie daneben liegt.
 */
export function geraeteAusweis(anfrage: IncomingMessage): { token: string; quelle: Quelle } | null {
  const bearer = new RegExp(`^Bearer (${TOKEN_FORM})$`).exec(anfrage.headers.authorization ?? "");
  if (bearer) return { token: bearer[1]!, quelle: "kopf" };
  for (const teil of (anfrage.headers.cookie ?? "").split(";")) {
    const treffer = new RegExp(`^\\s*${COOKIE_GERAET}=(${TOKEN_FORM})\\s*$`).exec(teil);
    if (treffer) return { token: treffer[1]!, quelle: "cookie" };
  }
  return null;
}

export type Sperrgrund =
  /** Das Gerät hat noch keinen Passkey und muss einen einrichten. */
  | "fehlt"
  /** Es hat einen, aber keine gültige Sitzung: entsperren. */
  | "vorhanden"
  /** Am Server ist `MM_URSPRUNG` nicht eingetragen, Passkeys sind nicht möglich. */
  | "nichtKonfiguriert";

export type Ausweis =
  | { readonly art: "ok"; readonly geraet: Zugang<GeraeteRecht>; readonly quelle: Quelle }
  /** Kein Token, ein falsches, ein wartendes, ein widerrufenes, ein Agent — und ein Fenster-Gerät mit Token im Kopf. Immer dieselbe Antwort. */
  | { readonly art: "nichtAngemeldet" }
  | { readonly art: "gesperrt"; readonly grund: Sperrgrund; readonly geraet: Zugang<GeraeteRecht> };

/** Die Antwort auf einen Ausweis, der nicht `ok` ist: Status und Körper. */
export function abweisung(ausweis: Exclude<Ausweis, { art: "ok" }>): { status: number; koerper: Record<string, unknown> } {
  // `appGesperrt` und nicht `gesperrt`: die Verwaltung kennt `gesperrt` schon (Fehlversuche beim Passwort, 429).
  if (ausweis.art === "gesperrt") return { status: 401, koerper: { fehler: "appGesperrt", passkey: ausweis.grund } };
  return { status: 401, koerper: { fehler: "nicht angemeldet" } };
}

/**
 * Das Gerät der Anfrage, wenn es über das COOKIE kommt und ein Fenster sein darf — sonst
 * `null`. Hier steht die Unterscheidung (Sperren 2 und 3 oben).
 */
async function alsFenster(db: Datenbankzugang, geraet: Zugang<GeraeteRecht>): Promise<Zugang<GeraeteRecht> | null> {
  if (geraet.eingang === "app") return null;
  if (geraet.eingang === null) {
    // Hochstufen, nur wenn es noch keinen Eingang hat: ein Gerät, das schon `app` ist, wird nie umgewidmet.
    await db.execute("UPDATE geraet SET eingang = 'fenster' WHERE id = $1 AND eingang IS NULL", [geraet.id]);
  }
  return { ...geraet, eingang: "fenster" };
}

/**
 * Das Gerät dieser Anfrage als Fenster, **ohne** zu verlangen, dass es entsperrt ist: für
 * die Endpunkte, die das Entsperren erst möglich machen (`passkeyEndpunkte.ts`). Ein Token
 * im Kopf gilt hier nie.
 */
export async function fensterGeraet(db: Datenbankzugang, anfrage: IncomingMessage, jetzt: Date): Promise<Zugang<GeraeteRecht> | null> {
  const a = geraeteAusweis(anfrage);
  if (!a || a.quelle !== "cookie") return null;
  const g = await geraetPruefen(db, a.token, jetzt);
  return g ? alsFenster(db, g) : null;
}

/**
 * Wer ruft, und darf er? Für Leitung und Verwaltung der einzige Weg, ein Gerät zu
 * erkennen. Die Reihenfolge ist Absicht: erst das Token (gibt es das Gerät, ist es
 * freigegeben), dann der Weg (Kopf oder Cookie), dann — nur für das Cookie — Passkey und
 * Sitzung.
 */
export async function geraetAusweisen(db: Datenbankzugang, anfrage: IncomingMessage, tor: Tor, jetzt: Date): Promise<Ausweis> {
  const a = geraeteAusweis(anfrage);
  if (!a) return { art: "nichtAngemeldet" };
  const geraet = await geraetPruefen(db, a.token, jetzt);
  if (!geraet) return { art: "nichtAngemeldet" };

  if (a.quelle === "kopf") {
    if (geraet.eingang === "fenster") {
      // Der Umgehungsversuch (oder ein abgegriffenes Token): der Name darf ins Protokoll, das Token nie.
      console.log(`Tor: Fenster-Gerät "${geraet.name}" hat mit dem Token im Kopf gerufen und wurde abgewiesen.`);
      return { art: "nichtAngemeldet" };
    }
    return { art: "ok", geraet, quelle: "kopf" };
  }

  const fenster = await alsFenster(db, geraet);
  if (!fenster) return { art: "nichtAngemeldet" };
  if (!tor.ursprung) return { art: "gesperrt", grund: "nichtKonfiguriert", geraet: fenster };
  // Auch hier gefragt, nicht nur beim Einrichten: setzt jemand die Passkeys am Server zurück
  // (Kommandozeile, ein anderer Prozess), gilt eine laufende Sitzung sofort nicht mehr.
  if ((await passkeysZaehlen(db, fenster.id)) === 0) return { art: "gesperrt", grund: "fehlt", geraet: fenster };
  const sitzung = sitzungsToken(anfrage);
  if (!sitzung || !tor.sitzungen.pruefen(sitzung, fenster.id, jetzt)) {
    return { art: "gesperrt", grund: "vorhanden", geraet: fenster };
  }
  return { art: "ok", geraet: fenster, quelle: "cookie" };
}
