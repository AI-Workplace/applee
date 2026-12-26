'use strict';
// Model versions, keys, and keeping users apart.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { build } = require('../src/bootstrap');
const { trainModel } = require('../src/ml/trainer');
const { parseData } = require('../src/core/text');
const { ModelRegistry } = require('../src/infra/modelRegistry');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const tea = 'Q: brew tea\nQ: make some tea\nA: Steep leaves.\n\nQ: cook rice\nA: Boil it.';
const secret = 'Q: vault code\nA: It is 4417.\n\nQ: alarm code\nA: It is 9021.';
const builtin = () => JSON.stringify(trainModel('facts', parseData('An apple is sweet. A lemon is sour.'), { epochs: 20 }));

async function serve(run, overrides = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'applee-r-')), dirs = { weightsDir: path.join(d, 'weights'), dataDir: path.join(d, 'data') };
  fs.mkdirSync(dirs.weightsDir); fs.writeFileSync(path.join(dirs.weightsDir, 'facts.json'), builtin());
  const app = build({ ...dirs, platform: true, paceMs: 0, logLevel: 'silent', rateLimit: 100_000, ...overrides }, {});
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  app.queue.start();
  const base = `http://127.0.0.1:${app.server.address().port}`;
  // as(key) returns a caller that sends that key
  const as = key => async (route, body, headers = {}) => {
    const h = key ? { Authorization: 'Bearer ' + key, ...headers } : headers;
    const res = await fetch(base + route, body === undefined ? { headers: h } : { method: 'POST', headers: h, body: JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text };
  };
  const train = async (call, name, text, extra = {}) => {
    assert.ok((await call('/v1/datasets', { name, text })).status < 300);
    const job = (await call('/v1/jobs', { dataset: name, epochs: 30, ...extra })).body;
    for (let i = 0; i < 1000; i++, await sleep(20)) {
      const j = (await call('/v1/jobs/' + job.id)).body;
      if (j.status === 'succeeded') return j;
      assert.ok(['queued', 'running'].includes(j.status), j.error);
    }
    assert.fail('training did not finish');
  };
  const say = async (call, model, message) => call('/v1/chat?stream=0', { model, message });
  try { await run({ app, base, as, train, say, dirs }); } finally { app.queue.stop(); app.server.closeAllConnections(); app.server.close(); }
}

test('versions: the first goes live, later ones wait; deploy, then roll back', () => serve(async ({ as, train, say }) => {
  const me = as();
  assert.strictEqual((await train(me, 'tea', tea)).result.modelVersion, 1);
  assert.strictEqual((await train(me, 'tea', tea.replace('Steep leaves.', 'Steep for three minutes.'))).result.modelVersion, 2);
  assert.strictEqual((await say(me, 'tea', 'brew tea')).body.text, 'Steep leaves.', 'version 2 is not live yet');
  assert.strictEqual((await me('/v1/registry/tea/rollback', {})).status, 409);

  const d = await me('/v1/registry/tea/deploy', { version: 2 });
  assert.strictEqual(d.body.deployed, 2); assert.match(d.body.apiKey, /^applee_/);
  assert.strictEqual((await say(me, 'tea', 'brew tea')).body.text, 'Steep for three minutes.');
  assert.strictEqual((await say(as(d.body.apiKey), 'tea', 'brew tea')).body.text, 'Steep for three minutes.');

  assert.strictEqual((await me('/v1/registry/tea/rollback', {})).body.deployed, 1);
  assert.strictEqual((await say(me, 'tea', 'brew tea')).body.text, 'Steep leaves.');
  assert.strictEqual((await me('/v1/registry/tea/deploy', { version: 2 })).body.apiKey, undefined, 'a key is handed out only once');
  for (const version of [9, '1', undefined]) assert.strictEqual((await me('/v1/registry/tea/deploy', { version })).status, 404);
}));

test('comparing two versions shows where they differ', () => serve(async ({ as, train }) => {
  const me = as();
  await train(me, 'tea', tea); await train(me, 'tea', tea.replace('Boil it.', 'Simmer it.'));
  const own = (await me('/v1/registry/tea/compare', { a: 1, b: 2, questions: 'Q: cook rice\nA: Simmer it.' })).body;
  assert.deepStrictEqual([own.source, own.questions, own.a.wrong, own.b.right, own.differing], ['yours', 1, 1, 1, 1]);
  const auto = (await me('/v1/registry/tea/compare', { a: 1, b: 2 })).body;
  assert.deepStrictEqual([auto.source, auto.questions], ['training', 3]);
  assert.strictEqual((await me('/v1/registry/tea/compare', { a: 1, b: 2, questions: 'just a sentence.' })).status, 400);
  assert.strictEqual((await me('/v1/registry/tea/compare', { a: 1, b: 7 })).status, 404);
}));

test('one user cannot see or change anything of another', () => serve(async ({ app, base, as, train, say, dirs }) => {
  const ann = as(app.accounts.createKey('ann').apiKey), bob = as(app.accounts.createKey('bob').apiKey), stranger = as();
  const job = await train(ann, 'vault', secret);
  const annKey = (await ann('/v1/registry/vault/keys', {})).body;

  for (const route of ['/v1/datasets/vault', `/v1/jobs/${job.id}`, `/v1/jobs/${job.id}/events`, '/v1/registry/vault', '/v1/models/vault']) assert.strictEqual((await bob(route)).status, 404, route);
  for (const [route, body] of [[`/v1/jobs/${job.id}/cancel`, {}], [`/v1/jobs/${job.id}/retry`, {}], ['/v1/registry/vault/deploy', { version: 1 }], ['/v1/registry/vault/rollback', {}],
    ['/v1/registry/vault/compare', { a: 1, b: 1 }], ['/v1/registry/vault/keys', {}], [`/v1/keys/${annKey.id}/revoke`, {}], ['/v1/jobs', { dataset: 'vault' }],
    ['/v1/feedback', { model: 'vault', question: 'vault code', answer: 'It is 4417.', rating: 'up' }]]) assert.strictEqual((await bob(route, body)).status, 404, route);
  assert.strictEqual((await say(bob, 'vault', 'vault code')).status, 404);
  for (const route of ['/v1/datasets', '/v1/jobs', '/v1/registry']) assert.deepStrictEqual((await bob(route)).body, [], route);
  assert.deepStrictEqual((await bob('/v1/models')).body.map(m => m.name), ['facts']);

  assert.strictEqual((await say(stranger, 'vault', 'vault code')).status, 404);
  assert.deepStrictEqual((await stranger('/v1/models')).body.map(m => m.name), ['facts']);
  assert.strictEqual((await stranger('/v1/datasets')).status, 401);
  assert.strictEqual((await say(stranger, 'facts', 'apple')).status, 200, 'built-in models stay open');

  // the same name is a separate model for each user
  await train(bob, 'vault', tea);
  assert.strictEqual((await say(ann, 'vault', 'vault code')).body.text, 'It is 4417.');
  assert.doesNotMatch((await say(bob, 'vault', 'vault code')).body.text, /4417/);

  await ann('/v1/feedback', { model: 'vault', question: 'vault code', answer: 'It is 4417.', rating: 'up' });
  assert.ok(fs.existsSync(path.join(dirs.dataDir, 'platform/users/ann/feedback/vault.jsonl')));
  assert.ok(!fs.existsSync(path.join(dirs.dataDir, 'feedback/vault.jsonl')), 'not mixed with built-in feedback');
  assert.doesNotMatch(await (await fetch(base + '/metrics')).text(), /vault/, 'private model names stay out of /metrics');
  assert.doesNotMatch(fs.readFileSync(path.join(dirs.dataDir, 'platform/keys.json'), 'utf8'), /applee_/, 'only hashes are stored');
}));

test('a model key can only chat with its own model, and stops working when revoked', () => serve(async ({ app, as, train, say }) => {
  const annKey = app.accounts.createKey('ann').apiKey, ann = as(annKey);
  await train(ann, 'vault', secret); await train(ann, 'tea', tea);
  const made = (await ann('/v1/registry/vault/keys', {})).body, key = as(made.apiKey);
  assert.strictEqual((await say(key, 'vault', 'vault code')).body.text, 'It is 4417.');
  assert.strictEqual((await key('/v1/chat?stream=0', { message: 'alarm code' })).body.text, 'It is 9021.', 'the model is implied');
  assert.deepStrictEqual((await key('/v1/models')).body.map(m => m.name), ['vault']);
  for (const other of ['tea', 'facts']) assert.strictEqual((await say(key, other, 'x')).status, 404, other);
  for (const route of ['/v1/datasets', '/v1/jobs', '/v1/registry', '/v1/registry/vault']) assert.strictEqual((await key(route)).status, 403, route);
  const userKeyId = app.accounts.list('ann').find(k => !k.model).id;
  assert.strictEqual((await ann(`/v1/keys/${userKeyId}/revoke`, {})).status, 404, 'user keys are revoked on the command line only');
  assert.strictEqual((await ann(`/v1/keys/${made.id}/revoke`, {})).status, 200);
  assert.strictEqual((await say(key, 'vault', 'vault code')).status, 401);
  assert.strictEqual((await say(as('applee_wrong'), 'facts', 'apple')).status, 401, 'a bad key is never treated as no key');
}));

test('key-free use is only for the person at this computer', () => serve(async ({ app, base, as, train, say }) => {
  const me = as();
  await train(me, 'vault', secret);
  const other = { Origin: 'http://evil.example' };
  assert.strictEqual((await me('/v1/chat?stream=0', { model: 'vault', message: 'vault code' }, other)).status, 404, 'another website');
  assert.strictEqual((await me('/v1/chat?stream=0', { model: 'vault', message: 'vault code' }, { 'X-Forwarded-For': '203.0.113.9' })).status, 404, 'through a proxy');
  const status = await new Promise(r => http.get(base + '/v1/models/vault', { headers: { Host: 'applee.example' } }, res => { res.resume(); r(res.statusCode); }));
  assert.strictEqual(status, 404, 'under a public host name');
  // a deploy key must not lock the person out of their own screen, but a user key does
  await me('/v1/registry/vault/keys', {});
  assert.strictEqual((await me('/v1/me')).body.user, 'local');
  const local = app.accounts.createKey('local').apiKey;
  assert.strictEqual((await me('/v1/me')).status, 401);
  assert.strictEqual((await say(me, 'vault', 'vault code')).status, 404);
  assert.strictEqual((await say(as(local), 'vault', 'vault code')).body.text, 'It is 4417.', 'a key for "local" reaches the old data');
}));

test('AUTH=required asks for a key even on this computer', () => serve(async ({ as }) => {
  assert.strictEqual((await as()('/v1/datasets')).status, 401);
}, { authRequired: true }));

test('a damaged key file closes access instead of opening it', () => serve(async ({ as, dirs }) => {
  fs.mkdirSync(path.join(dirs.dataDir, 'platform'), { recursive: true });
  fs.writeFileSync(path.join(dirs.dataDir, 'platform/keys.json'), '{not json');
  assert.strictEqual((await as()('/v1/datasets')).status, 500);
}));

test('registry: registering one job twice makes one version, and an older flat model becomes version 1', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'applee-reg-')), reg = new ModelRegistry(dir);
  const file = path.join(dir, 'x.out'), model = () => JSON.stringify({ card: { jobId: 'abc', selfCheck: 50 } });
  fs.writeFileSync(file, model()); assert.strictEqual(reg.register('tea', file).version, 1);
  fs.writeFileSync(file, model()); assert.strictEqual(reg.register('tea', file).version, 1);
  assert.strictEqual(reg.get('tea').versions.length, 1); assert.ok(!fs.existsSync(file));
  fs.writeFileSync(path.join(dir, 'old.json'), builtin());
  assert.deepStrictEqual(reg.names(), ['old', 'tea']); assert.strictEqual(reg.get('old').deployed, 1);
  assert.strictEqual(reg.get('../x'), null);
});
