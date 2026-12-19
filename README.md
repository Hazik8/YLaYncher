# Y LaYncher

Красивый и быстрый лаунчер Minecraft: Java Edition с русским интерфейсом.

![Electron](https://img.shields.io/badge/Electron-33-2b2e3a)
![Minecraft](https://img.shields.io/badge/Minecraft-Java%20Edition-a8f56a)
![Fabric](https://img.shields.io/badge/Fabric-supported-9b83ff)
![Forge](https://img.shields.io/badge/Forge-supported-ffc15e)
![NeoForge](https://img.shields.io/badge/NeoForge-supported-5ee6ff)
![OptiFine](https://img.shields.io/badge/OptiFine-supported-a8f56a)

## Возможности

- Установка любых версий Minecraft: Java Edition напрямую с серверов Mojang.
- Установка модлоадеров Fabric, Forge, NeoForge и OptiFine с выбором версии игры и сборки.
- Поддержка профилей с `inheritsFrom`: Forge, NeoForge и OptiFine используют родительский клиент Minecraft и корректно объединяют библиотеки и аргументы.
- Офлайн-аккаунты с ником и стабильным UUID.
- Вход через Microsoft для лицензионных аккаунтов: официальные серверы, скины и достижения. Сессия продлевается автоматически.
- Bedrock Edition для Windows: скачивание официального MSI-установщика Minecraft Launcher, установка через msiexec, запуск и папка миров. Раздел доступен только на Windows; саму игру пользователь докачивает внутри Minecraft Launcher под своим Microsoft-аккаунтом. Bedrock не использует Java-версии, загрузчики и моды этого лаунчера.
- Игровые профили (Instances): отдельные миры, моды, ресурспаки и настройки запуска для каждой сборки. Версии, библиотеки и assets общие — заново ничего не скачивается. Профили можно создавать, дублировать, редактировать и удалять.
- **Редактор сборок (Build Editor)**: создавайте свои модпаки — выбирайте версию игры, загрузчик (Fabric/Forge/NeoForge/OptiFine/Vanilla), ищите моды в Modrinth и CurseForge, добавляйте их с фиксацией версий. Экспорт в `.mrpack` (Modrinth) и `.zip`, установка в новый игровой профиль одним кликом.
- Автоматическое обновление лаунчера из GitHub Releases: проверка при запуске, скачивание в фоне и установка по кнопке. Отключается в настройках; в dev-сборке недоступно.
- Меню модов: поиск и установка модов через Modrinth и CurseForge, управление установленными модами и ключ CurseForge — отдельно для выбранного профиля.
- Сборки модов (modpacks): поиск паков на Modrinth (.mrpack) и CurseForge, установка в новый игровой профиль — все моды, конфиги (overrides) и загрузчик ставятся автоматически. Локальные файлы .zip/.mrpack ставятся кнопкой «Сборка из файла» (CurseForge-пакам нужен API-ключ для скачивания модов).
- Автоматический поиск Java и загрузка официальной среды Mojang, если подходящей версии нет.
- Выбор версии игры, памяти, разрешения окна, полноэкранного режима и дополнительных JVM-аргументов.
- Живой прогресс установки: этапы, скорость, проценты, отмена.
- Встроенная консоль с логами запуска и подсказками при типичных ошибках.
- Список установленных версий, удаление, открытие папок версии/модов/логов.
- Новости Minecraft, статистика игрового времени и аватары по нику.
- Тёмный стеклянный интерфейс с кастомным заголовком окна и анимациями.

## Требования

- Windows 10/11, macOS или Linux.
- Node.js 18+ и npm.
- Интернет для установки версий, модлоадеров и загрузки Java.
- Java 8+ для legacy-версий и Java 17/21 для современных сборок Forge/NeoForge/OptiFine.

## Запуск

Откройте терминал в папке проекта и выполните:

```powershell
npm.cmd start
```

Либо просто дважды щёлкните по `start.cmd` — он сам проверит зависимости и откроет лаунчер.

Для запуска с DevTools:

```powershell
npm.cmd run dev
```

Первая установка зависимостей (если папки `node_modules` нет):

```powershell
npm.cmd install
```

> В PowerShell команду `npm` нужно вызывать как `npm.cmd` из-за политики выполнения скриптов.

## Сборка установщика

```powershell
npm.cmd run dist
```

Готовый установщик появится в папке `dist`. Для сборки используется `electron-builder` (NSIS).

## Сайт и релизы

В папке `site/` лежит статический сайт лаунчера. Он публикуется бесплатно на GitHub Pages через GitHub Actions, а список версий и кнопки скачивания берёт из GitHub Releases. Сборка установщика по тегу `v*` тоже настроена.

```powershell
npm.cmd run site
```

Подробная инструкция по публикации, выпуску релизов и альтернативным хостингам — в [SITE.md](SITE.md).

## Где хранятся данные

- Игра, версии, библиотеки и ресурсы: `%APPDATA%\.minecraft` по умолчанию. Папку можно изменить в настройках.
- Игровые профили: миры, моды и настройки неосновных профилей лежат в `%APPDATA%\y-layncher\instances\<id>`; версии/библиотеки/assets остаются общими в папке выше.
- Настройки лаунчера: `%APPDATA%\y-layncher\config.json` (точный путь зависит от имени приложения Electron).
- Токены Microsoft хранятся в `config.json` и шифруются через `safeStorage` (DPAPI на Windows), если ОС поддерживает шифрование. Пароль Microsoft лаунчер не получает и не хранит.
- Скачанные среды Java: `%APPDATA%\y-layncher\runtime`.
- Кэш метаданных: `%APPDATA%\y-layncher\cache`.

## Ограничения

- Поддерживаются vanilla, Fabric, Forge, NeoForge и OptiFine. Сторонние профили с `inheritsFrom` также отображаются, если их родительская версия и файлы доступны.
- Для установки Forge, NeoForge и OptiFine используется официальный установщик, поэтому нужен интернет и подходящая Java. Установщики работают в выбранной папке игры.
- Вход через Microsoft использует OAuth 2.0 Device Code Flow. Для собственной сборки можно указать свой Azure Application ID в переменной окружения `YL_MICROSOFT_CLIENT_ID`; по умолчанию используется публичный client ID Prism Launcher.
- Для аккаунта Microsoft нужна лицензия Minecraft: Java Edition и созданный профиль Minecraft. Детские аккаунты и аккаунты без Xbox-профиля могут требовать дополнительной настройки на сайте Microsoft/Xbox.
- **Редактор сборок (Build Editor)** — новая вкладка «Сборки»: создавайте свои модпаки с выбором версии игры, загрузчика (Fabric/Forge/NeoForge/OptiFine/Vanilla) и модов из Modrinth/CurseForge. Экспорт в `.mrpack` и `.zip`, установка в новый профиль одним кликом.
- Моды каталога устанавливаются в папку `mods` выбранного профиля; между профилями они не перемешиваются автоматически.
- Перед удалением версии лаунчер удаляет только её папку `versions/<id>`; библиотеки и ресурсы остаются общими. Профили, указывавшие на удалённую сборку, переключаются на последний релиз.
- Удаление неосновного профиля безвозвратно удаляет его папку (миры и моды). Основной профиль удалить нельзя.
- Автообновление работает только в установленной сборке (NSIS) и только для опубликованных релизов на GitHub; обновления из исходников — через `git pull`.

## Структура

```text
assets/                 иконки, шрифты и Java-помощник OptiFine
src/main/main.js        Electron main, IPC, запуск игры
src/main/lib/http.js    загрузки, хэши, прогресс
src/main/lib/mojang.js  манифест, библиотеки, ресурсы, Fabric/Forge/NeoForge/OptiFine
src/main/lib/mods.js    Modrinth: поиск и установка модов
src/main/lib/modpacks.js поиск и установка сборок модов в новый профиль
src/main/lib/builds.js   редактор сборок: свои модпаки, экспорт .mrpack/.zip, установка в профиль
src/main/lib/launcher.js аргументы Java, inherited-профили и процесс Minecraft
src/main/lib/microsoft.js OAuth Microsoft, Xbox Live и сессия Minecraft
src/main/lib/system.js  Java, пути, системная информация
src/main/lib/store.js   настройки, аккаунты, статистика, игровые профили
src/main/lib/updater.js автообновления из GitHub Releases (electron-updater)
src/main/lib/bedrock.js Bedrock Edition: официальный установщик, запуск, папка миров
src/main/lib/news.js    новости Mojang
src/renderer/           интерфейс (HTML/CSS/JS)
src/preload.js          мост contextBridge
tools/make-icon.py      генератор иконки
```
