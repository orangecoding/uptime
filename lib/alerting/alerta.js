import { describeError } from '../errors.js';
import logger from '../logger.js';

const REQUEST_TIMEOUT_MS = 10_000;
// alerta's limit for `message`.
const MAX_MESSAGE = 4096;

/** @param {import('../monitors/store.js').Monitor} monitor */
export function describeTarget(monitor) {
  if (monitor.type === 'tcp') return `${monitor.target}:${monitor.port}`;
  if (monitor.type === 'ping') return `ping ${monitor.target}`;
  return monitor.target;
}

/** @param {number} ms */
export function formatDuration(ms) {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return `${Math.max(1, Math.round(ms / 1000))} s`;
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

/**
 * Pushes through alerta (`POST /api/push`). The key belongs to one alerta endpoint, which decides
 * where a push goes, so the push names neither endpoints nor a topic. Every push of a monitor
 * carries the same tag, so on the phone "up again" replaces the "down" before it.
 *
 * @param {{ url: string, key: string } | null} settings
 * @param {{ fetch?: typeof fetch, log?: import('pino').Logger }} [deps]
 * @returns {{ monitorDown: Function, monitorUp: Function } | null} null without ALERTA_URL.
 */
export function createAlerta(settings, { fetch = globalThis.fetch, log = logger } = {}) {
  if (!settings) return null;

  /**
   * @returns {Promise<boolean>} Whether alerta has the push. Only then is it not sent again.
   */
  async function send(push) {
    let res;
    try {
      res = await fetch(`${settings.url}/api/push`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${settings.key}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(push),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      log.error(
        `alerta push '${push.title}' failed, retrying with the next check: ${describeError(err)}`,
      );
      return false;
    }

    if (res.status === 201) {
      await res.body?.cancel().catch(() => {});
      log.info(`alerta push sent: ${push.title}`);
      return true;
    }

    const body = await res.json().catch(() => null);
    const reason = body?.error?.message ?? res.statusText;
    // alerta stored the push and reached some targets. Sending it again would repeat it there.
    if (res.status === 502 && body?.error?.code === 'DELIVERY_FAILED') {
      log.warn(`alerta stored push '${push.title}' but could not deliver it everywhere: ${reason}`);
      return true;
    }
    log.error(
      `alerta rejected push '${push.title}', retrying with the next check: ${res.status} ${reason}`,
    );
    return false;
  }

  const tag = (monitor) => `uptime-monitor-${monitor.id}`;

  return {
    /**
     * @param {import('../monitors/store.js').Monitor} monitor
     * @param {string} reason The message of the failed check.
     */
    monitorDown: (monitor, reason) =>
      send({
        title: `${monitor.name} is down`,
        message: `${describeTarget(monitor)}\n${reason}`.slice(0, MAX_MESSAGE),
        priority: 'time-sensitive',
        tag: tag(monitor),
      }),

    /**
     * @param {import('../monitors/store.js').Monitor} monitor
     * @param {number} downSince When the down alert went out (epoch ms).
     * @param {number} now
     */
    monitorUp: (monitor, downSince, now) =>
      send({
        title: `${monitor.name} is up again`,
        message: `${describeTarget(monitor)}\nDown for about ${formatDuration(now - downSince)}.`,
        priority: 'active',
        tag: tag(monitor),
      }),
  };
}
