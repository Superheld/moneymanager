// Was die festen Vorlagen in `server/vorlagen/` tragen — gemeinsam für den Erzeuger und den
// Test. Das Gegenstück auf der Rust-Seite steht in `src-tauri/src/vorlagen.rs`; warum es die
// Vorlagen gibt und wie sie neu entstehen, steht dort im Kopf.

import { join } from "node:path";

/** Die Bytes 0x00 bis 0x1f als Wiederherstellungscode — ein Schlüssel, dem man ansieht, dass er nirgends ein echter ist. */
export const TESTCODE = "AAAQ-EAYE-AUDA-OCAJ-BIFQ-YDIO-B4IB-CEQT-CQKR-MFYY-DENB-WHA5-DYPQ";

/** Der Wert für `PRAGMA key`, ausgeschrieben — Rust prüft dieselbe Zeichenkette gegen seine Ableitung. */
export const TESTPRAGMA = `"x'000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f'"`;

export const VORLAGENORDNER = join(import.meta.dirname, "vorlagen");

/** Erfundener Inhalt; identisch zu `INHALT` in `vorlagen.rs`. */
export const INHALT = [
  "CREATE TABLE vorlage (id INTEGER PRIMARY KEY, text TEXT, cent INTEGER, quote REAL, daten BLOB)",
  "INSERT INTO vorlage VALUES (1, 'Grüße aus Äußerland — ✓', 123456789012, 0.5, x'0001feff')",
  "INSERT INTO vorlage VALUES (2, NULL, -5, NULL, NULL)",
] as const;

/** Was beide Seiten beim Lesen sehen müssen (BLOB als Zahlenliste, wie über die Naht). */
export const ERWARTET = [
  { id: 1, text: "Grüße aus Äußerland — ✓", cent: 123456789012, quote: 0.5, daten: [0, 1, 254, 255] },
  { id: 2, text: null, cent: -5, quote: null, daten: null },
];

export const LESEN = "SELECT id, text, cent, quote, daten FROM vorlage ORDER BY id";
