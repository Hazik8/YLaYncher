'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app, safeStorage } = require('electron');

const DEFAULT_WIDTH = 1280;
const DEFAULT_HEIGHT = 720;

function sealAuth(auth) {
  if (!auth || typeof auth !== 'object') return null;
  const json = JSON.stringify(auth);
  try {
    if (safeStorage?.isEncryptionAvailable()) {
      return `enc:${safeStorage.encryptString(json).toString('base64')}`;
    }
  } catch {
    // Fall back to plain base64 if the OS key store is unavailable.
  }
  return `raw:${Buffer.from(json, 'utf8').toString('base64')}`;
}

function unsealAuth(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  const text = String(value);
  const split = text.indexOf(':');
  if (split < 0) return null;
  const kind = text.slice(0, split);
  const payload = text.slice(split + 1);
  try {
    if (kind === 'enc') {
      if (!safeStorage?.isEncryptionAvailable()) return null;
      return JSON.parse(safeStorage.decryptString(Buffer.from(payload, 'base64')));
    }
    if (kind === 'raw') {
      return JSON.parse(Buffer.from(payload, 'base64').toString('utf8'));
    }
  } catch {
    return null;
  }
  return null;
}

function defaultGameDir() {
  return path.join(app.getPath('appData'), '.minecraft');
}

function createDefaults() {
  return {
    version: 1,
    settings: {
      memoryMax: 4096,
      memoryMin: 512,
      width: DEFAULT_WIDTH,
      height: DEFAULT_HEIGHT,
      fullscreen: false,
      javaPath: '',
      gameDir: defaultGameDir(),
      jvmArgs: '',
      closeOnLaunch: false,
      showConsole: true,
      showBedrock: true,
      showCats: false,
      selectedVersion: 'latest-release',
      curseforgeApiKey: '',
      autoCheckUpdates: true,
    },
    accounts: [],
    selectedAccountId: null,
    // Игровые профили (Instances). Дефолтный профиль живёт в settings.gameDir,
    // остальные — в изолированных папках userData/instances/<id>.
    instances: [],
    selectedInstanceId: null,
    servers: [],
    selectedServerId: null,
    stats: {
      totalSeconds: 0,
      lastPlayed: null,
      lastVersion: null,
      byVersion: {},
    },
  };
}

class Store {
  constructor() {
    this.file = path.join(app.getPath('userData'), 'config.json');
    this.data = createDefaults();
    this.load();
  }

  load() {
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      const parsed = JSON.parse(raw);
      const defaults = createDefaults();
      this.data = {
        ...defaults,
        ...parsed,
        settings: { ...defaults.settings, ...(parsed.settings || {}) },
        stats: { ...defaults.stats, ...(parsed.stats || {}) },
        accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
        instances: Array.isArray(parsed.instances) ? parsed.instances : [],
        selectedInstanceId: parsed.selectedInstanceId || null,
        servers: Array.isArray(parsed.servers) ? parsed.servers : [],
        selectedServerId: parsed.selectedServerId || null,
      };
      this.data.instances = this.data.instances
        .filter((item) => item && typeof item.id === 'string' && item.id)
        .map((item) => normalizeInstance(item));
      this.data.servers = this.data.servers
        .filter((item) => item && typeof item.id === 'string' && item.id)
        .map((item) => normalizeServer(item));
    } catch {
      this.data = createDefaults();
      this.save();
    }

    // Pick the latest release on first run so the home screen feels alive.
    if (!this.data.settings.selectedVersion) {
      this.data.settings.selectedVersion = 'latest-release';
    }
    if (!this.data.selectedAccountId && this.data.accounts.length > 0) {
      this.data.selectedAccountId = this.data.accounts[0].id;
    }
    // Миграция на игровые профили: первый запуск новой версии создаёт дефолтный
    // профиль поверх существующей папки игры, ничего не перемещая.
    if (!this.data.instances.some((item) => item.isDefault)) {
      this.data.instances.unshift(createDefaultInstance(this.data.settings.selectedVersion));
    }
    if (!this.data.instances.some((item) => item.id === this.data.selectedInstanceId)) {
      this.data.selectedInstanceId = this.data.instances[0].id;
    }
    if (this.data.selectedServerId && !this.data.servers.some((item) => item.id === this.data.selectedServerId)) {
      this.data.selectedServerId = null;
    }
    // Аккаунты YLaYncher удалены: вычищаем устаревшую сессию из старых конфигов.
    if (Object.prototype.hasOwnProperty.call(this.data, 'ylAccount')) {
      delete this.data.ylAccount;
      this.save();
    }
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
      fs.renameSync(tmp, this.file);
    } catch (error) {
      console.error('[store] save failed:', error);
    }
  }

  get() {
    return this.data;
  }

  publicAccount(account) {
    if (!account) return null;
    const { auth, ...visible } = account;
    return {
      ...visible,
      hasMicrosoftAuth: Boolean(auth) && account.type === 'microsoft',
    };
  }

  publicConfig() {
    // Never expose the CurseForge API key to the renderer/DOM.
    const settings = { ...this.data.settings };
    delete settings.curseforgeApiKey;
    const { ...visible } = this.data;
    return {
      ...visible,
      settings,
      accounts: this.data.accounts.map((account) => this.publicAccount(account)),
      instances: this.data.instances.map((instance) => ({
        ...instance,
        gameDir: this.effectiveGameDir(instance),
      })),
      servers: this.data.servers.map((server) => ({
        ...server,
        dir: this.serverDir(server),
      })),
    };
  }

  getSettings() {
    return this.data.settings;
  }

  patchSettings(patch) {
    const allowed = [
      'memoryMax',
      'memoryMin',
      'width',
      'height',
      'fullscreen',
      'javaPath',
      'gameDir',
      'jvmArgs',
      'closeOnLaunch',
      'showConsole',
      'showBedrock',
      'showCats',
      'selectedVersion',
      'curseforgeApiKey',
      'autoCheckUpdates',
    ];
    for (const key of allowed) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        this.data.settings[key] = patch[key];
      }
    }
    this.save();
    return this.data.settings;
  }

  gameDir() {
    return this.data.settings.gameDir || defaultGameDir();
  }

  /* ------------------------- игровые профили ------------------------- */

  instanceDir(id) {
    return path.join(app.getPath('userData'), 'instances', String(id));
  }

  getInstance(id = this.data.selectedInstanceId) {
    return this.data.instances.find((item) => item.id === id) || this.data.instances[0] || null;
  }

  getSelectedInstance() {
    return this.getInstance(this.data.selectedInstanceId);
  }

  // Папка мира профиля: дефолтный профиль использует общую папку игры,
  // остальные — изолированную папку со своими saves/mods/ресурспаками.
  // Библиотеки, assets и versions при этом общие (см. sharedGameDir).
  effectiveGameDir(instance) {
    const item = instance || this.getSelectedInstance();
    if (!item) return this.gameDir();
    if (item.isDefault) return this.gameDir();
    return item.gameDir || this.instanceDir(item.id);
  }

  sharedGameDir() {
    return this.gameDir();
  }

  // Глобальные настройки + переопределения профиля. gameDir здесь — папка
  // запуска (мир), sharedGameDir — общая папка с версиями/библиотеками.
  effectiveSettings(instance) {
    const item = instance || this.getSelectedInstance();
    const base = { ...this.data.settings };
    if (!item) {
      return { ...base, sharedGameDir: this.gameDir(), instanceId: null };
    }
    const overrides = {
      memoryMax: item.memoryMax,
      memoryMin: item.memoryMin,
      width: item.width,
      height: item.height,
      fullscreen: item.fullscreen,
      javaPath: item.javaPath,
      jvmArgs: item.jvmArgs,
    };
    for (const [key, value] of Object.entries(overrides)) {
      if (value !== null && value !== undefined) base[key] = value;
    }
    return {
      ...base,
      gameDir: this.effectiveGameDir(item),
      sharedGameDir: this.sharedGameDir(),
      instanceId: item.id,
    };
  }

  ensureInstanceDirs(instance) {
    const dir = this.effectiveGameDir(instance);
    for (const sub of ['', 'mods', 'saves', 'resourcepacks', 'logs']) {
      fs.mkdirSync(path.join(dir, sub), { recursive: true });
    }
    return dir;
  }

  createInstance({ name, versionId } = {}) {
    const clean = String(name || '').trim().slice(0, 40);
    if (!clean) throw new Error('Укажите название профиля');
    if (this.data.instances.some((item) => item.name.toLowerCase() === clean.toLowerCase())) {
      throw new Error('Профиль с таким названием уже существует');
    }
    const id = crypto.randomUUID();
    const stamp = new Date().toISOString();
    const instance = normalizeInstance({
      id,
      name: clean,
      versionId: versionId ? String(versionId) : this.data.settings.selectedVersion || 'latest-release',
      gameDir: this.instanceDir(id),
      isDefault: false,
      createdAt: stamp,
      updatedAt: stamp,
    });
    this.data.instances.push(instance);
    this.data.selectedInstanceId = id;
    this.save();
    this.ensureInstanceDirs(instance);
    return instance;
  }

  // Запись уже продублированного профиля (копирование папки делает main).
  addDuplicatedInstance({ name, versionId, gameDir, source } = {}) {
    const clean = String(name || '').trim().slice(0, 40) || 'Копия профиля';
    const id = crypto.randomUUID();
    const stamp = new Date().toISOString();
    const instance = normalizeInstance({
      id,
      name: clean,
      versionId: versionId || source?.versionId || 'latest-release',
      gameDir: gameDir || this.instanceDir(id),
      isDefault: false,
      memoryMax: source?.memoryMax ?? null,
      memoryMin: source?.memoryMin ?? null,
      width: source?.width ?? null,
      height: source?.height ?? null,
      fullscreen: source?.fullscreen ?? null,
      javaPath: source?.javaPath ?? null,
      jvmArgs: source?.jvmArgs ?? null,
      createdAt: stamp,
      updatedAt: stamp,
    });
    this.data.instances.push(instance);
    this.data.selectedInstanceId = id;
    this.save();
    return instance;
  }

  updateInstance(id, patch = {}) {
    const instance = this.getInstance(id);
    if (!instance) throw new Error('Профиль не найден');
    const allowed = ['name', 'versionId', 'memoryMax', 'memoryMin', 'width', 'height', 'fullscreen', 'javaPath', 'jvmArgs'];
    for (const key of allowed) {
      if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
      let value = patch[key];
      if (key === 'name') {
        value = String(value || '').trim().slice(0, 40);
        if (!value) throw new Error('Укажите название профиля');
        if (
          this.data.instances.some(
            (item) => item.id !== id && item.name.toLowerCase() === value.toLowerCase(),
          )
        ) {
          throw new Error('Профиль с таким названием уже существует');
        }
      }
      if (key === 'versionId') value = String(value || 'latest-release');
      if (key === 'memoryMax') value = value == null || value === '' ? null : Math.max(512, Math.min(65536, Math.round(Number(value) || 4096)));
      if (key === 'memoryMin') value = value == null || value === '' ? null : Math.max(256, Math.min(65536, Math.round(Number(value) || 512)));
      if (key === 'width') value = value == null || value === '' ? null : Math.max(640, Math.min(7680, Math.round(Number(value) || 1280)));
      if (key === 'height') value = value == null || value === '' ? null : Math.max(480, Math.min(4320, Math.round(Number(value) || 720)));
      if (key === 'fullscreen') value = value == null || value === '' ? null : Boolean(value);
      if (key === 'javaPath') value = value ? String(value) : null;
      if (key === 'jvmArgs') value = value ? String(value) : null;
      instance[key] = value;
    }
    instance.updatedAt = new Date().toISOString();
    this.save();
    return instance;
  }

  selectInstance(id) {
    if (!this.data.instances.some((item) => item.id === id)) throw new Error('Профиль не найден');
    this.data.selectedInstanceId = id;
    const instance = this.getInstance(id);
    if (instance?.versionId) this.data.settings.selectedVersion = instance.versionId;
    this.save();
    return instance;
  }

  // Возвращает удалённую запись; папку удаляет вызывающий код (main, async).
  removeInstance(id) {
    const instance = this.data.instances.find((item) => item.id === id);
    if (!instance) throw new Error('Профиль не найден');
    if (instance.isDefault) throw new Error('Основной профиль удалить нельзя');
    if (this.data.instances.length <= 1) throw new Error('Нельзя удалить последний профиль');
    this.data.instances = this.data.instances.filter((item) => item.id !== id);
    if (this.data.selectedInstanceId === id) {
      this.data.selectedInstanceId = this.data.instances[0]?.id || null;
      const fallback = this.getSelectedInstance();
      if (fallback?.versionId) this.data.settings.selectedVersion = fallback.versionId;
    }
    this.save();
    return instance;
  }

  /* ------------------------- свои серверы ------------------------- */

  serverDir(server) {
    const item = typeof server === 'string' ? this.getServer(server) : server;
    if (!item) return path.join(app.getPath('userData'), 'servers');
    return item.dir || path.join(app.getPath('userData'), 'servers', item.id);
  }

  getServer(id = this.data.selectedServerId) {
    return this.data.servers.find((item) => item.id === id) || this.data.servers[0] || null;
  }

  getSelectedServer() {
    return this.data.servers.find((item) => item.id === this.data.selectedServerId) || this.data.servers[0] || null;
  }

  createServer(payload = {}) {
    const stamp = new Date().toISOString();
    const id = crypto.randomUUID();
    const server = normalizeServer({
      id,
      name: String(payload.name || '').trim().slice(0, 40) || 'Новый сервер',
      versionId: payload.versionId ? String(payload.versionId) : 'latest-release',
      port: payload.port,
      motd: payload.motd,
      gamemode: payload.gamemode,
      difficulty: payload.difficulty,
      maxPlayers: payload.maxPlayers,
      onlineMode: payload.onlineMode,
      levelType: payload.levelType,
      memoryMax: payload.memoryMax,
      createdAt: stamp,
      updatedAt: stamp,
    });
    server.dir = this.serverDir(server);
    this.data.servers.push(server);
    this.data.selectedServerId = id;
    this.save();
    fs.mkdirSync(server.dir, { recursive: true });
    return server;
  }

  updateServer(id, patch = {}) {
    const server = this.getServer(id);
    if (!server) throw new Error('Сервер не найден');
    const allowed = ['name', 'versionId', 'port', 'motd', 'gamemode', 'difficulty', 'maxPlayers', 'onlineMode', 'levelType', 'memoryMax', 'eulaAccepted'];
    for (const key of allowed) {
      if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
      let value = patch[key];
      if (key === 'name') value = String(value || '').trim().slice(0, 40) || server.name;
      if (key === 'versionId') value = String(value || 'latest-release');
      if (key === 'port') value = Math.max(1, Math.min(65535, Math.round(Number(value) || 25565)));
      if (key === 'maxPlayers') value = Math.max(1, Math.min(1000, Math.round(Number(value) || 20)));
      if (key === 'memoryMax') value = Math.max(512, Math.min(65536, Math.round(Number(value) || 4096)));
      if (key === 'gamemode') value = ['survival', 'creative', 'adventure', 'spectator'].includes(value) ? value : 'survival';
      if (key === 'difficulty') value = ['peaceful', 'easy', 'normal', 'hard'].includes(value) ? value : 'normal';
      if (key === 'levelType') value = ['normal', 'flat', 'largeBiomes', 'amplified'].includes(value) ? value : 'normal';
      if (key === 'onlineMode' || key === 'eulaAccepted') value = Boolean(value);
      if (key === 'motd') value = String(value || '').slice(0, 120);
      server[key] = value;
    }
    server.updatedAt = new Date().toISOString();
    this.save();
    return server;
  }

  selectServer(id) {
    if (!this.data.servers.some((item) => item.id === id)) throw new Error('Сервер не найден');
    this.data.selectedServerId = id;
    this.save();
    return this.getServer(id);
  }

  removeServer(id) {
    const server = this.data.servers.find((item) => item.id === id);
    if (!server) throw new Error('Сервер не найден');
    this.data.servers = this.data.servers.filter((item) => item.id !== id);
    if (this.data.selectedServerId === id) this.data.selectedServerId = this.data.servers[0]?.id || null;
    this.save();
    return server;
  }

  addInstancePlaytime(id, seconds) {
    const instance = this.data.instances.find((item) => item.id === id);
    const value = Math.max(0, Math.round(Number(seconds) || 0));
    if (!instance || !value) return;
    instance.playSeconds = (instance.playSeconds || 0) + value;
    instance.lastPlayedAt = new Date().toISOString();
    instance.updatedAt = instance.lastPlayedAt;
    this.save();
  }

  getAccount(id = this.data.selectedAccountId) {
    return this.data.accounts.find((account) => account.id === id) || null;
  }

  getSelectedAccount() {
    return this.getAccount(this.data.selectedAccountId);
  }

  selectAccount(id) {
    if (!this.getAccount(id)) throw new Error('Аккаунт не найден');
    this.data.selectedAccountId = id;
    this.save();
    return this.data.accounts;
  }

  addAccount(name) {
    const clean = String(name || '').trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(clean)) {
      throw new Error('Ник должен содержать от 3 до 16 символов: A–Z, 0–9 и _');
    }
    if (this.data.accounts.some((a) => a.name.toLowerCase() === clean.toLowerCase())) {
      throw new Error('Аккаунт с таким ником уже добавлен');
    }
    const id = crypto.randomUUID();
    const uuid = offlineUuid(clean);
    const account = {
      id,
      name: clean,
      uuid,
      type: 'offline',
      createdAt: new Date().toISOString(),
    };
    this.data.accounts.push(account);
    this.data.selectedAccountId = id;
    this.save();
    return account;
  }

  addMicrosoftAccount(profile, auth) {
    const name = String(profile?.name || '').trim();
    const uuid = String(profile?.id || '').trim();
    if (!name || !uuid) throw new Error('Microsoft не вернул профиль Minecraft');
    if (!auth) throw new Error('Microsoft не вернул токены входа');

    let account = this.data.accounts.find(
      (item) => item.type === 'microsoft' && item.uuid.toLowerCase() === uuid.toLowerCase(),
    );
    if (account) {
      account.name = name;
      account.uuid = uuid;
      account.auth = sealAuth(auth);
      account.updatedAt = new Date().toISOString();
    } else {
      account = {
        id: crypto.randomUUID(),
        name,
        uuid,
        type: 'microsoft',
        auth: sealAuth(auth),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      this.data.accounts.push(account);
    }

    this.data.selectedAccountId = account.id;
    this.save();
    return account;
  }

  getAccountAuth(accountOrId) {
    const account =
      typeof accountOrId === 'string' ? this.getAccount(accountOrId) : accountOrId || this.getSelectedAccount();
    return unsealAuth(account?.auth);
  }

  setAccountAuth(id, auth) {
    const account = this.getAccount(id);
    if (!account) throw new Error('Аккаунт не найден');
    account.auth = sealAuth(auth);
    account.updatedAt = new Date().toISOString();
    this.save();
    return account;
  }

  updateMicrosoftProfile(id, profile) {
    const account = this.getAccount(id);
    if (!account) throw new Error('Аккаунт не найден');
    if (profile?.name) account.name = String(profile.name);
    if (profile?.id) account.uuid = String(profile.id);
    account.updatedAt = new Date().toISOString();
    this.save();
    return account;
  }

  removeAccount(id) {
    this.data.accounts = this.data.accounts.filter((account) => account.id !== id);
    if (this.data.selectedAccountId === id) {
      this.data.selectedAccountId = this.data.accounts[0]?.id || null;
    }
    this.save();
    return this.data.accounts;
  }

  addPlaytime(versionId, seconds) {
    const value = Math.max(0, Math.round(seconds));
    if (!value) return;
    this.data.stats.totalSeconds += value;
    this.data.stats.lastPlayed = new Date().toISOString();
    this.data.stats.lastVersion = versionId;
    const prev = this.data.stats.byVersion[versionId] || { seconds: 0, lastPlayed: null };
    this.data.stats.byVersion[versionId] = {
      seconds: prev.seconds + value,
      lastPlayed: new Date().toISOString(),
    };
    this.save();
  }
}

function nullableNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function nullableBoolean(value) {
  return value === null || value === undefined ? null : Boolean(value);
}

function normalizeInstance(item) {
  const stamp = new Date().toISOString();
  return {
    id: String(item.id),
    name: String(item.name || 'Профиль').trim().slice(0, 40) || 'Профиль',
    versionId: item.versionId ? String(item.versionId) : 'latest-release',
    gameDir: item.gameDir ? String(item.gameDir) : null,
    isDefault: Boolean(item.isDefault),
    memoryMax: nullableNumber(item.memoryMax),
    memoryMin: nullableNumber(item.memoryMin),
    width: nullableNumber(item.width),
    height: nullableNumber(item.height),
    fullscreen: nullableBoolean(item.fullscreen),
    javaPath: item.javaPath ? String(item.javaPath) : null,
    jvmArgs: item.jvmArgs ? String(item.jvmArgs) : null,
    createdAt: item.createdAt || stamp,
    updatedAt: item.updatedAt || stamp,
    lastPlayedAt: item.lastPlayedAt || null,
    playSeconds: Math.max(0, Math.round(Number(item.playSeconds) || 0)),
  };
}

function normalizeServer(item) {
  const stamp = new Date().toISOString();
  return {
    id: String(item.id),
    name: String(item.name || 'Сервер').trim().slice(0, 40) || 'Сервер',
    versionId: item.versionId ? String(item.versionId) : 'latest-release',
    dir: item.dir ? String(item.dir) : null,
    port: Math.max(1, Math.min(65535, Math.round(Number(item.port) || 25565))),
    motd: String(item.motd || 'Сервер Y LaYncher').slice(0, 120),
    gamemode: ['survival', 'creative', 'adventure', 'spectator'].includes(item.gamemode) ? item.gamemode : 'survival',
    difficulty: ['peaceful', 'easy', 'normal', 'hard'].includes(item.difficulty) ? item.difficulty : 'normal',
    maxPlayers: Math.max(1, Math.min(1000, Math.round(Number(item.maxPlayers) || 20))),
    onlineMode: item.onlineMode !== false,
    levelType: ['normal', 'flat', 'largeBiomes', 'amplified'].includes(item.levelType) ? item.levelType : 'normal',
    memoryMax: Math.max(512, Math.min(65536, Math.round(Number(item.memoryMax) || 4096))),
    eulaAccepted: Boolean(item.eulaAccepted),
    createdAt: item.createdAt || stamp,
    updatedAt: item.updatedAt || stamp,
  };
}

function createDefaultInstance(selectedVersion) {
  const stamp = new Date().toISOString();
  return normalizeInstance({
    id: 'default',
    name: 'Основной профиль',
    versionId: selectedVersion || 'latest-release',
    gameDir: null,
    isDefault: true,
    createdAt: stamp,
    updatedAt: stamp,
  });
}

/**
 * Deterministic offline UUID, compatible with the vanilla "OfflinePlayer" scheme.
 */
function offlineUuid(name) {
  const hash = crypto.createHash('md5').update(`OfflinePlayer:${name}`, 'utf8').digest();
  hash[6] = (hash[6] & 0x0f) | 0x30;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

module.exports = { Store, defaultGameDir, offlineUuid, normalizeInstance, createDefaultInstance, normalizeServer };
