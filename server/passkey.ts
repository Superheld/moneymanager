// Passkeys (WebAuthn) des Fensters: speichern, einrichten, bestätigen.
//
// **Wozu.** Das Fenster (Browser am Handy) bekommt seine Daten nur mit dem Geräte-Cookie UND
// einer Sitzung, die ein Passkey eröffnet hat (`tor.ts`). Ein Passkey ist ein Schlüsselpaar,
// dessen privater Teil das Gerät nie verlässt und nur nach Face ID, Touch ID oder
// Gerätecode signiert. Der Server hält nur den öffentlichen Teil.
//
// **Eine etablierte Bibliothek, nicht von Hand.** `@simplewebauthn/server` prüft, was bei
// WebAuthn leicht falsch geht: die Herausforderung, die Herkunft, die RP-ID, die Flags
// (Anwesenheit und Verifikation), die Signatur und den Zähler. Selbst gebaut wäre das eine
// Sammlung von Randfällen, jeder ein stilles „angenommen“.
//
// **Der eigene Name kommt aus der Konfiguration, nie aus der Anfrage.** `MM_URSPRUNG`
// (`https://<name>.ts.net[:8443]`, lokal `http://localhost:<port>`) legt die erwartete
// Herkunft und daraus die RP-ID (der Rechnername ohne Port) fest. Ein `Host`-Kopf stammt vom
// Aufrufer; ein Angreifer, der ihn setzen kann, könnte sonst eine Passkey-Zeremonie für
// seine eigene Domain führen lassen. Ohne `MM_URSPRUNG` gibt es keine Passkeys — und damit
// kein offenes Fenster: ein Fenster-Gerät bekommt dann `appGesperrt` (kein stiller Rückfall
// auf „ohne Sperre“).
//
// **Herausforderungen sind einmalig und kurzlebig.** Je Gerät und Zweck gibt es höchstens
// eine, im Speicher, zwei Minuten gültig; beim Prüfen wird sie entnommen, ob die Prüfung
// gelingt oder nicht. Eine mitgeschnittene Antwort lässt sich so nicht wiederholen.
//
// **Verifikation ist Pflicht (`userVerification: required`).** Ohne sie genügte die blosse
// Anwesenheit (ein Tippen auf den Schlüssel); mit ihr hat jemand Face ID, Touch ID oder den
// Gerätecode bestanden. Die Bibliothek lehnt eine Antwort ohne das UV-Flag ab.
//
// **Im Protokoll steht nichts davon.** Weder Credential-ID noch Schlüssel noch Challenge
// noch Sitzung; die Meldungen der Bibliothek tragen manchmal die Challenge oder die Herkunft,
// deshalb loggt der Aufrufer nur einen festen Satz mit dem Gerätenamen.

import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import type { Datenbankzugang } from "../src/adapters/persistence/naht";

/** Wie lange eine Herausforderung gilt. Der Browser bricht nach 60 s selbst ab; dazu Spielraum. */
export const HERAUSFORDERUNG_MS = 2 * 60 * 1000;
/** Mehr Passkeys je Gerät braucht niemand (ein iPhone, ein Ersatz); die Grenze hält die Tabelle klein. */
export const MAX_PASSKEYS = 5;

/** Der Name des Servers für WebAuthn: Herkunft und RP-ID, aus der Konfiguration. */
export interface Ursprung {
  /** `https://pi.example.ts.net:8443`, ohne Pfad und ohne Schrägstrich am Ende. */
  readonly herkunft: string;
  /** Der Rechnername ohne Port: die RP-ID. */
  readonly rpId: string;
  /** Ob das Cookie `Secure` trägt: bei `https` ja. */
  readonly sicher: boolean;
}

/**
 * Liest `MM_URSPRUNG`. Wirft mit einer Meldung für den Betreiber, wenn der Wert nicht taugt —
 * lieber ein Abbruch beim Start als ein Fenster, das sich nie entsperren lässt.
 *
 * Erlaubt: `https://<rechnername>[:port]` und `http://localhost[:port]`. Eine IP-Adresse ist
 * keine gültige RP-ID (Browser lehnen sie ab), und `http` ausser für `localhost` ist kein
 * sicherer Kontext (der Browser gibt `navigator.credentials` dann gar nicht frei).
 */
export function ursprungLesen(roh: string): Ursprung {
  let url: URL;
  try {
    url = new URL(roh.trim());
  } catch {
    throw new Error("MM_URSPRUNG ist keine Adresse (erwartet: https://<name>.ts.net oder http://localhost:<port>).");
  }
  const herkunft = url.origin;
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "" || url.username !== "" || url.password !== "") {
    throw new Error("MM_URSPRUNG nennt nur die Herkunft (Schema, Rechnername, Port), keinen Pfad.");
  }
  const rpId = url.hostname;
  if (url.protocol === "https:") {
    if (/^[\d.]+$/.test(rpId) || rpId.includes(":")) {
      throw new Error("MM_URSPRUNG braucht einen Rechnernamen, keine IP-Adresse (WebAuthn lehnt sie als RP-ID ab).");
    }
    return { herkunft, rpId, sicher: true };
  }
  if (url.protocol === "http:" && rpId === "localhost") return { herkunft, rpId, sicher: false };
  throw new Error("MM_URSPRUNG: https://<name> oder, nur zum Entwickeln, http://localhost[:port] (nicht 127.0.0.1: das ist keine gültige RP-ID).");
}

/** Wie `Ursprung`, aber für den Fall, dass der Betreiber nichts eingetragen hat. */
export type MoeglicherUrsprung = Ursprung | null;

// --- Herausforderungen ------------------------------------------------------

export type Zweck = "einrichten" | "entsperren";

export class Herausforderungen {
  private readonly eintraege = new Map<string, { wert: string; bis: number }>();

  /**
   * Merkt sich die Herausforderung, die die Bibliothek in die Optionen geschrieben hat; eine
   * frühere desselben Geräts und Zwecks verfällt damit. Nicht selbst gewürfelt: die
   * Bibliothek gibt `options.challenge` in ihrer Schreibweise zurück, und genau die erwartet
   * sie später wieder.
   */
  ablegen(geraetId: string, zweck: Zweck, wert: string, jetzt: Date): void {
    this.aufraeumen(jetzt);
    this.eintraege.set(`${zweck}:${geraetId}`, { wert, bis: jetzt.getTime() + HERAUSFORDERUNG_MS });
  }

  /** Entnimmt sie: ein zweiter Zugriff findet nichts. Eine abgelaufene gilt als nicht da. */
  entnehmen(geraetId: string, zweck: Zweck, jetzt: Date): string | null {
    const schluessel = `${zweck}:${geraetId}`;
    const e = this.eintraege.get(schluessel);
    this.eintraege.delete(schluessel);
    return e && e.bis >= jetzt.getTime() ? e.wert : null;
  }

  private aufraeumen(jetzt: Date): void {
    for (const [schluessel, e] of this.eintraege) if (e.bis < jetzt.getTime()) this.eintraege.delete(schluessel);
  }
}

// --- Speicher ---------------------------------------------------------------

interface PasskeyZeile {
  id: string;
  oeffentlicher_schluessel: string;
  zaehler: number;
  transporte: string;
}

export async function passkeysZaehlen(db: Datenbankzugang, geraetId: string): Promise<number> {
  const z = await db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM geraet_passkey WHERE geraet_id = $1", [geraetId]);
  return Number(z[0]?.n ?? 0);
}

async function passkeysLesen(db: Datenbankzugang, geraetId: string): Promise<PasskeyZeile[]> {
  return db.select<PasskeyZeile[]>(
    "SELECT id, oeffentlicher_schluessel, zaehler, transporte FROM geraet_passkey WHERE geraet_id = $1 ORDER BY angelegt_am, id",
    [geraetId],
  );
}

const transporteLesen = (roh: string): string[] => {
  try {
    const liste: unknown = JSON.parse(roh);
    return Array.isArray(liste) ? liste.filter((t): t is string => typeof t === "string") : [];
  } catch {
    return [];
  }
};

/**
 * Löscht alle Passkeys eines Geräts. Danach muss es einen neuen einrichten (mit seinem
 * Cookie, `tor.ts`). Der Aufrufer prüft, WER das darf (Verwalter mit Passwort, oder die
 * Kommandozeile des Servers).
 */
export async function passkeysZuruecksetzen(db: Datenbankzugang, geraetId: string): Promise<number> {
  const w = await db.execute("DELETE FROM geraet_passkey WHERE geraet_id = $1", [geraetId]);
  return w.rowsAffected;
}

export class PasskeyFehler extends Error {
  constructor(readonly art: "zuViele" | "abgelehnt" | "verfallen") {
    super(`Passkey: ${art}`);
    this.name = "PasskeyFehler";
  }
}

// --- Einrichten -------------------------------------------------------------

export async function einrichtenBeginnen(
  db: Datenbankzugang,
  ursprung: Ursprung,
  herausforderungen: Herausforderungen,
  geraet: { id: string; name: string },
  jetzt: Date,
): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const vorhandene = await passkeysLesen(db, geraet.id);
  if (vorhandene.length >= MAX_PASSKEYS) throw new PasskeyFehler("zuViele");
  const optionen = await generateRegistrationOptions({
    rpName: "Moneymanager",
    rpID: ursprung.rpId,
    userName: geraet.name,
    userID: new TextEncoder().encode(geraet.id),
    attestationType: "none",
    excludeCredentials: vorhandene.map((p) => ({ id: p.id, transports: transporteLesen(p.transporte) })),
    // `platform`: der Passkey dieses Geräts (Face ID, Touch ID, Gerätecode), keine USB-Schlüssel
    // und kein QR-Code zum Telefon. `required`: ohne Verifikation kein Passkey.
    authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required" },
  });
  herausforderungen.ablegen(geraet.id, "einrichten", optionen.challenge, jetzt);
  return optionen;
}

export async function einrichtenAbschliessen(
  db: Datenbankzugang,
  ursprung: Ursprung,
  herausforderungen: Herausforderungen,
  geraetId: string,
  antwort: RegistrationResponseJSON,
  jetzt: Date,
): Promise<void> {
  // Entnommen wird vor dem Prüfen: auch eine gescheiterte Antwort verbraucht die Herausforderung.
  const erwartet = herausforderungen.entnehmen(geraetId, "einrichten", jetzt);
  if (!erwartet) throw new PasskeyFehler("verfallen");
  let ergebnis;
  try {
    ergebnis = await verifyRegistrationResponse({
      response: antwort,
      expectedChallenge: erwartet,
      expectedOrigin: ursprung.herkunft,
      expectedRPID: ursprung.rpId,
      requireUserPresence: true,
      requireUserVerification: true,
    });
  } catch {
    throw new PasskeyFehler("abgelehnt");
  }
  if (!ergebnis.verified) throw new PasskeyFehler("abgelehnt");
  const { credential } = ergebnis.registrationInfo;
  if ((await passkeysZaehlen(db, geraetId)) >= MAX_PASSKEYS) throw new PasskeyFehler("zuViele");
  try {
    await db.execute(
      `INSERT INTO geraet_passkey (id, geraet_id, oeffentlicher_schluessel, zaehler, transporte, angelegt_am)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        credential.id,
        geraetId,
        Buffer.from(credential.publicKey).toString("base64url"),
        credential.counter,
        JSON.stringify(credential.transports ?? []),
        jetzt.toISOString(),
      ],
    );
  } catch (fehler) {
    // Dieselbe Credential-ID ein zweites Mal (auch von einem anderen Gerät): abgelehnt.
    if (/UNIQUE|PRIMARY/i.test(String((fehler as Error)?.message))) throw new PasskeyFehler("abgelehnt");
    throw fehler;
  }
}

// --- Bestätigen -------------------------------------------------------------

export async function bestaetigenBeginnen(
  db: Datenbankzugang,
  ursprung: Ursprung,
  herausforderungen: Herausforderungen,
  geraetId: string,
  jetzt: Date,
): Promise<PublicKeyCredentialRequestOptionsJSON> {
  const vorhandene = await passkeysLesen(db, geraetId);
  const optionen = await generateAuthenticationOptions({
    rpID: ursprung.rpId,
    // Nur die Passkeys DIESES Geräts: ein Passkey eines anderen darf diese Sitzung nicht öffnen.
    allowCredentials: vorhandene.map((p) => ({ id: p.id, transports: transporteLesen(p.transporte) })),
    userVerification: "required",
  });
  herausforderungen.ablegen(geraetId, "entsperren", optionen.challenge, jetzt);
  return optionen;
}

export async function bestaetigenAbschliessen(
  db: Datenbankzugang,
  ursprung: Ursprung,
  herausforderungen: Herausforderungen,
  geraetId: string,
  antwort: AuthenticationResponseJSON,
  jetzt: Date,
): Promise<void> {
  const erwartet = herausforderungen.entnehmen(geraetId, "entsperren", jetzt);
  if (!erwartet) throw new PasskeyFehler("verfallen");
  // Der Passkey wird unter DIESEM Gerät gesucht, nicht nur nach der ID: die ID kommt vom Aufrufer.
  const treffer = (
    await db.select<PasskeyZeile[]>(
      "SELECT id, oeffentlicher_schluessel, zaehler, transporte FROM geraet_passkey WHERE id = $1 AND geraet_id = $2",
      [typeof antwort.id === "string" ? antwort.id : "", geraetId],
    )
  )[0];
  if (!treffer) throw new PasskeyFehler("abgelehnt");
  let ergebnis;
  try {
    ergebnis = await verifyAuthenticationResponse({
      response: antwort,
      expectedChallenge: erwartet,
      expectedOrigin: ursprung.herkunft,
      expectedRPID: ursprung.rpId,
      credential: {
        id: treffer.id,
        publicKey: new Uint8Array(Buffer.from(treffer.oeffentlicher_schluessel, "base64url")),
        counter: Number(treffer.zaehler),
        transports: transporteLesen(treffer.transporte) as never,
      },
      requireUserVerification: true,
    });
  } catch {
    throw new PasskeyFehler("abgelehnt");
  }
  if (!ergebnis.verified) throw new PasskeyFehler("abgelehnt");
  await db.execute("UPDATE geraet_passkey SET zaehler = $1, zuletzt_am = $2 WHERE id = $3", [
    ergebnis.authenticationInfo.newCounter,
    jetzt.toISOString(),
    treffer.id,
  ]);
}
