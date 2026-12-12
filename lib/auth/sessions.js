import { createHash, randomBytes } from 'node:crypto';

export const SESSION_COOKIE = 'uptime_session';

// 32 random bytes in base64url. Only its SHA-256 is stored, so a copy of the database signs
// nobody in.
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const hashOf = (token) => createHash('sha256').update(token, 'utf8').digest();

/**
 * @param {string | undefined} header The Cookie request header.
 * @returns {string | null}
 */
export function readSessionCookie(header) {
  if (!header) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === SESSION_COOKIE) {
      return part.slice(index + 1).trim();
    }
  }
  return null;
}

/**
 * HttpOnly and SameSite=Strict, so neither scripts nor other sites get to use it. Secure as soon
 * as the request came in over https (behind a proxy: with TRUST_PROXY set).
 * @param {string} value Empty to delete the cookie.
 * @param {{ maxAgeS: number, secure: boolean }} opts
 */
export function sessionCookie(value, { maxAgeS, secure }) {
  const parts = [
    `${SESSION_COOKIE}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAgeS}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/**
 * @param {import('../db.js').Database} db
 * @param {{ ttlMs: number, now?: () => number }} opts
 */
export function createSessionStore(db, { ttlMs, now = Date.now }) {
  const remove = (token) => db.query('DELETE FROM sessions WHERE token_hash = $1', [hashOf(token)]);

  return {
    /** @returns {Promise<string>} The token for the cookie. */
    async create() {
      const token = randomBytes(32).toString('base64url');
      await db.query('INSERT INTO sessions (token_hash, expires_at) VALUES ($1, $2)', [
        hashOf(token),
        now() + ttlMs,
      ]);
      return token;
    },

    /**
     * @param {string | null} token
     * @returns {Promise<boolean>}
     */
    async isValid(token) {
      if (!token || !TOKEN.test(token)) return false;
      const [row] = await db.query('SELECT expires_at FROM sessions WHERE token_hash = $1', [
        hashOf(token),
      ]);
      if (!row) return false;
      if (row.expires_at <= now()) {
        await remove(token);
        return false;
      }
      return true;
    },

    /** @param {string | null} token */
    async destroy(token) {
      if (token && TOKEN.test(token)) await remove(token);
    },

    async purgeExpired() {
      await db.query('DELETE FROM sessions WHERE expires_at <= $1', [now()]);
    },
  };
}
