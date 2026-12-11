import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Statuses follow Uptime Kuma: `pending` is a failed check that still has retries left.
// `monitors.retries` carries Kuma's retry counter across restarts.
// `monitors.down_alert_sent_at` is set while alerta knows the monitor as down; the next alert
// for it is the one saying it is up again.
// `login_failures` holds the failed sign-ins per client (an IPv4 address or an IPv6 /64) and the
// 48 h ban once there were three of them.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS monitors (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('http', 'tcp', 'ping')),
    target TEXT NOT NULL,
    port INTEGER,
    interval_s INTEGER NOT NULL,
    retry_interval_s INTEGER NOT NULL,
    max_retries INTEGER NOT NULL,
    timeout_s INTEGER NOT NULL,
    accepted_status TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    retries INTEGER NOT NULL DEFAULT 0,
    down_alert_sent_at INTEGER,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS heartbeats (
    id INTEGER PRIMARY KEY,
    monitor_id INTEGER NOT NULL REFERENCES monitors (id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('up', 'down', 'pending')),
    important INTEGER NOT NULL DEFAULT 0,
    msg TEXT NOT NULL,
    ping_ms INTEGER,
    time INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS heartbeats_monitor_time ON heartbeats (monitor_id, time);
  CREATE INDEX IF NOT EXISTS heartbeats_time ON heartbeats (time);

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash BLOB PRIMARY KEY,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS login_failures (
    client TEXT PRIMARY KEY,
    failures INTEGER NOT NULL,
    last_failed_at INTEGER NOT NULL,
    banned_until INTEGER
  );
`;

/**
 * Opens (and creates, if needed) the SQLite database. Pass ':memory:' in tests.
 * @param {string} path
 * @returns {DatabaseSync}
 */
export function openDatabase(path) {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  return db;
}
