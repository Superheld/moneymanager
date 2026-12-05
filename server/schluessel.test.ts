import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { codeAusSchluessel, pragmaWert, schluesselAusCode, schluesselAusDatei } from "./schluessel";

const FOLGE = Uint8Array.from({ length: 32 }, (_, i) => i);
// Base32 nach RFC 4648 der Bytes 0x00..0x1f, gegen Python (`base64.b32encode`) gerechnet.
const FOLGE_CODE = "AAAQEAYEAUDAOCAJBIFQYDIOB4IBCEQTCQKRMFYYDENBWHA5DYPQ";

describe("Wiederherstellungscode", () => {
  it("entspricht Base32 nach RFC 4648, in Vierergruppen mit Strich", () => {
    const code = codeAusSchluessel(FOLGE);
    expect(code.replaceAll("-", "")).toBe(FOLGE_CODE);
    expect(code).toMatch(/^([A-Z2-7]{4}-){12}[A-Z2-7]{4}$/);
  });

  it("führt zum selben Schlüssel zurück", () => {
    expect([...schluesselAusCode(codeAusSchluessel(FOLGE))]).toEqual([...FOLGE]);
  });

  it("verträgt, was beim Abschreiben passiert: Kleinschreibung, Striche, Leerzeichen, Zeilenende", () => {
    const code = codeAusSchluessel(FOLGE);
    for (const form of [code.toLowerCase(), code.replaceAll("-", " "), FOLGE_CODE, `${code}\n`, `  ${code}\r\n`]) {
      expect([...schluesselAusCode(form)]).toEqual([...FOLGE]);
    }
  });

  it("weist ab, was nicht der Code eines 32-Byte-Schlüssels ist", () => {
    const code = FOLGE_CODE;
    expect(() => schluesselAusCode(code.slice(0, -1))).toThrow("unlesbar");
    expect(() => schluesselAusCode(`${code}A`)).toThrow("unlesbar");
    expect(() => schluesselAusCode("")).toThrow("unlesbar");
    // 0, 1, 8 und 9 gibt es im Alphabet nicht — genau die Zeichen, die man beim Abschreiben verwechselt.
    expect(() => schluesselAusCode(`${code.slice(0, 10)}1${code.slice(11)}`)).toThrow("ungültiges Zeichen");
  });

  it("weist gesetzte Füllbits ab, statt einen verschriebenen Code still zu lesen", () => {
    // Das letzte Zeichen trägt nur ein Bit Nutzlast; ein anderer Wert als A…Q-Gerade setzt Füllbits.
    const letzte = FOLGE_CODE[FOLGE_CODE.length - 1];
    const verschrieben = FOLGE_CODE.slice(0, -1) + (letzte === "Q" ? "R" : "Q");
    expect(() => schluesselAusCode(verschrieben)).toThrow("unlesbar");
  });

  it("nennt den Wert in keiner Fehlermeldung", () => {
    for (const code of [FOLGE_CODE.slice(1), `${FOLGE_CODE}!`.replace("A", "1")]) {
      try {
        schluesselAusCode(code);
        expect.unreachable();
      } catch (fehler) {
        expect(String((fehler as Error).message)).not.toContain(code.slice(0, 8));
      }
    }
  });
});

describe("Schlüsseldatei", () => {
  const ordner = mkdtempSync(join(tmpdir(), "mm-schluessel-"));
  afterAll(() => rmSync(ordner, { recursive: true, force: true }));

  it("liest den Code aus einer Datei", () => {
    const pfad = join(ordner, "code");
    writeFileSync(pfad, `${codeAusSchluessel(FOLGE)}\n`);
    expect([...schluesselAusDatei(pfad)]).toEqual([...FOLGE]);
  });

  it("meldet eine fehlende Datei mit ihrem Pfad und ohne Systemtext", () => {
    expect(() => schluesselAusDatei(join(ordner, "gibt-es-nicht"))).toThrow(/gibt-es-nicht.*lässt sich nicht lesen/);
  });

  it("meldet eine Datei mit Unsinn, ohne ihn zu zeigen", () => {
    const pfad = join(ordner, "unsinn");
    writeFileSync(pfad, "geheimer-unsinn-1234");
    try {
      schluesselAusDatei(pfad);
      expect.unreachable();
    } catch (fehler) {
      expect((fehler as Error).message).not.toContain("geheimer");
    }
  });
});

describe("Pragma", () => {
  it("hat die Rohschlüssel-Form der App: x'…' in doppelten Anführungszeichen", () => {
    expect(pragmaWert(FOLGE)).toBe(`"x'${"000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"}'"`);
  });
});
