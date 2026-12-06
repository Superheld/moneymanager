// Der Wächter über das Image des Servers (`Dockerfile.server`, `.dockerignore`).
//
// Was in den Build-Kontext gelangt, kann im Image landen — und ein Image wandert auf einen
// Pi und womöglich in eine Registry. Zwei Dateien dürfen NIE hinein: `.env` (trägt die
// FinTS-Produktnummer der Deutschen Kreditwirtschaft) und `.privacy-terms` (die Namen, die
// der Muster-Guard sucht). Beide sind gitignoriert und fehlen deshalb in einem frischen
// Klon und in der CI — der Fehler zeigt sich nur auf der Maschine, auf der sie liegen,
// also genau dort, wo das Image gebaut wird. Darum prüft dieser Test die Zeilen selbst.
//
// Der Bau-Beleg dazu ist von Hand erbracht worden (eine Probe-Datei mit `COPY . /ctx`
// und `.env`, `.privacy-terms`, `*.db` im Ordner: keine davon war im Kontext); dieser Test
// hält fest, dass die Liste dafür unverändert bleibt.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const WURZEL = join(import.meta.dirname, "..");
const lesen = (name: string) => readFileSync(join(WURZEL, name), "utf8");

/** Die wirksamen Zeilen: ohne Kommentare und Leerzeilen. */
const zeilen = (text: string) =>
  text
    .split("\n")
    .map((z) => z.trim())
    .filter((z) => z !== "" && !z.startsWith("#"));

const IGNORE = zeilen(lesen(".dockerignore"));
const DOCKERFILE = lesen("Dockerfile.server");

describe(".dockerignore", () => {
  it("schliesst .env und .privacy-terms ausdrücklich aus, auch wenn `*` sie schon deckt", () => {
    expect(IGNORE).toContain(".env");
    expect(IGNORE).toContain(".env.*");
    expect(IGNORE).toContain(".privacy-terms");
  });

  it("steht auf „alles zu, dann nur das Nötige auf“ — und öffnet weder .env noch .privacy-terms", () => {
    expect(IGNORE[0]).toBe("*");
    const geoeffnet = IGNORE.filter((z) => z.startsWith("!")).map((z) => z.slice(1));
    // `index.html` und die Konfiguration des Fenster-Baus (die Oberfläche fürs Handy) sowie die
    // beiden Symbole für den Startbildschirm — aus `src-tauri` nichts sonst.
    expect(geoeffnet.sort()).toEqual([
      "index.html",
      "package-lock.json",
      "package.json",
      // Nur die DK-Bankenliste aus `public/` (Endpunkt-Prüfung des Servers, Banksuche im Fenster).
      "public/bankenliste.json",
      "server",
      "src",
      "src-tauri/icons/128x128@2x.png",
      "src-tauri/icons/icon.png",
      "tsconfig.json",
      "tsconfig.node.json",
      "vite.fenster.config.ts",
    ]);
  });

  it("schliesst nach dem Aufmachen wieder aus, was nie ins Image gehört", () => {
    for (const muster of ["**/node_modules", "**/dist", "**/*.db", "**/*.db-*", "server/vorlagen", "server/.lokal"]) {
      expect(IGNORE, muster).toContain(muster);
    }
  });

  it("die Ausschlüsse für Geheimnisse stehen NACH jeder Öffnung, damit nichts sie überstimmt", () => {
    // Bei `.dockerignore` gewinnt die letzte passende Zeile. Eine Öffnung hinter `.env`
    // würde die Datei wieder hineinlassen.
    const letzteOeffnung = Math.max(...IGNORE.map((z, i) => (z.startsWith("!") ? i : -1)));
    expect(IGNORE.indexOf(".env")).toBeGreaterThan(letzteOeffnung);
    expect(IGNORE.indexOf(".privacy-terms")).toBeGreaterThan(letzteOeffnung);
  });
});

describe("Dockerfile.server", () => {
  const befehle = zeilen(DOCKERFILE);
  const kopien = befehle.filter((z) => /^COPY\s/.test(z));

  it("kopiert nie den ganzen Kontext und nie eine Geheimnisdatei", () => {
    for (const k of kopien) {
      const quellen = k.replace(/^COPY\s+(--\S+\s+)*/, "").split(/\s+/).slice(0, -1);
      for (const q of quellen) {
        expect(q, k).not.toMatch(/^\.\/?$/);
        expect(q, k).not.toMatch(/\.env|\.privacy-terms/);
      }
    }
    expect(kopien.length).toBeGreaterThan(0);
  });

  it("läuft nicht als root", () => {
    const benutzer = befehle.filter((z) => z.startsWith("USER "));
    expect(benutzer[benutzer.length - 1]).toBe("USER node");
    // Der letzte Befehl vor CMD ist eine Zeile unter dem letzten USER — nichts läuft danach wieder als root.
    expect(befehle.findIndex((z) => z === "USER node")).toBeLessThan(befehle.findIndex((z) => z.startsWith("CMD ")));
  });

  it("trägt den Schlüssel nicht im Image: keine Variable mit dem Wert, nur der Pfad der Datei", () => {
    expect(DOCKERFILE).not.toMatch(/MM_CODE/);
    expect(DOCKERFILE).toMatch(/MM_SCHLUESSELDATEI=\/run\/secrets\//);
    // Kein Build-Argument für Geheimnisse (`ARG` bleibt in der Schichtenhistorie sichtbar).
    expect(befehle.filter((z) => /^ARG\s/.test(z) && /KEY|CODE|SECRET|SCHLUESSEL|TOKEN|PRODUKT/i.test(z))).toEqual([]);
  });

  it("kennt die FinTS-Produktnummer nicht — der Server braucht sie in Stufe 1 gar nicht", () => {
    // Geprüft werden die Befehle, nicht die Kommentare (die dürfen lib-fints nennen).
    expect(befehle.join("\n")).not.toMatch(/VITE_|PRODUKT/i);
  });

  it("baut die Oberfläche mit dem Fenster-Bau, ohne .env und ohne Variable der Produktnummer", () => {
    expect(befehle.filter((z) => /^RUN .*vite build/.test(z))).toEqual(["RUN npx vite build -c vite.fenster.config.ts"]);
    // Der Bau lädt keine .env — das steht in seiner Konfiguration (`fenster.test.ts` baut und sucht nach der Nummer).
    expect(lesen("vite.fenster.config.ts")).toMatch(/envDir:\s*false/);
    // Und das Bild bekommt den Bau, ohne dass der Kontext eine .env trüge.
    expect(IGNORE).toContain(".env");
  });

  it("legt die Oberfläche ins Laufzeit-Image und nennt dem Server den Ort", () => {
    expect(befehle).toContain("COPY --from=buendeln /bau/dist-fenster ./oberflaeche");
    expect(DOCKERFILE).toMatch(/MM_OBERFLAECHE=\/app\/oberflaeche/);
  });

  it("hängt an einem Digest, nicht an einem beweglichen Tag", () => {
    expect(DOCKERFILE).toMatch(/^ARG NODE_BASIS=node:\d+-slim@sha256:[0-9a-f]{64}$/m);
  });

  it("benutzt das Basis-Argument in allen drei Stufen", () => {
    expect(befehle.filter((z) => z.startsWith("FROM ")).every((z) => z.startsWith("FROM ${NODE_BASIS}"))).toBe(true);
  });

  it("installiert die Abhängigkeiten des Servers, bevor es bündelt", () => {
    // `server/node_modules` kommt nicht in den Kontext (`.dockerignore`). Was nur in
    // server/package.json steht (das MCP-SDK), fand der Bündler deshalb nicht — der Bau brach
    // im Image ab, während das Bündel auf dem Entwicklungsrechner gelang, wo das Verzeichnis liegt.
    // Von der ersten Stufe (`FROM … AS buendeln`) bis zur zweiten; davor steht das `ARG` der Basis.
    const stufen = befehle.flatMap((z, i) => (z.startsWith("FROM ") ? [i] : []));
    const bauStufe = befehle.slice(stufen[0], stufen[1]);
    const installieren = bauStufe.findIndex((z) => /^RUN npm ci --prefix server\b/.test(z));
    const buendeln = bauStufe.findIndex((z) => z === "RUN node server/bauen.mjs");
    expect(installieren, "npm ci --prefix server in der Bau-Stufe").toBeGreaterThan(-1);
    expect(installieren).toBeLessThan(buendeln);
  });

  it("legt nur /daten schreibbar an", () => {
    expect(DOCKERFILE).toMatch(/mkdir \/daten && chown node:node \/daten/);
    expect(DOCKERFILE).toMatch(/^VOLUME \/daten$/m);
  });
});
