// Der Passkey im Browser: einrichten, entsperren, sperren (Gegenstück zu
// `server/passkeyEndpunkte.ts`). Nur das Fenster benutzt es; die Desktop-App entsperrt sich
// mit ihrer Passphrase.
//
// **Der Browser spricht Bytes, der Server JSON.** `navigator.credentials` will Puffer, wo die
// Optionen des Servers base64url-Text tragen, und liefert Puffer zurück, wo der Server Text
// erwartet. Die Umwandlung steht hier an einer Stelle und ist bewusst von Hand: neuere
// Browser kennen `parseCreationOptionsFromJSON`, Safari am iPhone erst seit kurzem, und eine
// zweite Abhängigkeit für vierzig Zeilen lohnt nicht.
//
// **Face ID erscheint von selbst.** Der Server verlangt `userVerification: required`; das
// Handy fragt dann nach Face ID, Touch ID oder dem Gerätecode. Diese Datei sieht davon
// nichts — sie bekommt eine signierte Antwort oder einen Abbruch.
//
// **Der Browser ist ersetzbar** (`credentials`, `fetch`), damit Tests ohne Handy auskommen.

import { fehlerBei401, LeitungFehler, senden, versionsfehler, type Verbindung } from "./client";
import { sitzungMerken, sitzungVergessen } from "./sitzungsspeicher";

export type PasskeyZustand = "einrichten" | "gesperrt" | "entsperrt" | "nichtKonfiguriert";

export type PasskeyFehlerArt =
  /** Der Nutzer hat die Abfrage abgebrochen oder Face ID nicht bestanden (der Browser sagt beides gleich). */
  | "abgebrochen"
  /** Dieser Browser hat keine Passkeys (oder keinen sicheren Kontext). */
  | "nichtUnterstuetzt"
  /** Der Server hat die Antwort nicht angenommen. */
  | "abgelehnt"
  /** Die Herausforderung ist abgelaufen oder verbraucht; von vorn anfangen. */
  | "verfallen"
  | "zuVieleVersuche"
  | "zuVielePasskeys"
  | "nichtKonfiguriert";

export class PasskeyFehler extends Error {
  constructor(
    public readonly art: PasskeyFehlerArt,
    public readonly wartenSekunden?: number,
  ) {
    // Fester Text je Art: nichts aus der Antwort wird übernommen.
    super(`Passkey: ${art}`);
    this.name = "PasskeyFehler";
  }
}

// --- base64url ---------------------------------------------------------------

export function bytesAusText(text: string): ArrayBuffer {
  const standard = text.replace(/-/g, "+").replace(/_/g, "/");
  const roh = atob(standard + "=".repeat((4 - (standard.length % 4)) % 4));
  const bytes = new Uint8Array(roh.length);
  for (let i = 0; i < roh.length; i++) bytes[i] = roh.charCodeAt(i);
  return bytes.buffer;
}

export function textAusBytes(puffer: ArrayBuffer): string {
  let roh = "";
  for (const b of new Uint8Array(puffer)) roh += String.fromCharCode(b);
  return btoa(roh).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// --- Was der Browser können muss ----------------------------------------------

/** Das Stück von `navigator.credentials`, das hier gebraucht wird. */
export interface Anmeldedaten {
  create(optionen: { publicKey: unknown }): Promise<unknown>;
  get(optionen: { publicKey: unknown }): Promise<unknown>;
}

function anmeldedaten(ersatz?: Anmeldedaten): Anmeldedaten {
  const a = ersatz ?? (typeof navigator === "undefined" ? undefined : (navigator.credentials as unknown as Anmeldedaten | undefined));
  if (!a || typeof a.create !== "function" || typeof a.get !== "function") throw new PasskeyFehler("nichtUnterstuetzt");
  return a;
}

/** Ein Abbruch (`NotAllowedError`, `AbortError`) ist kein Fehler des Programms, sondern eine Entscheidung. */
function abfangen(fehler: unknown): never {
  if (fehler instanceof PasskeyFehler) throw fehler;
  const name = (fehler as { name?: unknown } | null)?.name;
  if (name === "NotAllowedError" || name === "AbortError") throw new PasskeyFehler("abgebrochen");
  throw new PasskeyFehler("nichtUnterstuetzt");
}

// --- Die Endpunkte -------------------------------------------------------------

async function rufen(verbindung: Verbindung, aktion: string, koerper: unknown = {}): Promise<unknown> {
  const { status, text } = await senden(verbindung, `/api/passkey/${aktion}`, JSON.stringify(koerper), {});
  if (status === 200) {
    try {
      return JSON.parse(text);
    } catch {
      throw new LeitungFehler("antwort", status);
    }
  }
  if (status === 401) throw fehlerBei401(text);
  if (status === 426) throw versionsfehler(text);
  if (status === 500) throw new LeitungFehler("server", status);
  let k: { fehler?: unknown; wartenSekunden?: unknown } = {};
  try {
    k = JSON.parse(text) as typeof k;
  } catch {
    // ohne lesbaren Körper: unten die allgemeine Antwort
  }
  if (status === 429) throw new PasskeyFehler("zuVieleVersuche", typeof k.wartenSekunden === "number" ? k.wartenSekunden : undefined);
  if (k.fehler === "verfallen") throw new PasskeyFehler("verfallen");
  if (k.fehler === "zuVielePasskeys") throw new PasskeyFehler("zuVielePasskeys");
  if (k.fehler === "nichtKonfiguriert") throw new PasskeyFehler("nichtKonfiguriert");
  if (status === 400) throw new PasskeyFehler("abgelehnt");
  throw new LeitungFehler(status === 404 ? "aufrufUnbekannt" : "antwort", status);
}

/**
 * Wo steht dieses Gerät? Ein wartendes oder unbekanntes Gerät bekommt wie überall 401
 * (`LeitungFehler` `nichtAngemeldet`) — mehr sagt der Server ihm nicht.
 */
export async function passkeyZustand(verbindung: Verbindung): Promise<PasskeyZustand> {
  const a = (await rufen(verbindung, "status")) as { zustand?: unknown };
  if (a.zustand === "einrichten" || a.zustand === "gesperrt" || a.zustand === "entsperrt" || a.zustand === "nichtKonfiguriert") {
    return a.zustand;
  }
  throw new LeitungFehler("antwort", 200);
}

interface Optionen {
  challenge: string;
  user?: { id: string };
  excludeCredentials?: { id: string }[];
  allowCredentials?: { id: string }[];
}

const mitBytes = (liste?: { id: string }[]) => liste?.map((c) => ({ ...c, id: bytesAusText(c.id) }));

/**
 * Richtet einen Passkey ein: der Browser fragt nach Face ID, Touch ID oder Gerätecode, der
 * Server prüft und eröffnet die Sitzung (Cookie). Danach ist das Gerät entsperrt.
 */
export async function passkeyEinrichten(verbindung: Verbindung, ersatz?: Anmeldedaten): Promise<void> {
  const a = anmeldedaten(ersatz);
  const o = (await rufen(verbindung, "einrichten-start")) as Optionen;
  let credential: Record<string, unknown> | null;
  try {
    credential = (await a.create({
      publicKey: {
        ...o,
        challenge: bytesAusText(o.challenge),
        user: { ...o.user, id: bytesAusText(o.user!.id) },
        excludeCredentials: mitBytes(o.excludeCredentials),
      },
    })) as Record<string, unknown> | null;
  } catch (fehler) {
    return abfangen(fehler);
  }
  if (!credential) throw new PasskeyFehler("abgebrochen");
  const antwort = credential.response as { clientDataJSON: ArrayBuffer; attestationObject: ArrayBuffer; getTransports?: () => string[] };
  const ende = await rufen(verbindung, "einrichten-ende", {
    antwort: {
      id: credential.id,
      rawId: textAusBytes(credential.rawId as ArrayBuffer),
      type: credential.type,
      authenticatorAttachment: credential.authenticatorAttachment,
      clientExtensionResults: (credential as { getClientExtensionResults?: () => unknown }).getClientExtensionResults?.() ?? {},
      response: {
        clientDataJSON: textAusBytes(antwort.clientDataJSON),
        attestationObject: textAusBytes(antwort.attestationObject),
        transports: antwort.getTransports?.() ?? [],
      },
    },
  });
  sitzungAnnehmen(ende);
}

/** Entsperrt mit einem vorhandenen Passkey (Face ID, Touch ID oder Gerätecode). */
export async function passkeyEntsperren(verbindung: Verbindung, ersatz?: Anmeldedaten): Promise<void> {
  const a = anmeldedaten(ersatz);
  const o = (await rufen(verbindung, "entsperren-start")) as Optionen;
  let credential: Record<string, unknown> | null;
  try {
    credential = (await a.get({
      publicKey: { ...o, challenge: bytesAusText(o.challenge), allowCredentials: mitBytes(o.allowCredentials) },
    })) as Record<string, unknown> | null;
  } catch (fehler) {
    return abfangen(fehler);
  }
  if (!credential) throw new PasskeyFehler("abgebrochen");
  const antwort = credential.response as {
    clientDataJSON: ArrayBuffer;
    authenticatorData: ArrayBuffer;
    signature: ArrayBuffer;
    userHandle?: ArrayBuffer | null;
  };
  const ende = await rufen(verbindung, "entsperren-ende", {
    antwort: {
      id: credential.id,
      rawId: textAusBytes(credential.rawId as ArrayBuffer),
      type: credential.type,
      authenticatorAttachment: credential.authenticatorAttachment,
      clientExtensionResults: (credential as { getClientExtensionResults?: () => unknown }).getClientExtensionResults?.() ?? {},
      response: {
        clientDataJSON: textAusBytes(antwort.clientDataJSON),
        authenticatorData: textAusBytes(antwort.authenticatorData),
        signature: textAusBytes(antwort.signature),
        ...(antwort.userHandle ? { userHandle: textAusBytes(antwort.userHandle) } : {}),
      },
    },
  });
  sitzungAnnehmen(ende);
}

/**
 * Übernimmt die Sitzung aus der Antwort des Entsperrens. Der Server gibt sie nur hier und nur
 * im Körper heraus; fehlt sie, ist die Antwort nicht seine.
 */
function sitzungAnnehmen(antwort: unknown): void {
  const token = (antwort as { sitzung?: unknown } | null)?.sitzung;
  if (typeof token !== "string" || token.length === 0) throw new LeitungFehler("antwort", 200);
  sitzungMerken(token);
}

/**
 * Beendet die Sitzung am Server und im Speicher; das Gerät bleibt angemeldet und lässt sich
 * wieder entsperren. Im Speicher geht sie auch, wenn der Server nicht antwortet: wer sperrt,
 * will sie hier nicht mehr haben, und am Server läuft sie von selbst ab.
 */
export async function passkeySperren(verbindung: Verbindung): Promise<void> {
  try {
    await rufen(verbindung, "sperren");
  } finally {
    sitzungVergessen();
  }
}
