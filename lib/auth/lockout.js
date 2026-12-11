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

/**
 * Failed sign-ins and bans, kept in SQLite so a restart lifts nothing. Three failures, each
 * within 48 h of the one before, ban the client for 48 h. A successful sign-in clears the count.
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ now?: () => number }} [opts]
 */
export function createLockout(db, { now = Date.now } = {}) {
  const select = db.prepare(
    'SELECT failures, last_failed_at, banned_until FROM login_failures WHERE client = ?',
  );
  const upsert = db.prepare(`
    INSERT INTO login_failures (client, failures, last_failed_at, banned_until)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (client) DO UPDATE SET
      failures = excluded.failures,
      last_failed_at = excluded.last_failed_at,
      banned_until = excluded.banned_until
  `);
  const remove = db.prepare('DELETE FROM login_failures WHERE client = ?');
  const removeAll = db.prepare('DELETE FROM login_failures');
  const purge = db.prepare(
    'DELETE FROM login_failures WHERE (banned_until IS NULL OR banned_until <= ?) AND last_failed_at <= ?',
  );

  return {
    /**
     * @param {string} client A key from clientKey().
     * @returns {number | null} Epoch ms when the ban ends, or null when not banned.
     */
    bannedUntil(client) {
      const row = select.get(client);
      return row?.banned_until && row.banned_until > now() ? row.banned_until : null;
    },

    /**
     * @param {string} client
     * @returns {{ failures: number, bannedUntil: number | null }}
     */
    registerFailure(client) {
      const time = now();
      const row = select.get(client);
      // A count starts over once a ban has run out or the last failure is 48 h old.
      const counts = row && !row.banned_until && time - row.last_failed_at < BAN_MS;
      const failures = counts ? row.failures + 1 : 1;
      const bannedUntil = failures >= MAX_FAILED_LOGINS ? time + BAN_MS : null;
      upsert.run(client, failures, time, bannedUntil);
      return { failures, bannedUntil };
    },

    /** @param {string} client */
    clear(client) {
      return remove.run(client).changes > 0;
    },

    clearAll() {
      return Number(removeAll.run().changes);
    },

    purgeExpired() {
      const time = now();
      purge.run(time, time - BAN_MS);
    },
  };
}
