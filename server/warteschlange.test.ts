import { describe, expect, it } from "vitest";
import { Warteschlange } from "./warteschlange";

const warten = (ms: number) => new Promise<void>((fertig) => setTimeout(fertig, ms));

describe("Warteschlange", () => {
  it("führt Arbeit strikt nacheinander aus, auch wenn die frühere länger dauert", async () => {
    const schlange = new Warteschlange();
    const spur: string[] = [];
    const a = schlange.einreihen(async () => {
      spur.push("a-an");
      await warten(30);
      spur.push("a-aus");
    });
    const b = schlange.einreihen(async () => {
      spur.push("b-an");
      await warten(1);
      spur.push("b-aus");
    });
    await Promise.all([a, b]);
    expect(spur).toEqual(["a-an", "a-aus", "b-an", "b-aus"]);
  });

  it("liefert das Ergebnis dessen zurück, der eingereiht hat", async () => {
    const schlange = new Warteschlange();
    await expect(schlange.einreihen(() => 7)).resolves.toBe(7);
    await expect(schlange.einreihen(async () => "x")).resolves.toBe("x");
  });

  it("lässt einen Fehler nur den treffen, der ihn verursacht hat", async () => {
    const schlange = new Warteschlange();
    const kaputt = schlange.einreihen(() => {
      throw new Error("kaputt");
    });
    const danach = schlange.einreihen(() => "läuft");
    await expect(kaputt).rejects.toThrow("kaputt");
    await expect(danach).resolves.toBe("läuft");
  });

  it("zählt, was läuft oder wartet, und läuft leer", async () => {
    const schlange = new Warteschlange();
    const a = schlange.einreihen(() => warten(5));
    const b = schlange.einreihen(() => warten(5));
    expect(schlange.laenge).toBe(2);
    await schlange.leerlaufen();
    await Promise.all([a, b]);
    expect(schlange.laenge).toBe(0);
  });
});
