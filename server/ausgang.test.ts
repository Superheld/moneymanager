// Der Server spricht nach draussen nicht. Er lauscht.
//
// Die Tabelle „Was die App nach draussen spricht" in der `CLAUDE.md` der Wurzel zählt genau
// die Wege auf, auf denen die App ihre Rechner verlässt; `src/absicherung.test.ts` hält sie
// für die Oberfläche (CSP, Capabilities). Der Server hat keine CSP, und ein Server, der
// still mit fremden Hosts redet, ist schlimmer als eine App, die es tut — er läuft nachts
// und ohne dass jemand hinsieht. Stufe 1 hat keinen Weg hinaus; dieser Test hält es fest,
// damit der erste (der Bankabruf, Stufe 3) eine ausdrückliche Entscheidung ist und nicht
// ein Import, der mitkam.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MODULE_NACH_DRAUSSEN = ["node:https", "node:net", "node:tls", "node:dgram", "node:dns", "node:child_process", "node:worker_threads"];

// Auch `mcp/`: der Eingang für Agenten gehört zum Server und hat dieselbe Regel.
const produktiv = ["", "mcp"]
  .flatMap((unter) =>
    readdirSync(join(import.meta.dirname, unter))
      .filter((n) => /\.(ts|mjs)$/.test(n) && !/\.test\.ts$/.test(n))
      // Das Bündelskript läuft beim Bauen, nicht im Server.
      .filter((n) => n !== "bauen.mjs" && n !== "vorlagenErzeugen.ts")
      .map((n) => join(unter, n)),
  );

describe("Der Server hat keinen Weg nach draussen", () => {
  it("sieht überhaupt etwas", () => {
    expect(produktiv).toContain("start.ts");
    expect(produktiv).toContain(join("mcp", "eingang.ts"));
  });

  it("nimmt vom MCP-SDK nur den Server, nie den Client", () => {
    // Der Client des SDK ruft fremde Server (`fetch`, `eventsource`) und startet Prozesse
    // (`cross-spawn`): er gehört in die Tests, nicht in den Server. Das Bündel lässt sich
    // nicht absuchen — `dienste` zieht die Bankadapter mit, und die rufen `fetch` auf, das
    // war schon vorher so (Stufe 3 öffnet diesen Weg ausdrücklich).
    const erlaubt = ["@modelcontextprotocol/sdk/server/mcp.js", "@modelcontextprotocol/sdk/server/streamableHttp.js", "@modelcontextprotocol/sdk/types.js"];
    const funde = produktiv.flatMap((datei) =>
      [...readFileSync(join(import.meta.dirname, datei), "utf8").matchAll(/from\s*"(@modelcontextprotocol\/[^"]+)"/g)]
        .map(([, modul]) => modul!)
        .filter((modul) => !erlaubt.includes(modul))
        .map((modul) => `${datei}: ${modul}`),
    );
    expect(funde).toEqual([]);
  });

  it("importiert kein Modul, über das er selbst Verbindungen aufbauen könnte", () => {
    const funde = produktiv.flatMap((datei) => {
      const quelle = readFileSync(join(import.meta.dirname, datei), "utf8");
      return MODULE_NACH_DRAUSSEN.filter((m) => quelle.includes(`"${m}"`)).map((m) => `${datei}: ${m}`);
    });
    expect(funde).toEqual([]);
  });

  it("ruft weder fetch noch http.request noch http.get auf", () => {
    const funde = produktiv.filter((datei) => /\bfetch\s*\(|\bhttps?\.(request|get)\s*\(|\bnew\s+WebSocket\b/.test(readFileSync(join(import.meta.dirname, datei), "utf8")));
    expect(funde).toEqual([]);
  });

  it("nimmt von `node:http` nur den Server", () => {
    for (const datei of produktiv) {
      const quelle = readFileSync(join(import.meta.dirname, datei), "utf8");
      for (const [, namen] of quelle.matchAll(/import\s*\{([^}]*)\}\s*from\s*"node:http"/g)) {
        for (const name of namen.split(",").map((n) => n.replace(/^\s*type\s+/, "").trim()).filter(Boolean)) {
          expect(["createServer", "IncomingMessage", "ServerResponse", "Server"], `${datei}: ${name}`).toContain(name);
        }
      }
    }
  });
});
