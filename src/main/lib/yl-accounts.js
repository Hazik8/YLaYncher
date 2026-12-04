'use strict';

/*
 * Клиент единой системы аккаунтов YLaYncher.
 * Лаунчер и сайт обращаются к одному и тому же серверу (server/).
 *
 * Адрес API берётся в таком порядке:
 *   1. переменная окружения YL_ACCOUNTS_API (удобно для разработки);
 *   2. accounts-config.json, который попадает внутрь установщика
 *      (записывается командой npm run accounts:config);
 *   3. ошибка API_NOT_CONFIGURED.
 *
 * Секретов в коде нет, токен сессии хранится в config.json через
 * safeStorage (см. Store).
 */

function bakedBaseUrl() {
  try {
    const config = require('./accounts-config.json');
    return String(config?.apiBase || '');
  } catch {
    return '';
  }
}

function baseUrl() {
  const url = String(process.env.YL_ACCOUNTS_API || bakedBaseUrl()).trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(url)) {
    const error = new Error(
      'Сервер аккаунтов не настроен: задайте YL_ACCOUNTS_API или apiBase в src/main/lib/accounts-config.json',
    );
    error.code = 'API_NOT_CONFIGURED';
    throw error;
  }
  return url;
}

async function call(path, options = {}) {
  const { method = 'GET', body, token } = options;
  let response;
  try {
    response = await fetch(`${baseUrl()}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-YL-Client': 'launcher',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      // Render на бесплатном тарифе «засыпает»; первый запрос может
      // поднимать контейнер 30–50 секунд, поэтому таймаут с запасом.
      signal: AbortSignal.timeout(60000),
    });
  } catch (error) {
    if (error?.code === 'API_NOT_CONFIGURED') throw error;
    const wrapped = new Error('Не удалось связаться с сервером аккаунтов');
    wrapped.code = 'NETWORK_ERROR';
    throw wrapped;
  }

  let data = {};
  try { data = await response.json(); } catch { data = {}; }
  if (!response.ok || data.ok === false) {
    const error = new Error(data.error || `HTTP ${response.status}`);
    error.code = data.code || 'HTTP_ERROR';
    error.status = response.status;
    throw error;
  }
  return data;
}

function toResult(data) {
  return { ok: true, ...data };
}

function toError(error) {
  return { ok: false, code: error.code || 'ERROR', error: error.message };
}

function register(credentials) {
  return call('/api/auth/register', {
    method: 'POST',
    body: {
      email: String(credentials?.email || '').trim(),
      password: credentials?.password,
      nickname: credentials?.nickname,
    },
  }).then(toResult).catch(toError);
}

function verify(token) {
  return call('/api/auth/verify', { method: 'POST', body: { token } })
    .then(toResult).catch(toError);
}

function login(credentials) {
  return call('/api/auth/login', {
    method: 'POST',
    body: {
      email: String(credentials?.email || '').trim(),
      password: credentials?.password,
    },
  }).then(toResult).catch(toError);
}

function me(token) {
  return call('/api/auth/me', { token }).then(toResult).catch(toError);
}

function updateProfile(patch, token) {
  return call('/api/me', {
    method: 'PATCH',
    token,
    body: {
      nickname: String(patch?.nickname || '').trim(),
      avatarUrl: String(patch?.avatarUrl || '').trim(),
    },
  }).then(toResult).catch(toError);
}

function logout(token) {
  return call('/api/auth/logout', { method: 'POST', token, body: {} })
    .then(toResult).catch(toError);
}

function forgot(email) {
  return call('/api/auth/forgot', {
    method: 'POST',
    body: { email: String(email || '').trim() },
  }).then(toResult).catch(toError);
}

function reset(token, password) {
  return call('/api/auth/reset', { method: 'POST', body: { token, password } })
    .then(toResult).catch(toError);
}

module.exports = {
  register,
  verify,
  login,
  me,
  updateProfile,
  logout,
  forgot,
  reset,
  toError,
};
