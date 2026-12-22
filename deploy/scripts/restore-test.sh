#!/usr/bin/env bash
# Proves that the newest backup can be restored, without touching the live database: decrypts the
# newest rgnotas-db-*.dump.gpg in BACKUP_DIR, restores it into a scratch database inside the
# postgres container, counts companies and invoices, then drops the scratch database.
# Run once a month (or after changing the backup): deploy/scripts/restore-test.sh
# Same settings as backup.sh (environment or /etc/rgnotas-backup.env).
set -Eeuo pipefail
[[ -r /etc/rgnotas-backup.env ]] && set -a && . /etc/rgnotas-backup.env && set +a

RGNOTAS_DIR="${RGNOTAS_DIR:-/opt/rgnotas}"
ENV_FILE="${ENV_FILE:-$RGNOTAS_DIR/deploy/.env}"
COMPOSE="${COMPOSE:-docker compose --env-file $ENV_FILE -f $RGNOTAS_DIR/deploy/docker-compose.yml}"
PG_SERVICE="${PG_SERVICE:-postgres}"
PG_USER="${PG_USER:-rgnotas}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/rgnotas}"
SCRATCH_DB="${SCRATCH_DB:-rgnotas_restore_test}"

log() { printf '%s restore-test: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
fail() { log "ERRO: $*"; exit 1; }

[[ -r "${BACKUP_PASSPHRASE_FILE:-}" ]] || fail "BACKUP_PASSPHRASE_FILE não definido ou ilegível"
[[ "$SCRATCH_DB" =~ ^[a-z_][a-z0-9_]*$ && "$SCRATCH_DB" == *restore* ]] || fail "SCRATCH_DB precisa conter 'restore' (proteção contra apagar o banco real)"
DUMP_GPG="$(ls -1t "$BACKUP_DIR"/rgnotas-db-*.dump.gpg 2>/dev/null | head -n 1 || true)"
[[ -n "$DUMP_GPG" ]] || fail "nenhum backup em $BACKUP_DIR"
WORK="$(mktemp -d)"
trap 'rm -rf -- "$WORK"; $COMPOSE exec -T "$PG_SERVICE" dropdb -U "$PG_USER" --if-exists "$SCRATCH_DB" >/dev/null 2>&1 || true' EXIT

log "1/4 descriptografando $(basename "$DUMP_GPG")"
gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$BACKUP_PASSPHRASE_FILE" \
  -o "$WORK/db.dump" -d "$DUMP_GPG" || fail "não foi possível descriptografar (senha errada?)"

log "2/4 criando o banco de teste $SCRATCH_DB"
$COMPOSE exec -T "$PG_SERVICE" dropdb -U "$PG_USER" --if-exists "$SCRATCH_DB"
$COMPOSE exec -T "$PG_SERVICE" createdb -U "$PG_USER" "$SCRATCH_DB"

log "3/4 restaurando"
$COMPOSE exec -T "$PG_SERVICE" pg_restore -U "$PG_USER" -d "$SCRATCH_DB" --no-owner --no-acl --exit-on-error <"$WORK/db.dump" \
  || fail "pg_restore falhou: este backup não pode ser restaurado"

log "4/4 conferindo"
count() {
  $COMPOSE exec -T "$PG_SERVICE" psql -U "$PG_USER" -d "$SCRATCH_DB" -tAc "SELECT count(*) FROM rgnotas.$1" | tr -d '[:space:]'
}
COMPANIES="$(count nfse_companies)" || fail "tabela nfse_companies não encontrada"
MIGRATIONS="$(count migrations)" || fail "tabela migrations não encontrada"
[[ "$MIGRATIONS" =~ ^[0-9]+$ && "$MIGRATIONS" -gt 0 ]] || fail "backup sem migrações: está vazio?"
log "ok: $COMPANIES empresa(s), $MIGRATIONS migração(ões); banco de teste apagado"
