// Die Abrufaufträge: was der Server über einen laufenden Bankabruf im Speicher hält.
//
// Ein Auftrag ist ein Abruf (oder die Prüfung eines Bankzugangs), der im Hintergrund läuft,
// während Geräte seinen Stand abfragen und die Rückfragen der Bank beantworten. Alles hier
// ist **Zustand im Speicher, ohne Datenbank**: ein Neustart beendet laufende Aufträge, und
// das ist richtig — eine Bankverbindung überlebt ihn ohnehin nicht, und ein Auftrag, der
// nach dem Neustart weiterzulaufen vorgäbe, hätte keine offene Rückfrage mehr, die ihn
// tragen könnte.
//
// **Aufträge gehören nicht einem Gerät allein.** Jedes entsperrte Gerät darf den Stand lesen
// und eine Frage beantworten. Das braucht der nächtliche Abruf (Stufe 3d): er startet ohne
// Gerät, und wenn die Bank eine Freigabe verlangt, soll irgendein Gerät sie geben können.
// `gestartetVon` merkt sich, wer ihn gestartet hat (Gerätename oder später „Zeitplan“) —
// nur für die Anzeige, nie als Berechtigung.
//
// **Ein laufender Auftrag je Bankzugang.** Zwei gleichzeitige Dialoge gegen dieselbe Bank
// mit derselben Kennung stören einander (die Bank zählt Nachrichtennummern und hält je Kunde
// einen Dialog), und zwei Abrufe schrieben dieselben Zeilen doppelt. „Läuft“ heisst dabei: der
// Lauf selbst ist noch nicht zu Ende — auch nach einem Abbruch, solange der Adapter noch
// mitten in einem Aufruf bei der Bank steckt. Ihn von aussen zu beenden geht nicht; ein
// zweiter Start würde ihn einholen.
//
// **Die PIN steht nirgends in diesem Objekt.** Sie bleibt in der Funktion, die den Lauf
// trägt (`server/abruf.ts`), und kommt hier nur als Liste von Werten vor, die nie ins
// Protokoll dürfen (`geheim`). Ein Stand, der sie nicht kennt, kann sie nicht verraten.

import { randomUUID } from "node:crypto";
import { FachlicherFehler } from "../src/application/index";
import type { TanFrager, TanHerausforderung } from "../src/application/index";
import type { AuftragFehler, AuftragFrage, AuftragStand, Auftragsart, Auftragszustand } from "../src/adapters/leitung/abrufform";

/**
 * Wie lange eine Rückfrage offen bleibt. Fünf Minuten: eine TAN der Banken gilt meist nur
 * wenige Minuten, und ein Gerät, das so lange nicht antwortet, wird es nicht mehr tun. Länger
 * offen zu bleiben hielte den Zugang gesperrt (`laeuftSchon`) für nichts. Danach bricht der
 * Auftrag sauber ab, statt eine Verbindung bei der Bank offen zu halten.
 */
export const FRAGE_FRIST_MS = 5 * 60_000;

/**
 * Wie lange ein beendeter Auftrag abholbar bleibt. Zehn Minuten: ein Gerät, das zwischen zwei
 * Abfragen den Bildschirm sperrt, soll sein Ergebnis noch finden, wenn es zurückkommt —
 * danach ist es für niemanden mehr von Wert, und die Aufträge füllten den Speicher.
 */
export const AUFBEWAHRUNG_MS = 10 * 60_000;

/** Mehr beendete Aufträge hält der Server nicht; der älteste geht zuerst. Eine Obergrenze gegen Dauerlauf. */
const MAX_BEENDET = 50;

export interface AuftraegeEinstellungen {
  readonly frageFristMs: number;
  readonly aufbewahrungMs: number;
}

/** Was der Lauf bekommt: die Frage an den Menschen und eine Stelle für den Fortschritt. */
export interface Laufkontext {
  readonly frageTan: TanFrager;
  readonly fortschritt: (stufe: string) => void;
}

interface Auftrag {
  readonly id: string;
  readonly art: Auftragsart;
  readonly zugangId: string;
  readonly gestartetVon: string;
  readonly geheim: string[];
  zustand: Auftragszustand;
  fortschritt?: string;
  ergebnis?: unknown;
  fehler?: AuftragFehler;
  /** Die offene Rückfrage samt dem Weg, sie zu beenden. */
  offen: { readonly frage: AuftragFrage; readonly beenden: (antwort: string | undefined) => void } | null;
  /** Die Rückfrage ist abgelaufen — der Lauf bekommt dann `undefined`, und das ist der Grund. */
  abgelaufen: boolean;
  beendetUm?: number;
  /** Erfüllt, wenn der Lauf wirklich zu Ende ist (der Zugang wieder frei) — nie abgelehnt. */
  lauf: Promise<void>;
}

const ENDZUSTAENDE: readonly Auftragszustand[] = ["fertig", "fehler", "abgebrochen"];
const istEnde = (a: Auftrag) => ENDZUSTAENDE.includes(a.zustand);

export class Auftraege {
  private readonly alle = new Map<string, Auftrag>();
  /** Zugang → Auftrag, solange sein Lauf nicht zu Ende ist. */
  private readonly laufend = new Map<string, string>();
  private readonly einstellungen: AuftraegeEinstellungen;
  private beendet = false;

  constructor(einstellungen: Partial<AuftraegeEinstellungen> = {}) {
    this.einstellungen = { frageFristMs: FRAGE_FRIST_MS, aufbewahrungMs: AUFBEWAHRUNG_MS, ...einstellungen };
  }

  /**
   * Startet einen Lauf. Gibt die Kennung zurück; der Lauf geht im Hintergrund weiter.
   * `laeuftSchon`, wenn für diesen Zugang einer läuft — geprüft und eingetragen in EINEM
   * Schritt ohne `await` dazwischen, damit zwei gleichzeitige Starts nicht beide durchkommen.
   *
   * `geheim` nennt Werte (die PIN), die in keinem Protokoll stehen dürfen.
   */
  starten(
    art: Auftragsart,
    zugangId: string,
    gestartetVon: string,
    geheim: readonly string[],
    lauf: (kontext: Laufkontext) => Promise<unknown>,
  ): string {
    this.aufraeumen();
    if (this.beendet) throw new FachlicherFehler("server.abruf.abgebrochen");
    if (this.laufend.has(zugangId)) throw new FachlicherFehler("server.abruf.laeuftSchon");

    const auftrag: Auftrag = {
      id: randomUUID(),
      art,
      zugangId,
      gestartetVon,
      geheim: [...geheim],
      zustand: "laeuft",
      offen: null,
      abgelaufen: false,
      lauf: Promise.resolve(),
    };
    this.alle.set(auftrag.id, auftrag);
    this.laufend.set(zugangId, auftrag.id);

    auftrag.lauf = (async () => {
      try {
        const ergebnis = await lauf({
          frageTan: (h, zurueckgezogen) => this.frage(auftrag, h, zurueckgezogen),
          fortschritt: (stufe) => {
            if (!istEnde(auftrag)) auftrag.fortschritt = stufe;
          },
        });
        if (!istEnde(auftrag)) this.beenden(auftrag, "fertig", { ergebnis });
      } catch (e) {
        // Wurde er schon beendet (abgebrochen, Frage abgelaufen), ist der Fehler des Laufs nur noch
        // die Folge davon; sonst ist er der Grund.
        if (!istEnde(auftrag)) this.beenden(auftrag, "fehler", { fehler: this.fehlerVon(auftrag, e) });
        this.protokollieren(auftrag, e);
      } finally {
        // Erst jetzt ist der Zugang wieder frei: der Lauf steckt nicht mehr bei der Bank.
        if (this.laufend.get(zugangId) === auftrag.id) this.laufend.delete(zugangId);
        auftrag.offen?.beenden(undefined);
      }
    })();
    return auftrag.id;
  }

  /**
   * Wartet, bis der Lauf zu Ende ist (nicht nur der Zustand beendet: auch nach einem
   * Abbruch steckt der Adapter evtl. noch bei der Bank), und gibt den Stand zurück. Für den
   * Zeitplan, der Zugang um Zugang nacheinander abruft (`server/zeitplan.ts`).
   */
  async abwarten(id: string): Promise<AuftragStand | null> {
    await this.alle.get(id)?.lauf;
    return this.stand(id);
  }

  /** Der Stand eines Auftrags, oder `null`, wenn es ihn nicht (mehr) gibt. */
  stand(id: string): AuftragStand | null {
    this.aufraeumen();
    const a = this.alle.get(id);
    if (!a) return null;
    return {
      zustand: a.zustand,
      art: a.art,
      zugangId: a.zugangId,
      gestartetVon: a.gestartetVon,
      ...(a.zustand === "tanNoetig" && a.offen ? { frage: a.offen.frage } : {}),
      ...(a.fortschritt && !istEnde(a) ? { fortschritt: a.fortschritt } : {}),
      ...(a.zustand === "fertig" ? { ergebnis: a.ergebnis } : {}),
      ...(a.zustand === "fehler" && a.fehler ? { fehler: a.fehler } : {}),
    };
  }

  /**
   * Beantwortet die offene Frage. Die Frage wird mit ihrer Kennung benannt: eine Antwort auf
   * eine alte Frage (die abgelaufen ist und durch eine neue ersetzt wurde) zählt nicht für
   * die neue. Eine Frage ohne TAN (decoupled) gibt es hier nicht zu beantworten.
   */
  tan(id: string, frageId: string, tan: string): void {
    const a = this.alle.get(id);
    if (!a) throw new FachlicherFehler("server.abruf.auftragUnbekannt");
    if (!a.offen || a.offen.frage.id !== frageId || a.offen.frage.decoupled) throw new FachlicherFehler("server.abruf.frageUnbekannt");
    // Die TAN steht in keinem Protokoll, auch nicht, wenn der Lauf an ihr scheitert.
    a.geheim.push(tan);
    a.offen.beenden(tan);
  }

  /**
   * Bricht ab. Ein Lauf, der gerade bei der Bank steckt, lässt sich nicht unterbrechen: er
   * läuft bis zu seinem Ende weiter und schreibt, was er schon geholt hat (der Stand sagt
   * `abgebrochen`); die nächste Rückfrage bekommt aber keine Antwort mehr, und das beendet ihn
   * in der Regel sofort — bei einem Abruf stehen die Rückfragen vor dem Holen.
   */
  abbrechen(id: string): void {
    const a = this.alle.get(id);
    if (!a) throw new FachlicherFehler("server.abruf.auftragUnbekannt");
    if (istEnde(a)) return;
    this.beenden(a, "abgebrochen", {});
    a.offen?.beenden(undefined);
  }

  /** Beim Herunterfahren: alles abbrechen, alle Timer weg. */
  stoppen(): void {
    this.beendet = true;
    for (const a of this.alle.values()) {
      if (!istEnde(a)) this.beenden(a, "abgebrochen", {});
      a.offen?.beenden(undefined);
    }
  }

  private beenden(a: Auftrag, zustand: "fertig" | "fehler" | "abgebrochen", mit: { ergebnis?: unknown; fehler?: AuftragFehler }): void {
    a.zustand = zustand;
    a.ergebnis = mit.ergebnis;
    a.fehler = mit.fehler;
    a.beendetUm = Date.now();
    a.fortschritt = undefined;
  }

  private frage(a: Auftrag, h: TanHerausforderung, zurueckgezogen?: AbortSignal): Promise<string | undefined> {
    return new Promise((fertig) => {
      // Nach dem Ende gibt es nichts mehr zu fragen: der Lauf bekommt `undefined` und endet.
      if (istEnde(a)) return fertig(undefined);
      const frage: AuftragFrage = {
        id: randomUUID(),
        text: h.text,
        decoupled: h.decoupled,
        ...(h.bild ? { bild: { mimeType: h.bild.mimeType, base64: Buffer.from(h.bild.daten).toString("base64") } } : {}),
      };
      const beenden = (antwort: string | undefined) => {
        clearTimeout(frist);
        if (a.offen?.frage.id === frage.id) {
          a.offen = null;
          if (a.zustand === "tanNoetig") a.zustand = "laeuft";
        }
        fertig(antwort);
      };
      const frist = setTimeout(() => {
        a.abgelaufen = true;
        // Der Auftrag endet hier und nicht erst, wenn der Adapter es merkt: bei decoupled
        // wartet er selbst weiter und ignoriert unsere Antwort.
        if (!istEnde(a)) this.beenden(a, "fehler", { fehler: { code: "server.abruf.frageAbgelaufen" } });
        beenden(undefined);
      }, this.einstellungen.frageFristMs);
      // Ein Zeitgeber hält den Prozess nicht am Leben.
      frist.unref();
      a.offen = { frage, beenden };
      a.zustand = "tanNoetig";
      // decoupled: der Adapter hat die Freigabe selbst erkannt und zieht die Anzeige zurück.
      zurueckgezogen?.addEventListener("abort", () => beenden(undefined), { once: true });
    });
  }

  /** Was nach aussen als Fehler geht: ein Schlüssel, nie ein Text der Bank. */
  private fehlerVon(a: Auftrag, e: unknown): AuftragFehler {
    if (e instanceof FachlicherFehler) return { code: e.code, ...(e.werte ? { werte: e.werte } : {}) };
    if (a.abgelaufen) return { code: "server.abruf.frageAbgelaufen" };
    return { code: "server.abruf.fehlgeschlagen" };
  }

  /**
   * Eine Zeile im Protokoll: Art des Auftrags, Gerät, Art und Text des Fehlers — mit den
   * Geheimnissen geschwärzt. Der Text der Bank steht hier (der Betreiber braucht ihn, um zu
   * verstehen, warum es nicht ging), aber nie die PIN oder eine TAN, auch nicht, wenn eine
   * Bank sie in einer Meldung wiederholt.
   */
  private protokollieren(a: Auftrag, e: unknown): void {
    let text = e instanceof Error ? `${e.name}: ${e.message}` : "unbekannt";
    for (const g of a.geheim) if (g.length > 0) text = text.split(g).join("***");
    console.error(`Abruf-Auftrag (${a.art}, gestartet von "${a.gestartetVon}") gescheitert: ${text}`);
  }

  private aufraeumen(): void {
    const jetzt = Date.now();
    const beendet: Auftrag[] = [];
    for (const a of this.alle.values()) {
      if (!istEnde(a) || a.beendetUm === undefined) continue;
      if (jetzt - a.beendetUm > this.einstellungen.aufbewahrungMs) this.alle.delete(a.id);
      else beendet.push(a);
    }
    beendet.sort((x, y) => (x.beendetUm ?? 0) - (y.beendetUm ?? 0));
    for (const a of beendet.slice(0, Math.max(0, beendet.length - MAX_BEENDET))) this.alle.delete(a.id);
  }
}
