'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel) {
  return (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  };
}

contextBridge.exposeInMainWorld('api', {
  info: () => ipcRenderer.invoke('app:info'),
  getConfig: () => ipcRenderer.invoke('config:get'),
  patchSettings: (patch) => ipcRenderer.invoke('settings:patch', patch),
  addAccount: (name) => ipcRenderer.invoke('accounts:add', { name }),
  removeAccount: (id) => ipcRenderer.invoke('accounts:remove', { id }),
  selectAccount: (id) => ipcRenderer.invoke('accounts:select', { id }),
  microsoftStart: () => ipcRenderer.invoke('accounts:microsoft-start'),
  microsoftCancel: (flowId) => ipcRenderer.invoke('accounts:microsoft-cancel', { flowId }),
  writeClipboard: (text) => ipcRenderer.invoke('clipboard:write', { text }),

  versions: (force = false) => ipcRenderer.invoke('versions:list', { force }),
  installVersion: (payload) => ipcRenderer.invoke('versions:install', payload),
  cancelInstall: (jobId) => ipcRenderer.invoke('install:cancel', { jobId }),
  deleteVersion: (versionId) => ipcRenderer.invoke('versions:delete', { versionId }),
  openFolder: (payload) => ipcRenderer.invoke('versions:open-folder', payload),
  fabricLoaders: (gameVersion) => ipcRenderer.invoke('fabric:loaders', { gameVersion }),
  loaderBuilds: (loader, gameVersion) =>
    ipcRenderer.invoke('loader:builds', { loader, gameVersion }),

  modsSearch: (payload) => ipcRenderer.invoke('mods:search', payload),
  modsInstall: (payload) => ipcRenderer.invoke('mods:install', payload),
  modsInstalled: () => ipcRenderer.invoke('mods:installed'),
  modsDelete: (fileName) => ipcRenderer.invoke('mods:delete', { fileName }),
  modsToggle: (fileName, enabled) => ipcRenderer.invoke('mods:toggle', { fileName, enabled }),
  modsOpenFolder: () => ipcRenderer.invoke('mods:open-folder'),
  modsStatus: () => ipcRenderer.invoke('mods:status'),
  modsSetCurseForgeKey: (key) => ipcRenderer.invoke('mods:set-curseforge-key', { key }),

  skinsCurrent: () => ipcRenderer.invoke('skins:current'),
  skinsUpload: (payload) => ipcRenderer.invoke('skins:upload', payload),

  launch: (versionId) => ipcRenderer.invoke('game:launch', { versionId }),
  stopGame: () => ipcRenderer.invoke('game:stop'),
  running: () => ipcRenderer.invoke('game:running'),
  getLogs: () => ipcRenderer.invoke('game:logs'),
  clearLogs: () => ipcRenderer.invoke('game:clear-logs'),

  getNews: (force = false) => ipcRenderer.invoke('news:get', { force }),

  detectJava: () => ipcRenderer.invoke('system:detect-java'),
  pickFolder: (defaultPath) => ipcRenderer.invoke('system:pick-folder', { defaultPath }),
  pickJava: (defaultPath) => ipcRenderer.invoke('system:pick-java', { defaultPath }),
  openPath: (target) => ipcRenderer.invoke('system:open-path', { target }),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', { url }),

  // Игровые профили (Instances)
  instancesCreate: (payload) => ipcRenderer.invoke('instances:create', payload),
  instancesUpdate: (payload) => ipcRenderer.invoke('instances:update', payload),
  instancesSelect: (payload) => ipcRenderer.invoke('instances:select', payload),
  instancesDuplicate: (payload) => ipcRenderer.invoke('instances:duplicate', payload),
  instancesDelete: (payload) => ipcRenderer.invoke('instances:delete', payload),
  instancesDetails: () => ipcRenderer.invoke('instances:details'),

  // Автообновление (GitHub Releases)
  updatesStatus: () => ipcRenderer.invoke('update:status'),
  updatesCheck: () => ipcRenderer.invoke('update:check'),
  updatesDownload: () => ipcRenderer.invoke('update:download'),
  updatesInstall: () => ipcRenderer.invoke('update:install'),

  // YLaYncher Accounts — тот же сервер, что и у сайта.
  ylAccount: {
    status: () => ipcRenderer.invoke('yl-account:status'),
    register: (credentials) => ipcRenderer.invoke('yl-account:register', credentials),
    verify: (token) => ipcRenderer.invoke('yl-account:verify', token),
    login: (credentials) => ipcRenderer.invoke('yl-account:login', credentials),
    me: () => ipcRenderer.invoke('yl-account:me'),
    updateProfile: (patch) => ipcRenderer.invoke('yl-account:update', patch),
    logout: () => ipcRenderer.invoke('yl-account:logout'),
    forgot: (email) => ipcRenderer.invoke('yl-account:forgot', email),
    reset: (payload) => ipcRenderer.invoke('yl-account:reset', payload),
  },

  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    maximize: () => ipcRenderer.send('window:maximize'),
    close: () => ipcRenderer.send('window:close'),
    state: () => ipcRenderer.invoke('window:state'),
    onMaximized: subscribe('window:maximized'),
  },

  onInstallProgress: subscribe('install:progress'),
  onInstallDone: subscribe('install:done'),
  onInstallError: subscribe('install:error'),
  onLaunchStatus: subscribe('launch:status'),
  onGameStarted: subscribe('game:started'),
  onGameExit: subscribe('game:exit'),
  onGameLog: subscribe('game:log'),
  onMicrosoftStatus: subscribe('microsoft:status'),
  onMicrosoftDone: subscribe('microsoft:done'),
  onMicrosoftError: subscribe('microsoft:error'),
  onUpdateAvailable: subscribe('update:available'),
  onUpdateDownloaded: subscribe('update:downloaded'),
  onUpdateProgress: subscribe('update:progress'),
  onUpdateError: subscribe('update:error'),
  onUpdateNotAvailable: subscribe('update:not-available'),
  onUpdateChecking: subscribe('update:checking'),
});
