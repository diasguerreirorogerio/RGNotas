#!/usr/bin/env bash
# Tests for backup.sh with a fake "docker compose" and a fake rclone; gpg is real, so the
# encryption is checked by decrypting what the script wrote.
# Run: deploy/scripts/backup.test.sh
set -Eeuo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT="$HERE/backup.sh"
ROOT="$(mktemp -d)"
trap 'rm -rf -- "$ROOT"' EXIT
PASSED=0

fail() { echo "FALHOU: $*" >&2; exit 1; }
ok() { PASSED=$((PASSED + 1)); echo "ok - $*"; }

setup() { # fresh sandbox per test
  T="$ROOT/$1"; mkdir -p "$T/bin" "$T/deploy" "$T/remote"
  printf 'SECRETS_ENCRYPTION_KEY=segredo-de-teste\nSTORAGE_S3_BUCKET="rgnotas-files"\nSTORAGE_S3_ENDPOINT=http://127.0.0.1:3900\nSTORAGE_S3_REGION=garage\nSTORAGE_S3_ACCESS_KEY_ID=id\nSTORAGE_S3_SECRET_ACCESS_KEY=key\n' >"$T/deploy/.env"
  printf 'senha-do-backup-de-teste\n' >"$T/pass"
  # Fake compose: pg_dump prints a fixed body; pg_restore --list prints a TOC (TOC_MODE=empty: no data).
  cat >"$T/bin/fake-compose" <<'FAKE'
#!/usr/bin/env bash
echo "compose $*" >>"$CALLS"
case "$*" in
  *pg_dump*) printf 'PGDMP-conteudo-do-banco' ;;
  *"pg_restore --list"*)
    cat >/dev/null
    echo '; Archive created'
    [[ "${TOC_MODE:-}" == empty ]] || echo '3456; 0 16400 TABLE DATA public invoice rgnotas' ;;
  *) exit 2 ;;
esac
FAKE
  # Fake rclone: "remote:path" maps to $REMOTE_ROOT/path; only the calls the script makes.
  cat >"$T/bin/rclone" <<'FAKE'
#!/usr/bin/env bash
echo "rclone $* | src_endpoint=${RCLONE_CONFIG_RGNSRC_ENDPOINT:-} src_key=${RCLONE_CONFIG_RGNSRC_ACCESS_KEY_ID:-}" >>"$CALLS"
map() { case "$1" in *:*) echo "$REMOTE_ROOT/${1#*:}" ;; *) echo "$1" ;; esac; }
args=(); for a in "$@"; do [[ "$a" == --* ]] || args+=("$a"); done
case "$1" in
  copy) [[ "${args[1]}" == rgnsrc:* ]] && exit 0; mkdir -p "$(map "${args[2]}")"; cp "${args[1]}" "$(map "${args[2]}")" ;;
  check|delete) exit 0 ;;
  *) exit 2 ;;
esac
FAKE
  chmod +x "$T/bin/fake-compose" "$T/bin/rclone"
  export CALLS="$T/calls" REMOTE_ROOT="$T/remote" TOC_MODE=""
  : >"$CALLS"
}

run() { # extra VAR=value pairs override the defaults
  env -i PATH="$T/bin:/usr/bin:/bin" HOME="$T" CALLS="$CALLS" REMOTE_ROOT="$REMOTE_ROOT" TOC_MODE="$TOC_MODE" \
    BACKUP_CONFIG_FILE=/nonexistent ENV_FILE="$T/deploy/.env" COMPOSE="$T/bin/fake-compose" \
    BACKUP_DIR="$T/backups" BACKUP_PASSPHRASE_FILE="$T/pass" "$@" bash "$SCRIPT" >"$T/out" 2>&1
}

decrypt() { gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$T/pass" -d "$1"; }

# 1. Full run with a destination
setup full
run BACKUP_REMOTE=bkp:rgnotas || { cat "$T/out"; fail "a execução completa deveria passar"; }
db="$(ls "$T/backups"/rgnotas-db-*.dump.gpg)"; envf="$(ls "$T/backups"/rgnotas-env-*.tar.gpg)"
[[ "$(decrypt "$db")" == "PGDMP-conteudo-do-banco" ]] || fail "o dump cifrado não abre com a senha"
decrypt "$envf" | tar -xOf - .env | grep -q 'SECRETS_ENCRYPTION_KEY=segredo-de-teste' || fail "o .env cifrado não abre"
grep -q 'segredo-de-teste' "$envf" && fail "o .env foi gravado sem cifrar"
[[ "$(stat -c %a "$T/backups")" == 700 ]] || fail "a pasta de backup deveria ser 700"
[[ "$(stat -c %a "$db")" == 600 ]] || fail "o arquivo cifrado deveria ser 600"
ls "$T/remote/rgnotas/banco/" | grep -q '^rgnotas-db-.*\.dump\.gpg$' || fail "o banco não chegou ao destino"
ls "$T/remote/rgnotas/env/" | grep -q '^rgnotas-env-.*\.tar\.gpg$' || fail "o .env não chegou ao destino"
grep -q 'rclone copy --fast-list rgnsrc:rgnotas-files bkp:rgnotas/arquivos/' "$CALLS" || fail "os arquivos do bucket não foram copiados"
grep -q 'src_endpoint=http://127.0.0.1:3900 src_key=id' "$CALLS" || fail "o bucket não foi lido do .env"
grep -q 'rclone sync' "$CALLS" && fail "o bucket nunca deve ser sincronizado (apaga no destino)"
[[ -s "$T/backups/last-success" ]] || fail "last-success não foi gravado"
[[ -z "$(ls -A "$T/backups" | grep '^\.tmp-' || true)" ]] || fail "a pasta temporária ficou para trás"
ok "copia banco e .env cifrados, envia ao destino e copia o bucket"

# 2. Local retention deletes only old backup files
setup retention
mkdir -p "$T/backups"
touch -d '20 days ago' "$T/backups/rgnotas-db-20200101-000000.dump.gpg" "$T/backups/rgnotas-env-20200101-000000.tar.gpg" "$T/backups/outro-arquivo.txt"
touch -d '3 days ago' "$T/backups/rgnotas-db-20200102-000000.dump.gpg"
run || { cat "$T/out"; fail "a execução com retenção deveria passar"; }
[[ ! -e "$T/backups/rgnotas-db-20200101-000000.dump.gpg" ]] || fail "o dump antigo não foi apagado"
[[ ! -e "$T/backups/rgnotas-env-20200101-000000.tar.gpg" ]] || fail "o .env antigo não foi apagado"
[[ -e "$T/backups/rgnotas-db-20200102-000000.dump.gpg" ]] || fail "um dump recente foi apagado"
[[ -e "$T/backups/outro-arquivo.txt" ]] || fail "um arquivo que não é backup foi apagado"
grep -q 'AVISO: BACKUP_REMOTE vazio' "$T/out" || fail "sem destino, deveria avisar"
grep -q '^rclone' "$CALLS" && fail "sem destino, o rclone não deveria rodar"
ok "apaga só backups antigos e avisa quando não há destino"

# 3. Refuses to run without a passphrase
setup nopass
run BACKUP_PASSPHRASE_FILE= && fail "sem senha deveria falhar"
grep -q 'BACKUP_PASSPHRASE_FILE não definido' "$T/out" || fail "a mensagem de erro da senha mudou"
[[ ! -d "$T/backups" ]] || fail "sem senha não deveria criar nada"
ok "recusa rodar sem arquivo de senha"

# 4. A dump without table data is refused and nothing is kept or sent
setup emptydump
TOC_MODE=empty
run BACKUP_REMOTE=bkp:rgnotas && fail "dump sem dados deveria falhar"
grep -q 'dump sem dados de tabelas' "$T/out" || fail "a mensagem do dump vazio mudou"
[[ -z "$(ls "$T/backups" | grep '\.gpg$' || true)" ]] || fail "um dump ruim foi guardado"
grep -q '^rclone' "$CALLS" && fail "um dump ruim foi enviado"
[[ ! -e "$T/backups/last-success" ]] || fail "falha não pode gravar last-success"
ok "recusa um dump sem dados"

# 5. Relative BACKUP_DIR is refused (it is the only folder the script deletes in)
setup relative
run BACKUP_DIR=backups && fail "pasta relativa deveria falhar"
grep -q 'caminho absoluto' "$T/out" || fail "a mensagem da pasta mudou"
ok "recusa BACKUP_DIR relativo"

echo "$PASSED testes passaram"
