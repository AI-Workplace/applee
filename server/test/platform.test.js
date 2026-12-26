'use strict';
// The upload-and-train platform. The crash tests kill real processes.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const { build } = require('../src/bootstrap');

const geography = fs.readFileSync(path.join(__dirname, '../data/geography.txt'), 'utf8');
const small = 'Q: brew tea\nA: Steep leaves.\n\nQ: cook rice\nA: Boil it.';
const temp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'applee-p-')); return { weightsDir: path.join(d, 'weights'), dataDir: path.join(d, 'data') }; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, what, ms = 30_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) { const v = await check(); if (v) return v; }
  assert.fail('timed out waiting for ' + what);
}
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

async function serve(run, overrides = {}) {
  const app = build({ ...temp(), platform: true, paceMs: 0, logLevel: 'silent', ...overrides }, {});
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  app.queue.start();
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (route, body, headers = {}) => {
    const res = await fetch(base + route, body === undefined ? { headers } : { method: 'POST', headers, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const job = async id => (await call('/v1/jobs/' + id)).body;
  const reaches = (id, status) => until(async () => { const j = await job(id); return j.status === status && j; }, `job to be ${status}`);
  const training = id => until(() => app.queue.running?.job.id === id && app.queue.progress(app.queue.get(id)).length > 0 && app.queue.running.child.pid, 'first progress');
  try { await run({ app, base, call, job, reaches, training }); } finally { app.queue.stop(); app.server.closeAllConnections(); app.server.close(); }
}
const upload = (call, name, text) => call('/v1/datasets', { name, text });
const train = async (call, dataset, extra) => (await call('/v1/jobs', { dataset, ...extra })).body;

test('off unless switched on', () => serve(async ({ call }) => {
  for (const r of [await call('/v1/datasets'), await upload(call, 'x', small)]) { assert.strictEqual(r.status, 404); assert.strictEqual(r.body.error.code, 'platform_off'); }
}, { platform: false }));

test('other websites and unexpected host names are refused', () => serve(async ({ base, call }) => {
  assert.strictEqual((await call('/v1/datasets', { name: 'x', text: small }, { Origin: 'http://evil.example' })).status, 403);
  assert.strictEqual((await call('/v1/datasets', undefined, { Origin: 'http://localhost:5173' })).status, 200);
  const status = await new Promise(r => http.get(base + '/v1/datasets', { headers: { Host: 'evil.example' } }, res => { res.resume(); r(res.statusCode); }));
  assert.strictEqual(status, 403, 'DNS rebinding');
}));

test('uploads are versioned, and bad ones are rejected', () => serve(async ({ call }) => {
  const a = await upload(call, 'tea', small); assert.deepStrictEqual([a.status, a.body.version, a.body.items], [201, 1, 2]);
  const same = await upload(call, 'tea', small.replace(/\n/g, '\r\n')); assert.deepStrictEqual([same.status, same.body.version], [200, 1]);
  const b = await upload(call, 'tea', small + '\n\nQ: ripe mango\nA: Fruit.'); assert.deepStrictEqual([b.status, b.body.version], [201, 2]);
  assert.strictEqual((await call('/v1/datasets/tea')).body.versions.length, 2);
  for (const name of ['../x', 'Tea', '', 'x'.repeat(41)]) assert.strictEqual((await upload(call, name, small)).status, 400, name);
  assert.strictEqual((await upload(call, 'big', 'word '.repeat(50_000))).status, 413);
  await upload(call, 'one', 'Only one sentence here.');
  assert.strictEqual((await call('/v1/jobs', { dataset: 'one' })).status, 400);
  for (const bad of [{ epochs: 0 }, { epochs: '5' }, { hidden: 1000 }, { lr: 2 }]) assert.strictEqual((await call('/v1/jobs', { dataset: 'tea', ...bad })).status, 400, JSON.stringify(bad));
  assert.strictEqual((await call('/v1/jobs', { dataset: 'tea', version: 9 })).status, 404);
}));

test('a built-in model cannot be overwritten', () => {
  const dirs = temp();
  fs.mkdirSync(dirs.dataDir, { recursive: true }); fs.writeFileSync(path.join(dirs.dataDir, 'facts.txt'), small);
  return serve(async ({ call }) => assert.strictEqual((await upload(call, 'facts', small)).status, 409), dirs);
});

test('text split in the middle of a character arrives whole', () => serve(async ({ app, base }) => {
  const payload = Buffer.from(JSON.stringify({ name: 'hindi', text: 'भारत की राजधानी नई दिल्ली है। जापान की राजधानी टोक्यो है।' }));
  const cut = payload.indexOf(Buffer.from('भ')) + 1;
  await new Promise((resolve, reject) => {
    const req = http.request(base + '/v1/datasets', { method: 'POST' }, res => { res.resume(); res.on('end', resolve); });
    req.on('error', reject); req.write(payload.subarray(0, cut)); setTimeout(() => req.end(payload.subarray(cut)), 50);
  });
  assert.match(fs.readFileSync(app.accounts.space('local').datasets.file('hindi', 1), 'utf8'), /^भारत/);
}));

test('train, stream progress, then chat with the result', () => serve(async ({ base, call, reaches }) => {
  await upload(call, 'geo', geography);
  const { id } = await train(call, 'geo', { epochs: 40 });
  const stream = await (await fetch(`${base}/v1/jobs/${id}/events`)).text(); // ends by itself when the job does
  const points = [...stream.matchAll(/event: progress\ndata: (.*)/g)].flatMap(m => JSON.parse(m[1]));
  assert.deepStrictEqual(points.map(p => p.epoch), Array.from({ length: 40 }, (_, i) => i + 1));
  assert.ok(points[39].loss < points[0].loss);
  const done = await reaches(id, 'succeeded'); assert.strictEqual(done.result.items, 24); assert.strictEqual(done.attempts, 1);
  const chat = await call('/v1/chat?stream=0', { model: 'geo', message: 'capital of Japan' });
  assert.strictEqual(chat.body.text, 'Tokyo is the capital of Japan.');
  assert.strictEqual((await call('/v1/models/geo')).body.datasetVersion, 1);
  assert.match((await call('/v1/chat?stream=0', { model: 'geo', message: 'zebra' })).body.text, /upload it again/);
}));

test('cancel stops the process and lets the next job run; retry runs it again', () => serve(async ({ call, job, reaches, training }) => {
  await upload(call, 'geo', geography); await upload(call, 'tea', small);
  const slow = await train(call, 'geo', { epochs: 2000 }), next = await train(call, 'tea', { epochs: 5 });
  assert.strictEqual(next.status, 'queued', 'one job at a time');
  const pid = await training(slow.id);
  assert.strictEqual((await call(`/v1/jobs/${slow.id}/cancel`, {})).body.status, 'cancelled');
  await until(() => !alive(pid), 'the worker to exit');
  await reaches(next.id, 'succeeded');
  assert.strictEqual((await call(`/v1/jobs/${slow.id}/cancel`, {})).status, 409);
  assert.strictEqual((await call(`/v1/jobs/${next.id}/retry`, {})).status, 409);
  assert.strictEqual((await call(`/v1/jobs/${slow.id}/retry`, {})).status, 200);
  await training(slow.id); assert.strictEqual((await job(slow.id)).attempts, 1);
  await call(`/v1/jobs/${slow.id}/cancel`, {});
  assert.strictEqual((await call('/v1/models/geo')).status, 404, 'a cancelled job publishes nothing');
}));

test('a killed worker is retried, and gives up after three attempts', () => serve(async ({ call, reaches, training }) => {
  await upload(call, 'geo', geography);
  const { id } = await train(call, 'geo', { epochs: 2000 });
  let previous = 0;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const pid = await until(async () => { const p = await training(id); return p !== previous && p; }, 'a new worker');
    previous = pid; process.kill(pid, 'SIGKILL');
  }
  const failed = await reaches(id, 'failed');
  assert.strictEqual(failed.attempts, 3); assert.match(failed.error, /3 attempts/);
}));

test('a clean shutdown puts the running job back without charging an attempt', () => serve(async ({ app, call, training }) => {
  await upload(call, 'geo', geography);
  const { id } = await train(call, 'geo', { epochs: 2000 });
  const pid = await training(id);
  app.queue.stop();
  await until(() => !alive(pid), 'the worker to exit');
  assert.deepStrictEqual([app.queue.get(id).status, app.queue.get(id).attempts], ['queued', 0]);
}));

test('after the whole server is killed, a restart finishes the job and the old worker stops', async () => {
  const dirs = temp();
  // a tiny launcher, because the real server.js always uses the project's own folders
  const code = `const { build } = require(${JSON.stringify(path.join(__dirname, '../src/bootstrap'))});
    const app = build(${JSON.stringify({ ...dirs, platform: true, logLevel: 'silent' })}, {});
    app.server.listen(0, '127.0.0.1', () => { app.queue.start(); app.accounts.space('local').datasets.add('geo', ${JSON.stringify(geography)});
      const job = app.queue.create('local', 'geo', 1, { epochs: 2000, hidden: 32, lr: 0.1, seed: 1 });
      const t = setInterval(() => { if (app.queue.progress(app.queue.get(job.id)).length) { clearInterval(t); console.log(job.id + ' ' + app.queue.running.child.pid); } }, 20); });`;
  const first = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  const [id, worker] = (await new Promise(r => first.stdout.once('data', d => r(String(d))))).trim().split(' ');
  first.kill('SIGKILL');
  await until(() => !alive(Number(worker)), 'the orphaned worker to stop by itself');
  const jobFile = suffix => path.join(dirs.dataDir, 'platform/jobs', id + suffix);
  assert.ok(!fs.existsSync(jobFile('.1.out')), 'it stopped early instead of finishing the training');
  assert.ok(fs.readFileSync(jobFile('.1.progress'), 'utf8').split('\n').length < 2000);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dirs.dataDir, 'platform/jobs', id + '.json'), 'utf8')).status, 'running', 'left behind by the crash');
  await serve(async ({ reaches }) => { const j = await reaches(id, 'succeeded'); assert.strictEqual(j.attempts, 2); }, dirs);
});
