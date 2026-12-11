import { describe, expect, it } from 'vitest';
import { openDatabase } from '../db.js';
import { BAN_MS, clientKey, createLockout } from './lockout.js';

const HOUR = 60 * 60 * 1000;

function setup() {
  const clock = { now: 1_000_000 };
  const db = openDatabase(':memory:');
  return { clock, db, lockout: createLockout(db, { now: () => clock.now }) };
}

describe('clientKey', () => {
  it('keeps IPv4 and unwraps IPv4-mapped IPv6', () => {
    expect(clientKey('203.0.113.7')).toBe('203.0.113.7');
    expect(clientKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
  });

  it('reduces IPv6 to its /64', () => {
    expect(clientKey('2001:db8:1:2:aaaa::1')).toBe('2001:db8:1:2::/64');
    expect(clientKey('2001:0db8:0001:0002:ffff:ffff:ffff:ffff')).toBe('2001:db8:1:2::/64');
    expect(clientKey('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(clientKey('::1')).toBe('0:0:0:0::/64');
    expect(clientKey('fe80::1%en0')).toBe('fe80:0:0:0::/64');
  });
});

describe('createLockout', () => {
  it('bans for 48 h on the third failure', () => {
    const { clock, lockout } = setup();
    expect(lockout.registerFailure('a')).toEqual({ failures: 1, bannedUntil: null });
    expect(lockout.registerFailure('a')).toEqual({ failures: 2, bannedUntil: null });
    expect(lockout.bannedUntil('a')).toBeNull();
    expect(lockout.registerFailure('a')).toEqual({
      failures: 3,
      bannedUntil: clock.now + BAN_MS,
    });
    expect(lockout.bannedUntil('a')).toBe(clock.now + BAN_MS);
    expect(lockout.bannedUntil('b')).toBeNull();

    clock.now += BAN_MS - 1;
    expect(lockout.bannedUntil('a')).not.toBeNull();
    clock.now += 1;
    expect(lockout.bannedUntil('a')).toBeNull();
  });

  it('starts counting again after the ban ran out', () => {
    const { clock, lockout } = setup();
    for (let i = 0; i < 3; i++) lockout.registerFailure('a');
    clock.now += BAN_MS;
    expect(lockout.registerFailure('a').failures).toBe(1);
  });

  it('forgets failures older than 48 h and after a successful login', () => {
    const { clock, lockout } = setup();
    lockout.registerFailure('a');
    lockout.registerFailure('a');
    clock.now += BAN_MS;
    expect(lockout.registerFailure('a').failures).toBe(1);

    lockout.registerFailure('a');
    lockout.clear('a');
    expect(lockout.registerFailure('a').failures).toBe(1);
  });

  it('keeps the ban in the database across instances', () => {
    const { clock, db, lockout } = setup();
    for (let i = 0; i < 3; i++) lockout.registerFailure('a');
    const afterRestart = createLockout(db, { now: () => clock.now });
    expect(afterRestart.bannedUntil('a')).toBe(clock.now + BAN_MS);
  });

  it('purges only what neither bans nor counts any more', () => {
    const { clock, db, lockout } = setup();
    for (let i = 0; i < 3; i++) lockout.registerFailure('banned');
    lockout.registerFailure('counting');
    clock.now += 47 * HOUR;
    lockout.purgeExpired();
    expect(db.prepare('SELECT COUNT(*) AS n FROM login_failures').get().n).toBe(2);
    clock.now += 2 * HOUR;
    lockout.purgeExpired();
    expect(db.prepare('SELECT COUNT(*) AS n FROM login_failures').get().n).toBe(0);
  });
});
