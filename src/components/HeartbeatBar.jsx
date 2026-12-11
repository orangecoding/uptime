import { formatMs, formatTime } from '../format.js';
import { STATUS } from './StatusBadge.jsx';

const HEIGHTS = { sm: 'h-3', lg: 'h-9' };

/**
 * The last checks as a row of pills, newest on the right, padded with empty ones on the left
 * while there are fewer than `slots`.
 *
 * @param {{ beats: { status: string, time: number, pingMs: number | null, msg: string }[], slots: number, size?: 'sm' | 'lg' }} props
 */
export default function HeartbeatBar({ beats, slots, size = 'sm' }) {
  const shown = beats.slice(-slots);
  const empty = Math.max(0, slots - shown.length);
  const height = HEIGHTS[size];
  const down = shown.filter((beat) => beat.status !== 'up').length;

  return (
    <div
      className={`flex w-full items-stretch ${size === 'lg' ? 'gap-1' : 'gap-[3px]'}`}
      role="img"
      aria-label={`Last ${shown.length} checks, ${down} of them failed`}
    >
      {Array.from({ length: empty }, (_, slot) => `empty-${slot}`).map((key) => (
        <span key={key} className={`min-w-0 flex-1 rounded-full bg-white/5 ${height}`} />
      ))}
      {shown.map((beat) => (
        <span
          key={beat.time}
          title={`${formatTime(beat.time)} · ${STATUS[beat.status].label} · ${formatMs(beat.pingMs)}\n${beat.msg}`}
          className={`min-w-0 flex-1 rounded-full transition-transform hover:scale-y-110 ${height} ${STATUS[beat.status].dot}`}
        />
      ))}
    </div>
  );
}
