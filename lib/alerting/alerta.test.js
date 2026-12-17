import { describe, expect, it, vi } from 'vitest';
import { createAlerta, formatDuration } from './alerta.js';

const settings = { url: 'https://alerta.example.com', key: 'alerta_secret' };
const monitor = { id: 3, name: 'DB', type: 'tcp', target: 'db.internal', port: 5432 };
const quietLog = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });

describe('createAlerta', () => {
  it('is null without settings', () => {
    expect(createAlerta(null)).toBeNull();
  });

  it('posts to /api/push with the endpoint key as bearer token, without endpoints or topic', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 201 }));
    const alerta = createAlerta(settings, { fetch, log: quietLog() });
    expect(await alerta.monitorDown(monitor, 'connect ECONNREFUSED')).toBe(true);

    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://alerta.example.com/api/push');
    expect(init.method).toBe('POST');
    expect(init.headers.authorization).toBe('Bearer alerta_secret');
    // The key's endpoint decides where it goes. alerta rejects fields it does not know.
    expect(JSON.parse(init.body)).toEqual({
      title: 'DB is down',
      message: 'db.internal:5432\nconnect ECONNREFUSED',
      priority: 'time-sensitive',
      tag: 'uptime-monitor-3',
    });
  });

  it('counts a push alerta stored but could not deliver everywhere as sent', async () => {
    const log = quietLog();
    const fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: { code: 'DELIVERY_FAILED', message: 'Phone: Home Assistant answered 500' },
          }),
          { status: 502 },
        ),
    );
    const alerta = createAlerta(settings, { fetch, log });
    expect(await alerta.monitorUp(monitor, 0, 90 * 60_000)).toBe(true);
    expect(log.warn).toHaveBeenCalledWith(
      expect.stringContaining('Phone: Home Assistant answered 500'),
    );
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({
      title: 'DB is up again',
      message: 'db.internal:5432\nDown for about 1 h 30 min.',
      priority: 'active',
    });
  });

  it('reports a rejected or failed push as not sent, in one log line', async () => {
    const log = quietLog();
    const rejected = createAlerta(settings, {
      fetch: async () =>
        new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Bad key' } }), {
          status: 401,
        }),
      log,
    });
    expect(await rejected.monitorDown(monitor, 'x')).toBe(false);
    expect(log.error).toHaveBeenLastCalledWith(expect.stringContaining('401 Bad key'));

    const unreachable = createAlerta(settings, {
      fetch: async () => {
        throw new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND alerta') });
      },
      log,
    });
    expect(await unreachable.monitorDown(monitor, 'x')).toBe(false);
    expect(log.error).toHaveBeenLastCalledWith(
      expect.stringContaining('fetch failed: getaddrinfo ENOTFOUND alerta'),
    );
  });
});

describe('formatDuration', () => {
  it.each([
    [20_000, '20 s'],
    [5 * 60_000, '5 min'],
    [2 * 3_600_000, '2 h'],
    [75 * 60_000, '1 h 15 min'],
    [50 * 3_600_000, '2 d 2 h'],
  ])('%i ms is %s', (ms, text) => {
    expect(formatDuration(ms)).toBe(text);
  });
});
