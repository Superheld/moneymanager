// Die Sicherung des Servers: der Port aus `application/sicherung.ts` auf Dateien im
// Datenverzeichnis, und der Zeitgeber, der sie einmal je Tag im Betrieb anlegt.
//
// **Dieselben Regeln wie die App** (`src-tauri/src/sicherung.rs`), nicht eine zweite
// Erfindung: Name `<stamm>-<JJJJ-MM-TT>.db` im Ordner `sicherungen/`, eine Sicherung je Tag
// wird nie überschrieben (der frühere Stand des Tages ist der, in dem eine inzwischen
// kaputtgegangene Änderung noch nicht steckt), und welche bleiben, rechnet der Kern
// (`core/sicherung/rotation.ts`) über `sicherungPflegen`.
//
// **Wie die Kopie entsteht: `VACUUM INTO` auf der offenen Verbindung — gemessen, nicht
// vermutet.** Es schreibt einen in sich stimmigen Stand unter Einschluss des WAL und
// verschlüsselt ihn mit dem Schlüssel der Verbindung (SQLCipher 4, wie die Datenbank selbst).
// Zwei Wege sind es nicht:
//  • `db.backup()` der Bibliothek bricht ab („incompatible source and target"): sie
//    schriebe ein Ziel OHNE Chiffre, und die Sicherung läge im Klartext da.
//  • Eine Dateikopie nähme das WAL nicht mit, solange die Verbindung offen ist.
// `server/sicherung.test.ts` hält die Messung fest: ohne Schlüssel nicht lesbar, kein
// „SQLite format 3"-Kopf, mit dem Schlüssel offen und vollständig.
//
// **Unter der Warteschlange.** Das Anlegen läuft in `exklusiv`: kein Schreibvorgang
// dazwischen, und eine Kopie, die einen halben Stand zeigt, kann es nicht geben.

import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Database } from "better-sqlite3-multiple-ciphers";
import { sicherungPflegen, type SicherungPort } from "../src/application/sicherung";

/** Unterhalb des Verzeichnisses der Datenbank, wie in der App unter dem Datenverzeichnis. */
const ORDNER = "sicherungen";

/** Genau `JJJJ-MM-TT` — die Form, nicht der Kalender (wie `ist_stichtag` in Rust). */
export function istStichtag(text: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(text);
}

/** `moneymanager.db` + `2026-08-26` -> `moneymanager-2026-08-26.db`. */
export function sicherungsname(datei: string, stichtag: string): string {
  const name = basename(datei);
  return `${name.endsWith(".db") ? name.slice(0, -3) : name}-${stichtag}.db`;
}

/** Aus einem Dateinamen wieder der Stichtag — `null` für jede Datei, die nicht von uns stammt und die wir nie löschen dürfen. */
function stichtagAus(name: string, datei: string): string | null {
  const stamm = sicherungsname(datei, "").slice(0, -3); // `<stamm>-`
  if (!name.startsWith(stamm) || !name.endsWith(".db")) return null;
  const rest = name.slice(stamm.length, -3);
  return istStichtag(rest) ? rest : null;
}

/** Wo die Sicherungen zu dieser Datenbank liegen. */
export function sicherungsordner(datei: string): string {
  return join(dirname(datei), ORDNER);
}

/**
 * Der Port auf Dateien. `exklusiv` ist der Zugang zur Verbindung in der Warteschlange
 * (`KnotenDatenbank.exklusiv`); `meldung` bekommt nur den Dateinamen der Sicherung.
 */
export function sicherungPort(
  datei: string,
  exklusiv: <T>(arbeit: (roh: Database) => T) => Promise<T>,
  meldung: (text: string) => void = (t) => console.log(t),
): SicherungPort {
  const ordner = sicherungsordner(datei);
  return {
    async anlegen(stichtag) {
      if (!istStichtag(stichtag)) throw new Error("Kein Stichtag (JJJJ-MM-TT).");
      const name = sicherungsname(datei, stichtag);
      const ziel = join(ordner, name);
      if (existsSync(ziel)) return false;
      // 0700 wie das Datenverzeichnis; `umask` ist in `starten` gesetzt, das gilt auch für die Datei.
      mkdirSync(ordner, { recursive: true, mode: 0o700 });
      // Erst daneben schreiben, dann umbenennen: ein Abbruch mittendrin hinterlässt nie eine
      // Datei, die der nächste Lauf für die Sicherung des Tages hält.
      const vorlaeufig = join(ordner, `.${name}.tmp`);
      rmSync(vorlaeufig, { force: true });
      try {
        await exklusiv((roh) => {
          // Das Ziel ist ein Parameter, kein eingesetzter Text: `VACUUM INTO ?` — wie in Rust.
          roh.prepare("VACUUM INTO ?").run(vorlaeufig);
        });
        renameSync(vorlaeufig, ziel);
      } catch (fehler) {
        rmSync(vorlaeufig, { force: true });
        throw fehler;
      }
      meldung(`Sicherung angelegt: ${name}`);
      return true;
    },

    async auflisten() {
      if (!existsSync(ordner)) return [];
      return readdirSync(ordner)
        .map((n) => stichtagAus(n, datei))
        .filter((s): s is string => s !== null);
    },

    async entfernen(stichtage) {
      let weg = 0;
      for (const stichtag of stichtage) {
        // Über denselben Weg wie das Auflisten: ein Stichtag, der das Schema nicht erfüllt,
        // erzeugt gar keinen Dateinamen.
        if (!istStichtag(stichtag)) continue;
        const pfad = join(ordner, sicherungsname(datei, stichtag));
        if (!existsSync(pfad)) continue;
        rmSync(pfad);
        weg++;
      }
      return weg;
    },
  };
}

/** Wie oft nachgesehen wird, ob für den Tag schon eine Sicherung da ist. Das Nachsehen ist ein Verzeichnislesen. */
export const PRUEFINTERVALL_MS = 15 * 60 * 1000;

export interface Tagessicherung {
  /** Ob für den heutigen Stichtag eine Sicherung vorliegt. */
  heuteGesichert(): Promise<boolean>;
  /** Beendet den Zeitgeber. Wartet auf einen gerade laufenden Lauf. */
  beenden(): Promise<void>;
}

/**
 * Der Zeitgeber im Betrieb: sichert höchstens einmal je Kalendertag, wenn es für den Tag
 * noch keine gibt. Kein externer Dienst — der Server läuft wochenlang, und ein Start je
 * Tag, wie ihn die App hat, gibt es hier nicht.
 *
 * Ein Fehlschlag bleibt ein Eintrag im Log und hält nichts an; beim nächsten Takt wird es
 * wieder versucht. `heute` ist der Stichtag in Berlin (`mcp/heute.ts`), die Uhr kommt von
 * aussen. Der Timer hält den Prozess nicht am Leben (`unref`) und wird beim Herunterfahren
 * beendet.
 */
export function tagessicherungStarten(
  port: SicherungPort,
  heute: () => string,
  optionen: { intervallMs?: number; fehler?: (text: string) => void } = {},
): Tagessicherung {
  const fehler = optionen.fehler ?? ((t) => console.error(t));
  let laeuft: Promise<void> | null = null;

  const lauf = (): Promise<void> => {
    // Zwei Takte dürfen sich nicht überlappen: ein langer Lauf wird nicht doppelt gestartet.
    if (laeuft) return laeuft;
    laeuft = (async () => {
      try {
        await sicherungPflegen(port, heute());
      } catch (e) {
        // Nur die Art des Fehlers, keine Meldung von SQLite: die kann Pfade tragen.
        fehler(`Tagessicherung nicht möglich (${e instanceof Error ? e.name : "unbekannt"}).`);
      } finally {
        laeuft = null;
      }
    })();
    return laeuft;
  };

  const timer = setInterval(() => void lauf(), optionen.intervallMs ?? PRUEFINTERVALL_MS);
  timer.unref();

  return {
    async heuteGesichert() {
      return (await port.auflisten()).includes(heute());
    },
    async beenden() {
      clearInterval(timer);
      if (laeuft) await laeuft;
    },
  };
}
