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

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const VORLAGE = readFileSync(join(import.meta.dirname, "..", "server", "compose.beispiel.yaml"), "utf8");
const HAERTUNG = join(import.meta.dirname, "..", "server", "haertung");
const SPERRE = readFileSync(join(HAERTUNG, "sperre.nft"), "utf8");
const EINRICHTEN = readFileSync(join(HAERTUNG, "einrichten.sh"), "utf8");
const AKTUALISIEREN = readFileSync(join(HAERTUNG, "moneymanager-aktualisieren"), "utf8");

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

  it("läuft unter einer eigenen UID, nicht unter der des Images", () => {
    // 1000 ist im Image `node` — und auf einem Raspberry Pi meist der eigene Benutzer. Mit ihr
    // gehörten Schlüssel und Daten jedem Prozess, der als dieser Benutzer läuft.
    const nutzer = wirksam.filter((z) => /^\s*user:/.test(z));
    expect(nutzer).toEqual(['    user: "10001:10001"']);
  });

  it("hängt im Netz, das die Sperre nach aussen trifft", () => {
    // Die Sperre (server/haertung/sperre.nft) erkennt den Container an der Brücke. Heisst sie in
    // der Vorlage anders, sperrt die Regel nichts — und niemand merkt es.
    const brueckeVorlage = /com\.docker\.network\.bridge\.name:\s*(\S+)/.exec(VORLAGE)?.[1];
    const brueckeSperre = [...SPERRE.matchAll(/iifname "([^"]+)"/g)].map((m) => m[1]);
    expect(brueckeVorlage).toBe("br-moneymanager");
    expect(brueckeSperre.length).toBeGreaterThanOrEqual(2);
    expect(new Set(brueckeSperre)).toEqual(new Set([brueckeVorlage]));
    expect(wirksam).toContain("    networks: [mm]");
  });
});

describe("Härtung des Server-Rechners (server/haertung/)", () => {
  it("die Sperre verwirft neue Verbindungen aus dem Container in beide Richtungen", () => {
    expect(SPERRE).toMatch(/hook forward priority -10;[^}]*iifname "br-moneymanager" ct state new counter drop/s);
    expect(SPERRE).toMatch(/hook input priority -10;[^}]*iifname "br-moneymanager" ct state new counter drop/s);
  });

  it("die Werkzeuge für Aktualisieren und Geräte verlangen sudo und keine Regel erlaubt sie ohne", () => {
    // Ohne Passwort könnte jeder Prozess des Benutzers ein eigenes Image einspielen oder ein
    // Gerät freigeben — die Härtung wäre damit umgangen. Darum legt das Einrichten keine
    // sudoers-Regel an.
    expect(EINRICHTEN).not.toMatch(/sudoers|NOPASSWD/);
    expect(EINRICHTEN).toMatch(/gpasswd -d "\$NUTZER" docker/);
  });

  it("die Aktualisierung prüft das Archiv, bevor sie es lädt, und sichert vorher", () => {
    const pruefen = AKTUALISIEREN.indexOf("Archiv abgelehnt");
    const sichern = AKTUALISIEREN.indexOf("-cf \"/s/$sicherung\"");
    const laden = AKTUALISIEREN.indexOf("| docker load");
    expect(pruefen).toBeGreaterThan(-1);
    expect(sichern).toBeGreaterThan(pruefen);
    expect(laden).toBeGreaterThan(sichern);
  });

  it("das Passwort-Werkzeug nimmt kein Argument, keinen Wert aus der Umgebung und hat ein Terminal", () => {
    const PASSWORT = readFileSync(join(HAERTUNG, "moneymanager-passwort"), "utf8");
    // Ohne -T: der Container braucht das Terminal, damit die Eingabe kein Echo hat.
    expect(PASSWORT).toMatch(/exec docker compose -f \/opt\/moneymanager\/compose\.yaml exec moneymanager node server\.mjs passwort-setzen$/m);
    expect(PASSWORT).not.toMatch(/exec -T|\$@|\$\*|-e |--env/);
    // Und es wird mit eingerichtet, wie die anderen beiden.
    expect(EINRICHTEN).toContain('install -m 755 "$HIER/moneymanager-passwort" /usr/local/sbin/moneymanager-passwort');
  });

  it("das Umzugswerkzeug wird mit eingerichtet und nimmt den Code nur vom Terminal", () => {
    const UMZIEHEN = readFileSync(join(HAERTUNG, "moneymanager-umziehen"), "utf8");
    expect(EINRICHTEN).toContain('install -m 755 "$HIER/moneymanager-umziehen" /usr/local/sbin/moneymanager-umziehen');
    // Der Wiederherstellungscode ist der Datenschlüssel: nie als Argument, nie aus der Umgebung,
    // nur ohne Echo vom Terminal, und die Datei mit ihm geht bei jedem Ausgang.
    expect(UMZIEHEN).toContain("stty -echo");
    expect(UMZIEHEN).toMatch(/\[ -t 0 \] \|\| fehler/);
    expect(UMZIEHEN).toMatch(/^trap aufraeumen EXIT$/m);
    expect(UMZIEHEN).not.toMatch(/MM_CODE|WIEDERHERSTELLUNGSCODE=/);
    // Die Sicherung vom Umzug fällt nicht unter die Rotation der Aktualisierungen.
    expect(AKTUALISIEREN).toContain("/vor-umzug-");
  });

  it("die Skripte sind gültige Shell", () => {
    for (const datei of [
      "einrichten.sh",
      "moneymanager-aktualisieren",
      "moneymanager-geraete",
      "moneymanager-passwort",
      "moneymanager-umziehen",
      "moneymanager-vermittler-pruefen",
    ]) {
      expect(() => execFileSync("sh", ["-n", join(HAERTUNG, datei)]), datei).not.toThrow();
    }
  });
});

describe("Der Vermittler: der einzige Weg des Containers nach draussen", () => {
  const CONF = readFileSync(join(HAERTUNG, "vermittler.conf"), "utf8");
  const PRUEFEN = readFileSync(join(HAERTUNG, "moneymanager-vermittler-pruefen"), "utf8");
  const LISTE = readFileSync(join(HAERTUNG, "vermittler-banken.txt"), "utf8");
  const CAPABILITY = JSON.parse(
    readFileSync(join(import.meta.dirname, "..", "src-tauri", "capabilities", "fints-banken.json"), "utf8"),
  ) as { permissions: { allow: { url: string }[] }[] };
  const ohneKommentar = (t: string) =>
    t
      .split("\n")
      .map((z) => z.replace(/#.*$/, "").trim())
      .filter((z) => z !== "");
  const confZeilen = ohneKommentar(CONF);
  const nftZeilen = ohneKommentar(SPERRE);

  const adresseConf = confZeilen.find((z) => z.startsWith("Listen "))?.split(/\s+/)[1];
  const portConf = confZeilen.find((z) => z.startsWith("Port "))?.split(/\s+/)[1];

  it("die Filterdatei hat genau die Hosts der Capability der Desktop-App", () => {
    // Sonst laufen App und Server auseinander: ein Host, den die App erreicht und der Server nicht,
    // ist ein Abruf, der nachts still scheitert; ein Host mehr ist ein Weg, den niemand freigegeben hat.
    const ausCapability = [
      ...new Set(CAPABILITY.permissions.flatMap((p) => p.allow.map((a) => new URL(a.url).hostname))),
    ].sort();
    expect(ausCapability.length).toBeGreaterThan(50);
    expect(ohneKommentar(LISTE)).toEqual(ausCapability);
  });

  it("die Filterdatei trägt nur Namen: keine Platzhalter, keine Adressen", () => {
    for (const h of ohneKommentar(LISTE)) {
      expect(h, h).toMatch(/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/);
      expect(h, h).not.toMatch(/^[\d.]+$/);
    }
  });

  it("die Adresse des Vermittlers ist in Compose, Sperre, Konfiguration und Prüfung dieselbe", () => {
    expect(adresseConf).toBe("172.30.99.1");
    expect(portConf).toMatch(/^\d+$/);
    const proxy = wirksam.find((z) => /^\s*HTTPS_PROXY:/.test(z));
    expect(proxy?.trim()).toBe(`HTTPS_PROXY: "http://${adresseConf}:${portConf}"`);
    expect(PRUEFEN).toContain(`VERMITTLER=${adresseConf}:${portConf}`);
    // Die Adresse gehört zur Brücke des Netzes in der Vorlage.
    expect(VORLAGE).toMatch(/subnet:\s*172\.30\.99\.0\/24/);
    expect(confZeilen).toContain("Allow 172.30.99.0/24");
  });

  it("der Container nimmt den Vermittler, und Node beachtet die Variable", () => {
    expect(wirksam.map((z) => z.trim())).toContain('NODE_USE_ENV_PROXY: "1"');
    expect(wirksam.map((z) => z.trim())).toContain('NO_PROXY: "localhost,127.0.0.1"');
  });

  it("der Container fragt keinen Namensdienst draussen", () => {
    // Ohne eigenen Eintrag fragt Dockers DNS einen IPv6-Server des Rechners aus dessen Netz an,
    // an der Sperre vorbei (server/CLAUDE.md, „Der Weg nach draussen (3e)“).
    expect(wirksam.map((z) => z.trim())).toContain('dns: ["127.0.0.1"]');
    expect(PRUEFEN).toContain('dns.promises.lookup("example.com")');
    // Die Prüfung startet einen EIGENEN Container; compose.yaml gilt für ihn nicht. Ohne denselben
    // Eintrag prüfte sie einen Container, den es im Betrieb nicht gibt (auf dem Pi so passiert).
    expect(PRUEFEN).toMatch(/^exec docker run [^\n]*--dns 127\.0\.0\.1 /m);
  });

  it("die Entwicklung kennt keinen Vermittler", () => {
    const ENTWICKLUNG = readFileSync(join(import.meta.dirname, "..", "server", "compose.entwicklung.yaml"), "utf8");
    expect(ohneKommentar(ENTWICKLUNG).join("\n")).not.toMatch(/PROXY/);
  });

  it("die Ausnahme in der Sperre nennt nur Adresse und Port des Vermittlers", () => {
    const ausnahmen = nftZeilen.filter((z) => /^iifname .*\baccept\b/.test(z));
    expect(ausnahmen).toEqual([
      `iifname "br-moneymanager" ip daddr ${adresseConf} tcp dport ${portConf} ct state new accept`,
    ]);
    // Und sie steht im input-Hook, VOR dem drop.
    const input = /hook input priority -10;([^}]*)\}/s.exec(SPERRE)?.[1] ?? "";
    expect(input.indexOf("ct state new accept")).toBeGreaterThan(-1);
    expect(input.indexOf("ct state new accept")).toBeLessThan(input.indexOf("drop"));
  });

  it("forward bleibt ohne jede Ausnahme", () => {
    const forward = /hook forward priority -10;([^}]*)\}/s.exec(SPERRE)?.[1] ?? "";
    // `policy accept` steht im Kopf der Kette und ist keine Ausnahme: gemeint ist jede Regel mit accept.
    expect(forward.replace("policy accept", "")).not.toMatch(/accept/);
    expect(forward).toMatch(/iifname "br-moneymanager" ct state new counter drop/);
  });

  it("die Konfiguration lässt nur Banken auf 443 durch und hört nur auf der Brücke", () => {
    expect(confZeilen.filter((z) => z.startsWith("ConnectPort "))).toEqual(["ConnectPort 443"]);
    expect(confZeilen).toContain("FilterDefaultDeny Yes");
    expect(confZeilen).toContain("FilterType fnmatch");
    expect(confZeilen).toContain('Filter "/etc/moneymanager/vermittler-banken.txt"');
    expect(confZeilen).toContain("DisableViaHeader Yes");
    expect(confZeilen.filter((z) => z.startsWith("Listen "))).toHaveLength(1);
    expect(confZeilen.filter((z) => z.startsWith("Allow "))).toEqual(["Allow 172.30.99.0/24"]);
  });

  it("einrichten.sh installiert, härtet und prüft den Vermittler", () => {
    expect(EINRICHTEN).toMatch(/apt-get install -y -qq tinyproxy/);
    expect(EINRICHTEN).toContain('install -m 644 "$HIER/vermittler.conf" /etc/moneymanager/vermittler.conf');
    expect(EINRICHTEN).toContain('install -m 644 "$HIER/vermittler-banken.txt" /etc/moneymanager/vermittler-banken.txt');
    expect(EINRICHTEN).toContain(
      'install -m 755 "$HIER/moneymanager-vermittler-pruefen" /usr/local/sbin/moneymanager-vermittler-pruefen',
    );
    for (const zeile of [
      "CapabilityBoundingSet=",
      "NoNewPrivileges=yes",
      "ProtectSystem=strict",
      "PrivateTmp=yes",
      "ProtectHome=yes",
      "RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX",
    ]) {
      expect(EINRICHTEN, zeile).toContain(`\n${zeile}\n`);
    }
    // Die Vorprüfung braucht Netlink (`ip`), das die Sandbox verbietet: sie läuft mit "+" ohne
    // Sandbox, der Dienst selbst bleibt ohne AF_NETLINK. Ohne "+" startete er nie.
    expect(EINRICHTEN).toContain("\nExecStartPre=+/bin/sh -c 'ip -4 -o addr show dev br-moneymanager");
    // Die Konfiguration liegt vor dem Paket: dessen Einrichtung startet den Dienst sofort.
    expect(EINRICHTEN.indexOf("vermittler.conf /etc")).toBeLessThan(EINRICHTEN.indexOf("apt-get install -y -qq tinyproxy"));
    expect(EINRICHTEN).toContain("ss -Hltn");
  });

  it("die Prüfung läuft im Netz des Containers und ohne zusätzliche Rechte", () => {
    expect(PRUEFEN).toContain('--network "$NETZ"');
    expect(PRUEFEN).toContain("--cap-drop ALL");
    expect(PRUEFEN).toContain("NETZ=moneymanager_mm");
  });
});

describe("Compose-Datei des Entwicklungsservers", () => {
  const ENTWICKLUNG = readFileSync(join(import.meta.dirname, "..", "server", "compose.entwicklung.yaml"), "utf8");
  const zeilenEntwicklung = ENTWICKLUNG.split("\n")
    .map((z) => z.replace(/#.*$/, "").trimEnd())
    .filter((z) => z.trim() !== "");

  it("trägt weder Projektname noch Volume des Betriebs", () => {
    // Zwei Welten (Wurzel-CLAUDE.md): ein Befehl für die Entwicklung darf den Bestand im Betrieb nie treffen.
    expect(zeilenEntwicklung).toContain("name: moneymanager-entwicklung");
    expect(zeilenEntwicklung).toContain("    name: moneymanager_entwicklung");
    expect(zeilenEntwicklung.some((z) => /moneymanager_daten|name: moneymanager$/.test(z))).toBe(false);
  });

  it("veröffentlicht jeden Port nur an 127.0.0.1", () => {
    const ports = zeilenEntwicklung.filter((z) => /^\s*-\s*"[\d.:]*\d+:\d+"$/.test(z));
    expect(ports.length).toBe(2);
    for (const p of ports) expect(p, p).toMatch(/"127\.0\.0\.1:\d+:\d+"$/);
  });

  it("schaltet die Probebank ein — und die Vorlage für den Betrieb nie", () => {
    // Die Probebank legt erfundene Buchungen an; sie gehört in den Entwicklungsserver und
    // nirgends sonst hin (der Server nimmt sie ohnehin nur auf einem Spielstand an).
    expect(zeilenEntwicklung).toContain('      MM_PROBEBANK: "1"');
    expect(VORLAGE).not.toMatch(/MM_PROBEBANK/);
  });

  it("der Schlüsselordner ist gitignoriert", () => {
    // `check-ignore` antwortet mit den echten Regeln, nicht mit einem Textvergleich.
    expect(() =>
      execFileSync("git", ["check-ignore", "-q", "server/.lokal/schluessel.txt"], { cwd: join(import.meta.dirname, "..") }),
    ).not.toThrow();
  });
});
