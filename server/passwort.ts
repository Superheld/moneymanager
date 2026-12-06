// Das Server-Passwort: der zweite Riegel für die Aktionen, die Zugang zum Bestand vergeben.
//
// **Wozu ein Passwort, wenn das Gerät schon freigegeben ist.** Ein Gerät mit dem Recht
// `verwalten` kann Geräte freigeben und Agenten anlegen — es kann also jedem den Bestand
// öffnen. Ein gestohlenes, entsperrtes Handy wäre damit mehr als ein Lesezugang: der Dieb
// vergäbe sich einen eigenen, den man nicht mehr findet. Das Passwort steht NICHT auf dem
// Gerät (es ist kein Token, keine Einstellung), sondern im Kopf des Betreibers und wird für
// genau die heiklen Aktionen jedes Mal neu abgefragt: Verwalter ernennen oder entziehen,
// Rechte ändern, Agent anlegen — und mit Stufe 3b Geheimnisse setzen.
//
// **Festgelegt wird es nur am Server** (`node server.mjs passwort-setzen`, `befehle.ts`), nie
// über das Netz: ein Weg, das Passwort aus der App zu setzen, wäre ein Weg, es mit einem
// gestohlenen Gerät zu ersetzen. Es kommt nie als Argument (stünde in der Prozessliste) und
// nie aus der Umgebung (stünde in `docker inspect`), sondern von einem Terminal ohne Echo
// oder aus stdin.
//
// **scrypt statt SHA-256.** Ein Passwort ist kurz und von Menschen gewählt; ohne Dehnung
// liesse es sich bei einem Datenbankdieb in Sekunden raten (anders als ein Token mit 32
// zufälligen Bytes, `geraete.ts`). scrypt ist speicherhart und steckt in `node:crypto`,
// ohne Abhängigkeit. Die Parameter (N = 2^16, r = 8, p = 2) sind die zweite Empfehlung von
// OWASP für scrypt: 64 MiB je Prüfung. Der Container hat 512 MiB (`compose.beispiel.yaml`), eine
// Prüfung kostet also nicht den Server — und mehr als wenige gleichzeitig gibt es nicht,
// weil Fehlversuche begrenzt sind (`sperre.ts`). Die Parameter stehen im gespeicherten Wert;
// wer sie später erhöht, entwertet kein bestehendes Passwort, es wird beim nächsten
// Setzen neu gehasht.
//
// **Der Vergleich ist zeitkonstant** (`timingSafeEqual` über zwei gleich lange Ableitungen):
// wer die Antwortzeit misst, lernt nichts über die Übereinstimmung.
//
// **Ohne gesetztes Passwort sind die heiklen Aktionen gesperrt** — nicht offen. „Noch keins
// gesetzt" darf nie „keine Prüfung" heissen: ein frisch aufgesetzter Server mit einem
// Verwaltungsgerät hätte sonst genau die Lücke, die das Passwort schliessen soll.

import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";
import type { Datenbankzugang } from "../src/adapters/persistence/naht";
import { geheimnisLesen, geheimnisSetzen } from "./geheimnisse";

export const GEHEIMNIS_PASSWORT = "passwort";
export const PASSWORT_MIN = 12;
export const PASSWORT_MAX = 256;

export interface ScryptParameter {
  readonly N: number;
  readonly r: number;
  readonly p: number;
}

export const SCRYPT_STANDARD: ScryptParameter = { N: 2 ** 16, r: 8, p: 2 };

/**
 * Was beim Prüfen höchstens zugelassen wird. Die Parameter kommen aus der Datenbank; eine
 * zerstörte oder untergeschobene Zeile mit N = 2^30 soll den Server nicht in den Speicher
 * zwingen, sondern als falsch gelten.
 */
const SCRYPT_GRENZE = { N: 2 ** 18, r: 16, p: 8 };
const MAX_SPEICHER = 256 * 1024 * 1024;
const SCHLUESSEL_LAENGE = 32;
const SALZ_LAENGE = 16;

/** Ein Fehler, dessen Text für den Betreiber bestimmt ist. */
export class PasswortFehler extends Error {
  constructor(meldung: string) {
    super(meldung);
    this.name = "PasswortFehler";
  }
}

function ableiten(passwort: string, salz: Buffer, parameter: ScryptParameter): Promise<Buffer> {
  const optionen: ScryptOptions = { N: parameter.N, r: parameter.r, p: parameter.p, maxmem: MAX_SPEICHER };
  return new Promise((erfuellt, abgelehnt) => {
    // NFKC: dasselbe Passwort in zwei Unicode-Schreibweisen (ä als ein Zeichen oder als a und
    // Trema) soll dasselbe Passwort sein, sonst passt es auf einem Gerät und auf dem anderen nicht.
    scrypt(passwort.normalize("NFKC"), salz, SCHLUESSEL_LAENGE, optionen, (fehler, schluessel) =>
      fehler ? abgelehnt(fehler) : erfuellt(schluessel),
    );
  });
}

/** Prüft ein Passwort auf das, was der Betreiber tippen kann: Länge, sonst nichts. */
export function passwortGeeignet(passwort: string): void {
  if ([...passwort].length < PASSWORT_MIN) throw new PasswortFehler(`Das Passwort muss mindestens ${PASSWORT_MIN} Zeichen lang sein.`);
  if (passwort.length > PASSWORT_MAX) throw new PasswortFehler(`Das Passwort darf höchstens ${PASSWORT_MAX} Zeichen lang sein.`);
}

/** `scrypt$N$r$p$salz$hash` — Salz und Hash in Base64, die Parameter lesbar davor. */
export async function passwortHash(passwort: string, parameter: ScryptParameter = SCRYPT_STANDARD): Promise<string> {
  const salz = randomBytes(SALZ_LAENGE);
  const hash = await ableiten(passwort, salz, parameter);
  return ["scrypt", parameter.N, parameter.r, parameter.p, salz.toString("base64"), hash.toString("base64")].join("$");
}

/** `true` nur, wenn das Passwort zum gespeicherten Wert passt; ein unlesbarer Wert gilt als falsch. */
export async function passwortStimmt(gespeichert: string, passwort: string): Promise<boolean> {
  const teile = gespeichert.split("$");
  if (teile.length !== 6 || teile[0] !== "scrypt") return false;
  const [N, r, p] = [Number(teile[1]), Number(teile[2]), Number(teile[3])];
  const ok = (w: number, grenze: number) => Number.isInteger(w) && w >= 1 && w <= grenze;
  if (!ok(N, SCRYPT_GRENZE.N) || !ok(r, SCRYPT_GRENZE.r) || !ok(p, SCRYPT_GRENZE.p) || (N & (N - 1)) !== 0) return false;
  const salz = Buffer.from(teile[4]!, "base64");
  const erwartet = Buffer.from(teile[5]!, "base64");
  if (salz.length === 0 || erwartet.length !== SCHLUESSEL_LAENGE) return false;
  let abgeleitet: Buffer;
  try {
    abgeleitet = await ableiten(passwort, salz, { N, r, p });
  } catch {
    // Parameter, die scrypt ablehnt (zu viel Speicher): falsch, nicht „Fehler im Programm".
    return false;
  }
  return timingSafeEqual(abgeleitet, erwartet);
}

/** Setzt das Server-Passwort (ersetzt ein früheres). Nur der Befehl am Server ruft das. */
export async function passwortSetzen(
  db: Datenbankzugang,
  passwort: string,
  jetzt: Date,
  parameter: ScryptParameter = SCRYPT_STANDARD,
): Promise<void> {
  passwortGeeignet(passwort);
  await geheimnisSetzen(db, GEHEIMNIS_PASSWORT, await passwortHash(passwort, parameter), jetzt);
}

export async function passwortGesetzt(db: Datenbankzugang): Promise<boolean> {
  return (await geheimnisLesen(db, GEHEIMNIS_PASSWORT)) !== null;
}

export type Passwortbefund = "ok" | "falsch" | "nichtGesetzt";

/** Prüft ein Passwort gegen das gesetzte. Ohne gesetztes: `nichtGesetzt` — nie `ok`. */
export async function passwortPruefen(db: Datenbankzugang, passwort: string): Promise<Passwortbefund> {
  const gespeichert = await geheimnisLesen(db, GEHEIMNIS_PASSWORT);
  if (gespeichert === null) return "nichtGesetzt";
  return (await passwortStimmt(gespeichert, passwort)) ? "ok" : "falsch";
}
