'use strict';

const crypto = require('crypto');

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 };
const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token), 'utf8').digest('hex');
}

function derive(password, salt) {
  return crypto.scryptSync(password, salt, SCRYPT.keylen, {
    N: SCRYPT.N,
    r: SCRYPT.r,
    p: SCRYPT.p,
    maxmem: SCRYPT.maxmem,
  });
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = derive(String(password), salt);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  const validShape = parts.length === 6 && parts[0] === 'scrypt';
  let salt = Buffer.alloc(16);
  let expected = Buffer.alloc(SCRYPT.keylen);

  if (validShape) {
    const N = Number.parseInt(parts[1], 10);
    const r = Number.parseInt(parts[2], 10);
    const p = Number.parseInt(parts[3], 10);
    if (N === SCRYPT.N && r === SCRYPT.r && p === SCRYPT.p) {
      try {
        salt = Buffer.from(parts[4], 'hex');
        expected = Buffer.from(parts[5], 'hex');
      } catch {
        /* treated as a failed comparison below */
      }
    }
  }

  let actual;
  try {
    actual = derive(String(password), salt);
  } catch {
    return false;
  }
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function newYlId() {
  let value = '';
  for (let i = 0; i < 8; i += 1) {
    value += ID_ALPHABET[crypto.randomInt(ID_ALPHABET.length)];
  }
  return `YL-${value}`;
}

class RateLimiter {
  constructor() {
    this.entries = new Map();
  }

  hit(key, limit, windowMs) {
    const now = Date.now();
    if (this.entries.size > 5000) {
      for (const [entryKey, entry] of this.entries) {
        if (entry.resetAt <= now) this.entries.delete(entryKey);
      }
    }
    const entry = this.entries.get(key);
    if (!entry || entry.resetAt <= now) {
      this.entries.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (entry.count >= limit) return false;
    entry.count += 1;
    return true;
  }
}

module.exports = {
  randomToken,
  hashToken,
  hashPassword,
  verifyPassword,
  newYlId,
  RateLimiter,
};
