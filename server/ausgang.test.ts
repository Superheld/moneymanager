// Der Server spricht nach draussen nicht. Er lauscht — mit EINER Ausnahme.
//
// Die Tabelle „Was die App nach draussen spricht" in der `CLAUDE.md` der Wurzel zählt genau
// die Wege auf, auf denen die App ihre Rechner verlässt; `src/absicherung.test.ts` hält sie
// für die Oberfläche (CSP, Capabilities). Der Server hat keine CSP, und ein Server, der
// still mit fremden Hosts redet, ist schlimmer als eine App, die es tut — er läuft nachts
// und ohne dass jemand hinsieht.
//
// **Die Ausnahme ist der Bankabruf (Stufe 3c), und sie ist so eng wie möglich geschnitten.**
// Der Server-Code selbst ruft weiterhin kein `fetch` und öffnet keine Verbindung (kein
// `node:https`/`net`/`tls`, von `node:http` nur der Server). Der EINZIGE Weg hinaus ist die
// Bibliothek `lib-fints` — und die ist nur über `src/adapters/fints/fintsAdapter.ts` zu
// erreichen, gebaut in genau einer Server-Datei (`abrufadapter.ts`), mit einem Endpunkt, der
// in der DK-Bankenliste steht (`endpunktFreigeben`). Dieselbe Bankenliste, aus der die
// Capabilities der App erzeugt werden: eine Adresse, die dort fehlt, wird nie angesprochen.
// Dieser Test hält das fest, damit ein weiterer Weg hinaus eine ausdrückliche Entscheidung ist
// und kein Import, der mitkam.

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

  it("der einzige Weg hinaus ist lib-fints, nur über fintsAdapter.ts, in einer Datei, mit geprüftem Endpunkt", () => {
    const quelle = (datei: string) => readFileSync(join(import.meta.dirname, datei), "utf8");
    // Keine Server-Datei zieht die Bibliothek selbst.
    expect(produktiv.filter((d) => /from\s*"lib-fints"/.test(quelle(d)))).toEqual([]);
    // Den Adapter baut genau eine, und sie reicht die Prüfung des Endpunkts hinein.
    const baut = produktiv.filter((d) => /fints\/fintsAdapter"/.test(quelle(d)));
    expect(baut).toEqual(["abrufadapter.ts"]);
    expect(quelle("abrufadapter.ts")).toMatch(/endpunktFreigeben:\s*k\.endpunktFreigeben/);
    expect(quelle("abrufadapter.ts")).toMatch(/endpunktInListe\(liste, url\)/);
    // Weder der Einstieg des Adapters (Produktnummer aus `import.meta.env`) noch sein
    // Tauri-Transport kommen in den Server — auch nicht an der Prüfung vorbei.
    expect(produktiv.filter((d) => /adapters\/fints\/(index|transport)"/.test(quelle(d)))).toEqual([]);
    // Und die Produktnummer kommt nur aus der Verwaltung, nie aus der Umgebung.
    expect(produktiv.filter((d) => /import\.meta\.env|VITE_FINTS/.test(quelle(d).replace(/\/\/.*$/gm, "")))).toEqual([]);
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
