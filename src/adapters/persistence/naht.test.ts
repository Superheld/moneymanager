// Die Naht: ohne gesetzte Umsetzung gilt Tauri wie bisher, eine gesetzte wird benutzt.
//
// `invoke` ist hier ersetzt — ausnahmsweise, wie in `db.test.ts`: geprüft wird nicht, was
// Rust leistet, sondern WELCHER Weg gewählt wird. Eine Attrappe der Naht ist dagegen
// keine Attrappe eines Repositorys, sondern genau das, was ein Server hier einsetzen würde.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));

import { getDb, zugangVergessen } from "./db";
import { aktuelleNaht, gesetzteNaht, nahtSetzen, type Datenbanknaht } from "./naht";
import { tauriNaht } from "./tauriNaht";
import { inTransaktion } from "./transaktion";

/** Eine Umsetzung, die alles aufschreibt, was an sie ging. */
function protokollNaht(mitSicherung = false) {
  const protokoll: string[] = [];
  const naht: Datenbanknaht = {
    async select(sql) {
      protokoll.push(`select ${sql}`);
      return [] as never;
    },
    async execute(sql) {
      protokoll.push(`execute ${sql}`);
      return { rowsAffected: 0, lastInsertId: 0 };
    },
    async transaktion(anweisungen) {
      protokoll.push(`transaktion ${anweisungen.map((a) => a.sql).join(" | ")}`);
    },
    async schemasitzung(arbeit) {
      protokoll.push("sitzung");
      // Eine Datenbank, die schon auf dem Stand ist: `migrate` findet nichts zu tun.
      return arbeit({
        execute: async () => ({}),
        select: (async () => [{ v: Number.MAX_SAFE_INTEGER }]) as never,
      });
    },
    sicherung: mitSicherung
      ? {
          anlegen: async () => {
            protokoll.push("sicherung");
            return false;
          },
          auflisten: async () => [],
          entfernen: async () => 0,
        }
      : undefined,
  };
  return { naht, protokoll };
}

beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue({ rowsAffected: 0, lastInsertId: 0 });
  nahtSetzen(null);
  zugangVergessen();
});

afterEach(() => {
  nahtSetzen(null);
  zugangVergessen();
});

describe("Ohne gesetzte Umsetzung", () => {
  it("gilt Tauri — die Vorgabe der App", () => {
    expect(gesetzteNaht()).toBeNull();
    expect(aktuelleNaht()).toBe(tauriNaht);
  });

  it("schickt Lesen und Schreiben als Kommandos an Rust", async () => {
    await tauriNaht.select("SELECT 1", [1]);
    await tauriNaht.execute("DELETE FROM t", []);
    expect(invoke).toHaveBeenCalledWith("db_select", { sql: "SELECT 1", werte: [1] });
    expect(invoke).toHaveBeenCalledWith("db_execute", { sql: "DELETE FROM t", werte: [] });
  });

  it("schickt eine Transaktion als EINEN Aufruf, mit Werten als Liste", async () => {
    // `inTauri()` ist an `__TAURI_INTERNALS__` gebunden; im Test legen wir es an.
    Object.defineProperty(globalThis, "__TAURI_INTERNALS__", { value: {}, configurable: true });
    try {
      await inTransaktion({ execute: async () => ({}) }, [
        { sql: "INSERT INTO t VALUES ($1)", werte: [7] },
        { sql: "DELETE FROM u" },
      ]);
    } finally {
      delete (globalThis as Record<string, unknown>).__TAURI_INTERNALS__;
    }
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("transaktion", {
      anweisungen: [
        { sql: "INSERT INTO t VALUES ($1)", werte: [7] },
        { sql: "DELETE FROM u", werte: [] },
      ],
    });
  });

  it("sichert und migriert über die Schemasitzung von Rust", async () => {
    invoke.mockImplementation(async (kommando: string, args?: { sql?: string }) => {
      if (args?.sql?.includes("MAX(version)")) return [{ v: Number.MAX_SAFE_INTEGER }];
      if (kommando === "sicherungen_auflisten") return [];
      if (kommando === "sicherung_anlegen") return false;
      return { rowsAffected: 0, lastInsertId: 0 };
    });
    await getDb();
    const kommandos = invoke.mock.calls.map((c) => c[0]);
    expect(kommandos).toContain("sicherung_anlegen");
    expect(kommandos).toContain("schemasitzung_beginnen");
  });
});

describe("Mit gesetzter Umsetzung", () => {
  it("ist sie die, die gilt", () => {
    const { naht } = protokollNaht();
    nahtSetzen(naht);
    expect(aktuelleNaht()).toBe(naht);
  });

  it("geht getDb durch sie und nie an Tauri vorbei", async () => {
    const { naht, protokoll } = protokollNaht();
    nahtSetzen(naht);
    const db = await getDb();
    expect(db).toBe(naht);
    expect(protokoll).toEqual(["sitzung"]);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("sichert nur, wenn die Umsetzung eine Sicherung trägt", async () => {
    const mit = protokollNaht(true);
    nahtSetzen(mit.naht);
    await getDb();
    expect(mit.protokoll).toContain("sicherung");
    // Vor den Migrationen, nicht danach.
    expect(mit.protokoll.indexOf("sicherung")).toBeLessThan(mit.protokoll.indexOf("sitzung"));
  });

  it("schickt eine Transaktion an die Umsetzung, auch ausserhalb von Tauri", async () => {
    const { naht, protokoll } = protokollNaht();
    nahtSetzen(naht);
    const direkt = vi.fn();
    await inTransaktion({ execute: direkt }, [{ sql: "A" }, { sql: "B" }]);
    expect(protokoll).toEqual(["transaktion A | B"]);
    expect(direkt).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("lässt sich nicht mitten im Betrieb gegen eine andere tauschen", () => {
    nahtSetzen(protokollNaht().naht);
    expect(() => nahtSetzen(protokollNaht().naht)).toThrow("schon gesetzt");
  });
});
