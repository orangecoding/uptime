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
  active: row.active,
  retries: row.retries,
  downAlertSentAt: row.down_alert_sent_at,
});

const toMonitorOrNull = ([row]) => (row ? toMonitor(row) : null);

const toBeat = (row) => ({
  status: row.status,
  time: row.time,
  pingMs: row.ping_ms,
  msg: row.msg,
});

const BEAT_COLUMNS = 'status, time, ping_ms, msg';

/**
 * @param {import('../db.js').Database} db
 * @param {{ now?: () => number }} [opts]
 */
export function createMonitorStore(db, { now = Date.now } = {}) {
  const values = (input) => [
    input.name,
    input.type,
    input.target,
    input.port,
    input.intervalS,
    input.retryIntervalS,
    input.maxRetries,
    input.timeoutS,
    input.acceptedStatus,
  ];

  return {
    /** @returns {Promise<Monitor[]>} */
    list: async () =>
      (await db.query('SELECT * FROM monitors ORDER BY lower(name), id')).map(toMonitor),

    /** @returns {Promise<Monitor | null>} */
    get: async (id) =>
      toMonitorOrNull(await db.query('SELECT * FROM monitors WHERE id = $1', [id])),

    /** @returns {Promise<Monitor>} */
    create: async (input) =>
      toMonitor(
        (
          await db.query(
            `INSERT INTO monitors (name, type, target, port, interval_s, retry_interval_s,
              max_retries, timeout_s, accepted_status, created_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            RETURNING *`,
            [...values(input), now()],
          )
        )[0],
      ),

    /** @returns {Promise<Monitor | null>} null if there is no such monitor. */
    update: async (id, input) =>
      toMonitorOrNull(
        await db.query(
          `UPDATE monitors SET name = $1, type = $2, target = $3, port = $4, interval_s = $5,
            retry_interval_s = $6, max_retries = $7, timeout_s = $8, accepted_status = $9
          WHERE id = $10
          RETURNING *`,
          [...values(input), id],
        ),
      ),

    /** @returns {Promise<Monitor | null>} The deleted monitor, null if there was none. */
    remove: async (id) =>
      toMonitorOrNull(await db.query('DELETE FROM monitors WHERE id = $1 RETURNING *', [id])),

    /** @returns {Promise<Monitor | null>} */
    setActive: async (id, active) =>
      toMonitorOrNull(
        await db.query('UPDATE monitors SET active = $1 WHERE id = $2 RETURNING *', [active, id]),
      ),

    /** @param {number | null} sentAt */
    async setDownAlertSentAt(id, sentAt) {
      await db.query('UPDATE monitors SET down_alert_sent_at = $1 WHERE id = $2', [sentAt, id]);
    },

    /**
     * Stores one check result together with the retry counter it left behind, in one statement
     * and so in one transaction.
     * @param {number} id
     * @param {{ status: string, important: boolean, msg: string, pingMs: number | null, time: number, retries: number }} beat
     */
    async recordBeat(id, beat) {
      await db.query(
        `WITH beat AS (
          INSERT INTO heartbeats (monitor_id, status, important, msg, ping_ms, time)
          VALUES ($1, $2, $3, $4, $5, $6)
        )
        UPDATE monitors SET retries = $7 WHERE id = $1`,
        [id, beat.status, beat.important, beat.msg, beat.pingMs, beat.time, beat.retries],
      );
    },

    async lastBeat(id) {
      const [row] = await db.query(
        `SELECT ${BEAT_COLUMNS} FROM heartbeats WHERE monitor_id = $1
        ORDER BY time DESC, id DESC LIMIT 1`,
        [id],
      );
      return row ? toBeat(row) : null;
    },

    /** Newest last, the order a heartbeat bar draws them in. */
    recentBeats: async (id, limit) =>
      (
        await db.query(
          `SELECT ${BEAT_COLUMNS} FROM heartbeats WHERE monitor_id = $1
          ORDER BY time DESC, id DESC LIMIT $2`,
          [id, limit],
        )
      )
        .map(toBeat)
        .reverse(),

    /** Status changes, newest first. */
    events: async (id, limit) =>
      (
        await db.query(
          `SELECT ${BEAT_COLUMNS} FROM heartbeats WHERE monitor_id = $1 AND important
          ORDER BY time DESC, id DESC LIMIT $2`,
          [id, limit],
        )
      ).map(toBeat),

    /**
     * Uptime (0 to 1) and average response time of the up checks since `since`.
     * @returns {Promise<{ uptime: number | null, avgPingMs: number | null }>}
     */
    async stats(id, since) {
      const [row] = await db.query(
        `SELECT COUNT(*) AS total,
          COUNT(*) FILTER (WHERE status = 'up') AS up,
          AVG(ping_ms) FILTER (WHERE status = 'up') AS avg_ping
        FROM heartbeats WHERE monitor_id = $1 AND time >= $2`,
        [id, since],
      );
      return {
        uptime: row.total > 0 ? row.up / row.total : null,
        avgPingMs: row.avg_ping === null ? null : Math.round(row.avg_ping),
      };
    },

    /** @param {number} before Epoch ms; older heartbeats are deleted. */
    async pruneBeats(before) {
      await db.query('DELETE FROM heartbeats WHERE time < $1', [before]);
    },
  };
}
