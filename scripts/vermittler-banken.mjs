// Erzeugt die Filterdatei des Vermittlers (server/haertung/vermittler-banken.txt) aus der
// Capability der Desktop-App (src-tauri/capabilities/fints-banken.json).
//
// WARUM AUS DER CAPABILITY UND NICHT AUS DER BANKENLISTE: Die Capability ist schon die Liste
// der Hosts, die ein Bankabruf erreichen darf, und sie ist im Repo. Der Server darf genau
// dieselben und keine anderen — zwei Listen, die sich unterschiedlich ändern könnten, wären
// zwei Wahrheiten. `src/servervorlage.test.ts` prüft die Gleichheit beider Dateien.
//
// Aufgerufen wird es von `npm run bankenliste` (nach der Capability) und einzeln mit
// `npm run vermittler:banken`.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const wurzel = join(dirname(fileURLToPath(import.meta.url)), "..");
const QUELLE = join(wurzel, "src-tauri", "capabilities", "fints-banken.json");
const ZIEL = join(wurzel, "server", "haertung", "vermittler-banken.txt");

const capability = JSON.parse(readFileSync(QUELLE, "utf8"));
const urls = capability.permissions.flatMap((p) => p.allow.map((a) => a.url));

const hosts = [
  ...new Set(
    urls.map((u) => {
      const url = new URL(u);
      // Der Vermittler lässt nur Port 443 durch (`ConnectPort`) und vergleicht nur den Namen.
      // Ein Endpunkt mit anderem Port oder ohne TLS passte nicht in diese Regel: laut abbrechen,
      // statt die Datei still zu kürzen oder den Port zu übergehen.
      if (url.protocol !== "https:" || url.port !== "") {
        throw new Error(`Endpunkt ohne https auf Port 443 passt nicht zum Vermittler: ${u}`);
      }
      // Der Filter vergleicht mit fnmatch: ein Platzhalterzeichen im Namen wäre ein Muster.
      if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(url.hostname)) {
        throw new Error(`Hostname mit unerwarteten Zeichen: ${url.hostname}`);
      }
      return url.hostname;
    }),
  ),
].sort();

const kopf = [
  "# Die Banken, zu denen der Vermittler eine Verbindung durchreicht — und sonst zu keinem Host.",
  "# ERZEUGT aus src-tauri/capabilities/fints-banken.json (scripts/vermittler-banken.mjs,",
  "# `npm run bankenliste`) — nicht von Hand pflegen. Ein Name je Zeile, ohne Platzhalter",
  "# (vermittler.conf: FilterType fnmatch, FilterDefaultDeny Yes).",
];
writeFileSync(ZIEL, [...kopf, ...hosts, ""].join("\n"));
console.log(`${hosts.length} Hosts → ${ZIEL}`);
