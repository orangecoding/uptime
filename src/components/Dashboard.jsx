import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { displayStatus } from '../format.js';
import Footer from './Footer.jsx';
import { Plus, Pulse, SignOut } from './icons.jsx';
import MonitorDetail from './MonitorDetail.jsx';
import MonitorForm from './MonitorForm.jsx';
import MonitorList from './MonitorList.jsx';
import { STATUS } from './StatusBadge.jsx';

const POLL_MS = 10_000;
// A new or changed monitor is checked right away; this picks up that first beat.
const FIRST_BEAT_MS = 1500;

function Summary({ monitors }) {
  const counts = { up: 0, down: 0, pending: 0, paused: 0 };
  for (const monitor of monitors) {
    const status = displayStatus(monitor);
    if (status in counts) counts[status] += 1;
  }
  return (
    <ul className="hidden items-center gap-4 text-xs text-dim md:flex">
      {Object.entries(counts).map(([status, count]) => (
        <li key={status} className="flex items-center gap-1.5">
          <span className={`size-2 rounded-full ${STATUS[status].dot}`} />
          <span className="font-mono text-fg tabular-nums">{count}</span>
          {STATUS[status].label.toLowerCase()}
        </li>
      ))}
    </ul>
  );
}

/**
 * @param {{ onSignedOut: (err?: Error) => void }} props
 */
export default function Dashboard({ onSignedOut }) {
  const [monitors, setMonitors] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  // null: no dialog, 'new', or the monitor being edited.
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');

  const handleError = useCallback(
    (err) => {
      if (err.status === 401 || err.code === 'IP_BANNED') onSignedOut(err);
      else setError(err.message);
    },
    [onSignedOut],
  );

  const load = useCallback(async () => {
    try {
      const { monitors: list } = await api.monitors();
      setMonitors(list);
      setError('');
    } catch (err) {
      handleError(err);
    }
  }, [handleError]);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, POLL_MS);
    const onVisible = () => {
      if (!document.hidden) load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  const afterChange = useCallback(() => {
    load();
    setTimeout(load, FIRST_BEAT_MS);
  }, [load]);

  const signOut = async () => {
    await api.logout().catch(() => {});
    onSignedOut();
  };

  const selected = monitors?.find((monitor) => monitor.id === selectedId) ?? monitors?.[0] ?? null;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 shrink-0 items-center gap-5 border-b border-line bg-panel px-4 sm:px-5">
        <div className="flex items-center gap-2.5">
          <span className="flex size-7 items-center justify-center rounded bg-accent/12 text-accent ring-1 ring-accent/35 ring-inset">
            <Pulse size={16} strokeWidth={2.4} />
          </span>
          <span className="text-base font-semibold tracking-tight">
            <span className="text-accent">up</span>time
          </span>
        </div>
        {monitors && <Summary monitors={monitors} />}
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setEditing('new')}
            className="inline-flex h-8 items-center gap-1.5 rounded bg-accent px-3 text-xs font-semibold text-ground transition-colors hover:bg-accent-hover"
          >
            <Plus size={14} strokeWidth={2.6} /> New monitor
          </button>
          <button
            type="button"
            onClick={signOut}
            className="inline-flex h-8 items-center gap-1.5 rounded px-2.5 text-xs font-medium text-dim transition-colors hover:bg-hover hover:text-fg"
          >
            <SignOut size={14} /> <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      {error && (
        <p role="alert" className="border-b border-down/30 bg-down/10 px-5 py-2 text-xs text-down">
          {error}
        </p>
      )}

      {monitors === null ? (
        <main className="flex-1" />
      ) : monitors.length === 0 ? (
        <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
          <span className="flex size-12 items-center justify-center rounded-lg bg-accent/12 text-accent ring-1 ring-accent/35 ring-inset">
            <Pulse size={24} />
          </span>
          <div>
            <h1 className="text-lg font-semibold">No monitors yet</h1>
            <p className="mt-1 text-sm text-muted">
              Add a URL, a TCP port or a host to ping, and it is checked right away.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setEditing('new')}
            className="inline-flex h-9 items-center gap-1.5 rounded bg-accent px-4 text-sm font-semibold text-ground hover:bg-accent-hover"
          >
            <Plus size={16} strokeWidth={2.6} /> New monitor
          </button>
        </main>
      ) : (
        <main className="grid flex-1 md:grid-cols-[20rem_1fr] lg:grid-cols-[22rem_1fr]">
          <aside className="border-b border-line bg-panel/60 md:border-r md:border-b-0">
            <MonitorList monitors={monitors} selectedId={selected?.id} onSelect={setSelectedId} />
          </aside>
          <section className="min-w-0">
            {selected && (
              <MonitorDetail
                key={selected.id}
                monitor={selected}
                onEdit={() => setEditing(selected)}
                onChanged={afterChange}
                onError={handleError}
              />
            )}
          </section>
        </main>
      )}

      <Footer />

      {editing && (
        <MonitorForm
          monitor={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setEditing(null);
            setSelectedId(saved.id);
            afterChange();
          }}
        />
      )}
    </div>
  );
}
