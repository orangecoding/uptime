// `yarn unban <ip>` lifts the ban of one IP (an IPv6 address lifts its /64), `yarn unban --all`
// every ban. Reads DATABASE_URL from .env like the server; safe while the server runs.
import '../env.js';
import { clientKey, createLockout } from '../auth/lockout.js';
import { config } from '../config.js';
import { createDatabase } from '../db.js';

const [arg] = process.argv.slice(2);
if (!arg) {
  process.stderr.write('Usage: yarn unban <ip> | --all\n');
  process.exit(1);
}

const db = createDatabase(config.databaseUrl);
try {
  const lockout = createLockout(db);
  if (arg === '--all') {
    process.stdout.write(`Cleared ${await lockout.clearAll()} entries\n`);
  } else {
    const client = clientKey(arg);
    process.stdout.write(
      (await lockout.clear(client))
        ? `Unbanned ${client}\n`
        : `${client} was neither banned nor counted\n`,
    );
  }
} finally {
  await db.close();
}
