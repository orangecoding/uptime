import { buildApp } from './app.js';
import { createTestDatabase } from './test-db.js';
import { TEST_PASSWORD } from './test-setup.js';

/**
 * An app on a fresh database of its own. Checks always pass unless `check` says otherwise, and
 * alerta is a fake that records every push.
 */
export async function createTestApp({ check } = {}) {
  const db = await createTestDatabase();
  const pushes = [];
  const fetch = async (_url, init) => {
    pushes.push(JSON.parse(init.body));
    return new Response(null, { status: 201 });
  };
  const app = buildApp({
    db,
    fetch,
    check: check ?? (async () => ({ ok: true, msg: '200 OK', pingMs: 5 })),
  });
  return { app, db, pushes };
}

/** Signs in and returns the Cookie header for further requests. */
export async function signIn(app, { remoteAddress = '127.0.0.1' } = {}) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    remoteAddress,
    payload: { password: TEST_PASSWORD },
  });
  if (res.statusCode !== 204) throw new Error(`Sign-in failed: ${res.statusCode} ${res.body}`);
  return res.headers['set-cookie'].split(';')[0];
}
