// config.js validates process.env at import time, so the env must exist before anything
// imports app.js. .env is gitignored, so CI falls back to the committed .env.example.
import { config as loadEnv } from 'dotenv';
import { hashPassword } from './auth/password.js';
import { fromRoot } from './paths.js';

export const TEST_PASSWORD = 'correct horse battery staple';

loadEnv({ path: [fromRoot('.env'), fromRoot('.env.example')], quiet: true });

// Fixed for every test run, whatever the local .env says.
Object.assign(process.env, {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  TRUST_PROXY: 'false',
  DATABASE_PATH: ':memory:',
  AUTH_PASSWORD_HASH: hashPassword(TEST_PASSWORD),
  ALERTA_URL: 'http://alerta.test',
  ALERTA_API_KEY: 'test-key',
  ALERTA_ENDPOINTS: 'phone',
  ALERTA_TOPIC: 'uptime',
});
