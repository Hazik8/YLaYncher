'use strict';

/*
 * Собственный Minecraft-сервер (dedicated server) из лаунчера:
 * скачивание server.jar с серверов Mojang, генерация server.properties,
 * запуск Java-процесса с консолью (stdin/stdout) и остановкой.
 * Одновременно работает только один сервер.
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn } = require('child_process');
const { downloadFile, exists } = require('./http');
const { getVersionMeta } = require('./mojang');
const { chooseJava, ensureJavaRuntime, requiredJavaMajor, getPaths } = require('./system');

let current = null;
let logBuffer = [];

function pushLog(line, source = 'server') {
  const clean = String(line).replace(/\r$/, '');
  if (!clean.trim()) return;
  logBuffer.push({ at: Date.now(), source, line: clean });
  if (logBuffer.length > 3000) logBuffer = logBuffer.slice(-2000);
}

function getLogBuffer() {
  return logBuffer.slice(-1500);
}

function clearLogBuffer() {
  logBuffer = [];
}

function serverJarPath(dir) {
  return path.join(dir, 'server.jar');
}

async function downloadServerJar({ versionId, dir, onProgress, isCancelled } = {}) {
  if (!versionId) throw new Error('Не указана версия сервера');
  if (!dir) throw new Error('Не указана папка сервера');
  const meta = await getVersionMeta(versionId, {});
  const server = meta?.downloads?.server;
  if (!server?.url) {
    throw new Error(`Для версии ${versionId} нет файла сервера (downloads.server) в манифесте Mojang`);
  }
  await fsp.mkdir(dir, { recursive: true });
  const target = serverJarPath(dir);
  const result = await downloadFile(server.url, target, {
    size: server.size || undefined,
    sha1: server.sha1 || undefined,
    verifyExisting: true,
    isCancelled,
  });
  onProgress?.({ stage: 'done', message: 'server.jar готов', percent: 100 });
  return { path: target, bytes: result.bytes, cached: Boolean(result.skipped) };
}

async function readProperties(file) {
  const map = new Map();
  try {
    const text = await fsp.readFile(file, 'utf8');
    for (const line of text.split(/\r?\n/)) {
      if (!line || line.startsWith('#')) continue;
      const idx = line.indexOf('=');
      if (idx > 0) map.set(line.slice(0, idx).trim(), line.slice(idx + 1));
    }
  } catch {
    /* файла ещё нет */
  }
  return map;
}

function boolText(value) {
  return value ? 'true' : 'false';
}

// Пишет server.properties, сохраняя незнакомые ключи существующего файла.
async function writeServerProperties(dir, props = {}) {
  const file = path.join(dir, 'server.properties');
  const map = await readProperties(file);
  const set = (key, value) => {
    if (value !== undefined && value !== null && value !== '') map.set(key, String(value));
  };
  set('motd', props.motd);
  set('gamemode', props.gamemode);
  set('difficulty', props.difficulty);
  set('max-players', props.maxPlayers);
  set('server-port', props.port);
  set('online-mode', props.onlineMode === undefined ? undefined : boolText(props.onlineMode));
  set('level-name', props.levelName || 'world');
  set('level-type', props.levelType);
  set('view-distance', props.viewDistance);
  set('simulation-distance', props.simulationDistance);
  set('spawn-protection', props.spawnProtection);
  set('pvp', props.pvp === undefined ? undefined : boolText(props.pvp));
  set('allow-flight', props.allowFlight === undefined ? undefined : boolText(props.allowFlight));
  set('force-gamemode', props.forceGamemode === undefined ? undefined : boolText(props.forceGamemode));
  if (!map.has('enable-command-block')) map.set('enable-command-block', 'false');
  if (!map.has('server-ip')) map.set('server-ip', props.serverIp || '');
  await fsp.mkdir(dir, { recursive: true });
  const lines = ['#Minecraft server properties', `#${new Date().toISOString()}`];
  for (const [key, value] of map) lines.push(`${key}=${value}`);
  await fsp.writeFile(file, lines.join('\n') + '\n', 'utf8');
  return Object.fromEntries(map);
}

async function writeEula(dir, accepted) {
  const file = path.join(dir, 'eula.txt');
  if (!accepted) {
    // Не трогаем существующий файл, если пользователь не согласился.
    return false;
  }
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(
    file,
    '#By changing the setting below to TRUE you are indicating your agreement to our EULA (https://aka.ms/MinecraftEULA).\n' +
      `#${new Date().toISOString()}\n` +
      'eula=true\n',
    'utf8',
  );
  return true;
}

async function resolveJava({ versionId, preferredJavaPath, onProgress } = {}) {
  const meta = await getVersionMeta(versionId, {});
  const required = requiredJavaMajor(meta);
  let java = await chooseJava(required, preferredJavaPath).catch(() => null);
  if (!java) {
    onProgress?.({ stage: 'java', message: `Java ${required} не найдена. Скачиваем среду Mojang…`, percent: 0 });
    const paths = getPaths();
    java = await ensureJavaRuntime(meta, {
      runtimeDir: paths.runtime,
      onProgress: (p) => onProgress?.({ stage: 'java', message: p.message, percent: p.percent }),
    });
  }
  return { javaPath: java.javaPath || java.path, java, meta };
}

function startServer({ dir, javaPath, memoryMax = 4096, memoryMin = 512, onLog, onStarted, onExit } = {}) {
  if (current) throw new Error('Сервер уже запущен');
  const jar = serverJarPath(dir);
  const maxMem = Math.max(512, Math.min(65536, Number(memoryMax) || 4096));
  const minMem = Math.max(256, Math.min(maxMem, Number(memoryMin) || 512));

  const child = spawn(javaPath, [`-Xmx${maxMem}M`, `-Xms${minMem}M`, '-jar', jar, 'nogui'], {
    cwd: dir,
    // Консоли нужна настоящая java (не javaw), чтобы работали stdin/stdout.
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const session = {
    child,
    dir,
    startedAt: Date.now(),
    stopping: false,
    pending: { stdout: '', stderr: '' },
  };
  current = session;

  const emit = (line, source) => {
    pushLog(line, source);
    onLog?.(line, source);
  };
  const wire = (stream, key) => {
    stream?.setEncoding?.('utf8');
    stream?.on('data', (chunk) => {
      const combined = session.pending[key] + chunk;
      const lines = combined.split(/\r?\n/);
      session.pending[key] = lines.pop() || '';
      for (const line of lines) emit(line, key === 'stderr' ? 'stderr' : 'server');
    });
  };
  wire(child.stdout, 'stdout');
  wire(child.stderr, 'stderr');

  emit(`[Server] Запуск: ${javaPath} -Xmx${maxMem}M -jar server.jar nogui`, 'launcher');

  child.on('error', (error) => {
    emit(`[Server] Ошибка запуска: ${error.message}`, 'launcher');
  });
  child.on('exit', (code, signal) => {
    if (current === session) current = null;
    for (const key of ['stdout', 'stderr']) {
      const rest = session.pending[key];
      if (rest?.trim()) emit(rest, key === 'stderr' ? 'stderr' : 'server');
    }
    emit(`[Server] Сервер завершил работу (код ${code ?? '—'}${signal ? `, сигнал ${signal}` : ''})`, 'launcher');
    onExit?.({ code: code ?? -1, signal: signal || null, stopped: session.stopping, seconds: Math.round((Date.now() - session.startedAt) / 1000) });
  });

  onStarted?.({ pid: child.pid, startedAt: session.startedAt });
  return session;
}

function sendCommand(command) {
  if (!current) return false;
  const line = String(command || '').trim();
  if (!line) return false;
  try {
    current.child.stdin.write(`${line}\n`);
    pushLog(`> ${line}`, 'command');
    return true;
  } catch {
    return false;
  }
}

function stopServer() {
  if (!current) return false;
  current.stopping = true;
  const { child } = current;
  sendCommand('stop');
  const pid = child.pid;
  const timer = setTimeout(() => {
    // Сервер не остановился по команде — завершаем дерево принудительно.
    try {
      if (process.platform === 'win32' && pid) {
        spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
      } else {
        child.kill('SIGTERM');
      }
    } catch {
      try { child.kill(); } catch { /* ignore */ }
    }
  }, 15000);
  timer.unref?.();
  return true;
}

function isRunning() {
  return Boolean(current);
}

function runningInfo() {
  if (!current) return null;
  return { pid: current.child.pid, startedAt: current.startedAt, dir: current.dir };
}

module.exports = {
  serverJarPath,
  downloadServerJar,
  writeServerProperties,
  writeEula,
  resolveJava,
  startServer,
  sendCommand,
  stopServer,
  isRunning,
  runningInfo,
  getLogBuffer,
  clearLogBuffer,
  pushLog,
};
