#!/usr/bin/env node
// Der Moneymanager-Server für die ENTWICKLUNG, in Docker auf diesem Rechner.
//
//   npm run server:lokal   Image bauen, Server starten (wiederholbar; der Bestand bleibt)
//   npm run server:neu     Container und Entwicklungs-Volume weg, frisch mit Spielstand starten
//   npm run server:aus     anhalten (der Bestand bleibt)
//
// WOZU ES DAS GIBT. Entwicklung und Betrieb sind zwei Welten (Wurzel-CLAUDE.md, „Zwei
// Datenbestände"): `npm run tauri dev` und Claude Code arbeiten gegen DIESEN Server mit dem
// erfundenen Spielstand, der echte Bestand liegt auf dem Server im Betrieb. Die Grenze hält
// mechanisch — die Entwicklungs-App erreicht den Betrieb nicht (`adresseTesten`, `devCsp`) —,
// und dieses Skript sorgt dafür, dass der Server auf der anderen Seite immer bereitsteht.
//
// Der Spielstand wird nur beim ANLEGEN eingespielt. Der Server bricht bei MM_SPIELSTAND=1 und
// bestehender Datei ab (mit Absicht: er soll nie einen Bestand überschreiben); darum
// entscheidet das Skript, ob die Datei schon da ist, und setzt die Variable nur dann.

import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = fileURLToPath(new URL("..", import.meta.url));
const COMPOSE = join(WURZEL, "server", "compose.entwicklung.yaml");
const LOKAL = join(WURZEL, "server", ".lokal");
const SCHLUESSEL = join(LOKAL, "schluessel.txt");

// Dieselben Namen wie in der Compose-Datei. NIE die des Betriebs (`moneymanager_daten`).
const IMAGE = "moneymanager-server:entwicklung";
const VOLUME = "moneymanager_entwicklung";
const DATEI = "/daten/moneymanager-server.db";
const PORT = 3000;
const MCP_PORT = 3001;

const befehl = process.argv[2] ?? "start";

function ausfuehren(programm, argumente, optionen = {}) {
  return spawnSync(programm, argumente, { cwd: WURZEL, stdio: "inherit", ...optionen });
}

function compose(argumente, umgebung = {}) {
  const lauf = ausfuehren("docker", ["compose", "-f", COMPOSE, ...argumente], {
    env: { ...process.env, ...umgebung },
  });
  if (lauf.status !== 0) abbrechen(`docker compose ${argumente[0]} ist fehlgeschlagen.`);
}

function abbrechen(text) {
  console.error(`\n${text}`);
  process.exit(1);
}

// Base32 nach RFC 4648, ohne Füllzeichen, in Vierergruppen mit Strich: so liest
// `server/schluessel.ts` den Wiederherstellungscode der App.
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function wiederherstellungscode(bytes) {
  let puffer = 0;
  let bits = 0;
  let roh = "";
  for (const b of bytes) {
    puffer = (puffer << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      roh += ALPHABET[(puffer >> bits) & 31];
    }
    puffer &= (1 << bits) - 1;
  }
  if (bits > 0) roh += ALPHABET[(puffer << (5 - bits)) & 31];
  return roh.match(/.{1,4}/g).join("-");
}

function dockerPruefen() {
  const lauf = spawnSync("docker", ["info"], { stdio: "ignore" });
  if (lauf.error || lauf.status !== 0) {
    abbrechen("Docker läuft nicht (oder ist nicht installiert). Docker Desktop starten und noch einmal versuchen.");
  }
}

/**
 * Legt den Schlüssel beim ersten Lauf an und lässt ihn danach stehen: er gehört zur Datei im
 * Volume, und ein neuer Schlüssel machte sie unlesbar. Er schützt nur den erfundenen
 * Spielstand, steht aber trotzdem nicht im Repo (`.gitignore`, `.dockerignore`).
 *
 * Rechte 600, und der Container liest ihn trotz fremder UID ohne Trick: Docker Desktop
 * (virtiofs) reicht Bind-Mounts mit dem Besitzer des Containerprozesses durch, nicht mit dem
 * des Hosts. Das ist gemessen (siehe Bericht zum Branch) und nicht angenommen; ein Docker
 * auf Linux verhielte sich anders — dort gälte der Mechanismus der Vorlage
 * (`haertung/einrichten.sh`).
 */
function schluesselAnlegen() {
  if (existsSync(SCHLUESSEL)) return false;
  mkdirSync(LOKAL, { recursive: true, mode: 0o700 });
  writeFileSync(SCHLUESSEL, wiederherstellungscode(randomBytes(32)) + "\n", { mode: 0o600 });
  chmodSync(SCHLUESSEL, 0o600);
  return true;
}

function imageBauen() {
  // Das Image trägt nur den Prebuild für linux-arm64 (`Dockerfile.server`); auf Apple Silicon ist
  // das nativ, auf einem Intel-Rechner läuft es unter Emulation.
  const lauf = ausfuehren("docker", ["build", "--platform", "linux/arm64", "-f", "Dockerfile.server", "-t", IMAGE, "."]);
  if (lauf.status !== 0) abbrechen("Das Image liess sich nicht bauen.");
}

/** Legt das Volume an, falls es fehlt (idempotent): Compose führt es als `external`. */
function volumeAnlegen() {
  spawnSync("docker", ["volume", "create", VOLUME], { stdio: "ignore" });
}

/** Liegt im Volume schon eine Datenbank? Ein leeres oder fehlendes Volume heisst: nein. */
function bestandVorhanden() {
  const lauf = spawnSync(
    "docker",
    ["run", "--rm", "--entrypoint", "test", "-v", `${VOLUME}:/daten`, IMAGE, "-f", DATEI],
    { stdio: "ignore" },
  );
  return lauf.status === 0;
}

function volumeLoeschen() {
  spawnSync("docker", ["volume", "rm", "-f", VOLUME], { stdio: "ignore" });
}

function hinweise(neuerSpielstand) {
  console.log(`
Der Entwicklungsserver läuft${neuerSpielstand ? " (Spielstand neu eingespielt)" : " (Bestand unverändert)"}.

  Adresse    http://127.0.0.1:${PORT}   (in der Karte „Server“ der Entwicklungs-App eintragen)
  Gesundheit http://127.0.0.1:${PORT}/health
  MCP        http://127.0.0.1:${MCP_PORT}/mcp   (nur für einen Agenten auf diesem Rechner)

Einen Agenten anlegen (das Token steht danach genau einmal auf der letzten Zeile):
  docker compose -f server/compose.entwicklung.yaml exec moneymanager node server.mjs geraete agent-anlegen "Entwicklung" --rechte lesen

Ein Gerät freigeben (Code aus der Karte „Server“); mit --verwalter darf es danach in der App Zugänge verwalten:
  docker compose -f server/compose.entwicklung.yaml exec moneymanager node server.mjs geraete freigeben <code> [--verwalter]

Das Server-Passwort für heikle Aktionen der Verwaltung (Verwalter ernennen, Agent anlegen) setzen — mit Terminal, ohne Echo:
  docker compose -f server/compose.entwicklung.yaml exec moneymanager node server.mjs passwort-setzen

Den Bankabruf ausprobieren (Probebank, erfunden — es geht nichts an eine echte Bank):
  In der Entwicklungs-App (mit dem Server verbunden) oder im Fenster: Konten verwalten → Konto anlegen → online.
  Bank von Hand eintragen:  Adresse https://probebank.invalid/fints · Bankleitzahl 99999900 · Benutzer beliebig · PIN beliebig
  („Verbinden“ fragt einmal decoupled — die Freigabe kommt nach einigen Sekunden von selbst — und der Abruf danach
  einmal per TAN: die Probe-TAN 123456 steht in der Frage; mit einer falschen schlägt er fehl.)
  Eine PIN für den Zugang am Server hinterlegen (statt sie bei jedem Abruf zu tippen) geht in „Server verwalten“.

Zurücksetzen: npm run server:neu    Anhalten: npm run server:aus`);
}

async function gesundheitPruefen() {
  for (let versuch = 0; versuch < 20; versuch++) {
    try {
      const antwort = await fetch(`http://127.0.0.1:${PORT}/health`);
      if (antwort.ok) return;
    } catch {
      // noch nicht da
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  abbrechen(`/health antwortet nicht mit 200. Protokoll: docker compose -f server/compose.entwicklung.yaml logs`);
}

async function starten({ zuruecksetzen }) {
  dockerPruefen();
  if (zuruecksetzen) {
    // Erst die Container weg, dann das Volume: ein Volume in Benutzung lässt sich nicht löschen.
    compose(["down"]);
    volumeLoeschen();
  }
  if (schluesselAnlegen()) console.log(`Schlüssel angelegt: ${SCHLUESSEL.replace(WURZEL, "")}`);
  imageBauen();
  volumeAnlegen();
  const neu = !bestandVorhanden();
  compose(["up", "-d", "--force-recreate"], { MM_SPIELSTAND: neu ? "1" : "0" });
  await gesundheitPruefen();
  hinweise(neu);
}

switch (befehl) {
  case "start":
    await starten({ zuruecksetzen: false });
    break;
  case "neu":
    await starten({ zuruecksetzen: true });
    break;
  case "aus":
    dockerPruefen();
    compose(["stop"]);
    break;
  default:
    abbrechen(`Unbekannter Befehl „${befehl}“. Erlaubt: start, neu, aus.`);
}
