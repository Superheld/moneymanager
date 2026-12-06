// Der Client der Abrufaufträge: startet einen Auftrag auf dem Server, fragt seinen Stand ab
// und beantwortet die Rückfragen der Bank mit dem ÖRTLICHEN `frageTan` des Aufrufers.
//
// Von außen sieht er aus wie der lokale Abruf: `bankAbrufen(zugang, pin, frageTan, heute)`
// liefert ein `Abrufergebnis` oder wirft, und die Oberfläche zeigt dieselben Dialoge. Was
// dazwischen liegt, ist der Server — er hält die Bankverbindung, wir halten den Menschen.
//
// **Zwei Rückfragen, zwei Wege.** Bei *abtippen* zeigt `frageTan` den Dialog, die eingegebene
// TAN geht mit `tan` zurück, `undefined` (Dialog geschlossen) wird zu `abbrechen`. Bei
// *decoupled* gibt es nichts zu schicken: der Server fragt die Bank selbst, wir zeigen nur die
// Anzeige und ziehen sie zurück (`AbortSignal`), sobald der Stand die Frage nicht mehr nennt —
// derselbe Vertrag wie lokal (`TanFrager`). Das Signal gilt auch bei *abtippen*: läuft die Frage
// am Server ab, soll der Dialog nicht stehen bleiben.
//
// **Es fragt ab, es hört nicht zu.** Kein offener Strom, kein Push: die Verbindung bliebe über
// Tailscale und `tailscale serve` ein Dauerzustand, den ein Handy beim Sperren verliert. Jede
// Sekunde ein kurzer Aufruf ist dasselbe in robust, und ein Auftrag überlebt den Client.
//
// **Kein stiller Rückfall auf lokal.** Ein Netzfehler beim Abfragen ist ein `LeitungFehler`;
// der Auftrag läuft auf dem Server weiter, und ein anderes Gerät kann ihn dort sehen.

import { FachlicherFehler, type Bankzugang, type TanFrager, type TanHerausforderung } from "../../application";
import type { Abrufergebnis, Bankzugangspruefung } from "../../application";
import { antwortAuswerten, aufrufen, LeitungFehler, senden, type Verbindung } from "./client";
import { kodieren } from "./kodierung";
import { PRAEFIX_ABRUF, type Abrufaktion, type AuftragFrage, type AuftragStand, type AuftragStart } from "./abrufform";

export interface AuftragOptionen {
  /** Wie oft der Stand abgefragt wird. Eine Sekunde: eine TAN soll nicht merklich warten. */
  readonly intervallMs?: number;
  /** Ersetzbar für Tests. */
  readonly warten?: (ms: number) => Promise<void>;
}

const INTERVALL_MS = 1000;
const warten = (ms: number) => new Promise<void>((fertig) => setTimeout(fertig, ms));

async function aktion(verbindung: Verbindung, name: Abrufaktion, koerper: Record<string, unknown>): Promise<unknown> {
  if (!verbindung.token && !verbindung.cookie) throw new LeitungFehler("nichtAngemeldet");
  const { status, text } = await senden(
    verbindung,
    `${PRAEFIX_ABRUF}${name}`,
    kodieren(koerper),
    verbindung.token ? { authorization: `Bearer ${verbindung.token}` } : {},
  );
  return antwortAuswerten(status, text);
}

function herausforderung(frage: AuftragFrage): TanHerausforderung {
  return {
    text: frage.text,
    decoupled: frage.decoupled,
    bild: frage.bild
      ? { mimeType: frage.bild.mimeType, daten: Uint8Array.from(atob(frage.bild.base64), (z) => z.charCodeAt(0)) }
      : undefined,
  };
}

/**
 * Führt einen Auftrag bis zum Ende: das Ergebnis, oder ein Fehler — `FachlicherFehler` mit dem
 * Schlüssel des Servers, `LeitungFehler` bei Netz und Anmeldung.
 */
export async function auftragAusfuehren(
  verbindung: Verbindung,
  start: AuftragStart,
  frageTan: TanFrager,
  optionen: AuftragOptionen = {},
): Promise<unknown> {
  const gestartet = (await aktion(verbindung, "starten", {
    art: start.art,
    zugangId: start.zugangId,
    ...(start.pin ? { pin: start.pin } : {}),
    ...(start.rueckgriffTage != null ? { rueckgriffTage: start.rueckgriffTage } : {}),
    ...(start.heute ? { heute: start.heute } : {}),
  })) as { auftrag: string };
  const auftrag = gestartet.auftrag;

  // Die Frage, die gerade angezeigt wird — höchstens eine.
  // (Mit `as`, weil TypeScript Zuweisungen in den Funktionen unten nicht in die Schleife trägt.)
  let offen = null as { readonly id: string; readonly zurueck: AbortController } | null;
  // Ein Fehler beim Beantworten läuft neben der Schleife; sie reicht ihn weiter.
  let nebenfehler = null as unknown;

  const frageSchliessen = () => {
    offen?.zurueck.abort();
    offen = null;
  };

  function frageAnzeigen(frage: AuftragFrage): void {
    const zurueck = new AbortController();
    offen = { id: frage.id, zurueck };
    void frageTan(herausforderung(frage), zurueck.signal)
      .then(async (tan) => {
        // Wir selbst haben die Frage zurückgezogen (der Server nennt sie nicht mehr): die
        // Antwort, die der Dialog dabei meldet, ist keine Entscheidung des Menschen.
        if (zurueck.signal.aborted) return;
        // Bei decoupled gibt es nichts zu schicken. Wer den Hinweis wegklickt, bricht
        // nichts ab — wie lokal, wo die Antwort dort ebenfalls ignoriert wird.
        if (frage.decoupled) return;
        if (tan === undefined) await aktion(verbindung, "abbrechen", { auftrag });
        else await aktion(verbindung, "tan", { auftrag, frage: frage.id, tan });
      })
      .catch((e: unknown) => {
        nebenfehler ??= e;
      });
  }

  try {
    for (;;) {
      const stand = (await aktion(verbindung, "stand", { auftrag })) as AuftragStand;
      if (nebenfehler) throw nebenfehler;

      // Die offene Frage folgt dem Stand: neu angezeigt, wenn eine neue da ist, weggenommen,
      // wenn der Server sie nicht mehr nennt (beantwortet, abgelaufen, abgebrochen).
      const aktuell = stand.zustand === "tanNoetig" ? stand.frage : undefined;
      if (offen && offen.id !== aktuell?.id) frageSchliessen();
      if (aktuell && !offen) frageAnzeigen(aktuell);

      if (stand.zustand === "fertig") return stand.ergebnis;
      if (stand.zustand === "fehler") throw new FachlicherFehler(stand.fehler?.code ?? "server.abruf.fehlgeschlagen", stand.fehler?.werte);
      if (stand.zustand === "abgebrochen") throw new FachlicherFehler("server.abruf.abgebrochen");

      await (optionen.warten ?? warten)(optionen.intervallMs ?? INTERVALL_MS);
    }
  } finally {
    frageSchliessen();
  }
}

/**
 * Setzt einen Aufruf der Tür (`bankAbrufen`, `bankzugangPruefen`) in einen Auftrag um — die
 * Weiche ruft das im Server-Betrieb und im Fenster statt der lokalen Funktion.
 *
 * Die Argumente sind die der lokalen Funktion; die PIN geht nur mit, wenn jemand eine
 * getippt hat. Ohne sie nimmt der Server die hinterlegte.
 */
export async function abrufAufruf(
  verbindung: Verbindung,
  name: "bankAbrufen" | "bankzugangPruefen",
  argumente: readonly unknown[],
  optionen: AuftragOptionen = {},
): Promise<unknown> {
  const zugang = argumente[0] as Bankzugang;
  const pin = typeof argumente[1] === "string" ? argumente[1] : "";
  const frageTan = argumente[2] as TanFrager;
  if (name === "bankAbrufen") {
    const heute = argumente[3] as string;
    const rueckgriffTage = argumente[4] as number | undefined;
    return (await auftragAusfuehren(
      verbindung,
      { art: "abruf", zugangId: zugang.id, pin, heute, rueckgriffTage },
      frageTan,
      optionen,
    )) as Abrufergebnis;
  }
  // Der Server prüft einen Zugang, den er kennt: beim Anlegen eines Kontos gibt es ihn
  // noch nicht. Er wird dann zuerst abgelegt (ohne Bankparameter — die kommen aus der
  // Prüfung). Ein bekannter Zugang wird NICHT überschrieben: die Kopie hier kann älter sein
  // als die Bankparameter, die der Server inzwischen hält.
  const bekannte = (await aufrufen(verbindung, "bankzugaenge", [])) as Bankzugang[];
  if (!bekannte.some((z) => z.id === zugang.id)) await aufrufen(verbindung, "bankzugangSpeichern", [zugang]);
  return (await auftragAusfuehren(verbindung, { art: "pruefen", zugangId: zugang.id, pin }, frageTan, optionen)) as Bankzugangspruefung;
}
