import { setTimeout as sleep } from 'node:timers/promises';
import { clientKey, MAX_FAILED_LOGINS } from '../auth/lockout.js';
import { verifyPassword } from '../auth/password.js';
import { readSessionCookie, sessionCookie } from '../auth/sessions.js';
import { IpBannedError, UnauthorizedError } from '../errors.js';
import { errorSchema } from './schemas.js';

// Slows every wrong guess down a little more, on top of the ban.
const FAILED_LOGIN_DELAY_MS = 1000;

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {object} opts
 * @param {ReturnType<typeof import('../auth/sessions.js').createSessionStore>} opts.sessions
 * @param {ReturnType<typeof import('../auth/lockout.js').createLockout>} opts.lockout
 * @param {Function} opts.checkSession
 * @param {{ salt: Buffer, hash: Buffer }} opts.passwordHash
 * @param {number} opts.sessionTtlMs
 */
export default async function authRoutes(
  app,
  { sessions, lockout, checkSession, passwordHash, sessionTtlMs },
) {
  const cookieFor = (req, token, maxAgeS) =>
    sessionCookie(token, { maxAgeS, secure: req.protocol === 'https' });

  app.post(
    '/api/auth/login',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['password'],
          properties: { password: { type: 'string', maxLength: 1024 } },
        },
        response: { 204: { type: 'null' }, '4xx': errorSchema },
      },
    },
    async (req, reply) => {
      const client = clientKey(req.ip);
      // Ban check, verification and the failure count run without yielding in between, so
      // parallel requests cannot get past three guesses (see verifyPassword).
      const bannedUntil = lockout.bannedUntil(client);
      if (bannedUntil) throw new IpBannedError(bannedUntil);

      if (!verifyPassword(passwordHash, req.body.password)) {
        const { failures, bannedUntil: until } = lockout.registerFailure(client);
        if (until) {
          req.log.warn(
            { ip: req.ip, client },
            `Failed login ${failures}/${MAX_FAILED_LOGINS}, client blocked for 48h`,
          );
        } else {
          req.log.warn({ ip: req.ip }, `Failed login ${failures}/${MAX_FAILED_LOGINS}`);
        }
        await sleep(FAILED_LOGIN_DELAY_MS);
        if (until) throw new IpBannedError(until);
        const attemptsLeft = MAX_FAILED_LOGINS - failures;
        throw new UnauthorizedError(
          'INVALID_CREDENTIALS',
          `Wrong password. ${attemptsLeft} more ${attemptsLeft === 1 ? 'try' : 'tries'} before this IP address is blocked for 48 hours.`,
          { attemptsLeft },
        );
      }

      lockout.clear(client);
      const token = sessions.create();
      req.log.info({ ip: req.ip }, 'Login');
      return reply
        .header('set-cookie', cookieFor(req, token, Math.floor(sessionTtlMs / 1000)))
        .status(204)
        .send();
    },
  );

  app.get(
    '/api/auth/session',
    {
      preHandler: checkSession,
      schema: {
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['authenticated'],
            properties: { authenticated: { const: true } },
          },
          '4xx': errorSchema,
        },
      },
    },
    async () => ({ authenticated: true }),
  );

  app.post(
    '/api/auth/logout',
    { schema: { response: { 204: { type: 'null' }, '4xx': errorSchema } } },
    async (req, reply) => {
      sessions.destroy(readSessionCookie(req.headers.cookie));
      return reply
        .header('set-cookie', cookieFor(req, '', 0))
        .status(204)
        .send();
    },
  );
}
