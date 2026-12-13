// SQLite-Implementierungen der beiden Zuordnungs-Ports (Migration 19):
// die Erkennungsregel je Vertrag und die Zuordnung je Ist-Buchung.
//
// Die Merkmale liegen als JSON-Textspalte — dasselbe Muster wie `inhaber_ids` beim
// Zahlungskonto. Eine eigene Zeilen-Tabelle wäre sauberer normalisiert und hier reine
// Zeremonie: die Liste hat zwei bis drei Einträge, wird immer vollständig gelesen und
// vollständig geschrieben.
//
// Die Spalte heißt noch `schluessel`, obwohl sie inzwischen typisierte Merkmale trägt.
// Bewusst so gelassen: ein RENAME COLUMN wäre beim zweiten Lauf ein Fehler, und
// Migrationen müssen hier wiederholbar sein (siehe CLAUDE.md). Der Name der Spalte kostet
// nichts, ein nicht wiederholbares Statement schon.

import type {
  Erkennungsmerkmal,
  Vertragserkennung,
  Vertragszuordnung,
  Zuordnungsherkunft,
} from "../../core";
import { istMerkmalsart } from "../../core";
import type {
  VertragserkennungRepository,
  VertragszuordnungRepository,
  ZuordnungenNachBuchung,
} from "../../application/ports";
import type { GezieltePflegeDeps, PflegeDeps } from "../../application/vertraege/vertragszuordnung";
import { getDb } from "./db";
import { inStuecken, platzhalter, sqliteLedgerRepository } from "./sqliteLedgerRepository";
import { sqliteZahlungsregelRepository } from "./sqliteZahlungsregelRepository";
import { sqliteVertragRepository } from "./sqliteVertragRepository";
import { sqliteUmsatzRepository } from "./sqliteImportRepositories";

interface ErkennungZeile {
  vertrag_id: string;
  schluessel: string;
  betrag_von: number | null;
  betrag_bis: number | null;
  gueltig_ab: string | null;
  gueltig_bis: string | null;
  konto_id: string | null;
  monat_von: number | null;
  monat_bis: number | null;
  tag_von: number | null;
  tag_bis: number | null;
}

/**
 * Sieht dieser Text nach einer SEPA-Gläubiger-ID aus? Zwei Buchstaben Land, zwei
 * Prüfziffern, „ZZZ" als Geschäftsbereich, dann die Kennung — z. B. „DE98ZZZ09999999999".
 * Nur für den Altformat-Leser unten gebraucht; im laufenden Betrieb sagt die Art, was ein
 * Merkmal ist, statt dass jemand es errät.
 */
const SIEHT_AUS_WIE_GLAEUBIGER_ID = /^[A-Z]{2}[0-9]{2}[A-Z0-9]{3}[A-Z0-9]{1,28}$/;

/**
 * JSON-Spalte → Merkmale. Liest ZWEI Formate:
 *
 *  • aktuell: `[{"art":"empfaenger","muster":"vibora"}, …]`
 *  • Altbestand: `["vibora", "DE98ZZZ…"]` — eine flache Schlüsselliste ohne Art. Die
 *    Regeln aus Migration 19 stehen so in der Datenbank; ihre Art wird an der Form des
 *    Werts erraten. Das ist die einzige Stelle, an der geraten wird, und sie verschwindet,
 *    sobald die betroffenen Regeln einmal gespeichert wurden. Eine Migration hätte dafür
 *    ein JSON-Array in SQL umbauen müssen — nicht wiederholbar zu bekommen, und die Regel
 *    für Migrationen lautet: jedes Statement muss wiederholbar sein.
 *
 * Defensiv im Übrigen: ein kaputter Eintrag darf die Vertragsliste nicht ausfallen lassen.
 */
function parseMerkmale(json: string): Erkennungsmerkmal[] {
  let gelesen: unknown;
  try {
    gelesen = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(gelesen)) return [];
  return gelesen.flatMap((eintrag): Erkennungsmerkmal[] => {
    if (typeof eintrag === "string") {
      const wert = eintrag.trim();
      if (!wert) return [];
      return [{ art: SIEHT_AUS_WIE_GLAEUBIGER_ID.test(wert) ? "glaeubigerId" : "empfaenger", muster: wert }];
    }
    if (eintrag && typeof eintrag === "object") {
      const { art, muster, pflicht } = eintrag as {
        art?: unknown;
        muster?: unknown;
        pflicht?: unknown;
      };
      // Die Arten kommen aus dem Kern (`istMerkmalsart`) und stehen NICHT hier: eine
      // neue Art wäre sonst gespeichert und beim nächsten Laden stillschweigend weg.
      if (typeof muster === "string" && istMerkmalsart(art)) {
        // `pflicht` nur setzen, wenn es WAHR ist. Ein `pflicht: false` mitzuschleppen
        // hiesse, jede alte Regel beim nächsten Speichern um ein Feld wachsen zu lassen,
        // das nichts aussagt — und im JSON sähe eine unveränderte Regel dann geändert aus.
        return [pflicht === true ? { art, muster, pflicht: true } : { art, muster }];
      }
    }
    return [];
  });
}

export const sqliteVertragserkennungRepository: VertragserkennungRepository = {
  async alle() {
    const db = await getDb();
    const zeilen = await db.select<ErkennungZeile[]>(
      `SELECT vertrag_id, schluessel, betrag_von, betrag_bis, gueltig_ab, gueltig_bis, konto_id,
              monat_von, monat_bis, tag_von, tag_bis
       FROM vertrag_erkennung`,
    );
    return zeilen.map((z): Vertragserkennung => ({
      vertragId: z.vertrag_id,
      merkmale: parseMerkmale(z.schluessel),
      betragVon: z.betrag_von ?? undefined,
      betragBis: z.betrag_bis ?? undefined,
      gueltigAb: z.gueltig_ab ?? undefined,
      gueltigBis: z.gueltig_bis ?? undefined,
      kontoId: z.konto_id ?? undefined,
      monatVon: z.monat_von ?? undefined,
      monatBis: z.monat_bis ?? undefined,
      tagVon: z.tag_von ?? undefined,
      tagBis: z.tag_bis ?? undefined,
    }));
  },

  async speichern(e) {
    const db = await getDb();
    await db.execute(
      `INSERT INTO vertrag_erkennung (vertrag_id, schluessel, betrag_von, betrag_bis, gueltig_ab, gueltig_bis, konto_id,
                                      monat_von, monat_bis, tag_von, tag_bis)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT(vertrag_id) DO UPDATE SET
         schluessel = excluded.schluessel, betrag_von = excluded.betrag_von,
         betrag_bis = excluded.betrag_bis, gueltig_ab = excluded.gueltig_ab,
         gueltig_bis = excluded.gueltig_bis, konto_id = excluded.konto_id,
         monat_von = excluded.monat_von, monat_bis = excluded.monat_bis,
         tag_von = excluded.tag_von, tag_bis = excluded.tag_bis`,
      [
        e.vertragId,
        JSON.stringify(e.merkmale),
        e.betragVon ?? null,
        e.betragBis ?? null,
        e.gueltigAb ?? null,
        e.gueltigBis ?? null,
        e.kontoId ?? null,
        e.monatVon ?? null,
        e.monatBis ?? null,
        e.tagVon ?? null,
        e.tagBis ?? null,
      ],
    );
  },

  async loeschen(vertragId) {
    const db = await getDb();
    await db.execute("DELETE FROM vertrag_erkennung WHERE vertrag_id = $1", [vertragId]);
  },
};

interface ZuordnungZeile {
  id: string;
  vertrag_id: string | null;
  vertrag_herkunft: string;
}

/**
 * Die Zuordnung steht an der BUCHUNG, nicht in einer eigenen Tabelle.
 *
 * Sie war einmal `vertrag_zuordnung` mit `istbuchung_id` als Primärschlüssel — eine
 * 1:1-Tabelle für eine N:1-Beziehung. Nach Kardinalität gehört das als Spalte an die
 * Buchung, so wie `kategorie_id` daneben. Der Anlass war handfest: es standen Zuordnungen
 * zu Buchungen da, die es nicht mehr gab. In derselben Zeile kann das nicht mehr passieren.
 *
 * **`vertrag_herkunft` trägt jetzt, was vorher die Existenz der Zeile trug.** Gesetzt
 * heisst „zu dieser Buchung gibt es eine Entscheidung". Das ist nötig, weil `vertrag_id IS
 * NULL` sonst zweideutig wäre: „noch nie zugeordnet" (die Automatik darf ran) gegen
 * „gehört AUSDRÜCKLICH zu keinem Vertrag" (eine Handentscheidung, die bleiben muss).
 * Ohne die Unterscheidung käme ein korrigierter Fehlgriff beim nächsten Abgleich zurück.
 */
function zuZuordnung(z: ZuordnungZeile): Vertragszuordnung {
  return {
    istbuchungId: z.id,
    // NULL bleibt null und wird NICHT zu undefined: es ist die Aussage „gehört zu
    // keinem Vertrag", nicht ein fehlender Wert. Dass diese Zeile überhaupt
    // zurückkommt, sagt die Filterbedingung der Abfrage.
    vertragId: z.vertrag_id,
    herkunft: z.vertrag_herkunft as Zuordnungsherkunft,
  };
}

export const sqliteVertragszuordnungRepository: VertragszuordnungRepository & ZuordnungenNachBuchung = {
  async alle() {
    const db = await getDb();
    const zeilen = await db.select<ZuordnungZeile[]>(
      "SELECT id, vertrag_id, vertrag_herkunft FROM ist_buchung WHERE vertrag_herkunft IS NOT NULL",
    );
    return zeilen.map(zuZuordnung);
  },

  /**
   * Dieselbe Frage nur für diese Buchungen — über den Primärschlüssel, für `buchungenPflegen`
   * und für die Zeilen einer Seite des Kontoauszugs. In Stücken, weil eine Seite so lang sein
   * kann, wie der Bildschirm sie verlangt; die Reihenfolge bedeutet hier nichts (je Buchung
   * gibt es höchstens eine Zuordnung, sie steht an der Buchung selbst).
   */
  async zuBuchungen(istbuchungIds) {
    const db = await getDb();
    const zeilen = await inStuecken([...new Set(istbuchungIds)], (stueck) =>
      db.select<ZuordnungZeile[]>(
        `SELECT id, vertrag_id, vertrag_herkunft FROM ist_buchung
          WHERE vertrag_herkunft IS NOT NULL AND id IN (${platzhalter(stueck.length)})`,
        [...stueck],
      ),
    );
    return zeilen.map(zuZuordnung);
  },

  async speichern(z) {
    const db = await getDb();
    await db.execute(
      "UPDATE ist_buchung SET vertrag_id = $2, vertrag_herkunft = $3 WHERE id = $1",
      [z.istbuchungId, z.vertragId, z.herkunft],
    );
  },

  /**
   * Nimmt die Entscheidung zurück — beide Spalten zusammen.
   *
   * `vertrag_herkunft` MUSS mit auf NULL: bliebe sie stehen, sähe die Buchung aus wie
   * „ausdrücklich keinem Vertrag zugeordnet", und die Automatik liesse sie künftig in
   * Ruhe. Zurücknehmen heisst aber, dass sie wieder ran darf.
   */
  async loeschen(istbuchungId) {
    const db = await getDb();
    await db.execute(
      "UPDATE ist_buchung SET vertrag_id = NULL, vertrag_herkunft = NULL WHERE id = $1",
      [istbuchungId],
    );
  },
};

/**
 * Die Repositories, die die Pflege der Verträge braucht (Regeln nachziehen, Zuordnungen
 * abgleichen), einmal verdrahtet.
 *
 * Die Pflege wird von vielen Schreibwegen ausgelöst (`adapters/dienste.ts`) — jeden
 * dieselbe Gruppe zusammenstellen zu lassen, wäre ebenso viele Gelegenheiten, eine zu
 * vertauschen.
 *
 * Die Zahlungsregeln kamen 2026-08-31 dazu: ein Umbuchungsvertrag hängt an keinem
 * Empfänger und kann deshalb keine Erkennungsregel haben — er wird am WEG erkannt, und
 * der steht an seiner Zahlung (gelesen als Zahlungsregel).
 */
export const vertragspflegeDeps: PflegeDeps & GezieltePflegeDeps = {
  ledger: sqliteLedgerRepository,
  umsatzRepo: sqliteUmsatzRepository,
  erkennungRepo: sqliteVertragserkennungRepository,
  zuordnungRepo: sqliteVertragszuordnungRepository,
  regelRepo: sqliteZahlungsregelRepository,
  vertragRepo: sqliteVertragRepository,
};
