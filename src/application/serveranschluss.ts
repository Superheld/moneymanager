// Der Anschluss an den Server — wohin die App ruft, wer sie ist, und ob sie damit arbeitet.
//
// Die App kann statt mit dem Bestand auf diesem Rechner mit dem auf dem Server arbeiten
// (`server/CLAUDE.md`). Diese Datei hält, was dazu im LOKALEN Bestand steht: die Adresse,
// das Token des Geräts, der Freigabecode, solange die Freigabe aussteht, und den Schalter.
//
// **Warum im lokalen, verschlüsselten Bestand und nicht im Browser-Speicher:** das Token
// ist der Schlüssel zum Server. Im `localStorage` läge es unverschlüsselt in der Datei
// des Webviews; in `einstellung` liegt es hinter derselben Passphrase wie alles andere.
// Dasselbe gilt für die Adresse: wer sie hat, weiss, wo der Bestand liegt.
//
// **Das Token steht nie in einem Export.** Beide Exporte lesen die Tabelle `einstellung`
// nicht (`serveranschluss.test.ts` hält das fest); es steht auch in keinem Protokoll.
//
// **Welche Adressen erlaubt sind, steht hier und nicht erst in der CSP.** Die CSP
// (`src-tauri/tauri.conf.json`) sperrt, was der Webview ins Netz schickt; sie sagt aber
// nur „nein", ohne zu erklären. Die Eingabe lehnt dieselben Adressen mit einem Satz ab,
// der sagt warum — und beide Listen müssen übereinstimmen, was `absicherung.test.ts` prüft.

import { FachlicherFehler } from "../core";
import type { EinstellungenRepository } from "./ports";

const SCHLUESSEL_ADRESSE = "server.adresse";
const SCHLUESSEL_GERAETENAME = "server.geraetename";
const SCHLUESSEL_TOKEN = "server.token";
const SCHLUESSEL_FREIGABECODE = "server.freigabecode";
const SCHLUESSEL_FREIGEGEBEN = "server.freigegeben";
const SCHLUESSEL_BETRIEB = "server.betrieb";

/**
 * Die Schlüssel, die den Anschluss tragen. Ein Test hält daran fest, dass kein Export die
 * Tabelle liest, in der sie stehen.
 */
export const SERVERSCHLUESSEL: readonly string[] = [
  SCHLUESSEL_ADRESSE,
  SCHLUESSEL_GERAETENAME,
  SCHLUESSEL_TOKEN,
  SCHLUESSEL_FREIGABECODE,
  SCHLUESSEL_FREIGEGEBEN,
  SCHLUESSEL_BETRIEB,
];

/** Was die App über ihren Server weiss. `null` heisst: nicht angemeldet. */
export interface Serveranschluss {
  /** Ursprung ohne Pfad, wie `adresseTesten` ihn liefert (`https://pi.beispiel.ts.net`). */
  readonly adresse: string;
  readonly geraetename: string;
  /** Der Schlüssel dieses Geräts. Geht nur an den Client der Leitung, in keine Anzeige. */
  readonly token: string;
  /** Solange das Gerät wartet, der Code, den der Betreiber am Server vergleicht; danach `null`. */
  readonly freigabecode: string | null;
  /** Hat der Server das Gerät angenommen (die App hat nachgefragt und eine Antwort bekommen)? */
  readonly freigegeben: boolean;
  /** Arbeitet die App mit dem Server? Nur mit Freigabe möglich. */
  readonly betrieb: boolean;
}

export type Adressbefund =
  | { readonly ok: true; readonly adresse: string }
  | { readonly ok: false; readonly grund: "form" | "nichtErlaubt" | "pfad" | "entwicklung" };

/**
 * Ist das eine Adresse, an die die App einen Bestand schicken darf?
 *
 * Erlaubt sind genau zwei Arten: `https://<name>.ts.net` (ein Gerät im eigenen Tailnet,
 * mit Zertifikat über `tailscale serve`, auf einem der drei Ports, die `tailscale serve`
 * für HTTPS anbietet: 443, 8443, 10000 — die CSP lässt genau diese durch) und `http://127.0.0.1` oder `http://localhost`
 * (lokal ausprobieren, ohne Zertifikat). Alles andere lehnt schon diese Prüfung ab: die
 * App spricht nach draussen nur dahin, wo der Nutzer es ausdrücklich eingetragen hat, und
 * ein offener Adressraum wäre ein Weg, den Bestand an jeden Host zu schicken, den ein
 * Tippfehler oder eine untergeschobene Einstellung nennt.
 *
 * Eine Adresse mit Pfad, Abfrage oder Benutzerangabe wird abgelehnt statt bereinigt: die
 * Leitung hängt ihre Pfade an den Ursprung, und ein stilles Abschneiden machte aus einer
 * Eingabe eine andere.
 */
/** Die Ports von `tailscale serve` für HTTPS; `""` ist 443 (die URL lässt den Standardport weg). */
const TAILNET_PORTS: readonly string[] = ["", "8443", "10000"];

/**
 * `entwicklung` ist der Entwicklungs-Build (`import.meta.env.DEV`; die Anwendung kennt ihn
 * nicht, die Tür reicht ihn herein). Dort sind NUR lokale Adressen erlaubt: die Entwicklung
 * arbeitet gegen den Server in Docker auf diesem Rechner, mit dem erfundenen Spielstand
 * (`npm run server:lokal`). Eine Adresse im Tailnet führte zum Server im Betrieb — mit
 * echten Daten —, und die sollen nie in die Entwicklung kommen. Die Adresse wird deshalb
 * mit einem eigenen Grund abgelehnt, nicht als „nicht erlaubt": in der ausgelieferten App
 * wäre sie es.
 */
export interface Adressoptionen {
  readonly entwicklung?: boolean;
}

export function adresseTesten(eingabe: string, optionen: Adressoptionen = {}): Adressbefund {
  const text = eingabe.trim();
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, grund: "form" };
  }
  if (url.username || url.password || url.search || url.hash || (url.pathname !== "/" && url.pathname !== "")) {
    return { ok: false, grund: "pfad" };
  }
  const host = url.hostname.toLowerCase();
  const tailnet =
    url.protocol === "https:" &&
    /^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/.test(host) &&
    TAILNET_PORTS.includes(url.port);
  const lokal = url.protocol === "http:" && (host === "127.0.0.1" || host === "localhost");
  if (!tailnet && !lokal) return { ok: false, grund: "nichtErlaubt" };
  if (optionen.entwicklung && !lokal) return { ok: false, grund: "entwicklung" };
  return { ok: true, adresse: url.origin };
}

/** „Nicht gesetzt" ist ein leerer Text: die Tabelle kennt kein Löschen. */
const gesetzt = (wert: string | undefined): wert is string => typeof wert === "string" && wert !== "";

/** Der Anschluss, oder `null`, wenn keine Anmeldung gespeichert ist. */
export async function serveranschlussLaden(repo: EinstellungenRepository): Promise<Serveranschluss | null> {
  const kv = await repo.lesen();
  const adresse = kv[SCHLUESSEL_ADRESSE];
  const token = kv[SCHLUESSEL_TOKEN];
  if (!gesetzt(adresse) || !gesetzt(token)) return null;
  // Eine gespeicherte Adresse wird bei jedem Lesen erneut geprüft: ein Wert, der von Hand
  // oder von einer anderen Fassung in die Tabelle kam, soll nicht an der Eingabe vorbei
  // zur Adresse eines Aufrufs werden.
  const befund = adresseTesten(adresse);
  if (!befund.ok) return null;
  const freigegeben = kv[SCHLUESSEL_FREIGEGEBEN] === "ja";
  const code = kv[SCHLUESSEL_FREIGABECODE];
  return {
    adresse: befund.adresse,
    geraetename: kv[SCHLUESSEL_GERAETENAME] ?? "",
    token,
    freigabecode: gesetzt(code) ? code : null,
    freigegeben,
    // Der Schalter zählt nur mit Freigabe; ohne sie ist er, was auch immer in der Tabelle steht, aus.
    betrieb: freigegeben && kv[SCHLUESSEL_BETRIEB] === "an",
  };
}

/** Merkt sich eine frische Anmeldung (wartend, Schalter aus). Ersetzt eine frühere. */
export async function serveranschlussSpeichern(
  repo: EinstellungenRepository,
  angemeldet: { adresse: string; geraetename: string; token: string; freigabecode: string },
): Promise<void> {
  await repo.schreiben(SCHLUESSEL_ADRESSE, angemeldet.adresse);
  await repo.schreiben(SCHLUESSEL_GERAETENAME, angemeldet.geraetename);
  await repo.schreiben(SCHLUESSEL_TOKEN, angemeldet.token);
  await repo.schreiben(SCHLUESSEL_FREIGABECODE, angemeldet.freigabecode);
  await repo.schreiben(SCHLUESSEL_FREIGEGEBEN, "");
  await repo.schreiben(SCHLUESSEL_BETRIEB, "");
}

/** Der Server hat das Gerät angenommen: der Code ist erledigt, der Schalter wird frei. */
export async function serverFreigabeVermerken(repo: EinstellungenRepository): Promise<void> {
  await repo.schreiben(SCHLUESSEL_FREIGEGEBEN, "ja");
  await repo.schreiben(SCHLUESSEL_FREIGABECODE, "");
}

/** Schaltet die Arbeit mit dem Server ein oder aus. Ohne Freigabe geht es nicht. */
export async function serverBetriebSchalten(repo: EinstellungenRepository, an: boolean): Promise<void> {
  if (an && (await serveranschlussLaden(repo))?.freigegeben !== true) {
    throw new FachlicherFehler("server.nichtFreigegeben");
  }
  await repo.schreiben(SCHLUESSEL_BETRIEB, an ? "an" : "");
}

/** Vergisst Token und Adresse. Der lokale Bestand wird nicht berührt. */
export async function serverAbmelden(repo: EinstellungenRepository): Promise<void> {
  for (const schluessel of SERVERSCHLUESSEL) await repo.schreiben(schluessel, "");
}
