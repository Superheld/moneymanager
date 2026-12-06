// Die Endpunkte des Passkeys: `POST /api/passkey/<aktion>`.
//
// | Aktion | verlangt | tut |
// |---|---|---|
// | `status` | Geräte-Cookie | sagt, ob das Gerät entsperrt ist, einen Passkey einrichten muss oder entsperren kann |
// | `einrichten-start` | Cookie; hat das Gerät schon einen Passkey, auch die Sitzung | liefert die Optionen für `navigator.credentials.create` |
// | `einrichten-ende` | Cookie | prüft die Antwort, speichert den Passkey, eröffnet die Sitzung |
// | `entsperren-start` | Cookie | liefert die Optionen für `navigator.credentials.get` (nur Passkeys dieses Geräts) |
// | `entsperren-ende` | Cookie | prüft die Antwort, eröffnet die Sitzung; Fehlversuche bremst die `Sperre` |
// | `sperren` | Cookie | beendet die Sitzung (der Knopf „Sperren“) |
//
// **Nur über das Cookie.** Ein Token im Kopf hat an diesen Endpunkten nichts zu suchen: die
// Desktop-App entsperrt sich mit ihrer Passphrase, nicht mit einem Passkey (`tor.ts`); sie
// bekommt dieselbe 401 wie ein unbekanntes Token.
//
// **Wer noch keinen Passkey hat, richtet ihn mit dem Cookie allein ein** (so kommen die
// Geräte hinein, die es schon vor dem Passkey gab). Wer schon einen hat, braucht für einen
// weiteren die Sitzung: sonst könnte ein gestohlenes, gesperrtes Handy sich einen eigenen
// Passkey dazulegen. Der Weg „Passkey weg, neu einrichten“ geht über das Zurücksetzen durch
// einen Verwalter (`verwaltung.ts`, `geraete passkey-zuruecksetzen`).
//
// **Prüfungen wie an der Leitung:** Methode (405), Version (426), Inhaltstyp (415), Gerät
// (401), Körpergrösse (413), JSON (400). Die Fehlerantwort verrät nie, WARUM eine
// Bestätigung abgelehnt wurde: ein Angreifer lernt nichts, ein Nutzer versucht es einfach
// noch einmal. Der Grund steht nicht im Protokoll, nur dass es geschah und bei welchem Gerät.

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Datenbankzugang } from "../src/adapters/persistence/naht";
import { jsonTyp, koerperLesen, sendenJson, versionPruefen, ZuGross, type LeitungOptionen } from "./leitung";
import {
  bestaetigenAbschliessen,
  bestaetigenBeginnen,
  einrichtenAbschliessen,
  einrichtenBeginnen,
  PasskeyFehler,
  passkeysZaehlen,
} from "./passkey";
import { cookieSitzung, cookieSitzungLoeschen, sitzungsToken } from "./sitzung";
import { fensterGeraet, type Tor } from "./tor";

const PRAEFIX = "/api/passkey/";
const AKTIONEN = ["status", "einrichten-start", "einrichten-ende", "entsperren-start", "entsperren-ende", "sperren"] as const;
type Aktion = (typeof AKTIONEN)[number];

/** Eine Antwort des Authenticators trägt Attestation und Erweiterungen: mehr als ein Name, weit weniger als eine Datei. */
const MAX_KOERPER = 32 * 1024;

export async function passkeyBehandeln(
  db: Datenbankzugang,
  anfrage: IncomingMessage,
  antwort: ServerResponse,
  optionen: LeitungOptionen,
  tor: Tor,
): Promise<boolean> {
  const pfad = new URL(anfrage.url ?? "/", "http://lokal").pathname;
  if (!pfad.startsWith(PRAEFIX)) return false;
  if (anfrage.method !== "POST") {
    sendenJson(antwort, 405, { fehler: "nur POST" }, true, { allow: "POST" });
    return true;
  }
  const aktion = pfad.slice(PRAEFIX.length);
  if (!(AKTIONEN as readonly string[]).includes(aktion)) {
    sendenJson(antwort, 404, { fehler: "unbekannte Aktion" }, true);
    return true;
  }
  if (!versionPruefen(anfrage, antwort)) return true;
  if (!jsonTyp(anfrage)) {
    sendenJson(antwort, 415, { fehler: "nur application/json" }, true);
    return true;
  }
  const jetzt = optionen.jetzt();
  try {
    const geraet = await fensterGeraet(db, anfrage, jetzt);
    if (!geraet) {
      sendenJson(antwort, 401, { fehler: "nicht angemeldet" }, true);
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
      else sendenJson(antwort, 400, { fehler: "kein gültiges JSON-Objekt" });
      return true;
    }
    await ausfuehren(aktion as Aktion, db, anfrage, antwort, koerper, geraet, tor, jetzt);
  } catch (e) {
    // Nur Art und Text, nie das Objekt und nie die Argumente.
    console.error(`Passkey ${aktion} gescheitert:`, e instanceof Error ? `${e.name}: ${e.message}` : "unbekannt");
    if (!antwort.headersSent) sendenJson(antwort, 500, { fehler: "Interner Fehler" });
  }
  return true;
}

async function ausfuehren(
  aktion: Aktion,
  db: Datenbankzugang,
  anfrage: IncomingMessage,
  antwort: ServerResponse,
  koerper: Record<string, unknown>,
  geraet: { id: string; name: string },
  tor: Tor,
  jetzt: Date,
): Promise<void> {
  const sicher = tor.ursprung?.sicher ?? true;
  const hatSitzung = () => {
    const t = sitzungsToken(anfrage);
    return t !== null && tor.sitzungen.pruefen(t, geraet.id, jetzt);
  };
  const anzahl = await passkeysZaehlen(db, geraet.id);

  if (aktion === "status") {
    const zustand = !tor.ursprung ? "nichtKonfiguriert" : anzahl === 0 ? "einrichten" : hatSitzung() ? "entsperrt" : "gesperrt";
    return sendenJson(antwort, 200, { zustand });
  }

  if (aktion === "sperren") {
    const t = sitzungsToken(anfrage);
    if (t) tor.sitzungen.beenden(t);
    return sendenJson(antwort, 200, { zustand: "gesperrt" }, false, { "set-cookie": cookieSitzungLoeschen(sicher) });
  }

  // Ab hier braucht es einen Namen für WebAuthn. Ohne ihn lässt sich keine Zeremonie führen.
  const ursprung = tor.ursprung;
  if (!ursprung) return sendenJson(antwort, 409, { fehler: "nichtKonfiguriert" });

  if (aktion === "einrichten-start" || aktion === "einrichten-ende") {
    // Hat das Gerät schon einen Passkey, kommt ein weiterer nur aus einer entsperrten Sitzung.
    if (anzahl > 0 && !hatSitzung()) return sendenJson(antwort, 401, { fehler: "appGesperrt", passkey: "vorhanden" });
    try {
      if (aktion === "einrichten-start") {
        return sendenJson(antwort, 200, await einrichtenBeginnen(db, ursprung, tor.herausforderungen, geraet, jetzt));
      }
      await einrichtenAbschliessen(db, ursprung, tor.herausforderungen, geraet.id, koerper.antwort as never, jetzt);
    } catch (e) {
      if (e instanceof PasskeyFehler) return passkeyFehler(antwort, geraet.name, "Einrichten", e);
      throw e;
    }
    const token = tor.sitzungen.eroeffnen(geraet.id, jetzt);
    console.log(`Passkey: Gerät "${geraet.name}" hat einen Passkey eingerichtet.`);
    return sendenJson(antwort, 200, { zustand: "entsperrt" }, false, { "set-cookie": cookieSitzung(token, sicher) });
  }

  // entsperren-start / entsperren-ende
  if (anzahl === 0) return sendenJson(antwort, 401, { fehler: "appGesperrt", passkey: "fehlt" });
  const rest = tor.bestaetigung.verbleibend(geraet.id, jetzt);
  if (rest > 0) return zuVieleVersuche(antwort, rest);
  if (aktion === "entsperren-start") {
    return sendenJson(antwort, 200, await bestaetigenBeginnen(db, ursprung, tor.herausforderungen, geraet.id, jetzt));
  }
  try {
    await bestaetigenAbschliessen(db, ursprung, tor.herausforderungen, geraet.id, koerper.antwort as never, jetzt);
  } catch (e) {
    if (!(e instanceof PasskeyFehler)) throw e;
    // Ein Fehlversuch zählt, auch ein abgelaufener: wer bestätigt, hat eine frische Herausforderung geholt.
    if (tor.bestaetigung.fehlschlag(geraet.id, jetzt)) {
      console.log(`Passkey: Gerät "${geraet.name}" ist nach Fehlversuchen beim Entsperren gesperrt.`);
      return zuVieleVersuche(antwort, tor.bestaetigung.verbleibend(geraet.id, jetzt));
    }
    return passkeyFehler(antwort, geraet.name, "Entsperren", e);
  }
  tor.bestaetigung.erfolg(geraet.id);
  const token = tor.sitzungen.eroeffnen(geraet.id, jetzt);
  return sendenJson(antwort, 200, { zustand: "entsperrt" }, false, { "set-cookie": cookieSitzung(token, sicher) });
}

function zuVieleVersuche(antwort: ServerResponse, verbleibendMs: number): void {
  const sekunden = Math.max(1, Math.ceil(verbleibendMs / 1000));
  sendenJson(antwort, 429, { fehler: "zuVieleVersuche", wartenSekunden: sekunden }, false, { "retry-after": String(sekunden) });
}

function passkeyFehler(antwort: ServerResponse, name: string, was: string, fehler: PasskeyFehler): void {
  // Der Grund nach aussen: verfallen (neu anfangen) oder abgelehnt; nie, was genau nicht stimmte.
  console.log(`Passkey: ${was} für Gerät "${name}" nicht angenommen (${fehler.art}).`);
  const status = fehler.art === "zuViele" ? 409 : 400;
  sendenJson(antwort, status, { fehler: fehler.art === "zuViele" ? "zuVielePasskeys" : fehler.art });
}
