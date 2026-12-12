import fastifyStatic from '@fastify/static';
import Fastify, { LogController } from 'fastify';
import { createAlerta } from './alerting/alerta.js';
import { banGuard, rejectCrossSite, requireSession } from './auth/guards.js';
import { createLockout } from './auth/lockout.js';
import { createSessionStore } from './auth/sessions.js';
import { config } from './config.js';
import { HttpError } from './errors.js';
import logger from './logger.js';
import { runCheck } from './monitors/checks.js';
import { createMonitorRunner } from './monitors/runner.js';
import { createMonitorStore } from './monitors/store.js';
import { fromRoot } from './paths.js';
import authRoutes from './routes/auth.js';
import healthRoutes from './routes/health.js';
import monitorRoutes from './routes/monitors.js';
import { securityHeaders } from './securityHeaders.js';

// Heartbeats older than this are deleted; the UI shows the last 24 h at most.
const HEARTBEAT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const HOUSEKEEPING_INTERVAL_MS = 60 * 60 * 1000;

// Fastify's per-request lines only at debug (LOG_LEVEL=debug brings them back), as one short line
// (`GET /api/monitors 200 3ms`) instead of two JSON objects. The UI polls every 10 s. What matters
// is logged on its own: monitors going down and up, alerta pushes, logins, bans, errors.
class AccessLog extends LogController {
  incomingRequest() {}

  requestCompleted(error, request, reply) {
    const line = `${request.method} ${request.url} ${reply.statusCode} ${Math.round(reply.elapsedTime)}ms`;
    if (error) {
      reply.log.error({ err: error }, line);
    } else {
      reply.log.debug(line);
    }
  }
}

/**
 * @param {{
 *   db: import('./db.js').Database,
 *   fetch?: typeof fetch,
 *   check?: (monitor: object) => Promise<{ ok: boolean, msg: string, pingMs: number | null }>,
 * } & import('fastify').FastifyServerOptions} opts
 *   `db` with its schema in place (see createSchema), closed with the app. `fetch` (the calls to
 *   alerta and the HTTP checks) and `check` are swapped out in tests; everything else goes to
 *   Fastify.
 */
export function buildApp({
  db,
  fetch = globalThis.fetch,
  check = (monitor) => runCheck(monitor, { fetch }),
  ...opts
}) {
  const app = Fastify({
    loggerInstance: logger,
    logController: new AccessLog(),
    trustProxy: config.trustProxy,
    bodyLimit: 64 * 1024,
    // Unknown fields are rejected with 400 instead of being dropped quietly.
    ajv: { customOptions: { removeAdditional: false } },
    ...opts,
  });

  // JSON only: a form on another site can post text/plain without a CORS preflight.
  app.removeContentTypeParser('text/plain');

  const sessionTtlMs = config.sessionTtlHours * 60 * 60 * 1000;
  const sessions = createSessionStore(db, { ttlMs: sessionTtlMs });
  const lockout = createLockout(db);
  const store = createMonitorStore(db);
  const alerta = createAlerta(config.alerta, { fetch });
  const runner = createMonitorRunner({ store, alerta, check });
  const checkSession = requireSession(sessions);

  app.addHook('onRequest', rejectCrossSite);
  app.addHook('onRequest', banGuard(lockout));
  app.addHook('onSend', securityHeaders);

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) {
      return reply
        .status(err.statusCode)
        .send({ error: { code: err.code, message: err.message, ...err.details } });
    }
    if (err.validation) {
      return reply.status(400).send({ error: { code: 'VALIDATION_FAILED', message: err.message } });
    }
    // Fastify's own 4xx: bad JSON, wrong content-type, payload too large. Not our bug, not a 500.
    if (err.statusCode >= 400 && err.statusCode < 500) {
      return reply
        .status(err.statusCode)
        .send({ error: { code: err.code ?? 'BAD_REQUEST', message: err.message } });
    }
    req.log.error({ err }, 'unhandled error');
    return reply
      .status(500)
      .send({ error: { code: 'INTERNAL_ERROR', message: 'Internal Server Error' } });
  });

  app.register(healthRoutes);
  app.register(authRoutes, {
    sessions,
    lockout,
    checkSession,
    passwordHash: config.passwordHash,
    sessionTtlMs,
  });
  app.register(monitorRoutes, { store, runner, checkSession });

  const servesSpa = config.isProduction;
  if (servesSpa) {
    app.register(fastifyStatic, {
      root: fromRoot('dist'),
      // Vite puts a content hash into every asset name, index.html has to be fetched fresh.
      setHeaders(reply, path) {
        reply.header(
          'cache-control',
          path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        );
      },
    });
  }

  app.setNotFoundHandler((req, reply) => {
    if (servesSpa && req.method === 'GET' && !req.raw.url?.startsWith('/api')) {
      return reply.header('cache-control', 'no-cache').sendFile('index.html'); // SPA fallback
    }
    return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Not Found' } });
  });

  let housekeeping;
  app.addHook('onReady', async () => {
    const count = await runner.startAll();
    app.log.info(`Checking ${count} active monitor${count === 1 ? '' : 's'}`);
    if (!alerta) {
      app.log.warn('ALERTA_URL is not set, nobody is told when a monitor goes down');
    }
    housekeeping = setInterval(() => {
      Promise.all([
        store.pruneBeats(Date.now() - HEARTBEAT_RETENTION_MS),
        sessions.purgeExpired(),
        lockout.purgeExpired(),
      ]).catch((err) => app.log.error({ err }, 'Housekeeping failed'));
    }, HOUSEKEEPING_INTERVAL_MS);
    housekeeping.unref();
  });

  app.addHook('onClose', async () => {
    clearInterval(housekeeping);
    runner.stopAll();
    await db.close();
  });

  return app;
}
