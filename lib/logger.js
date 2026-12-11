import pino from 'pino';
import pretty from 'pino-pretty';
import { config } from './config.js';

// Human-readable lines everywhere, also under pm2: `INFO: Monitor 'API' is down: ECONNREFUSED`.
// The uppercase level label is what pm2-hawkeye reads the severity from. In production pm2
// (--time) puts the timestamp in front of every line, so it is left out here.
// Colors only on a real terminal: pino-pretty's own default also turns them on whenever
// FORCE_COLOR is set, even into pm2's log files, and `\x1b[32mINFO\x1b[39m:` is no level that
// Hawkeye recognises. Synchronous, so nothing is lost when the process exits right after logging.
const logger = pino(
  { level: config.logLevel },
  pretty({
    sync: true,
    singleLine: true,
    colorize: process.stdout.isTTY === true,
    ignore: config.isProduction ? 'pid,hostname,reqId,time' : 'pid,hostname,reqId',
    translateTime: 'SYS:HH:MM:ss',
  }),
);

export default logger;
