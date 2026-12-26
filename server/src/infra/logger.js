'use strict';
// Structured logging: one JSON object per line, easy to search and to ship to a log service.
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };
function createLogger({ level = 'info', write = line => process.stdout.write(line + '\n'), base = {} } = {}) {
  const min = LEVELS[level] ?? LEVELS.info;
  const make = ctx => {
    const log = (lvl, msg, fields) => { if (LEVELS[lvl] >= min) write(JSON.stringify({ ts: new Date().toISOString(), level: lvl, msg, ...ctx, ...fields })); };
    return { debug: (m, f) => log('debug', m, f), info: (m, f) => log('info', m, f), warn: (m, f) => log('warn', m, f), error: (m, f) => log('error', m, f), child: extra => make({ ...ctx, ...extra }) };
  };
  return make(base);
}
module.exports = { createLogger };
