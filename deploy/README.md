# Хостинг Accounts API на Oracle Always Free VM

GitHub Actions **не является хостингом**: джоба живёт максимум 6 часов и не имеет постоянного диска. Поэтому сервер `server/` (Node.js/Express + SQLite) поднимается на бесплатной постоянно работающей VM Oracle Cloud Always Free, а Actions используется только для доставки кода.

Сайт на GitHub Pages и workflow `pages.yml` / `release.yml` остаются как есть — этот деплой их не трогает.

## Что лежит в этой папке

| Файл | Назначение |
| --- | --- |
| `setup.sh` | Первоначальная настройка VM: пакеты, Node.js 22, systemd, nginx, cron, TLS |
| `app.service` | Шаблон systemd-юнита (`WorkingDirectory=server/`, entry `src/index.js`) |
| `nginx.conf` | Шаблон reverse-proxy на Express (порт 8787) |
| `backup-sqlite.sh` | Ежедневный `.backup` базы `accounts.sqlite` + выгрузка в Object Storage + ротация |
| `../.github/workflows/deploy.yml` | Деплой по SSH из GitHub Actions |

## 1. VM в Oracle Cloud

1. Создайте аккаунт Oracle Cloud (Always Free).
2. **Compute → Instances → Create instance**:
   - Image: **Canonical Ubuntu 24.04 ARM64**;
   - Shape: **VM.Standard.A1.Flex**;
   - конфигурация: 1–4 OCPU и 6–24 ГБ RAM (суммарный лимит Always Free — 4 OCPU / 24 ГБ);
   - задайте SSH-ключ, сохраните приватный ключ;
   - в Security List откройте `80`, `443`, а `22` — только со своего IP.
3. Если при создании появляется `Out of capacity` — попробуйте другой Availability Domain или регион и/или начните с 1 OCPU.
4. Запишите публичный IP — это `SSH_HOST`.

## 2. Секреты и переменные GitHub

**Secrets** (Settings → Secrets and variables → Actions):

| Имя | Что это |
| --- | --- |
| `SSH_HOST` | Публичный IP VM |
| `SSH_USER` | Обычно `ubuntu` |
| `SSH_KEY` | Приватный SSH-ключ (OpenSSH) |
| `SSH_PORT` | Необязательно, по умолчанию `22` |
| `SERVER_ENV_B64` | Base64 содержимого `server/.env` (секреты SMTP, `PUBLIC_URL` и т. д.) |

Как получить `SERVER_ENV_B64` из уже существующего `server/.env`:

```powershell
$env64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes("server\.env"))
$env64
```

Скопируйте вывод в секрет `SERVER_ENV_B64`. Если секрет не задан, workflow оставляет текущий `server/.env` на сервере без изменений.

> `server/.env` в git не попадает, поэтому `git reset --hard` при деплое его не удаляет. Workflow сам выставляет права `600`.

**Variables** (не секреты):

| Имя | По умолчанию | Что это |
| --- | --- | --- |
| `APP_DIR` | `/srv/app` | Каталог с репозиторием на сервере |
| `SERVER_DIR` | `$APP_DIR/server` | Каталог сервера аккаунтов |
| `APP_ENTRY` | `src/index.js` | Точка входа относительно `SERVER_DIR` |
| `APP_PORT` | `8787` | Порт Express (совпадает с дефолтом `server/src/config.js`) |
| `APP_DOMAIN` | `api.example.com` | Домен API |
| `BRANCH` | default branch | Ветка для деплоя |
| `REPO_URL` | `https://github.com/Hazik8/YLaYncher.git` | URL репозитория |
| `LE_EMAIL` | пусто | Email для Let’s Encrypt; если пусто — HTTPS настраивается вручную |
| `DB_FILE` | `$SERVER_DIR/data/accounts.sqlite` | Путь к SQLite-файлу |
| `BACKUP_DIR` | `$SERVER_DIR/backups` | Каталог бэкапов |
| `BACKUP_BUCKET` | пусто | Имя bucket в Object Storage (если нужен вынос бэкапов) |

Важно: `server/data/`, `server/backups/` и `*.sqlite*` уже в `.gitignore`, поэтому база и бэкапы при деплое не затираются.

## 3. Настройка .env для прода

В `server/.env` (он же `SERVER_ENV_B64`) должно быть как минимум:

```env
PORT=8787
PUBLIC_URL=https://api.example.com
YL_SITE_URL=https://hazik8.github.io
COOKIE_SECURE=1
COOKIE_SAMESITE=none
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=...
SMTP_PASS=...
SMTP_FROM=YLaYncher <no-reply@example.com>
```

Подробнее — [ACCOUNTS.md](../ACCOUNTS.md).

## 4. Первый деплой

1. Настройте DNS: A-запись `APP_DOMAIN` → публичный IP VM.
2. В GitHub: **Actions → Deploy API to Oracle VM → Run workflow**, поставьте галочку **«Первоначальная настройка сервера»**.
3. Workflow клонирует репозиторий, выполнит `deploy/setup.sh`, поставит Node.js 22, зависимости из `server/package-lock.json`, systemd-юнит, nginx, cron и (если задан `LE_EMAIL`) выпустит TLS.
4. Проверьте на сервере:
   ```bash
   systemctl status yl-api
   curl -I http://127.0.0.1:8787/api/health
   sudo tail -f /var/log/yl-backup.log
   ```

Последующие деплои — тот же workflow **без галочки**: `git fetch`, `git reset --hard`, запись `.env` из секрета, `npm ci` в `server/`, `systemctl restart yl-api` и `nginx -t`.

## 5. Ручная первая настройка (если не хотите запускать setup из Actions)

```bash
sudo env \
  APP_DIR=/srv/app \
  SERVER_DIR=/srv/app/server \
  APP_USER=ubuntu \
  APP_ENTRY=src/index.js \
  APP_PORT=8787 \
  APP_DOMAIN=api.example.com \
  LE_EMAIL=you@example.com \
  DB_FILE=/srv/app/server/data/accounts.sqlite \
  bash /srv/app/deploy/setup.sh
```

## 6. HTTPS без `LE_EMAIL`

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d api.example.com
```

`certbot` сам добавит перенаправление 80 → 443 в `/etc/nginx/sites-available/yl-api`. Не запускайте `setup.sh` после этого без необходимости: он перезапишет конфиг nginx (но не удалит уже выпущенный сертификат).

## 7. Бэкапы

Cron раз в сутки в 04:00 выполняет `backup-sqlite.sh`:
- делает консистентный `.backup` через `sqlite3` (корректно работает и при WAL);
- кладёт файл в `$BACKUP_DIR`;
- если задан `BACKUP_BUCKET` и установлен `oci`, выгружает в Object Storage;
- удаляет локальные копии старше 14 дней.

Для Object Storage в Always Free входит 20 ГБ. Установить CLI:

```bash
bash -c "$(curl -L https://raw.githubusercontent.com/oracle/oci-cli/master/scripts/install/install.sh)"
oci setup config
```

## 8. Полезные команды

```bash
systemctl status yl-api
journalctl -u yl-api -f
sudo nginx -t && sudo systemctl reload nginx
crontab -l | grep backup-sqlite
df -h
```

## Ограничения честно

- Always Free не имеет SLA: «не засыпает» — да, но короткие сбои провайдера возможны.
- Публичный репозиторий получает бесплатные Actions-минуты; у приватного есть лимит минут.
- Если `main` защищён правилами, деплой может потребовать PAT вместо `GITHUB_TOKEN`.
- `npm ci --omit=dev` выполняется в `server/`, где лежит нужный для прода `package-lock.json` сервера аккаунтов.
