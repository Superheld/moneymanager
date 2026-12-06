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

echo "== Werkzeuge: aktualisieren, Geräte und Passwort, alle nur mit sudo"
install -m 755 "$HIER/moneymanager-aktualisieren" /usr/local/sbin/moneymanager-aktualisieren
install -m 755 "$HIER/moneymanager-geraete" /usr/local/sbin/moneymanager-geraete
install -m 755 "$HIER/moneymanager-passwort" /usr/local/sbin/moneymanager-passwort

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
echo "Fertig. Server: $(docker compose -f "$ORT/compose.yaml" ps --format '{{.Status}}')"
