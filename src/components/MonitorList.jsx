import { describeTarget, displayStatus, formatUptime } from '../format.js';
import HeartbeatBar from './HeartbeatBar.jsx';
import { StatusDot } from './StatusBadge.jsx';

const UPTIME_TONE = { up: 'text-up', down: 'text-down', pending: 'text-pending' };

/**
 * @param {{ monitors: object[], selectedId: number | null, onSelect: (id: number) => void }} props
 */
export default function MonitorList({ monitors, selectedId, onSelect }) {
  return (
    <ul className="flex flex-col gap-1 p-2">
      {monitors.map((monitor) => {
        const status = displayStatus(monitor);
        const selected = monitor.id === selectedId;
        return (
          <li key={monitor.id}>
            <button
              type="button"
              onClick={() => onSelect(monitor.id)}
              aria-current={selected ? 'true' : undefined}
              className={`flex w-full flex-col gap-2 rounded-md px-3 py-2.5 text-left transition-colors ${
                selected ? 'bg-hover ring-1 ring-line-strong ring-inset' : 'hover:bg-raised'
              } ${monitor.active ? '' : 'opacity-60'}`}
            >
              <span className="flex items-center gap-2.5">
                <StatusDot status={status} />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{monitor.name}</span>
                <span
                  className={`font-mono text-xs tabular-nums ${UPTIME_TONE[status] ?? 'text-muted'}`}
                >
                  {formatUptime(monitor.uptime24h)}
                </span>
              </span>
              <span className="truncate pl-5 font-mono text-[0.6875rem] text-muted">
                {describeTarget(monitor)}
              </span>
              <span className="pl-5">
                <HeartbeatBar beats={monitor.beats} slots={24} />
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
