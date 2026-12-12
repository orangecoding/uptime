import { describe, expect, it } from 'vitest';
import { createTestDatabase } from '../test-db.js';
import { BAN_MS, clientKey, createLockout } from './lockout.js';

const HOUR = 60 * 60 * 1000;

async function setup() {
  const clock = { now: 1_000_000 };
  const db = await createTestDatabase();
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
  it('bans for 48 h on the third failure', async () => {
    const { clock, lockout } = await setup();
    expect(await lockout.registerAttempt('a')).toEqual({ failures: 1, bannedUntil: null });
    expect(await lockout.registerAttempt('a')).toEqual({ failures: 2, bannedUntil: null });
    expect(await lockout.bannedUntil('a')).toBeNull();
    expect(await lockout.registerAttempt('a')).toEqual({
      failures: 3,
      bannedUntil: clock.now + BAN_MS,
    });
    expect(await lockout.bannedUntil('a')).toBe(clock.now + BAN_MS);
    expect(await lockout.bannedUntil('b')).toBeNull();

    clock.now += BAN_MS - 1;
    expect(await lockout.bannedUntil('a')).not.toBeNull();
    clock.now += 1;
    expect(await lockout.bannedUntil('a')).toBeNull();
  });

  it('counts an attempt during a ban on, without lifting or extending the ban', async () => {
    const { clock, lockout } = await setup();
    for (let i = 0; i < 3; i++) await lockout.registerAttempt('a');
    const until = clock.now + BAN_MS;
    clock.now += HOUR;
    expect(await lockout.registerAttempt('a')).toEqual({ failures: 4, bannedUntil: until });
    expect(await lockout.bannedUntil('a')).toBe(until);
  });

  it('counts parallel attempts one by one', async () => {
    const { lockout } = await setup();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => lockout.registerAttempt('a')),
    );
    expect(results.map((result) => result.failures).sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it('starts counting again after the ban ran out', async () => {
    const { clock, lockout } = await setup();
    for (let i = 0; i < 3; i++) await lockout.registerAttempt('a');
    clock.now += BAN_MS;
    expect((await lockout.registerAttempt('a')).failures).toBe(1);
  });

  it('forgets failures older than 48 h and after a successful login', async () => {
    const { clock, lockout } = await setup();
    await lockout.registerAttempt('a');
    await lockout.registerAttempt('a');
    clock.now += BAN_MS;
    expect((await lockout.registerAttempt('a')).failures).toBe(1);

    await lockout.registerAttempt('a');
    expect(await lockout.clear('a')).toBe(true);
    expect(await lockout.clear('a')).toBe(false);
    expect((await lockout.registerAttempt('a')).failures).toBe(1);
  });

  it('keeps the ban in the database across instances', async () => {
    const { clock, db, lockout } = await setup();
    for (let i = 0; i < 3; i++) await lockout.registerAttempt('a');
    const afterRestart = createLockout(db, { now: () => clock.now });
    expect(await afterRestart.bannedUntil('a')).toBe(clock.now + BAN_MS);
  });

  it('purges only what neither bans nor counts any more', async () => {
    const { clock, db, lockout } = await setup();
    const count = async () => (await db.query('SELECT COUNT(*) AS n FROM login_failures'))[0].n;
    for (let i = 0; i < 3; i++) await lockout.registerAttempt('banned');
    await lockout.registerAttempt('counting');
    clock.now += 47 * HOUR;
    await lockout.purgeExpired();
    expect(await count()).toBe(2);
    clock.now += 2 * HOUR;
    await lockout.purgeExpired();
    expect(await count()).toBe(0);
  });

  it('clears everything at once', async () => {
    const { lockout } = await setup();
    await lockout.registerAttempt('a');
    await lockout.registerAttempt('b');
    expect(await lockout.clearAll()).toBe(2);
  });
});
