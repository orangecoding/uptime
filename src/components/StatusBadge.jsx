export const STATUS = {
  up: { label: 'Up', dot: 'bg-up', badge: 'bg-up/12 text-up ring-up/30' },
  down: { label: 'Down', dot: 'bg-down', badge: 'bg-down/12 text-down ring-down/30' },
  pending: {
    label: 'Pending',
    dot: 'bg-pending',
    badge: 'bg-pending/12 text-pending ring-pending/30',
  },
  paused: { label: 'Paused', dot: 'bg-muted', badge: 'bg-white/5 text-dim ring-white/10' },
  waiting: { label: 'Waiting', dot: 'bg-muted', badge: 'bg-white/5 text-dim ring-white/10' },
};

/** @param {{ status: keyof STATUS }} props */
export default function StatusBadge({ status }) {
  const { label, badge, dot } = STATUS[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${badge}`}
    >
      <span className={`size-1.5 rounded-full ${dot}`} />
      {label}
    </span>
  );
}

/** @param {{ status: keyof STATUS }} props */
export function StatusDot({ status }) {
  const { dot } = STATUS[status];
  return (
    <span className="relative flex size-2.5 shrink-0">
      {status === 'down' && (
        <span className="absolute inset-0 animate-ping rounded-full bg-down opacity-60 motion-reduce:hidden" />
      )}
      <span className={`relative size-2.5 rounded-full ${dot}`} />
    </span>
  );
}
