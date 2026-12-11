import { useEffect, useState } from 'react';
import { api } from '../api.js';
import {
  describeTarget,
  displayStatus,
  formatAgo,
  formatInterval,
  formatMs,
  formatTime,
  formatUptime,
} from '../format.js';
import HeartbeatBar from './HeartbeatBar.jsx';
import { Pause, Pencil, Play, Trash } from './icons.jsx';
import StatusBadge from './StatusBadge.jsx';

const TYPE_LABEL = { http: 'HTTP(S)', tcp: 'TCP port', ping: 'Ping' };
const CONFIRM_MS = 4000;

const button =
  'inline-flex h-8 items-center gap-1.5 rounded border border-line-strong px-3 text-xs font-medium text-dim transition-colors hover:bg-hover hover:text-fg disabled:opacity-50';

function useNow(intervalMs) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/** Green from 99%, amber from 95%, red below. */
function uptimeTone(uptime) {
  if (uptime === null) return 'text-fg';
  if (uptime >= 0.99) return 'text-up';
  return uptime >= 0.95 ? 'text-pending' : 'text-down';
}

function Stat({ label, value, tone = 'text-fg' }) {
  return (
    <div className="rounded-lg border border-line bg-panel px-4 py-3">
      <dt className="text-[0.6875rem] font-medium tracking-wide text-muted uppercase">{label}</dt>
      <dd className={`mt-1 font-mono text-lg tabular-nums ${tone}`}>{value}</dd>
    </div>
  );
}

/**
 * @param {{
 *   monitor: object,
 *   onEdit: () => void,
 *   onChanged: () => void,
 *   onError: (err: Error) => void,
 * }} props
 */
export default function MonitorDetail({ monitor, onEdit, onChanged, onError }) {
  const now = useNow(1000);
  const [events, setEvents] = useState([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const status = displayStatus(monitor);
  const last = monitor.beats.at(-1);

  // Reload the status changes whenever a new check came in.
  const lastTime = last?.time;
  useEffect(() => {
    if (lastTime === undefined) {
      setEvents([]);
      return;
    }
    let cancelled = false;
    api
      .events(monitor.id)
      .then(({ events }) => !cancelled && setEvents(events))
      .catch((err) => !cancelled && onError(err));
    return () => {
      cancelled = true;
    };
  }, [monitor.id, lastTime, onError]);

  useEffect(() => {
    if (!confirmDelete) return;
    const timer = setTimeout(() => setConfirmDelete(false), CONFIRM_MS);
    return () => clearTimeout(timer);
  }, [confirmDelete]);

  const run = async (action) => {
    setBusy(true);
    try {
      await action();
      onChanged();
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  };

  const remove = () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    run(() => api.deleteMonitor(monitor.id));
  };

  const settings = [
    ['Type', TYPE_LABEL[monitor.type]],
    ['Check interval', formatInterval(monitor.intervalS)],
    ['Retries', monitor.maxRetries === 0 ? 'none' : monitor.maxRetries],
    ['Retry interval', formatInterval(monitor.retryIntervalS)],
    ['Timeout', formatInterval(monitor.timeoutS)],
    ...(monitor.type === 'http' ? [['Accepted codes', monitor.acceptedStatus]] : []),
  ];

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-5 sm:p-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="truncate text-2xl font-semibold tracking-tight">{monitor.name}</h1>
            <StatusBadge status={status} />
          </div>
          {monitor.type === 'http' ? (
            <a
              href={monitor.target}
              target="_blank"
              rel="noreferrer noopener"
              className="mt-1 block truncate font-mono text-sm text-accent hover:text-accent-hover"
            >
              {monitor.target}
            </a>
          ) : (
            <p className="mt-1 truncate font-mono text-sm text-dim">{describeTarget(monitor)}</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {monitor.active ? (
            <button
              type="button"
              className={button}
              disabled={busy}
              onClick={() => run(() => api.pauseMonitor(monitor.id))}
            >
              <Pause size={14} /> Pause
            </button>
          ) : (
            <button
              type="button"
              className={button}
              disabled={busy}
              onClick={() => run(() => api.resumeMonitor(monitor.id))}
            >
              <Play size={14} /> Resume
            </button>
          )}
          <button type="button" className={button} disabled={busy} onClick={onEdit}>
            <Pencil size={14} /> Edit
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={remove}
            className={`${button} ${confirmDelete ? 'border-down/50 bg-down/15 text-down hover:bg-down/25 hover:text-down' : ''}`}
          >
            <Trash size={14} /> {confirmDelete ? 'Click again to delete' : 'Delete'}
          </button>
        </div>
      </header>

      <section className="rounded-lg border border-line bg-panel p-4 sm:p-5">
        <HeartbeatBar beats={monitor.beats} slots={60} size="lg" />
        <p className="mt-3 flex flex-wrap justify-between gap-2 text-xs text-muted">
          <span>
            {last ? `Last check ${formatAgo(last.time, now)}: ${last.msg}` : 'No check yet'}
          </span>
          <span>
            {monitor.active
              ? `Every ${formatInterval(monitor.intervalS)}${
                  monitor.retries > 0 && status === 'pending'
                    ? `, retry ${monitor.retries}/${monitor.maxRetries} every ${formatInterval(monitor.retryIntervalS)}`
                    : ''
                }`
              : 'Paused'}
          </span>
        </p>
      </section>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Response" value={formatMs(last?.pingMs ?? null)} />
        <Stat label="Avg. response (24h)" value={formatMs(monitor.avgPingMs24h)} />
        <Stat
          label="Uptime (24h)"
          value={formatUptime(monitor.uptime24h)}
          tone={uptimeTone(monitor.uptime24h)}
        />
        <Stat
          label="Retries used"
          value={`${Math.min(monitor.retries, monitor.maxRetries)}/${monitor.maxRetries}`}
        />
      </dl>

      <div className="grid gap-5 lg:grid-cols-[1fr_18rem]">
        <section className="rounded-lg border border-line bg-panel">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Status changes</h2>
          {events.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted">Nothing yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {events.map((event) => (
                <li key={event.time} className="flex flex-col gap-1.5 px-4 py-3 text-sm">
                  <span className="flex items-center justify-between gap-3">
                    <StatusBadge status={event.status} />
                    <time
                      className="font-mono text-xs text-muted tabular-nums"
                      dateTime={new Date(event.time).toISOString()}
                    >
                      {formatTime(event.time)}
                    </time>
                  </span>
                  <span className="break-words text-dim">{event.msg}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-lg border border-line bg-panel">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Settings</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 px-4 py-3 text-sm">
            {settings.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted">{label}</dt>
                <dd className="text-right font-mono text-dim">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </div>
  );
}
