import { describe, expect, it, vi } from 'vitest';
import { createAlerta } from '../alerting/alerta.js';
import { createTestDatabase } from '../test-db.js';
import { createMonitorRunner } from './runner.js';
import { createMonitorStore } from './store.js';

const silent = { debug() {}, info() {}, warn() {}, error() {} };

const spyLog = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });

async function setup({ maxRetries = 0, alertaStatus = 201, log = silent } = {}) {
  const clock = { now: 1_000_000 };
  const db = await createTestDatabase();
  const store = createMonitorStore(db, { now: () => clock.now });
  const pushes = [];
  const fetch = vi.fn(async (_url, init) => {
    pushes.push(JSON.parse(init.body));
    return new Response(null, { status: alertaStatus.shift?.() ?? alertaStatus });
  });
  const alerta = createAlerta(
    { url: 'http://alerta.test', apiKey: 'key', endpoints: ['phone'], topic: 'uptime' },
    { fetch, log: silent },
  );
  const results = [];
  const check = vi.fn(async () => results.shift());
  const runner = createMonitorRunner({ store, alerta, check, log, now: () => clock.now });
  const monitor = await store.create({
    name: 'API',
    type: 'http',
    target: 'https://api.example.com/health',
    port: null,
    intervalS: 60,
    retryIntervalS: 20,
    maxRetries,
    timeoutS: 10,
    acceptedStatus: '200-299',
  });

  /** Runs one beat per given result, returns the statuses. */
  const beats = async (...outcomes) => {
    const statuses = [];
    for (const ok of outcomes) {
      results.push(
        ok ? { ok, msg: '200 OK', pingMs: 12 } : { ok, msg: 'ECONNREFUSED', pingMs: null },
      );
      clock.now += 60_000;
      statuses.push((await runner.beat(monitor.id)).status);
    }
    return statuses;
  };

  return { beats, clock, monitor, pushes, runner, store, fetch };
}

describe('monitor runner', () => {
  it('sends nothing while a monitor stays up, also not on the first check', async () => {
    const { beats, pushes } = await setup();
    expect(await beats(true, true, true)).toEqual(['up', 'up', 'up']);
    expect(pushes).toEqual([]);
  });

  it('reports down once, then only the recovery, then the next outage again', async () => {
    const { beats, pushes } = await setup();
    expect(await beats(true, false, false, false, true, true, false)).toEqual([
      'up',
      'down',
      'down',
      'down',
      'up',
      'up',
      'down',
    ]);
    expect(pushes.map((push) => push.title)).toEqual([
      'API is down',
      'API is up again',
      'API is down',
    ]);
    expect(pushes[0]).toEqual({
      endpoints: ['phone'],
      topic: 'uptime',
      title: 'API is down',
      message: 'https://api.example.com/health\nECONNREFUSED',
      priority: 'time-sensitive',
      tag: expect.stringMatching(/^uptime-monitor-\d+$/),
    });
    expect(pushes[1].message).toBe('https://api.example.com/health\nDown for about 3 min.');
  });

  it('reports a monitor that is down from its very first check', async () => {
    const { beats, pushes } = await setup();
    expect(await beats(false)).toEqual(['down']);
    expect(pushes.map((push) => push.title)).toEqual(['API is down']);
  });

  it('retries like Uptime Kuma before going down, and a pending that recovers is silent', async () => {
    const { beats, pushes, store, monitor } = await setup({ maxRetries: 2 });
    expect(await beats(true, false, true)).toEqual(['up', 'pending', 'up']);
    expect(pushes).toEqual([]);
    expect(await beats(false, false, false)).toEqual(['pending', 'pending', 'down']);
    expect(pushes.map((push) => push.title)).toEqual(['API is down']);
    // Only the first check and pending -> down count as status changes.
    expect((await store.events(monitor.id, 10)).map((event) => event.status)).toEqual([
      'down',
      'up',
    ]);
  });

  it('logs an error only once the retries are used up and the monitor is down', async () => {
    const log = spyLog();
    const { beats } = await setup({ maxRetries: 2, log });
    await beats(false, false);
    expect(log.warn).toHaveBeenCalledTimes(2);
    expect(log.error).not.toHaveBeenCalled();
    await beats(false, false);
    expect(log.error).toHaveBeenCalledTimes(1);
    expect(log.error).toHaveBeenCalledWith("Monitor 'API' is down: ECONNREFUSED");
  });

  it('only warns when a check could not run, as while the database is away', async () => {
    const log = spyLog();
    const { store, monitor } = await setup();
    const timeout = new Error('Connection terminated due to connection timeout');
    const flaky = { ...store, get: vi.fn(store.get).mockRejectedValueOnce(timeout) };
    const runner = createMonitorRunner({ store: flaky, alerta: null, check: vi.fn(), log });
    runner.start(monitor.id);
    await vi.waitFor(() => expect(log.warn).toHaveBeenCalled());
    runner.stopAll();
    expect(log.warn).toHaveBeenCalledWith(
      { err: timeout },
      `Monitor ${monitor.id} could not be checked, trying again in 60 s`,
    );
    expect(log.error).not.toHaveBeenCalled();
  });

  it('tries again with the next check when alerta could not be reached', async () => {
    const { beats, pushes } = await setup({ alertaStatus: [500, 201, 201] });
    await beats(false, false, false, true);
    expect(pushes.map((push) => push.title)).toEqual([
      'API is down',
      'API is down',
      'API is up again',
    ]);
  });

  it('keeps the alert state across a restart', async () => {
    const { beats, pushes, store, monitor, clock } = await setup();
    await beats(false);
    const restarted = createMonitorRunner({
      store,
      alerta: null,
      check: async () => ({ ok: false, msg: 'ECONNREFUSED', pingMs: null }),
      log: silent,
      now: () => clock.now,
    });
    await restarted.beat(monitor.id);
    expect((await store.get(monitor.id)).downAlertSentAt).not.toBeNull();
    expect(pushes).toHaveLength(1);
    expect(await beats(true)).toEqual(['up']);
    expect(pushes.map((push) => push.title)).toEqual(['API is down', 'API is up again']);
  });

  it('drops a result when the monitor was stopped during the check', async () => {
    const { runner, store, monitor } = await setup();
    let finish;
    const check = vi.fn(() => new Promise((resolve) => (finish = resolve)));
    const slow = createMonitorRunner({ store, alerta: null, check, log: silent });
    slow.start(monitor.id);
    await vi.waitFor(() => expect(check).toHaveBeenCalled());
    slow.stop(monitor.id);
    finish({ ok: true, msg: '200 OK', pingMs: 1 });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await store.lastBeat(monitor.id)).toBeNull();
    runner.stopAll();
  });
});
