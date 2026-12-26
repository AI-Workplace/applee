'use strict';
// Works out who is asking. With a key: that key's owner. Without one: the local user if this is plainly the
// person at this computer and no user has been created, otherwise a stranger who only sees built-in models.
const { HttpError } = require('./errors');
const { LOCAL } = require('../infra/accounts');

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const hostName = host => (host || '').replace(/:\d+$/, '');

function createAuth({ config, accounts }) {
  const trustedPage = req => !req.headers.origin || config.platformOrigins.includes(req.headers.origin);
  const localMode = req => !config.authRequired && LOOPBACK.has(config.host) && LOOPBACK.has(hostName(req.headers.host))
    && !req.headers['x-forwarded-for'] && !accounts.hasUserKeys();

  /** @returns {{ owner: string|null, model: string|null }} model is set for keys limited to one model */
  function who(req) {
    const header = req.headers.authorization;
    if (header !== undefined) {
      const found = accounts.find(/^Bearer (\S+)$/.exec(header)?.[1] ?? '');
      if (!found) throw new HttpError(401, 'bad_key', 'That API key is not accepted.');
      return { owner: found.owner, model: found.model };
    }
    return { owner: trustedPage(req) && localMode(req) ? LOCAL : null, model: null };
  }
  return { who, trustedPage, localMode };
}
module.exports = { createAuth, LOOPBACK, hostName };
