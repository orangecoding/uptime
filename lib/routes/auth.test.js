import { afterEach, describe, expect, it, vi } from 'vitest';
import { verifyPassword } from '../auth/password.js';
import { createTestApp, signIn } from '../test-helpers.js';
import { TEST_PASSWORD } from '../test-setup.js';

// Counts the password checks, so a test can tell a turned-away guess from a wrong one.
vi.mock('../auth/password.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, verifyPassword: vi.fn(actual.verifyPassword) };
});

let app;
afterEach(() => app?.close());

const login = (password, remoteAddress = '198.51.100.4') =>
  app.inject({
    method: 'POST',
    url: '/api/auth/login',
    remoteAddress,
    payload: { password },
  });

describe('sign-in', () => {
  it('sets an HttpOnly, SameSite=Strict session cookie that opens the API', async () => {
    ({ app } = await createTestApp());
    const res = await login(TEST_PASSWORD);
    expect(res.statusCode).toBe(204);
    const cookie = res.headers['set-cookie'];
    expect(cookie).toMatch(/^uptime_session=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Strict/);
    expect(cookie).not.toContain('Secure');

    const session = await app.inject({
      url: '/api/auth/session',
      headers: { cookie: cookie.split(';')[0] },
    });
    expect(session.json()).toEqual({ authenticated: true });
  });

  it('answers 401 without or with a made-up session', async () => {
    ({ app } = await createTestApp());
    expect((await app.inject({ url: '/api/monitors' })).statusCode).toBe(401);
    const res = await app.inject({
      url: '/api/monitors',
      headers: { cookie: `uptime_session=${'a'.repeat(43)}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it('bans the IP for 48 h after the third wrong password, in the database', async () => {
    const test = await createTestApp();
    app = test.app;

    const first = await login('nope');
    expect(first.statusCode).toBe(401);
    expect(first.json().error).toMatchObject({ code: 'INVALID_CREDENTIALS', attemptsLeft: 2 });
    expect((await login('nope')).json().error.attemptsLeft).toBe(1);

    const third = await login('nope');
    expect(third.statusCode).toBe(403);
    const { error } = third.json();
    expect(error.code).toBe('IP_BANNED');
    expect(error.until - Date.now()).toBeGreaterThan(47.9 * 60 * 60 * 1000);

    // The right password does not help any more, and neither does the rest of the API.
    expect((await login(TEST_PASSWORD)).statusCode).toBe(403);
    const api = await app.inject({ url: '/api/monitors', remoteAddress: '198.51.100.4' });
    expect(api.statusCode).toBe(403);

    // Another IP is not affected.
    expect((await login(TEST_PASSWORD, '198.51.100.5')).statusCode).toBe(204);

    const [row] = await test.db.query(
      'SELECT failures, banned_until FROM login_failures WHERE client = $1',
      ['198.51.100.4'],
    );
    expect(row.failures).toBe(3);
    expect(row.banned_until).toBe(error.until);
  }, 15_000);

  it('does not let parallel guesses get past the ban', async () => {
    ({ app } = await createTestApp());
    vi.mocked(verifyPassword).mockClear();
    const results = await Promise.all(Array.from({ length: 6 }, () => login('nope')));
    const codes = results.map((res) => res.statusCode).sort();
    expect(codes).toEqual([401, 401, 403, 403, 403, 403]);
    // Three guesses were checked, the other three turned away without looking at the password.
    expect(verifyPassword).toHaveBeenCalledTimes(3);
  }, 15_000);

  it('signs out', async () => {
    ({ app } = await createTestApp());
    const cookie = await signIn(app);
    const res = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } });
    expect(res.statusCode).toBe(204);
    expect(res.headers['set-cookie']).toContain('Max-Age=0');
    const after = await app.inject({ url: '/api/auth/session', headers: { cookie } });
    expect(after.statusCode).toBe(401);
  });
});

describe('request hardening', () => {
  it('rejects state changes from other sites', async () => {
    ({ app } = await createTestApp());
    const cookie = await signIn(app);
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie, 'sec-fetch-site': 'cross-site' },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('CROSS_SITE');
  });

  it('accepts JSON bodies only', async () => {
    ({ app } = await createTestApp());
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'text/plain' },
      payload: '{"password":"x"}',
    });
    expect(res.statusCode).toBe(415);
  });

  it('rejects unknown fields instead of dropping them', async () => {
    ({ app } = await createTestApp());
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'x' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('sends security headers and no-store on the API', async () => {
    ({ app } = await createTestApp());
    const res = await app.inject({ url: '/api/monitors' });
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('answers unknown routes in the error envelope', async () => {
    ({ app } = await createTestApp());
    const res = await app.inject({ url: '/api/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: 'NOT_FOUND', message: 'Not Found' } });
  });
});
