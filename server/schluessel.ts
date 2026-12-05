// Der Datenschlüssel des Servers — aus dem Wiederherstellungscode der App.
//
// Die App wickelt einen gewürfelten 32-Byte-Schlüssel in eine Passphrase-Hülle
// (`src-tauri/src/schluessel.rs`); der Wiederherstellungscode IST dieser Schlüssel, in
// Base32 (RFC 4648, ohne Füllzeichen, in Vierergruppen mit Strich). Der Server nimmt ihn
// direkt. Die Hülle (Argon2id + AEAD) baut er NICHT nach — das ist offen und steht in
// `CLAUDE.md` des Servers.
//
// **Der Schlüssel kommt aus einer DATEI, nie aus einer Umgebungsvariablen mit dem Wert.**
// Eine Variable steht in `docker inspect`, in `/proc/<pid>/environ` und in jedem
// Absturzbericht, der die Umgebung mitschreibt; eine Datei (ein Docker-Secret liegt
// unter `/run/secrets/`) steht nur dort, wo man sie hingelegt hat. Entsprechend steht der
// Wert in keiner Fehlermeldung und in keinem Log: alle Fehler hier nennen, WAS nicht
// stimmt, nie den Inhalt.

import { readFileSync } from "node:fs";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const SCHLUESSEL_BYTES = 32;

/**
 * Gleiche Toleranz wie `aus_wiederherstellungscode` in Rust: Gross-/Kleinschreibung,
 * Striche, Leerzeichen und Zeilenumbrüche (eine Datei endet gern mit einem).
 */
export function schluesselAusCode(code: string): Uint8Array {
  const sauber = code.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  const bytes = new Uint8Array(Math.floor((sauber.length * 5) / 8));
  let puffer = 0;
  let bits = 0;
  let i = 0;
  for (const zeichen of sauber) {
    const wert = ALPHABET.indexOf(zeichen);
    if (wert < 0) throw new Error("Der Wiederherstellungscode ist unlesbar (ungültiges Zeichen).");
    puffer = (puffer << 5) | wert;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      if (i < bytes.length) bytes[i++] = (puffer >> bits) & 0xff;
      puffer &= (1 << bits) - 1;
    }
  }
  // Base32 ohne Füllzeichen: 32 Bytes sind 52 Zeichen, die letzten vier Bit sind Füllung
  // und müssen null sein. Rust (`data_encoding`) weist einen Code mit gesetzten
  // Füllbits ab; hier dasselbe, statt einen verschriebenen Code stillschweigend zu lesen.
  if (bytes.length !== SCHLUESSEL_BYTES || puffer !== 0) {
    throw new Error("Der Wiederherstellungscode ist unlesbar (Länge).");
  }
  return bytes;
}

/** Der Code zu einem Schlüssel — für Tests und für das Erzeugen von Vorlagen. */
export function codeAusSchluessel(bytes: Uint8Array): string {
  let roh = "";
  let puffer = 0;
  let bits = 0;
  for (const b of bytes) {
    puffer = (puffer << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      roh += ALPHABET[(puffer >> bits) & 31];
    }
    puffer &= (1 << bits) - 1;
  }
  if (bits > 0) roh += ALPHABET[(puffer << (5 - bits)) & 31];
  return roh.match(/.{1,4}/g)!.join("-");
}

/** Liest den Wiederherstellungscode aus einer Datei. Der Inhalt erscheint in keiner Meldung. */
export function schluesselAusDatei(pfad: string): Uint8Array {
  let inhalt: string;
  try {
    inhalt = readFileSync(pfad, "utf8");
  } catch {
    // Absichtlich ohne die Systemmeldung: sie nennt den Pfad, und der Pfad reicht schon
    // — mehr als „lässt sich nicht lesen" gibt es hier nicht zu sagen.
    throw new Error(`Die Schlüsseldatei ${pfad} lässt sich nicht lesen.`);
  }
  return schluesselAusCode(inhalt);
}

/**
 * Der Wert für `PRAGMA key` — dieselbe Form wie `Datenschluessel::als_pragma` in Rust:
 * ein Rohschlüssel `x'…'` in doppelten Anführungszeichen. Rohschlüssel heisst: SQLCipher
 * leitet nichts daraus ab, die 32 Bytes sind der Schlüssel selbst — sonst hinge die
 * Sicherheit an SQLCiphers eigener Ableitung statt an der Hülle der App, und der
 * Wiederherstellungscode passte nicht mehr zu dem, was die Datei verschlüsselt.
 */
export function pragmaWert(bytes: Uint8Array): string {
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `"x'${hex}'"`;
}
