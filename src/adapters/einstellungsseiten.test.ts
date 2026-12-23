// Die Aufrufe hinter den Einstellungen der neuen Oberfläche, gegen den erfundenen Spielstand:
// was hinausgeht, was eine Änderung stehen lässt, und was sie abweist.

import type { Database } from "sql.js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const halter = vi.hoisted(() => {
  let aktuell: unknown = null;
  return { setzen: (d: unknown) => (aktuell = d), lesen: () => aktuell };
});
vi.mock("./persistence/db", () => ({ getDb: async () => halter.lesen() }));

import { frischeDb, pluginApi, sqlLaden } from "../testwerkzeug/harness";
import { seedEinspielen } from "../testwerkzeug/seedDaten";
import * as dienste from "./dienste";
import { nahtSetzen, type Datenbanknaht } from "./persistence/naht";

const HEUTE = "2026-06-15";
const PROFIL = { tanVerfahren: [{ id: 942, name: "Verfahren A", medien: ["Gerät 1"] }, { id: 943, name: "Verfahren B", medien: ["Gerät 1"] }, { id: 944, name: "Verfahren C", medien: [] }] };

let db: Database;
beforeAll(sqlLaden);
beforeEach(() => {
  db?.close();
  db = frischeDb();
  halter.setzen(pluginApi(db));
  seedEinspielen(db, new Date(2026, 5, 15));
  db.run("UPDATE bankzugang SET token = 'erfundener-ausweis', bankparameter = '{\"x\":1}', tan_medium = 'Gerät 1', profil = ? WHERE id = 'zugang-giro'", [JSON.stringify(PROFIL)]); // privacy-ok
});
afterEach(() => nahtSetzen(null));

const giro = () => dienste.bankzugaenge().then((alle) => alle.find((z) => z.id === "zugang-giro")!);

describe("Bankzugänge", () => {
  it("liefern Namen und Tage, aber weder Ausweis noch Anmeldenamen noch Bankparameter", async () => {
    const seite = await dienste.bankzugangsseite(HEUTE);
    const z = seite.find((x) => x.id === "zugang-giro")!;
    expect(z).toMatchObject({ name: "Hausbank", kannTaeglich: true, taeglich: false, tanGewaehlt: 942, tanVerfahren: PROFIL.tanVerfahren.map(({ id, name }) => ({ id, name })) });
    expect(z.konten).toHaveLength(2);
    expect(z.abgerufenBis).toBeDefined();
    const text = JSON.stringify(seite);
    for (const nicht of ["erfundener-ausweis", "spielstand", "bankparameter", "example.invalid"]) expect(text).not.toContain(nicht);
  });

  it("ein unlesbares Profil heisst: nichts bekannt", async () => {
    db.run("UPDATE bankzugang SET profil = '{kaputt' WHERE id = 'zugang-giro'");
    expect((await dienste.bankzugangsseite(HEUTE)).find((x) => x.id === "zugang-giro")!.tanVerfahren).toEqual([]);
    await expect(dienste.bankzugangAendern("zugang-giro", { tanVerfahrenId: 943 })).rejects.toMatchObject({ code: "bankzugang.tanUnbekannt" });
  });

  it("eine Änderung lässt alles andere stehen; das Gerät bleibt nur, wenn das Verfahren es kennt", async () => {
    const vorher = await giro();
    await dienste.bankzugangAendern("zugang-giro", { taeglicherAbruf: true });
    expect(await giro()).toEqual({ ...vorher, taeglicherAbruf: true });
    await dienste.bankzugangAendern("zugang-giro", { tanVerfahrenId: 943 });
    expect(await giro()).toEqual({ ...vorher, taeglicherAbruf: true, tanVerfahrenId: 943 });
    await dienste.bankzugangAendern("zugang-giro", { tanVerfahrenId: 944 });
    expect(await giro()).toEqual({ ...vorher, taeglicherAbruf: true, tanVerfahrenId: 944, tanMedium: undefined });
  });

  it("weist ein fremdes Verfahren und einen unbekannten Zugang ab", async () => {
    await expect(dienste.bankzugangAendern("zugang-giro", { tanVerfahrenId: 1 })).rejects.toMatchObject({ code: "bankzugang.tanUnbekannt" });
    await expect(dienste.bankzugangAendern("gibt-es-nicht", { taeglicherAbruf: true })).rejects.toMatchObject({ code: "bankzugang.unbekannt" });
  });
});

describe("Kategorien", () => {
  const holen = async (id: string) => (await dienste.kategorienliste()).find((k) => k.id === id)!;

  it("umbenennen lässt den Platz, verschieben den Namen; ganz nach oben geht auch", async () => {
    const vorher = await holen("kat-sport");
    await dienste.kategorieAendern("kat-sport", { name: "Bewegung" });
    expect(await holen("kat-sport")).toEqual({ ...vorher, name: "Bewegung" });
    await dienste.kategorieAendern("kat-sport", { elternId: null });
    expect(await holen("kat-sport")).toEqual({ ...vorher, name: "Bewegung", elternId: undefined });
  });

  it("weist einen Kreis, einen leeren Namen und Unbekanntes ab", async () => {
    const kind = (await dienste.kategorienliste()).find((k) => k.elternId)!;
    await expect(dienste.kategorieAendern(kind.elternId!, { elternId: kind.id })).rejects.toMatchObject({ code: "kategorie.zyklus" });
    await expect(dienste.kategorieAendern(kind.id, { name: "  " })).rejects.toMatchObject({ code: "name.fehlt" });
    await expect(dienste.kategorieAendern(kind.id, { elternId: "gibt-es-nicht" })).rejects.toMatchObject({ code: "kategorie.unbekannt" });
    await expect(dienste.kategorieAendern("gibt-es-nicht", { name: "X" })).rejects.toMatchObject({ code: "kategorie.unbekannt" });
  });
});

describe("Sicherungsstand", () => {
  const mit = (sicherung: unknown) => nahtSetzen({ sicherung } as Datenbanknaht);
  it("nennt Zahl, jüngsten und ältesten Tag", async () => {
    mit({ auflisten: async () => ["2026-06-14", "2026-06-15", "2026-01-02"] });
    expect(await dienste.sicherungsstand()).toEqual({ anzahl: 3, neueste: "2026-06-15", aelteste: "2026-01-02" });
  });
  it("ohne eine einzige, und wo es keinen Ort dafür gibt, ist es keine", async () => {
    mit({ auflisten: async () => [] });
    expect(await dienste.sicherungsstand()).toEqual({ anzahl: 0 });
    nahtSetzen(null);
    mit(undefined);
    expect(await dienste.sicherungsstand()).toEqual({ anzahl: 0 });
  });
});
