import './env.js'; // must stay the first import — config.js reads process.env at module load
import { buildApp } from './app.js';
import { config } from './config.js';
import { registerLogLevelControl } from './logLevelControl.js';

registerLogLevelControl();

const app = buildApp();

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    app.log.info({ signal }, 'shutting down');
    await app.close();
    process.exit(0);
  });
}

await app.listen({ host: config.host, port: config.port });
