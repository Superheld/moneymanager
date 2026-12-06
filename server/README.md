# Den Server einrichten und betreiben

Der Moneymanager läuft normalerweise als Desktop-App mit dem Bestand auf deinem Rechner.
**Der Server ist ein Zusatz:** er hält den Bestand auf einem Gerät, das immer läuft (gedacht
ist ein Raspberry Pi), und Desktop-App und Handy arbeiten als Fenster darauf. Die Desktop-App
bleibt ohne ihn lauffähig wie bisher.

Diese Anleitung ist zum Einrichten. Wie der Server gebaut ist und nach welchen Regeln, steht
in [`CLAUDE.md`](CLAUDE.md) in diesem Ordner.

> **Stand:** Der Server kann den Bestand halten, Geräte bedienen und sich selbst sichern.
> Der Umzug eines bestehenden Bestands geht mit `sudo moneymanager-umziehen` (Abschnitt 9).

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

**Face ID einrichten (Handy):** Gleich danach fragt die App „Face ID für dieses Gerät
einrichten“. Ein *Passkey* ist ein Schlüssel, der auf dem Handy bleibt und nur nach Face ID,
Touch ID oder Gerätecode freigegeben wird; der Server kennt nur den öffentlichen Teil. „Passkey
einrichten“ antippen, Face ID bestätigen — fertig. Danach öffnet sich die App nur noch mit
„Entsperren“ (Face ID) — **bei jedem Start**, auch wenn du sie nur kurz beendet hast: die
Entsperrung steht nur im Arbeitsspeicher der geöffneten Seite und geht beim Beenden, Neuladen
und Kaltstart verloren. Sie sperrt sich auch wieder, wenn du sie länger als ein paar Minuten
verlässt oder 15 Minuten nichts tust (spätestens nach 12 Stunden). Das gilt für den Browser
und für die Startbildschirm-App; die Desktop-App schützt weiter ihre Passphrase.

Damit das geht, muss der Server wissen, unter welcher Adresse er erreichbar ist — **trage sie
in der Compose-Datei unter `environment:` ein** (genau die Adresse aus dem Browser, mit `:8443`,
wenn du `--https=8443` gewählt hast; ohne Schrägstrich am Ende):

```yaml
    environment:
      MM_URSPRUNG: "https://<name>.<tailnet>.ts.net:8443"
```

Ohne `MM_URSPRUNG` bleibt das Handy gesperrt („Der Server ist noch nicht bereit“) und der
Server warnt beim Start. Nach dem Eintragen: `docker compose up -d`. Safari am iPhone braucht
dafür die `https`-Adresse von `tailscale serve`; über `http` gibt es keine Passkeys.

**Passkey weg** (neues Handy, Schlüsselbund gelöscht)? Hast du das Gerät in der Hand:

```bash
docker compose exec moneymanager node server.mjs geraete passkey-zuruecksetzen <anfang-der-kennung>
```

(oder in der App: *Einstellungen → Über die App → Dieses Gerät → Server verwalten*, bei dem
Gerät „Passkey zurücksetzen“, mit dem Server-Passwort). Das Gerät richtet beim nächsten Öffnen
einen neuen ein. **Ist das Handy verloren oder gestohlen, setze nichts zurück, sondern
widerrufe es** (unten) — wer sein Cookie hat, kann sich nach einem Zurücksetzen einen neuen
Passkey einrichten. Ein ganz neues Handy meldest du einfach neu an und gibst es frei.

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
danach wertlos. **Nach der Härtung** (Abschnitt 8) heissen dieselben Befehle
`sudo moneymanager-geraete liste | freigeben <code> | widerrufen <anfang-der-kennung>`.

### Geräte über die App verwalten

Statt jedes Mal am Server zu freigeben, kann ein Gerät mit dem Recht `verwalten` das in der
App tun: *Einstellungen → Über die App*, Abschnitt „Server verwalten“ (Desktop-App: in der
Karte „Server“, sobald „Mit dem Server arbeiten“ an ist; Handy: in der Karte „Dieses Gerät“).
Dort: den Code eintippen, den das neue Gerät zeigt (er steht nicht in der Liste — das ist der
Schutz vor einem fremden wartenden Gerät), Geräte widerrufen, Verwalter ernennen, Agenten
anlegen (das Token steht genau einmal da).

Zwei Dinge brauchst du dafür **einmal am Server**, weil die App sie nicht selbst vergeben kann:

```bash
# 1. das ERSTE Verwaltungsgerät (danach geht alles weitere in der App)
docker compose exec moneymanager node server.mjs geraete freigeben <code> --verwalter
#    oder für ein schon freigegebenes Gerät:
docker compose exec moneymanager node server.mjs geraete rechte <anfang-der-kennung> verwalten

# 2. das Server-Passwort (Terminal, ohne Echo, zweimal; mindestens 12 Zeichen)
docker compose exec moneymanager node server.mjs passwort-setzen
```

Nach der Härtung: `sudo moneymanager-geraete freigeben <code> --verwalter` und
`sudo moneymanager-passwort`. Das Passwort fragt die App nur für das Heikle ab: Verwalter
ernennen oder entziehen, Rechte ändern, Agent anlegen — sonst nicht. Ohne gesetztes Passwort
sind diese Aktionen gesperrt, nicht offen. Fünf falsche Passwörter (oder Freigabecodes) in
15 Minuten sperren das Gerät für 15 Minuten; ein Neustart des Servers hebt die Sperre auf.
Das letzte Verwaltungsgerät kann sich über die App nicht aussperren; am Server geht alles.

### Produktnummer und PIN für den Bankabruf eintragen

Der Server bringt **keine** Produktnummer der DK mit; du trägst deine eigene ein. Dazu und für
die PIN deiner Bankzugänge brauchst du ein Gerät mit dem Recht `verwalten` und das
Server-Passwort. In der App, im selben Abschnitt „Server verwalten“, steht „Bankabruf auf dem
Server“:

- **Produktnummer:** „Eintragen“ (später „Ersetzen“ oder „Entfernen“). Ohne sie ist der Abruf am
  Server gesperrt, alles andere läuft.
- **PIN:** je Bankzugang „Hinterlegen“ (später „Ersetzen“ oder „Entfernen“). Die PIN braucht der
  Server, damit der Abruf nachts ohne dich laufen kann; sie liegt verschlüsselt in der Datenbank
  des Servers, genau wie die Produktnummer.

Beide Werte gehen genau einmal zum Server und werden **nie wieder angezeigt**: die App zeigt
nur „hinterlegt seit …“ oder „fehlt“. Löschst du einen Bankzugang, verschwindet seine PIN mit.
Der Abruf selbst läuft über den Server (seit Stufe 3c): der Knopf „Abrufen“ und „Prüfen“ am
Bankzugang starten einen Auftrag auf dem Server; fragt die Bank nach einer TAN oder einer
Freigabe in der Banking-App, erscheint die Frage auf dem Gerät, das gerade ansieht (und auf
jedem anderen entsperrten, das den Auftrag öffnet). Ein PIN-Feld im Dialog bleibt leer, wenn
am Server eine hinterlegt ist; eine dort getippte gilt nur für diesen einen Auftrag und wird
nicht gespeichert. Ein Bankzugang muss in der Bankenliste der DK stehen, sonst meldet sich der
Server dort nicht an.

**Auf dem Pi geht der Abruf noch nicht hinaus:** die Sperre nach aussen (`haertung/sperre.nft`,
Abschnitt 8) lässt vom Server keine ausgehende Verbindung zu. Das ändert Stufe 3e (ein Vermittler,
der nur die Bankadressen der Liste durchlässt); bis dahin scheitert ein Abruf dort am Netz — am
Server selbst ist nichts weiter zu tun. Der nächtliche Abruf nach Zeitplan ist Stufe 3d.

### Täglicher Abruf

Der Server kann selbst abrufen, einmal am Tag. Das passt nur zu Banken, die den Abruf für längere Zeit
freigeben (etwa drei Monate). Verlangt eine Bank bei jedem Abruf eine Bestätigung, ruf von Hand ab: nachts
ginge dort nichts als Push-Nachrichten ins Leere.

1. Beim Einrichten eines Online-Kontos in der App fragt sie „Täglich automatisch abrufen?“ (Vorgabe: aus).
   Später stellst du es je Bankzugang um: Bankzugänge → Spalte „Täglicher Abruf“, oder „Server verwalten“ →
   „Täglicher Abruf“.
2. Der Server ruft nur ab, wenn für den Zugang die PIN hinterlegt ist (siehe oben) und die Produktnummer
   eingetragen ist. Die PIN allein genügt nicht: der Schalter muss an sein.
3. Die Uhrzeit (Berlin, Vorgabe 06:00) und ein Gesamtschalter stehen in „Server verwalten“ → „Täglicher
   Abruf“. Dort steht auch je Zugang der letzte Lauf. War der Server zur Uhrzeit aus, holt er den Abruf am
   selben Tag nach, sobald er läuft.
4. **„Freigabe nötig“** heisst: die Bank wollte beim nächtlichen Abruf eine TAN oder Freigabe, und nachts
   antwortet niemand. Die App zeigt es in der Übersicht mit dem Bankzugang; **„Jetzt abrufen“** startet den
   normalen Abruf mit TAN-Dialog, und danach ist der Hinweis weg. Ist die Uhrzeit ungünstig (die Bank schickt
   zur Abrufzeit eine Push-Nachricht), stell sie auf eine Zeit, zu der du das Handy zur Hand hast.

Im Entwicklungsserver lässt sich der Weg mit der Probebank ansehen: sie fragt nachts „Freigabe nötig“; mit
`MM_PROBEBANK_NACHTS=frei` in der Compose-Datei geht der nächtliche Lauf ohne Rückfrage durch.

### Exportieren, wenn die App mit dem Server arbeitet

Einstellungen → Export (der Reiter erscheint, wenn der Schalter „Export“ in „Über die App“ an
ist). Mit dem Server arbeitet die App auf dessen Bestand, und der Export holt die Datei von dort:

1. Das Gerät braucht das Recht „Zugänge verwalten“. Ohne es sind beide Knöpfe ausgegraut, mit
   einem Hinweis.
2. Knopf drücken, das **Server-Passwort** eingeben (dasselbe wie für „Agent anlegen“; es wird
   nicht gemerkt). Nach fünf Fehlversuchen ist das Gerät für eine Viertelstunde gesperrt, auch
   für das Passwort, das stimmt.
3. In der Desktop-App liegt die Datei danach im Download-Ordner (der volle Pfad steht da), im
   Fenster auf dem Handy oder im Browser startet ein Download.

Der Server schreibt nichts: die Datei entsteht nur auf dem Gerät, das exportiert. Der Name trägt
die Art und den Namen der Datenbankdatei des Servers (`bestand-moneymanager-server-<tag>.json`).
Die Bestandsdatei ist der ganze Kontoauszug im Klartext — nach Gebrauch löschen. Über 64 MiB
liefert der Server nichts aus (Fehler „Export zu gross“). Das Einlesen einer Konfiguration geht
wie bisher ohne Passwort.

## Lokal entwickeln

Wer an der App oder am Server entwickelt, arbeitet nicht gegen den Server im Betrieb, sondern
gegen einen eigenen auf dem Entwicklungsrechner — in Docker, immer mit dem erfundenen
Spielstand. Docker muss laufen.

```bash
npm run server:lokal   # Image bauen und starten; wiederholbar, der Bestand bleibt
npm run server:neu     # Container und Entwicklungs-Volume weg, frisch mit Spielstand starten
npm run server:aus     # anhalten
```

Er lauscht auf `http://127.0.0.1:3000` (App, Handy-Fenster) und `http://127.0.0.1:3001/mcp`
(Agent auf diesem Rechner); die Adresse kommt in die Karte „Server“ der Entwicklungs-App. Das
Skript legt beim ersten Lauf einen Schlüssel in `server/.lokal/` an (gitignoriert, nur für den
Spielstand) und spielt den Spielstand nur ein, solange das Volume noch keine Datenbank hat.
Compose-Datei, Projektname und Volume (`moneymanager_entwicklung`) sind andere als im Betrieb.
Am Ende des Laufs stehen die Befehle, mit denen du einen Agenten anlegst oder ein Gerät
freigibst, und wie du den Bankabruf ausprobierst.

**Die Probebank:** in diesem Entwicklungsserver steht `MM_PROBEBANK=1`. Dann geht der Abruf an
eine erfundene Bank, nie an eine echte (ein Zugang, der nicht auf sie zeigt, wird abgewiesen).
Lege in der Entwicklungs-App oder im Fenster ein Online-Konto an, mit der Adresse
`https://probebank.invalid/fints`, der Bankleitzahl `99999900` und beliebigem Benutzer und
beliebiger PIN. Beim Anmelden fragt sie einmal decoupled (die Freigabe kommt nach einigen
Sekunden von selbst), beim Umsatzabruf einmal per TAN: die Probe-TAN `123456` steht in der
Frage, eine falsche lässt den Abruf scheitern. Der Server nimmt `MM_PROBEBANK` nur auf einem
Bestand an, der beim Einspielen des Spielstands angelegt wurde; ein älteres Volume ohne diesen
Merker bricht den Start ab — dann `npm run server:neu`. Im Betrieb (`compose.beispiel.yaml`)
gibt es den Schalter nie. Die Entwicklungs-App nimmt keine `…ts.net`-Adresse an: den Server im Betrieb
erreicht nur die ausgelieferte App.

## 5. Aktualisieren

**Liegen auf dem Server echte Daten, kommen nur noch ausgelieferte Versionen darauf:** der Tag
`x.y.z` bzw. `x.y.z-pre.n`, nie ein Stand wie `develop-…`. Ein Zwischenstand kann eine Migration
tragen, die noch ein Entwurf ist, und eine Migration ist forward-only: auf dem echten Bestand
lässt sie sich nicht zurücknehmen. Ausprobiert wird sie auf dem lokalen Entwicklungsserver.

Neues Image bauen und übertragen (Schritt 1), den Tag in der compose.yaml ändern, dann:

```bash
cd /opt/moneymanager
docker compose up -d
docker compose logs --tail 5     # „Datenbank offen …, Migration <n>"
```

Der Server bringt den Bestand beim Start selbst auf den neuen Stand (Migrationen) und legt
**davor** die Sicherung des Tages an (nächster Abschnitt) — aber das tut der Code des neuen
Images; wer auf Nummer sicher gehen will, sichert vorher zusätzlich selbst. Es gibt
keine automatischen Updates: aktualisiert wird nur, wenn du es tust.

**Nach der Härtung** (Abschnitt 8) geht das in einem Befehl, der vorher selbst sichert und bei
einem Fehlschlag die vorige Fassung samt Sicherung zurückholt. Das Image kommt dafür in den
Eingangsordner statt direkt in Docker:

```bash
# im Repo
TAG=0.31.0   # ein ausgelieferter Tag, kein develop-Stand
docker build --platform linux/arm64 -f Dockerfile.server -t moneymanager-server:$TAG .
docker save moneymanager-server:$TAG | gzip -1 | \
  ssh <server> "cat > /opt/moneymanager/eingang/moneymanager-server-$TAG.tar.gz"
# auf dem Server, mit deinem Passwort
sudo moneymanager-aktualisieren $TAG
```

Das Skript nimmt nur ein Archiv an, das genau dieses eine Image trägt — ein untergeschobenes
Archiv könnte sonst die Images anderer Projekte auf dem Rechner überschreiben.

## 6. Sichern und wiederherstellen

**Der Server sichert sich selbst.** Beim Start (vor den Migrationen, nur für eine schon
vorhandene Datei) und einmal je Kalendertag im Betrieb legt er eine verschlüsselte Kopie in
`/daten/sicherungen/` ab (`<name>-JJJJ-MM-TT.db`, nur für den Benutzer lesbar) und dünnt
ältere nach derselben Staffelung aus wie die App: 7 täglich, 4 wöchentlich, 3 monatlich,
2 quartalsweise, 2 halbjährlich, jährlich ohne Ende. `/health` meldet `sicherungHeute`
(ja/nein). Die Sicherung ist mit demselben Schlüssel verschlüsselt und lässt sich damit
öffnen (zum Zurückspielen: Server anhalten, die Datei als Datenbankdatei ins Volume legen,
`-wal` und `-shm` entfernen).

**Das schützt vor Fehlern der Software** (eine Migration, die schiefgeht, ein Bedienfehler),
**nicht vor dem Verlust der Karte oder des Rechners** — die Sicherungen liegen im selben
Volume. Eine Kopie nach aussen musst du selbst machen (der Befehl unten gehört dazu); sie
ist ein offener Punkt, kein erledigter.

Eine Sicherung des ganzen Volumes (Datei, `-wal`, Sicherungen) bei angehaltenem Server, damit
die Datei in sich stimmt:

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

## 8. Härten (empfohlen)

Der Server hält den Schlüssel in einer Datei, weil er ohne dich starten muss. Diese Datei ist
so sicher wie die Frage, wer auf dem Rechner root werden kann — und die Gruppe `docker` ist
root ohne Passwort. Läuft auf dem Rechner noch anderes (etwa ein Agent), gehört deshalb um den
Moneymanager mehr als eine Schicht. [`haertung/einrichten.sh`](haertung/einrichten.sh) legt sie
an, jede Zeile lässt sich wiederholen:

```bash
scp -r server/haertung <server>:/tmp/mm-haertung
ssh -t <server> sudo sh /tmp/mm-haertung/einrichten.sh
```

| Schicht | was das Skript tut |
|---|---|
| SSH | nur mit Schlüssel, kein root, nur dein Benutzer (übersprungen, solange du keinen Schlüssel hinterlegt hast) |
| Updates | Sicherheitsupdates von Debian täglich (`unattended-upgrades`) |
| Protokoll | `auditd` schreibt mit, wer den Schlüssel liest oder die Einrichtung ändert: `sudo ausearch -k mm_schluessel` |
| Netz | der Container beginnt keine Verbindung, weder ins Netz noch zum Rechner selbst ([`haertung/sperre.nft`](haertung/sperre.nft)); Antworten an App und Handy bleiben. Einzige Ausnahme: der Vermittler (unten) |
| Vermittler | `tinyproxy` auf dem Rechner reicht dem Container Verbindungen zu den Banken durch, zu sonst nichts (siehe „Der Vermittler“) |
| Dateien | die compose.yaml gehört root; Schlüssel und Daten gehören nur der UID des Servers (10001), dein Benutzer liest sie nicht |
| Docker | dein Benutzer verlässt die Gruppe `docker`; Aktualisieren und Geräte gehen über `sudo moneymanager-aktualisieren` und `sudo moneymanager-geraete` |

Die Compose-Vorlage passt dazu (eigene UID, eigenes Netz `br-moneymanager`, Grenzen für
Prozesse und CPU). Wer seine compose.yaml aus einer älteren Vorlage hat, übernimmt diese Zeilen
vor dem Einrichten.

### Der Vermittler (Stufe 3e)

Der Bankabruf braucht einen Weg nach draussen, und der Container hat keinen. Statt die Sperre
für Adressen der Banken zu öffnen (die wechseln, und ein Container, der ins Netz darf, darf
überall hin), läuft auf dem Rechner ein Vermittler: `tinyproxy`, nur auf `172.30.99.1:8888`, der
Adresse des Rechners auf der Brücke des Containers. Er reicht **nur HTTPS-Verbindungen (`CONNECT`,
Port 443) zu den Hosts aus [`haertung/vermittler-banken.txt`](haertung/vermittler-banken.txt)** durch;
alles andere bekommt `403`. Die Sperre hat dafür genau eine Ausnahme im `input`-Hook (diese Adresse,
dieser Port), im `forward`-Hook keine. Der Container nimmt ihn über `HTTPS_PROXY` (Compose-Vorlage).

`einrichten.sh` installiert das Paket, legt Konfiguration und Liste nach `/etc/moneymanager/`,
härtet die systemd-Einheit und prüft am Ende, dass der Dienst läuft und nur auf `172.30.99.1`
lauscht. Danach, vom Rechner aus:

```bash
sudo moneymanager-vermittler-pruefen
```

Es startet einen Wegwerf-Container im Netz des Servers und prüft: eine Bank der Liste ist per
`CONNECT` erreichbar (Tunnel und TLS-Handshake, kein FinTS); `example.com` und eine IP-Adresse sind
abgewiesen; direkt ins Netz und zum SSH-Port des Rechners kommt nichts durch; Namen lassen sich im
Container nicht auflösen (das tut der Vermittler). Ist eine Bank gerade nicht erreichbar, nimmst du
mit `sudo moneymanager-vermittler-pruefen <host>` eine andere aus der Liste.

**Was bleibt:** der Vermittler prüft den Namen, nicht den Inhalt. Ein kompromittierter Container
könnte über einen Bank-Host auch unverschlüsselt (`http://<bank>/`, Port 80 der Bank) fragen; er
erreicht damit nur die Bank, nie ein anderes Ziel. Ein Log des Vermittlers (`journalctl -u
tinyproxy`) nennt Hostnamen, nie Inhalte (der Tunnel ist verschlüsselt).

**Wenn eine Bank ihren Endpunkt ändert:** die Liste kommt aus derselben Quelle wie die
Capability der Desktop-App.

```bash
npm run bankenliste                 # erzeugt Capability UND server/haertung/vermittler-banken.txt
# nur die Filterdatei neu aus der Capability: npm run vermittler:banken
scp -r server/haertung <server>:/tmp/mm-haertung
ssh -t <server> sudo sh /tmp/mm-haertung/einrichten.sh     # legt die neue Liste ab und startet neu
```

Beide Dateien gehören in denselben Commit (`src/servervorlage.test.ts` wird rot, wenn sie
auseinanderlaufen). Bis das Skript neu gelaufen ist, scheitert ein Abruf bei der geänderten Bank
mit `403` im Log des Vermittlers.

**Was danach nicht mehr passieren darf:**

- `tailscale funnel` statt `serve` — das stellt den Server ins offene Internet.
- Einen Port ohne `127.0.0.1:` veröffentlichen.
- `/var/run/docker.sock` in einen Container einhängen oder jemanden in die Gruppe `docker`
  aufnehmen — beides ist root.
- Die Rechte unter `geheim/` „reparieren": dass du den Schlüssel nicht lesen kannst, ist Absicht.
  Eine Kopie gehört in deinen Passwortmanager, nicht neben die Sicherungen.
- Den SSH-Schlüssel deines Benutzers verlieren: per SSH gibt es dann kein Passwort mehr, nur
  noch Tastatur und Bildschirm am Rechner. Ein zweiter hinterlegter Schlüssel hilft.

**Was die Härtung nicht leistet:** Wer die SD-Karte mitnimmt, hat Schlüssel und Bestand
zusammen. Dagegen hilft nur, den Schlüssel nicht auf derselben Karte zu halten — verschlüsselt
mit Entsperren übers Heimnetz (Clevis/Tang, braucht ein zweites Gerät) oder per USB-Stick. Das
steht noch aus.

## 9. Umziehen: vom Mac auf den Server

Der Server beginnt mit dem erfundenen Spielstand. Wenn er deinen echten Bestand tragen soll,
ziehst du die Datenbank der Desktop-App um. **Voraussetzung:** der Server läuft, ist gehärtet
(Abschnitt 8) und die compose.yaml enthält **kein** `MM_SPIELSTAND` und kein `MM_PROBEBANK` mehr
(das Werkzeug bricht sonst ab, bevor es etwas anfasst).

1. **Die Desktop-App beenden.** Solange sie läuft, steckt ein Teil des Bestands in der `-wal`
   neben der Datei; eine mitten im Betrieb kopierte Datei ist unvollständig. Das Werkzeug lehnt
   eine Datei mit nicht-leerer `-wal` ab.
2. **Die Datei finden:** `moneymanager.db` im Datenverzeichnis der App (auf dem Mac unter
   `~/Library/Application Support/`, im Ordner der App) — **nicht** `moneymanager-dev.db`, das
   ist der Spielstand der Entwicklung. Die Datei ist verschlüsselt und bleibt es.
3. **Den Wiederherstellungscode bereithalten** (App: *Einstellungen → Verschlüsselung*, mit
   der Passphrase). Er ist der Schlüssel der Datei und wird gleich abgefragt.
4. **Die Datei in den Eingang laden** (ohne sudo, der Ordner gehört deinem Benutzer):

   ```bash
   scp moneymanager.db <server>:/opt/moneymanager/eingang/
   ```

5. **Umziehen**, auf dem Server, mit deinem Passwort:

   ```bash
   sudo moneymanager-umziehen /opt/moneymanager/eingang/moneymanager.db
   ```

   Das Werkzeug fragt den Code ohne Echo ab (nie als Argument, nie aus der Umgebung), **probiert
   die Datei zuerst an einer Kopie** in einem Wegwerf-Container ohne Netz und fährt dort die
   Migrationen. Erst wenn das gelingt, fragt es nach („umziehen“ tippen), sichert den Server
   (das ganze Volume nach `/opt/moneymanager/sicherungen/vor-umzug-<zeit>.tar`, den bisherigen
   Schlüssel daneben), ersetzt den Bestand und startet. Wird der Server danach nicht gesund,
   holt es Volume und Schlüssel aus der Sicherung zurück und sagt es. Am Ende löscht es die Datei
   im Eingang. Scheitert schon der Probelauf (falscher Code, kaputte Datei), ist nichts verändert.
6. **Neu einrichten, was in der Datenbank des Servers lag.** Die Datei der Desktop-App trägt
   diese Tabellen leer, der Server bringt sie nicht mit:

   - Server-Passwort: `sudo moneymanager-passwort`
   - das erste Verwaltungsgerät: `sudo moneymanager-geraete freigeben <code> --verwalter`
   - **alle** Geräte neu anmelden und freigeben, am Handy Face ID neu einrichten
   - Produktnummer und PINs in „Server verwalten“
   - Agenten neu anlegen (`sudo moneymanager-geraete agent-anlegen <name> --rechte lesen`)

7. **Die Desktop-App auf den Server umstellen:** *Einstellungen → Über die App → Server*
   (Abschnitt 4, „Desktop-App“).

**Der Bestand auf dem Mac bleibt liegen, wird aber nicht mehr benutzt.** Wechsle nicht
zurück, ohne zu wissen, was du tust: ab dem Umzug gibt es zwei Bestände, und nur der auf dem
Server bekommt neue Buchungen und Abrufe. Wer die App wieder auf „diesen Rechner“ schaltet,
arbeitet auf dem Stand von vor dem Umzug, und was danach auf dem Server geschah, steht dort nicht.
Zwei Wahrheiten, und keine merkt es der anderen an. Lösche die alte Datei nicht vorschnell
(sie ist dein Rückweg bis du dem Server traust), aber behandle sie als Archiv.

**Nur zum Proben des Werkzeugs** (nicht für den Betrieb): `scripts/umzug-probe.sh` fährt den
ganzen Ablauf lokal in Docker mit einer erfundenen Datei. Die Umgebungsvariablen `MM_ORT` und
`MM_VOLUME`, mit denen das Werkzeug andere Pfade nimmt, gibt es nur dafür; unter `sudo` gelten
immer die festen Pfade.

## Wenn etwas nicht geht

| Zeichen | Ursache |
|---|---|
| Container startet immer wieder neu | `MM_SPIELSTAND` steht noch drin, die Datei existiert schon — auskommentieren |
| `/health` meldet 503 | das Schema der Datenbank passt nicht zu diesem Image; Log lesen |
| Handy: Anmeldung klappt nicht | HTTPS-Zertifikate im Tailnet nicht eingeschaltet, oder Adresse ohne `https://` |
| Desktop-App: Adresse wird abgelehnt | erlaubt sind nur `https://…ts.net` und der eigene Rechner |
| „nicht angemeldet" nach der Anmeldung | Gerät noch nicht freigegeben, oder der Code ist abgelaufen — neu anmelden |

Log: `docker compose logs -f`. Darin stehen nie Schlüssel, Token oder Codes.
