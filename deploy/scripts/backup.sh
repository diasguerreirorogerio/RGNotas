#!/usr/bin/env bash
# Daily backup of an RGNotas install: the Postgres database, the deploy .env (it holds
# SECRETS_ENCRYPTION_KEY and NFSE_MASTER_KEY, without which the certificates and secrets saved in
# the database cannot be read) and, optionally, the invoice files (PDF/XML) in the S3 bucket.
#
# Everything leaves the server encrypted. Steps:
#   1. pg_dump (custom format) inside the postgres container, checked with pg_restore --list;
#   2. a tar of the .env;
#   3. both encrypted with GPG (AES-256, passphrase file kept OUTSIDE the backup);
#   4. old local copies removed after BACKUP_KEEP_DAYS;
#   5. copy to BACKUP_REMOTE with rclone (any rclone remote: S3, Backblaze B2, Google Drive,
#      another server over SFTP...), and the bucket files copied (never deleted) to BACKUP_REMOTE/arquivos;
#   6. a status file and, if set, a ping to BACKUP_HEALTHCHECK_URL (only on success).
#
# Settings (environment or /etc/rgnotas-backup.env, see deploy/BACKUP.md):
#   RGNOTAS_DIR              repository root on the server            (default: /opt/rgnotas)
#   ENV_FILE                 deploy .env                              (default: $RGNOTAS_DIR/deploy/.env)
#   COMPOSE                  command that reaches the stack           (default: docker compose --env-file $ENV_FILE -f $RGNOTAS_DIR/deploy/docker-compose.yml)
#   PG_SERVICE               compose service of Postgres              (default: postgres)
#   REDIS_SERVICE            compose service of Redis (panel notice)  (default: redis)
#   PG_USER / PG_DATABASE    database user and name                   (default: rgnotas / rgnotas_dev)
#   BACKUP_DIR               local folder, mode 700                   (default: /var/backups/rgnotas)
#   BACKUP_KEEP_DAYS         days of local copies                     (default: 14)
#   BACKUP_PASSPHRASE_FILE   GPG passphrase file, mode 600            (required)
#   BACKUP_REMOTE            rclone destination, e.g. b2:rgnotas-bkp  (empty = local only, with a warning)
#   BACKUP_REMOTE_KEEP_DAYS  days kept at the destination             (default: 30; 0 = never delete there)
#   BACKUP_FILES             1 = also copy the bucket files           (default: 1 when BACKUP_REMOTE is set)
#   BACKUP_HEALTHCHECK_URL   URL pinged after a full success          (optional)
set -Eeuo pipefail
umask 077

CONFIG_FILE="${BACKUP_CONFIG_FILE:-/etc/rgnotas-backup.env}"
if [[ -r "$CONFIG_FILE" ]]; then
  # shellcheck disable=SC1090
  set -a; . "$CONFIG_FILE"; set +a
fi

RGNOTAS_DIR="${RGNOTAS_DIR:-/opt/rgnotas}"
ENV_FILE="${ENV_FILE:-$RGNOTAS_DIR/deploy/.env}"
COMPOSE="${COMPOSE:-docker compose --env-file $ENV_FILE -f $RGNOTAS_DIR/deploy/docker-compose.yml}"
PG_SERVICE="${PG_SERVICE:-postgres}"
REDIS_SERVICE="${REDIS_SERVICE:-redis}"
PG_USER="${PG_USER:-rgnotas}"
PG_DATABASE="${PG_DATABASE:-rgnotas_dev}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/rgnotas}"
BACKUP_KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
BACKUP_REMOTE="${BACKUP_REMOTE:-}"
BACKUP_REMOTE_KEEP_DAYS="${BACKUP_REMOTE_KEEP_DAYS:-30}"
BACKUP_HEALTHCHECK_URL="${BACKUP_HEALTHCHECK_URL:-}"
if [[ -n "$BACKUP_REMOTE" ]]; then BACKUP_FILES="${BACKUP_FILES:-1}"; else BACKUP_FILES="${BACKUP_FILES:-0}"; fi

log() { printf '%s backup: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
fail() { log "ERRO: $*"; exit 1; }

[[ -n "${BACKUP_PASSPHRASE_FILE:-}" ]] || fail "BACKUP_PASSPHRASE_FILE não definido"
[[ -r "$BACKUP_PASSPHRASE_FILE" ]] || fail "arquivo de senha ilegível: $BACKUP_PASSPHRASE_FILE"
[[ -s "$BACKUP_PASSPHRASE_FILE" ]] || fail "arquivo de senha vazio: $BACKUP_PASSPHRASE_FILE"
[[ "$BACKUP_KEEP_DAYS" =~ ^[0-9]+$ && "$BACKUP_KEEP_DAYS" -ge 1 ]] || fail "BACKUP_KEEP_DAYS inválido"
[[ "$BACKUP_REMOTE_KEEP_DAYS" =~ ^[0-9]+$ ]] || fail "BACKUP_REMOTE_KEEP_DAYS inválido"
[[ -r "$ENV_FILE" ]] || fail ".env não encontrado: $ENV_FILE"
command -v gpg >/dev/null || fail "gpg não instalado"
if [[ -n "$BACKUP_REMOTE" ]]; then command -v rclone >/dev/null || fail "rclone não instalado (necessário para BACKUP_REMOTE)"; fi

# A fixed, absolute folder: everything deleted below lives only here.
[[ "$BACKUP_DIR" == /* && "$BACKUP_DIR" != "/" ]] || fail "BACKUP_DIR precisa ser um caminho absoluto"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

STAMP="$(date -u +%Y%m%d-%H%M%S)"
WORK="$(mktemp -d "$BACKUP_DIR/.tmp-XXXXXX")"
cleanup() { rm -rf -- "$WORK"; }
trap cleanup EXIT

encrypt() { # $1 = plain file, $2 = encrypted output
  gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-file "$BACKUP_PASSPHRASE_FILE" \
    --symmetric --cipher-algo AES256 --output "$2" "$1"
}

log "1/6 copiando o banco ($PG_SERVICE/$PG_DATABASE)"
DUMP="$WORK/rgnotas-db-$STAMP.dump"
# shellcheck disable=SC2086
$COMPOSE exec -T "$PG_SERVICE" pg_dump -U "$PG_USER" -d "$PG_DATABASE" -Fc --no-owner >"$DUMP" \
  || fail "pg_dump falhou"
[[ -s "$DUMP" ]] || fail "dump vazio"
# A dump that pg_restore cannot list is useless: refuse it before it replaces older copies.
# shellcheck disable=SC2086
$COMPOSE exec -T "$PG_SERVICE" pg_restore --list <"$DUMP" >"$WORK/toc.txt" || fail "dump ilegível (pg_restore --list)"
TABLES="$(grep -c ' TABLE DATA ' "$WORK/toc.txt" || true)"
[[ "$TABLES" -gt 0 ]] || fail "dump sem dados de tabelas"
log "    dump ok: $(du -h "$DUMP" | cut -f1), $TABLES tabelas com dados"

log "2/6 copiando o .env"
ENVTAR="$WORK/rgnotas-env-$STAMP.tar"
tar -C "$(dirname "$ENV_FILE")" -cf "$ENVTAR" "$(basename "$ENV_FILE")"

log "3/6 cifrando"
encrypt "$DUMP" "$BACKUP_DIR/rgnotas-db-$STAMP.dump.gpg"
encrypt "$ENVTAR" "$BACKUP_DIR/rgnotas-env-$STAMP.tar.gpg"
chmod 600 "$BACKUP_DIR/rgnotas-db-$STAMP.dump.gpg" "$BACKUP_DIR/rgnotas-env-$STAMP.tar.gpg"

log "4/6 apagando cópias locais com mais de $BACKUP_KEEP_DAYS dias"
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'rgnotas-db-*.dump.gpg' -o -name 'rgnotas-env-*.tar.gpg' \) \
  -mtime +"$BACKUP_KEEP_DAYS" -print -delete

if [[ -n "$BACKUP_REMOTE" ]]; then
  log "5/6 enviando para $BACKUP_REMOTE"
  rclone copy --no-traverse "$BACKUP_DIR/rgnotas-db-$STAMP.dump.gpg" "$BACKUP_REMOTE/banco/"
  rclone copy --no-traverse "$BACKUP_DIR/rgnotas-env-$STAMP.tar.gpg" "$BACKUP_REMOTE/env/"
  # Confirm the copy landed with the same size before calling it done.
  rclone check --one-way --size-only "$BACKUP_DIR" "$BACKUP_REMOTE/banco/" \
    --include "rgnotas-db-$STAMP.dump.gpg" >/dev/null 2>&1 || fail "cópia do banco não confere no destino"
  if [[ "$BACKUP_REMOTE_KEEP_DAYS" -gt 0 ]]; then
    rclone delete --min-age "${BACKUP_REMOTE_KEEP_DAYS}d" "$BACKUP_REMOTE/banco/" --include 'rgnotas-db-*.dump.gpg'
    rclone delete --min-age "${BACKUP_REMOTE_KEEP_DAYS}d" "$BACKUP_REMOTE/env/" --include 'rgnotas-env-*.tar.gpg'
  fi
  if [[ "$BACKUP_FILES" == "1" ]]; then
    # The bucket read from the .env, as an on-the-fly rclone remote (no rclone.conf entry needed).
    read_env() { grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }
    BUCKET="$(read_env STORAGE_S3_BUCKET)"
    if [[ -n "$BUCKET" ]]; then
      export RCLONE_CONFIG_RGNSRC_TYPE=s3 RCLONE_CONFIG_RGNSRC_PROVIDER=Other
      RCLONE_CONFIG_RGNSRC_ENDPOINT="$(read_env STORAGE_S3_ENDPOINT)"
      RCLONE_CONFIG_RGNSRC_REGION="$(read_env STORAGE_S3_REGION)"
      RCLONE_CONFIG_RGNSRC_ACCESS_KEY_ID="$(read_env STORAGE_S3_ACCESS_KEY_ID)"
      RCLONE_CONFIG_RGNSRC_SECRET_ACCESS_KEY="$(read_env STORAGE_S3_SECRET_ACCESS_KEY)"
      export RCLONE_CONFIG_RGNSRC_ENDPOINT RCLONE_CONFIG_RGNSRC_REGION RCLONE_CONFIG_RGNSRC_ACCESS_KEY_ID RCLONE_CONFIG_RGNSRC_SECRET_ACCESS_KEY
      export RCLONE_CONFIG_RGNSRC_FORCE_PATH_STYLE=true
      # copy, not sync: a file deleted by mistake on the server stays at the destination.
      log "    arquivos das notas: $BUCKET → $BACKUP_REMOTE/arquivos"
      rclone copy --fast-list "rgnsrc:$BUCKET" "$BACKUP_REMOTE/arquivos/"
    else
      log "    AVISO: STORAGE_S3_BUCKET vazio no .env; arquivos das notas não copiados"
    fi
  fi
else
  log "5/6 AVISO: BACKUP_REMOTE vazio; a cópia ficou só neste servidor"
fi

log "6/6 registrando"
date -u +%Y-%m-%dT%H:%M:%SZ >"$BACKUP_DIR/last-success"
# Admin → Sistema shows how old the last backup is (and alerts after 36 h): tell it through Redis.
$COMPOSE exec -T "$REDIS_SERVICE" redis-cli SET rgnotas:system:backup-last "$(cat "$BACKUP_DIR/last-success")" >/dev/null 2>&1 \
  || log "AVISO: não foi possível avisar o painel (Redis); o backup está feito"
if [[ -n "$BACKUP_HEALTHCHECK_URL" ]]; then
  curl -fsS -m 15 --retry 3 "$BACKUP_HEALTHCHECK_URL" >/dev/null || log "AVISO: ping do healthcheck falhou"
fi
log "pronto: rgnotas-db-$STAMP.dump.gpg"
