// Der Inhalt der beiden Exporte, verdrahtet mit den Repositories — und nichts sonst.
//
// **Warum diese Datei existiert.** Der INHALT beider Exporte entsteht in der Anwendung
// (`konfigurationExportieren`, `bestandExportieren`); Rust schreibt nur die fertige Zeichenkette
// in eine Datei (`export_schreiben`). Der Server hat kein Rust und braucht den Inhalt trotzdem,
// und zwar genau denselben. Statt die Verdrahtung ein zweites Mal zu bauen, steht sie hier
// einmal: `dienste.ts` ruft sie mit dem Tauri-Ziel (Datei im Download-Ordner), der Server mit
// einem Ziel, das nur festhält, was geschrieben WÜRDE (`exportdateiErzeugen`).
//
// **Das Ziel ist die Naht.** Beide Use-Cases enden in `ziel.schreiben(name, inhalt)`. Wer dort
// einen anderen Port einsetzt, bekommt denselben Namen und denselben Inhalt, ohne dass ein
// Use-Case oder die Form einer der Dateien davon wüsste. Eine zweite Implementierung der Form
// auf dem Server wäre die Art Kopie, die beim nächsten Feld stillschweigend auseinanderläuft.
//
// **Hier liegt nichts, was geheim ist.** Beide Exporte lesen nur die Repositories der
// Haushaltsdaten; `einstellung`, `geraet`, `server_geheimnis` und die Passkeys hat keiner der
// Use-Cases in der Hand, und `server/export.test.ts` hält das für den Server fest.

import { bestandExportieren } from "../../application/bestandsexport";
import { konfigurationExportieren } from "../../application/konfiguration";
import type { ExportZiel, Exportart } from "../../application/export";
import { sqliteLedgerRepository } from "./sqliteLedgerRepository";
import { sqliteUmsatzRepository } from "./sqliteImportRepositories";
import { sqliteVertragRepository } from "./sqliteVertragRepository";
import { sqliteVertragszuordnungRepository } from "./sqliteVertragZuordnungRepositories";
import {
  sqliteKategorieRepository,
  sqlitePersonRepository,
  sqliteZahlungskontoRepository,
} from "./sqliteStammdatenRepositories";

/** Die Konfiguration an ein Ziel geben. */
export function konfigurationAusgeben(ziel: ExportZiel, erzeugt: Date, bestand: string): Promise<string> {
  return konfigurationExportieren(sqliteKategorieRepository, ziel, erzeugt, bestand);
}

/** Den Bestand an ein Ziel geben. */
export function bestandAusgeben(ziel: ExportZiel, erzeugt: Date, bestand: string): Promise<string> {
  return bestandExportieren(
    {
      ledger: sqliteLedgerRepository,
      umsaetze: sqliteUmsatzRepository,
      konten: sqliteZahlungskontoRepository,
      personen: sqlitePersonRepository,
      vertraege: sqliteVertragRepository,
      vertragszuordnungen: sqliteVertragszuordnungRepository,
      kategorien: sqliteKategorieRepository,
    },
    ziel,
    erzeugt,
    bestand,
  );
}

/** Eine Exportdatei im Speicher: so, wie sie geschrieben würde, aber nicht geschrieben. */
export interface Exportdatei {
  readonly art: Exportart;
  /** Der Dateiname, mit dem die Datei geschrieben würde — er trägt die Art (`exportDateiname`). */
  readonly name: string;
  readonly inhalt: string;
  readonly typ: "application/json";
}

/**
 * Erzeugt die Datei, ohne sie irgendwohin zu schreiben. Für den Server: die Datei gehört auf
 * das Gerät, das sie anfordert, nicht auf den Server.
 */
export async function exportdateiErzeugen(art: Exportart, erzeugt: Date, bestand: string): Promise<Exportdatei> {
  const festgehalten: { name: string; inhalt: string }[] = [];
  const ziel: ExportZiel = {
    schreiben: async (name, inhalt) => {
      festgehalten.push({ name, inhalt });
      return name;
    },
  };
  await (art === "konfiguration" ? konfigurationAusgeben : bestandAusgeben)(ziel, erzeugt, bestand);
  // Ein Use-Case, der nichts schreibt, wäre ein Fehler im Use-Case, kein leerer Export.
  if (festgehalten.length !== 1) throw new Error(`Der Export ${art} hat ${festgehalten.length} Dateien erzeugt, erwartet war eine.`);
  const [f] = festgehalten;
  return { art, name: f.name, inhalt: f.inhalt, typ: "application/json" };
}
