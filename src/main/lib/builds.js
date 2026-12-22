'use strict';

/*
 * Редактор сборок (Build Editor):
 * - создание/редактирование пользовательских сборок модов
 * - сохранение в JSON конфиге лаунчера
 * - экспорт в .mrpack (Modrinth) и .zip
 * - установка сборки в новый игровой профиль
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const AdmZip = require('adm-zip');
const { fetchJson, downloadFile, mapPool } = require('./http');
const { normalizeLoader, LOADERS } = require('./mods');
const { isLite } = require('./flavor');

const MODRINTH_API = (process.env.YL_MODRINTH_API || 'https://api.modrinth.com/v2').replace(/\/+$/, '');
const CURSEFORGE_API = (process.env.YL_CURSEFORGE_API || 'https://api.curseforge.com/v1').replace(/\/+$/, '');
const CURSEFORGE_GAME_ID = 432;
const CURSEFORGE_CLASS_MODS = 6;

function friendlyError(message, code) {
  const error = new Error(message);
  if (code) error.code = code;
  return error;
}

function stripGamePrefix(version, gameVersion) {
  const value = String(version || '');
  if (gameVersion && value.startsWith(`${gameVersion}-`)) return value.slice(gameVersion.length + 1);
  return value;
}

function safeJoin(root, relative) {
  const parts = String(relative || '')
    .split(/[\\/]/)
    .filter((part) => part && part !== '.' && part !== '..');
  if (!parts.length) return null;
  const destination = path.resolve(root, ...parts);
  const resolvedRoot = path.resolve(root);
  if (destination !== resolvedRoot && !destination.startsWith(resolvedRoot + path.sep)) return null;
  return destination;
}

/* ------------------------------------------------------------------ Modrinth helpers */

function modrinthHeaders() {
  return { 'User-Agent': 'YLaYncher/1.0 (build editor)', 'Content-Type': 'application/json' };
}

async function searchModrinthProjects({ query = '', gameVersion = '', loader = '', limit = 20, offset = 0 } = {}) {
  const facets = [];
  if (gameVersion) facets.push([`versions:${gameVersion}`]);
  const loaderKey = normalizeLoader(loader);
  if (loaderKey) facets.push([`categories:${LOADERS[loaderKey].modrinth}`]);
  facets.push(['project_type:mod']);

  const params = new URLSearchParams({
    limit: String(Math.max(1, Math.min(50, Number(limit) || 20))),
    offset: String(Math.max(0, Number(offset) || 0)),
    query: String(query || '').trim(),
    facets: JSON.stringify(facets),
    index: 'relevance',
  });
  const data = await fetchJson(`${MODRINTH_API}/search?${params.toString()}`);
  const hits = Array.isArray(data?.hits) ? data.hits : [];
  return {
    total: Number(data?.total_hits || hits.length),
    mods: hits.map((hit) => ({
      source: 'modrinth',
      projectId: String(hit.project_id || ''),
      slug: String(hit.slug || ''),
      title: String(hit.title || hit.slug || 'Без названия'),
      author: String(hit.author || ''),
      description: String(hit.description || ''),
      icon: String(hit.icon_url || ''),
      downloads: Number(hit.downloads || 0),
      categories: Array.isArray(hit.display_categories) ? hit.display_categories : (Array.isArray(hit.categories) ? hit.categories : []),
      versions: Array.isArray(hit.versions) ? hit.versions : [],
      url: hit.slug ? `https://modrinth.com/mod/${hit.slug}` : 'https://modrinth.com/mods',
    })),
  };
}

async function getModrinthProjectVersions(projectId, { gameVersion = '', loader = '' } = {}) {
  const params = new URLSearchParams();
  if (gameVersion) params.set('game_versions', JSON.stringify([gameVersion]));
  const loaderKey = normalizeLoader(loader);
  if (loaderKey) params.set('loaders', JSON.stringify([LOADERS[loaderKey].modrinth]));
  const versions = await fetchJson(`${MODRINTH_API}/project/${encodeURIComponent(projectId)}/version${params.toString() ? `?${params}` : ''}`);
  if (!Array.isArray(versions)) return [];
  return versions.map((v) => ({
    versionId: String(v.version_number || ''),
    versionType: String(v.version_type || 'release'),
    gameVersions: Array.isArray(v.game_versions) ? v.game_versions : [],
    loaders: Array.isArray(v.loaders) ? v.loaders : [],
    files: Array.isArray(v.files) ? v.files : [],
    date: String(v.date_published || ''),
    changelog: String(v.changelog || ''),
  }));
}

async function downloadModrinthModFile(file, destination, onProgress) {
  const url = String(file.url || '');
  const sha1 = file.hashes?.sha1;
  const size = file.size;
  await downloadFile(url, destination, { sha1, size, verifyExisting: true, onProgress });
}

/* ------------------------------------------------------------------ CurseForge helpers */

function curseForgeHeaders(apiKey) {
  return { 'x-api-key': String(apiKey || '').trim(), Accept: 'application/json' };
}

function curseForgeFileUrl(file) {
  if (file?.downloadUrl) return file.downloadUrl;
  const id = Number(file?.id);
  if (!Number.isFinite(id) || !file?.fileName) return '';
  return `https://mediafilez.forgecdn.net/files/${Math.floor(id / 1000)}/${id % 1000}/${encodeURIComponent(file.fileName)}`;
}

async function searchCurseForgeMods({ query = '', gameVersion = '', loader = '', apiKey = '', limit = 20, offset = 0 } = {}) {
  if (!apiKey) throw friendlyError('Для CurseForge нужен API-ключ', 'CURSEFORGE_KEY_REQUIRED');
  const params = new URLSearchParams({
    gameId: String(CURSEFORGE_GAME_ID),
    classId: String(CURSEFORGE_CLASS_MODS),
    index: String(Math.max(0, Number(offset) || 0)),
    pageSize: String(Math.max(1, Math.min(50, Number(limit) || 20))),
    sortField: '6',
    sortOrder: 'desc',
  });
  if (query) params.set('searchFilter', String(query).trim());
  if (gameVersion) params.set('gameVersion', String(gameVersion));
  const loaderKey = normalizeLoader(loader);
  if (loaderKey) params.set('modLoaderType', String(LOADERS[loaderKey].curseforge));
  const data = await fetchJson(`${CURSEFORGE_API}/mods/search?${params.toString()}`, { headers: curseForgeHeaders(apiKey) });
  const mods = Array.isArray(data?.data) ? data.data : [];
  return {
    total: Number(data?.pagination?.totalCount || mods.length),
    mods: mods.map((mod) => ({
      source: 'curseforge',
      projectId: String(mod.id || ''),
      slug: String(mod.slug || ''),
      title: String(mod.name || mod.slug || 'Без названия'),
      author: String(mod.authors?.[0]?.name || ''),
      description: String(mod.summary || ''),
      icon: String(mod.logo?.thumbnailUrl || mod.logo?.url || ''),
      downloads: Number(mod.downloadCount || 0),
      categories: (Array.isArray(mod.categories) ? mod.categories : []).map((item) => item.name).filter(Boolean),
      versions: (Array.isArray(mod.latestFilesIndexes) ? mod.latestFilesIndexes : []).map((item) => item.gameVersion).filter(Boolean),
      url: mod.links?.websiteUrl || (mod.slug ? `https://www.curseforge.com/minecraft/mc-mods/${mod.slug}` : ''),
      allowModDistribution: mod.allowModDistribution !== false,
    })),
  };
}

async function getCurseForgeModFiles(projectId, { gameVersion = '', loader = '', apiKey = '' } = {}) {
  if (!apiKey) throw friendlyError('Для CurseForge нужен API-ключ', 'CURSEFORGE_KEY_REQUIRED');
  const params = new URLSearchParams({ pageSize: '100' });
  if (gameVersion) params.set('gameVersion', String(gameVersion));
  const loaderKey = normalizeLoader(loader);
  if (loaderKey) params.set('modLoaderType', String(LOADERS[loaderKey].curseforge));
  const data = await fetchJson(`${CURSEFORGE_API}/mods/${encodeURIComponent(projectId)}/files?${params}`, { headers: curseForgeHeaders(apiKey) });
  const files = Array.isArray(data?.data) ? data.data : [];
  return files.map((file) => ({
    fileId: String(file.id || ''),
    fileName: String(file.fileName || ''),
    gameVersion: String(file.gameVersion || ''),
    releaseType: Number(file.releaseType || 0),
    fileDate: String(file.fileDate || ''),
    downloadUrl: curseForgeFileUrl(file),
    fileLength: Number(file.fileLength || 0),
  }));
}

/* ------------------------------------------------------------------ Build storage */

const BUILDS_KEY = 'userBuilds';

function loadBuilds(store) {
  const config = store.get();
  return config[BUILDS_KEY] || [];
}

function saveBuilds(store, builds) {
  const config = store.get();
  config[BUILDS_KEY] = builds;
  store.save();
}

function createEmptyBuild() {
  return {
    id: `build_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    name: 'Новая сборка',
    description: '',
    gameVersion: '',
    loader: 'fabric',
    loaderVersion: '',
    mods: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    icon: '',
  };
}

/* ------------------------------------------------------------------ Export .mrpack */

function generateMrpackIndex(build) {
  const dependencies = { minecraft: build.gameVersion };
  if (build.loader === 'fabric') dependencies['fabric-loader'] = build.loaderVersion || '*';
  else if (build.loader === 'forge') dependencies.forge = `${build.gameVersion}-${build.loaderVersion || '*'}`;
  else if (build.loader === 'neoforge') dependencies.neoforge = `${build.gameVersion}-${build.loaderVersion || '*'}`;
  // optifine — отдельно, в mrpack обычно не указывают

  const files = build.mods.map((mod) => {
    const file = mod.selectedFile;
    if (!file) return null;
    return {
      path: `mods/${file.fileName || `mod_${mod.projectId}.jar`}`,
      downloads: [file.downloadUrl],
      hashes: file.sha1 ? { sha1: file.sha1 } : {},
      size: file.size || file.fileLength,
      env: { client: 'required', server: 'unsupported' },
    };
  }).filter(Boolean);

  return {
    formatVersion: 1,
    game: 'minecraft',
    versionId: build.id,
    name: build.name,
    summary: build.description,
    dependencies,
    files,
  };
}

async function exportBuildToMrpack(build, outputPath, onProgress) {
  // Самодостаточный .mrpack: моды лежат в overrides/mods/, а индекс
  // описывает только зависимости (версию игры и загрузчик). Тогда пакет
  // устанавливается и Modrinth-приложениями/Prism, и нашим установщиком
  // (installModrinthModpackFromZip применяет overrides), без повторных
  // скачиваний по URLs.
  const index = { ...generateMrpackIndex(build), files: [] };
  const report = (stage, message, percent) => onProgress?.({ stage, message, percent });

  report('prepare', 'Подготовка индекса сборки…', 5);
  const zip = new AdmZip();
  zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify(index, null, 2)), '', 0o644);

  const modFiles = build.mods.filter((mod) => mod.selectedFile);
  let done = 0;
  for (const mod of modFiles) {
    const file = mod.selectedFile;
    const fileName = file.fileName || `mod_${mod.projectId}.jar`;
    report('download', `Скачивание ${fileName}…`, 5 + Math.round((done / modFiles.length) * 80));
    const buffer = await downloadFileToBuffer(file.downloadUrl, { sha1: file.sha1, size: file.size || file.fileLength });
    zip.addFile(`overrides/mods/${fileName}`, buffer, '', 0o644);
    done += 1;
  }
  report('write', 'Запись архива…', 90);
  await fsp.mkdir(path.dirname(outputPath), { recursive: true });
  zip.writeZip(outputPath);
  report('done', 'Сборка экспортирована', 100);
  return { ok: true, path: outputPath, files: modFiles.length };
}

async function downloadFileToBuffer(url, { sha1, size } = {}) {
  // Используем downloadFile во временный файл, читаем, удаляем
  const tmpPath = path.join(require('os').tmpdir(), `yl_${Date.now()}_${Math.random().toString(36).slice(2)}.jar`);
  await downloadFile(url, tmpPath, { sha1, size, verifyExisting: true });
  const buffer = await fsp.readFile(tmpPath);
  await fsp.unlink(tmpPath).catch(() => {});
  return buffer;
}

/* ------------------------------------------------------------------ Export plain zip */

async function exportBuildToZip(build, outputPath, onProgress) {
  const report = (stage, message, percent) => onProgress?.({ stage, message, percent });
  const zip = new AdmZip();
  const modFiles = build.mods.filter((mod) => mod.selectedFile);

  report('prepare', 'Подготовка архива…', 5);
  let done = 0;
  for (const mod of modFiles) {
    const file = mod.selectedFile;
    const fileName = file.fileName || `mod_${mod.projectId}.jar`;
    report('download', `Скачивание ${fileName}…`, 5 + Math.round((done / modFiles.length) * 80));
    const buffer = await downloadFileToBuffer(file.downloadUrl, { sha1: file.sha1, size: file.size || file.fileLength });
    zip.addFile(`mods/${fileName}`, buffer, '', 0o644);
    done += 1;
  }
  report('write', 'Запись архива…', 90);
  await fsp.mkdir(path.dirname(outputPath), { recursive: true });
  zip.writeZip(outputPath);
  report('done', 'Сборка экспортирована', 100);
  return { ok: true, path: outputPath, files: modFiles.length };
}

/* ------------------------------------------------------------------ Install build into instance */

async function installBuildIntoInstance(build, instanceDir, sharedDir, ensureVersion, onProgress) {
  const report = (stage, message, percent) => onProgress?.({ stage, message, percent });
  const modsDir = path.join(instanceDir, 'mods');
  await fsp.mkdir(modsDir, { recursive: true });

  // 1. Устанавливаем версию/загрузчик
  report('loader', `Установка ${build.loader === 'vanilla' ? 'Minecraft' : build.loader} ${build.gameVersion}…`, 5);
  const recordId = await ensureVersion({
    gameVersion: build.gameVersion,
    loader: build.loader,
    loaderVersion: build.loaderVersion || undefined,
  });

  // 2. Скачиваем моды
  const modFiles = build.mods.filter((mod) => mod.selectedFile);
  let done = 0;
  report('files', `Файлы сборки: ${modFiles.length}…`, 10);
  await mapPool(modFiles, 6, async (mod) => {
    const file = mod.selectedFile;
    const fileName = file.fileName || `mod_${mod.projectId}.jar`;
    const destination = path.join(modsDir, fileName);
    await downloadFile(file.downloadUrl, destination, { sha1: file.sha1, size: file.size || file.fileLength, verifyExisting: true });
    done += 1;
    report('files', `Файлы сборки: ${done} / ${modFiles.length}`, modFiles.length ? Math.round((done / modFiles.length) * 80) + 10 : 90);
  });

  report('done', `Сборка «${build.name}» установлена`, 100);
  return { recordId, mods: modFiles.length };
}

/* ------------------------------------------------------------------ IPC handlers registration */

function registerBuildIpc(ipcMain, store, send, getPaths, installVersion) {
  // В Lite-версии редактор сборок отключён полностью, включая IPC.
  if (isLite) {
    const unavailable = {
      ok: false,
      error: 'Редактор сборок недоступен в Lite-версии — поставьте полную версию Y LaYncher',
    };
    for (const channel of [
      'builds:list',
      'builds:get',
      'builds:create',
      'builds:update',
      'builds:delete',
      'builds:duplicate',
      'builds:search-mods',
      'builds:mod-versions',
      'builds:export-mrpack',
      'builds:export-zip',
      'builds:install',
      'system:pick-save-file',
    ]) {
      ipcMain.handle(channel, () => unavailable);
    }
    return;
  }

  // List builds
  ipcMain.handle('builds:list', () => {
    return { ok: true, builds: loadBuilds(store) };
  });

  // Get single build
  ipcMain.handle('builds:get', (_event, { id }) => {
    const builds = loadBuilds(store);
    const build = builds.find((b) => b.id === id);
    if (!build) return { ok: false, error: 'Сборка не найдена' };
    return { ok: true, build };
  });

  // Create build
  ipcMain.handle('builds:create', (_event, { build }) => {
    const builds = loadBuilds(store);
    const newBuild = { ...createEmptyBuild(), ...build, id: `build_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, createdAt: Date.now(), updatedAt: Date.now() };
    builds.push(newBuild);
    saveBuilds(store, builds);
    return { ok: true, build: newBuild };
  });

  // Update build
  ipcMain.handle('builds:update', (_event, { id, patch }) => {
    const builds = loadBuilds(store);
    const index = builds.findIndex((b) => b.id === id);
    if (index === -1) return { ok: false, error: 'Сборка не найдена' };
    builds[index] = { ...builds[index], ...patch, updatedAt: Date.now() };
    saveBuilds(store, builds);
    return { ok: true, build: builds[index] };
  });

  // Delete build
  ipcMain.handle('builds:delete', (_event, { id }) => {
    let builds = loadBuilds(store);
    const before = builds.length;
    builds = builds.filter((b) => b.id !== id);
    if (builds.length === before) return { ok: false, error: 'Сборка не найдена' };
    saveBuilds(store, builds);
    return { ok: true };
  });

  // Duplicate build
  ipcMain.handle('builds:duplicate', (_event, { id }) => {
    const builds = loadBuilds(store);
    const source = builds.find((b) => b.id === id);
    if (!source) return { ok: false, error: 'Сборка не найдена' };
    const newBuild = { ...source, id: `build_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, name: `${source.name} (копия)`, createdAt: Date.now(), updatedAt: Date.now() };
    builds.push(newBuild);
    saveBuilds(store, builds);
    return { ok: true, build: newBuild };
  });

  // Search mods for build editor
  ipcMain.handle('builds:search-mods', async (_event, payload = {}) => {
    const source = payload.source === 'curseforge' ? 'curseforge' : 'modrinth';
    const options = {
      query: String(payload.query || ''),
      gameVersion: String(payload.gameVersion || ''),
      loader: payload.loader ? String(payload.loader) : '',
      limit: Number(payload.limit) || 20,
      offset: Number(payload.offset) || 0,
    };
    try {
      const data = source === 'curseforge'
        ? await searchCurseForgeMods({ ...options, apiKey: store.getSettings().curseforgeApiKey })
        : await searchModrinthProjects(options);
      return { ok: true, ...data };
    } catch (error) {
      return { ok: false, code: error?.code || 'SEARCH_FAILED', error: error?.message || 'Не удалось выполнить поиск' };
    }
  });

  // Get mod versions for build editor
  ipcMain.handle('builds:mod-versions', async (_event, payload = {}) => {
    const source = payload.source === 'curseforge' ? 'curseforge' : 'modrinth';
    const projectId = String(payload.projectId || '');
    const gameVersion = String(payload.gameVersion || '');
    const loader = String(payload.loader || '');
    if (!projectId) return { ok: false, error: 'Не указан проект' };
    try {
      const versions = source === 'curseforge'
        ? await getCurseForgeModFiles(projectId, { gameVersion, loader, apiKey: store.getSettings().curseforgeApiKey })
        : await getModrinthProjectVersions(projectId, { gameVersion, loader });
      return { ok: true, versions };
    } catch (error) {
      return { ok: false, code: error?.code || 'VERSIONS_FAILED', error: error?.message || 'Не удалось получить версии мода' };
    }
  });

  // Export build to .mrpack
  ipcMain.handle('builds:export-mrpack', async (_event, { buildId, outputPath }) => {
    const builds = loadBuilds(store);
    const build = builds.find((b) => b.id === buildId);
    if (!build) return { ok: false, error: 'Сборка не найдена' };
    try {
      const result = await exportBuildToMrpack(build, outputPath, (progress) => send('build:export-progress', { buildId, ...progress }));
      return { ok: true, ...result };
    } catch (error) {
      return { ok: false, code: error?.code || 'EXPORT_FAILED', error: error?.message || 'Не удалось экспортировать сборку' };
    }
  });

  // Export build to .zip
  ipcMain.handle('builds:export-zip', async (_event, { buildId, outputPath }) => {
    const builds = loadBuilds(store);
    const build = builds.find((b) => b.id === buildId);
    if (!build) return { ok: false, error: 'Сборка не найдена' };
    try {
      const result = await exportBuildToZip(build, outputPath, (progress) => send('build:export-progress', { buildId, ...progress }));
      return { ok: true, ...result };
    } catch (error) {
      return { ok: false, code: error?.code || 'EXPORT_FAILED', error: error?.message || 'Не удалось экспортировать сборку' };
    }
  });

  // Install build into new instance
  ipcMain.handle('builds:install', async (_event, { buildId }) => {
    const builds = loadBuilds(store);
    const build = builds.find((b) => b.id === buildId);
    if (!build) return { ok: false, error: 'Сборка не найдена' };

    const title = build.name.trim() || 'Сборка';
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

    const ensureVersion = async ({ gameVersion, loader, loaderVersion }) => {
      if (!gameVersion) throw new Error('В сборке не указана версия Minecraft');
      const record = await installVersion({
        versionId: gameVersion,
        loader: loader || 'vanilla',
        loaderVersion,
        gameDir: sharedDir,
        onProgress: (entry) => send('build:install-progress', { stage: 'loader', message: entry.message, percent: entry.percent, pack: name }),
        isCancelled: () => false,
      });
      return record.id;
    };

    try {
      send('build:install-progress', { stage: 'download', message: `Установка сборки «${name}»…`, percent: 0, pack: name });
      const result = await installBuildIntoInstance(build, instanceDir, sharedDir, ensureVersion, (progress) => send('build:install-progress', { ...progress, pack: name }));
      if (result.recordId) {
        try {
          store.updateInstance(instance.id, { versionId: result.recordId });
          store.patchSettings({ selectedVersion: result.recordId });
        } catch { /* ignore */ }
      }
      store.selectInstance(instance.id);
      send('build:install-progress', { stage: 'done', message: `Сборка «${name}» установлена`, percent: 100, pack: name });
      return { ok: true, instance: { ...store.getInstance(instance.id), gameDir: instanceDir }, config: store.publicConfig(), ...result };
    } catch (error) {
      try { store.removeInstance(instance.id); } catch {}
      await fsp.rm(instanceDir, { recursive: true, force: true }).catch(() => {});
      send('build:install-error', { error: error?.message || 'Не удалось установить сборку', pack: name });
      return { ok: false, code: error?.code || 'INSTALL_FAILED', error: error?.message || 'Не удалось установить сборку' };
    }
  });

  // Pick folder for export
  ipcMain.handle('system:pick-save-file', async (_event, { defaultPath, filters, suggestedName } = {}) => {
    const { dialog, BrowserWindow } = require('electron');
    const parent = BrowserWindow.fromWebContents(_event.sender);
    const result = await dialog.showSaveDialog(parent, {
      defaultPath: defaultPath || suggestedName,
      filters: filters || [{ name: 'Все файлы', extensions: ['*'] }],
    });
    return { canceled: result.canceled, filePath: result.filePath };
  });
}

module.exports = {
  registerBuildIpc,
  loadBuilds,
  saveBuilds,
  createEmptyBuild,
  exportBuildToMrpack,
  exportBuildToZip,
  installBuildIntoInstance,
  searchModrinthProjects,
  getModrinthProjectVersions,
  searchCurseForgeMods,
  getCurseForgeModFiles,
};