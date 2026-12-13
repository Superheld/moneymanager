// Die Weiche: ein Aufruf geht lokal oder über die Leitung — und nie beides.
//
// Sie ist der Kern der Tür (`adapters/dienstzugang.ts`), hier ohne Tauri und ohne React,
// damit sie der Server-Testlauf gegen einen echten Server prüfen kann und ein Fenster im
// Browser sie später mit einer anderen Quelle für Adresse und Token benutzt.
//
// **Entscheidung je Aufruf, nicht je Sitzung.** `betrieb()` wird bei jedem Aufruf gefragt;
// wer den Betrieb wechselt, lädt die Oberfläche neu (`ServerKarte`), und bis dahin gilt
// der alte — ein Wechsel mitten in einer Sitzung liesse Ergebnisse aus zwei Beständen in
// einem Screen zusammenkommen.

import type { Aenderungsmeldung } from "../../application";
import { abrufAufruf, type AuftragOptionen } from "./abrufclient";
import { aufrufenMitMeldung, LeitungFehler, type Verbindung } from "./client";
import { NichtImServerbetrieb, seiteImFenster, seiteImServerbetrieb } from "./serverbetrieb";

export type Betrieb =
  | { readonly art: "lokal" }
  | { readonly art: "server"; readonly adresse: string; readonly token: string }
  /**
   * Das Fenster: die Oberfläche läuft im Browser, ausgeliefert vom Server selbst, und
   * arbeitet nur mit dessen Bestand. Die Adresse ist der eigene Ursprung; ein Token gibt
   * es hier nicht, die Anmeldung ist ein Cookie, das der Browser mitschickt.
   */
  | { readonly art: "fenster"; readonly adresse: string };

export interface WeicheOptionen {
  readonly betrieb: () => Betrieb;
  /** Wird gerufen, wenn die Leitung versagt (Netz, Anmeldung, Version) — für den Zustand „nicht erreichbar". */
  readonly beiStoerung?: (fehler: LeitungFehler) => void;
  readonly fetch?: Verbindung["fetch"];
  /** Für Abrufaufträge: wie oft der Stand abgefragt wird (Tests setzen es klein). */
  readonly auftrag?: AuftragOptionen;
  /**
   * Die Änderungsmeldung eines Aufrufs, der hier im Prozess lief (`meldungZu` in
   * `adapters/aenderungen.ts`, am Versprechen des Aufrufs) — und eines Abrufauftrags, der
   * keine mitbringt (dann ohne Versprechen: es gilt, was der Weg je Name meldet).
   * Hereingereicht, damit die Weiche die Tabelle der Schreibwege nicht kennen muss.
   */
  readonly meldung?: (name: string, versprechen: unknown) => Promise<Aenderungsmeldung> | null;
  /**
   * Bekommt die Meldung jedes Schreibaufrufs, der gelungen ist — lokal oder über die
   * Leitung derselbe Weg. Gerufen, BEVOR der Aufrufer das Ergebnis bekommt: wer danach
   * liest, liest schon gegen eine Oberfläche, die vom Schreiben weiss.
   */
  readonly beiAenderung?: (meldung: Aenderungsmeldung) => void;
}

type Aufrufbar = (...argumente: never[]) => unknown;

/**
 * Baut aus den lokalen Aufrufen (`dienste`) die Funktion `weiche(name)`, die lokal oder
 * über die Leitung ausführt.
 */
export function weicheBauen<T extends Record<string, unknown>>(lokal: () => T, optionen: WeicheOptionen) {
  return function weiche<K extends keyof T & string>(name: K): T[K] {
    const aufruf = (...argumente: unknown[]): unknown => {
      const betrieb = optionen.betrieb();
      const seite = betrieb.art === "lokal" ? "lokal" : betrieb.art === "fenster" ? seiteImFenster(name) : seiteImServerbetrieb(name);
      if (seite === "lokal") {
        // Zur Aufrufzeit nachgeschlagen (nicht beim Bauen): ein ersetzter Export (Test) gilt sofort.
        const ergebnis = Reflect.apply(lokal()[name] as Aufrufbar, undefined, argumente);
        const meldung = optionen.beiAenderung ? optionen.meldung?.(name, ergebnis) : null;
        if (!meldung || !(ergebnis instanceof Promise)) return ergebnis;
        return ergebnis.then(async (wert: unknown) => {
          verteilen(await meldung);
          return wert;
        });
      }
      if (seite === "nichtDa") return Promise.reject(new NichtImServerbetrieb(name));
      if (betrieb.art === "lokal") throw new Error("unerreichbar"); // schon oben ausgeschlossen
      const verbindung: Verbindung =
        betrieb.art === "fenster"
          ? { adresse: betrieb.adresse, cookie: true, fetch: optionen.fetch }
          : { adresse: betrieb.adresse, token: betrieb.token, fetch: optionen.fetch };
      // Ein Abruf ist ein Auftrag mit Rückfragen (`seiteImServerbetrieb`: „auftrag“), kein Aufruf mit Antwort.
      const ausfuehrung =
        seite === "auftrag"
          ? abrufAufruf(verbindung, name as "bankAbrufen" | "bankzugangPruefen", argumente, optionen.auftrag).then(async (ergebnis) => {
            const meldung = optionen.meldung?.(name, undefined);
            if (meldung) verteilen(await meldung);
            return ergebnis;
          })
          : aufrufenMitMeldung(verbindung, name, argumente).then(({ ergebnis, aenderung }) => {
            if (aenderung) verteilen(aenderung);
            return ergebnis;
          });
      return ausfuehrung.catch(
        (fehler: unknown) => {
          // Gemeldet wird, was nur der Server-Zustand erklärt; ein FachlicherFehler ist die
          // normale Antwort eines Use-Cases und kein Grund, den Bildschirm zu ersetzen.
          if (fehler instanceof LeitungFehler && ["netz", "nichtAngemeldet", "appGesperrt", "appZuAlt", "serverZuAlt"].includes(fehler.art)) {
            optionen.beiStoerung?.(fehler);
          }
          throw fehler;
        },
      );
    };
    return aufruf as unknown as T[K];
  };

  function verteilen(meldung: Aenderungsmeldung): void {
    // Ein Hörer, der scheitert, macht das Schreiben nicht ungeschehen; sein Bildschirm
    // zeigt den eigenen Fehler beim Nachladen.
    try {
      optionen.beiAenderung?.(meldung);
    } catch {
      // bewusst still: siehe oben
    }
  }
}
