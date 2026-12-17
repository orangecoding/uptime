import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

// The env test-setup.js prepared, without any alerta setting a local .env may still carry.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('ALERTA_')),
);

describe('loadConfig: alerta', () => {
  it('needs only the URL and the key of one alerta endpoint', () => {
    const config = loadConfig({
      ...env,
      ALERTA_URL: 'https://alerta.example.com/',
      ALERTA_KEY: 'alerta_abc',
    });
    expect(config.alerta).toEqual({ url: 'https://alerta.example.com', key: 'alerta_abc' });
  });

  it('sends no alerts without ALERTA_URL, and then needs no key', () => {
    expect(loadConfig(env).alerta).toBeNull();
  });

  it('refuses to start with ALERTA_URL but no ALERTA_KEY, also with the old settings', () => {
    expect(() =>
      loadConfig({
        ...env,
        ALERTA_URL: 'https://alerta.example.com',
        ALERTA_API_KEY: 'alerta_old',
        ALERTA_ENDPOINTS: 'phone',
        ALERTA_TOPIC: 'uptime',
      }),
    ).toThrow('Missing ALERTA_KEY in environment');
  });
});
