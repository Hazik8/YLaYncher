# Деплой API на Render

Render — managed хостинг, не требует зарубежной карты для бесплатного тарива
(нужна только верификация аккаунта). Сервер `server/` (Node.js + Express + SQLite)
разворачивается как Web Service с постоянным диском для базы.

## 1. Подключить репозиторий

1. Зайти на [render.com](https://render.com) → **New → Web Service**.
2. Подключить GitHub аккаунт, выбрать репозиторий `Hazik8/YLaYncher`.
3. Render сам подхватит `render.yaml` в корне репозитория.

## 2. Переменные среды

В **Environment** сервиса задать:

| Переменная | Значение |
|---|---|
| `PUBLIC_URL` | `https://<ваш-сервис>.onrender.com` |
| `YL_SITE_URL` | `https://hazik8.github.io` |
| `COOKIE_SECURE` | `1` |
| `COOKIE_SAMESITE` | `none` |
| `YL_DB_FILE` | `/opt/render/project/server/data/accounts.sqlite` |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` | ваш почтовый сервер |

Все остальные переменные уже имеют дефолты в `render.yaml`.

## 3. Постоянный диск (важнее всего)

`render.yaml` уже создаёт диск `yl-data` (1 ГБ) с точкой монтирования
`/opt/render/project/server/data`. Вся база SQLite (`accounts.sqlite` и файлы WAL)
живёт на этом диске и не теряется при пересборке.

> Без диска при каждом деплое база сбрасывается — все аккаунты и сессии пропадут.

## 4. Связать с сайтом

1. В GitHub Actions → **Settings → Secrets and variables → Actions → Variables**
   добавить `YL_API_URL=https://<ваш-сервис>.onrender.com`.
2. Запустить workflow **Deploy website** — `site/config.js` получит `apiBase`.

## 5. Проверка

```bash
curl https://<ваш-сервис>.onrender.com/api/health
# {"ok":true,"service":"yl-accounts","time":"..."}
```

## ⚠️ Ограничения бесплатного тарифа Render

- Сервис **засыпает** через 15 минут без активности. Первый запрос после простоя
  ждёт «пробуждения» 30–50 секунд.
- При неактивности Render может перезапускать сервис — диск сохраняется, но
  процесс перезапускается.
- `better-sqlite3` требует нативную компиляцию. Если на Render не удаётся
  собрать依赖, соберите через Docker-сервис на Render или замените
  `better-sqlite3` на `sql.js` (чистый JS, без компиляции).
