/** @param {number} time Epoch ms. */
export function formatTime(time) {
  return new Date(time).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

/**
 * @param {number} time Epoch ms.
 * @param {number} now
 */
export function formatAgo(time, now) {
  const seconds = Math.max(0, Math.round((now - time) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

/** @param {number} seconds */
export function formatInterval(seconds) {
  if (seconds % 3600 === 0) return `${seconds / 3600} h`;
  if (seconds % 60 === 0 && seconds >= 120) return `${seconds / 60} min`;
  return `${seconds} s`;
}

/** @param {number | null} fraction 0 to 1. */
export function formatUptime(fraction) {
  if (fraction === null || fraction === undefined) return '–';
  const percent = fraction * 100;
  return `${percent === 100 ? '100' : percent.toFixed(percent >= 99 ? 2 : 1)}%`;
}

/** @param {number | null} ms */
export function formatMs(ms) {
  return ms === null || ms === undefined ? '–' : `${ms} ms`;
}

/** @param {{ type: string, target: string, port: number | null }} monitor */
export function describeTarget(monitor) {
  return monitor.type === 'tcp' ? `${monitor.target}:${monitor.port}` : monitor.target;
}

/**
 * What the UI shows: paused wins over the last check, a new monitor waits for its first one.
 * @returns {'up' | 'down' | 'pending' | 'paused' | 'waiting'}
 */
export function displayStatus(monitor) {
  if (!monitor.active) return 'paused';
  return monitor.status ?? 'waiting';
}
