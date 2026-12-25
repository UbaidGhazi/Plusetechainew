#!/usr/bin/env bash
# Puts the newest Deskavo code from GitHub online (docs/aws-deploy.md):
#   sudo bash /opt/deskavo/current/deploy/aws/update.sh            newest master
#   sudo bash /opt/deskavo/current/deploy/aws/update.sh <commit>   one exact version
#   LAUNCH=yes sudo -E bash .../update.sh                          the public launch: search engines may list the site
# It builds next to the running version and switches only when the build is good. If the new version
# does not answer, the old one comes back. The switch restarts the API, which ends calls in progress.
set -euo pipefail

ROOT=/opt/deskavo
KEEP=3

as_app() { runuser -u deskavo -- env HOME=/var/lib/deskavo "$@"; }

healthy() {
  for _ in $(seq 1 40); do
    if curl -fsS -m 3 -o /dev/null http://127.0.0.1:3001/api/health; then return 0; fi
    sleep 1
  done
  return 1
}

main() {
  if [[ $EUID -ne 0 ]]; then echo "Run this with sudo." >&2; exit 1; fi

  # Names of the required settings that are still empty. Never prints a value.
  local missing=()
  for name in DATABASE_URL INQUIRY_BUSINESS_ID; do
    grep -qE "^${name}=.+" /etc/deskavo/api.env || missing+=("$name")
  done
  if ((${#missing[@]})); then
    echo "Fill in ${missing[*]} first: sudo nano /etc/deskavo/api.env" >&2
    exit 1
  fi

  # A launched site stays launched on later updates.
  if [[ "${LAUNCH:-}" == yes ]]; then touch /etc/deskavo/launched; fi
  local stage=staging
  if [[ -f /etc/deskavo/launched ]]; then stage=production; fi

  local domain sha release previous
  domain="$(cat /etc/deskavo/domain)"
  as_app git -C "$ROOT/repo.git" fetch --quiet --prune origin '+refs/heads/*:refs/heads/*'
  sha="$(as_app git -C "$ROOT/repo.git" rev-parse --verify "${1:-master}^{commit}")"
  release="$ROOT/releases/$(date -u +%Y%m%d-%H%M%S)-${sha:0:7}"
  previous="$(readlink -f "$ROOT/current" 2>/dev/null || true)"

  echo "== Building ${sha:0:7} for https://$domain ($stage). This takes a few minutes."
  as_app mkdir "$release"
  as_app git -C "$ROOT/repo.git" archive "$sha" | as_app tar -x -C "$release"
  cd "$release"
  as_app npm ci --no-audit --no-fund
  as_app NODE_OPTIONS=--max-old-space-size=1536 VITE_APP_ENV="$stage" VITE_SITE_URL="https://$domain" npm run build
  as_app npm run check:built
  if [[ -d apps/server ]]; then
    dpkg -s python3-venv >/dev/null 2>&1 || { apt-get update -q; DEBIAN_FRONTEND=noninteractive apt-get install -y -q python3-venv; }
    as_app python3 -m venv apps/server/.venv
    as_app apps/server/.venv/bin/pip install --quiet --no-cache-dir --only-binary :all: -r apps/server/requirements.txt
    (cd apps/server && as_app .venv/bin/python -m app --env-file /etc/deskavo/api.env --check)
    install -m 644 deploy/aws/deskavo-api.service /etc/systemd/system/deskavo-api.service
    systemctl daemon-reload
  fi

  echo "== Switching to the new version"
  ln -sfn "$release" "$ROOT/current"
  systemctl restart deskavo-api || true
  if ! healthy; then
    echo "The new version does not answer. Its last messages:" >&2
    journalctl -u deskavo-api -n 25 --no-pager -o cat >&2 || true
    if [[ -n "$previous" && -d "$previous" ]]; then
      ln -sfn "$previous" "$ROOT/current"
      systemctl restart deskavo-api
      if healthy; then echo "The previous version is back online." >&2; else echo "The previous version does not answer either." >&2; fi
    fi
    exit 1
  fi
  systemctl reload caddy

  # Keep the last few versions, always including the one online.
  local old
  while read -r old; do
    if [[ "$old" == "$ROOT/releases/"?* && "$old" != "$release" ]]; then rm -rf -- "$old"; fi
  done < <(find "$ROOT/releases" -mindepth 1 -maxdepth 1 -type d | sort -r | tail -n +$((KEEP + 1)))

  echo "Online: https://$domain (version ${sha:0:7})"
}

main "$@"
