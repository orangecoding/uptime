import logger from '../logger.js';
import { runCheck } from './checks.js';
import { alertFor, isImportant, nextDelayS, nextStatus } from './status.js';

/**
 * Checks every active monitor in its own loop: check, store the beat, alert if needed, wait for
 * the interval (or the retry interval while pending), repeat. Each loop runs one check at a time.
 *
 * @param {object} deps
 * @param {ReturnType<typeof import('./store.js').createMonitorStore>} deps.store
 * @param {ReturnType<typeof import('../alerting/alerta.js').createAlerta>} deps.alerta
 * @param {(monitor: import('./store.js').Monitor) => Promise<import('./checks.js').CheckResult>} [deps.check]
 * @param {import('pino').Logger} [deps.log]
 * @param {() => number} [deps.now]
 */
export function createMonitorRunner({
  store,
  alerta,
  check = runCheck,
  log = logger,
  now = Date.now,
}) {
  /** @type {Map<number, { stopped: boolean, timer: NodeJS.Timeout | null, inflight: Promise<void> }>} */
  const runs = new Map();

  function logBeat(monitor, previous, status, result, retries) {
    const name = `Monitor '${monitor.name}'`;
    if (status === 'pending') {
      log.warn(`${name} check failed, retry ${retries}/${monitor.maxRetries}: ${result.msg}`);
    } else if (status === 'down' && previous !== 'down') {
      // The only error a check logs: retries are used up, the monitor counts as down.
      log.error(`${name} is down: ${result.msg}`);
    } else if (status === 'up' && previous === 'down') {
      log.info(`${name} is up again`);
    } else {
      log.debug(`${name} is ${status}: ${result.msg}`);
    }
  }

  async function notify(monitor, status, result, time) {
    if (!alerta) return;
    const action = alertFor(status, monitor.downAlertSentAt !== null);
    if (action === 'down' && (await alerta.monitorDown(monitor, result.msg))) {
      await store.setDownAlertSentAt(monitor.id, time);
    } else if (
      action === 'up' &&
      (await alerta.monitorUp(monitor, monitor.downAlertSentAt, time))
    ) {
      await store.setDownAlertSentAt(monitor.id, null);
    }
  }

  /**
   * One check of one monitor, stored and alerted on.
   * @param {number} id
   * @param {{ stopped: boolean } | null} run The loop asking, or null for a one-off check.
   * @returns {Promise<{ status: string, delayS: number } | null>} null if nothing was checked.
   */
  async function beat(id, run = null) {
    const monitor = await store.get(id);
    if (!monitor?.active) return null;

    const result = await check(monitor);
    // Edited, paused or deleted while the check ran: the result belongs to the old settings.
    if (run?.stopped) return null;

    const time = now();
    const previous = (await store.lastBeat(id))?.status;
    const { status, retries } = nextStatus({
      ok: result.ok,
      retries: monitor.retries,
      maxRetries: monitor.maxRetries,
    });
    await store.recordBeat(id, {
      status,
      important: isImportant(previous, status),
      msg: result.msg,
      pingMs: result.pingMs,
      time,
      retries,
    });
    logBeat(monitor, previous, status, result, retries);
    await notify(monitor, status, result, time);
    return { status, delayS: nextDelayS(status, monitor) };
  }

  async function tick(id, run) {
    let delayS;
    try {
      const outcome = await beat(id, run);
      if (!outcome) return;
      delayS = outcome.delayS;
    } catch (err) {
      // Mostly the database being away for a moment. No beat was stored, the monitor keeps its
      // status, so this is no error. The loop must go on either way, it is not watched.
      delayS = await store.get(id).then(
        (monitor) => monitor?.intervalS ?? 60,
        () => 60,
      );
      log.warn({ err }, `Monitor ${id} could not be checked, trying again in ${delayS} s`);
    }
    if (run.stopped) return;
    run.timer = setTimeout(() => {
      run.timer = null;
      run.inflight = tick(id, run);
    }, delayS * 1000);
  }

  function stop(id) {
    const run = runs.get(id);
    if (!run) return;
    run.stopped = true;
    clearTimeout(run.timer);
    runs.delete(id);
  }

  /**
   * (Re)starts the loop of a monitor with its current settings, checking right away. A check
   * still running in the old loop finishes first, so two checks never overlap.
   * @param {number} id
   */
  function start(id) {
    const previous = runs.get(id);
    stop(id);
    const run = { stopped: false, timer: null, inflight: Promise.resolve() };
    runs.set(id, run);
    run.inflight = (previous?.inflight ?? Promise.resolve()).then(() => tick(id, run));
  }

  return {
    beat,
    start,
    stop,
    async startAll() {
      const active = (await store.list()).filter((monitor) => monitor.active);
      for (const monitor of active) start(monitor.id);
      return active.length;
    },
    stopAll() {
      for (const id of [...runs.keys()]) stop(id);
    },
  };
}
