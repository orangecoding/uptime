// The retry rules of Uptime Kuma (server/model/monitor.js), kept free of I/O so they can be tested
// on their own.

/**
 * Status after one check.
 *
 * - The check passed: `up`, and the retry counter starts over.
 * - It failed with retries left: `pending`, one retry used. The next check runs after the retry
 *   interval instead of the normal one.
 * - It failed with no retries left: `down`. The counter keeps counting while down, as in Kuma,
 *   so the monitor goes straight back to `down` (no `pending`) when a restart finds it down.
 *
 * @param {{ ok: boolean, retries: number, maxRetries: number }} input
 * @returns {{ status: 'up' | 'down' | 'pending', retries: number }}
 */
export function nextStatus({ ok, retries, maxRetries }) {
  if (ok) return { status: 'up', retries: 0 };
  if (maxRetries > 0 && retries < maxRetries) return { status: 'pending', retries: retries + 1 };
  return { status: 'down', retries: retries + 1 };
}

/**
 * Kuma's "important" beat: the first one, and every change between up and down. `pending` is
 * only the way there, so up -> pending and pending -> up are not events.
 * @param {'up' | 'down' | 'pending' | undefined} previous
 * @param {'up' | 'down' | 'pending'} current
 */
export function isImportant(previous, current) {
  if (!previous) return true;
  return (
    (previous === 'up' && current === 'down') ||
    (previous === 'pending' && current === 'down') ||
    (previous === 'down' && current === 'up')
  );
}

/**
 * Seconds until the next check.
 * @param {'up' | 'down' | 'pending'} status
 * @param {{ intervalS: number, retryIntervalS: number }} monitor
 */
export function nextDelayS(status, monitor) {
  return status === 'pending' ? monitor.retryIntervalS : monitor.intervalS;
}

/**
 * Which alert a beat calls for. A monitor that goes down is reported once. Nothing more follows
 * while it stays down, and the one alert after that says it is up again. An `up` with no open
 * down alert (the first check, a pending that recovered) reports nothing.
 *
 * @param {'up' | 'down' | 'pending'} status
 * @param {boolean} downAlertOpen alerta was told the monitor is down and not yet that it is up.
 * @returns {'down' | 'up' | null}
 */
export function alertFor(status, downAlertOpen) {
  if (status === 'down' && !downAlertOpen) return 'down';
  if (status === 'up' && downAlertOpen) return 'up';
  return null;
}
