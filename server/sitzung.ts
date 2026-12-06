// Die Sitzung des Fensters: was nach einem bestätigten Passkey gilt, bis sie abläuft.
//
// **Warum es sie gibt.** Das Geräte-Cookie (`mm_geraet`) sagt, WELCHES Gerät ruft; es läuft
// ein Jahr und liegt auf einem Handy, das jemand verlieren kann. Die Sitzung sagt, dass vor
// kurzem JEMAND dieses Gerät entsperrt hat (Face ID, Touch ID oder Gerätecode, verlangt per
// `userVerification: required`). Ein Fenster-Gerät kommt nur mit beidem an den Bestand.
//
// **Nur im Speicher, nur als Hash.** Der Server hält vom Sitzungstoken nur seinen SHA-256
// (wie bei den Geräten, `geraete.ts`): ein Speicherabzug verrät kein Token, das sich
// benutzen liesse. Ein Neustart des Servers beendet alle Sitzungen, und das ist gewollt:
// der Neustart ist ein Eingriff des Betreibers, und wer danach arbeiten will, hält kurz sein
// Gesicht hin. Eine Tabelle dafür wäre ein Schreibzugriff je Anfrage und ein weiterer Ort,
// an dem etwas liegen bliebe.
//
// **Zwei Fristen, jede mit Grund.**
// - *Untätigkeit, 15 Minuten.* Wer das Handy weglegt, soll nicht Stunden später noch offen
//   dastehen. Fünfzehn Minuten sind lang genug, dass ein Anruf oder ein Blick in eine andere
//   App nicht ständig entsperren lässt, und kurz genug, dass ein liegen gelassenes Handy
//   nicht lange offen ist. Jede Anfrage verlängert (gleitend).
// - *Höchstdauer, 12 Stunden.* Auch wer ununterbrochen arbeitet, bestätigt einmal je
//   Arbeitstag neu: eine gestohlene Sitzung (etwa über einen Zwischenhändler im Netz) hält
//   nicht ewig, nur weil sie benutzt wird.
// Beide stehen hier als Konstanten, nicht in der Umgebung: eine Sicherheitsgrenze, die man
// per Einstellung weit aufdrehen kann, wird irgendwann aufgedreht.
//
// **Der Client hält das Token nur im Speicher.** Der Server gibt es einmal im Antwortkörper
// des erfolgreichen Entsperrens heraus, ohne Cookie; das Fenster schickt es im Kopf
// `x-mm-sitzung` mit. Ein Cookie wäre nach dem Beenden der App wieder da und liesse sie ohne
// Face ID öffnen — der Eigentümer will bei jedem Start fragen. Dass ein Skript der Seite das
// Token lesen kann (kein `HttpOnly`), ist der Preis: es gilt höchstens 15 Minuten ohne Anfrage
// und nur zusammen mit dem `HttpOnly`-Geräte-Cookie, das kein Skript sieht.
//
// **Die Sitzung gehört zu einem Gerät.** Sie wird mit der Id des Geräts angelegt und gilt
// nur zusammen mit dessen Cookie: ein Sitzungstoken allein (ein zweites Gerät, ein
// kopiertes Cookie) öffnet nichts.

import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { KOPF_SITZUNG } from "../src/adapters/leitung/version";

/** So lange darf eine Sitzung ohne Anfrage ruhen. */
export const LEERLAUF_MS = 15 * 60 * 1000;
/** So lange gilt eine Sitzung höchstens, egal wie fleissig sie benutzt wird. */
export const HOECHSTDAUER_MS = 12 * 60 * 60 * 1000;

/**
 * Der Kopf, in dem das Fenster die Sitzung mitschickt. Die Sitzung steht nur im Arbeitsspeicher
 * der laufenden Seite (nie in einem Cookie oder Speicher des Browsers): jeder Start der App —
 * Neuladen, Kaltstart, Beenden — verliert sie und fragt wieder nach dem Passkey.
 */
export { KOPF_SITZUNG };
/** Das Cookie von früher; nur noch zum Abräumen (`cookieSitzungLoeschen`) bekannt. */
export const COOKIE_SITZUNG = "mm_sitzung";
const TOKEN_FORM = "[A-Za-z0-9_-]{20,128}";

interface Eintrag {
  readonly geraetId: string;
  readonly beginn: number;
  zuletzt: number;
}

const hash = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

export class Sitzungen {
  private readonly eintraege = new Map<string, Eintrag>();

  /** Beginnt eine Sitzung für das Gerät und liefert ihr Token (das einzige Mal, dass es im Klartext vorkommt). */
  eroeffnen(geraetId: string, jetzt: Date): string {
    this.aufraeumen(jetzt);
    const token = randomBytes(32).toString("base64url");
    this.eintraege.set(hash(token), { geraetId, beginn: jetzt.getTime(), zuletzt: jetzt.getTime() });
    return token;
  }

  /**
   * Gilt das Token für dieses Gerät? Eine gültige Sitzung wird verlängert; eine abgelaufene
   * wird beim Nachsehen entfernt, nicht erst bei einem Zeitgeber (es gibt keinen).
   */
  pruefen(token: string, geraetId: string, jetzt: Date): boolean {
    const schluessel = hash(token);
    const e = this.eintraege.get(schluessel);
    if (!e) return false;
    const t = jetzt.getTime();
    if (t - e.zuletzt > LEERLAUF_MS || t - e.beginn > HOECHSTDAUER_MS) {
      this.eintraege.delete(schluessel);
      return false;
    }
    // Das Token eines anderen Geräts bleibt gültig für SEIN Gerät: es wird nicht gelöscht.
    if (e.geraetId !== geraetId) return false;
    e.zuletzt = t;
    return true;
  }

  beenden(token: string): void {
    this.eintraege.delete(hash(token));
  }

  /** Beendet alle Sitzungen eines Geräts (widerrufen, Passkeys zurückgesetzt). */
  beendenFuerGeraet(geraetId: string): void {
    for (const [schluessel, e] of this.eintraege) if (e.geraetId === geraetId) this.eintraege.delete(schluessel);
  }

  private aufraeumen(jetzt: Date): void {
    const t = jetzt.getTime();
    for (const [schluessel, e] of this.eintraege) {
      if (t - e.zuletzt > LEERLAUF_MS || t - e.beginn > HOECHSTDAUER_MS) this.eintraege.delete(schluessel);
    }
  }
}

/**
 * Das Sitzungstoken aus dem Kopf der Anfrage; `null`, wenn keines da ist oder es nicht die Form hat.
 * Es kommt NUR aus dem Kopf: ein mitgeschicktes Cookie `mm_sitzung` (so liefen Sitzungen bis
 * zur Umstellung) zählt nicht mehr, sonst wäre der Neustart der App wieder ohne Face ID offen.
 */
export function sitzungsToken(anfrage: IncomingMessage): string | null {
  const wert = anfrage.headers[KOPF_SITZUNG];
  if (typeof wert !== "string") return null;
  return new RegExp(`^${TOKEN_FORM}$`).test(wert) ? wert : null;
}

/** Trägt die Anfrage noch das alte Sitzungs-Cookie? Dann räumt der Server es beim nächsten Kontakt ab. */
export function altesSitzungsCookie(anfrage: IncomingMessage): boolean {
  return (anfrage.headers.cookie ?? "").split(";").some((teil) => teil.trim().startsWith(`${COOKIE_SITZUNG}=`));
}

/**
 * Setzt das alte Cookie abgelaufen. Gleiche Attribute wie damals (`Path=/`, `Secure`), sonst
 * hielte der Browser es für ein anderes und liesse das alte liegen.
 */
export function cookieSitzungLoeschen(sicher: boolean): string {
  return `${COOKIE_SITZUNG}=; HttpOnly;${sicher ? " Secure;" : ""} SameSite=Strict; Path=/; Max-Age=0`;
}
