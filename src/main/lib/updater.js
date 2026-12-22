'use strict';

/*
 * Автообновление лаунчера через GitHub Releases (electron-updater).
 * Провайдер и репозиторий заданы в package.json (build.publish), оттуда
 * electron-builder записывает их в app-update.yml внутри установщика.
 * В dev-режиме (не упакованное приложение) обновление недоступно.
 */

const { app } = require('electron');
const { isLite } = require('./flavor');

let autoUpdater = null;
let send = () => {};
let state = {
  supported: false,
  currentVersion: '',
  status: 'idle', // idle | checking | available | not-available | downloading | downloaded | error
  availableVersion: null,
  percent: 0,
  error: null,
};

function loadUpdater() {
  if (autoUpdater) return autoUpdater;
  // electron-updater требует упакованное приложение с app-update.yml.
  autoUpdater = require('electron-updater').autoUpdater;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  return autoUpdater;
}

function snapshot() {
  return { ...state, currentVersion: app.getVersion(), lite: isLite };
}

function emit(channel, payload) {
  try {
    send(channel, payload);
  } catch {
    /* окно могло закрыться — статус всё равно сохраняем в state */
  }
}

function setStatus(status, extra = {}) {
  state = { ...state, status, ...extra };
  return snapshot();
}

function init(sendFn) {
  send = typeof sendFn === 'function' ? sendFn : () => {};
  // Lite не обновляется через latest.yml полной версии: обновление там
  // подменило бы облегчённую сборку полной. Lite обновляется вручную
  // скачиванием нового Lite-установщика со страницы релиза.
  state.supported = Boolean(app.isPackaged) && !isLite;
  state.currentVersion = app.getVersion();
  if (!state.supported) return snapshot();

  const updater = loadUpdater();
  updater.on('checking-for-update', () => {
    emit('update:checking', setStatus('checking', { error: null }));
  });
  updater.on('update-available', (info) => {
    emit(
      'update:available',
      setStatus('available', { availableVersion: info?.version || null, percent: 0, error: null }),
    );
  });
  updater.on('update-not-available', (info) => {
    emit(
      'update:not-available',
      setStatus('not-available', { availableVersion: null, percent: 0, error: null }),
    );
  });
  updater.on('download-progress', (progress) => {
    emit(
      'update:progress',
      setStatus('downloading', { percent: Math.round(Number(progress?.percent) || 0) }),
    );
  });
  updater.on('update-downloaded', (info) => {
    emit(
      'update:downloaded',
      setStatus('downloaded', { availableVersion: info?.version || state.availableVersion, percent: 100 }),
    );
  });
  updater.on('error', (error) => {
    const message = error?.message || 'Не удалось проверить обновления';
    emit('update:error', setStatus('error', { error: message }));
  });
  return snapshot();
}

async function checkForUpdates() {
  if (isLite) {
    return { ...snapshot(), supported: false, status: 'not-available', lite: true };
  }
  if (!app.isPackaged) {
    // В dev-режиме честно сообщаем, что обновления работают только в установщике.
    return { ...snapshot(), supported: false, status: 'not-available', devMode: true };
  }
  try {
    setStatus('checking', { error: null });
    const result = await loadUpdater().checkForUpdates();
    // События выше уже обновили state; подхватываем версию из результата.
    if (result?.updateInfo?.version && state.status === 'checking') {
      setStatus('available', { availableVersion: result.updateInfo.version });
    }
  } catch (error) {
    setStatus('error', { error: error?.message || 'Не удалось проверить обновления' });
    emit('update:error', snapshot());
  }
  return snapshot();
}

async function downloadUpdate() {
  if (isLite) return { ...snapshot(), supported: false, lite: true };
  if (!app.isPackaged) return { ...snapshot(), supported: false, devMode: true };
  try {
    setStatus('downloading', { percent: 0, error: null });
    await loadUpdater().downloadUpdate();
  } catch (error) {
    setStatus('error', { error: error?.message || 'Не удалось скачать обновление' });
    emit('update:error', snapshot());
  }
  return snapshot();
}

function quitAndInstall() {
  if (!app.isPackaged || state.status !== 'downloaded') return snapshot();
  // isSilent=false, isForceRunAfter=true: установщик покажет ход и перезапустит лаунчер.
  loadUpdater().quitAndInstall(false, true);
  return snapshot();
}

module.exports = {
  init,
  checkForUpdates,
  downloadUpdate,
  quitAndInstall,
  getStatus: snapshot,
};
