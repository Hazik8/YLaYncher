'use strict';

/*
 * Сборки модов (modpacks): поиск и установка с Modrinth (.mrpack) и
 * CurseForge (zip с manifest.json). Установка всегда идёт в отдельный
 * игровой профиль: main создаёт инстанс и передаёт сюда его папку,
 * а загрузчик нужной версии ставит через ensureVersion (общие версии).
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const AdmZip = require('adm-zip');
const { fetchJson, downloadFile, mapPool } = require('./http');
const { normalizeLoader, LOADERS } = require('./mods');

const MODRINTH_API = (process.env.YL_MODRINTH_API || 'https://api.modrinth.com/v2').replace(/\/+$/, '');
const CURSEFORGE_API = (process.env.YL_CURSEFORGE_API || 'https://api.curseforge.com/v1').replace(/\/+$/, '');
const CURSEFORGE_GAME_ID = 432;
const CURSEFORGE_CLASS_MODPACKS = 4471;

const MODRINTH_SORTS = {
  relevance: 'relevance',
  downloads: 'downloads',
  newest: 'newest',
  updated: 'updated',
};
const CURSEFORGE_SORTS = { relevance: 2, downloads: 6, newest: 3, updated: 3 };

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

function extractOverrides(zip, instanceDir, prefixes) {
  let count = 0;
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const name = entry.entryName.replace(/\\/g, '/');
    const prefix = prefixes.find((item) => name.startsWith(item));
    if (!prefix) continue;
    const destination = safeJoin(instanceDir, name.slice(prefix.length));
    if (!destination) continue;
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, entry.getData());
    count += 1;
  }
  return count;
}

/* ------------------------------------------------------------------ Modrinth */

async function searchModrinthModpacks({ query = '', gameVersion = '', loader = '', offset = 0, limit = 20, sort = 'relevance' } = {}) {
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 20));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const facets = [['project_type:modpack']];
  if (gameVersion) facets.push([`versions:${gameVersion}`]);
  const loaderKey = normalizeLoader(loader);
  if (loaderKey) facets.push([`categories:${LOADERS[loaderKey].modrinth}`]);

  const params = new URLSearchParams({
    limit: String(safeLimit),
    offset: String(safeOffset),
    query: String(query || '').trim(),
    index: MODRINTH_SORTS[sort] || MODRINTH_SORTS.relevance,
    facets: JSON.stringify(facets),
  });
  const data = await fetchJson(`${MODRINTH_API}/search?${params.toString()}`);
  const hits = Array.isArray(data?.hits) ? data.hits : [];
  return {
    source: 'modrinth',
    total: Number(data?.total_hits || hits.length),
    offset: safeOffset,
    limit: safeLimit,
    mods: hits.map((hit) => ({
      source: 'modrinth',
      id: String(hit.project_id || hit.slug || ''),
      slug: String(hit.slug || ''),
      title: String(hit.title || hit.slug || 'Без названия'),
      author: String(hit.author || ''),
      description: String(hit.description || ''),
      icon: String(hit.icon_url || ''),
      downloads: Number(hit.downloads || 0),
      follows: Number(hit.follows || 0),
      categories: Array.isArray(hit.display_categories)
        ? hit.display_categories
        : Array.isArray(hit.categories) ? hit.categories : [],
      versions: Array.isArray(hit.versions) ? hit.versions : [],
      url: hit.slug ? `https://modrinth.com/modpack/${hit.slug}` : 'https://modrinth.com/modpacks',
      installable: true,
    })),
  };
}

async function installModrinthModpack({ projectId, gameVersion = '', loader = '', instanceDir, cacheDir, ensureVersion, onProgress } = {}) {
  if (!projectId) throw friendlyError('Не выбрана сборка для установки', 'MODPACK_NOT_SELECTED');
  if (!instanceDir) throw friendlyError('Не указана папка профиля', 'MODPACK_NO_INSTANCE');
  const report = (stage, message, percent) => onProgress?.({ stage, message, percent });

  const params = new URLSearchParams();
  if (gameVersion) params.set('game_versions', JSON.stringify([gameVersion]));
  const loaderKey = normalizeLoader(loader);
  if (loaderKey) params.set('loaders', JSON.stringify([LOADERS[loaderKey].modrinth]));
  const versions = await fetchJson(
    `${MODRINTH_API}/project/${encodeURIComponent(projectId)}/version${params.toString() ? `?${params}` : ''}`,
  );
  if (!Array.isArray(versions) || !versions.length) {
    throw friendlyError('У сборки нет доступной версии для выбранных фильтров', 'NO_COMPATIBLE_VERSION');
  }
  let packFile = null;
  for (const version of versions) {
    const files = Array.isArray(version.files) ? version.files : [];
    packFile =
      files.find((file) => file.primary && /\.mrpack$/i.test(file.filename || '')) ||
      files.find((file) => /\.mrpack$/i.test(file.filename || '')) ||
      null;
    if (packFile) break;
  }
  if (!packFile) throw friendlyError('В выбранной версии сборки нет файла .mrpack', 'NO_MRPACK_FILE');

  report('download', `Скачивание сборки ${packFile.filename}…`, 0);
  const packDir = path.join(cacheDir || instanceDir, 'modpacks');
  await fsp.mkdir(packDir, { recursive: true });
  const packPath = path.join(packDir, path.basename(packFile.filename));
  await downloadFile(packFile.url, packPath, {
    sha1: packFile.hashes?.sha1,
    verifyExisting: true,
  });

  const zip = new AdmZip(packPath);
  const indexEntry = zip.getEntry('modrinth.index.json');
  if (!indexEntry) throw friendlyError('В пакете нет modrinth.index.json — файл повреждён', 'BAD_MRPACK');
  let index;
  try {
    index = JSON.parse(zip.readAsText(indexEntry));
  } catch {
    throw friendlyError('Не удалось прочитать modrinth.index.json', 'BAD_MRPACK');
  }
  const dependencies = index.dependencies || {};
  const packGameVersion = String(dependencies.minecraft || gameVersion || '');
  const warnings = [];
  let packLoader = 'vanilla';
  let loaderVersion = null;
  if (dependencies['fabric-loader']) {
    packLoader = 'fabric';
    loaderVersion = String(dependencies['fabric-loader']);
  } else if (dependencies.neoforge) {
    packLoader = 'neoforge';
    loaderVersion = stripGamePrefix(dependencies.neoforge, packGameVersion);
  } else if (dependencies.forge) {
    packLoader = 'forge';
    loaderVersion = stripGamePrefix(dependencies.forge, packGameVersion);
  } else if (dependencies['quilt-loader']) {
    warnings.push('Сборка на Quilt: установлен ванильный клиент, загрузчик Quilt нужно поставить вручную.');
  }

  const files = (Array.isArray(index.files) ? index.files : []).filter(
    (file) => file?.path && Array.isArray(file.downloads) && file.downloads.length && file.env?.client !== 'unsupported',
  );
  report('files', `Файлы сборки: ${files.length}…`, 0);
  let done = 0;
  await mapPool(files, 8, async (file) => {
    const destination = safeJoin(instanceDir, file.path);
    if (!destination) throw friendlyError(`Некорректный путь файла в сборке: ${file.path}`, 'BAD_MRPACK_PATH');
    await fsp.mkdir(path.dirname(destination), { recursive: true });
    await downloadFile(String(file.downloads[0]), destination, {
      sha1: file.hashes?.sha1,
      size: file.size || undefined,
      verifyExisting: true,
    });
    done += 1;
    report('files', `Файлы сборки: ${done} / ${files.length}`, files.length ? Math.round((done / files.length) * 100) : 100);
  });

  const overrides = extractOverrides(zip, instanceDir, ['overrides/', 'client-overrides/']);
  if (overrides) report('files', `Применены overrides: ${overrides} файлов`, 100);

  report('loader', `Установка ${packLoader === 'vanilla' ? 'Minecraft' : packLoader} ${packGameVersion}…`, 0);
  const recordId = await ensureVersion({
    gameVersion: packGameVersion,
    loader: packLoader,
    loaderVersion,
  });

  return {
    name: String(index.name || ''),
    version: String(index.versionId || ''),
    files: files.length,
    overrides,
    recordId,
    gameVersion: packGameVersion,
    loader: packLoader,
    warnings,
  };
}

/* ------------------------------------------------------------------ CurseForge */

function curseForgeHeaders(apiKey) {
  return { 'x-api-key': String(apiKey || '').trim(), Accept: 'application/json' };
}

function curseForgeFileUrl(file) {
  if (file?.downloadUrl) return file.downloadUrl;
  const id = Number(file?.id);
  if (!Number.isFinite(id) || !file?.fileName) return '';
  return `https://mediafilez.forgecdn.net/files/${Math.floor(id / 1000)}/${id % 1000}/${encodeURIComponent(file.fileName)}`;
}

async function searchCurseForgeModpacks({ query = '', gameVersion = '', loader = '', apiKey = '', offset = 0, limit = 20, sort = 'relevance' } = {}) {
  if (!apiKey) {
    throw friendlyError(
      'Для CurseForge нужен бесплатный API-ключ. Получите его в консоли CurseForge и вставьте в лаунчер.',
      'CURSEFORGE_KEY_REQUIRED',
    );
  }
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 20));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const params = new URLSearchParams({
    gameId: String(CURSEFORGE_GAME_ID),
    classId: String(CURSEFORGE_CLASS_MODPACKS),
    index: String(safeOffset),
    pageSize: String(safeLimit),
    sortField: String(CURSEFORGE_SORTS[sort] || CURSEFORGE_SORTS.relevance),
    sortOrder: 'desc',
  });
  if (query) params.set('searchFilter', String(query).trim());
  if (gameVersion) params.set('gameVersion', String(gameVersion));
  const loaderKey = normalizeLoader(loader);
  if (loaderKey) params.set('modLoaderType', String(LOADERS[loaderKey].curseforge));

  const data = await fetchJson(`${CURSEFORGE_API}/mods/search?${params.toString()}`, {
    headers: curseForgeHeaders(apiKey),
  });
  const mods = Array.isArray(data?.data) ? data.data : [];
  return {
    source: 'curseforge',
    total: Number(data?.pagination?.totalCount || mods.length),
    offset: safeOffset,
    limit: safeLimit,
    mods: mods.map((mod) => ({
      source: 'curseforge',
      id: String(mod.id || ''),
      slug: String(mod.slug || ''),
      title: String(mod.name || mod.slug || 'Без названия'),
      author: String(mod.authors?.[0]?.name || ''),
      description: String(mod.summary || ''),
      icon: String(mod.logo?.thumbnailUrl || mod.logo?.url || ''),
      downloads: Number(mod.downloadCount || 0),
      follows: Number(mod.thumbsUpCount || 0),
      categories: (Array.isArray(mod.categories) ? mod.categories : []).map((item) => item.name).filter(Boolean),
      versions: (Array.isArray(mod.latestFilesIndexes) ? mod.latestFilesIndexes : [])
        .map((item) => item.gameVersion)
        .filter(Boolean),
      url: mod.links?.websiteUrl || (mod.slug ? `https://www.curseforge.com/minecraft/modpacks/${mod.slug}` : ''),
      installable: mod.allowModDistribution !== false,
    })),
  };
}

function parseCurseForgeLoader(manifest) {
  const loaders = Array.isArray(manifest?.minecraft?.modLoaders) ? manifest.minecraft.modLoaders : [];
  const primary = loaders.find((item) => item.primary) || loaders[0];
  if (!primary?.id) return { loader: 'vanilla', loaderVersion: null };
  const raw = String(primary.id);
  const dash = raw.indexOf('-');
  if (dash <= 0) return { loader: 'vanilla', loaderVersion: null };
  const name = raw.slice(0, dash).toLowerCase();
  const version = raw.slice(dash + 1);
  const gameVersion = String(manifest?.minecraft?.version || '');
  if (name === 'forge') return { loader: 'forge', loaderVersion: stripGamePrefix(version, gameVersion) };
  if (name === 'neoforge') return { loader: 'neoforge', loaderVersion: stripGamePrefix(version, gameVersion) };
  if (name === 'fabric') return { loader: 'fabric', loaderVersion: version };
  return { loader: 'vanilla', loaderVersion: null, unknownLoader: name };
}

async function installCurseForgeModpack({ projectId, gameVersion = '', loader = '', apiKey = '', instanceDir, cacheDir, ensureVersion, onProgress } = {}) {
  if (!apiKey) {
    throw friendlyError(
      'Для установки из CurseForge нужен API-ключ.',
      'CURSEFORGE_KEY_REQUIRED',
    );
  }
  if (!projectId) throw friendlyError('Не выбрана сборка для установки', 'MODPACK_NOT_SELECTED');
  if (!instanceDir) throw friendlyError('Не указана папка профиля', 'MODPACK_NO_INSTANCE');
  const report = (stage, message, percent) => onProgress?.({ stage, message, percent });
  const headers = curseForgeHeaders(apiKey);

  const params = new URLSearchParams({ pageSize: '50' });
  if (gameVersion) params.set('gameVersion', String(gameVersion));
  const loaderKey = normalizeLoader(loader);
  if (loaderKey) params.set('modLoaderType', String(LOADERS[loaderKey].curseforge));
  const data = await fetchJson(`${CURSEFORGE_API}/mods/${encodeURIComponent(projectId)}/files?${params}`, { headers });
  const files = (Array.isArray(data?.data) ? data.data : []).filter((file) => file?.fileName);
  if (!files.length) throw friendlyError('У сборки нет файлов для выбранных фильтров', 'NO_COMPATIBLE_VERSION');
  const release = files.filter((file) => file.releaseType === 1);
  const pool = release.length ? release : files;
  pool.sort((a, b) => new Date(b.fileDate || 0).getTime() - new Date(a.fileDate || 0).getTime());
  const packFile = pool[0];
  const packUrl = curseForgeFileUrl(packFile);
  if (!packUrl) throw friendlyError('CurseForge не выдал ссылку на файл сборки', 'NO_FILE');

  report('download', `Скачивание сборки ${packFile.fileName}…`, 0);
  const packDir = path.join(cacheDir || instanceDir, 'modpacks');
  await fsp.mkdir(packDir, { recursive: true });
  const packPath = path.join(packDir, path.basename(packFile.fileName));
  await downloadFile(packUrl, packPath, { size: Number(packFile.fileLength) || undefined });

  const zip = new AdmZip(packPath);
  const manifestEntry = zip.getEntry('manifest.json');
  if (!manifestEntry) throw friendlyError('В архиве сборки нет manifest.json', 'BAD_MODPACK');
  let manifest;
  try {
    manifest = JSON.parse(zip.readAsText(manifestEntry));
  } catch {
    throw friendlyError('Не удалось прочитать manifest.json сборки', 'BAD_MODPACK');
  }
  const packGameVersion = String(manifest?.minecraft?.version || gameVersion || '');
  const { loader: packLoader, loaderVersion, unknownLoader } = parseCurseForgeLoader(manifest);
  const warnings = [];
  if (unknownLoader) warnings.push(`Неизвестный загрузчик сборки (${unknownLoader}) — установлен ванильный клиент.`);

  const requiredFiles = (Array.isArray(manifest.files) ? manifest.files : []).filter(
    (file) => file && file.projectID && file.fileID && file.required !== false,
  );
  report('files', `Файлы сборки: ${requiredFiles.length}…`, 0);
  const modsDir = path.join(instanceDir, 'mods');
  await fsp.mkdir(modsDir, { recursive: true });
  let done = 0;
  await mapPool(requiredFiles, 6, async (entry) => {
    const info = await fetchJson(
      `${CURSEFORGE_API}/mods/${encodeURIComponent(entry.projectID)}/files/${encodeURIComponent(entry.fileID)}`,
      { headers },
    );
    const file = info?.data;
    if (!file?.fileName) throw friendlyError('CurseForge не вернул информацию о файле мода', 'NO_FILE');
    const url = curseForgeFileUrl(file);
    if (!url) throw friendlyError(`Нет ссылки на файл ${file.fileName}`, 'NO_FILE');
    const destination = path.join(modsDir, path.basename(file.fileName));
    await downloadFile(url, destination, { size: Number(file.fileLength) || undefined });
    done += 1;
    report(
      'files',
      `Файлы сборки: ${done} / ${requiredFiles.length}`,
      requiredFiles.length ? Math.round((done / requiredFiles.length) * 100) : 100,
    );
  });

  const overridesPrefix = `${String(manifest.overrides || 'overrides').replace(/\/+$/, '')}/`;
  const overrides = extractOverrides(zip, instanceDir, [overridesPrefix]);
  if (overrides) report('files', `Применены overrides: ${overrides} файлов`, 100);

  report('loader', `Установка ${packLoader === 'vanilla' ? 'Minecraft' : packLoader} ${packGameVersion}…`, 0);
  const recordId = await ensureVersion({
    gameVersion: packGameVersion,
    loader: packLoader,
    loaderVersion,
  });

  return {
    name: String(manifest.name || ''),
    version: String(manifest.version || ''),
    files: requiredFiles.length,
    overrides,
    recordId,
    gameVersion: packGameVersion,
    loader: packLoader,
    warnings,
  };
}

module.exports = {
  searchModrinthModpacks,
  installModrinthModpack,
  searchCurseForgeModpacks,
  installCurseForgeModpack,
  parseCurseForgeLoader,
};
