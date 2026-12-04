#!/usr/bin/env node
/*
 * Записывает адрес сервера аккаунтов в src/main/lib/accounts-config.json,
 * чтобы он попал внутрь собранного установщика.
 *
 * Использование:
 *   set YL_ACCOUNTS_API=https://yl-accounts-api.onrender.com
 *   npm run accounts:config
 *
 * Или:
 *   node scripts/write-accounts-config.mjs --url=https://...
 *
 * Если адрес не задан, существующий файл не меняется.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, 'src', 'main', 'lib', 'accounts-config.json');

const argUrl = process.argv.find((arg) => arg.startsWith('--url='))?.slice('--url='.length);
const raw = String(argUrl || process.env.YL_ACCOUNTS_API || '').trim();

if (!raw) {
  console.log('[accounts] YL_ACCOUNTS_API не задан — оставляю текущий адрес из accounts-config.json.');
  process.exit(0);
}

let normalized;
try {
  const parsed = new URL(raw);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('нужен http:// или https://');
  }
  normalized = parsed.origin + parsed.pathname.replace(/\/+$/, '');
} catch (error) {
  console.error(`[accounts] Некорректный адрес "${raw}": ${error.message}`);
  process.exit(1);
}

fs.writeFileSync(
  target,
  `${JSON.stringify({ apiBase: normalized }, null, 2)}\n`,
  'utf8',
);
console.log(`[accounts] apiBase = ${normalized}`);
console.log(`[accounts] записано в ${path.relative(root, target)}`);
