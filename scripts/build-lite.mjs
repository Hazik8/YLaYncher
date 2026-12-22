#!/usr/bin/env node
/*
 * Собирает Lite-установщик локально:
 *   npm run dist:lite   →   dist-lite/Y.LaYncher.Lite.Setup.exe
 *
 * Lite — та же кодовая база с src/flavor.json {"lite": true}: интерфейс
 * без Сборок, Bedrock и Скинов, без котиков, JVM-аргументов и 3D-скинов,
 * автообновление отключено. AppId тот же, поэтому аккаунты и профили
 * общие с полной версией, а установщик ставится на её место.
 *
 * На время сборки скрипт переключает flavor.json и возвращает его обратно,
 * даже если сборка упадёт. Результат кладётся в dist-lite/, чтобы не
 * затирать latest.yml полной версии в dist/.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const flavorFile = path.join(root, 'src', 'flavor.json');
const tempConfig = path.join(root, '.electron-builder.lite.json');
const originalFlavor = fs.readFileSync(flavorFile, 'utf8');

function buildLiteConfig() {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const config = structuredClone(pkg.build);
  config.win.artifactName = 'Y.LaYncher.Lite.Setup.exe';
  config.directories.output = 'dist-lite';
  return config;
}

let exitCode = 1;
try {
  fs.writeFileSync(flavorFile, `${JSON.stringify({ lite: true }, null, 2)}\n`, 'utf8');
  fs.writeFileSync(tempConfig, `${JSON.stringify(buildLiteConfig(), null, 2)}\n`, 'utf8');

  const result = spawnSync(
    'npx',
    ['electron-builder', '--win', 'nsis', '--config', tempConfig, '--publish', 'never'],
    {
      cwd: root,
      stdio: 'inherit',
      shell: process.platform === 'win32',
      env: { ...process.env, GH_TOKEN: '', GITHUB_TOKEN: '' },
    },
  );
  exitCode = result.status ?? 1;
} finally {
  fs.writeFileSync(flavorFile, originalFlavor, 'utf8');
  fs.rmSync(tempConfig, { force: true });
}

if (exitCode === 0) {
  const exe = path.join(root, 'dist-lite', 'Y.LaYncher.Lite.Setup.exe');
  if (fs.existsSync(exe)) {
    const sizeMb = (fs.statSync(exe).size / 1024 / 1024).toFixed(1);
    console.log(`[lite] Готово: ${exe} (${sizeMb} МБ)`);
  }
}
process.exitCode = exitCode;
