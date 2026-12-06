// Der Adapter, mit dem der Server bei der Bank abruft — und die Prüfung, wohin er darf.
//
// **Das hier ist der einzige Weg des Servers nach draussen.** Der Server-Code selbst ruft
// kein `fetch` und öffnet keine Verbindung (`ausgang.test.ts`); die Bibliothek `lib-fints`
// tut es, und sie ist nur über `fintsAdapter.ts` erreichbar, in genau dieser Datei gebaut, mit
// einem Endpunkt, der in der DK-Bankenliste steht. Ein Zugang, dessen Adresse dort fehlt,
// wird nie angesprochen — auch dann nicht, wenn ein Gerät sie so eingetragen hat. (Die
// Adresse kommt aus einem Bankzugang, den jedes freigegebene Gerät anlegen kann; ohne diese
// Prüfung wäre der Server ein Weg, mit seinem Netz an eine beliebige Adresse zu schicken,
// samt der PIN, die er hält.)
//
// **Die Produktnummer kommt nur aus der Verwaltung** (`produktnummerLesen`), nie aus
// `import.meta.env` und nie aus der Umgebung: der Server bringt keine mit.
//
// **Die Probebank** (`src/adapters/fints/probebank.ts`) ersetzt FinTS NUR in einem
// Entwicklungsserver (`MM_PROBEBANK=1` auf einem Spielstand, `start.ts`). Dann geht der
// Abruf an keine echte Bank — auch nicht an die, die jemand als Zugang einträgt: ein Zugang,
// der nicht auf die Probebank zeigt, ist dort ein Fehler, kein Abruf.

import { readFileSync } from "node:fs";
import { FachlicherFehler } from "../src/application/index";
import type { Abrufadapter } from "../src/application/index";
import { endpunktInListe, type Bankeintrag } from "../src/adapters/fints/bankenliste";
import { fintsAdapter } from "../src/adapters/fints/fintsAdapter";
import { probebank, PROBEBANK_URL } from "../src/adapters/fints/probebank";
import type { Datenbankzugang } from "../src/adapters/persistence/naht";
import { APP_VERSION } from "../src/version";
import { produktnummerLesen } from "./bankgeheimnisse";

/** Die DK-Bankenliste aus ihrer Datei (`public/bankenliste.json`, im Image bei der Oberfläche). */
export function bankenlisteLesen(datei: string): Bankeintrag[] {
  const roh = JSON.parse(readFileSync(datei, "utf8")) as { banken?: Bankeintrag[] };
  if (!Array.isArray(roh.banken)) throw new Error("Die Bankenliste hat keine Einträge (`banken`).");
  return roh.banken;
}

/**
 * Die Freigabe, die der Server dem FinTS-Adapter hereinreicht: der Endpunkt muss in der Liste
 * stehen, sonst Fehler. Mehr nicht — Node hat `fetch` und `Buffer`, und CORS gibt es dort nicht.
 * Ohne Liste (Datei fehlt) steht nichts darin, und jeder Endpunkt wird abgewiesen: fail closed.
 */
export function endpunktPruefung(liste: readonly Pick<Bankeintrag, "url">[]): (url: string) => void {
  return (url) => {
    if (!endpunktInListe(liste, url)) throw new FachlicherFehler("server.abruf.endpunktUnbekannt");
  };
}

export interface AbrufKonfiguration {
  /** Der Entwicklungsserver mit Probebank. Nur mit Spielstand-Merker (`start.ts`). */
  readonly probebank?: boolean;
  /** Die DK-Bankenliste. Ohne sie ruft der Server bei keiner Bank ab. */
  readonly bankenliste?: readonly Pick<Bankeintrag, "url">[];
  /**
   * NUR FÜR TESTS: ein eigener Adapter statt `fintsAdapter`. Er bekommt die Prüfung des
   * Endpunkts und ruft sie wie der echte beim Anmelden — so prüft der Test dieselbe Verdrahtung.
   */
  readonly adapterBauen?: (kontext: { produktnummer: string; endpunktFreigeben: (url: string) => void }) => Abrufadapter;
  /** Wie lange die decoupled-Freigabe der Probebank dauert. */
  readonly probebankDecoupledMs?: number;
  /**
   * Die Probebank fragt dem Zeitplan (nachts) nichts: ihr Lauf geht ohne Freigabe durch, damit
   * sich auch ein ERFOLGREICHER nächtlicher Lauf ansehen lässt. Ohne den Schalter fragt sie
   * wie bei jedem Abruf, und der nächtliche Lauf endet mit „Freigabe nötig“ — der Fall, den
   * eine echte Bank etwa alle 90 Tage stellt (`MM_PROBEBANK_NACHTS`, `start.ts`).
   */
  readonly probebankNachtsOhneRueckfrage?: boolean;
}

/** Für wen der Adapter gebraucht wird: `nachts` heisst, der Zeitplan startet den Lauf. */
export interface AdapterKontext {
  readonly nachts?: boolean;
}

/** Der Adapter für einen Zugang — oder ein `FachlicherFehler`, warum es keinen gibt. */
export type AdapterWahl = (zugang: { readonly art: string; readonly url: string }, kontext?: AdapterKontext) => Promise<Abrufadapter>;

export function adapterWahl(db: Datenbankzugang, konfig: AbrufKonfiguration): AdapterWahl {
  const liste = konfig.bankenliste ?? [];
  const endpunktFreigeben = endpunktPruefung(liste);
  return async (zugang, kontext = {}) => {
    // Nur FinTS läuft auf dem Server: der zweite Weg (`hanseatic`) ist experimentell, an die
    // Desktop-App gebunden und hängt an einem Ausweis, den der Server nie hält (`schnitt.ts`).
    if (zugang.art !== "fints") throw new FachlicherFehler("server.abruf.nurFints");

    if (konfig.probebank) {
      // Ein Entwicklungsserver ruft bei KEINER echten Bank ab, auch nicht „zur Probe“.
      if (zugang.url !== PROBEBANK_URL) throw new FachlicherFehler("server.abruf.nurProbebank");
      return probebank({ decoupledMs: konfig.probebankDecoupledMs, ohneRueckfrage: kontext.nachts === true && konfig.probebankNachtsOhneRueckfrage === true });
    }

    const produktnummer = await produktnummerLesen(db);
    if (!produktnummer) throw new FachlicherFehler("server.abruf.produktnummerFehlt");
    const bauen =
      konfig.adapterBauen ??
      ((k: { produktnummer: string; endpunktFreigeben: (url: string) => void }) =>
        fintsAdapter({ produktId: k.produktnummer, produktVersion: APP_VERSION, endpunktFreigeben: k.endpunktFreigeben }));
    return bauen({ produktnummer, endpunktFreigeben });
  };
}
