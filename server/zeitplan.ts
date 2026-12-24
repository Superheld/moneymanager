// Der tägliche Abruf (Stufe 3d): der Server ruft einmal je Tag selbst bei den Banken ab.
//
// **Wer abgerufen wird:** jeder Bankzugang der Art FinTS mit eingeschaltetem „Täglicher Abruf"
// (Schalter am Zugang, Vorgabe aus), hinterlegter PIN und mindestens einem aktiven
// zugeordneten Konto — und nur mit Produktnummer; ohne sie läuft nichts, und das steht je
// Zugang als Fehlerschlüssel im Zustand da. **Die PIN allein ist keine Zustimmung:** es gibt
// Banken, die bei JEDEM Abruf eine Bestätigung verlangen; dort dient die PIN dem Abruf von
// Hand ohne Tippen, und nachts wird gar nicht erst angefragt (es gäbe nur Push-Nachrichten
// ins Leere und ein „Freigabe nötig", das niemand beheben kann). Den Schalter legt der
// Eigentümer beim Einrichten fest (`ui/neu/fints/BankzugangNeu.tsx`) und stellt ihn später je Zugang um.
//
// **Wann:** ein Zeitgeber wie der der Tagessicherung (`sicherung.ts`): Takt im Prozess, die
// Uhr von aussen, `unref`, `beenden` beim Herunterfahren. Er startet höchstens einmal je
// Kalendertag in Berlin, sobald die Uhrzeit erreicht ist; war der Server dann aus, holt er es
// nach, sobald er läuft. „Höchstens einmal je Tag" steht in der Datenbank (`letzter_start_tag`)
// und hält deshalb auch über einen Neustart.
//
// **Nachts gibt es keine Rückfrage, die wartet.** Um die Uhrzeit beantwortet niemand eine
// TAN-Frage, und ein Auftrag, der auf sie wartet, hielte den Zugang für Minuten besetzt
// (`laeuftSchon`). Der Zeitplan reicht dem Lauf deshalb ein `TanFrager`, der sofort
// „abgebrochen" (`undefined`) liefert und sich merkt, DASS gefragt wurde. Das Ergebnis heisst
// dann „Freigabe nötig", mit dem Zeitpunkt, seit dem es offen ist; die Oberfläche zeigt es,
// und „Jetzt abrufen" startet den normalen Abruf mit TAN-Dialog.
//
//  • *Abtippen* (TAN, photoTAN): der Adapter bekommt `undefined`, der Konto-Abruf bricht ab.
//  • *Decoupled* (Freigabe in der Banking-App): `lib-fints` ruft `frageTan` nur zum ANZEIGEN
//    (`void frageTan(…)`) und pollt die Bank danach selbst weiter, bis sie zustimmt oder ihre
//    eigene Frist endet (`fintsAdapter.ts`, `mitTan`). Unsere Antwort ändert daran nichts. Der
//    Lauf ist von aussen nicht zu unterbrechen — der Zugang ist deshalb bis zum Ende der Frist
//    der Bank besetzt (ein „Jetzt abrufen" währenddessen bekommt `laeuftSchon`), und gibt der
//    Eigentümer die Push-Nachricht in der Zeit doch frei, läuft der nächtliche Abruf
//    erfolgreich durch. Endet die Frist ohne Freigabe, ist das Ergebnis „Freigabe nötig".
//    Die Bank schickt die Push-Nachricht in dem Moment, in dem sie die Herausforderung
//    ausstellt — die Antwort, die `tanChallenge` erst enthält (aus dem Protokoll abgeleitet,
//    gegen keine echte Bank geprüft); dass sie zur Abrufzeit ins Leere läuft, ist hinnehmbar,
//    weil es selten vorkommt (PSD2: etwa alle 90 Tage) und der Grund, warum die Uhrzeit
//    einstellbar ist.
//
// **Vor dem ersten Abruf des Tages die Sicherung**: der Abruf ist der erste Schreibvorgang
// des Tages, und die Sicherung des Tages soll den Stand davor tragen. Scheitert sie, steht es
// im Log und der Abruf läuft trotzdem — er fügt hinzu und überschreibt nichts, und ein Tag
// ohne Abruf wäre der grössere Schaden.
//
// **Nacheinander, nie gleichzeitig.** Je Zugang ein Auftrag über dieselbe Ausführung wie
// bei einem Gerät (`auftragAnlegen`, Starter „Zeitplan"), und der nächste beginnt, wenn der
// vorige zu Ende ist. Läuft für einen Zugang schon ein Auftrag, wird er für diesen Tag mit
// Vermerk übersprungen.
//
// **Der Zustand liegt in `server_zeitplan` und `server_zeitplan_zugang` (Migration 96)** und
// überlebt einen Neustart. Nicht in `server_geheimnis` (dort liegen Geheimnisse) und nicht in
// `einstellung` (die wandert in Konfigurationsexport und -import eines Geräts). Es steht nie
// ein Text der Bank darin, nur Schlüssel.
//
// **Im Log stehen weder PIN noch TAN:** der Zeitplan kennt sie nicht, er reicht nur die
// Kennung des Zugangs weiter; die Zeilen nennen Zählungen und Schlüssel.

import type { Datenbankzugang } from "../src/adapters/persistence/naht";
import { FachlicherFehler } from "../src/application/index";
import type { TanFrager } from "../src/application/index";
import { auftragAnlegen, type AuftragEinrichtung } from "./abruf";
import { heuteInBerlin, uhrzeitInBerlin } from "./mcp/heute";
import { einstellungLesen, laufSchreiben, letzterStartTag, startTagMerken, type Zeitplanergebnis } from "./zeitplanzustand";

/** Wie oft der Zeitgeber nachsieht. Eine Minute: die Uhrzeit ist minutengenau, und das Nachsehen liest eine Zeile. */
export const ZEITPLAN_INTERVALL_MS = 60_000;

/** Wie lange `beenden` auf einen laufenden Lauf wartet. Ein Lauf bei der Bank lässt sich nicht unterbrechen (`abrufauftraege.ts`). */
const BEENDEN_WARTET_MS = 5000;

/** Die Zugänge, die nachts abgerufen werden: FinTS, mindestens ein aktives zugeordnetes Konto. */
async function abrufbareZugaenge(db: Datenbankzugang): Promise<{ id: string }[]> {
  return db.select<{ id: string }[]>(
    `SELECT DISTINCT b.id, b.bezeichnung FROM bankzugang b
       JOIN bankkonto_zuordnung z ON z.zugang_id = b.id
       JOIN zahlungskonto k ON k.id = z.zahlungskonto_id
      WHERE b.art = 'fints' AND b.taeglicher_abruf = 1 AND k.aktiv = 1
      ORDER BY b.bezeichnung, b.id`,
  );
}

export interface ZeitplanOptionen {
  readonly db: Datenbankzugang;
  readonly abruf: AuftragEinrichtung;
  /** Die Uhr von aussen (`LeitungOptionen.jetzt`). */
  readonly jetzt: () => Date;
  /** Legt die Sicherung des Tages an, falls es keine gibt (`sicherungPflegen`). */
  readonly sichern: () => Promise<void>;
  readonly intervallMs?: number;
  readonly meldung?: (text: string) => void;
  readonly fehler?: (text: string) => void;
  readonly beendenWartetMs?: number;
}

export interface Zeitplan {
  /** Sieht nach, ob heute abgerufen werden muss, und tut es. Der Zeitgeber ruft es im Takt; Tests rufen es selbst. */
  pruefen(): Promise<void>;
  /** Beendet den Zeitgeber und startet keinen weiteren Zugang. */
  beenden(): Promise<void>;
}

export function zeitplanStarten(o: ZeitplanOptionen): Zeitplan {
  const meldung = o.meldung ?? ((t) => console.log(t));
  const fehler = o.fehler ?? ((t) => console.error(t));
  let laeuft: Promise<void> | null = null;
  let beendet = false;

  async function zugangAbrufen(id: string, heute: string): Promise<Zeitplanergebnis> {
    // Der Lauf bekommt diese Antwort statt eines Menschen. `tanGefragt` heisst: eine TAN muss
    // abgetippt werden und keiner tat es; `freigabeGefragt`: eine Freigabe in der Banking-App
    // wurde angezeigt (der Adapter wartet dann selbst weiter, siehe Kopf).
    let tanGefragt = false;
    let freigabeGefragt = false;
    const frageTan: TanFrager = async (h) => {
      if (h.decoupled) freigabeGefragt = true;
      else tanGefragt = true;
      return undefined;
    };
    let auftrag: string;
    try {
      auftrag = await auftragAnlegen(o.db, o.abruf, { art: "abruf", zugangId: id, heute, starter: "Zeitplan", nachts: frageTan });
    } catch (e) {
      if (!(e instanceof FachlicherFehler)) throw e;
      if (e.code === "server.abruf.pinFehlt") {
        await laufSchreiben(o.db, id, "pinFehlt", null, o.jetzt());
        return "pinFehlt";
      }
      if (e.code === "server.abruf.laeuftSchon") {
        await laufSchreiben(o.db, id, "uebersprungen", e.code, o.jetzt());
        return "uebersprungen";
      }
      await laufSchreiben(o.db, id, "fehler", e.code, o.jetzt());
      return "fehler";
    }
    const stand = await o.abruf.auftraege.abwarten(auftrag);
    let ergebnis: Zeitplanergebnis;
    let code: string | null = null;
    // Eine TAN, die keiner tippte, lässt den Abruf der Konten scheitern, ohne den Lauf zu
    // kippen (ein Konto darf die anderen nicht aufhalten): fertig ist er trotzdem, und trotzdem
    // fehlt etwas. Deshalb zählt die unbeantwortete TAN auch bei „fertig".
    if (tanGefragt) ergebnis = "freigabeNoetig";
    else if (stand?.zustand === "fertig") ergebnis = "ok";
    else if (freigabeGefragt) ergebnis = "freigabeNoetig";
    else {
      ergebnis = "fehler";
      code = stand?.fehler?.code ?? (stand?.zustand === "abgebrochen" ? "server.abruf.abgebrochen" : "server.abruf.fehlgeschlagen");
    }
    await laufSchreiben(o.db, id, ergebnis, code, o.jetzt());
    return ergebnis;
  }

  async function lauf(): Promise<void> {
    const einst = await einstellungLesen(o.db);
    if (!einst.an) return;
    const jetzt = o.jetzt();
    const tag = heuteInBerlin(jetzt);
    // `HH:MM` mit führender Null lässt sich als Text vergleichen.
    if (uhrzeitInBerlin(jetzt) < einst.uhrzeit) return;
    if ((await letzterStartTag(o.db)) === tag) return;
    // Vor dem Lauf gemerkt: ein Absturz mittendrin soll nicht im nächsten Takt dieselben
    // Zugänge noch einmal an die Bank schicken. Höchstens einmal je Tag.
    await startTagMerken(o.db, tag);

    const zugaenge = await abrufbareZugaenge(o.db);
    if (zugaenge.length === 0) return;
    try {
      await o.sichern();
    } catch (e) {
      fehler(`Zeitplan: Sicherung vor dem Abruf nicht möglich (${e instanceof Error ? e.name : "unbekannt"}).`);
    }
    const zaehlung: Partial<Record<Zeitplanergebnis, number>> = {};
    for (const z of zugaenge) {
      if (beendet) break;
      try {
        const e = await zugangAbrufen(z.id, tag);
        zaehlung[e] = (zaehlung[e] ?? 0) + 1;
      } catch (e) {
        // Ein Zugang darf die anderen nicht aufhalten. Nur die Art des Fehlers ins Log.
        fehler(`Zeitplan: Abruf eines Zugangs gescheitert (${e instanceof Error ? e.name : "unbekannt"}).`);
      }
    }
    meldung(`Zeitplan: ${zugaenge.length} Zugänge abgerufen (${Object.entries(zaehlung).map(([k, n]) => `${k}: ${n}`).join(", ") || "keiner"}).`);
  }

  const pruefen = (): Promise<void> => {
    // Zwei Takte dürfen sich nicht überlappen: ein langer Lauf wird nicht doppelt gestartet.
    if (laeuft) return laeuft;
    laeuft = lauf()
      .catch((e) => fehler(`Zeitplan: Prüfung gescheitert (${e instanceof Error ? e.name : "unbekannt"}).`))
      .finally(() => {
        laeuft = null;
      });
    return laeuft;
  };

  const timer = setInterval(() => void pruefen(), o.intervallMs ?? ZEITPLAN_INTERVALL_MS);
  // Ein Zeitgeber hält den Prozess nicht am Leben.
  timer.unref();

  return {
    pruefen,
    async beenden() {
      beendet = true;
      clearInterval(timer);
      if (!laeuft) return;
      // Ein Lauf bei der Bank lässt sich nicht unterbrechen; länger als kurz zu warten hielte
      // das Herunterfahren auf (Docker beendet nach zehn Sekunden ohnehin), und der Zugang, der
      // gerade läuft, schreibt seinen Zustand noch, solange die Datenbank offen ist.
      let frist: NodeJS.Timeout | undefined;
      await Promise.race([
        laeuft,
        new Promise<void>((fertig) => {
          frist = setTimeout(fertig, o.beendenWartetMs ?? BEENDEN_WARTET_MS);
          frist.unref();
        }),
      ]);
      clearTimeout(frist);
    },
  };
}
