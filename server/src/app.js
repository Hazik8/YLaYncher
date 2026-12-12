'use strict';

const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');

const baseConfig = require('./config');
const { openDatabase } = require('./db');
const {
  randomToken,
  hashToken,
  hashPassword,
  verifyPassword,
  newUserId,
  RateLimiter,
} = require('./security');
const { createMailer, verificationMessage, resetMessage } = require('./mailer');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const NICKNAME_RE = /^[\p{L}\p{N}_ -]+$/u;
const DAY = 24 * 60 * 60 * 1000;

function publicUser(row) {
  // Внутренний id пользователя наружу не отдаём: его не существует для сайта и лаунчера.
  return {
    email: row.email,
    nickname: row.nickname,
    avatarUrl: row.avatar_url || '',
    emailVerified: Boolean(row.email_verified_at),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function fail(res, status, code, error) {
  return res.status(status).json({ ok: false, code, error });
}

function validNickname(value) {
  const nickname = String(value || '').trim();
  return nickname.length >= 3 && nickname.length <= 24 && NICKNAME_RE.test(nickname);
}

function validPassword(value) {
  return typeof value === 'string' && value.length >= 8 && value.length <= 128;
}

function validAvatarUrl(value) {
  if (value === '' || value == null) return true;
  if (typeof value !== 'string' || value.length > 500) return false;
  try {
    // Only https:// images are accepted: no data:, javascript: or local file URLs.
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function createApp(overrides = {}) {
  const config = { ...baseConfig, ...(overrides.config || {}) };
  const db = overrides.db || openDatabase(config.dbFile);
  const mailer = overrides.mailer || createMailer(config);
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.locals.db = db;

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });

  app.use(cors({
    origin(origin, callback) {
      if (!origin || config.allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new Error('Origin is not allowed'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-YL-Client', 'X-Requested-With'],
  }));
  app.use(express.json({ limit: '16kb' }));
  app.use(cookieParser());
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const limiters = {
    register: new RateLimiter(),
    login: new RateLimiter(),
    forgot: new RateLimiter(),
    verify: new RateLimiter(),
  };
  const clientIp = (req) => String(req.ip || req.socket?.remoteAddress || 'unknown');

  function generateUserId() {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const id = newUserId();
      if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) return id;
    }
    throw new Error('Не удалось сгенерировать идентификатор пользователя');
  }

  async function issueToken(userId, type, hours) {
    const token = randomToken();
    const now = Date.now();
    db.prepare(`
      UPDATE tokens SET used_at = ?
      WHERE user_id = ? AND type = ? AND used_at IS NULL
    `).run(new Date(now).toISOString(), userId, type);
    db.prepare(`
      INSERT INTO tokens (token_hash, user_id, type, created_at, expires_at, used_at)
      VALUES (?, ?, ?, ?, ?, NULL)
    `).run(
      hashToken(token),
      userId,
      type,
      new Date(now).toISOString(),
      new Date(now + hours * 60 * 60 * 1000).toISOString(),
    );

    const user = db.prepare('SELECT email FROM users WHERE id = ?').get(userId);
    const message = type === 'verify'
      ? verificationMessage(config, token)
      : resetMessage(config, token);
    try {
      await mailer.send(user.email, message.subject, message.text);
    } catch (error) {
      console.error('[yl-accounts] ошибка отправки письма:', error.message);
    }
    return token;
  }

  function createSession(userId) {
    const token = randomToken();
    const now = Date.now();
    db.prepare(`
      INSERT INTO sessions (token_hash, user_id, created_at, expires_at, revoked_at)
      VALUES (?, ?, ?, ?, NULL)
    `).run(
      hashToken(token),
      userId,
      new Date(now).toISOString(),
      new Date(now + config.sessionDays * DAY).toISOString(),
    );
    return token;
  }

  function setSessionCookie(res, token) {
    res.cookie('yl_session', token, {
      httpOnly: true,
      secure: config.cookieSecure,
      sameSite: config.cookieSameSite,
      maxAge: config.sessionDays * DAY,
      path: '/',
    });
  }

  function clearSessionCookie(res) {
    res.clearCookie('yl_session', {
      httpOnly: true,
      secure: config.cookieSecure,
      sameSite: config.cookieSameSite,
      path: '/',
    });
  }

  function loadAuth(req) {
    const authorization = String(req.get('authorization') || '');
    const bearer = /^Bearer\s+(\S+)$/i.exec(authorization);
    const token = bearer ? bearer[1] : String(req.cookies?.yl_session || '');
    if (!token) return null;

    const row = db.prepare(`
      SELECT s.token_hash, s.user_id, s.expires_at, s.revoked_at,
             u.email, u.password_hash, u.nickname, u.avatar_url,
             u.email_verified_at, u.created_at, u.updated_at
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `).get(hashToken(token));
    if (!row || row.revoked_at || Date.parse(row.expires_at) <= Date.now()) return null;

    // Sliding session: active users stay signed in between launcher launches.
    if (Date.parse(row.expires_at) - Date.now() < 7 * DAY) {
      db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(
        new Date(Date.now() + config.sessionDays * DAY).toISOString(),
        row.token_hash,
      );
    }

    return {
      token,
      source: bearer ? 'bearer' : 'cookie',
      // Внутренний id живёт только здесь, в публичный профиль он не попадает.
      userId: row.user_id,
      user: publicUser(row),
    };
  }

  function authRequired(req, res, next) {
    const auth = loadAuth(req);
    if (!auth) return fail(res, 401, 'UNAUTHORIZED', 'Войдите в аккаунт');
    req.auth = auth;
    next();
  }

  function csrfGuard(req, res, next) {
    // Cookie authentication is protected by SameSite + a custom header that a
    // cross-origin HTML form cannot set. Bearer tokens (launcher) don't need it.
    if (req.auth?.source === 'cookie') {
      const header = String(req.get('x-yl-client') || req.get('x-requested-with') || '');
      if (header !== 'web' && header !== 'XMLHttpRequest') {
        return fail(res, 403, 'CSRF_REJECTED', 'Недопустимый источник запроса');
      }
    }
    next();
  }

  /* ----------------------------- API ----------------------------- */

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, service: 'yl-accounts', time: new Date().toISOString() });
  });

  app.post('/api/auth/register', async (req, res) => {
    const body = req.body || {};
    const email = String(body.email || '').trim().toLowerCase();
    const password = body.password;
    const nickname = body.nickname !== undefined ? String(body.nickname).trim() : '';

    if (!EMAIL_RE.test(email) || email.length > 254) {
      return fail(res, 400, 'INVALID_EMAIL', 'Введите корректный адрес электронной почты');
    }
    if (!validPassword(password)) {
      return fail(res, 400, 'WEAK_PASSWORD', 'Пароль должен содержать от 8 до 128 символов');
    }
    if (nickname && !validNickname(nickname)) {
      return fail(res, 400, 'INVALID_NICKNAME', 'Никнейм: 3–24 символа, буквы, цифры, _ - и пробелы');
    }
    if (!limiters.register.hit(`register:${clientIp(req)}`, 10, 60 * 60 * 1000)) {
      return fail(res, 429, 'RATE_LIMITED', 'Слишком много попыток. Попробуйте позже');
    }
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
      return fail(res, 409, 'EMAIL_TAKEN', 'Эта почта уже зарегистрирована');
    }

    const finalNickname = validNickname(nickname)
      ? nickname
      : (email.split('@')[0].replace(/[^\p{L}\p{N}_ -]/gu, '_').slice(0, 24).padEnd(3, '_') || 'Player');
    const id = generateUserId();
    const stamp = new Date().toISOString();
    try {
      db.prepare(`
        INSERT INTO users (id, email, password_hash, nickname, avatar_url, email_verified_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, '', NULL, ?, ?)
      `).run(id, email, hashPassword(password), finalNickname, stamp, stamp);
    } catch (error) {
      if (/UNIQUE constraint failed/i.test(error.message)) {
        return fail(res, 409, 'EMAIL_TAKEN', 'Эта почта уже зарегистрирована');
      }
      throw error;
    }

    await issueToken(id, 'verify', config.verifyHours);
    return res.status(201).json({
      ok: true,
      email,
      message: 'Аккаунт создан. Подтвердите почту по ссылке из письма.',
    });
  });

  app.post('/api/auth/verify', async (req, res) => {
    const token = String(req.body?.token || '').trim();
    if (!limiters.verify.hit(`verify:${clientIp(req)}`, 30, 60 * 60 * 1000)) {
      return fail(res, 429, 'RATE_LIMITED', 'Слишком много попыток. Попробуйте позже');
    }
    const row = db.prepare(`
      SELECT t.user_id, t.expires_at, t.used_at
      FROM tokens t WHERE t.token_hash = ? AND t.type = 'verify'
    `).get(hashToken(token));
    if (!row || row.used_at || Date.parse(row.expires_at) <= Date.now()) {
      return fail(res, 400, 'INVALID_TOKEN', 'Ссылка недействительна или истекла');
    }

    const stamp = new Date().toISOString();
    db.transaction(() => {
      db.prepare(`
        UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?), updated_at = ?
        WHERE id = ?
      `).run(stamp, stamp, row.user_id);
      db.prepare(`
        UPDATE tokens SET used_at = ?
        WHERE user_id = ? AND type = 'verify' AND used_at IS NULL
      `).run(stamp, row.user_id);
    })();

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id);
    const sessionToken = createSession(user.id);
    setSessionCookie(res, sessionToken);
    return res.json({ ok: true, user: publicUser(user), sessionToken });
  });

  app.post('/api/auth/resend-verification', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!limiters.verify.hit(`resend:${clientIp(req)}`, 10, 60 * 60 * 1000)) {
      return fail(res, 429, 'RATE_LIMITED', 'Слишком много попыток. Попробуйте позже');
    }
    const user = db.prepare('SELECT id, email_verified_at FROM users WHERE email = ?').get(email);
    if (user && !user.email_verified_at) await issueToken(user.id, 'verify', config.verifyHours);
    return res.json({ ok: true, message: 'Если аккаунт ожидает подтверждения, письмо отправлено.' });
  });

  app.post('/api/auth/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!limiters.login.hit(`login:${clientIp(req)}:${email}`, 8, 15 * 60 * 1000)) {
      return fail(res, 429, 'RATE_LIMITED', 'Слишком много попыток. Попробуйте позже');
    }
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return fail(res, 401, 'INVALID_CREDENTIALS', 'Неверная почта или пароль');
    }
    if (!user.email_verified_at) {
      return fail(res, 403, 'EMAIL_NOT_VERIFIED', 'Подтвердите почту перед входом');
    }
    const sessionToken = createSession(user.id);
    setSessionCookie(res, sessionToken);
    return res.json({ ok: true, user: publicUser(user), sessionToken });
  });

  app.get('/api/auth/me', authRequired, (req, res) => {
    res.json({ ok: true, user: req.auth.user });
  });

  app.patch('/api/me', authRequired, csrfGuard, (req, res) => {
    const body = req.body || {};
    const hasNickname = Object.prototype.hasOwnProperty.call(body, 'nickname');
    const hasAvatar = Object.prototype.hasOwnProperty.call(body, 'avatarUrl');
    if (!hasNickname && !hasAvatar) {
      return fail(res, 400, 'EMPTY_PATCH', 'Нечего обновлять');
    }
    if (hasNickname && !validNickname(body.nickname)) {
      return fail(res, 400, 'INVALID_NICKNAME', 'Никнейм: 3–24 символа, буквы, цифры, _ - и пробелы');
    }
    if (hasAvatar && !validAvatarUrl(body.avatarUrl)) {
      return fail(res, 400, 'INVALID_AVATAR', 'Аватар должен быть URL вида https://…');
    }
    const nickname = hasNickname ? String(body.nickname).trim() : undefined;
    const avatar = hasAvatar ? String(body.avatarUrl || '').trim() : undefined;
    db.prepare(`
      UPDATE users
      SET nickname = COALESCE(?, nickname),
          avatar_url = COALESCE(?, avatar_url),
          updated_at = ?
      WHERE id = ?
    `).run(nickname ?? null, avatar ?? null, new Date().toISOString(), req.auth.userId);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.auth.userId);
    return res.json({ ok: true, user: publicUser(user) });
  });

  app.post('/api/auth/logout', authRequired, csrfGuard, (req, res) => {
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ?')
      .run(new Date().toISOString(), hashToken(req.auth.token));
    clearSessionCookie(res);
    return res.json({ ok: true });
  });

  app.post('/api/auth/forgot', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!limiters.forgot.hit(`forgot:${clientIp(req)}:${email}`, 5, 60 * 60 * 1000)) {
      return fail(res, 429, 'RATE_LIMITED', 'Слишком много попыток. Попробуйте позже');
    }
    const user = db.prepare('SELECT id, email_verified_at FROM users WHERE email = ?').get(email);
    if (user && user.email_verified_at) {
      await issueToken(user.id, 'reset', config.resetHours);
    }
    // Always the same answer: do not disclose whether an account exists.
    return res.json({ ok: true, message: 'Если аккаунт существует, письмо со ссылкой отправлено.' });
  });

  app.post('/api/auth/reset', async (req, res) => {
    const token = String(req.body?.token || '').trim();
    const password = req.body?.password;
    if (!validPassword(password)) {
      return fail(res, 400, 'WEAK_PASSWORD', 'Пароль должен содержать от 8 до 128 символов');
    }
    const row = db.prepare(`
      SELECT user_id, expires_at, used_at FROM tokens
      WHERE token_hash = ? AND type = 'reset'
    `).get(hashToken(token));
    if (!row || row.used_at || Date.parse(row.expires_at) <= Date.now()) {
      return fail(res, 400, 'INVALID_TOKEN', 'Ссылка недействительна или истекла');
    }
    const stamp = new Date().toISOString();
    db.transaction(() => {
      db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
        .run(hashPassword(password), stamp, row.user_id);
      db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL')
        .run(stamp, row.user_id);
      db.prepare(`
        UPDATE tokens SET used_at = ?
        WHERE user_id = ? AND type = 'reset' AND used_at IS NULL
      `).run(stamp, row.user_id);
    })();
    return res.json({ ok: true, message: 'Пароль изменён. Войдите заново.' });
  });

  app.use('/api', (req, res) => fail(res, 404, 'NOT_FOUND', 'Метод не найден'));

  /* --------------------------- static site --------------------------- */

  app.use(express.static(config.siteDir, {
    index: 'index.html',
    extensions: ['html'],
    maxAge: 0,
  }));
  app.use((req, res) => {
    res.status(404).type('text/plain').send('Страница не найдена');
  });

  app.use((error, req, res, next) => {
    console.error('[yl-accounts] request error:', error.message);
    if (res.headersSent) return next(error);
    if (req.path.startsWith('/api/')) {
      return fail(res, error.message === 'Origin is not allowed' ? 403 : 500, 'SERVER_ERROR',
        error.message === 'Origin is not allowed' ? 'Недопустимый источник запроса' : 'Ошибка сервера');
    }
    return res.status(500).type('text/plain').send('Ошибка сервера');
  });

  return app;
}

module.exports = { createApp, publicUser };
