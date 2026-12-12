// The only file that reads process.env. Everything is validated once at boot, so a bad .env fails
// loudly at startup instead of halfway through a check.
import { parsePasswordHash } from './auth/password.js';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'];
// alerta's own rule for topics.
const TOPIC = /^[A-Za-z0-9_-]{1,64}$/;

function optional(env, key) {
  return (env[key] ?? '').trim();
}

function required(env, key) {
  const value = optional(env, key);
  if (value === '') {
    throw new Error(`Missing ${key} in environment`);
  }
  return value;
}

function int(env, key, { min, max }) {
  const raw = required(env, key);
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Invalid ${key}: ${raw}`);
  }
  return value;
}

function httpUrl(key, raw) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid ${key}: ${raw}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Invalid ${key}: must be http(s)`);
  }
  // Stored without trailing slash so paths can be appended as-is.
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

// Checked here so a typo stops the boot with a clear message instead of a pg error later.
function databaseUrl(env) {
  const raw = required(env, 'DATABASE_URL');
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('Invalid DATABASE_URL: not a URL');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('Invalid DATABASE_URL: must start with postgres://');
  }
  return raw;
}

// The IP of a failed login decides who gets banned. Only trust X-Forwarded-For from a proxy that
// sets it, or anyone can pick the IP that gets banned (or dodge the ban) by sending the header.
function trustProxy(env) {
  const raw = required(env, 'TRUST_PROXY');
  if (raw === 'false') return false;
  if (raw === 'true') return true;
  // Anything else is handed to Fastify as `loopback` or an IP/CIDR list of trusted proxies.
  return raw;
}

// Without ALERTA_URL nobody is told when a monitor goes down; the server says so at startup.
function alerta(env) {
  const url = optional(env, 'ALERTA_URL');
  if (url === '') return null;

  const endpoints = required(env, 'ALERTA_ENDPOINTS')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  if (
    endpoints.length === 0 ||
    endpoints.length > 10 ||
    new Set(endpoints).size !== endpoints.length
  ) {
    throw new Error('ALERTA_ENDPOINTS must name 1 to 10 different alerta endpoints');
  }

  const topic = required(env, 'ALERTA_TOPIC');
  if (!TOPIC.test(topic)) {
    throw new Error('ALERTA_TOPIC may only use A-Z, a-z, 0-9, "_" and "-" (at most 64)');
  }

  return Object.freeze({
    url: httpUrl('ALERTA_URL', url),
    apiKey: required(env, 'ALERTA_API_KEY'),
    endpoints: Object.freeze(endpoints),
    topic,
  });
}

/**
 * @param {Record<string, string | undefined>} env
 */
export function loadConfig(env) {
  const nodeEnv = required(env, 'NODE_ENV');

  const logLevel = required(env, 'LOG_LEVEL');
  if (!LOG_LEVELS.includes(logLevel)) {
    throw new Error(`Invalid LOG_LEVEL: ${logLevel}`);
  }

  return Object.freeze({
    nodeEnv,
    isProduction: nodeEnv === 'production',
    host: required(env, 'HOST'),
    port: int(env, 'PORT', { min: 1, max: 65535 }),
    logLevel,
    trustProxy: trustProxy(env),
    databaseUrl: databaseUrl(env),
    passwordHash: parsePasswordHash(required(env, 'AUTH_PASSWORD_HASH')),
    sessionTtlHours: int(env, 'SESSION_TTL_HOURS', { min: 1, max: 24 * 30 }),
    alerta: alerta(env),
  });
}

export const config = loadConfig(process.env);
