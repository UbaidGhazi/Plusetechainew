#!/usr/bin/env bash
# Prepares a new Ubuntu 24.04 server for Deskavo (docs/aws-deploy.md). Run once, as root:
#   sudo bash setup.sh app.deskavo.ca
# Running it again is safe: it keeps the secrets file and only repeats the setup.
# It installs Node.js, Python tools, Caddy (HTTPS) and the Deskavo service. It does not start Deskavo:
# fill in /etc/deskavo/api.env, then run update.sh.
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/UbaidGhazi/Plusetechainew.git}"
ROOT=/opt/deskavo

main() {
  local domain="${1:-}"
  if [[ $EUID -ne 0 ]]; then echo "Run this with sudo." >&2; exit 1; fi
  if [[ ! "$domain" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]]; then
    echo "Give the website address, without https://. Example: sudo bash setup.sh app.deskavo.ca" >&2
    exit 1
  fi
  local here
  here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  export DEBIAN_FRONTEND=noninteractive

  echo "== 1/5 Extra memory for builds (2 GB swap)"
  if ! swapon --show=NAME --noheadings | grep -qx /swapfile; then
    if [[ ! -f /swapfile ]]; then
      fallocate -l 2G /swapfile
      chmod 600 /swapfile
      mkswap /swapfile >/dev/null
    fi
    swapon /swapfile
  fi
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab

  echo "== 2/5 Node.js 24, git and Caddy"
  apt-get update -q
  apt-get install -y -q ca-certificates curl git gnupg debian-keyring debian-archive-keyring apt-transport-https unattended-upgrades python3-venv
  if ! node --version 2>/dev/null | grep -q '^v24\.'; then
    curl -fsSL https://deb.nodesource.com/setup_24.x -o /tmp/nodesource_setup.sh
    bash /tmp/nodesource_setup.sh
    apt-get install -y -q nodejs
  fi
  if ! command -v caddy >/dev/null; then
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --batch --yes --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
    chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -q
    apt-get install -y -q caddy
  fi

  echo "== 3/5 The deskavo user and its folders"
  id deskavo >/dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/deskavo --shell /usr/sbin/nologin deskavo
  install -d -o deskavo -g deskavo -m 755 "$ROOT" "$ROOT/releases"
  install -d -o root -g deskavo -m 750 /etc/deskavo
  [[ -d "$ROOT/repo.git" ]] || runuser -u deskavo -- git clone --quiet --bare "$REPO_URL" "$ROOT/repo.git"

  echo "== 4/5 Settings"
  echo "$domain" > /etc/deskavo/domain
  if [[ ! -f /etc/deskavo/api.env ]]; then
    sed "s/__DOMAIN__/$domain/g" "$here/api.env.example" > /etc/deskavo/api.env
  fi
  # Secrets: root may change them, the service may read them, nobody else sees them.
  chown root:deskavo /etc/deskavo/api.env
  chmod 640 /etc/deskavo/api.env

  echo "== 5/5 The service and HTTPS"
  install -m 644 "$here/deskavo-api.service" /etc/systemd/system/deskavo-api.service
  sed "s/__DOMAIN__/$domain/g" "$here/Caddyfile" > /etc/caddy/Caddyfile
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
  systemctl daemon-reload
  systemctl enable --quiet deskavo-api caddy
  systemctl restart caddy

  echo
  echo "Ready. Next:"
  echo "  1. sudo nano /etc/deskavo/api.env     (fill in the empty lines)"
  echo "  2. sudo bash $here/update.sh"
}

main "$@"
