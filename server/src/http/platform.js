'use strict';
// Routes for uploading data and training. Off unless PLATFORM=1, and closed to other websites.
const { HttpError } = require('./errors');
const { LOOPBACK, hostName } = require('./auth');
const { DATASET_NAME } = require('../infra/datasetStore');
const { FINISHED } = require('../infra/jobQueue');
const { compareVersions } = require('../ml/compareVersions');
const { parseData } = require('../core/text');
const fs = require('fs');

const MAX_ACTIVE_JOBS = 10;
const OPTIONS = { epochs: { min: 1, max: 2000, whole: true, def: 150 }, hidden: { min: 1, max: 128, whole: true, def: 32 }, lr: { min: 0.0001, max: 1, whole: false, def: 0.1 }, seed: { min: 0, max: 1e9, whole: true, def: 1 } };

function options(body) {
  return Object.fromEntries(Object.entries(OPTIONS).map(([k, r]) => {
    const v = body[k] ?? r.def;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < r.min || v > r.max || (r.whole && !Number.isInteger(v))) throw new HttpError(400, 'invalid', `${k} must be ${r.whole ? 'a whole number' : 'a number'} from ${r.min} to ${r.max}.`);
    return [k, v];
  }));
}

function platformRoutes({ config, accounts, auth, store, queue, reserved, readJson, route }) {
  // A web page you visit can send requests to your own computer, so only known pages may use these routes.
  // The handler gets the caller's own folders, so it has no way to name anyone else's.
  const guarded = handler => (ctx, ...args) => {
    if (!config.platform) throw new HttpError(404, 'platform_off', 'Training from the browser is off. Start the server with PLATFORM=1.');
    if (!auth.trustedPage(ctx.req)) throw new HttpError(403, 'forbidden', 'This website may not manage training.');
    if (LOOPBACK.has(config.host) && !LOOPBACK.has(hostName(ctx.req.headers.host))) throw new HttpError(403, 'forbidden', 'Unexpected Host header.');
    const { owner, model } = auth.who(ctx.req);
    if (!owner) throw new HttpError(401, 'key_required', 'An API key is needed.');
    if (model) throw new HttpError(403, 'forbidden', 'This key can only chat with one model.');
    ctx.user = { owner, ...accounts.space(owner) };
    return handler(ctx, ...args);
  };
  // someone else's job gets the same answer as a job that does not exist
  const jobOrThrow = (ctx, id) => { const j = queue.get(id); if (!j || j.owner !== ctx.user.owner) throw new HttpError(404, 'no_job', 'No such training job.'); return j; };
  const modelEntry = (ctx, name) => { const r = ctx.user.registry.get(name); if (!r) throw new HttpError(404, 'no_model', 'No such model.'); return r; };
  const versionOrThrow = (ctx, name, v) => {
    const file = ctx.user.registry.file(name, v);
    if (!file) throw new HttpError(404, 'no_version', 'No such model version.');
    const m = store.load(file, name, true);
    if (!m) throw new HttpError(500, 'internal', 'That version could not be loaded.');
    return m;
  };
  const conflict = message => new HttpError(409, 'conflict', message);

  // Live progress: everything so far, then new points as they arrive, until the job finishes.
  function events(ctx, id) {
    const job = jobOrThrow(ctx, id), res = ctx.res;
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    const emit = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    let attempt = job.attempts, sent = 0;
    const send = j => {
      if (j.attempts !== attempt) { attempt = j.attempts; sent = 0; emit('reset', { attempt }); }
      const fresh = queue.progress(j).slice(sent);
      if (fresh.length) { sent += fresh.length; emit('progress', fresh); }
    };
    const update = j => { send(j); emit('job', j); if (FINISHED.has(j.status)) res.end(); };
    const progress = () => send(queue.get(id));
    const stop = () => res.end();
    res.on('close', () => { queue.off('update:' + id, update); queue.off('progress:' + id, progress); queue.off('stop', stop); });
    queue.on('update:' + id, update); queue.on('progress:' + id, progress); queue.on('stop', stop);
    update(job);
  }

  return [
    route('GET', /^\/v1\/datasets$/, 'datasets', guarded(ctx => ctx.json(200, ctx.user.datasets.list()))),
    route('POST', /^\/v1\/datasets$/, 'dataset_upload', guarded(async ctx => {
      const b = await readJson(ctx.req, config.maxDataset * 2);
      if (typeof b.name !== 'string' || !DATASET_NAME.test(b.name)) throw new HttpError(400, 'invalid', 'name must be 1 to 40 lower-case letters, digits, - or _.');
      if (reserved(b.name)) throw conflict('That name belongs to a built-in model. Choose another.');
      if (typeof b.text !== 'string' || !b.text.trim()) throw new HttpError(400, 'invalid', 'text is required.');
      if (Buffer.byteLength(b.text) > config.maxDataset) throw new HttpError(413, 'too_large', `A dataset can be at most ${config.maxDataset} bytes.`);
      const { dataset, created } = ctx.user.datasets.add(b.name, b.text);
      ctx.json(created ? 201 : 200, { ...dataset, created });
    })),
    route('GET', /^\/v1\/datasets\/([\w-]+)$/, 'dataset', guarded((ctx, name) => {
      const meta = ctx.user.datasets.meta(name);
      if (!meta) throw new HttpError(404, 'no_dataset', 'No such dataset.');
      ctx.json(200, meta);
    })),
    route('GET', /^\/v1\/jobs$/, 'jobs', guarded(ctx => ctx.json(200, queue.list().filter(j => j.owner === ctx.user.owner).reverse()))),
    route('POST', /^\/v1\/jobs$/, 'job_create', guarded(async ctx => {
      const b = await readJson(ctx.req);
      const meta = ctx.user.datasets.meta(String(b.dataset ?? ''));
      if (!meta) throw new HttpError(404, 'no_dataset', 'No such dataset.');
      const version = b.version ?? meta.versions.at(-1).version, entry = meta.versions.find(v => v.version === version);
      if (!entry) throw new HttpError(404, 'no_dataset', 'No such dataset version.');
      if (entry.items < 2) throw new HttpError(400, 'invalid', 'A dataset needs at least two answers.');
      const active = queue.list().filter(j => j.owner === ctx.user.owner && !FINISHED.has(j.status)).length;
      if (active >= MAX_ACTIVE_JOBS) throw new HttpError(429, 'too_many_jobs', `At most ${MAX_ACTIVE_JOBS} jobs can be waiting at once.`);
      ctx.json(201, queue.create(ctx.user.owner, meta.name, version, options(b)));
    })),
    route('GET', /^\/v1\/jobs\/([\w-]+)$/, 'job', guarded((ctx, id) => { const job = jobOrThrow(ctx, id); ctx.json(200, { ...job, progress: queue.progress(job) }); })),
    route('GET', /^\/v1\/jobs\/([\w-]+)\/events$/, 'job_events', guarded(events)),
    route('POST', /^\/v1\/jobs\/([\w-]+)\/cancel$/, 'job_cancel', guarded((ctx, id) => {
      jobOrThrow(ctx, id);
      const job = queue.cancel(id);
      if (!job) throw conflict('That job has already finished.');
      ctx.json(200, job);
    })),
    route('POST', /^\/v1\/jobs\/([\w-]+)\/retry$/, 'job_retry', guarded((ctx, id) => {
      jobOrThrow(ctx, id);
      const job = queue.retry(id);
      if (!job) throw conflict('Only a failed or cancelled job can be retried.');
      ctx.json(200, job);
    })),

    /* ---------- the model registry ---------- */
    route('GET', /^\/v1\/me$/, 'me', guarded(ctx => ctx.json(200, { user: ctx.user.owner, keyUsed: ctx.req.headers.authorization !== undefined }))),
    route('GET', /^\/v1\/registry$/, 'registry', guarded(ctx => ctx.json(200, ctx.user.registry.names().map(n => ctx.user.registry.get(n))))),
    route('GET', /^\/v1\/registry\/([\w-]+)$/, 'registry_model', guarded((ctx, name) => ctx.json(200, { ...modelEntry(ctx, name), keys: accounts.list(ctx.user.owner, name) }))),
    route('POST', /^\/v1\/registry\/([\w-]+)\/deploy$/, 'deploy', guarded(async (ctx, name) => {
      const b = await readJson(ctx.req);
      modelEntry(ctx, name);
      versionOrThrow(ctx, name, b.version); // never deploy a file that cannot be loaded
      const r = ctx.user.registry.deploy(name, b.version);
      // the first deploy by hand also hands out a key, so the model can be called straight away
      const key = accounts.list(ctx.user.owner, name).some(k => !k.revokedAt) ? {} : accounts.createKey(ctx.user.owner, name);
      ctx.log.info('deployed', { model: name, version: r.deployed });
      ctx.json(200, { name, deployed: r.deployed, ...key });
    })),
    route('POST', /^\/v1\/registry\/([\w-]+)\/rollback$/, 'rollback', guarded((ctx, name) => {
      modelEntry(ctx, name);
      const r = ctx.user.registry.rollback(name);
      if (!r) throw conflict('There is no earlier deployment to go back to.');
      ctx.log.info('rolled back', { model: name, version: r.deployed });
      ctx.json(200, { name, deployed: r.deployed });
    })),
    route('POST', /^\/v1\/registry\/([\w-]+)\/compare$/, 'compare', guarded(async (ctx, name) => {
      const b = await readJson(ctx.req, config.maxDataset * 2);
      const entry = modelEntry(ctx, name), a = versionOrThrow(ctx, name, b.a), other = versionOrThrow(ctx, name, b.b);
      let items, source = 'yours';
      if (typeof b.questions === 'string' && b.questions.trim()) {
        items = parseData(b.questions).filter(it => it.questions.length);
      } else { // without your own questions, use the ones written in the newer version's dataset
        const newest = entry.versions.find(v => v.version === Math.max(b.a, b.b));
        const file = ctx.user.datasets.file(name, newest.datasetVersion);
        items = file ? parseData(fs.readFileSync(file, 'utf8')) : [];
        source = 'training';
      }
      if (!items.some(it => it.questions.length)) throw new HttpError(400, 'invalid', 'No Q: and A: blocks to compare with. Paste some test questions.');
      ctx.json(200, { source, ...compareVersions(a, other, items) });
    })),
    route('POST', /^\/v1\/registry\/([\w-]+)\/keys$/, 'key_create', guarded((ctx, name) => {
      modelEntry(ctx, name);
      ctx.json(201, accounts.createKey(ctx.user.owner, name));
    })),
    route('POST', /^\/v1\/keys\/([\w-]+)\/revoke$/, 'key_revoke', guarded((ctx, id) => {
      // only model keys, so nobody can lock themselves out of their account from a browser tab
      const key = accounts.list(ctx.user.owner).find(k => k.id === id && k.model);
      if (!key || !accounts.revoke(id, ctx.user.owner)) throw new HttpError(404, 'no_key', 'No such model key.');
      ctx.json(200, { status: 'revoked' });
    })),
  ];
}
module.exports = { platformRoutes };
