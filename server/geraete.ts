// Die Geräte, die am Server angemeldet sind: anmelden, freigeben, prüfen, widerrufen.
//
// **Warum Gerätetoken mit Freigabe am Server.** Der Server hat keinen Nutzer, der sich mit
// einer Passphrase ausweist (die Hülle der App gibt es hier nicht, siehe `CLAUDE.md`), und
// er steht in einem Netz (Tailscale), das nur sagt, WER den Port erreicht, nicht WOZU. Ein
// Gerät meldet sich deshalb selbst an und bekommt ein Token — aber es ist erst gültig, wenn
// der Betreiber es am Server freigibt (`geraete freigeben <code>`, per `docker exec`).
// Das erste Gerät kann sich so nicht selbst freigeben, und genau das ist der Zweck: wer
// nur den Port erreicht, hat ein wartendes Token, das nichts darf.
//
// **Nur der Hash wird gespeichert.** Das Token ist 32 zufällige Bytes; wer die Datenbank
// ohne Schlüssel hat, hat nichts, und wer sie MIT Schlüssel hat, kann sich damit trotzdem
// nicht als Gerät ausgeben. Weil das Token selbst schon zufällig und lang ist, braucht der
// Hash keinen Salz und keine Dehnung (anders als eine Passphrase), und die Suche über den
// Hash ist kein Zeitkanal: wer ihn belauscht, lernt nichts über das Token.
//
// **Der Freigabecode ist keine Anmeldung.** Er ist ein kurzer Name für ein wartendes Gerät,
// den der Betreiber vom Bildschirm des Geräts abliest und am Server eintippt. Er steht in
// keinem Protokoll und wird mit der Freigabe gelöscht. Erraten lässt er sich nicht ONLINE:
// die Freigabe gibt es nur an der Kommandozeile des Servers, nie über das Netz.

import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import type { Datenbankzugang } from "../src/adapters/persistence/naht";
import { istRecht, RECHTE_NAMEN, type Recht } from "./mcp/rechte";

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
    readonly art: "zuViele" | "ungueltig" | "unbekannt",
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

export interface GeraeteZeile {
  readonly id: string;
  readonly name: string;
  readonly art: Zugangsart;
  readonly rechte: readonly Recht[];
  readonly zustand: "wartend" | "freigegeben" | "widerrufen" | "verfallen";
  readonly angelegtAm: string;
  readonly freigegebenAm: string | null;
  readonly zuletztAm: string | null;
  readonly widerrufenAm: string | null;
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
export async function anmelden(db: Datenbankzugang, geraetename: unknown, jetzt: Date): Promise<Angemeldet> {
  const name = nameGepruefft(geraetename);
  const grenze = vor(jetzt, WARTEZEIT_MS);
  await db.execute("DELETE FROM geraet WHERE freigegeben_am IS NULL AND widerrufen_am IS NULL AND angelegt_am <= $1", [grenze]);

  for (let versuch = 0; versuch < 5; versuch++) {
    const token = randomBytes(32).toString("base64url");
    const code = neuerCode();
    try {
      const wirkung = await db.execute(
        `INSERT INTO geraet (id, name, token_hash, freigabecode, angelegt_am)
         SELECT $1, $2, $3, $4, $5
          WHERE (SELECT COUNT(*) FROM geraet WHERE freigegeben_am IS NULL AND widerrufen_am IS NULL) < $6`,
        [randomUUID(), name, tokenHash(token), code, jetzt.toISOString(), MAX_WARTENDE],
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

export interface Zugang {
  readonly id: string;
  readonly name: string;
  readonly rechte: readonly Recht[];
}

/**
 * Die Rechte aus der Spalte. Was nicht (mehr) im Katalog steht, fällt weg: ein Recht, das
 * der Code nicht kennt, darf nichts erlauben — fail closed.
 */
function rechteLesen(roh: string): Recht[] {
  try {
    const liste: unknown = JSON.parse(roh);
    return Array.isArray(liste) ? liste.filter((r): r is Recht => typeof r === "string" && istRecht(r)) : [];
  } catch {
    return [];
  }
}

/**
 * Der Zugang der ART `art`, wenn das Token zu einem freigegebenen, nicht widerrufenen
 * gehört — sonst `null`, ohne zu sagen, welcher der Fälle vorlag.
 *
 * **Die Art gehört in die Abfrage, nicht dahinter.** Ein Agent-Token gilt nur für `/mcp`,
 * ein Gerätetoken nur für die Leitung; wer es am falschen Eingang zeigt, bekommt dieselbe
 * Antwort wie bei jedem unbekannten Token (siehe `leitung.ts`, `mcp/eingang.ts`).
 */
async function zugangLesen(db: Datenbankzugang, token: string, art: Zugangsart, jetzt: Date): Promise<Zugang | null> {
  const zeilen = await db.select<{ id: string; name: string; rechte: string; zuletzt_am: string | null }[]>(
    `SELECT id, name, rechte, zuletzt_am FROM geraet
      WHERE token_hash = $1 AND art = $2 AND freigegeben_am IS NOT NULL AND widerrufen_am IS NULL`,
    [tokenHash(token), art],
  );
  const zeile = zeilen[0];
  if (!zeile) return null;
  if (zeile.zuletzt_am === null || Date.parse(zeile.zuletzt_am) <= jetzt.getTime() - ZULETZT_MINDESTABSTAND_MS) {
    await db.execute("UPDATE geraet SET zuletzt_am = $1 WHERE id = $2", [jetzt.toISOString(), zeile.id]);
  }
  return { id: zeile.id, name: zeile.name, rechte: rechteLesen(zeile.rechte) };
}

/** Die Id des Geräts (App, Handy) zu diesem Token, sonst `null`. Ein Agent-Token trifft hier nie. */
export async function pruefen(db: Datenbankzugang, token: string, jetzt: Date): Promise<string | null> {
  return (await zugangLesen(db, token, "geraet", jetzt))?.id ?? null;
}

/** Der Agent-Zugang zu diesem Token, sonst `null`. Ein Gerätetoken trifft hier nie. */
export async function agentPruefen(db: Datenbankzugang, token: string, jetzt: Date): Promise<Zugang | null> {
  return zugangLesen(db, token, "agent", jetzt);
}

/** Prüft eine Liste von Rechten gegen den Katalog und wirft mit der Liste der bekannten. */
export function rechteGepruefft(roh: readonly string[]): Recht[] {
  const unbekannt = roh.filter((r) => !istRecht(r));
  if (unbekannt.length > 0) {
    throw new GeraeteFehler(
      `Unbekanntes Recht: ${unbekannt.join(", ")}. Bekannt: ${RECHTE_NAMEN.join(", ")}.`,
      "ungueltig",
    );
  }
  if (roh.length === 0) throw new GeraeteFehler(`Mindestens ein Recht angeben. Bekannt: ${RECHTE_NAMEN.join(", ")}.`, "ungueltig");
  return roh as Recht[];
}

/**
 * Legt einen Agent-Zugang an — sofort freigegeben, ohne Freigabecode. Der Weg ist die
 * Kommandozeile des Servers (wie die Freigabe eines Geräts): wer sie bedienen kann, ist der
 * Betreiber, und ein Agent hat keinen Bildschirm, auf dem ein Code stünde. Das Token wird
 * hier einmal zurückgegeben und nie gespeichert (nur sein Hash).
 */
export async function agentAnlegen(
  db: Datenbankzugang,
  agentname: unknown,
  rechte: readonly string[],
  jetzt: Date,
): Promise<{ id: string; name: string; token: string; rechte: Recht[] }> {
  const name = nameGepruefft(agentname);
  const gepruefte = rechteGepruefft(rechte);
  const token = randomBytes(32).toString("base64url");
  const id = randomUUID();
  await db.execute(
    `INSERT INTO geraet (id, name, token_hash, angelegt_am, freigegeben_am, art, rechte)
     VALUES ($1, $2, $3, $4, $4, 'agent', $5)`,
    [id, name, tokenHash(token), jetzt.toISOString(), JSON.stringify(gepruefte)],
  );
  return { id, name, token, rechte: gepruefte };
}

/** Ändert die Rechte eines Agent-Zugangs. Ein Gerät hat keine; ein widerrufener Zugang bleibt widerrufen. */
export async function rechteSetzen(
  db: Datenbankzugang,
  kennung: string,
  rechte: readonly string[],
): Promise<{ id: string; name: string; rechte: Recht[] }> {
  const gepruefte = rechteGepruefft(rechte);
  const gefunden = await zugangZurKennung(db, kennung);
  if (gefunden.art !== "agent") throw new GeraeteFehler("Rechte gibt es nur für Agent-Zugänge, nicht für Geräte.", "ungueltig");
  await db.execute("UPDATE geraet SET rechte = $1 WHERE id = $2", [JSON.stringify(gepruefte), gefunden.id]);
  return { id: gefunden.id, name: gefunden.name, rechte: gepruefte };
}

/** Gibt das wartende Gerät mit diesem Code frei und liefert seinen Namen. */
export async function freigeben(db: Datenbankzugang, code: string, jetzt: Date): Promise<{ id: string; name: string }> {
  const wartend = "freigabecode = $1 AND freigegeben_am IS NULL AND widerrufen_am IS NULL AND angelegt_am > $2";
  const werte = [codeNormieren(code), vor(jetzt, WARTEZEIT_MS)];
  const gefunden = (await db.select<{ id: string; name: string }[]>(`SELECT id, name FROM geraet WHERE ${wartend}`, werte))[0];
  const nichtDa = () => new GeraeteFehler("Kein wartendes Gerät mit diesem Code (unbekannt oder verfallen).", "unbekannt");
  if (!gefunden) throw nichtDa();
  // Die Bedingung steht beim Schreiben noch einmal: zwischen Lesen und Schreiben kann ein
  // Widerruf liegen, und der gewinnt.
  const wirkung = await db.execute(
    `UPDATE geraet SET freigegeben_am = $3, freigabecode = NULL WHERE id = $4 AND ${wartend}`,
    [...werte, jetzt.toISOString(), gefunden.id],
  );
  if (wirkung.rowsAffected === 0) throw nichtDa();
  return gefunden;
}

/**
 * Der nicht widerrufene Zugang zu einer Kennung: die Id oder ein eindeutiger Anfang davon,
 * wie ihn die Liste zeigt.
 */
async function zugangZurKennung(db: Datenbankzugang, kennung: string): Promise<{ id: string; name: string; art: Zugangsart }> {
  const anfang = kennung.trim().toLowerCase();
  if (anfang.length < 4 || !/^[0-9a-f-]+$/.test(anfang)) {
    throw new GeraeteFehler("Die Kennung ist zu kurz oder keine Gerätekennung (mindestens 4 Zeichen aus der Liste).", "ungueltig");
  }
  const treffer = await db.select<{ id: string; name: string; art: Zugangsart }[]>(
    "SELECT id, name, art FROM geraet WHERE widerrufen_am IS NULL AND substr(id, 1, $1) = $2",
    [anfang.length, anfang],
  );
  if (treffer.length === 0) throw new GeraeteFehler("Kein Gerät mit dieser Kennung (oder schon widerrufen).", "unbekannt");
  if (treffer.length > 1) throw new GeraeteFehler("Die Kennung ist nicht eindeutig; mehr Zeichen angeben.", "ungueltig");
  return treffer[0]!;
}

/** Widerruft einen Zugang (Gerät oder Agent; freigegeben oder wartend). */
export async function widerrufen(db: Datenbankzugang, kennung: string, jetzt: Date): Promise<{ id: string; name: string }> {
  const gefunden = await zugangZurKennung(db, kennung);
  await db.execute("UPDATE geraet SET widerrufen_am = $1, freigabecode = NULL WHERE id = $2", [jetzt.toISOString(), gefunden.id]);
  return { id: gefunden.id, name: gefunden.name };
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
    }[]
  >("SELECT id, name, art, rechte, angelegt_am, freigegeben_am, zuletzt_am, widerrufen_am FROM geraet ORDER BY angelegt_am DESC, id");
  const grenze = vor(jetzt, WARTEZEIT_MS);
  return zeilen.map((z) => ({
    id: z.id,
    name: z.name,
    art: z.art,
    rechte: rechteLesen(z.rechte),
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
  }));
}
