#!/usr/bin/env bash
# Die Probe für server/haertung/moneymanager-umziehen: lokal, in Docker, mit einer erfundenen
# Datei — nie mit einem echten Bestand.
#
#   scripts/umzug-probe.sh            (im Wurzelverzeichnis; Docker muss laufen)
#
# Was sie tut: ein Image aus diesem Stand bauen, eine Probe-Ablage mit eigener compose.yaml
# anlegen (eigener Projektname, eigenes Volume, Port 127.0.0.1:3097, ohne das Netz `mm`), den
# Server zuerst mit dem Spielstand starten (wie auf dem Pi heute), dann als „Desktop-Datei“ die
# von RUST geschriebene Vorlage umziehen und die Fehlerfälle prüfen. Dann räumt sie alles ab.
# Die laufenden Container und ihre Ports (auch 3000/3001) bleiben unberührt.
#
# Die Vorlage hat nicht das App-Schema (eine Tabelle `vorlage`, kein `_migration`): der Server
# fährt auf ihr die ganze Migrationskette, das ist der Fall, den der Probelauf des Werkzeugs
# beweisen soll.
#
# Der Code geht über ein Pseudo-Terminal hinein (Python `pty`): so läuft das Werkzeug genau
# den Weg des Betriebs (stty -echo, Eingabe vom Terminal), ohne einen Weg nur für die Probe.
set -eu

WURZEL="$(cd "$(dirname "$0")/.." && pwd)"
WERKZEUG="$WURZEL/server/haertung/moneymanager-umziehen"
VORLAGE="$WURZEL/server/vorlagen/von-rust.sqlcipher"
# Der Code zu den Bytes 0x00..0x1f (server/vorlagen.ts, TESTCODE): der Testschlüssel der Vorlage.
TESTCODE="AAAQ-EAYE-AUDA-OCAJ-BIFQ-YDIO-B4IB-CEQT-CQKR-MFYY-DENB-WHA5-DYPQ"
FALSCH="BAAQ-EAYE-AUDA-OCAJ-BIFQ-YDIO-B4IB-CEQT-CQKR-MFYY-DENB-WHA5-DYPQ"
BILD="moneymanager-server:umzug-probe"
PROJEKT=moneymanager-umzugprobe
VOLUME=mm_umzugprobe_daten
PORT=3097
P="$(mktemp -d "${TMPDIR:-/tmp}/mm-umzug-probe.XXXXXX")"
ORT="$P/ort"
fehlgeschlagen=0

ok() { echo "  OK   $*"; }
schlecht() { echo "  FEHLT $*"; fehlgeschlagen=$((fehlgeschlagen + 1)); }
pruefen() { # pruefen "Beschreibung" befehl...
  beschr="$1"; shift
  if "$@" >/dev/null 2>&1; then ok "$beschr"; else schlecht "$beschr"; fi
}
im_volume() { docker run --rm --network none --user 0 --entrypoint sh -v "$VOLUME:/daten:ro" "$BILD" -c "$1"; }

aufraeumen() {
  set +e
  docker compose -f "$ORT/compose.yaml" down >/dev/null 2>&1
  docker volume rm -f "$VOLUME" >/dev/null 2>&1
  docker rm -f $(docker ps -aq --filter name=mm-umzug-probe-) >/dev/null 2>&1
  docker volume rm -f $(docker volume ls -q --filter name=mm-umzug-) >/dev/null 2>&1
  # Der Besitzer der Dateien im Ort kann 10001 sein (Bind-Mounts), darum über einen Helfer.
  docker run --rm --user 0 --entrypoint sh -v "$P:/p" "$BILD" -c 'rm -rf /p/* /p/.[!.]*' >/dev/null 2>&1
  rm -rf "$P"
}
trap aufraeumen EXIT

# Treibt das Werkzeug in einem Pseudo-Terminal: $1 = Code, $2 = Antwort auf die Bestätigung
# (leer: nicht antworten), Rest = Argumente des Werkzeugs. Schreibt die Terminalausgabe nach
# $P/ausgabe und gibt den Exit-Code des Werkzeugs zurück.
treiben() {
  code="$1"; bestaetigung="$2"; shift 2
  MM_ORT="$ORT" MM_VOLUME="$VOLUME" python3 -I - "$code" "$bestaetigung" "$P/ausgabe" "$WERKZEUG" "$@" <<'PY'
import os, pty, select, sys, time
code, bestaetigung, ausgabe, werkzeug, *args = sys.argv[1:]
pid, fd = pty.fork()
if pid == 0:
    os.execvp("sh", ["sh", werkzeug, *args])
roh = b""
gesendet_code = gesendet_best = False
ende = time.time() + 900
while time.time() < ende:
    r, _, _ = select.select([fd], [], [], 1)
    if r:
        try:
            teil = os.read(fd, 4096)
        except OSError:
            break
        if not teil:
            break
        roh += teil
    text = roh.decode("utf-8", "replace")
    if not gesendet_code and "Code (wird nicht angezeigt):" in text:
        time.sleep(0.3)
        os.write(fd, (code + "\n").encode())
        gesendet_code = True
    if bestaetigung and not gesendet_best and "tippen:" in text:
        time.sleep(0.3)
        os.write(fd, (bestaetigung + "\n").encode())
        gesendet_best = True
_, status = os.waitpid(pid, 0)
open(ausgabe, "wb").write(roh)
sys.exit(os.waitstatus_to_exitcode(status))
PY
}

health() { curl -s --max-time 5 "http://127.0.0.1:$PORT/health"; }
warten() {
  i=0
  while [ $i -lt 60 ]; do
    j="$(health || true)"
    m="$(printf '%s' "$j" | sed -n 's/.*"migration":\([0-9]*\).*/\1/p')"
    e="$(printf '%s' "$j" | sed -n 's/.*"erwartet":\([0-9]*\).*/\1/p')"
    [ -n "$m" ] && [ "$m" = "$e" ] && return 0
    i=$((i + 1)); sleep 2
  done
  return 1
}

echo "== 1. Image bauen"
docker build --platform linux/arm64 -q -f "$WURZEL/Dockerfile.server" -t "$BILD" "$WURZEL" >/dev/null

echo "== 2. Probe-Ablage und Start mit dem Spielstand"
mkdir -p "$ORT/geheim" "$ORT/eingang" "$ORT/sicherungen"
# Der Schlüssel des Spielstands: zufällig, wie `head -c 32 /dev/urandom | base32 -w0` auf dem Pi.
python3 -I -c 'import base64,os,sys; sys.stdout.write(base64.b32encode(os.urandom(32)).decode().rstrip("="))' > "$ORT/geheim/mm_schluessel"
chmod 700 "$ORT/geheim"; chmod 444 "$ORT/geheim/mm_schluessel"
cp "$ORT/geheim/mm_schluessel" "$P/schluessel-alt"
cat > "$ORT/compose.yaml" <<YAML
name: $PROJEKT
services:
  moneymanager:
    image: $BILD
    init: true
    user: "10001:10001"
    read_only: true
    tmpfs: [/tmp]
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    ports: ["127.0.0.1:$PORT:3000"]
    environment:
      MM_SPIELSTAND: "1"
    volumes:
      - daten:/daten
      - ./geheim/mm_schluessel:/run/secrets/mm_schluessel:ro
    restart: "no"
volumes:
  daten:
    name: $VOLUME
YAML
docker volume create "$VOLUME" >/dev/null
docker run --rm --network none --user 0 --entrypoint sh -v "$VOLUME:/daten" "$BILD" -c 'chown 10001:10001 /daten && chmod 700 /daten && touch /daten/.platz'
# `.platz`: Docker kopiert beim Einhängen in ein LEERES Volume Besitzer und Rechte des Ordners
# aus dem Image darüber (node, 755) — ein leeres Volume behielte das chown nicht.
docker compose -f "$ORT/compose.yaml" up -d >/dev/null 2>&1
warten && ok "Spielstand läuft und ist gesund" || { schlecht "Spielstand startet nicht"; docker compose -f "$ORT/compose.yaml" logs --no-log-prefix --tail 15 >&2; exit 1; }
# MM_SPIELSTAND wieder heraus, wie es die README verlangt.
sed -i.bak '/environment:/,/MM_SPIELSTAND/d' "$ORT/compose.yaml"; rm -f "$ORT/compose.yaml.bak"
grep -q MM_SPIELSTAND "$ORT/compose.yaml" && { schlecht "MM_SPIELSTAND steht noch in der Compose-Datei"; exit 1; }
docker compose -f "$ORT/compose.yaml" up -d >/dev/null 2>&1
warten && ok "Neustart ohne MM_SPIELSTAND gesund (bestehende Datei)" || schlecht "Neustart ohne MM_SPIELSTAND"

# Zustand des Volumes, um „nichts verändert“ zu beweisen.
zustand() {
  im_volume 'cd /daten && ls -la --time-style=+ | tail -n +2 | awk "{print \$1,\$3,\$5,\$7}"; sha256sum moneymanager-server.db' ; sha256sum < "$ORT/geheim/mm_schluessel"; ls "$ORT/sicherungen"
}
VORHER="$(zustand)"

echo "== 3. Fehlerfälle (vor dem eigentlichen Umzug)"
cp "$VORLAGE" "$ORT/eingang/desktop.db"

# a) falscher Code
if treiben "$FALSCH" "" "$ORT/eingang/desktop.db"; then schlecht "falscher Code: Abbruch erwartet"; else ok "falscher Code: Abbruch (Exit ≠ 0)"; fi
pruefen "falscher Code: Meldung nennt den Probelauf" grep -q "Probelauf ist gescheitert" "$P/ausgabe"
pruefen "falscher Code erscheint nicht in der Ausgabe" bash -c "! grep -q 'BAAQ' '$P/ausgabe'"
[ "$(zustand)" = "$VORHER" ] && ok "falscher Code: Volume, Schlüssel, Sicherungen unverändert" || schlecht "falscher Code: etwas hat sich verändert"
pruefen "falscher Code: der alte Server läuft weiter" bash -c "$(declare -f health) ; PORT=$PORT; health | grep -q '\"ok\":true'"
pruefen "falscher Code: Wegwerf-Container und -Volumes sind weg" bash -c "[ -z \"\$(docker ps -aq --filter name=mm-umzug-probe-)\$(docker volume ls -q --filter name=mm-umzug-)\" ]"
pruefen "falscher Code: Eingang unangetastet" test -f "$ORT/eingang/desktop.db"

# b) unverschlüsselte Datei
python3 -I -c 'import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); c.execute("create table t(x)"); c.commit()' "$P/klar.db"
cp "$P/klar.db" "$ORT/eingang/klar.db"
if treiben "$TESTCODE" "" "$ORT/eingang/klar.db"; then schlecht "unverschlüsselt: Abbruch erwartet"; else ok "unverschlüsselte Datei: Abbruch"; fi
pruefen "unverschlüsselt: Meldung" grep -q "NICHT verschlüsselt" "$P/ausgabe"
pruefen "unverschlüsselt: es wurde nicht nach dem Code gefragt" bash -c "! grep -q 'Code (wird nicht' '$P/ausgabe'"
rm -f "$ORT/eingang/klar.db"

# c) -wal daneben
printf 'x' > "$ORT/eingang/desktop.db-wal"
if treiben "$TESTCODE" "" "$ORT/eingang/desktop.db"; then schlecht "-wal: Abbruch erwartet"; else ok "-wal mit Inhalt: Abbruch"; fi
pruefen "-wal: Meldung" grep -q "App beenden" "$P/ausgabe"
rm -f "$ORT/eingang/desktop.db-wal"

# d) Link statt Datei
ln -s "$ORT/geheim/mm_schluessel" "$ORT/eingang/link.db"
if treiben "$TESTCODE" "" "$ORT/eingang/link.db"; then schlecht "Link: Abbruch erwartet"; else ok "Link statt Datei: Abbruch"; fi
rm -f "$ORT/eingang/link.db"

# e) MM_SPIELSTAND in der Compose-Datei
cp "$ORT/compose.yaml" "$P/compose.sauber"
printf '    environment:\n      MM_SPIELSTAND: "1"\n' >> "$ORT/compose.yaml"
if treiben "$TESTCODE" "" "$ORT/eingang/desktop.db"; then schlecht "MM_SPIELSTAND: Abbruch erwartet"; else ok "MM_SPIELSTAND in der Compose-Datei: Abbruch"; fi
pruefen "MM_SPIELSTAND: Meldung" grep -q "MM_SPIELSTAND" "$P/ausgabe"
cp "$P/compose.sauber" "$ORT/compose.yaml"
[ "$(zustand)" = "$VORHER" ] && ok "alle Fehlerfälle: nichts verändert" || schlecht "ein Fehlerfall hat etwas verändert"

# f) Bestätigung verweigert: der Probelauf lief, am Bestand ändert sich nichts
if treiben "$TESTCODE" "nein" "$ORT/eingang/desktop.db"; then schlecht "ohne Bestätigung: Abbruch erwartet"; else ok "ohne Bestätigung: Abbruch nach dem Probelauf"; fi
[ "$(zustand)" = "$VORHER" ] && ok "ohne Bestätigung: nichts verändert" || schlecht "ohne Bestätigung hat sich etwas verändert"
pruefen "ohne Bestätigung: der alte Server läuft" bash -c "$(declare -f health) ; PORT=$PORT; health | grep -q '\"ok\":true'"

echo "== 4. Der Umzug"
if treiben "$TESTCODE" "umziehen" "$ORT/eingang/desktop.db"; then ok "Werkzeug endet mit Exit 0"; else schlecht "Werkzeug endet mit Fehler"; sed 's/^/    | /' "$P/ausgabe"; fi
warten && ok "Server nach dem Umzug gesund, migration == erwartet" || schlecht "Server nach dem Umzug nicht gesund"
pruefen "Eingang: Originaldatei gelöscht" bash -c "[ ! -e '$ORT/eingang/desktop.db' ]"
pruefen "Sicherung: tar liegt in sicherungen/" bash -c "ls '$ORT/sicherungen'/vor-umzug-*.tar"
pruefen "Sicherung: der alte Schlüssel liegt daneben, unverändert" bash -c "cmp -s '$P/schluessel-alt' '$ORT'/sicherungen/vor-umzug-*.schluessel"
pruefen "Sicherung: tar trägt die Datenbank des Spielstands samt sicherungen/" bash -c "tar -tf '$ORT'/sicherungen/vor-umzug-*.tar | grep -q 'moneymanager-server.db' && tar -tf '$ORT'/sicherungen/vor-umzug-*.tar | grep -q 'sicherungen/'"
pruefen "Schlüssel: geheim/mm_schluessel ist jetzt der Code der Vorlage (normalisiert)" bash -c "[ \"\$(cat '$ORT/geheim/mm_schluessel')\" = '$(printf '%s' "$TESTCODE" | tr -d -)' ]"
pruefen "Volume: Datenbank da, Besitzer 10001, Rechte 600" bash -c "$(declare -f im_volume); BILD=$BILD; VOLUME=$VOLUME; im_volume 'stat -c \"%u %a\" /daten/moneymanager-server.db' | grep -qx '10001 600'"
# (Ein `sicherungen/` im Volume ist nach dem Start wieder da: der neue Server legt seine eigene Tagessicherung an.)
# Die Datei im Volume ist die Vorlage mit der App-Schema-Kette darüber: beides lesen.
SCHLUESSEL_HEX="$(python3 -I - "$TESTCODE" <<'PY'
import base64, sys
roh = sys.argv[1].replace("-", "").upper()
roh += "=" * (-len(roh) % 8)
print(base64.b32decode(roh).hex())
PY
)"
JS='const D=require("better-sqlite3-multiple-ciphers");
const db=new D("/daten/moneymanager-server.db",{readonly:true,fileMustExist:true});
db.pragma("cipher=sqlcipher");db.pragma("legacy=4");db.pragma("key=\"x\x27"+process.env.HEX+"\x27\"");
console.log(db.prepare("select name from sqlite_master where type=\x27table\x27 and name in (\x27vorlage\x27,\x27ist_buchung\x27,\x27_migration\x27)").all().map(r=>r.name).sort().join(","))'
TABELLEN="$(docker run --rm --network none --user 10001:10001 --read-only --tmpfs /tmp -e HEX="$SCHLUESSEL_HEX" -v "$VOLUME:/daten" -w /app "$BILD" node -e "$JS" 2>&1 || true)"
[ "$TABELLEN" = "_migration,ist_buchung,vorlage" ] && ok "Datei im Volume: Vorlage-Tabelle UND App-Schema (mit dem Code der Vorlage lesbar)" || schlecht "Datei im Volume lesen: '$TABELLEN'"
[ "$(im_volume 'ls /daten')" != "" ] && ok "Volume: Inhalt $(im_volume 'ls /daten' | tr '\n' ' ')"
pruefen "Ausgabe: der Code steht nirgends" bash -c "! grep -q 'AAAQ' '$P/ausgabe'"
pruefen "Ausgabe: die Liste des Neueinrichtens" grep -q "moneymanager-passwort" "$P/ausgabe"
pruefen "Ausgabe: sagt „Umgezogen“" grep -q "Umgezogen" "$P/ausgabe"
pruefen "Temporäre Ordner mit dem Code sind weg" bash -c "[ -z \"\$(ls -d ${TMPDIR:-/tmp}/mm-umzug.* 2>/dev/null)\" ]"

echo "== 5. Rückweg: der Start nach dem Ersetzen wird nicht gesund"
# Der Probelauf besteht (er kennt die Variable nicht), der Start im Betrieb scheitert: ein
# MM_MCP_PORT gleich MM_PORT bricht den Server beim Start ab (server/start.ts). Das ist der Fall,
# den nur der Rückweg auffangen kann.
cp "$VORLAGE" "$ORT/eingang/desktop2.db"
cp "$ORT/compose.yaml" "$P/compose.sauber"
python3 -I - "$ORT/compose.yaml" <<'PY'
import sys
p = sys.argv[1]
t = open(p).read().replace("    volumes:\n", '    environment:\n      MM_MCP_PORT: "3000"\n    volumes:\n', 1)
open(p, "w").write(t)
PY
if treiben "$TESTCODE" "umziehen" "$ORT/eingang/desktop2.db"; then schlecht "Rückweg: Exit ≠ 0 erwartet"; else ok "Rückweg: Werkzeug meldet Fehler (Exit ≠ 0)"; fi
pruefen "Rückweg: Meldung „ZURÜCK AUF DEM BISHERIGEN STAND“" grep -q "ZURÜCK AUF DEM BISHERIGEN STAND\|auch der bisherige Stand" "$P/ausgabe"
pruefen "Rückweg: die Ausgabe nennt das Zurückspielen aus der Sicherung" grep -q "Stelle Volume und Schlüssel aus der Sicherung wieder her" "$P/ausgabe"
pruefen "Rückweg: eine zweite Sicherung vor-umzug-* liegt bereit" bash -c "[ \$(ls '$ORT'/sicherungen/vor-umzug-*.tar | wc -l) -eq 2 ]"
pruefen "Rückweg: Originaldatei bleibt im Eingang" test -f "$ORT/eingang/desktop2.db"
pruefen "Rückweg: Schlüssel wieder der von vorher (Code der Vorlage aus dem ersten Umzug)" bash -c "[ \"\$(cat '$ORT/geheim/mm_schluessel')\" = '$(printf '%s' "$TESTCODE" | tr -d -)' ]"
cp "$P/compose.sauber" "$ORT/compose.yaml"
docker compose -f "$ORT/compose.yaml" up -d >/dev/null 2>&1
warten && ok "Rückweg: nach dem Zurücksetzen der Compose-Datei läuft der Server mit dem Bestand von vorher" || schlecht "Rückweg: Server nicht gesund"

echo
if [ "$fehlgeschlagen" -eq 0 ]; then echo "Probe bestanden."; else echo "Probe: $fehlgeschlagen Prüfung(en) fehlgeschlagen."; fi
docker image rm "$BILD" >/dev/null 2>&1 || true
exit "$fehlgeschlagen"
