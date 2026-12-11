import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import HeartbeatBar from './HeartbeatBar.jsx';

const beat = (status, time) => ({ status, time, pingMs: 10, msg: 'ok' });

describe('HeartbeatBar', () => {
  it('pads to the number of slots and keeps the newest checks', () => {
    const beats = [beat('up', 1), beat('down', 2), beat('pending', 3)];
    const { container } = render(<HeartbeatBar beats={beats} slots={5} />);
    const pills = container.querySelectorAll('span');
    expect(pills).toHaveLength(5);
    expect(pills[4]).toHaveClass('bg-pending');
    expect(pills[3]).toHaveClass('bg-down');
    expect(screen.getByRole('img')).toHaveAccessibleName('Last 3 checks, 2 of them failed');

    const { container: cut } = render(<HeartbeatBar beats={beats} slots={2} />);
    expect(cut.querySelectorAll('span')).toHaveLength(2);
    expect(cut.querySelectorAll('span')[0]).toHaveClass('bg-down');
  });
});
