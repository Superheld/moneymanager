// Der Client der Verwaltung: `POST /api/verwaltung/<aktion>` (Gegenstück zu `server/verwaltung.ts`).
//
// Er benutzt dieselbe Verbindung wie der Client der Leitung (Token im Kopf oder Cookie) und
// dieselben Fehler für alles, was das Netz und die Anmeldung betrifft (`LeitungFehler`). Was
// die Verwaltung selbst entscheidet — Passwort falsch, gesperrt, letzter Verwalter —, kommt als
// `VerwaltungFehler` mit dem Code des Servers an; die Oberfläche übersetzt ihn über den Code
// und nie über den Text der Antwort (der Text könnte ein Zwischenglied sein).

import { fehlerBei401, senden, versionsfehler, LeitungFehler, type Verbindung } from "./client";
import type { VerwaltungFehlercode, Verwaltungsaktion } from "./verwaltungsform";
import { PRAEFIX_VERWALTUNG } from "./verwaltungsform";

const CODES: readonly VerwaltungFehlercode[] = [
  "keinRecht",
  "passwortNichtGesetzt",
  "passwortNoetig",
  "passwortFalsch",
  "gesperrt",
  "letzterVerwalter",
  "unbekannt",
  "ungueltig",
  "exportZuGross",
];

export class VerwaltungFehler extends Error {
  constructor(
    public readonly code: VerwaltungFehlercode,
    public readonly wartenSekunden?: number,
  ) {
    // Fester Text je Code: nichts aus der Antwort wird übernommen.
    super(`Verwaltung: ${code}`);
    this.name = "VerwaltungFehler";
  }
}

/** Ruft eine Aktion der Verwaltung und liefert die Antwort des Servers. */
export async function verwaltungAufrufen<T>(verbindung: Verbindung, aktion: Verwaltungsaktion, koerper: Record<string, unknown> = {}): Promise<T> {
  if (!verbindung.token && !verbindung.cookie) throw new LeitungFehler("nichtAngemeldet");
  const { status, text } = await senden(
    verbindung,
    `${PRAEFIX_VERWALTUNG}${aktion}`,
    JSON.stringify(koerper),
    verbindung.token ? { authorization: `Bearer ${verbindung.token}` } : {},
  );
  if (status === 200) {
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new LeitungFehler("antwort", status);
    }
  }
  if (status === 401) throw fehlerBei401(text);
  if (status === 426) throw versionsfehler(text);
  if (status === 500) throw new LeitungFehler("server", status);
  try {
    const k = JSON.parse(text) as { fehler?: unknown; wartenSekunden?: unknown };
    const code = CODES.find((c) => c === k.fehler);
    if (code) throw new VerwaltungFehler(code, typeof k.wartenSekunden === "number" ? k.wartenSekunden : undefined);
  } catch (fehler) {
    if (fehler instanceof VerwaltungFehler) throw fehler;
  }
  // 404 ohne Code: ein Server, der die Verwaltung nicht kennt (älter als diese App).
  throw new LeitungFehler(status === 404 ? "aufrufUnbekannt" : "antwort", status);
}
