'use strict';

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { app, BrowserWindow, Menu, ipcMain, shell, clipboard } = require('electron');

const { Store } = require('./lib/store');
const { getNews } = require('./lib/news');
const {
  getPaths,
  ensureGameDirs,
  ensureInstanceDirs,
  getSystemInfo,
  getJavaCandidates,
  pickFolder,
  pickJavaFile,
  pickModpackFile,
  openPath,
  openExternal,
} = require('./lib/system');
const updater = require('./lib/updater');
const bedrock = require('./lib/bedrock');
const gameServer = require('./lib/server');
const skinLibrary = require('./lib/skins');
const {
  installVersion,
  getVersionList,
  getInstalledRecord,
  deleteVersion,
  getFabricLoaders,
  getFabricInfoForVersion,
  getForgeBuilds,
  getNeoForgeBuilds,
  getOptiFineBuilds,
} = require('./lib/mojang');
const game = require('./lib/launcher');
const microsoft = require('./lib/microsoft');
const {
  modsDirOf,
  searchModrinth,
  installModrinthMod,
  searchCurseForge,
  installCurseForgeMod,
  listInstalledMods,
  deleteInstalledMod,
  setModEnabled,
} = require('./lib/mods');
const {
  searchModrinthModpacks,
  installModrinthModpack,
  searchCurseForgeModpacks,
  installCurseForgeModpack,
  peekModpack,
  installLocalModpack,
} = require('./lib/modpacks');

let mainWindow = null;
let store = null;
let isQuitting = false;
const installJobs = new Map();
const microsoftFlows = new Map();

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

async function prepareAccountForLaunch(account, versionId) {
  if (!account || account.type !== 'microsoft') return account;

  const stored = store.getAccount(account.id);
  const auth = store.getAccountAuth(stored);
  try {
    const session = await microsoft.ensureSession({
      auth,
      onStatus: (status) =>
        send('launch:status', {
          versionId,
          percent: 0,
          ...status,
        }),
    });
    store.setAccountAuth(account.id, session.auth);
    if (session.profile) store.updateMicrosoftProfile(account.id, session.profile);
    const refreshed = store.getAccount(account.id);
    return { ...refreshed, auth: session.auth };
  } catch (error) {
    const wrapped = new Error(error?.message || 'Не удалось обновить сессию Microsoft');
    wrapped.code = error?.code || 'AUTH_ERROR';
    wrapped.authRequired = [
      'AUTH_REQUIRED',
      'NO_PROFILE',
      'NOT_OWNED',
      'MINECRAFT_LOGIN',
      'DECLINED',
      'CODE_EXPIRED',
    ].includes(wrapped.code);
    throw wrapped;
  }
}

function createWindow() {
  const iconPath = path.join(__dirname, '..', '..', 'assets', 'icon.png');

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1000,
    minHeight: 660,
    show: false,
    frame: false,
    backgroundColor: '#07080c',
    title: 'Y LaYncher',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  Menu.setApplicationMenu(null);
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (process.argv.includes('--dev')) {
      mainWindow.webContents.openDevTools({ mode: 'detach' });
    }
  });

  mainWindow.on('maximize', () => send('window:maximized', true));
  mainWindow.on('unmaximize', () => send('window:maximized', false));
  mainWindow.on('close', (event) => {
    // Keep the process (and the running game) alive when the user closes the
    // window during a session. The window comes back automatically on exit.
    if (!isQuitting && game.isRunning()) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error('[renderer] gone:', details);
  });
}

function registerIpc() {
  ipcMain.handle('app:info', async () => {
    const settings = store.getSettings();
    const paths = getPaths(settings.gameDir, store.effectiveGameDir());
    await ensureGameDirs(paths).catch(() => {});
    await ensureInstanceDirs(paths).catch(() => {});
    const selected = store.getSelectedInstance();
    return {
      ...(await getSystemInfo(settings)),
      configFile: store.file,
      running: game.runningInfo(),
      paths,
      instance: selected
        ? { ...selected, gameDir: store.effectiveGameDir(selected) }
        : null,
    };
  });

  ipcMain.handle('config:get', () => store.publicConfig());

  /* ------------------------- игровые профили (Instances) ------------------------- */

  ipcMain.handle('instances:create', async (_event, payload = {}) => {
    const source = payload.copyFromId ? store.getInstance(payload.copyFromId) : null;
    const instance = store.createInstance({
      name: payload.name,
      versionId: payload.versionId || source?.versionId,
    });
    if (source && !source.isDefault) {
      const dest = store.effectiveGameDir(instance);
      try {
        await fs.promises.cp(store.effectiveGameDir(source), dest, {
          recursive: true,
          force: false,
          errorOnExist: false,
        });
      } catch {
        /* копия папки не удалась — профиль всё равно создан пустым */
      }
    } else if (source && source.isDefault) {
      // Копируем только содержимое мира из общей папки, не версии/библиотеки.
      const srcDir = store.effectiveGameDir(source);
      const dest = store.effectiveGameDir(instance);
      for (const sub of ['mods', 'saves', 'resourcepacks']) {
        try {
          await fs.promises.cp(path.join(srcDir, sub), path.join(dest, sub), {
            recursive: true,
            force: false,
            errorOnExist: false,
          });
        } catch {
          /* ignore */
        }
      }
    }
    if (source) {
      try {
        store.updateInstance(instance.id, {
          memoryMax: source.memoryMax,
          memoryMin: source.memoryMin,
          width: source.width,
          height: source.height,
          fullscreen: source.fullscreen,
          javaPath: source.javaPath,
          jvmArgs: source.jvmArgs,
        });
      } catch {
        /* ignore */
      }
    }
    return { instance: { ...store.getInstance(instance.id), gameDir: store.effectiveGameDir(instance) }, config: store.publicConfig() };
  });

  ipcMain.handle('instances:update', (_event, { id, patch } = {}) => {
    const instance = store.updateInstance(id, patch || {});
    // Выбор версии на главной синхронизируем с глобальной настройкой —
    // её читают старые места и дефолтный профиль.
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'versionId')) {
      store.patchSettings({ selectedVersion: instance.versionId });
    }
    return { instance: { ...instance, gameDir: store.effectiveGameDir(instance) }, config: store.publicConfig() };
  });

  ipcMain.handle('instances:select', (_event, { id } = {}) => {
    const instance = store.selectInstance(id);
    return { instance: { ...instance, gameDir: store.effectiveGameDir(instance) }, config: store.publicConfig() };
  });

  ipcMain.handle('instances:duplicate', async (_event, { id } = {}) => {
    const source = store.getInstance(id);
    if (!source) throw new Error('Профиль не найден');
    const { id: _ignored, ...sourceCopy } = source;
    const provisionalName = `${source.name} (копия)`.slice(0, 40);
    // Имя может совпасть при повторном дублировании — добавляем номер.
    let name = provisionalName;
    let counter = 2;
    while (store.get().instances.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
      name = `${source.name} (копия ${counter})`.slice(0, 40);
      counter += 1;
    }
    const instance = store.addDuplicatedInstance({
      name,
      versionId: source.versionId,
      source: sourceCopy,
    });
    const dest = store.effectiveGameDir(instance);
    await fs.promises.mkdir(dest, { recursive: true });
    if (!source.isDefault) {
      await fs.promises.cp(store.effectiveGameDir(source), dest, {
        recursive: true,
        force: false,
        errorOnExist: false,
      });
    } else {
      const srcDir = store.effectiveGameDir(source);
      for (const sub of ['mods', 'saves', 'resourcepacks']) {
        try {
          await fs.promises.cp(path.join(srcDir, sub), path.join(dest, sub), {
            recursive: true,
            force: false,
            errorOnExist: false,
          });
        } catch {
          /* ignore */
        }
      }
    }
    return { instance: { ...store.getInstance(instance.id), gameDir: dest }, config: store.publicConfig() };
  });

  ipcMain.handle('instances:delete', async (_event, { id } = {}) => {
    if (game.isRunning() && game.runningInfo()?.instanceId === id) {
      throw new Error('Нельзя удалить профиль, пока игра запущена');
    }
    const removed = store.removeInstance(id);
    const dir = removed.gameDir || store.instanceDir(removed.id);
    // Папка профиля удаляется целиком: saves, mods и настройки мира.
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
    return { config: store.publicConfig() };
  });

  ipcMain.handle('instances:details', async () => {
    const details = [];
    for (const instance of store.get().instances) {
      const dir = store.effectiveGameDir(instance);
      const count = async (sub) => {
        try {
          const entries = await fs.promises.readdir(path.join(dir, sub), { withFileTypes: true });
          return entries.filter((entry) => entry.isDirectory()).length;
        } catch {
          return 0;
        }
      };
      const modsEntries = await fs.promises
        .readdir(path.join(dir, 'mods'))
        .catch(() => []);
      details.push({
        id: instance.id,
        saves: await count('saves'),
        mods: modsEntries.filter((name) => /\.jar(\.disabled)?$/i.test(name)).length,
      });
    }
    return { ok: true, details };
  });

  /* ------------------------- автообновление ------------------------- */

  ipcMain.handle('update:status', () => updater.getStatus());
  ipcMain.handle('update:check', async () => updater.checkForUpdates());
  ipcMain.handle('update:download', async () => updater.downloadUpdate());
  ipcMain.handle('update:install', () => updater.quitAndInstall());

  /* ------------------------- Bedrock Edition (Windows) ------------------------- */

  ipcMain.handle('bedrock:status', async () => bedrock.detect());
  ipcMain.handle('bedrock:download', async () =>
    bedrock.downloadInstaller({
      onProgress: (progress) => send('bedrock:progress', progress),
    }),
  );
  ipcMain.handle('bedrock:install', async () =>
    bedrock.installInstaller({ msiPath: (await bedrock.detect()).installerPath }),
  );
  ipcMain.handle('bedrock:launch', async () => {
    const state = await bedrock.detect();
    return bedrock.launch(state);
  });
  ipcMain.handle('bedrock:store', async () => bedrock.openStore());
  ipcMain.handle('bedrock:worlds', async () => bedrock.openWorlds());

  /* ------------------------- свой Minecraft-сервер ------------------------- */

  async function resolveServerVersionId(versionId) {
    if (versionId !== 'latest-release' && versionId !== 'latest-snapshot') return versionId;
    const list = await getVersionList(store.gameDir());
    const target = versionId === 'latest-release' ? list.latest?.release : list.latest?.snapshot;
    if (!target) throw new Error('Не удалось определить актуальную версию сервера');
    return target;
  }

  ipcMain.handle('servers:list', async () => ({
    ok: true,
    servers: store.publicConfig().servers,
    selectedServerId: store.get().selectedServerId,
    running: gameServer.runningInfo(),
  }));

  ipcMain.handle('servers:create', (_event, payload = {}) => {
    const server = store.createServer(payload);
    return {
      ok: true,
      server: { ...server, dir: store.serverDir(server) },
      config: store.publicConfig(),
    };
  });

  ipcMain.handle('servers:update', (_event, { id, patch } = {}) => {
    const server = store.updateServer(id, patch || {});
    return {
      ok: true,
      server: { ...server, dir: store.serverDir(server) },
      config: store.publicConfig(),
    };
  });

  ipcMain.handle('servers:select', (_event, { id } = {}) => {
    const server = store.selectServer(id);
    return {
      ok: true,
      server: { ...server, dir: store.serverDir(server) },
      config: store.publicConfig(),
    };
  });

  ipcMain.handle('servers:delete', async (_event, { id } = {}) => {
    const server = store.getServer(id);
    if (!server) throw new Error('Сервер не найден');
    const running = gameServer.runningInfo();
    if (running && running.dir === store.serverDir(server)) {
      throw new Error('Сначала остановите сервер');
    }
    const removed = store.removeServer(id);
    await fs.promises.rm(store.serverDir(removed), { recursive: true, force: true }).catch(() => {});
    return { ok: true, config: store.publicConfig() };
  });

  ipcMain.handle('server:download', async (_event, { id } = {}) => {
    const server = store.getServer(id);
    if (!server) return { ok: false, error: 'Сервер не найден' };
    try {
      const versionId = await resolveServerVersionId(server.versionId);
      send('server:progress', { stage: 'download', message: `Скачивание сервера ${versionId}…`, percent: 0, serverId: id });
      const result = await gameServer.downloadServerJar({
        versionId,
        dir: store.serverDir(server),
        onProgress: (p) => send('server:progress', { ...p, serverId: id }),
      });
      return { ok: true, ...result, versionId };
    } catch (error) {
      return { ok: false, code: error?.code || 'SERVER_DOWNLOAD_FAILED', error: error.message };
    }
  });

  ipcMain.handle('server:start', async (_event, { id } = {}) => {
    const server = store.getServer(id);
    if (!server) return { ok: false, error: 'Сервер не найден' };
    if (gameServer.isRunning()) return { ok: false, error: 'Сервер уже запущен' };
    if (!server.eulaAccepted) {
      return {
        ok: false,
        code: 'EULA_REQUIRED',
        error: 'Подтвердите согласие с EULA Mojang в карточке сервера перед запуском',
      };
    }
    const dir = store.serverDir(server);
    try {
      const versionId = await resolveServerVersionId(server.versionId);
      gameServer.clearLogBuffer();
      if (!(await fs.promises.stat(gameServer.serverJarPath(dir)).catch(() => null))) {
        send('server:log', { line: `[Server] Скачивание server.jar ${versionId}…`, source: 'launcher' });
        await gameServer.downloadServerJar({ versionId, dir });
      }
      await gameServer.writeEula(dir, true);
      await gameServer.writeServerProperties(dir, {
        motd: server.motd,
        gamemode: server.gamemode,
        difficulty: server.difficulty,
        maxPlayers: server.maxPlayers,
        port: server.port,
        onlineMode: server.onlineMode,
        levelType: server.levelType,
      });
      send('server:log', { line: `[Server] Подбор Java для ${versionId}…`, source: 'launcher' });
      const { javaPath } = await gameServer.resolveJava({
        versionId,
        preferredJavaPath: store.getSettings().javaPath,
        onProgress: (p) => send('server:log', { line: `[Server] ${p.message}`, source: 'launcher' }),
      });
      gameServer.startServer({
        dir,
        javaPath,
        memoryMax: server.memoryMax,
        onLog: (line, source) => send('server:log', { line, source }),
        onStarted: (info) => send('server:started', { ...info, serverId: id }),
        onExit: (info) => send('server:exited', { ...info, serverId: id }),
      });
      return { ok: true, versionId };
    } catch (error) {
      return { ok: false, code: error?.code || 'SERVER_START_FAILED', error: error.message };
    }
  });

  ipcMain.handle('server:stop', () => ({ ok: true, stopped: gameServer.stopServer() }));
  ipcMain.handle('server:command', (_event, { command } = {}) => ({
    ok: true,
    sent: gameServer.sendCommand(command),
  }));
  ipcMain.handle('server:status', () => ({
    ok: true,
    running: gameServer.runningInfo(),
    logs: gameServer.getLogBuffer(),
  }));
  ipcMain.handle('server:open-folder', async (_event, { id } = {}) => {
    const server = store.getServer(id);
    if (!server) return { ok: false, error: 'Сервер не найден' };
    return openPath(store.serverDir(server));
  });

  ipcMain.handle('settings:patch', (_event, patch) => {
    const next = { ...patch };
    if (next.memoryMax != null) {
      next.memoryMax = Math.max(512, Math.min(65536, Math.round(Number(next.memoryMax) || 4096)));
    }
    if (next.memoryMin != null) {
      next.memoryMin = Math.max(256, Math.min(next.memoryMax || 65536, Math.round(Number(next.memoryMin) || 512)));
    }
    if (next.width != null) next.width = Math.max(640, Math.min(7680, Math.round(Number(next.width) || 1280)));
    if (next.height != null) next.height = Math.max(480, Math.min(4320, Math.round(Number(next.height) || 720)));
    return store.patchSettings(next);
  });

  ipcMain.handle('accounts:add', (_event, { name }) => {
    const account = store.addAccount(name);
    store.selectAccount(account.id);
    return { account: store.publicAccount(account), config: store.publicConfig() };
  });

  ipcMain.handle('accounts:remove', (_event, { id }) => {
    store.removeAccount(id);
    return { config: store.publicConfig() };
  });

  ipcMain.handle('accounts:select', (_event, { id }) => {
    store.selectAccount(id);
    return { config: store.publicConfig() };
  });

  ipcMain.handle('accounts:microsoft-start', async () => {
    for (const flow of microsoftFlows.values()) flow.cancelled = true;
    microsoftFlows.clear();

    const flowId = crypto.randomUUID();
    const flow = { flowId, cancelled: false, createdAt: Date.now() };
    microsoftFlows.set(flowId, flow);

    try {
      const device = await microsoft.startDeviceCode();
      flow.device = device;
      openExternal(device.verificationUri).catch(() => {});
      send('microsoft:status', {
        flowId,
        stage: 'waiting',
        message: 'Ожидаем подтверждение в браузере…',
      });

      (async () => {
        try {
          const tokens = await microsoft.pollDeviceCode({
            deviceCode: device.deviceCode,
            interval: device.interval,
            expiresIn: device.expiresIn,
            isCancelled: () => flow.cancelled,
            onStatus: (status) => send('microsoft:status', { flowId, ...status }),
          });
          const session = await microsoft.loginWithTokens(tokens, {
            onStatus: (status) => {
              if (!flow.cancelled) send('microsoft:status', { flowId, ...status });
            },
          });
          if (flow.cancelled) return;
          const account = store.addMicrosoftAccount(session.profile, session.auth);
          send('microsoft:done', {
            flowId,
            account: store.publicAccount(account),
            config: store.publicConfig(),
          });
        } catch (error) {
          send('microsoft:error', {
            flowId,
            error: error?.message || 'Не удалось войти через Microsoft',
            code: error?.code || 'AUTH_ERROR',
            cancelled: Boolean(error?.cancelled) || flow.cancelled,
          });
        } finally {
          microsoftFlows.delete(flowId);
        }
      })();

      return {
        ok: true,
        flowId,
        userCode: device.userCode,
        verificationUri: device.verificationUri,
        expiresIn: device.expiresIn,
        interval: device.interval,
      };
    } catch (error) {
      microsoftFlows.delete(flowId);
      return {
        ok: false,
        error: error?.message || 'Не удалось начать вход через Microsoft',
        code: error?.code || 'AUTH_ERROR',
      };
    }
  });

  ipcMain.handle('accounts:microsoft-cancel', (_event, { flowId } = {}) => {
    const flow = microsoftFlows.get(flowId);
    if (!flow) return { ok: false };
    flow.cancelled = true;
    return { ok: true };
  });

  ipcMain.handle('clipboard:write', (_event, { text } = {}) => {
    clipboard.writeText(String(text || ''));
    return { ok: true };
  });

  ipcMain.handle('versions:list', async (_event, { force } = {}) => {
    const data = await getVersionList(store.gameDir(), Boolean(force), store.effectiveGameDir());
    const config = store.get();
    return {
      ...data,
      stats: config.stats,
      selectedVersion: config.settings.selectedVersion,
      latest: data.latest,
      instances: store.publicConfig().instances,
      selectedInstanceId: config.selectedInstanceId,
    };
  });

  ipcMain.handle('versions:install', async (_event, { versionId, loader = 'vanilla', loaderVersion }) => {
    if (!versionId) throw new Error('Не указана версия');
    const jobId = crypto.randomUUID();
    const job = { cancelled: false, versionId, loader };
    const instanceAtStart = store.getSelectedInstance();
    installJobs.set(jobId, job);

    const run = async () => {
      try {
        const record = await installVersion({
          versionId,
          loader,
          loaderVersion,
          gameDir: store.gameDir(),
          onProgress: (progress) =>
            send('install:progress', { jobId, versionId, loader, ...progress }),
          isCancelled: () => job.cancelled,
        });
        // Профиль, в котором начали установку, теперь указывает на эту сборку.
        if (record?.id && instanceAtStart) {
          try {
            store.updateInstance(instanceAtStart.id, { versionId: record.id });
            store.patchSettings({ selectedVersion: record.id });
          } catch {
            /* профиль могли удалить во время установки */
          }
        }
        const installed = await getVersionList(store.gameDir(), false, store.effectiveGameDir());
        send('install:done', {
          jobId,
          versionId,
          loader,
          record,
          installed: installed.installed,
          config: store.publicConfig(),
        });
      } catch (error) {
        send('install:error', {
          jobId,
          versionId,
          loader,
          error: error?.message || 'Неизвестная ошибка',
          cancelled: Boolean(error?.cancelled),
        });
      } finally {
        installJobs.delete(jobId);
      }
    };

    run();
    return { ok: true, jobId };
  });

  ipcMain.handle('install:cancel', (_event, { jobId }) => {
    const job = installJobs.get(jobId);
    if (!job) return { ok: false, error: 'Задача не найдена' };
    job.cancelled = true;
    return { ok: true };
  });

  ipcMain.handle('versions:delete', async (_event, { versionId }) => {
    if (game.isRunning() && game.runningInfo()?.versionId === versionId) {
      throw new Error('Нельзя удалить версию, пока игра запущена');
    }
    await deleteVersion(versionId, store.gameDir());
    // Профили, указывавшие на удалённую сборку, возвращаются к последнему релизу.
    for (const instance of [...store.get().instances]) {
      if (instance.versionId === versionId) {
        try {
          store.updateInstance(instance.id, { versionId: 'latest-release' });
        } catch {
          /* ignore */
        }
      }
    }
    if (store.get().settings.selectedVersion === versionId) {
      store.patchSettings({ selectedVersion: 'latest-release' });
    }
    return {
      installed: await getVersionList(store.gameDir(), false, store.effectiveGameDir()).then(
        (data) => data.installed,
      ),
      config: store.publicConfig(),
    };
  });

  ipcMain.handle('versions:open-folder', async (_event, { kind = 'game', versionId, instanceId }) => {
    const instance = instanceId ? store.getInstance(instanceId) : store.getSelectedInstance();
    const paths = getPaths(store.gameDir(), store.effectiveGameDir(instance));
    let target = paths.gameDir;
    if (kind === 'mods') target = path.join(paths.gameDir, 'mods');
    else if (kind === 'version' && versionId) target = path.join(paths.versions, versionId);
    else if (kind === 'logs') target = path.join(paths.gameDir, 'logs');
    else if (kind === 'saves') target = path.join(paths.gameDir, 'saves');
    else if (kind === 'instance') target = paths.gameDir;
    return openPath(target);
  });

  ipcMain.handle('fabric:loaders', async (_event, { gameVersion }) => {
    const loaders = await getFabricLoaders(gameVersion);
    return loaders;
  });

  ipcMain.handle('loader:builds', async (_event, { loader, gameVersion }) => {
    if (!gameVersion) return [];
    if (loader === 'forge') return getForgeBuilds(gameVersion);
    if (loader === 'neoforge') return getNeoForgeBuilds(gameVersion);
    if (loader === 'optifine') return getOptiFineBuilds(gameVersion);
    if (loader === 'fabric') return getFabricLoaders(gameVersion);
    return [];
  });

  ipcMain.handle('mods:status', () => ({
    curseforgeKey: Boolean(store.getSettings().curseforgeApiKey),
  }));

  ipcMain.handle('mods:set-curseforge-key', (_event, { key } = {}) => {
    const value = String(key || '').trim();
    store.patchSettings({ curseforgeApiKey: value });
    return { ok: true, curseforgeKey: Boolean(value) };
  });

  ipcMain.handle('mods:search', async (_event, payload = {}) => {
    const source = payload.source === 'curseforge' ? 'curseforge' : 'modrinth';
    const options = {
      query: String(payload.query || ''),
      gameVersion: String(payload.gameVersion || ''),
      loader: payload.loader ? String(payload.loader) : '',
      offset: Number(payload.offset) || 0,
      limit: Number(payload.limit) || 20,
      sort: String(payload.sort || 'relevance'),
    };

    try {
      const data =
        source === 'curseforge'
          ? await searchCurseForge({ ...options, apiKey: store.getSettings().curseforgeApiKey })
          : await searchModrinth(options);
      return { ok: true, ...data };
    } catch (error) {
      return {
        ok: false,
        code: error?.code || 'MODS_SEARCH_FAILED',
        error: error?.message || 'Не удалось выполнить поиск',
      };
    }
  });

  ipcMain.handle('mods:install', async (_event, payload = {}) => {
    const source = payload.source === 'curseforge' ? 'curseforge' : 'modrinth';
    const options = {
      projectId: String(payload.projectId || ''),
      gameVersion: String(payload.gameVersion || ''),
      loader: payload.loader ? String(payload.loader) : '',
      gameDir: store.effectiveGameDir(),
      isCancelled: () => false,
    };

    try {
      const result =
        source === 'curseforge'
          ? await installCurseForgeMod({ ...options, apiKey: store.getSettings().curseforgeApiKey })
          : await installModrinthMod(options);
      return { ok: true, ...result };
    } catch (error) {
      return {
        ok: false,
        code: error?.code || 'MODS_INSTALL_FAILED',
        error: error?.message || 'Не удалось установить мод',
      };
    }
  });

  ipcMain.handle('mods:installed', async () => {
    try {
      return { ok: true, mods: await listInstalledMods(store.effectiveGameDir()) };
    } catch (error) {
      return { ok: false, error: error?.message || 'Не удалось прочитать папку mods', mods: [] };
    }
  });

  ipcMain.handle('mods:delete', async (_event, { fileName } = {}) => {
    try {
      return { ok: true, mods: await deleteInstalledMod(store.effectiveGameDir(), fileName) };
    } catch (error) {
      return { ok: false, error: error?.message || 'Не удалось удалить мод', mods: [] };
    }
  });

  ipcMain.handle('mods:toggle', async (_event, { fileName, enabled } = {}) => {
    try {
      return { ok: true, mods: await setModEnabled(store.effectiveGameDir(), fileName, Boolean(enabled)) };
    } catch (error) {
      return { ok: false, error: error?.message || 'Не удалось переключить мод', mods: [] };
    }
  });

  ipcMain.handle('mods:open-folder', () => openPath(modsDirOf(store.effectiveGameDir())));

  /* ------------------------- сборки модов (modpacks) ------------------------- */

  ipcMain.handle('modpacks:search', async (_event, payload = {}) => {
    const source = payload.source === 'curseforge' ? 'curseforge' : 'modrinth';
    const options = {
      query: String(payload.query || ''),
      gameVersion: String(payload.gameVersion || ''),
      loader: payload.loader ? String(payload.loader) : '',
      offset: Number(payload.offset) || 0,
      limit: Number(payload.limit) || 20,
      sort: String(payload.sort || 'relevance'),
    };
    try {
      const data =
        source === 'curseforge'
          ? await searchCurseForgeModpacks({ ...options, apiKey: store.getSettings().curseforgeApiKey })
          : await searchModrinthModpacks(options);
      return { ok: true, ...data };
    } catch (error) {
      return {
        ok: false,
        code: error?.code || 'MODPACKS_SEARCH_FAILED',
        error: error?.message || 'Не удалось выполнить поиск сборок',
      };
    }
  });

  ipcMain.handle('modpacks:install', async (_event, payload = {}) => {
    const source = payload.source === 'curseforge' ? 'curseforge' : 'modrinth';
    const title = String(payload.name || 'Сборка').trim() || 'Сборка';
    let name = title.slice(0, 40);
    let counter = 2;
    while (store.get().instances.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
      name = `${title} (${counter})`.slice(0, 40);
      counter += 1;
    }
    const instance = store.createInstance({ name, versionId: 'latest-release' });
    const instanceDir = store.effectiveGameDir(instance);
    const sharedDir = store.gameDir();
    const paths = getPaths(sharedDir);
    const progress = (stage, message, percent) =>
      send('modpack:progress', { stage, message, percent, pack: name });

    const ensureVersion = async ({ gameVersion, loader, loaderVersion }) => {
      if (!gameVersion) throw new Error('В сборке не указана версия Minecraft');
      const record = await installVersion({
        versionId: gameVersion,
        loader: loader || 'vanilla',
        loaderVersion,
        gameDir: sharedDir,
        onProgress: (entry) => progress('loader', entry.message, entry.percent),
        isCancelled: () => false,
      });
      return record.id;
    };

    try {
      progress('download', `Установка сборки «${name}»…`, 0);
      const result =
        source === 'curseforge'
          ? await installCurseForgeModpack({
              projectId: String(payload.projectId || ''),
              gameVersion: String(payload.gameVersion || ''),
              loader: payload.loader ? String(payload.loader) : '',
              apiKey: store.getSettings().curseforgeApiKey,
              instanceDir,
              cacheDir: paths.cache,
              ensureVersion,
              onProgress: (entry) => progress(entry.stage, entry.message, entry.percent),
            })
          : await installModrinthModpack({
              projectId: String(payload.projectId || ''),
              gameVersion: String(payload.gameVersion || ''),
              loader: payload.loader ? String(payload.loader) : '',
              instanceDir,
              cacheDir: paths.cache,
              ensureVersion,
              onProgress: (entry) => progress(entry.stage, entry.message, entry.percent),
            });
      if (result.recordId) {
        try {
          store.updateInstance(instance.id, { versionId: result.recordId });
          store.patchSettings({ selectedVersion: result.recordId });
        } catch {
          /* ignore */
        }
      }
      store.selectInstance(instance.id);
      progress('done', `Сборка «${name}» установлена`, 100);
      return {
        ok: true,
        instance: { ...store.getInstance(instance.id), gameDir: instanceDir },
        config: store.publicConfig(),
        ...result,
      };
    } catch (error) {
      try {
        store.removeInstance(instance.id);
      } catch {
        /* ignore */
      }
      await fs.promises.rm(instanceDir, { recursive: true, force: true }).catch(() => {});
      send('modpack:error', { error: error?.message || 'Не удалось установить сборку', pack: name });
      return {
        ok: false,
        code: error?.code || 'MODPACK_INSTALL_FAILED',
        error: error?.message || 'Не удалось установить сборку',
      };
    }
  });

  ipcMain.handle('modpacks:install-file', async (_event, payload = {}) => {
    const filePath = String(payload.filePath || '');
    if (!filePath) {
      return { ok: false, code: 'MODPACK_NOT_SELECTED', error: 'Не выбран файл сборки' };
    }
    let peek;
    try {
      peek = peekModpack(filePath);
    } catch (error) {
      return { ok: false, code: error?.code || 'BAD_PACK_FILE', error: error?.message || 'Не удалось открыть файл сборки' };
    }
    const title = String(payload.name || peek.name || 'Сборка').trim() || 'Сборка';
    let name = title.slice(0, 40);
    let counter = 2;
    while (store.get().instances.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
      name = `${title} (${counter})`.slice(0, 40);
      counter += 1;
    }
    const instance = store.createInstance({ name, versionId: 'latest-release' });
    const instanceDir = store.effectiveGameDir(instance);
    const sharedDir = store.gameDir();
    const progress = (stage, message, percent) =>
      send('modpack:progress', { stage, message, percent, pack: name });

    const ensureVersion = async ({ gameVersion, loader, loaderVersion }) => {
      if (!gameVersion) throw new Error('В сборке не указана версия Minecraft');
      const record = await installVersion({
        versionId: gameVersion,
        loader: loader || 'vanilla',
        loaderVersion,
        gameDir: sharedDir,
        onProgress: (entry) => progress('loader', entry.message, entry.percent),
        isCancelled: () => false,
      });
      return record.id;
    };

    try {
      progress('download', `Установка сборки «${name}» из файла…`, 0);
      const result = await installLocalModpack({
        filePath,
        instanceDir,
        apiKey: store.getSettings().curseforgeApiKey,
        ensureVersion,
        onProgress: (entry) => progress(entry.stage, entry.message, entry.percent),
      });
      if (result.recordId) {
        try {
          store.updateInstance(instance.id, { versionId: result.recordId });
          store.patchSettings({ selectedVersion: result.recordId });
        } catch {
          /* ignore */
        }
      } else if (peek.gameVersion) {
        try {
          store.updateInstance(instance.id, { versionId: peek.gameVersion });
        } catch {
          /* ignore */
        }
      }
      store.selectInstance(instance.id);
      progress('done', `Сборка «${name}» установлена`, 100);
      return {
        ok: true,
        instance: { ...store.getInstance(instance.id), gameDir: instanceDir },
        config: store.publicConfig(),
        ...result,
      };
    } catch (error) {
      try {
        store.removeInstance(instance.id);
      } catch {
        /* ignore */
      }
      await fs.promises.rm(instanceDir, { recursive: true, force: true }).catch(() => {});
      send('modpack:error', { error: error?.message || 'Не удалось установить сборку', pack: name });
      return {
        ok: false,
        code: error?.code || 'MODPACK_INSTALL_FAILED',
        error: error?.message || 'Не удалось установить сборку',
      };
    }
  });

  ipcMain.handle('skins:list', async () => skinLibrary.list());
  ipcMain.handle('skins:add', async (_event, payload = {}) => {
    try {
      return { ok: true, skin: await skinLibrary.add(payload) };
    } catch (error) {
      return { ok: false, code: error.code || 'SKIN_ADD_FAILED', error: error.message };
    }
  });
  ipcMain.handle('skins:update', async (_event, { id, patch } = {}) => {
    try {
      return { ok: true, skin: await skinLibrary.update(id, patch || {}) };
    } catch (error) {
      return { ok: false, code: error.code || 'SKIN_UPDATE_FAILED', error: error.message };
    }
  });
  ipcMain.handle('skins:active', async (_event, { id } = {}) => {
    try {
      return { ok: true, ...(await skinLibrary.setActive(id || null)) };
    } catch (error) {
      return { ok: false, code: error.code || 'SKIN_ACTIVE_FAILED', error: error.message };
    }
  });
  ipcMain.handle('skins:remove', async (_event, { id } = {}) => {
    try {
      return { ok: true, ...(await skinLibrary.remove(id)) };
    } catch (error) {
      return { ok: false, code: error.code || 'SKIN_REMOVE_FAILED', error: error.message };
    }
  });

  ipcMain.handle('skins:current', async () => {
    const account = store.getSelectedAccount();
    if (!account || account.type !== 'microsoft') {
      return { ok: false, code: 'ACCOUNT_REQUIRED', error: 'Для редактора скинов нужен лицензионный Microsoft-аккаунт.' };
    }
    try {
      let auth = store.getAccountAuth(account);
      const session = await microsoft.ensureSession({ auth, onStatus: () => {} });
      if (session.auth) {
        auth = session.auth;
        store.setAccountAuth(account.id, auth);
      }
      if (session.profile) store.updateMicrosoftProfile(account.id, session.profile);
      const skin = await microsoft.fetchCurrentSkin(auth);
      return { ok: true, ...skin, account: store.publicAccount(store.getAccount(account.id)) };
    } catch (error) {
      return { ok: false, code: error?.code || 'SKIN_FETCH_FAILED', error: error?.message || 'Не удалось получить скин' };
    }
  });

  ipcMain.handle('skins:upload', async (_event, { pngDataUrl, variant } = {}) => {
    const account = store.getSelectedAccount();
    if (!account || account.type !== 'microsoft') {
      return { ok: false, code: 'ACCOUNT_REQUIRED', error: 'Для загрузки скина нужен лицензионный Microsoft-аккаунт.' };
    }
    const base64 = String(pngDataUrl || '').replace(/^data:image\/[a-zA-Z]+;base64,/, '');
    if (!base64) return { ok: false, code: 'NO_IMAGE', error: 'Пустое изображение скина' };
    const buffer = Buffer.from(base64, 'base64');
    if (!buffer.length) return { ok: false, code: 'NO_IMAGE', error: 'Пустое изображение скина' };
    try {
      let auth = store.getAccountAuth(account);
      const session = await microsoft.ensureSession({ auth, onStatus: () => {} });
      if (session.auth) {
        auth = session.auth;
        store.setAccountAuth(account.id, auth);
      }
      if (session.profile) store.updateMicrosoftProfile(account.id, session.profile);
      const result = await microsoft.uploadSkin(auth, buffer, variant);
      if (result?.profile) store.updateMicrosoftProfile(account.id, result.profile);
      return { ok: true, profile: result?.profile || null };
    } catch (error) {
      return { ok: false, code: error?.code || 'SKIN_UPLOAD_FAILED', error: error?.message || 'Не удалось загрузить скин' };
    }
  });

  ipcMain.handle('game:launch', async (_event, { versionId, instanceId } = {}) => {
    if (!versionId) return { ok: false, error: 'Версия не выбрана' };
    if (game.isRunning()) return { ok: false, error: 'Игра уже запущена' };

    const instance = instanceId ? store.getInstance(instanceId) : store.getSelectedInstance();
    const settings = store.effectiveSettings(instance);
    const sharedDir = settings.sharedGameDir;
    store.ensureInstanceDirs(instance);
    let account = store.getSelectedAccount();
    if (!account) return { ok: false, error: 'Сначала добавьте игровой аккаунт' };

    try {
      account = await prepareAccountForLaunch(account, versionId);
    } catch (error) {
      return {
        ok: false,
        error: error.message,
        authRequired: true,
        code: error.code,
      };
    }

    let record = await getInstalledRecord(versionId, sharedDir, settings.gameDir);
    let installedNow = false;
    let installLoader = null;

    if (!record) {
      if (String(versionId).startsWith('fabric-loader-')) {
        const info = await getFabricInfoForVersion(versionId, sharedDir).catch(() => null);
        if (!info) {
          return {
            ok: false,
            error: 'Fabric-сборка не установлена. Установите её в разделе «Версии».',
          };
        }
        installLoader = { loader: 'fabric', gameVersion: info.gameVersion, loaderVersion: info.loaderVersion };
      } else {
        installLoader = { loader: 'vanilla', gameVersion: versionId };
      }
    }

    if (!record || installLoader) {
      const jobId = `launch-${Date.now()}`;
      const job = { cancelled: false, versionId, loader: installLoader?.loader || 'vanilla' };
      installJobs.set(jobId, job);
      const targetVersionId = installLoader?.gameVersion || versionId;
      send('install:progress', {
        jobId,
        versionId: targetVersionId,
        loader: job.loader,
        stage: 'meta',
        message: 'Подготовка к установке…',
        percent: 0,
      });
      try {
        record = await installVersion({
          versionId: targetVersionId,
          loader: job.loader,
          loaderVersion: installLoader?.loaderVersion,
          gameDir: sharedDir,
          onProgress: (progress) =>
            send('install:progress', {
              jobId,
              versionId: targetVersionId,
              loader: job.loader,
              ...progress,
            }),
          isCancelled: () => job.cancelled,
        });
        installedNow = true;
        if (record?.id && instance) {
          try {
            store.updateInstance(instance.id, { versionId: record.id });
          } catch {
            /* ignore */
          }
        }
        send('install:done', {
          jobId,
          versionId: targetVersionId,
          loader: job.loader,
          record,
          installed: await getVersionList(sharedDir, false, settings.gameDir).then((data) => data.installed),
          config: store.publicConfig(),
        });
      } catch (error) {
        send('install:error', {
          jobId,
          versionId: targetVersionId,
          loader: job.loader,
          error: error?.message || 'Не удалось установить версию',
          cancelled: Boolean(error?.cancelled),
        });
        return { ok: false, error: error?.message || 'Не удалось установить версию' };
      } finally {
        installJobs.delete(jobId);
      }
    } else {
      const validation = await game.validateInstallation(record, sharedDir, settings.gameDir);
      if (!validation.ok) {
        const jobId = `repair-${Date.now()}`;
        const loader = ['fabric', 'forge', 'neoforge', 'optifine'].includes(record.loader)
          ? record.loader
          : 'vanilla';
        const targetVersionId = record.gameVersion || record.id;
        send('install:progress', {
          jobId,
          versionId: targetVersionId,
          loader,
          stage: 'meta',
          message: 'Восстановление файлов версии…',
          percent: 0,
        });
        try {
          record = await installVersion({
            versionId: targetVersionId,
            loader,
            loaderVersion: record.loaderVersion,
            gameDir: sharedDir,
            onProgress: (progress) =>
              send('install:progress', {
                jobId,
                versionId: targetVersionId,
                loader,
                ...progress,
              }),
          });
        } catch (error) {
          send('install:error', {
            jobId,
            versionId: targetVersionId,
            loader,
            error: error?.message || 'Не удалось восстановить версию',
          });
          return { ok: false, error: error?.message || 'Не удалось восстановить версию' };
        }
        send('install:done', {
          jobId,
          versionId: targetVersionId,
          loader,
          record,
          installed: await getVersionList(sharedDir, false, settings.gameDir).then((data) => data.installed),
          config: store.publicConfig(),
        });
      }
    }

    try {
      const result = await game.launchVersion({
        record,
        account,
        settings,
        onStatus: (status) => send('launch:status', { versionId: record.id, ...status }),
        onLog: (line, source) => send('game:log', { versionId: record.id, line, source }),
        onStarted: (info) => {
          send('game:started', {
            ...info,
            account: store.publicAccount(store.getAccount(account.id)),
          });
          if (settings.closeOnLaunch && mainWindow) mainWindow.hide();
        },
        onExit: (info) => {
          store.addPlaytime(record.id, info.seconds);
          store.addInstancePlaytime(info.instanceId || instance?.id, info.seconds);
          send('game:exit', {
            ...info,
            account: store.publicAccount(store.getAccount(account.id)),
          });
          if (mainWindow && !mainWindow.isVisible()) {
            mainWindow.show();
            mainWindow.focus();
          }
        },
      });
      return { ok: true, pid: result.pid, record, installedNow };
    } catch (error) {
      return { ok: false, error: error?.message || 'Не удалось запустить игру' };
    }
  });

  ipcMain.handle('game:stop', () => ({ ok: game.stopGame() }));

  ipcMain.handle('game:running', () => ({ running: game.runningInfo() }));

  ipcMain.handle('game:logs', () => game.getLogBuffer());

  ipcMain.handle('game:clear-logs', () => {
    game.clearLogBuffer();
    return { ok: true };
  });

  ipcMain.handle('news:get', async (_event, { force } = {}) => getNews(force));

  ipcMain.handle('system:detect-java', async () => {
    const list = await getJavaCandidates(true);
    return list;
  });

  ipcMain.handle('system:pick-folder', async (_event, { defaultPath } = {}) =>
    pickFolder(defaultPath || store.gameDir()),
  );

  ipcMain.handle('system:pick-java', async (_event, { defaultPath } = {}) =>
    pickJavaFile(defaultPath),
  );

  ipcMain.handle('system:pick-modpack', async (_event, { defaultPath } = {}) =>
    pickModpackFile(defaultPath),
  );

  ipcMain.handle('system:open-path', async (_event, { target }) => openPath(target));

  ipcMain.handle('shell:open-external', async (_event, { url }) => openExternal(url));
  ipcMain.on('window:minimize', () => mainWindow?.minimize());
  ipcMain.on('window:maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('window:close', () => mainWindow?.close());
  ipcMain.handle('window:state', () => ({
    maximized: Boolean(mainWindow?.isMaximized()),
    fullscreen: Boolean(mainWindow?.isFullScreen()),
  }));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('ru.ylayncher.app');
    store = new Store();
    registerIpc();
    createWindow();

    // Автообновление: тихо проверяем новую версию GitHub Releases через
    // несколько секунд после запуска (только в упакованной сборке).
    updater.init(send);
    if (store.getSettings().autoCheckUpdates !== false) {
      setTimeout(() => {
        updater.checkForUpdates().catch(() => {});
      }, 6000);
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
    for (const flow of microsoftFlows.values()) flow.cancelled = true;
    microsoftFlows.clear();
  });

  app.on('window-all-closed', () => {
    if (game.isRunning()) {
      // Keep the launcher alive in the background while Minecraft is running.
      return;
    }
    if (process.platform !== 'darwin') app.quit();
  });

  process.on('uncaughtException', (error) => {
    console.error('[main] uncaught exception:', error);
  });

  process.on('unhandledRejection', (error) => {
    console.error('[main] unhandled rejection:', error);
  });
}
