// Die Geheimnisse des Bankabrufs auf dem Server: die Produktnummer der DK und die PIN je
// Bankzugang (Stufe 3b).
//
// **Die Namen stehen hier und nur hier** (`geheimnisse.ts`: eine Suche nach dem Namen findet
// jeden Zugriff). Die Produktnummer ist EIN Eintrag, die PIN hängt an der Kennung des
// Bankzugangs: ein Zugang, ein Eintrag, und wer den Zugang löscht, löscht ihn mit
// (`schnitt.ts`).
//
// **Die PIN liegt hier im Klartext in der verschlüsselten Datenbank — eine bewusste
// Ausnahme von „die PIN lebt nur in der Sitzung“, NUR für den Server.** Ein nächtlicher
// Abruf hat keinen Menschen, der sie tippt; ein Hash nützte nichts, denn die PIN muss der
// Bank GESENDET werden, nicht geprüft. Die Desktop-App bleibt bei der Regel. Was die
// Ausnahme begrenzt: nur schreiben (nie anzeigen, nie über einen Aufruf, eine Liste, `ich`,
// `/mcp` oder ein Protokoll zurück), nur mit Recht UND Server-Passwort, nur in der
// verschlüsselten Datei, nie in einem Export. Gelesen wird sie allein von `pinLesen` — für
// den Abruf auf dem Server (Stufe 3c) —, und das ist kein Endpunkt.
//
// **Die Produktnummer braucht die Ausnahme nicht** (sie geht bei jeder Anmeldung im
// Klartext an die Bank), hat aber dieselben Wege: der Betreiber trägt seine eigene ein, der
// Server bringt keine mit (`server/CLAUDE.md`).

import type { Datenbankzugang } from "../src/adapters/persistence/naht";
import { geheimnisLesen, geheimnisLoeschen, geheimnisSetzen, geheimnisStaende } from "./geheimnisse";

/** Der Name des Eintrags der Produktnummer. */
export const GEHEIMNIS_PRODUKTNUMMER = "dk.produktnummer";

const PIN_PRAEFIX = "bankzugang.pin.";

/** Der Name des Eintrags der PIN dieses Bankzugangs. */
export const pinName = (zugangId: string): string => `${PIN_PRAEFIX}${zugangId}`;

/** Die Grenze fängt Unsinn (ein eingefügter Absatz), nicht eine zu lange echte Nummer. */
export const PRODUKTNUMMER_MAX = 100;
/** PINs sind kurz; 255 ist reichlich und hält ein Feld mit eingefügtem Text draussen. */
export const PIN_MAX = 255;

// Steuerzeichen (auch Zeilenumbruch und Tabulator) und Zeilen-/Absatztrenner: ein Wert mit
// ihnen ist ein eingefügter Fehler, nie eine Nummer oder PIN, und gelangte sonst in
// Protokolle und Nachrichten an die Bank.
const UNZULAESSIG = /[\p{Cc}\p{Zl}\p{Zp}]/u;

/**
 * Die Produktnummer in Form: Text, nach dem Kürzen des Rand-Leerraums nicht leer, höchstens
 * `PRODUKTNUMMER_MAX`, ohne Steuerzeichen. Gibt den Wert OHNE Rand-Leerraum zurück (beim
 * Einfügen aus einer Mail bleibt oft einer hängen), sonst `null`. Ob die Bank sie annimmt,
 * kann nur sie sagen.
 */
export function produktnummerGeprueft(wert: unknown): string | null {
  if (typeof wert !== "string") return null;
  const t = wert.trim();
  return t.length > 0 && t.length <= PRODUKTNUMMER_MAX && !UNZULAESSIG.test(t) ? t : null;
}

/**
 * Die PIN in Form: Text, nicht leer, höchstens `PIN_MAX`, ohne Steuerzeichen. NICHT
 * gekürzt: eine PIN mit einem Leerzeichen am Rand ist eine andere PIN.
 */
export function pinGeprueft(wert: unknown): string | null {
  return typeof wert === "string" && wert.length > 0 && wert.length <= PIN_MAX && !UNZULAESSIG.test(wert) ? wert : null;
}

export const produktnummerSetzen = (db: Datenbankzugang, wert: string, jetzt: Date) => geheimnisSetzen(db, GEHEIMNIS_PRODUKTNUMMER, wert, jetzt);
export const produktnummerLoeschen = (db: Datenbankzugang) => geheimnisLoeschen(db, GEHEIMNIS_PRODUKTNUMMER);
export const pinSetzen = (db: Datenbankzugang, zugangId: string, wert: string, jetzt: Date) => geheimnisSetzen(db, pinName(zugangId), wert, jetzt);
export const pinLoeschen = (db: Datenbankzugang, zugangId: string) => geheimnisLoeschen(db, pinName(zugangId));

/**
 * Die hinterlegte Produktnummer, oder `null`. **Nur für den Server selbst**: der Abruf
 * (Stufe 3c) baut damit seinen FinTS-Adapter. Kein Endpunkt, kein Werkzeug und kein
 * Aufruf der Leitung ruft das — `bankgeheimnisse.test.ts` sucht den Wert in allen Antworten.
 */
export const produktnummerLesen = (db: Datenbankzugang): Promise<string | null> => geheimnisLesen(db, GEHEIMNIS_PRODUKTNUMMER);

/** Die hinterlegte PIN dieses Bankzugangs, oder `null`. Nur für den Abruf auf dem Server, wie `produktnummerLesen`. */
export const pinLesen = (db: Datenbankzugang, zugangId: string): Promise<string | null> => geheimnisLesen(db, pinName(zugangId));

/** Was die Verwaltung über die Geheimnisse sagt: ob und seit wann — nie was. */
export interface GeheimnisAuskunft {
  readonly produktnummerSeit: string | null;
  readonly pins: readonly { readonly zugang: string; readonly seit: string }[];
}

export async function auskunftGeben(db: Datenbankzugang): Promise<GeheimnisAuskunft> {
  // Die Zugänge kommen aus ihrer Tabelle, nicht aus den Geheimnissen: eine PIN ohne Zugang
  // (sollte es nicht geben, `schnitt.ts`) taucht so nicht als Eintrag auf, den man nicht zuordnen kann.
  const zugaenge = await db.select<{ id: string }[]>("SELECT id FROM bankzugang ORDER BY bezeichnung");
  const staende = await geheimnisStaende(db, [GEHEIMNIS_PRODUKTNUMMER, ...zugaenge.map((z) => pinName(z.id))]);
  return {
    produktnummerSeit: staende.get(GEHEIMNIS_PRODUKTNUMMER) ?? null,
    pins: zugaenge.flatMap((z) => {
      const seit = staende.get(pinName(z.id));
      return seit ? [{ zugang: z.id, seit }] : [];
    }),
  };
}

/** Gibt es diesen Bankzugang? Eine PIN für einen unbekannten Zugang wird nicht angenommen. */
export async function zugangVorhanden(db: Datenbankzugang, zugangId: string): Promise<boolean> {
  const zeilen = await db.select<{ id: string }[]>("SELECT id FROM bankzugang WHERE id = $1", [zugangId]);
  return zeilen.length > 0;
}
