// SQLite-Implementierung des BudgetRepository-Ports.
//
// Drei Tabellen, EIN Aggregat: `budget` trägt, was sich nicht datiert ändert (Kategorie,
// Konto, Art, Start — und am Budget mit Übertrag Name und Tragebeginn, seit Migration 90,
// und was es beim Anlegen mitbrachte, seit 98), `budget_betrag` die Reihe der Beträge mit dem Monat, ab dem sie
// gelten, `budget_artwechsel` ebenso die Wechsel der Art (seit Migration 98). Nach oben ist es weiterhin ein `Budget` — die Trennung sieht man nur an den
// Schreibwegen.
//
// `speichern` schreibt das Aggregat GANZ, Reihe eingeschlossen — wer ein Budget speichert,
// muss also die vollständige Reihe mitbringen (`budgetAnlegen` führt sie vorher zusammen).
//
// Budget, Beträge und eine mit angelegte Kategorie stehen in EINER Transaktion.
//
// `betragSpeichern`/`betragLoeschen` gibt es zusätzlich für die Arbeit an EINER Version,
// ohne den Rest des Budgets anzufassen.

import type { Artwechsel, Budget, Budgetart, Budgetbetrag, Cent } from "../../core";
import type { BudgetAnlegen, BudgetRepository } from "../../application/ports";
import { getDb } from "./db";
import { kategorieAnweisung } from "./sqliteStammdatenRepositories";
import { inTransaktion, type Anweisung } from "./transaktion";

interface Zeile {
  id: string;
  kategorie_id: string;
  konto_id: string | null;
  art: string;
  start: string;
  bezeichnung: string | null;
  traegt_ab: string | null;
  anfangsbestand: number | null;
}

interface Betragszeile {
  budget_id: string;
  ab_monat: string;
  betrag: number;
}

interface Artzeile {
  budget_id: string;
  ab_monat: string;
  art: string;
}

/** Das Aggregat ganz: das Budget, seine Beträge, und weg mit denen, die nicht mehr dabei sind. */
function anweisungen(b: Budget): Anweisung[] {
  // Die Zahl der Monate muss im SQL stehen, die Monate selbst gehen gebunden daneben.
  const platzhalter = b.betraege.map((_, i) => `$${i + 2}`).join(",");
  return [
    {
      sql: `INSERT INTO budget (id, kategorie_id, konto_id, art, start, bezeichnung, traegt_ab, anfangsbestand)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT(id) DO UPDATE SET kategorie_id = excluded.kategorie_id,
         konto_id = excluded.konto_id, art = excluded.art, start = excluded.start,
         bezeichnung = excluded.bezeichnung, traegt_ab = excluded.traegt_ab,
         anfangsbestand = excluded.anfangsbestand`,
      werte: [b.id, b.kategorieId, b.kontoId ?? null, b.art, b.start, b.bezeichnung ?? null, b.traegtAb ?? null, b.anfangsbestand ?? null],
    },
    ...b.betraege.map((v) => ({
      sql: `INSERT INTO budget_betrag (budget_id, ab_monat, betrag) VALUES ($1,$2,$3)
         ON CONFLICT(budget_id, ab_monat) DO UPDATE SET betrag = excluded.betrag`,
      werte: [b.id, v.abMonat, v.betrag],
    })),
    {
      sql: platzhalter
        ? `DELETE FROM budget_betrag WHERE budget_id = $1 AND ab_monat NOT IN (${platzhalter})`
        : "DELETE FROM budget_betrag WHERE budget_id = $1",
      werte: [b.id, ...b.betraege.map((v) => v.abMonat)],
    },
    { sql: "DELETE FROM budget_artwechsel WHERE budget_id = $1", werte: [b.id] },
    ...(b.artwechsel ?? []).map((w) => ({
      sql: "INSERT INTO budget_artwechsel (budget_id, ab_monat, art) VALUES ($1,$2,$3)",
      werte: [b.id, w.abMonat, w.art],
    })),
  ];
}

export const sqliteBudgetRepository: BudgetRepository & BudgetAnlegen = {
  async alle() {
    const db = await getDb();
    // Alle Tabellen in einem Rutsch und dann zusammengesetzt: eine Unterabfrage je
    // Budget wäre N+1, und die Reihe ist ohnehin klein.
    const [zeilen, betraege, wechsel] = await Promise.all([
      db.select<Zeile[]>("SELECT id, kategorie_id, konto_id, art, start, bezeichnung, traegt_ab, anfangsbestand FROM budget"),
      db.select<Betragszeile[]>(
        "SELECT budget_id, ab_monat, betrag FROM budget_betrag ORDER BY budget_id, ab_monat",
      ),
      db.select<Artzeile[]>("SELECT budget_id, ab_monat, art FROM budget_artwechsel ORDER BY budget_id, ab_monat"),
    ]);
    const jeBudget = new Map<string, Budgetbetrag[]>();
    for (const b of betraege) {
      const liste = jeBudget.get(b.budget_id);
      const eintrag: Budgetbetrag = { abMonat: b.ab_monat, betrag: b.betrag as Cent };
      if (liste) liste.push(eintrag);
      else jeBudget.set(b.budget_id, [eintrag]);
    }
    const wechselZu = new Map<string, Artwechsel[]>();
    for (const w of wechsel) {
      // Eine andere Art lässt die Tabelle nicht zu (CHECK, Migration 98).
      const eintrag: Artwechsel = { abMonat: w.ab_monat, art: w.art as Budgetart };
      const liste = wechselZu.get(w.budget_id);
      if (liste) liste.push(eintrag);
      else wechselZu.set(w.budget_id, [eintrag]);
    }
    // Zwei Arten: `monatlich` und `uebertrag` (seit Migration 90). Steht noch ein
    // `aufbauend`es da, hat Migration 81 es nicht überführen können (eine Id-Kollision mit
    // einer bestehenden Rücklage) und es bewusst stehen lassen — nichts davon ist
    // verloren. Es wird hier nicht still mitgerechnet, sondern laut gemeldet.
    const bekannt = (art: string): art is Budgetart => art === "monatlich" || art === "uebertrag";
    const stehengeblieben = zeilen.filter((z) => !bekannt(z.art));
    if (stehengeblieben.length > 0) {
      console.warn(
        "Budgets einer unbekannten Art werden nicht gelesen (Migration 81 hat sie nicht überführt):",
        stehengeblieben.map((z) => z.id),
      );
    }
    return zeilen.flatMap((z): Budget[] =>
      bekannt(z.art)
        ? [{
            id: z.id,
            kategorieId: z.kategorie_id,
            kontoId: z.konto_id ?? undefined,
            betraege: jeBudget.get(z.id) ?? [],
            art: z.art,
            start: z.start,
            ...(z.bezeichnung ? { bezeichnung: z.bezeichnung } : {}),
            ...(z.traegt_ab ? { traegtAb: z.traegt_ab } : {}),
            ...(z.anfangsbestand ? { anfangsbestand: z.anfangsbestand as Cent } : {}),
            ...(wechselZu.has(z.id) ? { artwechsel: wechselZu.get(z.id) } : {}),
          }]
        : [],
    );
  },

  async speichern(b: Budget) {
    await inTransaktion(await getDb(), anweisungen(b));
  },

  async anlegen(b, neueKategorie) {
    await inTransaktion(await getDb(), [...(neueKategorie ? [kategorieAnweisung(neueKategorie)] : []), ...anweisungen(b)]);
  },

  async betragSpeichern(budgetId, betrag) {
    const db = await getDb();
    await db.execute(
      `INSERT INTO budget_betrag (budget_id, ab_monat, betrag) VALUES ($1,$2,$3)
       ON CONFLICT(budget_id, ab_monat) DO UPDATE SET betrag = excluded.betrag`,
      [budgetId, betrag.abMonat, betrag.betrag],
    );
  },

  async betragLoeschen(budgetId, abMonat) {
    const db = await getDb();
    await db.execute("DELETE FROM budget_betrag WHERE budget_id = $1 AND ab_monat = $2", [
      budgetId,
      abMonat,
    ]);
  },

  async loeschen(id) {
    const db = await getDb();
    // Die Beträge hängen per CASCADE daran — im Test sind Fremdschlüssel aber AUS
    // (siehe `persistence/CLAUDE.md`), und eine verwaiste Reihe wäre dort unsichtbar.
    // Deshalb ausdrücklich zuerst.
    await db.execute("DELETE FROM budget_artwechsel WHERE budget_id = $1", [id]);
    await db.execute("DELETE FROM budget_betrag WHERE budget_id = $1", [id]);
    await db.execute("DELETE FROM budget WHERE id = $1", [id]);
  },
};
