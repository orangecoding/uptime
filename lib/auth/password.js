import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

// scrypt with N = 2^15: about 32 MiB and some 50-100 ms per check. Deliberately synchronous, see
// verifyPassword. The parameters are fixed, so a stored hash is `scrypt:<salt>:<hash>`.
const PREFIX = 'scrypt';
const PARAMS = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const SALT_BYTES = 16;
const KEY_BYTES = 32;

const normalize = (password) => String(password).normalize('NFKC');

/**
 * Hashes a password for AUTH_PASSWORD_HASH in .env (see `yarn hash-password`).
 * @param {string} password
 * @returns {string}
 */
export function hashPassword(password) {
  const salt = randomBytes(SALT_BYTES);
  const hash = scryptSync(normalize(password), salt, KEY_BYTES, PARAMS);
  return `${PREFIX}:${salt.toString('base64url')}:${hash.toString('base64url')}`;
}

/**
 * Parses AUTH_PASSWORD_HASH. Throws on anything `hashPassword` would not have produced, so a
 * placeholder or a plain-text password in .env stops the boot.
 * @param {string} encoded
 * @returns {{ salt: Buffer, hash: Buffer }}
 */
export function parsePasswordHash(encoded) {
  const [prefix, salt, hash, ...rest] = encoded.split(':');
  const parsed = {
    salt: Buffer.from(salt ?? '', 'base64url'),
    hash: Buffer.from(hash ?? '', 'base64url'),
  };
  if (
    prefix !== PREFIX ||
    rest.length > 0 ||
    parsed.salt.length !== SALT_BYTES ||
    parsed.hash.length !== KEY_BYTES
  ) {
    throw new Error('AUTH_PASSWORD_HASH is not a hash from `yarn hash-password`');
  }
  return parsed;
}

/**
 * Checks a password in constant time against the stored hash. Synchronous on purpose: the login
 * route checks the ban, verifies and records a failure without yielding, so parallel requests
 * cannot squeeze in more than three guesses before the ban applies.
 *
 * @param {{ salt: Buffer, hash: Buffer }} passwordHash From parsePasswordHash().
 * @param {string} password
 */
export function verifyPassword(passwordHash, password) {
  const { salt, hash } = passwordHash;
  const candidate = scryptSync(normalize(password), salt, hash.length, PARAMS);
  return timingSafeEqual(candidate, hash);
}
