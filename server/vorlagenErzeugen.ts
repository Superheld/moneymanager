// Schreibt die Vorlage der Node-Seite neu (`server/vorlagen/von-node.sqlcipher`).
//
//     npx vite-node server/vorlagenErzeugen.ts      (im Wurzelverzeichnis des Projekts)
//
// Nur auf Anweisung: die Vorlagen sind feste Dateien, damit jede Seite die Datei der
// ANDEREN liest. Warum, steht im Kopf von `src-tauri/src/vorlagen.rs`.

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { datenbankOeffnen } from "./datenbank";
import { schluesselAusCode } from "./schluessel";
import { INHALT, TESTCODE, VORLAGENORDNER } from "./vorlagen";

const ziel = join(VORLAGENORDNER, "von-node.sqlcipher");
mkdirSync(VORLAGENORDNER, { recursive: true });
for (const endung of ["", "-wal", "-shm"]) rmSync(ziel + endung, { force: true });

const db = datenbankOeffnen(ziel, schluesselAusCode(TESTCODE), true);
for (const sql of INHALT) await db.execute(sql);
// Eine einzelne Datei, kein WAL: die Vorlage soll als eine Datei im Repo liegen.
await db.exklusiv((roh) => roh.pragma("journal_mode=DELETE"));
await db.schliessen();
console.log(`${ziel} geschrieben.`);
