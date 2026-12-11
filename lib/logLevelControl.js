import logger from './logger.js';

// pm2 hawkeye sends this topic via pm2.sendDataToProcessId() and waits for the ack below.
const REQUEST_TOPIC = 'hawkeye:log-level';
const ACK_TYPE = 'hawkeye:log-level:ack';

export function registerLogLevelControl() {
  if (typeof process.send !== 'function') {
    // Started without pm2, so there is no IPC channel and nobody to answer.
    logger.debug('No IPC channel available, runtime log level control stays disabled');
    return;
  }

  process.on('message', (packet) => {
    if (packet?.topic !== REQUEST_TOPIC) return;

    if (packet.data?.level) {
      const previous = logger.level;
      logger.level = packet.data.level;
      if (logger.level !== previous) {
        // Logged on the new level so the change is always visible in the log.
        logger[logger.level](`Log level changed from '${previous}' to '${logger.level}'`);
      }
    }

    try {
      process.send({ type: ACK_TYPE, data: { level: logger.level } });
    } catch (e) {
      logger.error('Could not send log level ack', e);
    }
  });
}
