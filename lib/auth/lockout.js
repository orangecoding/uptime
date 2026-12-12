import { isIPv4, isIPv6 } from 'node:net';

export const MAX_FAILED_LOGINS = 3;
export const BAN_MS = 48 * 60 * 60 * 1000;

/**
 * Expands an IPv6 address to its eight hextets, e.g. `2001:db8::1` to
 * `['2001', 'db8', '0', '0', '0', '0', '0', '1']`. A trailing IPv4 part counts as two.
 * @param {string} ip
 */
function hextets(ip) {
  const [head, tail] = ip.split('%')[0].split('::');
  const split = (part) => {
    if (!part) return [];
    const groups = part.split(':');
    const last = groups.at(-1);
    if (isIPv4(last)) {
      const [a, b, c, d] = last.split('.').map(Number);
      groups.splice(-1, 1, ((a << 8) | b).toString(16), ((c << 8) | d).toString(16));
    }
    return groups;
  };
  const front = split(head);
  const back = split(tail);
  const zeros = tail === undefined ? [] : Array(8 - front.length - back.length).fill('0');
  return [...front, ...zeros, ...back].map((group) => Number.parseInt(group, 16).toString(16));
}

/**
 * The unit that gets banned. An IPv4 address as it is; IPv6 by its /64, since every home
 * connection gets a whole /64 and could otherwise pick a fresh address for each guess.
 * @param {string} ip
 */
export function clientKey(ip) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1];
  if (!isIPv6(ip)) return ip;
  return `${hextets(ip).slice(0, 4).join(':')}::/64`;
}

// One statement, so Postgres counts parallel attempts of a client one after the other. A count
// starts over once a ban has run out or the last failure is 48 h old. An attempt during a ban
// (one that slipped past the ban check in parallel) counts on and keeps the ban as it is.
const REGISTER_ATTEMPT = `
  INSERT INTO login_failures AS f (client, failures, last_failed_at, banned_until)
  VALUES ($1, 1, $2::bigint, CASE WHEN 1 >= $4::integer THEN $2::bigint + $3::bigint END)
  ON CONFLICT (client) DO UPDATE SET
    failures = CASE
      WHEN f.banned_until > $2 OR (f.banned_until IS NULL AND f.last_failed_at > $2 - $3)
        THEN f.failures + 1
      ELSE 1
    END,
    last_failed_at = $2,
    banned_until = CASE
      WHEN f.banned_until > $2 THEN f.banned_until
      WHEN f.banned_until IS NULL AND f.last_failed_at > $2 - $3 AND f.failures + 1 >= $4
        THEN $2 + $3
    END
  RETURNING failures, banned_until
`;

/**
 * Failed sign-ins and bans, kept in Postgres so a restart lifts nothing. Three failures, each
 * within 48 h of the one before, ban the client for 48 h. A successful sign-in clears the count.
 *
 * @param {import('../db.js').Database} db
 * @param {{ now?: () => number }} [opts]
 */
export function createLockout(db, { now = Date.now } = {}) {
  return {
    /**
     * @param {string} client A key from clientKey().
     * @returns {Promise<number | null>} Epoch ms when the ban ends, or null when not banned.
     */
    async bannedUntil(client) {
      const [row] = await db.query(
        'SELECT banned_until FROM login_failures WHERE client = $1 AND banned_until > $2',
        [client, now()],
      );
      return row?.banned_until ?? null;
    },

    /**
     * Counts a sign-in attempt as a failure, before the password is checked. The login route
     * clears the count when the password was right. Counting first is what keeps parallel
     * requests from getting more than three guesses in: each one gets its own count back.
     * @param {string} client
     * @returns {Promise<{ failures: number, bannedUntil: number | null }>} More than
     *   MAX_FAILED_LOGINS failures means the client was already banned before this attempt.
     */
    async registerAttempt(client) {
      const [row] = await db.query(REGISTER_ATTEMPT, [client, now(), BAN_MS, MAX_FAILED_LOGINS]);
      return { failures: row.failures, bannedUntil: row.banned_until };
    },

    /**
     * @param {string} client
     * @returns {Promise<boolean>} Whether there was anything to clear.
     */
    async clear(client) {
      const rows = await db.query('DELETE FROM login_failures WHERE client = $1 RETURNING 1', [
        client,
      ]);
      return rows.length > 0;
    },

    /** @returns {Promise<number>} How many clients were cleared. */
    async clearAll() {
      return (await db.query('DELETE FROM login_failures RETURNING 1')).length;
    },

    async purgeExpired() {
      const time = now();
      await db.query(
        'DELETE FROM login_failures WHERE (banned_until IS NULL OR banned_until <= $1) AND last_failed_at <= $2',
        [time, time - BAN_MS],
      );
    },
  };
}
