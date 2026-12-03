'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createApp } = require('../src/app');
const { openDatabase } = require('../src/db');

async function setup() {
  const mail = [];
  const mailer = {
    async send(to, subject, text) {
      mail.push({ to, subject, text });
      return { delivered: true };
    },
  };
  const db = openDatabase(':memory:');
  const app = createApp({
    db,
    mailer,
    config: {
      publicUrl: 'http://localhost:8787',
      allowedOrigins: ['http://localhost:8787'],
      cookieSecure: false,
    },
  });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { db, server, base, mail };
}

async function api(ctx, path, method = 'GET', body, headers = {}) {
  const response = await fetch(`${ctx.base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-YL-Client': 'web',
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed;
  try { parsed = JSON.parse(text); } catch { parsed = text; }
  return { status: response.status, body: parsed, headers: response.headers };
}

function tokenFromMail(ctx, kind) {
  const message = ctx.mail.find((item) => item.subject.includes(kind));
  assert.ok(message, `письмо «${kind}» должно быть отправлено`);
  const match = /token=([A-Za-z0-9_-]+)/.exec(message.text);
  assert.ok(match, 'в письме должна быть ссылка с токеном');
  return match[1];
}

async function registerUser(ctx, email = 'player@example.com', password = 'StrongPass123') {
  const response = await api(ctx, '/api/auth/register', 'POST', { email, password });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response.body;
}

test('регистрация создаёт реального пользователя с YL ID и хэшем пароля', async (t) => {
  const ctx = await setup();
  t.after(() => { ctx.server.closeAllConnections?.(); ctx.server.close(); ctx.db.close(); });

  const registered = await registerUser(ctx);
  assert.match(registered.id, /^YL-[A-Z2-9]{8}$/);
  assert.equal(registered.email, 'player@example.com');
  assert.equal(ctx.mail.length, 1);

  const row = ctx.db.prepare('SELECT * FROM users WHERE email = ?').get('player@example.com');
  assert.notEqual(row.password_hash, 'StrongPass123');
  assert.match(row.password_hash, /^scrypt\$/);
  assert.equal(row.email_verified_at, null);

  const duplicate = await api(ctx, '/api/auth/register', 'POST', {
    email: 'PLAYER@example.com', password: 'StrongPass123',
  });
  assert.equal(duplicate.status, 409);
});

test('подтверждение почты выдаёт сессию, профиль редактируется', async (t) => {
  const ctx = await setup();
  t.after(() => { ctx.server.closeAllConnections?.(); ctx.server.close(); ctx.db.close(); });

  const registered = await registerUser(ctx);
  const unverified = await api(ctx, '/api/auth/login', 'POST', {
    email: registered.email, password: 'StrongPass123',
  });
  assert.equal(unverified.status, 403);
  assert.equal(unverified.body.code, 'EMAIL_NOT_VERIFIED');

  const verified = await api(ctx, '/api/auth/verify', 'POST', { token: tokenFromMail(ctx, 'Подтверждение') });
  assert.equal(verified.status, 200, JSON.stringify(verified.body));
  assert.equal(verified.body.user.emailVerified, true);
  assert.equal(verified.body.user.id, registered.id);
  assert.ok(verified.body.sessionToken);

  const auth = { Authorization: `Bearer ${verified.body.sessionToken}` };
  const me = await api(ctx, '/api/auth/me', 'GET', undefined, auth);
  assert.equal(me.status, 200);
  assert.equal(me.body.user.nickname, 'player');
  assert.equal(me.body.user.avatarUrl, '');

  const patched = await api(ctx, '/api/me', 'PATCH', {
    nickname: 'Creeper', avatarUrl: 'https://example.com/avatar.png',
  }, auth);
  assert.equal(patched.status, 200);
  assert.equal(patched.body.user.nickname, 'Creeper');

  const badAvatar = await api(ctx, '/api/me', 'PATCH', {
    avatarUrl: 'javascript:alert(1)',
  }, auth);
  assert.equal(badAvatar.status, 400);

  const replay = await api(ctx, '/api/auth/verify', 'POST', { token: tokenFromMail(ctx, 'Подтверждение') });
  assert.equal(replay.status, 400);
});

test('восстановление пароля работает на сервере и отзывает старые сессии', async (t) => {
  const ctx = await setup();
  t.after(() => { ctx.server.closeAllConnections?.(); ctx.server.close(); ctx.db.close(); });

  const registered = await registerUser(ctx);
  await api(ctx, '/api/auth/verify', 'POST', { token: tokenFromMail(ctx, 'Подтверждение') });
  const login = await api(ctx, '/api/auth/login', 'POST', {
    email: registered.email, password: 'StrongPass123',
  });
  assert.equal(login.status, 200);

  const forgot = await api(ctx, '/api/auth/forgot', 'POST', { email: registered.email });
  assert.equal(forgot.status, 200);
  const reset = await api(ctx, '/api/auth/reset', 'POST', {
    token: tokenFromMail(ctx, 'Восстановление'), password: 'EvenStronger456',
  });
  assert.equal(reset.status, 200, JSON.stringify(reset.body));

  const oldSession = await api(ctx, '/api/auth/me', 'GET', undefined, {
    Authorization: `Bearer ${login.body.sessionToken}`,
  });
  assert.equal(oldSession.status, 401);

  const oldPassword = await api(ctx, '/api/auth/login', 'POST', {
    email: registered.email, password: 'StrongPass123',
  });
  assert.equal(oldPassword.status, 401);
  const newPassword = await api(ctx, '/api/auth/login', 'POST', {
    email: registered.email, password: 'EvenStronger456',
  });
  assert.equal(newPassword.status, 200);
});

test('выход отзывает сессию, cookie-запросы защищены от CSRF', async (t) => {
  const ctx = await setup();
  t.after(() => { ctx.server.closeAllConnections?.(); ctx.server.close(); ctx.db.close(); });

  const registered = await registerUser(ctx);
  const verified = await api(ctx, '/api/auth/verify', 'POST', { token: tokenFromMail(ctx, 'Подтверждение') });
  const cookie = `yl_session=${verified.body.sessionToken}`;

  const withoutHeader = await api(ctx, '/api/me', 'PATCH', { nickname: 'Hacker' }, { Cookie: cookie, 'X-YL-Client': '' });
  assert.equal(withoutHeader.status, 403);
  assert.equal(withoutHeader.body.code, 'CSRF_REJECTED');

  const logout = await api(ctx, '/api/auth/logout', 'POST', {}, {
    Cookie: cookie,
  });
  assert.equal(logout.status, 200);
  const after = await api(ctx, '/api/auth/me', 'GET', undefined, {
    Authorization: `Bearer ${verified.body.sessionToken}`,
  });
  assert.equal(after.status, 401);
});

test('неизвестный email не раскрывает, зарегистрирован ли он', async (t) => {
  const ctx = await setup();
  t.after(() => { ctx.server.closeAllConnections?.(); ctx.server.close(); ctx.db.close(); });

  const login = await api(ctx, '/api/auth/login', 'POST', {
    email: 'nobody@example.com', password: 'StrongPass123',
  });
  assert.equal(login.status, 401);
  assert.equal(login.body.code, 'INVALID_CREDENTIALS');

  const forgot = await api(ctx, '/api/auth/forgot', 'POST', { email: 'nobody@example.com' });
  assert.equal(forgot.status, 200);
  assert.equal(ctx.mail.length, 0);
});
