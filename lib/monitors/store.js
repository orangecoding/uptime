/**
 * @typedef {object} Monitor
 * @property {number} id
 * @property {string} name
 * @property {'http' | 'tcp' | 'ping'} type
 * @property {string} target URL for http, host name or IP otherwise.
 * @property {number | null} port tcp only.
 * @property {number} intervalS
 * @property {number} retryIntervalS
 * @property {number} maxRetries
 * @property {number} timeoutS
 * @property {string} acceptedStatus http only, e.g. `200-299`.
 * @property {boolean} active
 * @property {number} retries Kuma's retry counter.
 * @property {number | null} downAlertSentAt
 */

/** @returns {Monitor} */
const toMonitor = (row) => ({
  id: row.id,
  name: row.name,
  type: row.type,
  target: row.target,
  port: row.port,
  intervalS: row.interval_s,
  retryIntervalS: row.retry_interval_s,
  maxRetries: row.max_retries,
  timeoutS: row.timeout_s,
  acceptedStatus: row.accepted_status,
  active: row.active === 1,
  retries: row.retries,
  downAlertSentAt: row.down_alert_sent_at,
});

const toBeat = (row) => ({
  status: row.status,
  time: row.time,
  pingMs: row.ping_ms,
  msg: row.msg,
});

/**
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ now?: () => number }} [opts]
 */
export function createMonitorStore(db, { now = Date.now } = {}) {
  const statements = {
    list: db.prepare('SELECT * FROM monitors ORDER BY name COLLATE NOCASE, id'),
    get: db.prepare('SELECT * FROM monitors WHERE id = ?'),
    insert: db.prepare(`
      INSERT INTO monitors (name, type, target, port, interval_s, retry_interval_s, max_retries,
        timeout_s, accepted_status, created_at)
      VALUES (:name, :type, :target, :port, :intervalS, :retryIntervalS, :maxRetries, :timeoutS,
        :acceptedStatus, :createdAt)
    `),
    update: db.prepare(`
      UPDATE monitors SET name = :name, type = :type, target = :target, port = :port,
        interval_s = :intervalS, retry_interval_s = :retryIntervalS, max_retries = :maxRetries,
        timeout_s = :timeoutS, accepted_status = :acceptedStatus
      WHERE id = :id
    `),
    remove: db.prepare('DELETE FROM monitors WHERE id = ?'),
    setActive: db.prepare('UPDATE monitors SET active = ? WHERE id = ?'),
    setRetries: db.prepare('UPDATE monitors SET retries = ? WHERE id = ?'),
    setDownAlert: db.prepare('UPDATE monitors SET down_alert_sent_at = ? WHERE id = ?'),
    insertBeat: db.prepare(`
      INSERT INTO heartbeats (monitor_id, status, important, msg, ping_ms, time)
      VALUES (?, ?, ?, ?, ?, ?)
    `),
    lastBeat: db.prepare(
      'SELECT status, time, ping_ms, msg FROM heartbeats WHERE monitor_id = ? ORDER BY time DESC, id DESC LIMIT 1',
    ),
    recentBeats: db.prepare(
      'SELECT status, time, ping_ms, msg FROM heartbeats WHERE monitor_id = ? ORDER BY time DESC, id DESC LIMIT ?',
    ),
    events: db.prepare(
      'SELECT status, time, ping_ms, msg FROM heartbeats WHERE monitor_id = ? AND important = 1 ORDER BY time DESC, id DESC LIMIT ?',
    ),
    stats: db.prepare(`
      SELECT COUNT(*) AS total,
        SUM(CASE WHEN status = 'up' THEN 1 ELSE 0 END) AS up,
        AVG(CASE WHEN status = 'up' THEN ping_ms END) AS avg_ping
      FROM heartbeats WHERE monitor_id = ? AND time >= ?
    `),
    prune: db.prepare('DELETE FROM heartbeats WHERE time < ?'),
  };

  const params = (input) => ({
    name: input.name,
    type: input.type,
    target: input.target,
    port: input.port,
    intervalS: input.intervalS,
    retryIntervalS: input.retryIntervalS,
    maxRetries: input.maxRetries,
    timeoutS: input.timeoutS,
    acceptedStatus: input.acceptedStatus,
  });

  return {
    /** @returns {Monitor[]} */
    list: () => statements.list.all().map(toMonitor),

    /** @returns {Monitor | null} */
    get(id) {
      const row = statements.get.get(id);
      return row ? toMonitor(row) : null;
    },

    create(input) {
      const { lastInsertRowid } = statements.insert.run({ ...params(input), createdAt: now() });
      return this.get(Number(lastInsertRowid));
    },

    update(id, input) {
      statements.update.run({ ...params(input), id });
      return this.get(id);
    },

    remove: (id) => statements.remove.run(id).changes > 0,

    setActive: (id, active) => statements.setActive.run(active ? 1 : 0, id),

    /** @param {number | null} sentAt */
    setDownAlertSentAt: (id, sentAt) => statements.setDownAlert.run(sentAt, id),

    /**
     * Stores one check result together with the retry counter it left behind.
     * @param {number} id
     * @param {{ status: string, important: boolean, msg: string, pingMs: number | null, time: number, retries: number }} beat
     */
    recordBeat(id, beat) {
      db.exec('BEGIN');
      try {
        statements.insertBeat.run(
          id,
          beat.status,
          beat.important ? 1 : 0,
          beat.msg,
          beat.pingMs,
          beat.time,
        );
        statements.setRetries.run(beat.retries, id);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },

    lastBeat(id) {
      const row = statements.lastBeat.get(id);
      return row ? toBeat(row) : null;
    },

    /** Newest last, the order a heartbeat bar draws them in. */
    recentBeats: (id, limit) => statements.recentBeats.all(id, limit).map(toBeat).reverse(),

    /** Status changes, newest first. */
    events: (id, limit) => statements.events.all(id, limit).map(toBeat),

    /**
     * Uptime (0 to 1) and average response time of the up checks since `since`.
     * @returns {{ uptime: number | null, avgPingMs: number | null }}
     */
    stats(id, since) {
      const row = statements.stats.get(id, since);
      return {
        uptime: row.total > 0 ? row.up / row.total : null,
        avgPingMs: row.avg_ping === null ? null : Math.round(row.avg_ping),
      };
    },

    /** @param {number} before Epoch ms; older heartbeats are deleted. */
    pruneBeats: (before) => Number(statements.prune.run(before).changes),
  };
}
