import { render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import MonitorForm from './MonitorForm.jsx';

// jsdom has no <dialog> API. Mimic the browser: showModal() opens it, close() closes it and fires
// the `close` event as a separate task, not synchronously. Every test file gets its own jsdom.
HTMLDialogElement.prototype.showModal = function showModal() {
  this.open = true;
};
HTMLDialogElement.prototype.close = function close() {
  if (!this.open) return;
  this.open = false;
  setTimeout(() => this.dispatchEvent(new Event('close')));
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

describe('MonitorForm', () => {
  it('stays open under StrictMode, which runs every effect twice in development', async () => {
    const onClose = vi.fn();
    render(
      <StrictMode>
        <MonitorForm monitor={null} onClose={onClose} onSaved={vi.fn()} />
      </StrictMode>,
    );
    await settle();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { hidden: true }).open).toBe(true);
  });

  it('reports a close by the user', async () => {
    const onClose = vi.fn();
    render(<MonitorForm monitor={null} onClose={onClose} onSaved={vi.fn()} />);
    screen.getByRole('button', { name: 'Close', hidden: true }).click();
    await settle();
    expect(onClose).toHaveBeenCalledOnce();
  });
});
