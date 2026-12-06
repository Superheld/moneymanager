#!/bin/sh
# Härtet den Rechner, auf dem der Moneymanager-Server läuft (server/README.md, „Härtung").
#
#   sudo sh einrichten.sh        # aus diesem Ordner, mit sudo von DEINEM Benutzer aus
#
# Jeder Schritt lässt sich wiederholen; was schon steht, bleibt, wie es ist. Voraussetzung:
# die Einrichtung aus server/README.md (Schritte 1–3) steht unter /opt/moneymanager.
#
# Danach gilt: Dein Benutzer kann Docker nicht mehr ohne Passwort bedienen; Aktualisieren und
# Geräte freigeben gehen über `sudo moneymanager-aktualisieren` und `sudo moneymanager-geraete`.
set -eu

HIER="$(cd "$(dirname "$0")" && pwd)"
ORT=/opt/moneymanager
UID_SERVER=10001
NUTZER="${SUDO_USER:-}"

[ "$(id -u)" -eq 0 ] || { echo "Bitte mit sudo ausführen." >&2; exit 1; }
[ -n "$NUTZER" ] && [ "$NUTZER" != root ] || { echo "Bitte mit sudo von deinem Benutzer aus, nicht als root." >&2; exit 1; }
[ -f "$ORT/compose.yaml" ] || { echo "Fehlt: $ORT/compose.yaml (erst server/README.md, Schritte 1–3)." >&2; exit 1; }

echo "== SSH: nur mit Schlüssel, kein root, nur $NUTZER"
# Nur wenn der Benutzer einen Schlüssel hinterlegt hat — sonst sperrte er sich aus.
schluessel="$(getent passwd "$NUTZER" | cut -d: -f6)/.ssh/authorized_keys"
if [ -s "$schluessel" ]; then
  cat > /etc/ssh/sshd_config.d/10-haertung.conf <<CONF
# Moneymanager-Härtung (server/haertung/einrichten.sh): Anmeldung nur mit Schlüssel.
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
AllowUsers $NUTZER
MaxAuthTries 3
X11Forwarding no
CONF
  chmod 644 /etc/ssh/sshd_config.d/10-haertung.conf
  sshd -t
  systemctl reload ssh
else
  echo "   ÜBERSPRUNGEN: $schluessel fehlt oder ist leer — erst einen SSH-Schlüssel hinterlegen."
fi

echo "== Pakete: Sicherheitsupdates automatisch, auditd, nftables"
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq unattended-upgrades auditd nftables python3 >/dev/null
cat > /etc/apt/apt.conf.d/20auto-upgrades <<CONF
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
CONF
systemctl enable --now unattended-upgrades >/dev/null 2>&1

echo "== auditd: wer liest den Schlüssel, wer ändert die Einrichtung"
cat > /etc/audit/rules.d/moneymanager.rules <<CONF
-w $ORT/geheim -p rwa -k mm_schluessel
-w $ORT/compose.yaml -p wa -k mm_konfig
-w /etc/ssh/sshd_config.d -p wa -k ssh_konfig
CONF
systemctl enable --now auditd >/dev/null 2>&1
augenrules --load >/dev/null 2>&1

echo "== Sperre: der Container beginnt keine Verbindung"
mkdir -p /etc/moneymanager
install -m 644 "$HIER/sperre.nft" /etc/moneymanager/sperre.nft
cat > /etc/systemd/system/moneymanager-sperre.service <<CONF
[Unit]
Description=Moneymanager: Container ohne Weg nach aussen
Before=docker.service
After=network-pre.target

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/sbin/nft -f /etc/moneymanager/sperre.nft
ExecStop=/usr/sbin/nft delete table inet moneymanager

[Install]
WantedBy=multi-user.target
CONF
systemctl daemon-reload
# reenable räumt auch Verweise ab, die eine frühere Fassung der Einheit hinterlassen hat.
systemctl reenable moneymanager-sperre.service >/dev/null 2>&1
systemctl restart moneymanager-sperre.service

echo "== Vermittler: der einzige Weg des Containers zu den Banken"
# tinyproxy auf dem Rechner (nicht im Container), nur auf der Brücke des Containers, nur zu den
# Hosts aus vermittler-banken.txt (server/CLAUDE.md, „Der Weg nach draussen"). Konfiguration und
# Filter VOR dem Paket: dessen Einrichtung startet den Dienst sofort, und er soll nie mit der
# Standardkonfiguration (alle Schnittstellen, kein Filter) laufen.
mkdir -p /etc/moneymanager /etc/systemd/system/tinyproxy.service.d
install -m 644 "$HIER/vermittler.conf" /etc/moneymanager/vermittler.conf
install -m 644 "$HIER/vermittler-banken.txt" /etc/moneymanager/vermittler-banken.txt
# Das Drop-in ersetzt den Start des Pakets (andere Konfigurationsdatei) und härtet die Einheit.
# Zeile für Zeile:
#  - After/PartOf docker.service: die Brücke 172.30.99.1 legt Docker an; startet oder stoppt
#    Docker, folgt der Vermittler, damit er an die NEUE Brücke bindet.
#  - ExecStartPre wartet nicht, sondern scheitert, solange die Adresse fehlt; Restart=on-failure
#    holt es nach. Eine Alternative (net.ipv4.ip_nonlocal_bind=1) gälte für den ganzen Rechner
#    und liesse jeden Dienst an jede Adresse binden; tinyproxy selbst kennt kein IP_FREEBIND.
#    Das "+" lässt NUR diese Prüfung ausserhalb der Sandbox laufen: `ip` fragt die Adressen über
#    Netlink ab, und AF_NETLINK verbietet RestrictAddressFamilies (unten). Ohne "+" scheiterte die
#    Prüfung an der Sandbox statt an der fehlenden Adresse, und der Vermittler startete nie
#    (gemessen auf dem Pi: "Cannot open netlink socket"). Netlink stattdessen für tinyproxy zu
#    erlauben, gäbe dem Dienst selbst einen Weg, den er nie braucht; die Prüfung liest nur.
#  - User=tinyproxy, Port 8888 > 1024: er braucht kein root, also CapabilityBoundingSet= leer.
#  - ProtectSystem=strict, ProtectHome, PrivateTmp, PrivateDevices (aus dem Paket): er schreibt
#    nichts (Log geht ins Journal, keine PID-Datei) und liest nur /etc/moneymanager.
#  - RestrictAddressFamilies: IPv4/IPv6 für den Verkehr, AF_UNIX für das Journal.
#  - SystemCallFilter=@system-service, MemoryDenyWriteExecute, NoNewPrivileges, Protect*,
#    Restrict*, LockPersonality: Standardhärtung für einen Dienst ohne besondere Ansprüche.
#  - UMask=0077: was er je anlegte, gehörte nur ihm.
# Nicht gesetzt: IPAddressDeny (er muss die Banken erreichen, deren Adressen wechseln),
# PrivateNetwork (er soll ja ins Netz) und PrivateUsers (bräuchte Rechte, die er nicht hat).
cat > /etc/systemd/system/tinyproxy.service.d/moneymanager.conf <<'CONF'
# Moneymanager-Härtung (server/haertung/einrichten.sh): nicht von Hand ändern.
[Unit]
After=docker.service moneymanager-sperre.service
PartOf=docker.service
StartLimitIntervalSec=0

[Service]
User=tinyproxy
Group=tinyproxy
ExecStart=
ExecStart=/usr/bin/tinyproxy -d -c /etc/moneymanager/vermittler.conf
ExecStartPre=+/bin/sh -c 'ip -4 -o addr show dev br-moneymanager | grep -q "inet 172.30.99.1/"'
Restart=on-failure
RestartSec=5
CapabilityBoundingSet=
AmbientCapabilities=
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
LockPersonality=yes
MemoryDenyWriteExecute=yes
SystemCallFilter=@system-service
SystemCallErrorNumber=EPERM
UMask=0077
CONF
systemctl daemon-reload
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq tinyproxy iproute2 >/dev/null
install -m 755 "$HIER/moneymanager-vermittler-pruefen" /usr/local/sbin/moneymanager-vermittler-pruefen
systemctl enable tinyproxy >/dev/null 2>&1
# Neu starten, aber nicht darauf warten: ohne Brücke (Docker läuft noch nicht) scheitert der
# Start und wird wiederholt, bis `docker compose up` sie angelegt hat (unten, Prüfung).
systemctl restart --no-block tinyproxy

echo "== Ablage: Einrichtung gehört root, Schlüssel und Daten nur dem Server"
# Die compose.yaml gehört root: sonst schriebe ein Prozess deines Benutzers sie zwischen zwei
# Aktualisierungen um, und das nächste `sudo moneymanager-aktualisieren` übernähme es.
chown root:root "$ORT" "$ORT/compose.yaml"
chmod 755 "$ORT"
chmod 644 "$ORT/compose.yaml"
install -d -o "$NUTZER" -g "$NUTZER" -m 700 "$ORT/eingang"
install -d -o root -g root -m 700 "$ORT/sicherungen"
if [ -d "$ORT/geheim" ]; then
  chown -R "$UID_SERVER:$UID_SERVER" "$ORT/geheim"
  chmod 700 "$ORT/geheim"
  find "$ORT/geheim" -type f -exec chmod 400 {} +
fi
if docker volume inspect moneymanager_daten >/dev/null 2>&1; then
  bild="$(sed -n 's/^ *image: *//p' "$ORT/compose.yaml" | head -n1)"
  docker run --rm --network none --user 0 --entrypoint sh -v moneymanager_daten:/daten "$bild" \
    -c "chown -R $UID_SERVER:$UID_SERVER /daten && chmod 700 /daten && find /daten -type f -exec chmod 600 {} +"
fi

echo "== Werkzeuge: aktualisieren, Geräte, Passwort und Umziehen, alle nur mit sudo"
install -m 755 "$HIER/moneymanager-aktualisieren" /usr/local/sbin/moneymanager-aktualisieren
install -m 755 "$HIER/moneymanager-geraete" /usr/local/sbin/moneymanager-geraete
install -m 755 "$HIER/moneymanager-passwort" /usr/local/sbin/moneymanager-passwort
install -m 755 "$HIER/moneymanager-umziehen" /usr/local/sbin/moneymanager-umziehen

echo "== Docker nur noch mit sudo"
# Die Gruppe docker ist root ohne Passwort. Wirkt ab der nächsten Anmeldung von $NUTZER.
if id -nG "$NUTZER" | tr ' ' '\n' | grep -qx docker; then
  gpasswd -d "$NUTZER" docker >/dev/null
  echo "   $NUTZER ist nicht mehr in der Gruppe docker (gilt ab der nächsten Anmeldung)."
fi

echo "== Prüfung"
systemctl is-active unattended-upgrades auditd moneymanager-sperre
auditctl -l | grep -E 'mm_|ssh_' || echo "   auditd-Regeln fehlen!"
nft list table inet moneymanager | grep -c 'br-moneymanager' | sed 's/^/   Sperrregeln: /'
[ -f /etc/ssh/sshd_config.d/10-haertung.conf ] && sshd -T | grep -E '^(passwordauthentication|permitrootlogin|allowusers) '
docker compose -f "$ORT/compose.yaml" up -d >/dev/null 2>&1
# Der Vermittler bindet erst, wenn Docker die Brücke angelegt hat; er probiert alle 5 Sekunden.
i=0
until systemctl is-active --quiet tinyproxy || [ "$i" -ge 30 ]; do i=$((i + 1)); sleep 2; done
systemctl is-active tinyproxy || echo "   Vermittler läuft NICHT: journalctl -u tinyproxy"
lauscher="$(ss -Hltn 'sport = :8888' | awk '{print $4}' | sort -u | tr '\n' ' ')"
if [ "$lauscher" = "172.30.99.1:8888 " ]; then
  echo "   Vermittler lauscht nur auf 172.30.99.1:8888"
else
  echo "   Vermittler lauscht auf: '${lauscher}' (erwartet nur 172.30.99.1:8888)!"
fi
echo "   Weg prüfen: sudo moneymanager-vermittler-pruefen"
echo "Fertig. Server: $(docker compose -f "$ORT/compose.yaml" ps --format '{{.Status}}')"
