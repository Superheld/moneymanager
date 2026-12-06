// Die Sicherung des Servers gegen echtes SQLCipher und echte Dateien.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3-multiple-ciphers";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sicherungPflegen } from "../src/application/sicherung";
import { datenbankOeffnen, type KnotenDatenbank } from "./datenbank";
import { istStichtag, sicherungPort, sicherungsname, sicherungsordner, tagessicherungStarten } from "./sicherung";

const SCHLUESSEL = new Uint8Array(32).fill(0x5a);
const ANDERER = new Uint8Array(32).fill(0x6b);

const ordner = mkdtempSync(join(tmpdir(), "mm-sicherung-"));
afterAll(() => rmSync(ordner, { recursive: true, force: true }));

let zaehler = 0;
const offen: KnotenDatenbank[] = [];

/** Eine Datenbank mit einer Tabelle und zwei Zeilen — in einem eigenen Unterordner, damit jeder Test seine Sicherungen für sich hat. */
async function neueDatenbank() {
  const dir = join(ordner, `t${zaehler++}`);
  mkdirSync(dir, { recursive: true, mode: 0o700 }); // in `starten` legt der Server es an
  const datei = join(dir, "bestand.db");
  const db = datenbankOeffnen(datei, SCHLUESSEL, true);
  offen.push(db);
  await db.execute("CREATE TABLE zeile (n INTEGER)");
  await db.execute("INSERT INTO zeile VALUES (1), (2)");
  return { db, datei, dir };
}

afterEach(async () => {
  while (offen.length) await offen.pop()!.schliessen();
  vi.useRealTimers();
});

beforeAll(() => {
  // Wie `starten`: was angelegt wird, gehört dem Benutzer allein.
  process.umask(0o077);
});

describe("Namen", () => {
  it("bildet den Namen wie die App: Stamm der Datei plus Stichtag", () => {
    expect(sicherungsname("/daten/moneymanager-server.db", "2026-12-06")).toBe("moneymanager-server-2026-12-06.db");
    expect(sicherungsordner("/daten/moneymanager-server.db")).toBe("/daten/sicherungen");
  });
  it("kennt nur genau JJJJ-MM-TT", () => {
    expect(istStichtag("2026-12-06")).toBe(true);
    for (const falsch of ["2026-12-6", "../2026-12-06", "2026-12-06.db", "heute", ""]) expect(istStichtag(falsch)).toBe(false);
  });
});

describe("Die Sicherung ist verschlüsselt und stimmt in sich", () => {
  it("lässt sich mit dem Schlüssel öffnen, enthält auch, was nur im WAL steht, und ist ohne ihn nicht zu lesen", async () => {
    const { db, datei, dir } = await neueDatenbank();
    // Der Lauf bis hierher hat nur ins WAL geschrieben; eine Dateikopie sähe die Zeilen nicht.
    await db.execute("INSERT INTO zeile VALUES (3)");
    const port = db.sicherung!;
    expect(await port.anlegen("2026-12-06")).toBe(true);

    const sicherung = join(dir, "sicherungen", sicherungsname(datei, "2026-12-06"));
    const kopf = readFileSync(sicherung).subarray(0, 15).toString("latin1");
    expect(kopf).not.toBe("SQLite format 3");
    expect(readFileSync(sicherung).includes(Buffer.from("SQLite format 3"))).toBe(false);

    const mit = datenbankOeffnen(sicherung, SCHLUESSEL, false);
    offen.push(mit);
    expect(await mit.select("SELECT n FROM zeile ORDER BY n")).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }]);

    expect(() => datenbankOeffnen(sicherung, ANDERER, false)).toThrow("nicht öffnen");
    const ohne = new Database(sicherung, { readonly: true });
    expect(() => ohne.prepare("SELECT count(*) FROM sqlite_master").get()).toThrow();
    ohne.close();
  });

  it("legt keine zweite Sicherung für denselben Tag an und lässt den frühen Stand des Tages stehen", async () => {
    const { db, datei, dir } = await neueDatenbank();
    const port = db.sicherung!;
    expect(await port.anlegen("2026-12-06")).toBe(true);
    await db.execute("INSERT INTO zeile VALUES (99)");
    expect(await port.anlegen("2026-12-06")).toBe(false);

    const sicherung = join(dir, "sicherungen", sicherungsname(datei, "2026-12-06"));
    const kopie = datenbankOeffnen(sicherung, SCHLUESSEL, false);
    offen.push(kopie);
    expect(await kopie.select("SELECT count(*) AS c FROM zeile")).toEqual([{ c: 2 }]);
  });

  it("legt Ordner und Datei nur für den Benutzer an und hinterlässt keine vorläufige Datei", async () => {
    const { db, datei, dir } = await neueDatenbank();
    await db.sicherung!.anlegen("2026-12-06");
    const sicherungen = join(dir, "sicherungen");
    expect(statSync(sicherungen).mode & 0o777).toBe(0o700);
    expect(statSync(join(sicherungen, sicherungsname(datei, "2026-12-06"))).mode & 0o777).toBe(0o600);
    expect(readdirSync(sicherungen)).toEqual([sicherungsname(datei, "2026-12-06")]);
  });

  it("lehnt einen Stichtag ab, der kein Stichtag ist (kein Pfad in den Namen)", async () => {
    const { db } = await neueDatenbank();
    await expect(db.sicherung!.anlegen("../../etc/x")).rejects.toThrow("Stichtag");
  });

  it("räumt eine vorläufige Datei eines früheren Abbruchs weg und räumt bei einem Fehlschlag auf", async () => {
    const { db, datei, dir } = await neueDatenbank();
    await db.sicherung!.anlegen("2026-12-01");
    const name = sicherungsname(datei, "2026-12-06");
    writeFileSync(join(dir, "sicherungen", `.${name}.tmp`), "Rest");
    expect(await db.sicherung!.anlegen("2026-12-06")).toBe(true);
    expect(readdirSync(join(dir, "sicherungen")).sort()).toEqual([sicherungsname(datei, "2026-12-01"), name]);

    // Ein Ziel, in das SQLite nicht schreiben kann: nichts bleibt liegen, der Fehler kommt an.
    const kaputt = sicherungPort(datei, () => Promise.reject(new Error("kein Zugriff")), () => {});
    await expect(kaputt.anlegen("2026-12-09")).rejects.toThrow("kein Zugriff");
    expect(existsSync(join(dir, "sicherungen", sicherungsname(datei, "2026-12-09")))).toBe(false);
  });
});

describe("Warteschlange", () => {
  it("wartet auf eine laufende Sitzung, und ein Schreibvorgang danach landet nicht mehr in der Sicherung", async () => {
    const { db, datei, dir } = await neueDatenbank();
    let freigabe!: () => void;
    const tor = new Promise<void>((fertig) => (freigabe = fertig));

    // Die Sitzung schreibt A und hält dann die Warteschlange, bis das Tor aufgeht.
    const sitzung = db.schemasitzung(async (s) => {
      await s.execute("INSERT INTO zeile VALUES (100)");
      await tor;
    });
    const sicherung = db.sicherung!.anlegen("2026-12-06");
    const danach = db.execute("INSERT INTO zeile VALUES (200)");

    await new Promise((r) => setTimeout(r, 50));
    expect(existsSync(join(dir, "sicherungen", sicherungsname(datei, "2026-12-06")))).toBe(false);

    freigabe();
    await Promise.all([sitzung, sicherung, danach]);

    const kopie = datenbankOeffnen(join(dir, "sicherungen", sicherungsname(datei, "2026-12-06")), SCHLUESSEL, false);
    offen.push(kopie);
    const zeilen = await kopie.select<{ n: number }[]>("SELECT n FROM zeile ORDER BY n");
    expect(zeilen.map((z) => z.n)).toEqual([1, 2, 100]);
    expect(await db.select("SELECT count(*) AS c FROM zeile")).toEqual([{ c: 4 }]);
  });
});

describe("Rotation", () => {
  it("dünnt nach der Regel des Kerns aus und fasst fremde Dateien nicht an", async () => {
    const { db, dir } = await neueDatenbank();
    const port = db.sicherung!;
    const fremd = join(dir, "sicherungen");
    mkdirSync(fremd, { recursive: true });
    writeFileSync(join(fremd, "notiz.txt"), "bleibt");
    writeFileSync(join(fremd, "anderer-2026-11-02.db"), "bleibt");

    const regel = { taeglich: 3, woechentlich: 0, monatlich: 0, quartalsweise: 0, halbjaehrlich: 0, jaehrlich: 0 };
    for (const tag of ["01", "02", "03", "04", "05"]) {
      const lauf = await sicherungPflegen(port, `2026-12-${tag}`, regel);
      expect(lauf.angelegt).toBe(true);
    }
    expect((await port.auflisten()).sort()).toEqual(["2026-12-03", "2026-12-04", "2026-12-05"]);
    expect(readdirSync(fremd).filter((n) => !n.startsWith("bestand-")).sort()).toEqual(["anderer-2026-11-02.db", "notiz.txt"]);
  });

  it("entfernt nur, was dem Schema entspricht", async () => {
    const { db } = await neueDatenbank();
    const port = db.sicherung!;
    await port.anlegen("2026-12-01");
    expect(await port.entfernen(["../bestand", "2026-12-09", "2026-12-01"])).toBe(1);
    expect(await port.auflisten()).toEqual([]);
  });
});

describe("Zeitgeber", () => {
  it("sichert genau einmal je Kalendertag, wieder am nächsten, und endet beim Beenden ohne offenen Zeitgeber", async () => {
    const { db } = await neueDatenbank();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    let tag = "2026-12-06";
    const echt = db.sicherung!;
    const gezaehlt = { anlegen: 0 };
    const zaehlend = { ...echt, anlegen: async (s: string) => ((await echt.anlegen(s)) ? (gezaehlt.anlegen++, true) : false) };

    const z = tagessicherungStarten(zaehlend, () => tag, { intervallMs: 1000 });
    expect(await z.heuteGesichert()).toBe(false);

    await vi.advanceTimersByTimeAsync(1000);
    expect(gezaehlt.anlegen).toBe(1);
    expect(await z.heuteGesichert()).toBe(true);

    await vi.advanceTimersByTimeAsync(5000);
    expect(gezaehlt.anlegen).toBe(1);

    tag = "2026-12-07";
    expect(await z.heuteGesichert()).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(gezaehlt.anlegen).toBe(2);
    expect((await echt.auflisten()).sort()).toEqual(["2026-12-06", "2026-12-07"]);

    expect(vi.getTimerCount()).toBe(1);
    await z.beenden();
    expect(vi.getTimerCount()).toBe(0);
    tag = "2026-12-08";
    await vi.advanceTimersByTimeAsync(5000);
    expect(gezaehlt.anlegen).toBe(2);
  });

  it("meldet einen Fehlschlag ohne Pfad und versucht es beim nächsten Takt wieder", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const fehler: string[] = [];
    let versuche = 0;
    const port = {
      anlegen: async () => {
        versuche++;
        if (versuche === 1) throw new Error("unable to open /geheim/pfad/bestand.db");
        return true;
      },
      auflisten: async () => [],
      entfernen: async () => 0,
    };
    const z = tagessicherungStarten(port, () => "2026-12-06", { intervallMs: 1000, fehler: (t) => fehler.push(t) });
    await vi.advanceTimersByTimeAsync(1000);
    expect(fehler).toHaveLength(1);
    expect(fehler[0]).not.toContain("/geheim");
    await vi.advanceTimersByTimeAsync(1000);
    expect(versuche).toBe(2);
    expect(fehler).toHaveLength(1);
    await z.beenden();
  });
});
