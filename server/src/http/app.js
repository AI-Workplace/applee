'use strict';
// The HTTP layer: routing, validation, errors, CORS, logging and metrics. It knows nothing about how answers are made.
const http = require('http'), crypto = require('crypto');
const { HttpError } = require('./errors');
const { streamReply } = require('./sse');
const { platformRoutes } = require('./platform');
const { createAuth } = require('./auth');
const { LOCAL } = require('../infra/accounts');
const { reply } = require('../ml/reply');
const { NAME } = require('../infra/modelStore');
const { LLM_NAME } = require('../infra/llmClient');

function createApp({ config, store, feedback, logger, metrics, limiter, accounts, queue, reserved, llm = null }) {
  const auth = createAuth({ config, accounts });
  const requests = metrics.counter('applee_http_requests_total', 'HTTP requests by route and status');
  const questions = metrics.counter('applee_questions_total', 'Questions by model and outcome');
  const limited = metrics.counter('applee_rate_limited_total', 'Requests refused by the rate limit');
  const ratings = metrics.counter('applee_feedback_total', 'Feedback received');
  const seconds = metrics.histogram('applee_answer_seconds', 'Time to work out an answer', [0.001, 0.005, 0.01, 0.05, 0.1, 0.5]);

  async function readJson(req, max = config.maxBody) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) { chunks.push(chunk); size += chunk.length; if (size > max) throw new HttpError(413, 'too_large', 'That message is too long.'); }
    const body = Buffer.concat(chunks).toString('utf8'); // decoded once, so a character split between chunks stays whole
    try { const v = JSON.parse(body); if (v && typeof v === 'object' && !Array.isArray(v)) return v; } catch { /* fall through */ }
    throw new HttpError(400, 'bad_json', 'The request was not valid JSON.');
  }
  const text = (v, name, max) => {
    const s = typeof v === 'string' ? v.trim() : '';
    if (!s) throw new HttpError(400, 'invalid', `${name} is required.`);
    if (s.length > max) throw new HttpError(400, 'invalid', `${name} must be under ${max} characters.`);
    return s;
  };
  // The caller's own models, or nothing for a stranger. A model key sees exactly one model.
  const registryFor = caller => (caller.owner ? accounts.space(caller.owner).registry : undefined);
  const modelOrThrow = (name, caller) => {
    const allowed = !caller.model || caller.model === name;
    const m = allowed && NAME.test(name) ? store.get(name, registryFor(caller)) : null;
    if (!m || (caller.model && !m.own)) throw new HttpError(404, 'no_model', 'That model has no weights yet. Run: npm run train');
    return m;
  };
  const anyModel = () => store.builtinNames().length > 0 || accounts.owners().some(o => accounts.space(o).registry.names().length > 0);
  const throttle = ctx => {
    const r = limiter.hit(ctx.ip);
    if (!r.allowed) { limited.inc(); throw new HttpError(429, 'rate_limited', 'Too many questions. Please wait a moment.', { 'Retry-After': r.retryAfterSec }); }
  };

  // The language model, if it is configured and this caller may use it. A real model of the same name wins.
  const llmFor = (name, caller) => (llm && name === LLM_NAME && !caller.model && !store.get(name, registryFor(caller)) ? llm : null);
  const llmCard = i => ({ name: LLM_NAME, generated: true, baseModel: i.base_model, method: i.method, trainedAt: i.trained_at, examples: [] });
  async function generated(service, q) {
    const out = await service.generate(q);
    if ('error' in out) {
      throw new HttpError(503, 'llm_' + out.error, out.error === 'busy' ? 'The language model is busy. Try again shortly.' : 'The language model is not available. Is llm/serve.py running?');
    }
    return { steps: ['Asked the fine-tuned language model', 'It writes new text, so check what it says'], text: out.text || '(the model returned no text)', confidence: 0, answered: true, alternatives: [], generated: true };
  }

  const route = (method, pattern, name, handler) => ({ method, pattern, name, handler });
  const routes = [
    route('GET', /^\/health$/, 'health', ctx => ctx.json(200, { status: 'ok' })),
    route('GET', /^\/ready$/, 'ready', ctx => { const ok = anyModel(); return ctx.json(ok ? 200 : 503, { status: ok ? 'ready' : 'no models', models: store.builtinNames().length }); }),
    route('GET', /^\/metrics$/, 'metrics', ctx => { ctx.res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4' }); ctx.res.end(metrics.render()); }),
    route('GET', /^\/v1\/models$/, 'models', async ctx => {
      const caller = auth.who(ctx.req);
      const list = store.list(registryFor(caller));
      const info = llmFor(LLM_NAME, caller) && await llm.info();
      if (info) list.push(llmCard(info));
      return ctx.json(200, caller.model ? list.filter(m => m.name === caller.model) : list);
    }),
    route('GET', /^\/v1\/models\/([\w-]+)$/, 'model', async (ctx, name) => {
      const caller = auth.who(ctx.req), info = llmFor(name, caller) && await llm.info();
      if (info) return ctx.json(200, llmCard(info));
      const m = modelOrThrow(name, caller); return ctx.json(200, { ...m.card, examples: m.examples, version: m.version });
    }),
    route('POST', /^\/v1\/chat$/, 'chat', async ctx => {
      throttle(ctx);
      const caller = auth.who(ctx.req);
      const b = await readJson(ctx.req), q = text(b.message, 'message', config.maxQuestion), name = String(b.model ?? caller.model ?? '');
      const service = llmFor(name, caller), m = service ? null : modelOrThrow(name, caller);
      const label = m?.own ? '(user)' : name;
      const t0 = process.hrtime.bigint(), r = service ? await generated(service, q) : reply(m, q);
      // the histogram's buckets are for retrieval, which takes milliseconds, so generation is left out of it
      if (!service) seconds.observe(Number(process.hrtime.bigint() - t0) / 1e9);
      questions.inc({ model: label, outcome: r.answered ? 'answered' : 'refused' });
      ctx.log.info('question', { model: name, answered: r.answered, confidence: r.confidence });
      if (ctx.url.searchParams.get('stream') === '0') return ctx.json(200, { model: name, ...r });
      return streamReply(ctx.res, r, config.paceMs);
    }),
    route('POST', /^\/v1\/feedback$/, 'feedback', async ctx => {
      throttle(ctx);
      const caller = auth.who(ctx.req);
      const b = await readJson(ctx.req), m = modelOrThrow(String(b.model ?? caller.model ?? ''), caller);
      if (!['up', 'down'].includes(b.rating)) throw new HttpError(400, 'invalid', 'rating must be "up" or "down".');
      // feedback on a user's model is kept in that user's folder, not with the built-in feedback
      (m.own ? new feedback.constructor(accounts.space(caller.owner ?? LOCAL).feedbackDir) : feedback).add(m.name, { question: text(b.question, 'question', config.maxQuestion), answer: text(b.answer, 'answer', 2000), rating: b.rating });
      ratings.inc({ model: m.own ? '(user)' : m.name, rating: b.rating });
      ctx.json(201, { status: 'recorded' });
    }),
    ...platformRoutes({ config, accounts, auth, store, queue, reserved, readJson, route }),
  ];

  const allowOrigin = origin => (config.corsOrigins.includes('*') ? '*' : config.corsOrigins.includes(origin) ? origin : null);

  return http.createServer(async (req, res) => {
    const started = Date.now(), url = new URL(req.url, 'http://localhost');
    const given = req.headers['x-request-id'], id = typeof given === 'string' && /^[\w-]{8,64}$/.test(given) ? given : crypto.randomUUID();
    const ctx = { req, res, url, id, ip: req.socket.remoteAddress, log: logger.child({ requestId: id }),
      json: (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); } };
    res.setHeader('X-Request-Id', id); res.setHeader('X-Content-Type-Options', 'nosniff');
    const origin = allowOrigin(req.headers.origin);
    if (origin) { res.setHeader('Access-Control-Allow-Origin', origin); if (origin !== '*') res.setHeader('Vary', 'Origin'); }
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Request-Id'); res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Expose-Headers', 'X-Request-Id, Retry-After');

    let routeName = 'unmatched';
    res.once('close', () => { // fires for finished and for dropped connections
      requests.inc({ route: routeName, status: res.statusCode });
      ctx.log[['health', 'ready', 'metrics'].includes(routeName) ? 'debug' : 'info']('request', { method: req.method, path: url.pathname, status: res.statusCode, ms: Date.now() - started, ip: ctx.ip });
    });
    try {
      if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
      for (const r of routes) {
        const hit = r.pattern.exec(url.pathname);
        if (r.method === req.method && hit) { routeName = r.name; await r.handler(ctx, ...hit.slice(1)); return; }
      }
      throw new HttpError(404, 'not_found', 'Not found');
    } catch (e) {
      const err = e instanceof HttpError ? e : new HttpError(500, 'internal', 'Something went wrong.');
      if (!(e instanceof HttpError)) ctx.log.error('unhandled error', { error: e.message, stack: e.stack });
      if (res.headersSent) return res.end();
      res.writeHead(err.status, { 'Content-Type': 'application/json', ...err.headers });
      res.end(JSON.stringify({ error: { code: err.code, message: err.message } }));
    }
  });
}
module.exports = { createApp };
