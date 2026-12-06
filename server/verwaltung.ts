// Die Verwaltung: `POST /api/verwaltung/<aktion>` — Zugänge am Server von einem Gerät aus
// verwalten, statt am Server mit `sudo moneymanager-geraete`.
//
// **Eigene Endpunkte, nicht die Aufrufe der Leitung.** Ein Aufruf aus `dienste` kann jedes
// freigegebene Gerät; hier geht es um das Stärkste, was es gibt (wer darf den Bestand
// öffnen). Das verlangt ein Recht (`verwalten`, `mcp/rechte.ts`), und für das Heikelste ein
// zweites Mittel, das nicht auf dem Gerät liegt: das Server-Passwort (`passwort.ts`).
//
// **Geheimnisse (Stufe 3b):** Produktnummer der DK und PIN je Bankzugang gehen hier hinein
// und nie wieder heraus. Setzen UND Löschen verlangen das Passwort wie `agent-anlegen`: ein
// gestohlenes, entsperrtes Handy darf weder die PIN gegen eine eigene tauschen noch den
// Abruf lahmlegen. Die Auskunft sagt nur „hinterlegt seit …“.
//
// **Was welche Aktion verlangt:**
//
// | Aktion | Recht | Passwort |
// |---|---|---|
// | `ich` | jedes angemeldete Gerät | nein |
// | `geraete` | `verwalten` | nein |
// | `freigeben` {code} | `verwalten` | nein — der Code vom Bildschirm des neuen Geräts ist der Beweis |
// | `widerrufen` {kennung} | `verwalten` | nur, wenn das Ziel selbst Verwalter ist |
// | `rechte` {kennung, rechte} | `verwalten` | immer: es vergibt oder nimmt Befugnisse |
// | `agent-anlegen` {name, rechte} | `verwalten` | immer: es gibt ein Token heraus |
// | `geheimnisse` | `verwalten` | nein — sagt nur, OB und seit wann, nie was |
// | `produktnummer-setzen` {produktnummer} · `produktnummer-loeschen` | `verwalten` | immer |
// | `pin-setzen` {zugang, pin} · `pin-loeschen` {zugang} | `verwalten` | immer |
// | `export-konfiguration` · `export-bestand` | `verwalten` | immer: ein Export zieht den Bestand auf ein Gerät |
//
// **Exporte:** die Antwort ist die Datei selbst (`{ name, typ, inhalt }`), erzeugt vom selben
// Code wie in der App (`persistence/exportdatei.ts`); der Server schreibt nichts. Sie steht nie
// im Protokoll, das nennt nur Gerät, Art und Zeit. Über `EXPORT_MAX_BYTES` gibt es 413.
//
// **Reihenfolge der Prüfungen** wie an der Leitung (jede Zeile sagt weniger als die nächste):
// Methode (405), Anmeldung (401, dieselbe Antwort für jedes unbekannte Token, auch das eines
// Agenten), Version (426), Inhaltstyp (415), Aktion (404), Recht (403), Körpergrösse (413),
// JSON (400), dann erst die Eingabe und das Passwort.
//
// **Letztes Verwaltungsgerät.** Über das Netz kann sich keiner aussperren: die Änderung, die
// den letzten Verwalter träfe, wird in der Datenbank selbst abgewiesen (`geraete.ts`,
// `verwalterBehalten`) — 409. Am Server gilt das nicht, dort sitzt der Betreiber.
//
// **Nie im Protokoll:** Token, Passwort, Freigabecode. Es stehen Namen darin (wer hat wen
// freigegeben), die frei von Steuerzeichen sind (`geraete.ts`, `nameGepruefft`).

import type { IncomingMessage, ServerResponse } from "node:http";
import {
  EXPORT_MAX_BYTES,
  PRAEFIX_VERWALTUNG,
  VERWALTUNGSAKTIONEN,
  type VerwaltungExport,
  type VerwaltungAgent,
  type VerwaltungFehlercode,
  type VerwaltungIch,
  type VerwaltungZeitplan,
  type VerwaltungZugang,
  type Verwaltungsaktion,
} from "../src/adapters/leitung/verwaltungsform";
import type { Datenbankzugang } from "../src/adapters/persistence/naht";
import { exportdateiErzeugen } from "../src/adapters/persistence/exportdatei";
import {
  auskunftGeben,
  pinGeprueft,
  produktnummerLesen,
  pinLoeschen,
  pinSetzen,
  produktnummerGeprueft,
  produktnummerLoeschen,
  produktnummerSetzen,
  zugangVorhanden,
} from "./bankgeheimnisse";
import {
  agentAnlegen,
  auflisten,
  freigeben,
  GeraeteFehler,
  rechteSetzen,
  widerrufen,
  zugangZurKennung,
  type Zugang,
} from "./geraete";
import type { AuftragEinrichtung } from "./abruf";
import { jsonTyp, koerperLesen, sendenJson, versionPruefen, ZuGross, type LeitungOptionen } from "./leitung";
import type { GeraeteRecht } from "./mcp/rechte";
import { PASSWORT_MAX, passwortGesetzt, passwortPruefen } from "./passwort";
import { passkeysZuruecksetzen } from "./passkey";
import { Sperre } from "./sperre";
import { einstellungLesen, einstellungSetzen, laeufeLesen, taeglichSetzen, uhrzeitGeprueft } from "./zeitplanzustand";
import { abweisung, geraetAusweisen, type Tor } from "./tor";

/** Die Aktionen tragen Namen, Kennungen, Codes und eine Rechteliste — Kilobytes, keine Megabytes. */
const MAX_KOERPER = 4 * 1024;

/** Die Zähler der Fehlversuche, je Server einmal (`anfragen.ts`). */
export interface Verwaltungssperren {
  readonly passwort: Sperre;
  readonly code: Sperre;
}

export const neueSperren = (): Verwaltungssperren => ({ passwort: new Sperre(), code: new Sperre() });

const MELDUNGEN: Record<VerwaltungFehlercode, string> = {
  keinRecht: "Dieses Gerät darf Zugänge nicht verwalten.",
  passwortNichtGesetzt:
    "Am Server ist noch kein Passwort gesetzt. Setze es dort mit `sudo moneymanager-passwort` (oder `node server.mjs passwort-setzen` im Container).",
  passwortNoetig: "Diese Aktion verlangt das Server-Passwort.",
  passwortFalsch: "Das Server-Passwort stimmt nicht.",
  gesperrt: "Zu viele Fehlversuche. Es ist gesperrt, bitte später noch einmal.",
  letzterVerwalter: "Das ist das letzte Verwaltungsgerät. Ernenne zuerst ein anderes, sonst sperrst du dich aus.",
  unbekannt: "Nicht gefunden.",
  ungueltig: "Die Eingabe passt nicht.",
  exportZuGross: "Der Export ist grösser, als der Server ausliefert.",
};

const STATUS: Record<VerwaltungFehlercode, number> = {
  keinRecht: 403,
  passwortNichtGesetzt: 403,
  passwortNoetig: 403,
  passwortFalsch: 403,
  gesperrt: 429,
  letzterVerwalter: 409,
  unbekannt: 404,
  ungueltig: 400,
  exportZuGross: 413,
};

function fehler(antwort: ServerResponse, code: VerwaltungFehlercode, extra: { meldung?: string; wartenSekunden?: number } = {}): void {
  sendenJson(
    antwort,
    STATUS[code],
    { fehler: code, meldung: extra.meldung ?? MELDUNGEN[code], ...(extra.wartenSekunden ? { wartenSekunden: extra.wartenSekunden } : {}) },
    false,
    code === "gesperrt" && extra.wartenSekunden ? { "retry-after": String(extra.wartenSekunden) } : {},
  );
}

const gesperrt = (antwort: ServerResponse, verbleibendMs: number) =>
  fehler(antwort, "gesperrt", { wartenSekunden: Math.max(1, Math.ceil(verbleibendMs / 1000)) });

const istText = (wert: unknown, max: number): wert is string => typeof wert === "string" && wert.length > 0 && wert.length <= max;

/** `rechte` als Liste kurzer Wörter; sonst `null`. Ob sie im Katalog stehen, prüft `geraete.ts`. */
function rechteListe(wert: unknown): string[] | null {
  if (!Array.isArray(wert) || wert.length > 10) return null;
  return wert.every((r) => istText(r, 30)) ? (wert as string[]) : null;
}

/**
 * Verlangt das Server-Passwort. `true`, wenn es stimmt; sonst ist die Antwort gesendet.
 * Gesperrt wird je Gerät, und die Sperre gilt auch für das richtige Passwort (`sperre.ts`).
 */
async function passwortVerlangen(
  db: Datenbankzugang,
  antwort: ServerResponse,
  koerper: Record<string, unknown>,
  geraet: Zugang<GeraeteRecht>,
  sperren: Verwaltungssperren,
  jetzt: Date,
): Promise<boolean> {
  // Ohne gesetztes Passwort ist es GESPERRT, nicht offen (`passwort.ts`).
  if (!(await passwortGesetzt(db))) return fehler(antwort, "passwortNichtGesetzt"), false;
  const schluessel = geraet.id;
  const rest = sperren.passwort.verbleibend(schluessel, jetzt);
  if (rest > 0) return gesperrt(antwort, rest), false;
  const eingabe = koerper.passwort;
  if (typeof eingabe !== "string" || eingabe === "") return fehler(antwort, "passwortNoetig"), false;
  // Ein Passwort über der Grenze kann nicht das gesetzte sein; es zählt als Fehlversuch, ohne zu rechnen.
  const befund = eingabe.length > PASSWORT_MAX ? "falsch" : await passwortPruefen(db, eingabe);
  if (befund === "ok") {
    sperren.passwort.erfolg(schluessel);
    return true;
  }
  if (sperren.passwort.fehlschlag(schluessel, jetzt)) {
    console.log(`Verwaltung: Gerät "${geraet.name}" ist nach Fehlversuchen beim Server-Passwort gesperrt.`);
    gesperrt(antwort, sperren.passwort.verbleibend(schluessel, jetzt));
  } else {
    fehler(antwort, "passwortFalsch");
  }
  return false;
}

async function ausfuehren(
  aktion: Exclude<Verwaltungsaktion, "ich">,
  db: Datenbankzugang,
  antwort: ServerResponse,
  koerper: Record<string, unknown>,
  geraet: Zugang<GeraeteRecht>,
  sperren: Verwaltungssperren,
  jetzt: Date,
  tor: Tor,
  optionen: LeitungOptionen,
  abruf?: AuftragEinrichtung,
): Promise<void> {
  const mitPasswort = () => passwortVerlangen(db, antwort, koerper, geraet, sperren, jetzt);

  if (aktion === "geraete") {
    const zeilen = await auflisten(db, jetzt);
    const liste: VerwaltungZugang[] = zeilen.map((z) => ({
      kennung: z.id,
      name: z.name,
      art: z.art,
      rechte: z.rechte,
      zustand: z.zustand,
      angelegtAm: z.angelegtAm,
      zuletztAm: z.zuletztAm,
      dies: z.id === geraet.id,
      // Nur ein Fenster hat einen Passkey; für App und Agent ist die Frage ohne Gegenstand.
      passkey: z.art === "geraet" && z.eingang === "fenster" ? (z.passkeys > 0 ? "eingerichtet" : "fehlt") : "keiner",
    }));
    return sendenJson(antwort, 200, { geraete: liste });
  }

  if (aktion === "freigeben") {
    if (!istText(koerper.code, 20)) return fehler(antwort, "ungueltig");
    const rest = sperren.code.verbleibend(geraet.id, jetzt);
    if (rest > 0) return gesperrt(antwort, rest);
    try {
      const g = await freigeben(db, koerper.code, jetzt);
      sperren.code.erfolg(geraet.id);
      console.log(`Verwaltung: Gerät "${geraet.name}" hat "${g.name}" freigegeben.`);
      return sendenJson(antwort, 200, { kennung: g.id, name: g.name });
    } catch (e) {
      if (!(e instanceof GeraeteFehler) || e.art !== "unbekannt") throw e;
      // Der Code ist erratbar (sechs Zeichen); ein falscher zählt wie ein falsches Passwort.
      if (sperren.code.fehlschlag(geraet.id, jetzt)) {
        console.log(`Verwaltung: Gerät "${geraet.name}" ist nach Fehlversuchen beim Freigabecode gesperrt.`);
        return gesperrt(antwort, sperren.code.verbleibend(geraet.id, jetzt));
      }
      return fehler(antwort, "unbekannt", { meldung: "Kein wartendes Gerät mit diesem Code (unbekannt oder verfallen)." });
    }
  }

  if (aktion === "widerrufen") {
    if (!istText(koerper.kennung, 64)) return fehler(antwort, "ungueltig");
    const ziel = await zugangZurKennung(db, koerper.kennung);
    // Ein Verwalter zu entziehen ist so heikel wie einen zu ernennen.
    if (ziel.art === "geraet" && (ziel.rechte as string[]).includes("verwalten") && !(await mitPasswort())) return;
    const g = await widerrufen(db, koerper.kennung, jetzt, { verwalterBehalten: true });
    console.log(`Verwaltung: Gerät "${geraet.name}" hat "${g.name}" widerrufen.`);
    return sendenJson(antwort, 200, { kennung: g.id, name: g.name });
  }

  if (aktion === "rechte") {
    const rechte = rechteListe(koerper.rechte);
    if (!istText(koerper.kennung, 64) || !rechte) return fehler(antwort, "ungueltig");
    await zugangZurKennung(db, koerper.kennung); // unbekannt wird 404, bevor nach dem Passwort gefragt wird
    if (!(await mitPasswort())) return;
    const g = await rechteSetzen(db, koerper.kennung, rechte, { verwalterBehalten: true });
    console.log(`Verwaltung: Gerät "${geraet.name}" hat die Rechte von "${g.name}" geändert.`);
    return sendenJson(antwort, 200, { kennung: g.id, name: g.name, rechte: g.rechte });
  }

  if (aktion === "passkey-zuruecksetzen") {
    if (!istText(koerper.kennung, 64)) return fehler(antwort, "ungueltig");
    const ziel = await zugangZurKennung(db, koerper.kennung); // unbekannt wird 404, bevor nach dem Passwort gefragt wird
    if (ziel.art !== "geraet") return fehler(antwort, "ungueltig", { meldung: "Nur ein Gerät hat Passkeys." });
    // Immer mit Passwort: wer die Passkeys eines Geräts löscht, öffnet es für den, der sein Cookie hat.
    if (!(await mitPasswort())) return;
    await passkeysZuruecksetzen(db, ziel.id);
    tor.sitzungen.beendenFuerGeraet(ziel.id);
    console.log(`Verwaltung: Gerät "${geraet.name}" hat die Passkeys von "${ziel.name}" zurückgesetzt.`);
    return sendenJson(antwort, 200, { kennung: ziel.id, name: ziel.name });
  }

  if (aktion === "zeitplan" || aktion === "zeitplan-setzen") {
    // Ohne Passwort: die Einstellung vergibt keinen Zugang und öffnet nichts. Sie sagt nur,
    // WANN der Server mit dem abruft, was der Eigentümer schon hinterlegt hat (PIN, Produktnummer).
    if (aktion === "zeitplan-setzen") {
      // Entweder die Einstellung des Servers (`an`, `uhrzeit`) oder der Schalter eines Zugangs
      // (`zugang` + `taeglich`) — zusammen oder einzeln, aber nie nichts.
      const an = koerper.an;
      const uhrzeit = koerper.uhrzeit === undefined ? undefined : uhrzeitGeprueft(koerper.uhrzeit);
      const zugang = koerper.zugang;
      const taeglich = koerper.taeglich;
      const hatZugang = zugang !== undefined || taeglich !== undefined;
      if (
        (an !== undefined && typeof an !== "boolean") ||
        uhrzeit === null ||
        (hatZugang && (!istText(zugang, 64) || typeof taeglich !== "boolean")) ||
        (an === undefined && uhrzeit === undefined && !hatZugang)
      ) {
        return fehler(antwort, "ungueltig");
      }
      if (hatZugang && !(await taeglichSetzen(db, zugang as string, taeglich as boolean))) {
        return fehler(antwort, "unbekannt", { meldung: "Kein Bankzugang mit dieser Kennung." });
      }
      if (an !== undefined || uhrzeit !== undefined) {
        await einstellungSetzen(db, { ...(an !== undefined ? { an } : {}), ...(uhrzeit !== undefined ? { uhrzeit } : {}) });
      }
      console.log(`Verwaltung: Gerät "${geraet.name}" hat den täglichen Abruf geändert.`);
    }
    const einst = await einstellungLesen(db);
    const auskunft: VerwaltungZeitplan = {
      ...einst,
      // Nur ob, nie was. Die Probebank braucht keine Nummer; ihr Adapter fragt sie nicht.
      produktnummerFehlt: abruf?.probebank !== true && (await produktnummerLesen(db)) === null,
      zugaenge: await laeufeLesen(db),
    };
    return sendenJson(antwort, 200, auskunft);
  }

  if (aktion === "geheimnisse") return sendenJson(antwort, 200, await auskunftGeben(db));

  // Die Protokollzeilen nennen, WAS geändert wurde, nie den Wert. Eine Zeile je Aktion statt
  // eines Textes aus der Eingabe: so kann auch ein künftiger Tippfehler keinen Wert hineinreichen.
  if (aktion === "produktnummer-setzen") {
    const nummer = produktnummerGeprueft(koerper.produktnummer);
    if (nummer === null) return fehler(antwort, "ungueltig");
    if (!(await mitPasswort())) return;
    await produktnummerSetzen(db, nummer, jetzt);
    console.log(`Verwaltung: Gerät "${geraet.name}" hat die Produktnummer hinterlegt.`);
    return sendenJson(antwort, 200, await auskunftGeben(db));
  }

  if (aktion === "produktnummer-loeschen") {
    if (!(await mitPasswort())) return;
    await produktnummerLoeschen(db);
    console.log(`Verwaltung: Gerät "${geraet.name}" hat die Produktnummer entfernt.`);
    return sendenJson(antwort, 200, await auskunftGeben(db));
  }

  if (aktion === "pin-setzen") {
    const pin = pinGeprueft(koerper.pin);
    if (!istText(koerper.zugang, 64) || pin === null) return fehler(antwort, "ungueltig");
    // Unbekannt wird 404, bevor nach dem Passwort gefragt wird (wie bei `rechte`): sonst
    // liesse sich ohne Passwort nicht erkennen, dass die Kennung falsch ist.
    if (!(await zugangVorhanden(db, koerper.zugang))) return fehler(antwort, "unbekannt", { meldung: "Kein Bankzugang mit dieser Kennung." });
    if (!(await mitPasswort())) return;
    await pinSetzen(db, koerper.zugang, pin, jetzt);
    console.log(`Verwaltung: Gerät "${geraet.name}" hat die PIN eines Bankzugangs hinterlegt.`);
    return sendenJson(antwort, 200, await auskunftGeben(db));
  }

  if (aktion === "pin-loeschen") {
    // Ohne Prüfung auf den Zugang: löschen darf man auch, was keinen Zugang mehr hat.
    if (!istText(koerper.zugang, 64)) return fehler(antwort, "ungueltig");
    if (!(await mitPasswort())) return;
    await pinLoeschen(db, koerper.zugang);
    console.log(`Verwaltung: Gerät "${geraet.name}" hat die PIN eines Bankzugangs entfernt.`);
    return sendenJson(antwort, 200, await auskunftGeben(db));
  }

  if (aktion === "export-konfiguration" || aktion === "export-bestand") {
    // Immer mit Passwort, und mit derselben Sperre wie `agent-anlegen`: ein Export zieht den
    // ganzen Bestand in einem Rutsch auf ein Gerät, und ein gestohlenes, entsperrtes Handy
    // soll das nicht können.
    if (!(await mitPasswort())) return;
    const art = aktion === "export-bestand" ? "bestand" : "konfiguration";
    const datei = await exportdateiErzeugen(art, jetzt, optionen.exportKennung ?? "server");
    // Bytes, nicht Zeichen: die Grenze schützt den Speicher und die Leitung.
    if (Buffer.byteLength(datei.inhalt, "utf8") > EXPORT_MAX_BYTES) {
      console.log(`Verwaltung: Gerät "${geraet.name}" wollte den Export ${art} (${jetzt.toISOString()}); er ist zu gross.`);
      return fehler(antwort, "exportZuGross");
    }
    // Nur Gerät, Art und Zeit: nie der Inhalt, nie das Passwort.
    console.log(`Verwaltung: Gerät "${geraet.name}" hat den Export ${art} geholt (${jetzt.toISOString()}).`);
    const antwortKoerper: VerwaltungExport = { name: datei.name, typ: datei.typ, inhalt: datei.inhalt };
    return sendenJson(antwort, 200, antwortKoerper);
  }

  // agent-anlegen
  const rechte = rechteListe(koerper.rechte);
  if (!istText(koerper.name, 200) || !rechte) return fehler(antwort, "ungueltig");
  if (!(await mitPasswort())) return;
  const a = await agentAnlegen(db, koerper.name, rechte, jetzt);
  console.log(`Verwaltung: Gerät "${geraet.name}" hat den Agenten "${a.name}" angelegt.`);
  const agent: VerwaltungAgent = { kennung: a.id, name: a.name, rechte: a.rechte, token: a.token };
  sendenJson(antwort, 200, agent);
}

/**
 * Behandelt `/api/verwaltung/*`. `false`, wenn der Pfad nicht dazu gehört; sonst ist die
 * Antwort Sache dieser Funktion. Die CORS-Köpfe und die Vorabfrage (`OPTIONS`) hat die
 * Leitung schon erledigt, weil sie für ganz `/api/` gelten.
 */
export async function verwaltungBehandeln(
  db: Datenbankzugang,
  anfrage: IncomingMessage,
  antwort: ServerResponse,
  optionen: LeitungOptionen,
  sperren: Verwaltungssperren,
  tor: Tor,
  abruf?: AuftragEinrichtung,
): Promise<boolean> {
  const pfad = new URL(anfrage.url ?? "/", "http://lokal").pathname;
  if (!pfad.startsWith(PRAEFIX_VERWALTUNG)) return false;

  if (anfrage.method !== "POST") {
    sendenJson(antwort, 405, { fehler: "nur POST" }, true, { allow: "POST" });
    return true;
  }

  const jetzt = optionen.jetzt();
  let ausweis;
  try {
    ausweis = await geraetAusweisen(db, anfrage, tor, jetzt);
  } catch (e) {
    console.error("Prüfung des Geräts gescheitert:", e instanceof Error ? e.message : "unbekannt");
    sendenJson(antwort, 500, { fehler: "Interner Fehler" }, true);
    return true;
  }
  // Dieselbe Antwort wie an der Leitung (`tor.ts`): kein Token, falsches, wartendes,
  // widerrufenes, ein Agent-Token, ein Fenster mit Token im Kopf — und für ein Fenster ohne
  // Sitzung `appGesperrt`. Die Verwaltung ist das Stärkste, was es gibt: sie steht hinter
  // demselben Tor wie jeder Aufruf, nicht davor.
  if (ausweis.art !== "ok") {
    const { status, koerper } = abweisung(ausweis);
    sendenJson(antwort, status, koerper, true);
    return true;
  }
  const geraet: Zugang<GeraeteRecht> = ausweis.geraet;

  if (!versionPruefen(anfrage, antwort)) return true;
  if (!jsonTyp(anfrage)) {
    sendenJson(antwort, 415, { fehler: "nur application/json" }, true);
    return true;
  }
  // Der Pfad ist schon als URL gelesen; eine Aktion ist ein Wort aus der Liste, nichts Kodiertes.
  const aktion = pfad.slice(PRAEFIX_VERWALTUNG.length);
  if (!(VERWALTUNGSAKTIONEN as readonly string[]).includes(aktion)) {
    sendenJson(antwort, 404, { fehler: "unbekannte Aktion" }, true);
    return true;
  }
  const verwalter = geraet.rechte.includes("verwalten");
  if (aktion !== "ich" && !verwalter) {
    fehler(antwort, "keinRecht");
    return true;
  }

  let koerper: Record<string, unknown>;
  try {
    const text = await koerperLesen(anfrage, MAX_KOERPER);
    const roh: unknown = text.trim() === "" ? {} : JSON.parse(text);
    if (typeof roh !== "object" || roh === null || Array.isArray(roh)) throw new Error("kein Objekt");
    koerper = roh as Record<string, unknown>;
  } catch (e) {
    if (e instanceof ZuGross) sendenJson(antwort, 413, { fehler: "zu gross" }, true);
    else sendenJson(antwort, 400, { fehler: "ungueltig", meldung: "kein gültiges JSON-Objekt" });
    return true;
  }

  try {
    if (aktion === "ich") {
      const ich: VerwaltungIch = {
        kennung: geraet.id,
        rechte: geraet.rechte,
        passwortGesetzt: verwalter ? await passwortGesetzt(db) : false,
      };
      sendenJson(antwort, 200, ich);
    } else {
      await ausfuehren(aktion as Exclude<Verwaltungsaktion, "ich">, db, antwort, koerper, geraet, sperren, jetzt, tor, optionen, abruf);
    }
  } catch (e) {
    if (e instanceof GeraeteFehler) {
      const code: VerwaltungFehlercode = e.art === "letzterVerwalter" ? "letzterVerwalter" : e.art === "unbekannt" ? "unbekannt" : "ungueltig";
      return fehler(antwort, code, { meldung: e.message }), true;
    }
    // Nur Art und Text, nie das Objekt und nie die Argumente.
    console.error(`Verwaltung ${aktion} gescheitert:`, e instanceof Error ? `${e.name}: ${e.message}` : "unbekannt");
    if (!antwort.headersSent) sendenJson(antwort, 500, { fehler: "Interner Fehler" });
  }
  return true;
}
