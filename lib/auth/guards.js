import { ForbiddenError, IpBannedError, UnauthorizedError } from '../errors.js';
import { clientKey } from './lockout.js';
import { readSessionCookie } from './sessions.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Second line against CSRF, after the SameSite=Strict cookie and the JSON-only body parser:
 * browsers say in Sec-Fetch-Site where a request comes from, and nothing that changes state may
 * come from another site.
 */
export async function rejectCrossSite(req) {
  if (SAFE_METHODS.has(req.method)) return;
  const site = req.headers['sec-fetch-site'];
  if (site === 'cross-site' || site === 'same-site') {
    throw new ForbiddenError('CROSS_SITE', 'Cross-site requests are not allowed.');
  }
}

/**
 * A banned client gets nothing from the API for 48 h, not even with a valid session cookie.
 * The UI itself still loads, so it can say why.
 * @param {ReturnType<typeof import('./lockout.js').createLockout>} lockout
 */
export function banGuard(lockout) {
  return async function checkBan(req) {
    if (!req.url.startsWith('/api/')) return;
    const until = await lockout.bannedUntil(clientKey(req.ip));
    if (until) throw new IpBannedError(until);
  };
}

/**
 * @param {ReturnType<typeof import('./sessions.js').createSessionStore>} sessions
 */
export function requireSession(sessions) {
  return async function checkSession(req) {
    if (!(await sessions.isValid(readSessionCookie(req.headers.cookie)))) {
      throw new UnauthorizedError();
    }
  };
}
