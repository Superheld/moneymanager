// Die Abrufaufträge am Netz: `POST /api/abruf/<aktion>` — einen Bankabruf (oder die Prüfung
// eines Bankzugangs) auf dem Server starten, seinen Stand abfragen, die Rückfragen der Bank
// beantworten (Stufe 3c).
//
// | Aktion | Körper | tut |
// |---|---|---|
// | `starten` | `{art, zugangId, pin?, rueckgriffTage?, heute}` | legt den Auftrag an → `{auftrag}` |
// | `stand` | `{auftrag}` | `{zustand, frage?, fortschritt?, ergebnis?, fehler?, …}` |
// | `tan` | `{auftrag, frage, tan}` | beantwortet die offene Frage (nur abtippen; decoupled hat keine TAN) |
// | `abbrechen` | `{auftrag}` | beendet ihn |
// | `freigaben` | — | `{freigaben: [{zugangId, seit}]}`: wo der tägliche Abruf eine Freigabe der Bank nicht bekam (Stufe 3d) |
//
// **Dieselben Prüfungen wie Verwaltung und Leitung, in derselben Reihenfolge** (jede Zeile
// sagt weniger als die nächste): Methode (405), Anmeldung am Tor (401 — dieselbe Antwort für
// jedes unbekannte Token, auch das eines Agenten; ein Fenster ohne Sitzung `appGesperrt`),
// Version (426), Inhaltstyp (415), Aktion (404), Körpergrösse (413), JSON (400), dann erst die
// Eingabe. **Jedes entsperrte Gerät darf alles hier**: es braucht kein Recht ausser dem, am
// Server angemeldet zu sein. Ein Agent kommt gar nicht erst durch (sein Token gilt nur am
// MCP-Lauscher, und der kennt diesen Pfad nicht); die Desktop-App kommt mit ihrem Token im
// Kopf, ein Fenster nur mit Passkey-Sitzung (`tor.ts`).
//
// **Antworten sind in der Kodierung der Leitung** (`kodierung.ts`): das Ergebnis eines Abrufs
// trägt `Map`, `Set` und `Date`, und es geht als dasselbe Objekt zum Gerät, das der lokale
// Abruf geliefert hätte. Fehler des Auftrags sind `FachlicherFehler`-Schlüssel mit Status 422,
// wie bei den Aufrufen, nie der Text der Bank.
//
// **PIN und TAN** stehen weder in einer Antwort noch im Protokoll. Die PIN kommt entweder aus
// dem Auftrag (für diesen einen, nicht gespeichert) oder aus dem, was der Betreiber am
// Server hinterlegt hat (`pinLesen`); fehlt beides, `pinFehlt`. Das Protokoll nennt Art des
// Auftrags, Gerät und Ausgang.

import type { IncomingMessage, ServerResponse } from "node:http";
import * as dienste from "../src/adapters/dienste";
import { FachlicherFehler } from "../src/application/index";
import type { Abrufadapter, TanFrager } from "../src/application/index";
import { dekodieren, fehlerKodieren, kodieren, KodierungsFehler } from "../src/adapters/leitung/kodierung";
import { ABRUFAKTIONEN, PRAEFIX_ABRUF, type Auftragsart } from "../src/adapters/leitung/abrufform";
import type { Datenbankzugang } from "../src/adapters/persistence/naht";
import type { Auftraege } from "./abrufauftraege";
import type { AdapterWahl } from "./abrufadapter";
import { pinGeprueft, pinLesen } from "./bankgeheimnisse";
import { freigabeLoeschen, freigabenOffen } from "./zeitplanzustand";
import { jsonTyp, koerperLesen, sendenJson, versionPruefen, ZuGross, type LeitungOptionen } from "./leitung";
import { abweisung, geraetAusweisen, type Tor } from "./tor";

/** Ein Auftrag trägt ein paar Kennungen und höchstens eine PIN oder TAN. */
const MAX_KOERPER = 8 * 1024;

/** Alles, was ein Auftrag braucht: die Aufträge und die Wahl des Adapters. */
export interface AuftragEinrichtung {
  readonly auftraege: Auftraege;
  readonly adapterFuer: AdapterWahl;
  /** Der Entwicklungsserver mit Probebank: sie braucht keine Produktnummer. */
  readonly probebank?: boolean;
}

/** Alles, was die Endpunkte brauchen. */
export type AbrufEinrichtung = AuftragEinrichtung;

type Aktion = (typeof ABRUFAKTIONEN)[number];

const ISO_DATUM = /^\d{4}-\d{2}-\d{2}$/;

/** Das Datum gibt es: der Regex sagt nur, wie es aussieht (`application/CLAUDE.md`: Form per Regex, Existenz im Kern — hier genügt der Kalender). */
function istTag(wert: unknown): wert is string {
  if (typeof wert !== "string" || !ISO_DATUM.test(wert)) return false;
  const d = new Date(`${wert}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === wert;
}

const istText = (wert: unknown, max: number): wert is string => typeof wert === "string" && wert.length > 0 && wert.length <= max;

/** Ein Wort für Fortschritt: der Adapter meldet, wo er steht. */
function mitFortschritt(adapter: Abrufadapter, melden: (stufe: string) => void): Abrufadapter {
  type Sitzung = Awaited<ReturnType<Abrufadapter["anmelden"]>>;
  return {
    id: adapter.id,
    name: adapter.name,
    async anmelden(zugang, pin, frageTan) {
      melden("anmelden");
      const s = await adapter.anmelden(zugang, pin, frageTan);
      const huelle: Sitzung = {
        konten: s.konten,
        bankparameter: () => s.bankparameter(),
        hinweise: s.hinweise,
        bankNachrichten: s.bankNachrichten,
        tanVerfahren: s.tanVerfahren,
        profil: s.profil,
        saldo: (k) => (melden("saldo"), s.saldo(k)),
        umsaetze: (k, von, bis, format) => (melden("umsaetze"), s.umsaetze(k, von, bis, format)),
        depot: (k, echtzeit) => (melden("depot"), s.depot(k, echtzeit)),
      };
      return huelle;
    },
  };
}

function eingabeUngueltig(antwort: ServerResponse): void {
  sendenJson(antwort, 400, { fehler: "ungueltig", meldung: "Die Eingabe passt nicht." });
}

/** Ein `FachlicherFehler` geht als 422 mit Schlüssel hinaus, wie bei den Aufrufen der Leitung. */
function fachlich(antwort: ServerResponse, fehler: FachlicherFehler): void {
  sendenJson(antwort, 422, JSON.parse(`{"fehler":${fehlerKodieren(fehler)}}`) as unknown);
}

/** Was ein Auftrag zum Start braucht — von einem Gerät (HTTP) oder vom Zeitplan. */
export interface AuftragAnlage {
  readonly art: Auftragsart;
  readonly zugangId: string;
  /** Nur für diesen einen Auftrag; fehlt sie, gilt die hinterlegte. */
  readonly pin?: string;
  readonly rueckgriffTage?: number;
  /** Heute als ISO-Datum; Pflicht für `abruf`. */
  readonly heute: string;
  /** Gerätename oder „Zeitplan“ — nur für Anzeige und Protokoll. */
  readonly starter: string;
  /**
   * Gesetzt NUR vom Zeitplan: die Antwort auf jede Rückfrage der Bank, statt sie einem Gerät
   * zu stellen. Nachts beantwortet niemand etwas (`server/zeitplan.ts`); der Lauf bekommt die
   * Antwort des Zeitplans, nicht die des Auftrags.
   */
  readonly nachts?: TanFrager;
}

/**
 * Legt einen Auftrag an — die EINE Stelle, an der der Server einen Abruf startet, für ein
 * Gerät wie für den Zeitplan: derselbe Zugang aus dem Bestand, derselbe Adapter, dieselbe PIN-
 * Regel, dieselbe Ausführung. Wirft `FachlicherFehler` (Schlüssel), wenn es nicht geht.
 *
 * Ein erfolgreich durchgelaufener Auftrag nimmt eine offene „Freigabe nötig“ dieses Zugangs
 * weg, egal wer ihn gestartet hat: gelaufen ist, was die Freigabe verlangte. Der Zeitplan
 * entscheidet das für seine eigenen Läufe selbst (er weiss, ob er eine Rückfrage unbeantwortet
 * lassen musste), deshalb nicht hier.
 */
export async function auftragAnlegen(db: Datenbankzugang, abruf: AuftragEinrichtung, a: AuftragAnlage): Promise<string> {
  // Den Zugang liest der Server aus SEINEM Bestand — nie aus der Anfrage: ein Gerät soll weder
  // eine andere Adresse noch fremde Bankparameter mitbringen können.
  const zugang = (await dienste.bankzugaenge()).find((z) => z.id === a.zugangId);
  if (!zugang) throw new FachlicherFehler("server.abruf.zugangUnbekannt");

  // Zuerst der Adapter (Art des Zugangs, Produktnummer, Probebank), dann die PIN: fehlt dem
  // Betreiber die Produktnummer, hilft keine PIN, und der Hinweis soll auf das Eigentliche zeigen.
  const adapter = await abruf.adapterFuer(zugang, { nachts: a.nachts !== undefined });
  let pin: string;
  if (a.pin !== undefined && a.pin !== "") {
    // Für diesen einen Auftrag: benutzt, nicht gespeichert.
    const gegeben = pinGeprueft(a.pin);
    if (gegeben === null) throw new FachlicherFehler("server.abruf.pinFehlt");
    pin = gegeben;
  } else {
    const hinterlegt = await pinLesen(db, zugang.id);
    if (hinterlegt === null) throw new FachlicherFehler("server.abruf.pinFehlt");
    pin = hinterlegt;
  }

  const auftrag = abruf.auftraege.starten(a.art, zugang.id, a.starter, [pin], async ({ frageTan, fortschritt }) => {
    const m = mitFortschritt(adapter, fortschritt);
    const frager = a.nachts ?? frageTan;
    const ergebnis =
      a.art === "abruf"
        ? await dienste.bankAbrufenMit(m, zugang, pin, frager, a.heute, a.rueckgriffTage)
        : await dienste.bankzugangPruefenMit(m, zugang, pin, frager);
    if (a.nachts === undefined) await freigabeLoeschen(db, zugang.id);
    return ergebnis;
  });
  console.log(`Abruf: "${a.starter}" hat einen Auftrag (${a.art}) gestartet.`);
  return auftrag;
}

async function starten(
  db: Datenbankzugang,
  koerper: Record<string, unknown>,
  geraetName: string,
  abruf: AbrufEinrichtung,
  antwort: ServerResponse,
): Promise<void> {
  const art = koerper.art;
  if (art !== "abruf" && art !== "pruefen") return eingabeUngueltig(antwort);
  if (!istText(koerper.zugangId, 64)) return eingabeUngueltig(antwort);
  const rueckgriff = koerper.rueckgriffTage;
  if (rueckgriff !== undefined && !(Number.isInteger(rueckgriff) && (rueckgriff as number) >= 1 && (rueckgriff as number) <= 3650)) return eingabeUngueltig(antwort);
  if (art === "abruf" && !istTag(koerper.heute)) return eingabeUngueltig(antwort);
  if (koerper.pin !== undefined && typeof koerper.pin !== "string") return eingabeUngueltig(antwort);

  const auftrag = await auftragAnlegen(db, abruf, {
    art,
    zugangId: koerper.zugangId,
    pin: koerper.pin as string | undefined,
    rueckgriffTage: rueckgriff as number | undefined,
    heute: koerper.heute as string,
    starter: geraetName,
  });
  sendenJson(antwort, 200, { auftrag });
}

/** Die Antwort mit der Kodierung der Leitung: Ergebnisse tragen `Map`, `Set` und `Date`. */
function senden(antwort: ServerResponse, wert: unknown): void {
  antwort.writeHead(200, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  antwort.end(kodieren(wert));
}

/**
 * Behandelt `/api/abruf/*`. `false`, wenn der Pfad nicht dazu gehört; sonst ist die Antwort
 * Sache dieser Funktion. CORS und Vorabfrage hat die Leitung schon erledigt (sie gelten für
 * ganz `/api/`).
 */
export async function abrufBehandeln(
  db: Datenbankzugang,
  anfrage: IncomingMessage,
  antwort: ServerResponse,
  optionen: LeitungOptionen,
  tor: Tor,
  abruf: AbrufEinrichtung,
): Promise<boolean> {
  const pfad = new URL(anfrage.url ?? "/", "http://lokal").pathname;
  if (!pfad.startsWith(PRAEFIX_ABRUF)) return false;

  if (anfrage.method !== "POST") {
    sendenJson(antwort, 405, { fehler: "nur POST" }, true, { allow: "POST" });
    return true;
  }

  let ausweis;
  try {
    ausweis = await geraetAusweisen(db, anfrage, tor, optionen.jetzt());
  } catch (e) {
    console.error("Prüfung des Geräts gescheitert:", e instanceof Error ? e.message : "unbekannt");
    sendenJson(antwort, 500, { fehler: "Interner Fehler" }, true);
    return true;
  }
  if (ausweis.art !== "ok") {
    const { status, koerper } = abweisung(ausweis);
    sendenJson(antwort, status, koerper, true);
    return true;
  }

  if (!versionPruefen(anfrage, antwort)) return true;
  if (!jsonTyp(anfrage)) {
    sendenJson(antwort, 415, { fehler: "nur application/json" }, true);
    return true;
  }
  const aktion = pfad.slice(PRAEFIX_ABRUF.length);
  if (!(ABRUFAKTIONEN as readonly string[]).includes(aktion)) {
    sendenJson(antwort, 404, { fehler: "unbekannte Aktion" }, true);
    return true;
  }

  let koerper: Record<string, unknown>;
  try {
    const text = await koerperLesen(anfrage, MAX_KOERPER);
    const roh: unknown = text.trim() === "" ? {} : dekodieren(text);
    if (typeof roh !== "object" || roh === null || Array.isArray(roh)) throw new Error("kein Objekt");
    koerper = roh as Record<string, unknown>;
  } catch (e) {
    if (e instanceof ZuGross) sendenJson(antwort, 413, { fehler: "zu gross" }, true);
    else sendenJson(antwort, 400, { fehler: "ungueltig", meldung: e instanceof KodierungsFehler ? e.message : "kein gültiges Objekt" });
    return true;
  }

  try {
    const geraet = ausweis.geraet;
    switch (aktion as Aktion) {
      case "starten":
        await starten(db, koerper, geraet.name, abruf, antwort);
        break;
      case "stand": {
        if (!istText(koerper.auftrag, 64)) return eingabeUngueltig(antwort), true;
        const stand = abruf.auftraege.stand(koerper.auftrag);
        if (!stand) throw new FachlicherFehler("server.abruf.auftragUnbekannt");
        senden(antwort, stand);
        break;
      }
      case "tan": {
        if (!istText(koerper.auftrag, 64) || !istText(koerper.frage, 64)) return eingabeUngueltig(antwort), true;
        // Eine TAN ist kurz; was Steuerzeichen trägt oder lang ist, ist ein eingefügter Fehler.
        if (!istText(koerper.tan, 100) || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(koerper.tan)) return eingabeUngueltig(antwort), true;
        abruf.auftraege.tan(koerper.auftrag, koerper.frage, koerper.tan);
        console.log(`Abruf: Gerät "${geraet.name}" hat eine Rückfrage beantwortet.`);
        sendenJson(antwort, 200, {});
        break;
      }
      case "freigaben": {
        // Für jedes entsperrte Gerät, wie der Rest: wo eine Freigabe fehlt, soll es sie geben
        // können. Nur Kennung und Zeitpunkt, nie ein Text der Bank.
        sendenJson(antwort, 200, { freigaben: await freigabenOffen(db) });
        break;
      }
      case "abbrechen": {
        if (!istText(koerper.auftrag, 64)) return eingabeUngueltig(antwort), true;
        abruf.auftraege.abbrechen(koerper.auftrag);
        console.log(`Abruf: Gerät "${geraet.name}" hat einen Auftrag abgebrochen.`);
        sendenJson(antwort, 200, {});
        break;
      }
    }
  } catch (e) {
    if (e instanceof FachlicherFehler) {
      fachlich(antwort, e);
      return true;
    }
    // Nur Art und Text, nie das Objekt und nie die Argumente (PIN, TAN).
    console.error(`Abruf ${aktion} gescheitert:`, e instanceof Error ? e.name : "unbekannt");
    if (!antwort.headersSent) sendenJson(antwort, 500, { fehler: "Interner Fehler" });
  }
  return true;
}
