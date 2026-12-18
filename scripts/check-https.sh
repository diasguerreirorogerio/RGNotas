#!/usr/bin/env bash
# Checks that each domain of an install is only reachable over HTTPS:
#   - http://<domain>/ answers 301/302/307/308 to https://<same domain>/...
#   - https://<domain>/ answers and sends Strict-Transport-Security with max-age >= 1 year.
# Usage: scripts/check-https.sh rgnotas.example.com api.rgnotas.example.com
# Exit 0 when every domain passes, 1 otherwise. Read-only: it only makes GET/HEAD requests.
# HTTP_BASE / HTTPS_BASE (tests only) replace "http://<domain>" / "https://<domain>".
set -uo pipefail
[[ $# -gt 0 ]] || { echo "uso: $0 dominio [dominio...]" >&2; exit 2; }
MIN_AGE=31536000
FAILED=0

for domain in "$@"; do
  http_url="${HTTP_BASE:-http://$domain}/"
  https_url="${HTTPS_BASE:-https://$domain}/"

  read -r code location < <(curl -sS -o /dev/null -m 15 -w '%{http_code} %{redirect_url}\n' "$http_url" 2>/dev/null || echo "000 ")
  case "$code" in
    301|302|307|308)
      if [[ "$location" == "https://$domain"/* || "$location" == "https://$domain" ]]; then
        echo "ok   $domain: http redireciona para https ($code)"
      else
        echo "ERRO $domain: http redireciona para outro lugar: ${location:-sem Location}"; FAILED=1
      fi ;;
    000) echo "ERRO $domain: http não respondeu"; FAILED=1 ;;
    *) echo "ERRO $domain: http responde $code sem redirecionar para https"; FAILED=1 ;;
  esac

  headers="$(curl -sS -I -m 15 ${CURL_HTTPS_OPTS:-} "$https_url" 2>/dev/null)"
  if [[ -z "$headers" ]]; then
    echo "ERRO $domain: https não respondeu"; FAILED=1; continue
  fi
  hsts="$(printf '%s\n' "$headers" | tr -d '\r' | grep -i '^strict-transport-security:' | head -1)"
  age="$(printf '%s' "$hsts" | grep -oiE 'max-age=[0-9]+' | cut -d= -f2)"
  if [[ -n "$age" && "$age" -ge "$MIN_AGE" ]]; then
    echo "ok   $domain: https envia HSTS (max-age=$age)"
  else
    echo "ERRO $domain: https sem HSTS de pelo menos 1 ano${hsts:+ ($hsts)}"; FAILED=1
  fi
done
exit "$FAILED"
