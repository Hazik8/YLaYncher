# YLaYncher Accounts Server

Сервер аккаунтов: Express + SQLite + SMTP. Полная документация — в [../ACCOUNTS.md](../ACCOUNTS.md).

```powershell
Set-Location server   # из корня проекта: cd server
npm.cmd install
Copy-Item .env.example .env
npm.cmd run dev
npm.cmd test
```

При отсутствии `SMTP_HOST` ссылки подтверждения и сброса печатаются в консоль. База создаётся в `data/accounts.sqlite` (игнорируется Git).
