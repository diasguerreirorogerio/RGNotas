#!/usr/bin/env bash
# Tests for check-https.sh against small local HTTP servers (no network needed).
# Run: scripts/check-https.test.sh
set -Eeuo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TMP="$(mktemp -d)"
PIDS=()
cleanup() { for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null || true; done; rm -rf -- "$TMP"; }
trap cleanup EXIT

# One server, many behaviours: the first path segment chooses the answer.
cat >"$TMP/server.py" <<'PY'
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
MODE = sys.argv[2]
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def answer(self, body):
        if MODE == "redirect":
            self.send_response(308); self.send_header("Location", "https://app.test/"); self.end_headers()
        elif MODE == "redirect-elsewhere":
            self.send_response(301); self.send_header("Location", "https://evil.test/"); self.end_headers()
        elif MODE == "default-page":
            self.send_response(200); self.end_headers(); body and self.wfile.write(b"Apache2 Default Page")
        elif MODE == "hsts":
            self.send_response(200); self.send_header("Strict-Transport-Security", "max-age=31536000; includeSubDomains"); self.end_headers()
        elif MODE == "short-hsts":
            self.send_response(200); self.send_header("Strict-Transport-Security", "max-age=300"); self.end_headers()
        elif MODE == "no-hsts":
            self.send_response(200); self.end_headers()
    def do_GET(self): self.answer(True)
    def do_HEAD(self): self.answer(False)
HTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
PY

declare -A PORT
n=0
for mode in redirect redirect-elsewhere default-page hsts short-hsts no-hsts; do
  port=$((18400 + n)); n=$((n + 1)); PORT[$mode]=$port
  python3 "$TMP/server.py" "$port" "$mode" & PIDS+=($!)
done
for mode in "${!PORT[@]}"; do
  for _ in $(seq 50); do curl -s -o /dev/null "http://127.0.0.1:${PORT[$mode]}/" && break; sleep 0.1; done
done

PASSED=0
check() { # $1 name, $2 expected exit, $3 http mode, $4 https mode, $5 expected text
  local out code=0
  out="$(HTTP_BASE="http://127.0.0.1:${PORT[$3]}" HTTPS_BASE="http://127.0.0.1:${PORT[$4]}" "$HERE/check-https.sh" app.test)" || code=$?
  [[ "$code" == "$2" ]] || { echo "$out"; echo "FALHOU: $1 (saída $code, esperada $2)" >&2; exit 1; }
  grep -q -- "$5" <<<"$out" || { echo "$out"; echo "FALHOU: $1 (sem \"$5\")" >&2; exit 1; }
  PASSED=$((PASSED + 1)); echo "ok - $1"
}

check "redireciona e envia HSTS" 0 redirect hsts "https envia HSTS (max-age=31536000)"
check "página padrão do Apache no http" 1 default-page hsts "http responde 200 sem redirecionar"
check "redireciona para outro domínio" 1 redirect-elsewhere hsts "redireciona para outro lugar"
check "HSTS curto demais" 1 redirect short-hsts "sem HSTS de pelo menos 1 ano"
check "sem HSTS" 1 redirect no-hsts "sem HSTS de pelo menos 1 ano"
out="$("$HERE/check-https.sh" 2>&1)" && { echo "FALHOU: sem domínio deveria sair com erro" >&2; exit 1; }
grep -q "uso:" <<<"$out" || { echo "FALHOU: sem domínio deveria mostrar o uso" >&2; exit 1; }
PASSED=$((PASSED + 1)); echo "ok - sem domínio mostra o uso"
echo "$PASSED testes passaram"
