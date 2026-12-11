import { describe, expect, it } from 'vitest';
import { alertFor, isImportant, nextDelayS, nextStatus } from './status.js';

describe('nextStatus (Uptime Kuma retry rules)', () => {
  it('goes down on the first failure without retries', () => {
    expect(nextStatus({ ok: false, retries: 0, maxRetries: 0 })).toEqual({
      status: 'down',
      retries: 1,
    });
  });

  it('stays pending until the retries are used up, then goes down', () => {
    let state = { retries: 0 };
    const seen = [];
    for (let i = 0; i < 4; i++) {
      state = nextStatus({ ok: false, retries: state.retries, maxRetries: 2 });
      seen.push(state.status);
    }
    expect(seen).toEqual(['pending', 'pending', 'down', 'down']);
    expect(state.retries).toBe(4);
  });

  it('resets the retries on success', () => {
    expect(nextStatus({ ok: true, retries: 5, maxRetries: 2 })).toEqual({
      status: 'up',
      retries: 0,
    });
  });

  it('goes straight back to down when a restart finds the monitor still failing', () => {
    expect(nextStatus({ ok: false, retries: 3, maxRetries: 2 }).status).toBe('down');
  });
});

describe('isImportant', () => {
  it.each([
    [undefined, 'up', true],
    [undefined, 'pending', true],
    ['up', 'down', true],
    ['pending', 'down', true],
    ['down', 'up', true],
    ['up', 'pending', false],
    ['pending', 'up', false],
    ['pending', 'pending', false],
    ['down', 'down', false],
    ['up', 'up', false],
  ])('%s -> %s is %s', (previous, current, expected) => {
    expect(isImportant(previous, current)).toBe(expected);
  });
});

describe('nextDelayS', () => {
  const monitor = { intervalS: 60, retryIntervalS: 20 };

  it('uses the retry interval only while pending', () => {
    expect(nextDelayS('pending', monitor)).toBe(20);
    expect(nextDelayS('down', monitor)).toBe(60);
    expect(nextDelayS('up', monitor)).toBe(60);
  });
});

describe('alertFor', () => {
  it('reports down once and up only after a reported down', () => {
    expect(alertFor('down', false)).toBe('down');
    expect(alertFor('down', true)).toBeNull();
    expect(alertFor('up', true)).toBe('up');
    expect(alertFor('up', false)).toBeNull();
    expect(alertFor('pending', false)).toBeNull();
    expect(alertFor('pending', true)).toBeNull();
  });
});
