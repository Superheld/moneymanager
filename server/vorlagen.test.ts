// Die beiden Chiffre-Bibliotheken müssen dieselbe Datei lesen — hier die Seite des Servers.
// Warum es die Vorlagen gibt, was sie tragen und wie sie neu entstehen, steht im Kopf von
// `src-tauri/src/vorlagen.rs`; dort wird dieselbe Prüfung von der App-Seite gefahren.

import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { datenbankOeffnen } from "./datenbank";
import { pragmaWert, schluesselAusCode } from "./schluessel";
import { ERWARTET, LESEN, TESTCODE, TESTPRAGMA, VORLAGENORDNER } from "./vorlagen";

// Eine Kopie je Test: SQLite legt beim Öffnen `-wal`/`-shm` an und darf die feste Vorlage
// im Repo nicht verändern.
const ordner = mkdtempSync(join(tmpdir(), "mm-vorlagen-"));
afterAll(() => rmSync(ordner, { recursive: true, force: true }));
let n = 0;
function kopie(name: string): string {
  const ziel = join(ordner, `${n++}-${name}`);
  copyFileSync(join(VORLAGENORDNER, name), ziel);
  return ziel;
}

const SCHLUESSEL = schluesselAusCode(TESTCODE);

describe("Chiffre-Vorlagen", () => {
  it("der Testcode ergibt dasselbe Pragma wie in Rust", () => {
    expect(pragmaWert(SCHLUESSEL)).toBe(TESTPRAGMA);
  });

  it("liest die Vorlage, die Rust (SQLCipher in der App) geschrieben hat", async () => {
    const db = datenbankOeffnen(kopie("von-rust.sqlcipher"), SCHLUESSEL, false);
    expect(await db.select(LESEN)).toEqual(ERWARTET);
    await db.schliessen();
  });

  it("liest die Vorlage, die Node (SQLite3 Multiple Ciphers im Server) geschrieben hat", async () => {
    const db = datenbankOeffnen(kopie("von-node.sqlcipher"), SCHLUESSEL, false);
    expect(await db.select(LESEN)).toEqual(ERWARTET);
    await db.schliessen();
  });

  it("lässt beide mit einem falschen Schlüssel verschlossen", () => {
    const falsch = new Uint8Array(32).fill(0xff);
    for (const name of ["von-rust.sqlcipher", "von-node.sqlcipher"]) {
      expect(() => datenbankOeffnen(kopie(name), falsch, false), name).toThrow("nicht öffnen");
    }
  });
});
