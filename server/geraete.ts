// Die Geräte, die am Server angemeldet sind: anmelden, freigeben, prüfen, widerrufen.
//
// **Warum Gerätetoken mit Freigabe am Server.** Der Server hat keinen Nutzer, der sich mit
// einer Passphrase ausweist (die Hülle der App gibt es hier nicht, siehe `CLAUDE.md`), und
// er steht in einem Netz (Tailscale), das nur sagt, WER den Port erreicht, nicht WOZU. Ein
// Gerät meldet sich deshalb selbst an und bekommt ein Token — aber es ist erst gültig, wenn
// es freigegeben ist: am Server (`geraete freigeben <code>`, per `docker exec`) oder von
// einem Gerät mit dem Recht `verwalten` (`verwaltung.ts`), das den Code vom Bildschirm des
// neuen Geräts abliest. Das erste Gerät kann sich so nicht selbst freigeben, und genau das
// ist der Zweck: wer nur den Port erreicht, hat ein wartendes Token, das nichts darf. Und
// das erste Verwaltungsgerät bestimmt der Betreiber am Server (`freigeben --verwalter`).
//
// **Nur der Hash wird gespeichert.** Das Token ist 32 zufällige Bytes; wer die Datenbank
// ohne Schlüssel hat, hat nichts, und wer sie MIT Schlüssel hat, kann sich damit trotzdem
// nicht als Gerät ausgeben. Weil das Token selbst schon zufällig und lang ist, braucht der
// Hash keinen Salz und keine Dehnung (anders als eine Passphrase), und die Suche über den
// Hash ist kein Zeitkanal: wer ihn belauscht, lernt nichts über das Token.
//
// **Der Freigabecode ist keine Anmeldung.** Er ist ein kurzer Name für ein wartendes Gerät,
// den der Betreiber vom Bildschirm des Geräts abliest und eintippt. Er steht in keinem
// Protokoll und wird mit der Freigabe gelöscht. Erraten lässt er sich nicht ANONYM: die
// Freigabe gibt es nur an der Kommandozeile des Servers oder von einem Verwaltungsgerät,
// und dort ist das Raten begrenzt (`sperre.ts`).

import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import type { Datenbankzugang } from "../src/adapters/persistence/naht";
import {
  GERAETE_RECHTE_NAMEN,
  istGeraeteRecht,
  istRecht,
  RECHTE_NAMEN,
  type GeraeteRecht,
  type Recht,
} from "./mcp/rechte";

/** Höchstens so viele Geräte warten gleichzeitig. Wer den Port erreicht, kann sonst die Tabelle füllen. */
export const MAX_WARTENDE = 5;
/** So lange wartet ein Gerät auf seine Freigabe, danach ist es verfallen. */
export const WARTEZEIT_MS = 60 * 60 * 1000;
/** `zuletzt_am` wird höchstens so oft fortgeschrieben — nicht bei jedem Aufruf ein Schreibzugriff. */
const ZULETZT_MINDESTABSTAND_MS = 60 * 1000;
const MAX_NAME = 60;

// Ohne 0, 1, I und O: der Code wird vom Bildschirm abgelesen und getippt.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LAENGE = 6;

/** Ein Fehler, dessen Text für den Betreiber oder das Gerät bestimmt ist (kein Wert aus dem Bestand). */
export class GeraeteFehler extends Error {
  constructor(
    meldung: string,
    readonly art: "zuViele" | "ungueltig" | "unbekannt" | "letzterVerwalter",
  ) {
    super(meldung);
    this.name = "GeraeteFehler";
  }
}

export interface Angemeldet {
  readonly token: string;
  /** Mit Strich lesbar gemacht („ABC-DEF"); beim Freigeben ist der Strich gleichgültig. */
  readonly freigabecode: string;
}

/** Ein Zugang ist ein Gerät (App, Handy: die Leitung) oder ein Agent (`/mcp`) — nie beides. */
export type Zugangsart = "geraet" | "agent";

/**
 * Wie sich ein Gerät angemeldet hat. `fenster`: mit Cookie, im Browser (`cookie: true`);
 * es entsperrt sich mit einem Passkey und darf nie mit dem Token im Kopf rufen. `app`: das
 * Token im Kopf, die Desktop-App. `null` in der Datenbank: vor Migration 95 angelegt, die
 * Art ist unbekannt (`passkey.ts` stuft es beim ersten Cookie-Aufruf zum Fenster hoch).
 */
export type Eingang = "app" | "fenster";

export interface GeraeteZeile {
  readonly id: string;
  readonly name: string;
  readonly art: Zugangsart;
  /** Bei einem Agenten aus dem Katalog der Agenten, bei einem Gerät aus dem der Geräte. */
  readonly rechte: readonly (Recht | GeraeteRecht)[];
  readonly zustand: "wartend" | "freigegeben" | "widerrufen" | "verfallen";
  readonly angelegtAm: string;
  readonly freigegebenAm: string | null;
  readonly zuletztAm: string | null;
  readonly widerrufenAm: string | null;
  readonly eingang: Eingang | null;
  /** Wie viele Passkeys das Gerät hat. Nur für ein Fenster-Gerät von Belang. */
  readonly passkeys: number;
}

export function tokenHash(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function codeNormieren(roh: string): string {
  return roh.toUpperCase().replace(/[\s-]/g, "");
}

function neuerCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LAENGE; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

function nameGepruefft(roh: unknown): string {
  if (typeof roh !== "string") throw new GeraeteFehler("Der Gerätename fehlt.", "ungueltig");
  const name = roh.trim();
  // Steuerzeichen nicht: der Name steht später in der Ausgabe des Betreibers, und ein
  // Escape-Zeichen darin wäre ein Befehl an sein Terminal.
  if (name.length === 0 || name.length > MAX_NAME || /[\u0000-\u001f\u007f-\u009f]/.test(name)) {
    throw new GeraeteFehler(`Der Gerätename muss 1 bis ${MAX_NAME} Zeichen lang sein, ohne Steuerzeichen.`, "ungueltig");
  }
  return name;
}

const vor = (jetzt: Date, ms: number) => new Date(jetzt.getTime() - ms).toISOString();

/**
 * Legt ein wartendes Gerät an. Verfallene Wartende werden dabei abgeräumt, und die Grenze
 * für gleichzeitig Wartende gilt in EINEM Statement: erst zählen und dann einfügen hiesse,
 * dass zwei gleichzeitige Anmeldungen beide durchkommen.
 */
export async function anmelden(
  db: Datenbankzugang,
  geraetename: unknown,
  jetzt: Date,
  eingang: Eingang = "app",
): Promise<Angemeldet> {
  const name = nameGepruefft(geraetename);
  const grenze = vor(jetzt, WARTEZEIT_MS);
  await db.execute("DELETE FROM geraet WHERE freigegeben_am IS NULL AND widerrufen_am IS NULL AND angelegt_am <= $1", [grenze]);

  for (let versuch = 0; versuch < 5; versuch++) {
    const token = randomBytes(32).toString("base64url");
    const code = neuerCode();
    try {
      const wirkung = await db.execute(
        `INSERT INTO geraet (id, name, token_hash, freigabecode, angelegt_am, eingang)
         SELECT $1, $2, $3, $4, $5, $7
          WHERE (SELECT COUNT(*) FROM geraet WHERE freigegeben_am IS NULL AND widerrufen_am IS NULL) < $6`,
        [randomUUID(), name, tokenHash(token), code, jetzt.toISOString(), MAX_WARTENDE, eingang],
      );
      if (wirkung.rowsAffected === 0) {
        throw new GeraeteFehler("Es warten schon zu viele Geräte auf ihre Freigabe.", "zuViele");
      }
      return { token, freigabecode: `${code.slice(0, 3)}-${code.slice(3)}` };
    } catch (fehler) {
      if (fehler instanceof GeraeteFehler) throw fehler;
      // Ein doppelter Code ist der einzige Fehler, den ein neuer Versuch behebt; alles andere
      // (Datenbank weg, Tabelle fehlt) soll nicht fünfmal laufen.
      if (!/UNIQUE/i.test(String((fehler as Error)?.message))) throw fehler;
    }
  }
  throw new Error("Kein freier Freigabecode gefunden.");
}

export interface Zugang<R extends string = Recht> {
  readonly id: string;
  readonly name: string;
  readonly rechte: readonly R[];
  /** Wie sich das Gerät angemeldet hat; bei einem Agenten ohne Belang. */
  readonly eingang: Eingang | null;
}

/**
 * Die Rechte aus der Spalte, gegen den Katalog der ART. Was nicht (mehr) darin steht, fällt
 * weg: ein Recht, das der Code nicht kennt — oder das zu einer anderen Art gehört —, darf
 * nichts erlauben (fail closed). Ein Agent mit `verwalten` in der Spalte verwaltet nichts.
 */
function rechteLesen<R extends string>(roh: string, istGueltig: (wert: string) => wert is R): R[] {
  try {
    const liste: unknown = JSON.parse(roh);
    return Array.isArray(liste) ? liste.filter((r): r is R => typeof r === "string" && istGueltig(r)) : [];
  } catch {
    return [];
  }
}

const rechteDerArt = (roh: string, art: Zugangsart): (Recht | GeraeteRecht)[] =>
  art === "agent" ? rechteLesen(roh, istRecht) : rechteLesen(roh, istGeraeteRecht);

/**
 * Der Zugang der ART `art`, wenn das Token zu einem freigegebenen, nicht widerrufenen
 * gehört — sonst `null`, ohne zu sagen, welcher der Fälle vorlag.
 *
 * **Die Art gehört in die Abfrage, nicht dahinter.** Ein Agent-Token gilt nur für `/mcp`,
 * ein Gerätetoken nur für die Leitung; wer es am falschen Eingang zeigt, bekommt dieselbe
 * Antwort wie bei jedem unbekannten Token (siehe `leitung.ts`, `mcp/eingang.ts`).
 */
async function zugangLesen(
  db: Datenbankzugang,
  token: string,
  art: Zugangsart,
  jetzt: Date,
): Promise<{ id: string; name: string; rechteRoh: string; eingang: Eingang | null } | null> {
  const zeilen = await db.select<{ id: string; name: string; rechte: string; zuletzt_am: string | null; eingang: Eingang | null }[]>(
    `SELECT id, name, rechte, zuletzt_am, eingang FROM geraet
      WHERE token_hash = $1 AND art = $2 AND freigegeben_am IS NOT NULL AND widerrufen_am IS NULL`,
    [tokenHash(token), art],
  );
  const zeile = zeilen[0];
  if (!zeile) return null;
  if (zeile.zuletzt_am === null || Date.parse(zeile.zuletzt_am) <= jetzt.getTime() - ZULETZT_MINDESTABSTAND_MS) {
    await db.execute("UPDATE geraet SET zuletzt_am = $1 WHERE id = $2", [jetzt.toISOString(), zeile.id]);
  }
  return { id: zeile.id, name: zeile.name, rechteRoh: zeile.rechte, eingang: zeile.eingang };
}

/** Die Id des Geräts (App, Handy) zu diesem Token, sonst `null`. Ein Agent-Token trifft hier nie. */
export async function pruefen(db: Datenbankzugang, token: string, jetzt: Date): Promise<string | null> {
  return (await zugangLesen(db, token, "geraet", jetzt))?.id ?? null;
}

/**
 * Das Gerät mit seinen Rechten zu diesem Token, sonst `null`. Für die Verwaltung
 * (`verwaltung.ts`), die das Recht `verwalten` prüft; ein Agent-Token trifft hier nie.
 */
export async function geraetPruefen(db: Datenbankzugang, token: string, jetzt: Date): Promise<Zugang<GeraeteRecht> | null> {
  const z = await zugangLesen(db, token, "geraet", jetzt);
  return z && { id: z.id, name: z.name, rechte: rechteLesen(z.rechteRoh, istGeraeteRecht), eingang: z.eingang };
}

/** Der Agent-Zugang zu diesem Token, sonst `null`. Ein Gerätetoken trifft hier nie. */
export async function agentPruefen(db: Datenbankzugang, token: string, jetzt: Date): Promise<Zugang | null> {
  const z = await zugangLesen(db, token, "agent", jetzt);
  return z && { id: z.id, name: z.name, rechte: rechteLesen(z.rechteRoh, istRecht), eingang: z.eingang };
}

/**
 * Prüft eine Liste von Rechten gegen den Katalog der ART und wirft mit der Liste der
 * bekannten. Ein Agent braucht mindestens ein Recht (ein Zugang ohne soll nicht aus einem
 * Vergessen entstehen); ein Gerät darf keines haben — das ist sein Ausgangszustand, und
 * `keine` ist die ausdrückliche Art, es ihm wieder zu nehmen.
 */
export function rechteGepruefft(roh: readonly string[], art: "agent"): Recht[];
export function rechteGepruefft(roh: readonly string[], art: "geraet"): GeraeteRecht[];
export function rechteGepruefft(roh: readonly string[], art: Zugangsart): (Recht | GeraeteRecht)[];
export function rechteGepruefft(roh: readonly string[], art: Zugangsart): (Recht | GeraeteRecht)[] {
  const gueltig = art === "agent" ? istRecht : istGeraeteRecht;
  const bekannt = (art === "agent" ? RECHTE_NAMEN : GERAETE_RECHTE_NAMEN).join(", ");
  const unbekannt = roh.filter((r) => !gueltig(r));
  if (unbekannt.length > 0) {
    // Ein Recht der anderen Art ist kein Tippfehler, sondern ein Versuch, die Grenze zu
    // überschreiten — und bekommt einen eigenen Satz, damit das nicht überlesen wird.
    const fremd = unbekannt.filter((r) => (art === "agent" ? istGeraeteRecht(r) : istRecht(r)));
    if (fremd.length > 0) {
      const von = art === "agent" ? "Geräte" : "Agenten";
      const nicht = art === "agent" ? "Agenten" : "Geräte";
      throw new GeraeteFehler(`Das Recht ${fremd.join(", ")} gibt es nur für ${von}, nicht für ${nicht}. Bekannt: ${bekannt}.`, "ungueltig");
    }
    throw new GeraeteFehler(`Unbekanntes Recht: ${unbekannt.join(", ")}. Bekannt: ${bekannt}.`, "ungueltig");
  }
  if (art === "agent" && roh.length === 0) throw new GeraeteFehler(`Mindestens ein Recht angeben. Bekannt: ${bekannt}.`, "ungueltig");
  return [...roh] as (Recht | GeraeteRecht)[];
}

/**
 * Legt einen Agent-Zugang an — sofort freigegeben, ohne Freigabecode. Der Weg ist die
 * Kommandozeile des Servers oder ein Verwaltungsgerät mit dem Server-Passwort
 * (`verwaltung.ts`): ein Agent hat keinen Bildschirm, auf dem ein Code stünde. Das Token
 * wird hier einmal zurückgegeben und nie gespeichert (nur sein Hash).
 */
export async function agentAnlegen(
  db: Datenbankzugang,
  agentname: unknown,
  rechte: readonly string[],
  jetzt: Date,
): Promise<{ id: string; name: string; token: string; rechte: Recht[] }> {
  const name = nameGepruefft(agentname);
  const gepruefte = rechteGepruefft(rechte, "agent");
  const token = randomBytes(32).toString("base64url");
  const id = randomUUID();
  await db.execute(
    `INSERT INTO geraet (id, name, token_hash, angelegt_am, freigegeben_am, art, rechte)
     VALUES ($1, $2, $3, $4, $4, 'agent', $5)`,
    [id, name, tokenHash(token), jetzt.toISOString(), JSON.stringify(gepruefte)],
  );
  return { id, name, token, rechte: gepruefte };
}

/**
 * Ein aktiver Verwalter ist ein freigegebenes, nicht widerrufenes GERÄT mit dem Recht
 * `verwalten`. `alias` ist der Name der Tabelle in der Abfrage. Die Rechte stehen als
 * JSON-Liste; `LIKE` genügt, weil nur Code sie schreibt und `verwalten` ein ganzes Wort in
 * Anführungszeichen ist.
 */
const verwalter = (alias: string) =>
  `(${alias}.art = 'geraet' AND ${alias}.freigegeben_am IS NOT NULL AND ${alias}.widerrufen_am IS NULL AND ${alias}.rechte LIKE '%"verwalten"%')`;

/** Gilt, wenn nach der Änderung an `$2` noch ein ANDERER aktiver Verwalter da ist — oder `$2` selbst keiner ist. */
const verwalterBleibt = `(NOT ${verwalter("geraet")} OR EXISTS (SELECT 1 FROM geraet o WHERE o.id <> $2 AND ${verwalter("o")}))`;

const LETZTER_VERWALTER = "Das ist das letzte Verwaltungsgerät. Ernenne zuerst ein anderes, sonst sperrst du dich aus.";

export interface SchutzOptionen {
  /**
   * Verhindert, dass der letzte aktive Verwalter sein Recht oder seinen Zugang verliert.
   * Für alles, was über das Netz kommt: wer sich aussperrt, kommt nur noch am Server wieder
   * hinein. Die Kommandozeile setzt es nicht — dort sitzt der Betreiber, der das Recht
   * jederzeit neu vergibt, und eine Sperre ohne Ausweg wäre dort ein Hindernis ohne Schutz.
   */
  readonly verwalterBehalten?: boolean;
}

/**
 * Setzt die Rechte eines Zugangs, gegen den Katalog SEINER Art: ein Agent kennt `lesen`, ein
 * Gerät `verwalten` — das jeweils andere ist ein Abbruch. Ein widerrufener Zugang bleibt
 * widerrufen und lässt sich nicht mehr ändern.
 */
export async function rechteSetzen(
  db: Datenbankzugang,
  kennung: string,
  rechte: readonly string[],
  optionen: SchutzOptionen = {},
): Promise<{ id: string; name: string; art: Zugangsart; rechte: (Recht | GeraeteRecht)[] }> {
  const gefunden = await zugangZurKennung(db, kennung);
  const gepruefte = rechteGepruefft(rechte, gefunden.art);
  // Wer `verwalten` behält oder bekommt, kann den Letzten nicht ausgesperrt haben.
  const schuetzen = optionen.verwalterBehalten === true && !(gepruefte as string[]).includes("verwalten");
  const wirkung = await db.execute(
    `UPDATE geraet SET rechte = $1 WHERE id = $2 AND widerrufen_am IS NULL${schuetzen ? ` AND ${verwalterBleibt}` : ""}`,
    [JSON.stringify(gepruefte), gefunden.id],
  );
  if (wirkung.rowsAffected === 0) throw new GeraeteFehler(LETZTER_VERWALTER, "letzterVerwalter");
  return { id: gefunden.id, name: gefunden.name, art: gefunden.art, rechte: gepruefte };
}

/**
 * Gibt das wartende Gerät mit diesem Code frei und liefert seinen Namen. Mit `rechte`
 * (`["verwalten"]`) wird es in demselben Schritt zum Verwaltungsgerät: das ERSTE kommt so zu
 * seinem Recht, ohne dass es je freigegeben und noch ohne Recht war. Ohne diesen Anker
 * kann sich kein Gerät selbst erheben — das Netz kennt keinen Weg dahin.
 */
export async function freigeben(
  db: Datenbankzugang,
  code: string,
  jetzt: Date,
  rechte: readonly GeraeteRecht[] = [],
): Promise<{ id: string; name: string }> {
  const wartend = "freigabecode = $1 AND freigegeben_am IS NULL AND widerrufen_am IS NULL AND angelegt_am > $2";
  const werte = [codeNormieren(code), vor(jetzt, WARTEZEIT_MS)];
  const gefunden = (await db.select<{ id: string; name: string }[]>(`SELECT id, name FROM geraet WHERE ${wartend}`, werte))[0];
  const nichtDa = () => new GeraeteFehler("Kein wartendes Gerät mit diesem Code (unbekannt oder verfallen).", "unbekannt");
  if (!gefunden) throw nichtDa();
  // Die Bedingung steht beim Schreiben noch einmal: zwischen Lesen und Schreiben kann ein
  // Widerruf liegen, und der gewinnt.
  const wirkung = await db.execute(
    `UPDATE geraet SET freigegeben_am = $3, freigabecode = NULL, rechte = $5 WHERE id = $4 AND ${wartend}`,
    [...werte, jetzt.toISOString(), gefunden.id, JSON.stringify(rechteGepruefft(rechte, "geraet"))],
  );
  if (wirkung.rowsAffected === 0) throw nichtDa();
  return gefunden;
}

/**
 * Der nicht widerrufene Zugang zu einer Kennung: die Id oder ein eindeutiger Anfang davon,
 * wie ihn die Liste zeigt.
 */
export async function zugangZurKennung(
  db: Datenbankzugang,
  kennung: string,
): Promise<{ id: string; name: string; art: Zugangsart; rechte: (Recht | GeraeteRecht)[] }> {
  const anfang = kennung.trim().toLowerCase();
  if (anfang.length < 4 || !/^[0-9a-f-]+$/.test(anfang)) {
    throw new GeraeteFehler("Die Kennung ist zu kurz oder keine Gerätekennung (mindestens 4 Zeichen aus der Liste).", "ungueltig");
  }
  const treffer = await db.select<{ id: string; name: string; art: Zugangsart; rechte: string }[]>(
    "SELECT id, name, art, rechte FROM geraet WHERE widerrufen_am IS NULL AND substr(id, 1, $1) = $2",
    [anfang.length, anfang],
  );
  if (treffer.length === 0) throw new GeraeteFehler("Kein Gerät mit dieser Kennung (oder schon widerrufen).", "unbekannt");
  if (treffer.length > 1) throw new GeraeteFehler("Die Kennung ist nicht eindeutig; mehr Zeichen angeben.", "ungueltig");
  const z = treffer[0]!;
  return { id: z.id, name: z.name, art: z.art, rechte: rechteDerArt(z.rechte, z.art) };
}

/** Widerruft einen Zugang (Gerät oder Agent; freigegeben oder wartend). */
export async function widerrufen(
  db: Datenbankzugang,
  kennung: string,
  jetzt: Date,
  optionen: SchutzOptionen = {},
): Promise<{ id: string; name: string; art: Zugangsart }> {
  const gefunden = await zugangZurKennung(db, kennung);
  // Die Bedingung steht in demselben Statement: zwei Verwalter, die sich gleichzeitig
  // widerrufen, kämen sonst beide durch und der Server hätte keinen mehr.
  const wirkung = await db.execute(
    `UPDATE geraet SET widerrufen_am = $1, freigabecode = NULL WHERE id = $2 AND widerrufen_am IS NULL${
      optionen.verwalterBehalten ? ` AND ${verwalterBleibt}` : ""
    }`,
    [jetzt.toISOString(), gefunden.id],
  );
  if (wirkung.rowsAffected === 0) throw new GeraeteFehler(LETZTER_VERWALTER, "letzterVerwalter");
  return { id: gefunden.id, name: gefunden.name, art: gefunden.art };
}

/** Alle Geräte, neueste zuerst. Der Freigabecode steht nicht darin — er gehört dem Gerät. */
export async function auflisten(db: Datenbankzugang, jetzt: Date): Promise<GeraeteZeile[]> {
  const zeilen = await db.select<
    {
      id: string;
      name: string;
      art: Zugangsart;
      rechte: string;
      angelegt_am: string;
      freigegeben_am: string | null;
      zuletzt_am: string | null;
      widerrufen_am: string | null;
      eingang: Eingang | null;
      passkeys: number;
    }[]
  >(
    `SELECT g.id, g.name, g.art, g.rechte, g.angelegt_am, g.freigegeben_am, g.zuletzt_am, g.widerrufen_am, g.eingang,
            (SELECT COUNT(*) FROM geraet_passkey p WHERE p.geraet_id = g.id) AS passkeys
       FROM geraet g ORDER BY g.angelegt_am DESC, g.id`,
  );
  const grenze = vor(jetzt, WARTEZEIT_MS);
  return zeilen.map((z) => ({
    id: z.id,
    name: z.name,
    art: z.art,
    rechte: rechteDerArt(z.rechte, z.art),
    zustand: z.widerrufen_am
      ? "widerrufen"
      : z.freigegeben_am
        ? "freigegeben"
        : z.angelegt_am > grenze
          ? "wartend"
          : "verfallen",
    angelegtAm: z.angelegt_am,
    freigegebenAm: z.freigegeben_am,
    zuletztAm: z.zuletzt_am,
    widerrufenAm: z.widerrufen_am,
    eingang: z.eingang,
    passkeys: Number(z.passkeys),
  }));
}
