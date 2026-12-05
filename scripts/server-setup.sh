#!/usr/bin/env bash
# Einmalige Einrichtung eines frischen Ubuntu-24.04-Servers fuer den Trading-Bot.
# Aufruf auf dem Server als root:  bash server-setup.sh
set -euo pipefail

export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get upgrade -y
apt-get install -y ca-certificates curl unattended-upgrades fail2ban ufw

# Docker (offizielles Repository)
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
. /etc/os-release
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
  > /etc/apt/sources.list.d/docker.list
apt-get update -y
apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
systemctl enable --now docker

# SSH nur mit Schluessel
sed -i 's/^#\?PasswordAuthentication .*/PasswordAuthentication no/' /etc/ssh/sshd_config
systemctl reload ssh || systemctl reload sshd

# Lokale Firewall: nur SSH von aussen (Bot-Ports sind ohnehin nur an 127.0.0.1 gebunden)
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw --force enable

# Automatische Sicherheitsupdates
dpkg-reconfigure -f noninteractive unattended-upgrades

# Zeitzone fuer lesbare Logs
timedatectl set-timezone Europe/Zurich

mkdir -p /opt/tradingbot
# Hinweis: Nach dem Kopieren des Bot-Ordners: chown -R 1000:1000 /opt/tradingbot/user_data
# (Freqtrade-Container laeuft als ftuser, uid 1000)
echo "FERTIG: Docker $(docker --version)"
