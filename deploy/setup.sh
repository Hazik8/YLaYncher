#!/usr/bin/env bash
# Первоначальная настройка Oracle Always Free VM под Node.js/Express + SQLite.
# Запускать от root: sudo env APP_DIR=... bash deploy/setup.sh
# Повторный запуск безопасен, но перезаписывает nginx-конфиг (сертификат Lets Encrypt
# сохраняется, если он уже выпущен — проверка идёт по `certbot certificates`).
set -euo pipefail

APP_DIR="${APP_DIR:-/srv/app}"
APP_USER="${APP_USER:-${SUDO_USER:-$(id -un)}}"
SERVER_DIR="${SERVER_DIR:-$APP_DIR/server}"
APP_ENTRY="${APP_ENTRY:-src/index.js}"
APP_PORT="${APP_PORT:-8787}"
APP_DOMAIN="${APP_DOMAIN:-api.example.com}"
REPO_URL="${REPO_URL:-https://github.com/Hazik8/YLaYncher.git}"
BRANCH="${BRANCH:-main}"
LE_EMAIL="${LE_EMAIL:-}"
DB_FILE="${DB_FILE:-$SERVER_DIR/data/accounts.sqlite}"
BACKUP_DIR="${BACKUP_DIR:-$SERVER_DIR/backups}"
BACKUP_BUCKET="${BACKUP_BUCKET:-}"

if [ "$(id -u)" -ne 0 ]; then
  echo "Нужны права root: sudo env APP_DIR=... bash deploy/setup.sh" >&2
  exit 1
fi

echo "==> Устанавливаем системные пакеты"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq git curl nginx cron sqlite3 ca-certificates build-essential python3

if ! command -v node >/dev/null 2>&1; then
  echo "==> Устанавливаем Node.js 22"
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y -qq nodejs
fi
NODE_BIN="$(command -v node)"
echo "    node: $NODE_BIN ($($NODE_BIN --version))"

echo "==> Клонируем репозиторий в $APP_DIR"
if [ ! -d "$APP_DIR/.git" ]; then
  mkdir -p "$(dirname "$APP_DIR")"
  git clone --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
fi
chown -R "$APP_USER":"$APP_USER" "$APP_DIR"
mkdir -p "$(dirname "$DB_FILE")" "$BACKUP_DIR"
chown -R "$APP_USER":"$APP_USER" "$(dirname "$DB_FILE")" "$BACKUP_DIR"

echo "==> Устанавливаем зависимости сервера"
cd "$SERVER_DIR"
npm ci --omit=dev --no-audit --no-fund
chown -R "$APP_USER":"$APP_USER" "$SERVER_DIR/node_modules"

echo "==> Устанавливаем systemd-сервис"
sed -e "s|__APP_DIR__|$APP_DIR|g" \
    -e "s|__SERVER_DIR__|$SERVER_DIR|g" \
    -e "s|__APP_USER__|$APP_USER|g" \
    -e "s|__NODE_BIN__|$NODE_BIN|g" \
    -e "s|__APP_ENTRY__|$APP_ENTRY|g" \
    -e "s|__APP_PORT__|$APP_PORT|g" \
    "$APP_DIR/deploy/app.service" > /etc/systemd/system/yl-api.service

echo "==> Настраиваем nginx"
sed -e "s|__APP_DOMAIN__|$APP_DOMAIN|g" \
    -e "s|__APP_PORT__|$APP_PORT|g" \
    "$APP_DIR/deploy/nginx.conf" > /etc/nginx/sites-available/yl-api
ln -sfn /etc/nginx/sites-available/yl-api /etc/nginx/sites-enabled/yl-api
nginx -t

echo "==> Настраиваем бэкап SQLite"
chmod +x "$APP_DIR/deploy/backup-sqlite.sh"
CRON_TARGET="$APP_DIR/deploy/backup-sqlite.sh"
CRON_LINE="0 4 * * * APP_DIR=$APP_DIR DB_FILE=$DB_FILE BACKUP_DIR=$BACKUP_DIR BUCKET=$BACKUP_BUCKET /bin/bash $CRON_TARGET >> /var/log/yl-backup.log 2>&1"
{
  crontab -l 2>/dev/null | grep -Fv "$CRON_TARGET" || true
  echo "$CRON_LINE"
} | crontab -

if [ -n "$LE_EMAIL" ]; then
  if ! certbot certificates 2>/dev/null | grep -q "$APP_DOMAIN"; then
    echo "==> Выпускаем TLS-сертификат для $APP_DOMAIN"
    apt-get install -y -qq certbot python3-certbot-nginx
    certbot --nginx -d "$APP_DOMAIN" --non-interactive --agree-tos -m "$LE_EMAIL"
  fi
else
  echo "==> LE_EMAIL не задан — HTTPS настраивается вручную (см. deploy/README.md)"
fi

echo "==> Запускаем сервис"
systemctl daemon-reload
systemctl enable --now yl-api
systemctl restart yl-api
systemctl reload nginx

echo "Готово. Проверка: systemctl status yl-api && curl -I http://127.0.0.1:$APP_PORT/"
