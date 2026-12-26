#!/usr/bin/env bash
# Gives the running server its own address, next to its IP address (the phone company may still use that one):
#   sudo bash domain.sh deskavo.ca
# First point the address to this server (an A record). Then this gets the HTTPS certificate, sends www to the
# address, and uses it for the links in emails and for paying. Run update.sh afterwards: the website holds its address.
set -euo pipefail

main() {
  local domain="${1:-}" here ip points new
  if [[ $EUID -ne 0 ]]; then echo "Run this with sudo." >&2; exit 1; fi
  if [[ ! "$domain" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]]; then
    echo "Give the address, without https://. Example: sudo bash domain.sh deskavo.ca" >&2
    exit 1
  fi
  here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  ip="$(curl -4 -fsS -m 10 https://checkip.amazonaws.com)"
  # Asked at the domain's own name server, so an old answer kept elsewhere does not count.
  points="$(dig +short A "$domain" "@$(dig +short NS "$(sed -E 's/.*\.([^.]+\.[^.]+)$/\1/' <<<"$domain")" | head -n 1)" | tail -n 1)"
  if [[ "$points" != "$ip" ]]; then
    echo "$domain points to ${points:-nothing}, not to this server ($ip). Change its A record first." >&2
    exit 1
  fi

  new="$(mktemp)"
  {
    printf '{\n\tdefault_sni %s\n}\n\n' "$ip"
    sed "s/__DOMAIN__/$domain/g" "$here/Caddyfile"
    printf '\nwww.%s {\n\tredir https://%s{uri} permanent\n}\n\n' "$domain" "$domain"
    # The bare IP address: certificates for one last six days and renew by themselves.
    sed "s/^__DOMAIN__ {/$ip {\n\ttls {\n\t\tissuer acme {\n\t\t\tprofile shortlived\n\t\t}\n\t}\n/" "$here/Caddyfile"
  } > "$new"
  caddy validate --config "$new" --adapter caddyfile
  cp /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.$(date -u +%Y%m%d-%H%M%S)"
  install -m 644 "$new" /etc/caddy/Caddyfile
  rm -f "$new"
  systemctl reload caddy

  echo "$domain" > /etc/deskavo/domain
  # The links in emails, and the address the phone company calls back for the sound of each call.
  for name in DASHBOARD_URL VOICE_PUBLIC_URL; do
    sed -i "s#^$name=.*#$name=https://$domain#" /etc/deskavo/api.env
    grep -q "^$name=" /etc/deskavo/api.env || echo "$name=https://$domain" >> /etc/deskavo/api.env
  done

  for _ in $(seq 1 30); do
    if curl -fsS -m 5 -o /dev/null "https://$domain/api/health"; then
      echo "Ready: https://$domain. Now run update.sh."
      return
    fi
    sleep 2
  done
  echo "https://$domain does not answer yet. See: journalctl -u caddy -n 30 --no-pager" >&2
  exit 1
}

main "$@"
