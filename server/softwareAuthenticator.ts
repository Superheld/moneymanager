// Ein Authenticator in Software — NUR für Tests. Er erzeugt echte WebAuthn-Antworten, wie
// sie ein Handy mit Face ID schickt: ein P-256-Schlüsselpaar aus WebCrypto, echte
// Authenticator-Daten (RP-ID-Hash, Flags, Zähler, bei der Einrichtung der öffentliche
// Schlüssel als COSE), ein `clientDataJSON` mit Herausforderung und Herkunft und eine ECDSA-
// Signatur im DER-Format. Die Bibliothek des Servers prüft das alles wirklich; nichts davon
// ist ersetzt.
//
// Mit `abweichung` lässt sich genau EIN Fehler einbauen (falsche Herkunft, falsche RP-ID,
// fehlende User Verification …): so zeigt ein Test, dass die Prüfung ihn findet — und nicht
// nur, dass der Normalfall durchgeht.
//
// Die Datei gehört nicht zum Bündel des Servers: nur Tests importieren sie.

import { createHash, webcrypto } from "node:crypto";

const sha256 = (daten: Uint8Array): Buffer => createHash("sha256").update(daten).digest();
const b64u = (daten: Uint8Array): string => Buffer.from(daten).toString("base64url");

export interface Abweichung {
  /** Eine andere Herkunft im `clientDataJSON`. */
  herkunft?: string;
  /** Eine andere RP-ID im Hash der Authenticator-Daten. */
  rpId?: string;
  /** `false`: das UV-Flag fehlt (nur Anwesenheit, keine Face ID). */
  verifiziert?: boolean;
  /** Eine andere Herausforderung als die ausgestellte. */
  herausforderung?: string;
  /** Eine fremde Credential-ID statt der eigenen. */
  credentialId?: string;
}

/** CBOR, soweit eine Attestation `none` es braucht: Bytes, Text, kleine Zahlen, Maps. */
function cbor(wert: unknown): Buffer {
  const kopf = (typ: number, n: number): Buffer =>
    n < 24
      ? Buffer.from([(typ << 5) | n])
      : n < 256
        ? Buffer.from([(typ << 5) | 24, n])
        : Buffer.from([(typ << 5) | 25, n >> 8, n & 0xff]);
  if (typeof wert === "number") return wert >= 0 ? kopf(0, wert) : kopf(1, -1 - wert);
  if (typeof wert === "string") {
    const t = Buffer.from(wert, "utf8");
    return Buffer.concat([kopf(3, t.length), t]);
  }
  if (wert instanceof Uint8Array) return Buffer.concat([kopf(2, wert.length), wert]);
  if (wert instanceof Map) {
    return Buffer.concat([kopf(5, wert.size), ...[...wert].flatMap(([k, v]) => [cbor(k), cbor(v)])]);
  }
  throw new Error("cbor: nicht unterstützt");
}

/** Die Rohform von WebCrypto (r‖s) als DER-Folge, wie WebAuthn sie für ES256 verlangt. */
function derSignatur(roh: Uint8Array): Buffer {
  const ganzzahl = (b: Uint8Array): Buffer => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    const rest = Buffer.from(b.subarray(i));
    const mit = rest[0]! & 0x80 ? Buffer.concat([Buffer.from([0]), rest]) : rest;
    return Buffer.concat([Buffer.from([0x02, mit.length]), mit]);
  };
  const r = ganzzahl(roh.subarray(0, 32));
  const s = ganzzahl(roh.subarray(32));
  return Buffer.concat([Buffer.from([0x30, r.length + s.length]), r, s]);
}

export class SoftwareAuthenticator {
  private zaehler = 0;
  private constructor(
    private readonly schluessel: webcrypto.CryptoKeyPair,
    private readonly oeffentlichRoh: Uint8Array,
    readonly credentialId: Buffer,
    /** Die Herkunft, auf der dieser Authenticator „sitzt“ (`https://pi.beispiel.ts.net:8443`). */
    readonly herkunft: string,
    /** Seine RP-ID (der Rechnername). */
    readonly rpId: string,
  ) {}

  static async neu(herkunft: string, rpId: string): Promise<SoftwareAuthenticator> {
    const paar = (await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as webcrypto.CryptoKeyPair;
    const roh = new Uint8Array(await webcrypto.subtle.exportKey("raw", paar.publicKey)); // 0x04 ‖ x ‖ y
    return new SoftwareAuthenticator(paar, roh, Buffer.from(webcrypto.getRandomValues(new Uint8Array(32))), herkunft, rpId);
  }

  get id(): string {
    return b64u(this.credentialId);
  }

  private flags(a: Abweichung, mitDaten: boolean): number {
    // UP (Anwesenheit) 0x01, UV (Verifikation) 0x04, AT (Credential-Daten dabei) 0x40.
    return 0x01 | (a.verifiziert === false ? 0 : 0x04) | (mitDaten ? 0x40 : 0);
  }

  private kopfDaten(a: Abweichung, mitDaten: boolean): Buffer {
    const zaehler = Buffer.alloc(4);
    zaehler.writeUInt32BE(this.zaehler);
    return Buffer.concat([sha256(Buffer.from(a.rpId ?? this.rpId)), Buffer.from([this.flags(a, mitDaten)]), zaehler]);
  }

  private clientData(typ: "webauthn.create" | "webauthn.get", herausforderung: string, a: Abweichung): Buffer {
    return Buffer.from(
      JSON.stringify({ type: typ, challenge: a.herausforderung ?? herausforderung, origin: a.herkunft ?? this.herkunft, crossOrigin: false }),
    );
  }

  /** Die Antwort auf `navigator.credentials.create` (Attestation `none`). */
  async registrieren(optionen: { challenge: string }, a: Abweichung = {}): Promise<Record<string, unknown>> {
    const x = this.oeffentlichRoh.subarray(1, 33);
    const y = this.oeffentlichRoh.subarray(33, 65);
    // COSE-Schlüssel: kty EC2, alg ES256, crv P-256, x, y.
    const cose = cbor(new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, x], [-3, y]]));
    const id = a.credentialId ? Buffer.from(a.credentialId, "base64url") : this.credentialId;
    const laenge = Buffer.alloc(2);
    laenge.writeUInt16BE(id.length);
    this.zaehler = 0;
    const authData = Buffer.concat([this.kopfDaten(a, true), Buffer.alloc(16), laenge, id, cose]);
    const attestation = cbor(new Map<string, unknown>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]));
    return {
      id: b64u(id),
      rawId: b64u(id),
      type: "public-key",
      authenticatorAttachment: "platform",
      clientExtensionResults: {},
      response: {
        clientDataJSON: b64u(this.clientData("webauthn.create", optionen.challenge, a)),
        attestationObject: b64u(attestation),
        transports: ["internal"],
      },
    };
  }

  /** Die Antwort auf `navigator.credentials.get`. Jede Bestätigung zählt den Zähler hoch. */
  async bestaetigen(optionen: { challenge: string }, a: Abweichung = {}): Promise<Record<string, unknown>> {
    this.zaehler += 1;
    const authData = this.kopfDaten(a, false);
    const clientData = this.clientData("webauthn.get", optionen.challenge, a);
    const zuSignieren = Buffer.concat([authData, sha256(clientData)]);
    const roh = new Uint8Array(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, this.schluessel.privateKey, zuSignieren));
    const id = a.credentialId ? Buffer.from(a.credentialId, "base64url") : this.credentialId;
    return {
      id: b64u(id),
      rawId: b64u(id),
      type: "public-key",
      authenticatorAttachment: "platform",
      clientExtensionResults: {},
      response: {
        clientDataJSON: b64u(clientData),
        authenticatorData: b64u(authData),
        signature: b64u(derSignatur(roh)),
      },
    };
  }
}
