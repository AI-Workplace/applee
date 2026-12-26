// Applee API.   npm run server   ->   http://localhost:3000
// Settings (environment variables): see src/config.js and the README.
'use strict';
const { build } = require('./src/bootstrap');

const { server, config, logger, queue } = build();
if (config.platform) queue.start(); // also puts back jobs that were interrupted
server.listen(config.port, config.host, () => logger.info('listening', { url: `http://${config.host}:${config.port}` }));

const stop = signal => {
  logger.info('shutting down', { signal });
  queue.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref(); // do not wait forever for open streams
};
process.on('SIGINT', () => stop('SIGINT')); process.on('SIGTERM', () => stop('SIGTERM'));
