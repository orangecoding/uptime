import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { connect, isIPv6 } from 'node:net';
import { describeError } from '../errors.js';
import { fromRoot } from '../paths.js';
import { statusAccepted } from './validate.js';

const { version } = JSON.parse(readFileSync(fromRoot('package.json'), 'utf8'));
const USER_AGENT = `uptime/${version}`;

/**
 * @typedef {{ ok: boolean, msg: string, pingMs: number | null }} CheckResult
 */

const elapsed = (started) => Math.round(performance.now() - started);
const timedOut = (timeoutS) => `Timeout after ${timeoutS}s`;

/**
 * GET the URL and compare the status code with the accepted ones. Redirects are followed, the
 * body is not read. The response time is the time to the response headers, as in Kuma.
 * @param {import('./store.js').Monitor} monitor
 * @param {typeof fetch} fetchFn
 * @returns {Promise<CheckResult>}
 */
export async function checkHttp(monitor, fetchFn = globalThis.fetch) {
  const started = performance.now();
  try {
    const res = await fetchFn(monitor.target, {
      redirect: 'follow',
      headers: { 'user-agent': USER_AGENT, accept: '*/*' },
      signal: AbortSignal.timeout(monitor.timeoutS * 1000),
    });
    const pingMs = elapsed(started);
    await res.body?.cancel().catch(() => {});
    if (statusAccepted(monitor.acceptedStatus, res.status)) {
      return { ok: true, msg: `${res.status} ${res.statusText}`.trim(), pingMs };
    }
    return {
      ok: false,
      msg: `Status code ${res.status} is not accepted (${monitor.acceptedStatus})`,
      pingMs,
    };
  } catch (err) {
    const msg = err?.name === 'TimeoutError' ? timedOut(monitor.timeoutS) : describeError(err);
    return { ok: false, msg: msg.replace(/^fetch failed: /, ''), pingMs: null };
  }
}

/**
 * Opens a TCP connection and closes it again right away.
 * @param {import('./store.js').Monitor} monitor
 * @returns {Promise<CheckResult>}
 */
export function checkTcp(monitor) {
  return new Promise((resolve) => {
    const started = performance.now();
    const socket = connect({ host: monitor.target, port: monitor.port });
    const finish = (result) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(result);
    };
    const timer = setTimeout(
      () => finish({ ok: false, msg: timedOut(monitor.timeoutS), pingMs: null }),
      monitor.timeoutS * 1000,
    );
    socket.once('connect', () =>
      finish({ ok: true, msg: `Port ${monitor.port} is open`, pingMs: elapsed(started) }),
    );
    socket.once('error', (err) => finish({ ok: false, msg: describeError(err), pingMs: null }));
  });
}

/**
 * The ping command of the system and its arguments: one echo request, numeric output.
 * macOS ping knows no IPv6 and takes the timeout as -t, Linux (iputils, busybox) as -W.
 * @param {string} host Validated by isHost(), so it never starts with "-".
 * @param {number} timeoutS
 * @param {NodeJS.Platform} platform
 * @returns {[string, string[]]}
 */
export function pingCommand(host, timeoutS, platform = process.platform) {
  if (platform === 'darwin') {
    return isIPv6(host)
      ? ['ping6', ['-c', '1', '-n', host]]
      : ['ping', ['-c', '1', '-n', '-t', String(timeoutS), host]];
  }
  return ['ping', ['-c', '1', '-n', '-W', String(timeoutS), host]];
}

/**
 * One ICMP echo request through the ping command (no shell, no extra dependency).
 * @param {import('./store.js').Monitor} monitor
 * @returns {Promise<CheckResult>}
 */
export function checkPing(monitor) {
  const [command, args] = pingCommand(monitor.target, monitor.timeoutS);
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { timeout: (monitor.timeoutS + 2) * 1000, env: { ...process.env, LC_ALL: 'C' } },
      (err, stdout, stderr) => {
        if (!err) {
          const time = /time[=<]([\d.]+)\s*ms/.exec(stdout);
          resolve({
            ok: true,
            msg: 'Reply received',
            pingMs: time ? Math.round(Number(time[1])) : null,
          });
          return;
        }
        if (err.code === 'ENOENT') {
          resolve({ ok: false, msg: `${command} command not found`, pingMs: null });
          return;
        }
        const reason = stderr.trim().split('\n').at(-1);
        resolve({
          ok: false,
          msg: err.killed || !reason ? `No reply within ${monitor.timeoutS}s` : reason,
          pingMs: null,
        });
      },
    );
  });
}

/**
 * Runs the check of the monitor's type. Never throws: a failure is a result.
 * @param {import('./store.js').Monitor} monitor
 * @param {{ fetch?: typeof fetch }} [deps]
 * @returns {Promise<CheckResult>}
 */
export function runCheck(monitor, { fetch = globalThis.fetch } = {}) {
  if (monitor.type === 'http') return checkHttp(monitor, fetch);
  if (monitor.type === 'tcp') return checkTcp(monitor);
  return checkPing(monitor);
}
