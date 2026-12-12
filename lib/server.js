import './env.js'; // must stay the first import — config.js reads process.env at module load
import { setTimeout as sleep } from 'node:timers/promises';
import { buildApp } from './app.js';
import { config } from './config.js';
import { createDatabase, createSchema } from './db.js';
import { describeError } from './errors.js';
import logger from './logger.js';
import { registerLogLevelControl } from './logLevelControl.js';

// After a reboot pm2 can start the app before Postgres takes connections. Crashing then would not
// help: pm2 gives up after ten quick restarts and nothing would be monitored any more. Any other
// error (wrong password, unknown database) stops the boot right away.
const DB_STARTING = new Set(['ECONNREFUSED', '57P03']); // 57P03: the database system is starting up
const DB_WAIT_MS = 2 * 60 * 1000;

async function prepareDatabase(db) {
  const deadline = Date.now() + DB_WAIT_MS;
  for (;;) {
    try {
      await createSchema(db);
      return;
    } catch (err) {
      if (!DB_STARTING.has(err.code) || Date.now() > deadline) throw err;
      logger.warn(`Database not reachable yet, trying again in 5s: ${describeError(err)}`);
      await sleep(5000);
    }
  }
}

registerLogLevelControl();

const db = createDatabase(config.databaseUrl);
await prepareDatabase(db);
const app = buildApp({ db });

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    app.log.info({ signal }, 'shutting down');
    await app.close();
    process.exit(0);
  });
}

await app.listen({ host: config.host, port: config.port });
