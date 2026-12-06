// Der Wächter über die Compose-Vorlage des Servers (`server/compose.beispiel.yaml`).
//
// Die Vorlage wird abgeschrieben, nicht gelesen: wer den Server einrichtet, kopiert sie und
// trägt einen Tag ein. Was in ihr steht, steht danach auf dem Server. Drei Zeilen tragen die
// Sicherheit des Betriebs, und jede ist eine, die beim „Aufräumen" leicht verschwindet:
//
// - der Port hängt an 127.0.0.1 — ohne die IP stünde der Bestand im ganzen Heimnetz;
// - `MM_SPIELSTAND` ist auskommentiert — aktiv bräche jeder zweite Start ab, und eine
//   Vorlage, die erst nach einem Neustart scheitert, scheitert beim Nutzer, nicht hier;
// - das Volume ist `external` — sonst nähme `docker compose down -v` den Bestand mit.
//
// Ohne YAML-Parser mit Absicht: geprüft werden die Zeilen, wie sie dastehen.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const VORLAGE = readFileSync(join(import.meta.dirname, "..", "server", "compose.beispiel.yaml"), "utf8");

/** Die wirksamen Zeilen: ohne Kommentare und Leerzeilen. */
const wirksam = VORLAGE.split("\n")
  .map((z) => z.replace(/#.*$/, "").trimEnd())
  .filter((z) => z.trim() !== "");

describe("Compose-Vorlage des Servers", () => {
  it("veröffentlicht den Port nur an 127.0.0.1", () => {
    const ports = wirksam.filter((z) => /^\s*-\s*"?[\d.:]*3000:3000"?$/.test(z));
    expect(ports).toEqual(['      - "127.0.0.1:3000:3000"']);
  });

  it("veröffentlicht jeden Port nur an 127.0.0.1 — auch einen einkommentierten Vorschlag", () => {
    // Auch Kommentare zählen: wer einen Vorschlag einkommentiert, schreibt ihn ab, wie er dasteht.
    const alle = VORLAGE.split("\n").map((z) => z.replace(/^\s*#\s*/, "").trim());
    const ports = alle.filter((z) => /^-\s*"?[\d.]*:?\d+:\d+"?$/.test(z));
    expect(ports.length).toBeGreaterThanOrEqual(2);
    for (const p of ports) expect(p, p).toMatch(/^-\s*"127\.0\.0\.1:\d+:\d+"$/);
  });

  it("der MCP-Port ist ein anderer als der App-Port und ist nicht eingeschaltet", () => {
    expect(VORLAGE).toMatch(/#\s*- "127\.0\.0\.1:3001:3001"/);
    expect(VORLAGE).toMatch(/MM_MCP_PORT: "3001"/);
    expect(wirksam.some((z) => z.includes("MM_MCP_PORT"))).toBe(false);
    expect(wirksam.some((z) => z.includes("3001"))).toBe(false);
    expect(VORLAGE).toContain("NIE über `tailscale serve`");
  });

  it("spielt den Spielstand nicht ein, solange niemand es einkommentiert", () => {
    expect(wirksam.some((z) => z.includes("MM_SPIELSTAND"))).toBe(false);
    // Der Hinweis selbst bleibt da, sonst weiss niemand, wie der erste Start geht.
    expect(VORLAGE).toMatch(/#\s*MM_SPIELSTAND: "1"/);
  });

  it("hält das Volume ausserhalb von Compose", () => {
    expect(wirksam).toContain("    name: moneymanager_daten");
    expect(wirksam).toContain("    external: true");
  });

  it("liest den Schlüssel aus einer Datei, nie aus der Umgebung", () => {
    expect(wirksam).toContain("      - ./geheim/mm_schluessel:/run/secrets/mm_schluessel:ro");
    expect(wirksam.some((z) => /MM_CODE|SCHLUESSEL\s*:/.test(z))).toBe(false);
  });

  it("läuft schreibgeschützt und ohne zusätzliche Rechte", () => {
    expect(wirksam).toContain("    read_only: true");
    expect(wirksam).toContain("    cap_drop: [ALL]");
    expect(wirksam).toContain("      - no-new-privileges:true");
  });
});
