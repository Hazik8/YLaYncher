'use strict';

/*
 * Bedrock Edition для Windows.
 *
 * Важно: это НЕ Java-версия. Bedrock поставляется как приложение Store/MSIX и
 * не использует манифест Mojang, Java-загрузчики, JVM-аргументы и моды
 * Modrinth/CurseForge. Публичного API со списком версий Bedrock нет.
 *
 * Что реально можно сделать программно:
 *   1. скачать официальный MSI-установщик Minecraft Launcher для Windows
 *      (aka.ms/minecraftclientwindows — 2,2 МБ, подписан Mojang);
 *   2. установить его через msiexec (потребуется UAC и сеть);
 *   3. определить установленный лаунчер/пакет Store и запустить его;
 *   4. открыть папку миров Bedrock и страницу приложения в Store.
 * Саму игру Bedrock пользователь докачивает внутри Minecraft Launcher
 * под своим Microsoft-аккаунтом — лаунчер не может обойти Store/авторизацию.
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn, execFile } = require('child_process');
const { app } = require('electron');
const { downloadFile, exists } = require('./http');
const { openPath } = require('./system');

const INSTALLER_URL = 'https://aka.ms/minecraftclientwindows';
const PRODUCT_CODE = '{57D4CF7E-F8ED-42DA-A49A-271EA8C55A7C}';
const PACKAGE_FAMILY = 'Microsoft.MinecraftUWP_8wekyb3d8bbwe';
const PACKAGE_FAMILY_BETA = 'Microsoft.MinecraftWindowsBeta_8wekyb3d8bbwe';
const STORE_URL = 'ms-windows-store://pdp/?productid=9NBLGGH2JHXJ';
const STORE_WEB_URL = 'https://apps.microsoft.com/detail/9NBLGGH2JHXJ';
const MSI_MAGIC = Buffer.from('d0cf11e0a1b11ae1', 'hex');

function runCapture(command, args) {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { windowsHide: true, timeout: 20000 },
      (error, stdout, stderr) => {
        resolve({ ok: !error, output: `${stdout || ''}\n${stderr || ''}` });
      },
    );
  });
}

function localAppData() {
  return process.env.LOCALAPPDATA || path.join(app.getPath('appData'), '..', 'Local');
}

async function isMsiFile(filePath) {
  try {
    const handle = await fsp.open(filePath, 'r');
    const buffer = Buffer.alloc(MSI_MAGIC.length);
    await handle.read(buffer, 0, buffer.length, 0);
    await handle.close();
    return buffer.equals(MSI_MAGIC);
  } catch {
    return false;
  }
}

async function detect() {
  const base = {
    supported: process.platform === 'win32',
    installed: false,
    launcherPath: null,
    appxVersion: null,
    worldsDir: path.join(
      localAppData(),
      'Packages',
      PACKAGE_FAMILY,
      'LocalState',
      'games',
      'com.mojang',
      'minecraftWorlds',
    ),
    installerPath: path.join(app.getPath('userData'), 'cache', 'bedrock', 'MinecraftInstaller.msi'),
    installerReady: false,
  };
  if (!base.supported) return base;

  const roots = [
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  ];
  const candidates = [];
  for (const root of roots) {
    const result = await runCapture('reg.exe', ['query', `${root}\\${PRODUCT_CODE}`, '/s']);
    const match = /(?:InstallLocation|INSTALLDIR)\s+REG_SZ\s+(.+)/i.exec(result.output);
    if (match) candidates.push(path.join(match[1].trim(), 'MinecraftLauncher.exe'));
  }
  const programFiles = process.env.ProgramW6432 || process.env.ProgramFiles || 'C:\\Program Files';
  candidates.push(
    path.join(programFiles, 'Minecraft Launcher', 'MinecraftLauncher.exe'),
    path.join(programFiles, 'Minecraft', 'Minecraft Launcher', 'MinecraftLauncher.exe'),
    path.join(localAppData(), 'Programs', 'Minecraft Launcher', 'MinecraftLauncher.exe'),
  );
  for (const candidate of candidates) {
    if (candidate && (await exists(candidate))) {
      base.launcherPath = candidate;
      break;
    }
  }

  // Игра Bedrock может стоять как под старым семейством Microsoft.MinecraftUWP,
  // так и под Microsoft.MinecraftWindowsBeta (Windows 11 / Store). Ищем оба и
  // сразу берём настоящий AUMID для запуска — hardcoded !Game часто не работает.
  const script = `
    $families = @('${PACKAGE_FAMILY}', '${PACKAGE_FAMILY_BETA}')
    foreach ($family in $families) {
      try {
        $pkg = Get-AppxPackage -Name ($family -replace '_8wekyb3d8bbwe$','') -ErrorAction Stop | Select-Object -First 1
        if ($pkg) {
          $app = Get-AppxPackageManifest -Package $pkg.PackageFullName -ErrorAction Stop
          $appId = $app.Package.Applications.Application.Id
          Write-Output ($family + '|' + $pkg.Version + '|' + $appId)
          break
        }
      } catch { }
    }
  `;
  const appx = await runCapture('powershell.exe', ['-NoProfile', '-NoLogo', '-Command', script]);
  const info = appx.ok
    ? appx.output
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line.includes('|'))
    : '';
  const [family, version, appId] = (info || '').split('|');
  base.appxVersion = version || null;
  base.appxFamily = family || null;
  base.appxAppId = appId || 'Game';
  if (family) {
    base.worldsDir = path.join(
      localAppData(),
      'Packages',
      family,
      'LocalState',
      'games',
      'com.mojang',
      'minecraftWorlds',
    );
  }
  base.installed = Boolean(base.launcherPath || base.appxVersion);
  base.installerReady = await isMsiFile(base.installerPath);
  return base;
}

async function downloadInstaller({ onProgress } = {}) {
  if (process.platform !== 'win32') {
    throw new Error('Bedrock доступен только на Windows');
  }
  const target = path.join(app.getPath('userData'), 'cache', 'bedrock', 'MinecraftInstaller.msi');
  if (await isMsiFile(target)) {
    onProgress?.({ stage: 'download', message: 'Установщик уже скачан', percent: 100 });
    return { path: target, cached: true };
  }
  onProgress?.({ stage: 'download', message: 'Скачивание официального установщика…', percent: 0 });
  await downloadFile(INSTALLER_URL, target, { timeout: 180000, retries: 3 }).catch((error) => {
    throw new Error(`Не удалось скачать установщик Bedrock: ${error.message}`);
  });
  if (!(await isMsiFile(target))) {
    await fsp.rm(target, { force: true }).catch(() => {});
    throw new Error('Скачанный файл не похож на MSI-установщик Mojang');
  }
  onProgress?.({ stage: 'download', message: 'Установщик скачан', percent: 100 });
  return { path: target, cached: false };
}

function installInstaller({ msiPath } = {}) {
  if (process.platform !== 'win32' || !msiPath) {
    return Promise.resolve({ ok: false, error: 'Не выбран установщик' });
  }
  // /qn — тихий режим; ALLUSERS=1 внутри MSI вызовет запрос UAC.
  const args = ['/i', msiPath, '/qn', '/norestart'];
  return new Promise((resolve) => {
    const child = spawn('msiexec.exe', args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr?.setEncoding?.('utf8');
    child.stderr?.on('data', (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-4000);
    });
    child.on('error', (error) => resolve({ ok: false, error: error.message }));
    child.on('close', (code) => {
      const ok = code === 0 || code === 3010;
      resolve({
        ok,
        code,
        error: ok
          ? null
          : stderr.trim() ||
            (code === 1602 || code === 1603
              ? 'Установка отменена или требует подтверждения UAC'
              : `msiexec завершился с кодом ${code}`),
      });
    });
  });
}

async function launch({ launcherPath, appxVersion, appxFamily, appxAppId } = {}) {
  if (process.platform !== 'win32') {
    return { ok: false, error: 'Bedrock доступен только на Windows' };
  }
  if (launcherPath && (await exists(launcherPath))) {
    try {
      const child = spawn(launcherPath, [], {
        cwd: path.dirname(launcherPath),
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      return { ok: true, mode: 'launcher' };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
  if (appxVersion) {
    // Пробуем все вероятные AUMID: сначала настоящий из манифеста, затем
    // стандартный !Game для обоих семейств пакетов.
    const appIds = [...new Set([appxAppId || 'Game', 'Game', 'App'])]
      .filter(Boolean)
      .map((id) => `shell:AppsFolder\\${appxFamily || PACKAGE_FAMILY}!${id}`);
    for (const extra of [PACKAGE_FAMILY_BETA, PACKAGE_FAMILY]) {
      appIds.push(`shell:AppsFolder\\${extra}!Game`);
    }
    for (const aumid of appIds) {
      try {
        const child = spawn('explorer.exe', [aumid], {
          detached: true,
          windowsHide: true,
          stdio: 'ignore',
        });
        child.unref();
        return { ok: true, mode: 'store-app', aumid };
      } catch {
        /* пробуем следующий вариант */
      }
    }
  }
  return { ok: false, error: 'Bedrock не найден. Установите его через Microsoft Store или официальный установщик.' };
}

async function openStore() {
  if (process.platform !== 'win32') return { ok: false, error: 'Bedrock доступен только на Windows' };
  // Открываем страницу приложения в браузере: она надёжнее, чем схема
  // ms-windows-store:// на Windows 11, и при необходимости сама предложит Store.
  try {
    const child = spawn('cmd.exe', ['/c', 'start', '', STORE_WEB_URL], {
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
    });
    child.unref();
    return { ok: true, url: STORE_WEB_URL };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

async function openWorlds() {
  const state = await detect();
  return openPath(state.worldsDir);
}

module.exports = {
  INSTALLER_URL,
  detect,
  downloadInstaller,
  installInstaller,
  launch,
  openStore,
  openWorlds,
};
