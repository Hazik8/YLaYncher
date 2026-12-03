'use strict';

const fs = require('fs');
const path = require('path');

// Minimal .env support without adding a dependency to the server.
const envFile = path.resolve(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match || Object.prototype.hasOwnProperty.call(process.env, match[1])) continue;
    const value = match[2].replace(/^(['"])(.*)\1$/, '$2');
    process.env[match[1]] = value;
  }
}

function positiveInt(value, fallback) {
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function cleanUrl(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

const port = positiveInt(process.env.PORT, 8787);
const publicUrl = cleanUrl(process.env.PUBLIC_URL) || `http://localhost:${port}`;

const allowedOrigins = new Set([
  publicUrl,
  'http://localhost:8787',
  'http://127.0.0.1:8787',
]);
for (const value of [process.env.YL_SITE_URL, process.env.YL_API_ORIGIN]) {
  if (value) allowedOrigins.add(cleanUrl(value));
}

const cookieSecure = process.env.COOKIE_SECURE
  ? process.env.COOKIE_SECURE === '1'
  : /^https:\/\//i.test(publicUrl);

module.exports = {
  port,
  publicUrl,
  dbFile: process.env.YL_DB_FILE || path.resolve(__dirname, '..', 'data', 'accounts.sqlite'),
  siteDir: path.resolve(__dirname, '..', '..', 'site'),
  allowedOrigins: Array.from(allowedOrigins),
  cookieSecure,
  cookieSameSite: process.env.COOKIE_SAMESITE || 'lax',
  sessionDays: positiveInt(process.env.SESSION_DAYS, 30),
  verifyHours: positiveInt(process.env.VERIFY_HOURS, 24),
  resetHours: positiveInt(process.env.RESET_HOURS, 1),
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: positiveInt(process.env.SMTP_PORT, 587),
    secure: process.env.SMTP_SECURE === '1',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'YLaYncher <no-reply@ylayncher.local>',
  },
};
