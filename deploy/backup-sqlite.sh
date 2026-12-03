#!/usr/bin/env bash
# Бэкап SQLite + выгрузка в Oracle Object Storage (опционально).
# Переменные окружения:
#   APP_DIR, DB_FILE, BACKUP_DIR, BUCKET, RETENTION_DAYS, BACKUP_LOG
set -euo pipefail

APP_DIR="${APP_DIR:-/srv/app}"
DB_FILE="${DB_FILE:-$APP_DIR/server/data/accounts.sqlite}"
BACKUP_DIR="${BACKUP_DIR:-$APP_DIR/server/backups}"
BUCKET="${BUCKET:-}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
LOG="${BACKUP_LOG:-/var/log/yl-backup.log}"

log() {
  printf '%s %s\n' "$(date '+%F %T')" "$*" >> "$LOG"
}

mkdir -p "$BACKUP_DIR"

if [ ! -f "$DB_FILE" ]; then
  log "SKIP: база $DB_FILE не найдена"
  exit 0
fi

stamp="$(date +%F-%H%M%S)"
tmp="$BACKUP_DIR/accounts-$stamp.sqlite.tmp"
final="$BACKUP_DIR/accounts-$stamp.sqlite"
trap 'rm -f "$tmp"' EXIT

if command -v sqlite3 >/dev/null 2>&1; then
  sqlite3 "$DB_FILE" ".backup '$tmp'"
else
  cp "$DB_FILE" "$tmp"
fi
mv "$tmp" "$final"
log "OK: $final"

if [ -n "$BUCKET" ] && command -v oci >/dev/null 2>&1; then
  if oci os object put --bucket-name "$BUCKET" \
      --name "accounts-$stamp.sqlite" --file "$final" >> "$LOG" 2>&1; then
    log "UPLOADED: $BUCKET/accounts-$stamp.sqlite"
  else
    log "WARN: не удалось выгрузить бэкап в Object Storage"
  fi
fi

find "$BACKUP_DIR" -type f -name 'accounts-*.sqlite' -mtime "+$RETENTION_DAYS" -delete
