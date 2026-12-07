// Die Node-Umsetzung der Naht gegen echtes SQLCipher (better-sqlite3-multiple-ciphers) —
// keine Attrappe: ein falsch gebundener Wert oder eine verschränkte Transaktion soll hier
// auffallen und nicht erst auf dem Pi.

import Database from "better-sqlite3-multiple-ciphers";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { binden, datenbankOeffnen, naht, platzhalterUebersetzen, type KnotenDatenbank } from "./datenbank";
import { istSpeicherbar, Lesespeicher, speicherschluessel } from "./lesespeicher";
import { mitLesezeit } from "./lesezeit";

// Ein offensichtlicher Testschlüssel: 32 mal 0xAB. Kein Schlüssel eines echten Bestands.
const TESTSCHLUESSEL = new Uint8Array(32).fill(0xab);
const ANDERER_SCHLUESSEL = new Uint8Array(32).fill(0xcd);

const ordner = mkdtempSync(join(tmpdir(), "mm-datenbank-"));
afterAll(() => rmSync(ordner, { recursive: true, force: true }));

let zaehler = 0;
const neuePfad = () => join(ordner, `t${zaehler++}.db`);

describe("platzhalterUebersetzen", () => {
  it("macht $n zu ? und ordnet die Werte nach dem Auftreten", () => {
    expect(platzhalterUebersetzen("INSERT INTO t VALUES ($2, $1)", ["a", "b"])).toEqual({
      sql: "INSERT INTO t VALUES (?, ?)",
      werte: ["b", "a"],
    });
  });

  it("kann einen Platzhalter mehrfach verwenden, wie sqlx", () => {
    expect(platzhalterUebersetzen("SELECT $1 + $1", [4])).toEqual({ sql: "SELECT ? + ?", werte: [4, 4] });
  });

  it("rührt Text, Bezeichner und Kommentare nicht an", () => {
    const sql = "SELECT '$1', \"$2\" -- $3\n, $1 /* $2 */";
    expect(platzhalterUebersetzen(sql, ["x"])).toEqual({ sql: "SELECT '$1', \"$2\" -- $3\n, ? /* $2 */", werte: ["x"] });
  });

  it("lässt ein Statement ohne Werte unverändert (jede Migration)", () => {
    expect(platzhalterUebersetzen("SELECT '$1' || $1", [])).toEqual({ sql: "SELECT '$1' || $1", werte: [] });
  });

  it("lässt `?` stehen", () => {
    expect(platzhalterUebersetzen("SELECT ?, ?", [1, 2])).toEqual({ sql: "SELECT ?, ?", werte: [1, 2] });
  });

  it("meldet einen Platzhalter ohne Wert, statt NULL zu binden", () => {
    expect(() => platzhalterUebersetzen("SELECT $2", ["nur eins"])).toThrow("Platzhalter $2");
  });
});

describe("binden", () => {
  it("bildet ab wie `binden` in Rust: Bool 0/1, undefined NULL, Objekte als JSON", () => {
    expect(binden([true, false, undefined, null, "t", 1.5, { a: 1 }, [1, 2]])).toEqual([1, 0, null, null, "t", 1.5, '{"a":1}', "[1,2]"]);
  });

  it("bindet Ganzzahlen jenseits von 32 Bit als BigInt, damit sie INTEGER bleiben", () => {
    expect(binden([5_000_000_000, -5_000_000_000, 7])).toEqual([5_000_000_000n, -5_000_000_000n, 7]);
  });
});

describe("Die Naht auf SQLCipher", () => {
  let db: KnotenDatenbank;

  beforeEach(() => {
    db = datenbankOeffnen(neuePfad(), TESTSCHLUESSEL, true);
  });
  afterEach(async () => {
    await db.schliessen();
  });

  it("lässt Ganzzahlen Ganzzahlen bleiben — auch jenseits von 32 Bit", async () => {
    await db.execute("CREATE TABLE t (roh)");
    await db.execute("INSERT INTO t VALUES ($1)", [5_000_000_000]);
    // `roh` hat keine Affinität: wäre der Wert als Fliesskomma hineingegangen, stünde hier 'real'.
    expect(await db.select<{ art: string; wert: number }[]>("SELECT typeof(roh) AS art, roh AS wert FROM t")).toEqual([
      { art: "integer", wert: 5_000_000_000 },
    ]);
  });

  it("liefert berechnete Spalten mit ihrem Wert", async () => {
    const [z] = await db.select<Record<string, unknown>[]>("SELECT COUNT(*) AS n, 7 / 2.0 AS halb, 'x' || 'y' AS wort, NULL AS leer");
    expect(z).toEqual({ n: 1, halb: 3.5, wort: "xy", leer: null });
  });

  it("bindet Bool als 0/1 und liefert einen BLOB als Zahlenliste", async () => {
    await db.execute("CREATE TABLE t (flag INTEGER, daten BLOB)");
    await db.execute("INSERT INTO t VALUES ($1, x'0102ff')", [true]);
    expect(await db.select("SELECT flag, daten FROM t")).toEqual([{ flag: 1, daten: [1, 2, 255] }]);
  });

  it("meldet rowsAffected und lastInsertId", async () => {
    await db.execute("CREATE TABLE t (id INTEGER PRIMARY KEY, a TEXT)");
    expect(await db.execute("INSERT INTO t (a) VALUES ('x'), ('y')")).toMatchObject({ rowsAffected: 2, lastInsertId: 2 });
    expect(await db.execute("UPDATE t SET a = $1", ["z"])).toMatchObject({ rowsAffected: 2 });
  });

  it("führt ein PRAGMA über execute aus, auch wenn es Zeilen liefert", async () => {
    await expect(db.execute("PRAGMA foreign_keys=ON")).resolves.toEqual({ rowsAffected: 0, lastInsertId: 0 });
  });

  it("hat Fremdschlüssel an", async () => {
    await db.execute("CREATE TABLE p (id INTEGER PRIMARY KEY)");
    await db.execute("CREATE TABLE k (p INTEGER REFERENCES p(id))");
    await expect(db.execute("INSERT INTO k VALUES (99)")).rejects.toThrow(/FOREIGN KEY/);
  });

  describe("transaktion", () => {
    beforeEach(async () => {
      await db.execute("CREATE TABLE t (id TEXT PRIMARY KEY, wert INTEGER NOT NULL)");
    });
    const zeilen = async () => (await db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM t"))[0].n;

    it("schreibt alle Anweisungen", async () => {
      await db.transaktion([
        { sql: "INSERT INTO t VALUES ($1, $2)", werte: ["a", 1] },
        { sql: "INSERT INTO t VALUES ($1, $2)", werte: ["b", 2] },
      ]);
      expect(await zeilen()).toBe(2);
    });

    it("macht ALLES rückgängig, wenn eine Anweisung scheitert", async () => {
      await expect(
        db.transaktion([
          { sql: "INSERT INTO t VALUES ($1, $2)", werte: ["a", 1] },
          { sql: "INSERT INTO t VALUES ($1, $2)", werte: ["b", null] },
        ]),
      ).rejects.toThrow(/NOT NULL/);
      expect(await zeilen()).toBe(0);
      // Und die Verbindung ist danach frei, nicht in einer hängengebliebenen Transaktion.
      await db.transaktion([{ sql: "INSERT INTO t VALUES ('c', 3)" }]);
      expect(await zeilen()).toBe(1);
    });
  });

  describe("schemasitzung", () => {
    it("schaltet die Fremdschlüssel für die Dauer der Sitzung ab und danach wieder an", async () => {
      const stand = async () => (await db.select<{ foreign_keys: number }[]>("PRAGMA foreign_keys"))[0].foreign_keys;
      expect(await stand()).toBe(1);
      const waehrend = await db.schemasitzung(async (s) => (await s.select<{ foreign_keys: number }[]>("PRAGMA foreign_keys"))[0].foreign_keys);
      expect(waehrend).toBe(0);
      expect(await stand()).toBe(1);
    });

    it("schaltet sie auch nach einem Fehler wieder an und räumt eine offene Transaktion ab", async () => {
      await expect(
        db.schemasitzung(async (s) => {
          await s.execute("BEGIN");
          throw new Error("mittendrin");
        }),
      ).rejects.toThrow("mittendrin");
      expect((await db.select<{ foreign_keys: number }[]>("PRAGMA foreign_keys"))[0].foreign_keys).toBe(1);
      // Stünde die Transaktion noch offen, scheiterte das BEGIN der nächsten.
      await expect(db.transaktion([{ sql: "SELECT 1" }])).resolves.toBeUndefined();
    });
  });
});

/**
 * **Der Test, um dessentwillen die Warteschlange existiert.** Zwei Sitzungen, die je über
 * mehrere `await`s eine Transaktion führen — so wie `migrate` es tut. Die eine nimmt ihre
 * Zeile zurück, die andere schreibt sie fest. Verschränkten sie sich, risse das ROLLBACK
 * der einen die Zeile der anderen mit, oder das zweite BEGIN scheiterte.
 */
describe("Zwei gleichzeitige Transaktionen", () => {
  const tick = () => new Promise<void>((fertig) => setImmediate(fertig));

  type Sitzung = { execute(sql: string, werte?: unknown[]): Promise<unknown> };

  /** Dieselbe Arbeit für beide Wege: BEGIN, schreiben, weitere Anfragen dazwischen, Ende. */
  async function arbeit(s: Sitzung, id: string, ende: "COMMIT" | "ROLLBACK") {
    await s.execute("BEGIN");
    await tick();
    await s.execute("INSERT INTO t VALUES ($1)", [id]);
    await tick();
    await tick();
    await s.execute(ende);
  }

  it("vermischen sich nicht: nur, was festgeschrieben wurde, bleibt", async () => {
    const db = datenbankOeffnen(neuePfad(), TESTSCHLUESSEL, true);
    await db.execute("CREATE TABLE t (id TEXT)");

    const lesen = () => db.select<{ id: string }[]>("SELECT id FROM t");
    // Alles gleichzeitig angestossen; die Reihenfolge des Einreihens ist die der Zeilen.
    const [, davor, , danach] = await Promise.all([
      db.schemasitzung((s) => arbeit(s, "zurueck", "ROLLBACK")),
      // Ein Lesezugriff „von aussen" zwischen den Sitzungen sieht keine halbe: die erste ist zurückgenommen, die zweite noch nicht begonnen.
      lesen(),
      db.schemasitzung((s) => arbeit(s, "fest", "COMMIT")),
      lesen(),
    ]);

    expect(davor).toEqual([]);
    expect(danach).toEqual([{ id: "fest" }]);
    await db.schliessen();
  });

  it("gilt auch für eine Transaktionsliste, die zwischen zwei Sitzungsschritten eintrifft", async () => {
    const db = datenbankOeffnen(neuePfad(), TESTSCHLUESSEL, true);
    await db.execute("CREATE TABLE t (id TEXT)");

    const sitzung = db.schemasitzung((s) => arbeit(s, "sitzung", "ROLLBACK"));
    const liste = db.transaktion([{ sql: "INSERT INTO t VALUES ('liste')" }]);
    await Promise.all([sitzung, liste]);

    expect(await db.select("SELECT id FROM t")).toEqual([{ id: "liste" }]);
    await db.schliessen();
  });

  // Die Gegenprobe: dieselbe Arbeit OHNE Warteschlange auf einer rohen Verbindung scheitert.
  // Ohne sie bewiese der Test oben nichts — er wäre auch grün, wenn sich nie etwas verschränkte.
  it("verschränken sich ohne die Warteschlange tatsächlich", async () => {
    const roh = new Database(":memory:");
    roh.exec("CREATE TABLE t (id TEXT)");
    const direkt: Sitzung = { execute: async (sql, werte = []) => roh.prepare(platzhalterUebersetzen(sql, werte).sql).run(...binden(platzhalterUebersetzen(sql, werte).werte)) };

    const ergebnisse = await Promise.allSettled([arbeit(direkt, "zurueck", "ROLLBACK"), arbeit(direkt, "fest", "COMMIT")]);
    const verschraenkt =
      ergebnisse.some((e) => e.status === "rejected") ||
      (roh.prepare("SELECT id FROM t").all() as { id: string }[]).some((z) => z.id === "fest") === false;
    expect(verschraenkt).toBe(true);
    roh.close();
  });
});

describe("Verschlüsselung", () => {
  it("öffnet eine Datei nur mit dem Schlüssel, mit dem sie angelegt wurde", async () => {
    const pfad = neuePfad();
    const erste = datenbankOeffnen(pfad, TESTSCHLUESSEL, true);
    await erste.execute("CREATE TABLE t (a)");
    await erste.execute("INSERT INTO t VALUES ('geheim')");
    await erste.schliessen();

    expect(() => datenbankOeffnen(pfad, ANDERER_SCHLUESSEL, false)).toThrow("mit diesem Schlüssel nicht öffnen");

    const wieder = datenbankOeffnen(pfad, TESTSCHLUESSEL, false);
    expect(await wieder.select("SELECT a FROM t")).toEqual([{ a: "geheim" }]);
    await wieder.schliessen();
  });

  it("legt die Datei nicht im Klartext ab", async () => {
    const pfad = neuePfad();
    const db = datenbankOeffnen(pfad, TESTSCHLUESSEL, true);
    await db.execute("CREATE TABLE t (a)");
    await db.execute("INSERT INTO t VALUES ('klartext-marker-9f3')");
    await db.schliessen();
    const roh = (await import("node:fs")).readFileSync(pfad);
    expect(roh.subarray(0, 15).toString("latin1")).not.toBe("SQLite format 3");
    expect(roh.includes("klartext-marker-9f3")).toBe(false);
  });

  it("meldet ohne Datei und ohne Anlegen einen Fehler, statt eine leere zu erzeugen", () => {
    expect(() => datenbankOeffnen(neuePfad(), TESTSCHLUESSEL, false)).toThrow();
  });

  it("trägt den Schlüssel in keiner Fehlermeldung", () => {
    const pfad = neuePfad();
    void datenbankOeffnen(pfad, TESTSCHLUESSEL, true).schliessen();
    try {
      datenbankOeffnen(pfad, ANDERER_SCHLUESSEL, false);
      expect.unreachable();
    } catch (fehler) {
      expect((fehler as Error).message).not.toContain("cd".repeat(8));
    }
  });
});

describe("naht()", () => {
  it("lässt sich auf einer unverschlüsselten Verbindung im Speicher aufsetzen", async () => {
    const db = naht(new Database(":memory:"));
    await db.execute("CREATE TABLE t (a)");
    expect(await db.exklusiv((roh) => roh.prepare("SELECT 1 AS x").get())).toEqual({ x: 1 });
    await db.schliessen();
  });
});

describe("Der Lesespeicher", () => {
  /** Eine Naht im Speicher, die mitzählt, wie oft eine Abfrage auf `t` tatsächlich vorbereitet wird. */
  function gezaehlt(): { db: KnotenDatenbank; gelesen: () => number } {
    const roh = new Database(":memory:");
    const echt = roh.prepare.bind(roh);
    let n = 0;
    roh.prepare = ((sql: string) => {
      if (/^\s*SELECT .* FROM t\b/.test(sql)) n++;
      return echt(sql);
    }) as typeof roh.prepare;
    return { db: naht(roh), gelesen: () => n };
  }

  it("liest dieselbe Abfrage nur einmal, bis geschrieben wird", async () => {
    const { db, gelesen } = gezaehlt();
    await db.execute("CREATE TABLE t (a INTEGER)");
    await db.execute("INSERT INTO t VALUES (1)");
    expect(await db.select("SELECT a FROM t ORDER BY a")).toEqual([{ a: 1 }]);
    expect(await db.select("SELECT a FROM t ORDER BY a")).toEqual([{ a: 1 }]);
    expect(gelesen()).toBe(1);

    await db.execute("INSERT INTO t VALUES (2)");
    expect(await db.select("SELECT a FROM t ORDER BY a")).toEqual([{ a: 1 }, { a: 2 }]);
    expect(gelesen()).toBe(2);
    await db.schliessen();
  });

  it("unterscheidet dieselbe Abfrage mit anderen Werten", async () => {
    const { db, gelesen } = gezaehlt();
    await db.execute("CREATE TABLE t (a INTEGER)");
    await db.execute("INSERT INTO t VALUES (1), (2)");
    expect(await db.select("SELECT a FROM t WHERE a = $1", [1])).toEqual([{ a: 1 }]);
    expect(await db.select("SELECT a FROM t WHERE a = $1", [2])).toEqual([{ a: 2 }]);
    expect(await db.select("SELECT a FROM t WHERE a = $1", [1])).toEqual([{ a: 1 }]);
    expect(gelesen()).toBe(2);
    await db.schliessen();
  });

  it("vergisst nach einer Transaktion, einer Schemasitzung und exklusiver Arbeit", async () => {
    const { db, gelesen } = gezaehlt();
    await db.execute("CREATE TABLE t (a INTEGER)");
    const lesen = () => db.select<{ a: number }[]>("SELECT a FROM t ORDER BY a");

    await lesen();
    await db.transaktion([{ sql: "INSERT INTO t VALUES ($1)", werte: [1] }]);
    expect(await lesen()).toEqual([{ a: 1 }]);

    await db.schemasitzung(async (s) => {
      await s.execute("INSERT INTO t VALUES (2)");
    });
    expect(await lesen()).toEqual([{ a: 1 }, { a: 2 }]);

    await db.exklusiv((roh) => roh.prepare("INSERT INTO t VALUES (3)").run());
    expect(await lesen()).toEqual([{ a: 1 }, { a: 2 }, { a: 3 }]);
    expect(gelesen()).toBe(4);
    await db.schliessen();
  });

  it("vergisst auch nach einem gescheiterten Schreibvorgang", async () => {
    const { db, gelesen } = gezaehlt();
    await db.execute("CREATE TABLE t (a INTEGER NOT NULL)");
    await db.select("SELECT a FROM t");
    await expect(db.execute("INSERT INTO t VALUES (NULL)")).rejects.toThrow();
    await db.select("SELECT a FROM t");
    expect(gelesen()).toBe(2);
    await db.schliessen();
  });

  it("speichert nichts, was über `select` schreibt, und vergisst danach", async () => {
    const { db, gelesen } = gezaehlt();
    await db.execute("CREATE TABLE t (a INTEGER)");
    await db.select("SELECT a FROM t");
    expect(await db.select("INSERT INTO t VALUES (5) RETURNING a")).toEqual([{ a: 5 }]);
    expect(await db.select("INSERT INTO t VALUES (6) RETURNING a")).toEqual([{ a: 6 }]);
    expect(await db.select("SELECT a FROM t ORDER BY a")).toEqual([{ a: 5 }, { a: 6 }]);
    expect(gelesen()).toBe(2);
    await db.schliessen();
  });

  it("gibt Kopien heraus: wer seine Zeilen ändert, ändert nicht die des nächsten", async () => {
    const { db } = gezaehlt();
    await db.execute("CREATE TABLE t (a INTEGER, b BLOB)");
    await db.execute("INSERT INTO t VALUES (1, x'0102')");
    const erste = await db.select<{ a: number; b: number[] }[]>("SELECT a, b FROM t");
    erste[0].a = 99;
    erste[0].b.push(3);
    const zweite = await db.select<{ a: number; b: number[] }[]>("SELECT a, b FROM t");
    zweite[0].b[0] = 7;
    expect(await db.select("SELECT a, b FROM t")).toEqual([{ a: 1, b: [1, 2] }]);
    await db.schliessen();
  });

  it("sieht, was eine andere Verbindung schreibt (die Kommandozeile `geraete`)", async () => {
    const pfad = neuePfad();
    const server = datenbankOeffnen(pfad, TESTSCHLUESSEL, true);
    await server.execute("CREATE TABLE t (a INTEGER)");
    expect(await server.select("SELECT a FROM t")).toEqual([]);

    const kommandozeile = datenbankOeffnen(pfad, TESTSCHLUESSEL, false);
    await kommandozeile.execute("INSERT INTO t VALUES (1)");
    await kommandozeile.schliessen();

    expect(await server.select("SELECT a FROM t")).toEqual([{ a: 1 }]);
    await server.schliessen();
  });
});

describe("Lesespeicher (die Grenze)", () => {
  it("lässt den am längsten unbenutzten fallen, nicht den ältesten", () => {
    const speicher = new Lesespeicher(2);
    speicher.ablegen("a", [{ x: 1 }]);
    speicher.ablegen("b", [{ x: 2 }]);
    expect(speicher.holen("a")).toEqual([{ x: 1 }]);
    speicher.ablegen("c", [{ x: 3 }]);
    expect(speicher.groesse).toBe(2);
    expect(speicher.holen("b")).toBeUndefined();
    expect(speicher.holen("a")).toEqual([{ x: 1 }]);
    expect(speicher.holen("c")).toEqual([{ x: 3 }]);
  });

  it("speichert nur SELECT und WITH", () => {
    expect(istSpeicherbar("  select a FROM t")).toBe(true);
    expect(istSpeicherbar("WITH x AS (SELECT 1) SELECT * FROM x")).toBe(true);
    expect(istSpeicherbar("PRAGMA foreign_key_check")).toBe(false);
    expect(istSpeicherbar("INSERT INTO t VALUES (1) RETURNING a")).toBe(false);
  });

  it("trennt im Schlüssel Text und Werte, auch BigInt", () => {
    expect(speicherschluessel("SELECT $1", [1])).not.toBe(speicherschluessel("SELECT $1", ["1"]));
    expect(speicherschluessel("SELECT $1", [5_000_000_000n])).not.toBe(speicherschluessel("SELECT $1", [5_000_000_000]));
  });
});

describe("Die Lesezeit", () => {
  it("zählt auf das Konto des Aufrufs, der gelesen hat, nicht auf ein gleichzeitiges", async () => {
    const db = naht(new Database(":memory:"));
    // Teuer genug, dass die Zeit sicher über null liegt.
    const teuer = "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 200000) SELECT count(*) AS c FROM n";
    const [lesend, wartend] = await Promise.all([
      mitLesezeit(() => db.select(teuer)),
      mitLesezeit(() => new Promise((fertig) => setTimeout(fertig, 5))),
    ]);
    expect(lesend.ergebnis).toEqual([{ c: 200000 }]);
    expect(lesend.lesenMs).toBeGreaterThan(0);
    expect(wartend.lesenMs).toBe(0);
    // Ausserhalb einer Messung wird gelesen wie sonst.
    expect(await db.select("SELECT 1 AS x")).toEqual([{ x: 1 }]);
    await db.schliessen();
  });
});
