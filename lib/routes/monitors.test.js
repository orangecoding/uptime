import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestApp, signIn } from '../test-helpers.js';

const body = {
  name: 'Website',
  type: 'http',
  target: 'https://example.com',
  intervalS: 60,
  retryIntervalS: 60,
  maxRetries: 2,
  timeoutS: 48,
  acceptedStatus: '200-299',
};

let app;
let cookie;
let check;

beforeEach(async () => {
  check = vi.fn(async () => ({ ok: true, msg: '200 OK', pingMs: 7 }));
  ({ app } = await createTestApp({ check }));
  cookie = await signIn(app);
});
afterEach(() => app.close());

const call = (method, url, payload) => app.inject({ method, url, payload, headers: { cookie } });

describe('/api/monitors', () => {
  it('creates a monitor and checks it right away', async () => {
    const res = await call('POST', '/api/monitors', body);
    expect(res.statusCode).toBe(201);
    const monitor = res.json();
    expect(monitor).toMatchObject({ ...body, port: null, active: true, status: null });
    expect(monitor).not.toHaveProperty('downAlertSentAt');

    await vi.waitFor(() => expect(check).toHaveBeenCalledTimes(1));
    await vi.waitFor(async () => {
      const [listed] = (await call('GET', '/api/monitors')).json().monitors;
      expect(listed.status).toBe('up');
      expect(listed.uptime24h).toBe(1);
      expect(listed.avgPingMs24h).toBe(7);
      expect(listed.beats).toHaveLength(1);
    });
  });

  it('updates, pauses, resumes and deletes', async () => {
    const { id } = (await call('POST', '/api/monitors', body)).json();

    const updated = await call('PUT', `/api/monitors/${id}`, {
      ...body,
      type: 'tcp',
      target: 'db.internal',
      port: 5432,
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({ type: 'tcp', target: 'db.internal', port: 5432 });

    expect((await call('POST', `/api/monitors/${id}/pause`)).json().active).toBe(false);
    expect((await call('POST', `/api/monitors/${id}/resume`)).json().active).toBe(true);
    expect((await call('GET', `/api/monitors/${id}/events`)).statusCode).toBe(200);

    expect((await call('DELETE', `/api/monitors/${id}`)).statusCode).toBe(204);
    expect((await call('DELETE', `/api/monitors/${id}`)).statusCode).toBe(404);
    expect((await call('GET', '/api/monitors')).json().monitors).toEqual([]);
  });

  it.each([
    [{ ...body, target: 'ftp://example.com' }, 'URL must start with http'],
    [{ ...body, type: 'ping', target: '-f example.com' }, 'Hostname is not valid'],
    [{ ...body, type: 'ping', target: 'host;rm -rf /' }, 'Hostname is not valid'],
    [{ ...body, type: 'tcp', target: 'db.internal' }, 'Port is missing'],
    [{ ...body, intervalS: 10 }, 'must be >= 20'],
    [{ ...body, intervalS: 30, timeoutS: 48 }, 'Timeout must not be longer'],
    [{ ...body, acceptedStatus: '2xx' }, 'Accepted status codes'],
    [{ ...body, keyword: 'up' }, 'must NOT have additional properties'],
  ])('rejects %o', async (payload, message) => {
    const res = await call('POST', '/api/monitors', payload);
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toContain(message);
  });

  it('needs a session, before even looking at the body', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/monitors', payload: { bogus: 1 } });
    expect(res.statusCode).toBe(401);
  });
});
