import pg from 'pg';
import logger from './logger.js';

// Statuses follow Uptime Kuma: `pending` is a failed check that still has retries left.
// `monitors.retries` carries Kuma's retry counter across restarts.
// `monitors.down_alert_sent_at` is set while alerta knows the monitor as down; the next alert
// for it is the one saying it is up again.
// `login_failures` holds the failed sign-ins per client (an IPv4 address or an IPv6 /64) and the
// 48 h ban once there were three of them.
// Every point in time is epoch milliseconds in a BIGINT, the way the app and the API use it.
// One statement per entry: PGlite in the tests runs only single statements with `query`.
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS monitors (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('http', 'tcp', 'ping')),
    target TEXT NOT NULL,
    port INTEGER,
    interval_s INTEGER NOT NULL,
    retry_interval_s INTEGER NOT NULL,
    max_retries INTEGER NOT NULL,
    timeout_s INTEGER NOT NULL,
    accepted_status TEXT NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    retries INTEGER NOT NULL DEFAULT 0,
    down_alert_sent_at BIGINT,
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS heartbeats (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    monitor_id INTEGER NOT NULL REFERENCES monitors (id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('up', 'down', 'pending')),
    important BOOLEAN NOT NULL DEFAULT FALSE,
    msg TEXT NOT NULL,
    ping_ms INTEGER,
    time BIGINT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS heartbeats_monitor_time ON heartbeats (monitor_id, time)',
  'CREATE INDEX IF NOT EXISTS heartbeats_time ON heartbeats (time)',
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash BYTEA PRIMARY KEY,
    expires_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS login_failures (
    client TEXT PRIMARY KEY,
    failures INTEGER NOT NULL,
    last_failed_at BIGINT NOT NULL,
    banned_until BIGINT
  )`,
];

// BIGINT (times, ids, COUNT) and NUMERIC (AVG) as numbers instead of strings. Epoch ms and the
// counts here stay far below 2^53. Keyed by type OID, which pg and PGlite share.
export const PARSERS = {
  [pg.types.builtins.INT8]: Number,
  [pg.types.builtins.NUMERIC]: Number,
};

/**
 * @typedef {object} Database
 * @property {(text: string, params?: unknown[]) => Promise<any[]>} query One statement, its rows.
 * @property {() => Promise<void>} close
 */

/**
 * A connection pool to Postgres. Connects lazily, so this never fails; the first query does.
 * @param {string} connectionString DATABASE_URL. Without a password in it, pg reads ~/.pgpass.
 * @returns {Database}
 */
export function createDatabase(connectionString) {
  const pool = new pg.Pool({
    connectionString,
    types: {
      getTypeParser: (oid, format) =>
        (format !== 'binary' && PARSERS[oid]) || pg.types.getTypeParser(oid, format),
    },
    // pg waits forever for a connection by default. A check loop stuck on that never recovers.
    connectionTimeoutMillis: 5000,
  });
  // Postgres restarting drops the idle connections. Unhandled, that event ends the process; the
  // pool opens new connections on the next query anyway.
  pool.on('error', (err) => logger.error({ err }, 'Idle database connection lost'));
  return {
    query: async (text, params) => (await pool.query(text, params)).rows,
    close: () => pool.end(),
  };
}

/**
 * Creates the tables that are missing. Safe to run on every start.
 * @param {Database} db
 */
export async function createSchema(db) {
  for (const statement of SCHEMA) {
    await db.query(statement);
  }
}
