# Den Server einrichten und betreiben

Der Moneymanager läuft normalerweise als Desktop-App mit dem Bestand auf deinem Rechner.
**Der Server ist ein Zusatz:** er hält den Bestand auf einem Gerät, das immer läuft (gedacht
ist ein Raspberry Pi), und Desktop-App und Handy arbeiten als Fenster darauf. Die Desktop-App
bleibt ohne ihn lauffähig wie bisher.

Diese Anleitung ist zum Einrichten. Wie der Server gebaut ist und nach welchen Regeln, steht
in [`CLAUDE.md`](CLAUDE.md) in diesem Ordner.

> **Stand:** Der Server kann den Bestand halten und Geräte bedienen. Bankabruf, Sicherungen
> auf dem Server und der Umzug eines bestehenden Bestands kommen noch. Bis dahin ist er zum
> Ausprobieren mit dem erfundenen Spielstand gedacht.

## Was du brauchst

- **Einen Rechner, der immer läuft, mit Docker und Docker Compose.** Geprüft ist nur
  `linux/arm64` (Raspberry Pi 4/5, 64 Bit). Für `amd64` müsste das Dockerfile angepasst
  werden; es bricht dort absichtlich ab, statt still etwas Falsches zu bauen.
- **Tailscale** auf dem Server und auf jedem Gerät, das ihn benutzen soll. Der Server ist
  nur im eigenen Tailnet erreichbar, nie im Heimnetz und nie im Internet.
- **HTTPS-Zertifikate im Tailnet**, einmalig in der Tailscale-Verwaltung: *DNS → HTTPS
  Certificates → Enable*. Ohne sie nimmt der Browser auf dem Handy die Anmeldung nicht an.
  Wissen solltest du: dabei wird der Name des Servers (`<name>.<tailnet>.ts.net`) in den
  öffentlichen Protokollen der Zertifikate (Certificate Transparency) sichtbar — der Name,
  keine Inhalte.
- **Einen Rechner mit Docker zum Bauen** des Images (ein Mac mit Apple Silicon baut direkt
  für den Pi).

## 1. Das Image bauen und übertragen

Im Repo:

```bash
TAG=$(git rev-parse --short HEAD)
docker build --platform linux/arm64 -f Dockerfile.server -t moneymanager-server:$TAG .
docker save moneymanager-server:$TAG | gzip -1 | ssh <server> 'gunzip | docker load'
```

Im Image steckt **keine** Produktnummer der DK und keine `.env` — das ist geprüft
(`src/serverimage.test.ts`, `src/fenster.test.ts`). Die Oberfläche fürs Handy ist mit drin.

## 2. Auf dem Server einrichten

**Wohin:** nach `/opt/moneymanager`, nicht ins Home-Verzeichnis. `/opt` ist der übliche Ort
für zusätzlich installierte Software, und auf einem Rechner, auf dem noch anderes läuft (etwa
ein Agent), liegt dann nichts zwischen fremden Dateien. Die Daten selbst verwaltet Docker in
einem Volume.

```bash
sudo install -d -o $USER -g $USER -m 750 /opt/moneymanager
cd /opt/moneymanager
umask 077
mkdir geheim
head -c 32 /dev/urandom | base32 -w0 > geheim/mm_schluessel   # der Datenschlüssel
docker volume create moneymanager_daten
```

Dann [`compose.beispiel.yaml`](compose.beispiel.yaml) als compose.yaml nach /opt/moneymanager
ablegen und den Tag des Images eintragen.

**Der Schlüssel ist der Bestand.** Die Datenbank ist damit verschlüsselt; geht die Datei
`geheim/mm_schluessel` verloren, ist der Bestand nicht mehr zu öffnen. Bewahre eine Kopie
getrennt vom Server auf (etwa im Passwortmanager). Er steht nie in einer
Umgebungsvariable und nie im Log — der Server liest ihn nur aus dieser Datei.

**Erster Start mit dem Spielstand:** in der compose.yaml die beiden Zeilen
`environment:` / `MM_SPIELSTAND: "1"` einkommentieren, starten, prüfen — und danach wieder
auskommentieren. Sonst bricht der nächste Start ab, sobald die Datei existiert (mit Absicht:
der Server überschreibt nie einen bestehenden Bestand).

```bash
docker compose up -d
curl -s http://127.0.0.1:3000/health    # {"ok":true, …}
# MM_SPIELSTAND wieder auskommentieren, dann:
docker compose up -d
```

## 3. Über Tailscale erreichbar machen

```bash
sudo tailscale serve --bg --https=443 http://127.0.0.1:3000
```

Ist Port 443 auf dem Server schon belegt (etwa durch einen anderen Webserver), nimm
`--https=8443`; Tailscale erlaubt 443, 8443 und 10000. Die Adresse ist dann
`https://<name>.<tailnet>.ts.net` bzw. mit `:8443` dahinter. `tailscale serve status` zeigt,
was eingerichtet ist; „tailnet only" heisst: nur aus dem eigenen Tailnet erreichbar.

## 4. Geräte anmelden

Jedes Gerät meldet sich einmal an und wird **am Server** freigegeben. Ein Gerät kann sich
nicht selbst freigeben — das ist der Zweck.

**Handy:** Tailscale einschalten, die Adresse im Browser öffnen, Gerätename eingeben,
„Anmelden". Es erscheint ein Code. Am Server:

```bash
cd /opt/moneymanager
docker compose exec moneymanager node server.mjs geraete freigeben <code>
```

Dann am Handy „Freigabe prüfen". Über *Teilen → Zum Home-Bildschirm* liegt die App wie eine
eigene auf dem Startbildschirm. Gespeichert wird auf dem Handy nichts ausser der Anmeldung —
es gibt keinen Offline-Speicher mit Finanzdaten.

**Desktop-App:** *Einstellungen → Über die App → Server*: Adresse eintragen, „Anmelden", Code
am Server freigeben wie oben, „Freigabe prüfen", dann „Mit dem Server arbeiten" einschalten.
Ausschalten führt zurück zum Bestand auf dem Rechner; der bleibt im Server-Betrieb unberührt.
Die Desktop-App erreicht `…ts.net` auf den Ports, die `tailscale serve` anbietet (443, 8443,
10000) — erst ab der Version nach 0.31.0-pre.7.

**Verwalten:**

```bash
docker compose exec moneymanager node server.mjs geraete liste
docker compose exec moneymanager node server.mjs geraete widerrufen <anfang-der-kennung>
```

Ein Code gilt eine Stunde. Ein verlorenes Handy widerrufst du am Server; seine Anmeldung ist
danach wertlos.

## 5. Aktualisieren

Neues Image bauen und übertragen (Schritt 1), den Tag in der compose.yaml ändern, dann:

```bash
cd /opt/moneymanager
docker compose up -d
docker compose logs --tail 5     # „Datenbank offen …, Migration <n>"
```

Der Server bringt den Bestand beim Start selbst auf den neuen Stand (Migrationen). **Eine
Sicherung davor macht er noch nicht** — vorher von Hand sichern (nächster Abschnitt). Es gibt
keine automatischen Updates: aktualisiert wird nur, wenn du es tust.

## 6. Sichern und wiederherstellen

Die Datei im Volume ist verschlüsselt; eine Sicherung ist nur mit dem Schlüssel etwas wert.
Gesichert wird bei angehaltenem Server, damit die Datei in sich stimmt:

```bash
cd /opt/moneymanager
umask 077              # die Sicherung ist nur für dich lesbar
mkdir -p sicherungen
docker compose stop
docker run --rm --entrypoint tar \
  -v moneymanager_daten:/daten:ro -v "$PWD/sicherungen:/sicherung" \
  moneymanager-server:<tag> -cf /sicherung/daten-$(date +%F).tar -C /daten .
docker compose start
```

Zurückspielen (ersetzt den Bestand im Volume durch den der Sicherung):

```bash
cd /opt/moneymanager
docker compose stop
docker run --rm --entrypoint sh \
  -v moneymanager_daten:/daten -v "$PWD/sicherungen:/sicherung:ro" \
  moneymanager-server:<tag> -c 'rm -f /daten/* && tar -xf /sicherung/daten-<datum>.tar -C /daten'
docker compose start
```

## 7. Einen Agenten anschliessen (MCP)

Ein KI-Agent kann den Bestand über `/mcp` **lesen** (nur ein Agent auf dem Server-Rechner selbst) — Überblick, Buchungen suchen, Ausgaben
nach Kategorie, Budgets, Rücklagen, Verträge. Ändern kann er nichts. Was er liest, geht an den
Anbieter seines Modells; schliess nur einen Agenten an, dem du das anvertraust.

**Der MCP-Eingang ist ein eigener Port und nur auf diesem Rechner erreichbar.** Er ist aus,
solange du ihn nicht einschaltest: in deiner Compose-Datei die Zeile `- "127.0.0.1:3001:3001"` bei
`ports:` und `MM_MCP_PORT: "3001"` bei `environment:` einkommentieren, dann
`docker compose up -d`. Reiche ihn **nie** über `tailscale serve` weiter — das leitet nur
Port 3000 ins Tailnet, und dort soll `/mcp` niemand erreichen (auf Port 3000 antwortet es
404). Die Adresse für einen Agenten auf demselben Rechner ist `http://127.0.0.1:3001/mcp`.

Ein Agent meldet sich nicht mit Code an wie ein Handy, sondern bekommt am Server einen
Zugang mit Rechten (heute gibt es nur `lesen`):

```bash
cd /opt/moneymanager
docker compose exec moneymanager node server.mjs geraete agent-anlegen <name> --rechte lesen
```

Das Token steht genau einmal in der Ausgabe und wird nicht wieder angezeigt; der Server hebt
nur einen Hash davon auf. Ein Agent-Token gilt nur für `/mcp`, nicht für die Aufrufe der App.
Rechte ändern: `geraete rechte <anfang-der-kennung> lesen`; sperren: `geraete widerrufen …`.

**Claude Code** — als Plugin aus diesem Repo (MCP-Anschluss und ein Skill, der die Begriffe
der App erklärt):

```bash
export MONEYMANAGER_MCP_URL=http://127.0.0.1:3001/mcp   # auf dem Server-Rechner, nie über das Tailnet
export MONEYMANAGER_TOKEN=<token>
claude --plugin-dir agent/moneymanager
```

Oder ohne Plugin: `claude mcp add --transport http moneymanager <adresse>/mcp --header
"Authorization: Bearer <token>"`. **Ein anderer Agent** braucht dasselbe: die Adresse, den
Kopf `Authorization: Bearer <token>` und als Anleitung die Datei
[`agent/moneymanager/skills/moneymanager/SKILL.md`](../agent/moneymanager/skills/moneymanager/SKILL.md).

## Wenn etwas nicht geht

| Zeichen | Ursache |
|---|---|
| Container startet immer wieder neu | `MM_SPIELSTAND` steht noch drin, die Datei existiert schon — auskommentieren |
| `/health` meldet 503 | das Schema der Datenbank passt nicht zu diesem Image; Log lesen |
| Handy: Anmeldung klappt nicht | HTTPS-Zertifikate im Tailnet nicht eingeschaltet, oder Adresse ohne `https://` |
| Desktop-App: Adresse wird abgelehnt | erlaubt sind nur `https://…ts.net` und der eigene Rechner |
| „nicht angemeldet" nach der Anmeldung | Gerät noch nicht freigegeben, oder der Code ist abgelaufen — neu anmelden |

Log: `docker compose logs -f`. Darin stehen nie Schlüssel, Token oder Codes.
