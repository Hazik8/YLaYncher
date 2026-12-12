# YLaYncher Accounts

Реальная серверная система аккаунтов для сайта и лаунчера. Клиентский код не содержит
секретов и не имитирует авторизацию: все пользователи, пароли, токены и сессии живут
на отдельном сервере.

## Архитектура

| Часть | Что это |
|---|---|
| `server/` | Отдельный Node.js/Express сервер, SQLite-база, SMTP-отправка писем |
| `site/*.html` | Статические страницы: вход, регистрация, подтверждение, восстановление, профиль |
| `site/account.js` | Общий клиент API. Браузер использует `httpOnly`-cookie |
| `src/main/lib/yl-accounts.js` | Клиент того же API для Electron-лаунчера (Bearer-токен) |
| `src/main/lib/store.js` | Токен лаунчера запечатывается через `safeStorage` (DPAPI/Keychain) |

Один и тот же сервер аккаунтов используется сайтом и лаунчером: ни сайт, ни лаунчер
не показывают пользователю никакой внутренний идентификатор. GitHub Pages остаётся
статическим; сборка релизов не изменена.

## Быстрый запуск

```powershell
cd server
npm.cmd install
cd ..
Copy-Item server\.env.example server\.env
npm.cmd run accounts:dev
```

Откройте `http://localhost:8787/login.html`. Сервер сам отдаёт папку `site/`, поэтому
API работает с тем же origin, и дополнительный CORS-конфиг для локального режима не нужен.

Если SMTP не настроен, сервер выводит **настоящие** одноразовые ссылки подтверждения и
сброса в консоль. Это только подмена доставки письма: пользователь, токен и сессия
создаются на сервере по тем же правилам, что и в проде.

## Про Production

1. Запустите сервер только по HTTPS (reverse proxy nginx/Caddy/etc.).
2. В `server/.env` (или в переменных окружения хостинга):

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

3. В GitHub Actions (Settings → Secrets and variables → Actions → Variables) задайте
   `YL_API_URL=https://api.example.com`. `scripts/build-site.mjs` запишет его в
   `site/config.js` как `apiBase`. Переменная `GITHUB_REPOSITORY`, лента релизов и
   workflow `Deploy website` остаются без изменений.
4. На сервере должен быть разрешён Origin сайта (`YL_SITE_URL`) в CORS; cookie —
   `Secure; HttpOnly; SameSite=None`. Для того же домена достаточно `lax`.

## API

| Метод | Путь | Назначение |
|---|---|---|
| GET | `/api/health` | Проверка сервера |
| POST | `/api/auth/register` | Регистрация, отправка письма подтверждения |
| POST | `/api/auth/verify` | Подтверждение почты по токену, выдача сессии |
| POST | `/api/auth/resend-verification` | Повторная отправка письма |
| POST | `/api/auth/login` | Вход, выдача сессии (cookie + `sessionToken`) |
| GET | `/api/auth/me` | Текущий профиль |
| PATCH | `/api/me` | Редактирование никнейма и аватара |
| POST | `/api/auth/logout` | Выход (сессия отзывается на сервере) |
| POST | `/api/auth/forgot` | Запрос сброса пароля |
| POST | `/api/auth/reset` | Установка нового пароля по токену |

Ответы всегда имеют вид `{ ok: true, ... }` либо `{ ok: false, code, error }`.
Сайт использует cookie, лаунчер — заголовок `Authorization: Bearer <sessionToken>`.

## Безопасность

- Пароли хэшируются `scrypt` (N=16384, r=8, p=1) с уникальной солью 16 байт; в БД нет открытых паролей.
- Одноразовые токены подтверждения/сброса хранятся только хэшами SHA-256, имеют TTL 24 ч / 1 ч.
- Сессии — случайные 128-битные токены, в БД только их хэши; 30 дней с продлением при активности.
- Смена пароля отзывает все сессии пользователя, включая сессию лаунчера.
- Ограничение частоты попыток входа, регистрации и восстановления по IP/почте.
- Вход и восстановление отвечают одинаково для несуществующей почты (нет утечки данных).
- Изменяющие запросы с cookie требуют заголовок `X-YL-Client: web` (CSRF), плюс SameSite.
- Аватар принимается только по `https://` — никаких `data:`/`javascript:` URL.
- Секреты SMTP, ключи и пароли читаются сервером из env; в `site/` и `src/` их нет.

## Интеграция в лаунчер

Лаунчер уже умеет вызывать тот же API (IPC-каналы `yl-account:*` и `window.api.ylAccount`):

```js
await window.api.ylAccount.status();                    // { ok, signedIn, user? }
await window.api.ylAccount.login({ email, password });  // сохраняет сессию в safeStorage
await window.api.ylAccount.me();
await window.api.ylAccount.updateProfile({ nickname, avatarUrl });
await window.api.ylAccount.logout();
```

Адрес API берётся из переменной `YL_ACCOUNTS_API`, а если её нет — из файла
`src/main/lib/accounts-config.json`, который попадает внутрь установщика. Для
сборки «из коробки» запишите адрес и соберите установщик:

```powershell
$env:YL_ACCOUNTS_API = "https://yl-accounts-api.onrender.com"
npm.cmd run accounts:config
npm.cmd run dist
```

`npm run dist` сам вызывает `accounts:config` и сохраняет текущий адрес, если
переменная не задана. Без адреса вызовы честно возвращают `API_NOT_CONFIGURED` —
локальной подмены аккаунтов нет.
Сессия хранится в `%APPDATA%\y-layncher\config.json` в запечатанном виде (`enc:` через
`safeStorage`) и не попадает в рендерер через `config:get`.

## Логотипы

- YL — `assets/icon.png` (пиксельная «Y»); используется в шапке, подвале и макете лаунчера вместо буквы `Y`.
- Win Stydio — аватар официальной организации GitHub `github.com/Win-Stydio`, сохранён в `site/assets/win-stydio.png`; заменяет буквы `WS` в подвале.

## Проверки

```powershell
npm.cmd run accounts:test   # серверные тесты регистрации/входа/сброса/CSRF
npm.cmd run site:build      # релизы и config.js (лента GitHub Releases не тронута)
npm.cmd run dist            # сборка установщика лаунчера
```
