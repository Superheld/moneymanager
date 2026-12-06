# Server — die Shell ohne Fenster

Gilt für alles unter `server/`. Was überall gilt, steht in der `CLAUDE.md` des Projekts;
die Naht zur Datenbank in `src/adapters/persistence/CLAUDE.md`.

## Was der Server ist

Dieselbe App, ohne Fenster: eine zweite **Shell** neben `src-tauri/`. Sie setzt beim Start
ihre Umsetzung der Datenbank-Naht (SQLCipher über Node), fährt die Migrationen und lauscht.
Von `src/` benutzt sie die Persistenz, die Fassaden, die Version und den Spielstand — **der
Kern ist derselbe**, nur der Prozess drumherum ist ein anderer. Warum es ihn gibt (der Abruf
braucht jemanden, der immer da ist; mehrere Fenster, EIN Bestand) und warum das keinen
Umbau des Kerns verlangt, steht in der `CLAUDE.md` der Wurzel unter „Logisch getrennt".

Er ist ein **Zusatz**: die Desktop-App läuft allein wie zuvor, auch ohne ihn.

Zum Betrieb gehört ein Image (`Dockerfile.server` im Wurzelverzeichnis, Ziel: ein
Raspberry Pi, `linux/arm64`), erreichbar nur über Tailscale. Das Netz ist Stufe 4 und hier
nicht beschrieben; der Server selbst nimmt keine Rücksicht darauf, WER ihn erreicht, und
bindet ohne Anweisung nur an `127.0.0.1`.

## Was Stufe 1 kann — und was ausdrücklich noch nicht

**Kann:**

- eine verschlüsselte Datei öffnen (SQLCipher 4, Rohschlüssel — dasselbe Format wie die App),
- die Migrationen fahren, mit Fremdschlüsselprüfung danach (`migrate` aus der Persistenz,
  wortgleich zur App),
- auf Verlangen den erfundenen Spielstand in eine NEUE Datei einspielen (`MM_SPIELSTAND=1`),
- `GET /health` beantworten: App-Version, Stand des Schemas in der Datenbank und Stand,
  den dieser Code erwartet; 200, wenn beide gleich sind, sonst 503.

**Kann ausdrücklich noch nicht** — und jedes davon ist eine eigene Entscheidung, kein
vergessener Rest:

| fehlt | Stufe | warum es nicht „nebenbei" dazukommt |
|---|---|---|
| **Leitung** zu den Geräten (Endpunkte für Desktop-App und Handy) | 2 | ein halb gedachter Endpunkt wird benutzt, bevor er bewacht ist |
| **Anmeldung** | 2 | gehört zur Leitung; ohne sie darf es keine Leitung geben |
| **Bankabruf** (nachts) | 3 | öffnet den ersten Weg nach draussen (`ausgang.test.ts`); die Produktnummer trägt der Betreiber ein (nächster Abschnitt) |
| **Sicherungen** (Tagessicherung vor den Migrationen, Rotation) | 3 | die Naht trägt keine (`sicherung?` fehlt) — der Server überspringt sie ausdrücklich, statt so zu tun |
| **Passphrase-Hülle** | offen | siehe unten |
| **Neuverschlüsseln, Schlüsselwechsel, Zeitsperre** | offen | die App kann es, der Server nicht; er hat keinen Nutzer, der entsperrt |

**Die Passphrase-Hülle ist offen.** Die App wickelt den Datenschlüssel in eine Hülle aus
Passphrase (Argon2id + AEAD, `src-tauri/src/schluessel.rs`) und legt sie neben die Datenbank.
Der Server nimmt stattdessen den **Wiederherstellungscode** selbst — der IST der
Datenschlüssel, in Base32 (Einstellungen → Verschlüsselung in der App) — aus einer Datei.
Das ist für einen Server ohne Menschen daneben die einfachere und ehrlichere Form: eine
Passphrase, die beim Start jemand eintippen müsste, würde ihm sein Neustartverhalten
nehmen, und eine, die er in einer Datei findet, ist nichts anderes als der Schlüssel in
einer Datei. Ob er die Hülle trotzdem nachbaut (um dieselbe Datei neben der App zu teilen,
um den Schlüssel zu wechseln), ist offen und zu entscheiden, wenn die Datei des Servers
und die der App zusammenkommen sollen.

## Die Produktnummer trägt der Betreiber ein

Entschieden am 2026-12-06. Der Server bringt die Produktregistrierungsnummer der DK **nicht
mit** — nicht im Repo, nicht im Bündel, nicht im Image, nicht in der CI. Wer ihn betreibt,
trägt in einer Verwaltung des Servers eine Nummer ein, für die er berechtigt ist; ohne sie
ist der Abruf gesperrt, alles andere läuft. Das ist dieselbe Produktgrenze wie beim Fork
der Desktop-App (Skill `ausliefern`): wer selbst baut, hat keine Nummer und braucht eine
eigene. Die Desktop-App bleibt, wie sie ist — dort steckt die Nummer zur Bauzeit aus dem
Repository-Secret.

Wie sie gehalten wird:

- **Im verschlüsselten Bestand**, wo auch die PIN des Bankzugangs hinkommt — nicht als Datei neben
  dem Container, nicht als Umgebungsvariable. Wer die Datenbank ohne Schlüssel hat, hat
  auch die Nummer nicht.
- **Nur schreiben, nie zurücklesen.** Die Verwaltung zeigt „hinterlegt" oder „fehlt" und
  lässt sie ersetzen oder löschen; die Nummer selbst geht nach dem Eintragen nie wieder
  über die Leitung. Sie geht genau einmal hin, beim Eintragen, über Tailscale.
- **Nur nach der Anmeldung** (Stufe 2) — die Verwaltung ist ein Endpunkt wie jeder andere
  und kommt nicht vor ihr.
- **In keinem Export und keinem Protokoll.** Konfigurations- und Bestandsexport lassen sie
  aus; ein Fehler beim Abruf nennt sie nicht.

Die beiden Sperren gegen die `.env` (`envDir: false` im Bündel, die Positivliste des
Docker-Kontexts) bleiben stehen: dass der Server keine Nummer mitbringt, soll nicht davon
abhängen, ob auf dem Bau-Rechner zufällig eine liegt.

## Aufbau

| Datei | tut |
|---|---|
| `index.ts` | der Prozess: Umgebung lesen, starten, SIGTERM/SIGINT sauber beenden |
| `start.ts` | `konfigurationLesen`, `starten`: Datei öffnen, Naht setzen, Migrationen, Spielstand, lauschen |
| `datenbank.ts` | die Node-Umsetzung der Naht auf `better-sqlite3-multiple-ciphers` |
| `warteschlange.ts` | jeder Zugriff nacheinander |
| `schluessel.ts` | Wiederherstellungscode lesen, `PRAGMA key`-Wert bilden |
| `anfragen.ts` | die Anfragen (nur `/health`) |
| `bauen.mjs` | bündelt den Server zu EINER Datei (`dist/server.mjs`) |
| `vorlagen.ts`, `vorlagenErzeugen.ts`, `vorlagen/` | die festen Verschlüsselungs-Vorlagen, siehe unten |

Getestet wird mit `npm --prefix server test` (eigene Vitest-Konfiguration, echtes SQLCipher,
keine Attrappe) und `npm --prefix server run typecheck`. Das **Bündel** braucht zusätzlich das
`node_modules` der Wurzel — es bündelt `src/` mit —, die **Tests** nicht mehr als das der
Wurzel für die Werkzeuge (`vitest`, `tsc` liegen dort).

## Regeln, jeweils mit Grund

**Der Schlüssel kommt aus einer DATEI, nie aus einer Variable mit dem Wert.**
`MM_SCHLUESSELDATEI` nennt den Pfad (ein Docker-Secret liegt unter `/run/secrets/`).
Eine Umgebungsvariable stünde in `docker inspect`, in `/proc/<pid>/environ` und in jedem
Absturzbericht, der die Umgebung mitschreibt. Wer `MM_CODE` setzt, bekommt einen Abbruch statt
einer stillen Missachtung — er glaubt sonst, der Wert werde benutzt, und hat ihn schon
in die Umgebung gelegt. **Der Wert steht in keinem Log und in keiner Fehlermeldung**; die
Tests lesen das Protokoll und die Meldungen nach. Im Speicher gilt, was sich in JavaScript
erreichen lässt: die Bytes werden nach dem Öffnen überschrieben, der Hex-Text für das Pragma
nicht (Zeichenketten lassen sich nicht überschreiben).

**Rohschlüssel, nicht Passphrase-Ableitung.** Der Wert ist `"x'…'"` mit 64 Hexzeichen, wie
`Datenschluessel::als_pragma` in Rust. SQLCipher leitet dann nichts ab; hinge es an der
eigenen Ableitung, passte der Wiederherstellungscode der App nicht mehr zu dem, was die
Datei verschlüsselt.

**Eine Verbindung, und die Warteschlange ist Pflicht.** SQLite hat einen Schreiber, und
eine Transaktion ist dort ein Zustand der Verbindung, kein Aufruf: zwischen `BEGIN` und
`COMMIT` gehört alles, was auf ihr läuft, zu ihr. Sobald sie über mehrere `await`s geht
(`migrate` tut es), kann Node dazwischen eine fremde Anfrage bedienen — ihr `ROLLBACK` risse
die Zeile der anderen mit. In Rust gab es das nie, weil jede Transaktion ihre eigene
Verbindung aus dem Pool hält; hier ersetzt die Reihenfolge, was dort die Verbindungen
leisten. `schemasitzung` hält die Warteschlange für die Dauer ihrer ganzen Arbeit,
`transaktion` ist ein einziger Block. `datenbank.test.ts` startet zwei Sitzungen gleichzeitig
und zeigt, dass sich nichts vermischt — **und dass es ohne Warteschlange tatsächlich
passiert**; ein Test, der auch ohne sie grün wäre, bewiese nichts.

**Dieselben Werte wie über Tauri.** Platzhalter `$n` (auch mehrfach), Bool → 0/1,
`undefined` → NULL, ein BLOB kommt als Zahlenliste zurück, und Ganzzahlen bleiben
Ganzzahlen: better-sqlite3 bindet eine JS-Zahl nur dann als INTEGER, wenn sie in 32 Bit passt,
sonst als Fliesskomma. Ein Cent-Betrag jenseits von 21 Millionen Euro ginge so als REAL in
die Datenbank — deshalb gehen grössere ganze Zahlen als `BigInt`. Das ist keine Feinheit,
sondern Geld.

**Das native Modul wird nie übersetzt.** `better-sqlite3-multiple-ciphers` bringt eine
`binding.gyp` mit; ohne Vorkehrung ruft npm ≤ 11 dann ungefragt `node-gyp rebuild` auf. Es
steht deshalb in `server/package.json` unter `allowScripts` auf `false` (**verweigert**, und
das Skript `scripts/install-skripte-pruefen.mjs server` prüft in der CI, dass jedes
Install-Skript so oder so entschieden ist), im Image zusätzlich `--ignore-scripts`. Was
läuft, sind die vorgebauten Dateien im Paket (`prebuilds/`); das Image behält nur
`linux-arm64`. Die Version ist **exakt gepinnt** (kein `^`), weil mit dem Modul die
SQLite- und die Chiffre-Fassung mitwandern — ein Update soll eine Entscheidung sein,
die die Vorlagen unten prüfen.

**Die Chiffre-Bibliotheken müssen dieselbe Datei lesen.** Die App schreibt mit SQLCipher
(sqlx), der Server mit SQLite3 Multiple Ciphers (Chiffre `sqlcipher`, `legacy=4`). Beide
„sollen" SQLCipher 4 sprechen — eine Zusage der Bibliotheken, die bei einem Update brechen
kann, ohne dass eine Seite allein es merkt. `server/vorlagen/` trägt deshalb zwei feste
Dateien mit erfundenem Inhalt und einem offensichtlichen Testschlüssel (die Bytes 0x00 bis
0x1f), je von einer Seite geschrieben; `server/vorlagen.test.ts` und `src-tauri/src/vorlagen.rs`
lesen BEIDE. Die Endung ist `.sqlcipher`, weil `.db` von `.gitignore` und Muster-Guard
abgewiesen wird — mit Grund, und eine Ausnahme dafür hiesse, den Schutz für alle übrigen
aufzuweichen. Neu erzeugen, nur auf Anweisung, im Wurzelverzeichnis:

```bash
cargo test --manifest-path src-tauri/Cargo.toml --lib vorlagen::erzeugen -- --ignored
npx vite-node server/vorlagenErzeugen.ts
```

Beide Dateien ändern sich dabei (SQLCipher schreibt ein neues Salz), der Inhalt nicht. Ein
roter Vorlagentest nach einem Update heisst: eine der Bibliotheken hat ihre Voreinstellung
geändert. **Nicht die Vorlage neu erzeugen, bis man weiss welche** — sonst prüft jede Seite
wieder nur ihre eigene Datei.

**Der Server hat keinen Weg nach draussen.** `ausgang.test.ts` hält fest: kein `fetch`, kein
`node:https`/`net`/`tls`/`dgram`/`dns`/`child_process`, von `node:http` nur der Server. Er
lauscht und spricht nicht. Der erste Weg hinaus (der Bankabruf, Stufe 3) ist eine
ausdrückliche Entscheidung und öffnet den Test für genau diesen Weg.

**`src/` kennt `server/` nicht, und `server/` zieht aus `src/` nur, was dort steht:**
Persistenz, Fassaden (`application/index`, `application/ports`, `core/index`),
`adapters/dienste`, `version` und den Spielstand. Keine Oberfläche, keine Interna einzelner
Bereiche. `src/architektur.test.ts` („Der Server") prüft beides; der Test löst die Importe
selbst auf, weil der Schichtenprüfer alles ausserhalb von `src/` übergeht und einen Import
von `server/` nie sähe.

**Bündeln ohne `.env` und ohne `public/`.** Vite setzt jede `VITE_…`-Variable aus einer
`.env`, die es findet, dort ein, wo sie im Quelltext vorkommt — auch die FinTS-Produktnummer.
`bauen.mjs` schaltet das Laden ab (`envDir: false`); der Server braucht keine, und eine
Datei, die auf dem Bau-Rechner zufällig daliegt, gehört nicht ins Bündel.

## Das Image

`Dockerfile.server`, mehrstufig, aus dem Wurzelverzeichnis zu bauen:

```bash
docker build --platform linux/arm64 -f Dockerfile.server -t moneymanager-server .
docker run --rm --read-only --init -p 127.0.0.1:3000:3000 \
  -v moneymanager-daten:/daten \
  -v "$PWD/schluessel.txt:/run/secrets/mm_schluessel:ro" \
  moneymanager-server
```

- **Nicht als root** (`USER node`), und **`--read-only` geht**: geschrieben wird nur in
  `/daten` (ein Volume). `-wal` und `-shm` entstehen dort neben der Datenbank. Gemessen: Start
  mit Migrationen und Spielstand läuft ohne beschreibbares `/tmp`; legt SQLite bei einer
  grossen Abfrage doch eine temporäre Datei an, braucht der Container `--tmpfs /tmp`. Die Dateien entstehen mit
  `umask 0077`, wie in der App.
- **Der Port gehört auf `127.0.0.1` des Hosts.** Das Image lauscht an `0.0.0.0`, weil
  es im Container nicht anders erreichbar wäre; wer ihn nach aussen veröffentlicht, hat
  den Server im Netz stehen. Tailscale läuft davor, nicht der Port nach draussen.
- **Der Kontext ist eine Positivliste.** `.dockerignore` schliesst alles aus und öffnet nur,
  was der Bau braucht; `.env` (trägt die FinTS-Produktnummer der DK) und `.privacy-terms`
  stehen zusätzlich ausdrücklich darin, **hinter** allen Öffnungen, weil die letzte passende Zeile
  gilt. `src/serverimage.test.ts` hält das fest — die beiden Dateien sind gitignoriert und
  fehlen deshalb in der CI, der Fehler zeigte sich nur auf der Maschine, auf der sie liegen.
  Der Server bringt die Produktnummer nicht mit; der Betreiber trägt sie ein (oben).
- **Die Basis hängt an einem Digest**, nicht an einem Tag; Auffrischen steht im Kopf des
  Dockerfiles. Dependabot sieht sie nicht, das ist eine Wiedervorlage beim Heben von Node.
- **`HEALTHCHECK`** fragt `/health` vom Container aus gegen sich selbst. 503 (Schema hinter
  dem Stand dieses Codes, Datenbank unerreichbar) gilt als nicht gesund.
- **Nur linux/arm64 ist geprüft** (der Pi). Ein Bau für `amd64` bräuchte `linux-x64.node`
  im Prebuilds-Filter des Dockerfiles; ohne Anpassung scheitert er mit Absicht (`test -f`).

## Umgebung

| Variable | Bedeutung | Voreinstellung |
|---|---|---|
| `MM_SCHLUESSELDATEI` | Pfad der Datei mit dem Wiederherstellungscode | **Pflicht** (im Image `/run/secrets/mm_schluessel`) |
| `MM_DATEI` | Datenbankdatei | `./daten/moneymanager-server.db` (im Image `/daten/…`) |
| `MM_SPIELSTAND=1` | erfundenen Spielstand einspielen; **nur in eine neue Datei**, sonst Abbruch | aus |
| `MM_PORT`, `MM_HOST` | wo er lauscht | `3000`, `127.0.0.1` (im Image `0.0.0.0`) |

## Offen für die nächsten Stufen

- Die **Leitung**: welche Endpunkte, in welcher Form die Aufrufe der Desktop-App und des
  Handys ankommen (die Naht ist die Grenze nach unten; nach oben gibt es noch nichts).
  `/health` ist die einzige Anfrage und trägt keine Zahlen aus dem Bestand.
- **Anmeldung** — vor dem ersten Endpunkt, der Daten liefert.
- **Eine Datei für App und Server** und was dazu gehört (die Passphrase-Hülle, siehe oben).
- **Sicherungen** auf dem Server (heute überspringt er sie, weil die Naht keine trägt).
- Die Basis des Images an Dependabot oder eine andere Wiedervorlage hängen.
