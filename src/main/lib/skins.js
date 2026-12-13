'use strict';

/*
 * Библиотека скинов: локальная коллекция PNG-скинов Minecraft.
 * Файлы лежат в userData/skins, список и флаги — в library.json.
 * Надевание скина на Microsoft-аккаунт делает skins.upload в main.js.
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const MAX_SKINS = 60;

function dirOf() {
  const { app } = require('electron');
  return path.join(app.getPath('userData'), 'skins');
}

function fileOf() {
  return path.join(dirOf(), 'library.json');
}

function emptyLibrary() {
  return { activeId: null, items: [] };
}

async function readLibrary() {
  try {
    const data = JSON.parse(await fsp.readFile(fileOf(), 'utf8'));
    return {
      activeId: data.activeId || null,
      items: Array.isArray(data.items)
        ? data.items.filter((item) => item && item.id && item.fileName)
        : [],
    };
  } catch {
    return emptyLibrary();
  }
}

async function writeLibrary(library) {
  await fsp.mkdir(dirOf(), { recursive: true });
  const tmp = `${fileOf()}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(library, null, 2), 'utf8');
  await fsp.rename(tmp, fileOf());
}

function pngDimensions(buffer) {
  // PNG IHDR: width at byte 16, height at byte 20 (big-endian).
  if (
    buffer.length < 24 ||
    buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
    buffer.toString('ascii', 12, 16) !== 'IHDR'
  ) {
    return null;
  }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function parseDataUrl(value) {
  const raw = String(value || '');
  const match = /^data:image\/(png|image\/png);base64,([A-Za-z0-9+/=]+)$/i.exec(raw);
  const base64 = match ? match[2] : String(raw).replace(/^data:image\/[a-zA-Z/]+;base64,/, '');
  if (!base64) return null;
  const buffer = Buffer.from(base64, 'base64');
  const size = pngDimensions(buffer);
  if (!size) return null;
  return { buffer, width: size.width, height: size.height };
}

function toDataUrl(buffer) {
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

async function list() {
  const library = await readLibrary();
  const items = [];
  for (const item of library.items) {
    try {
      const file = path.join(dirOf(), item.fileName);
      const buffer = await fsp.readFile(file);
      items.push({
        id: item.id,
        name: item.name || 'Скин',
        variant: item.variant === 'slim' ? 'slim' : 'classic',
        favorite: Boolean(item.favorite),
        createdAt: item.createdAt || null,
        dataUrl: toDataUrl(buffer),
        active: item.id === library.activeId,
      });
    } catch {
      /* файл потерян — пропускаем запись */
    }
  }
  items.sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
  return { activeId: library.activeId, skins: items };
}

async function add({ name, pngDataUrl, variant = 'classic', favorite = false } = {}) {
  const parsed = parseDataUrl(pngDataUrl);
  if (!parsed) {
    const error = new Error('Нужен PNG-файл скина 64×64 или 64×32');
    error.code = 'BAD_SKIN_FILE';
    throw error;
  }
  if (!((parsed.width === 64 && parsed.height === 64) || (parsed.width === 64 && parsed.height === 32))) {
    const error = new Error(`Неподходящий размер скина: ${parsed.width}×${parsed.height}. Нужно 64×64 или 64×32.`);
    error.code = 'BAD_SKIN_SIZE';
    throw error;
  }
  const library = await readLibrary();
  if (library.items.length >= MAX_SKINS) {
    const error = new Error(`Достигнут лимит скинов (${MAX_SKINS})`);
    error.code = 'SKINS_LIMIT';
    throw error;
  }
  const id = crypto.randomUUID();
  const fileName = `${id}.png`;
  await fsp.mkdir(dirOf(), { recursive: true });
  await fsp.writeFile(path.join(dirOf(), fileName), parsed.buffer);
  const clean = String(name || '').trim().slice(0, 40) || `Скин ${library.items.length + 1}`;
  library.items.push({
    id,
    name: clean,
    fileName,
    variant: variant === 'slim' ? 'slim' : 'classic',
    favorite: Boolean(favorite),
    createdAt: new Date().toISOString(),
  });
  await writeLibrary(library);
  const result = await list();
  return result.skins.find((item) => item.id === id) || null;
}

async function update(id, patch = {}) {
  const library = await readLibrary();
  const item = library.items.find((entry) => entry.id === id);
  if (!item) {
    const error = new Error('Скин не найден');
    error.code = 'SKIN_NOT_FOUND';
    throw error;
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'name')) {
    item.name = String(patch.name || '').trim().slice(0, 40) || item.name;
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'favorite')) item.favorite = Boolean(patch.favorite);
  if (Object.prototype.hasOwnProperty.call(patch, 'variant')) {
    item.variant = patch.variant === 'slim' ? 'slim' : 'classic';
  }
  if (patch.active === true) library.activeId = item.id;
  await writeLibrary(library);
  return (await list()).skins.find((entry) => entry.id === id) || null;
}

async function setActive(id) {
  const library = await readLibrary();
  if (id !== null && !library.items.some((item) => item.id === id)) {
    const error = new Error('Скин не найден');
    error.code = 'SKIN_NOT_FOUND';
    throw error;
  }
  library.activeId = id || null;
  await writeLibrary(library);
  return list();
}

async function remove(id) {
  const library = await readLibrary();
  const item = library.items.find((entry) => entry.id === id);
  if (!item) {
    const error = new Error('Скин не найден');
    error.code = 'SKIN_NOT_FOUND';
    throw error;
  }
  library.items = library.items.filter((entry) => entry.id !== id);
  if (library.activeId === id) library.activeId = null;
  await fsp.rm(path.join(dirOf(), item.fileName), { force: true }).catch(() => {});
  await writeLibrary(library);
  return list();
}

module.exports = { list, add, update, setActive, remove, parseDataUrl };
