import { NotFoundError } from '../errors.js';
import { normalizeMonitor } from '../monitors/validate.js';
import {
  errorSchema,
  eventsSchema,
  idParams,
  monitorBodySchema,
  monitorSchema,
} from './schemas.js';

// What the heartbeat bars draw; the list shows the last part of it.
const BEATS = 60;
const EVENTS = 25;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {object} opts
 * @param {ReturnType<typeof import('../monitors/store.js').createMonitorStore>} opts.store
 * @param {ReturnType<typeof import('../monitors/runner.js').createMonitorRunner>} opts.runner
 * @param {Function} opts.checkSession
 */
export default async function monitorRoutes(app, { store, runner, checkSession }) {
  // Before body validation, so nobody learns the schema without a session.
  app.addHook('preValidation', checkSession);

  const toPublic = async (monitor) => {
    const [{ uptime, avgPingMs }, beats] = await Promise.all([
      store.stats(monitor.id, Date.now() - DAY_MS),
      store.recentBeats(monitor.id, BEATS),
    ]);
    return {
      ...monitor,
      status: beats.at(-1)?.status ?? null,
      uptime24h: uptime,
      avgPingMs24h: avgPingMs,
      beats,
    };
  };

  /** @param {import('../monitors/store.js').Monitor | null} monitor */
  const found = (monitor) => {
    if (!monitor) throw new NotFoundError('Monitor not found.');
    return monitor;
  };

  const withMonitor = { params: idParams, response: { 200: monitorSchema, '4xx': errorSchema } };

  app.get(
    '/api/monitors',
    {
      schema: {
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['monitors'],
            properties: { monitors: { type: 'array', items: monitorSchema } },
          },
          '4xx': errorSchema,
        },
      },
    },
    async () => ({ monitors: await Promise.all((await store.list()).map(toPublic)) }),
  );

  app.post(
    '/api/monitors',
    { schema: { body: monitorBodySchema, response: { 201: monitorSchema, '4xx': errorSchema } } },
    async (req, reply) => {
      const monitor = await store.create(normalizeMonitor(req.body));
      req.log.info(`Monitor '${monitor.name}' created`);
      runner.start(monitor.id);
      return reply.status(201).send(await toPublic(monitor));
    },
  );

  app.put(
    '/api/monitors/:id',
    { schema: { ...withMonitor, body: monitorBodySchema } },
    async (req) => {
      const monitor = found(await store.update(req.params.id, normalizeMonitor(req.body)));
      req.log.info(`Monitor '${monitor.name}' changed`);
      if (monitor.active) runner.start(monitor.id);
      return toPublic(monitor);
    },
  );

  app.delete(
    '/api/monitors/:id',
    { schema: { params: idParams, response: { 204: { type: 'null' }, '4xx': errorSchema } } },
    async (req, reply) => {
      runner.stop(req.params.id);
      const monitor = found(await store.remove(req.params.id));
      req.log.info(`Monitor '${monitor.name}' deleted`);
      return reply.status(204).send();
    },
  );

  app.post('/api/monitors/:id/pause', { schema: withMonitor }, async (req) => {
    runner.stop(req.params.id);
    const monitor = found(await store.setActive(req.params.id, false));
    req.log.info(`Monitor '${monitor.name}' paused`);
    return toPublic(monitor);
  });

  app.post('/api/monitors/:id/resume', { schema: withMonitor }, async (req) => {
    const monitor = found(await store.setActive(req.params.id, true));
    runner.start(monitor.id);
    req.log.info(`Monitor '${monitor.name}' resumed`);
    return toPublic(monitor);
  });

  app.get(
    '/api/monitors/:id/events',
    { schema: { params: idParams, response: { 200: eventsSchema, '4xx': errorSchema } } },
    async (req) => {
      const monitor = found(await store.get(req.params.id));
      return { events: await store.events(monitor.id, EVENTS) };
    },
  );
}
