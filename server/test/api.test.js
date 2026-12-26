'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { parseData } = require('../src/core/text'), { trainModel } = require('../src/ml/trainer'), { build } = require('../src/bootstrap');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'applee-')), weightsDir = path.join(tmp, 'weights'), dataDir = path.join(tmp, 'data');
fs.mkdirSync(weightsDir);
fs.writeFileSync(path.join(weightsDir, 'demo.json'), JSON.stringify(trainModel('demo', parseData('Tokyo is the capital of Japan. Paris is the capital of France.'), { epochs: 40 })));

async function serve(overrides, run) {
  const app = build({ weightsDir, dataDir, paceMs: 0, logLevel: 'silent', ...overrides }, {});
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  try { await run(`http://127.0.0.1:${app.server.address().port}`, app); } finally { app.server.close(); }
}
const post = (base, p, body, headers = {}) => fetch(base + p, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
const chat = (base, body, q = '?stream=0') => post(base, '/v1/chat' + q, body);

test('health, readiness and models', () => serve({}, async base => {
  assert.deepStrictEqual(await (await fetch(base + '/health')).json(), { status: 'ok' });
  assert.strictEqual((await fetch(base + '/ready')).status, 200);
  const [m] = await (await fetch(base + '/v1/models')).json(); assert.strictEqual(m.name, 'demo'); assert.strictEqual(m.items, 2);
  const card = await (await fetch(base + '/v1/models/demo')).json(); assert.strictEqual(card.name, 'demo'); assert.ok(card.hyperparameters.epochs === 40);
  assert.strictEqual((await fetch(base + '/v1/models/missing')).status, 404);
}));

test('not ready when there are no models', () => serve({ weightsDir: path.join(tmp, 'empty') }, async base => assert.strictEqual((await fetch(base + '/ready')).status, 503)));

test('chat returns an answer as JSON', () => serve({}, async base => {
  const r = await (await chat(base, { message: 'capital of Japan', model: 'demo' })).json();
  assert.strictEqual(r.text, 'Tokyo is the capital of Japan.'); assert.strictEqual(r.confidence, 100); assert.strictEqual(r.answered, true); assert.ok(r.steps.length >= 3);
}));

test('chat streams steps, tokens and a done event', () => serve({}, async base => {
  const body = await (await chat(base, { message: 'capital of Japan', model: 'demo' }, '')).text();
  for (const ev of ['event: step', 'event: token', 'event: done']) assert.ok(body.includes(ev), ev);
}));

test('bad requests get a consistent error shape', () => serve({}, async base => {
  const cases = [['{nope', 400, 'bad_json'], [{ message: '  ', model: 'demo' }, 400, 'invalid'], [{ message: 'x'.repeat(501), model: 'demo' }, 400, 'invalid'],
    [{ message: 'hi', model: '../etc/passwd' }, 404, 'no_model'], [{ message: 'hi', model: 'missing' }, 404, 'no_model'], ['x'.repeat(20000), 413, 'too_large'], [[1, 2], 400, 'bad_json']];
  for (const [body, status, code] of cases) { const r = await chat(base, body); assert.strictEqual(r.status, status, code); assert.strictEqual((await r.json()).error.code, code); }
  const r = await fetch(base + '/nothing'); assert.strictEqual(r.status, 404); assert.strictEqual((await r.json()).error.code, 'not_found');
}));

test('every response carries a request id, and a good one is kept', () => serve({}, async base => {
  assert.match((await fetch(base + '/health')).headers.get('x-request-id'), /^[\w-]{8,64}$/);
  assert.strictEqual((await fetch(base + '/health', { headers: { 'X-Request-Id': 'abc-12345678' } })).headers.get('x-request-id'), 'abc-12345678');
}));

test('CORS: open by default, or limited to a list', async () => {
  await serve({}, async base => assert.strictEqual((await fetch(base + '/health', { headers: { Origin: 'http://x.com' } })).headers.get('access-control-allow-origin'), '*'));
  await serve({ corsOrigins: ['http://ok.com'] }, async base => {
    assert.strictEqual((await fetch(base + '/health', { headers: { Origin: 'http://ok.com' } })).headers.get('access-control-allow-origin'), 'http://ok.com');
    assert.strictEqual((await fetch(base + '/health', { headers: { Origin: 'http://evil.com' } })).headers.get('access-control-allow-origin'), null);
  });
});

test('rate limiting returns 429 with Retry-After', () => serve({ rateLimit: 3 }, async base => {
  const codes = []; let last;
  for (let i = 0; i < 5; i++) { last = await chat(base, { message: 'capital of Japan', model: 'demo' }); codes.push(last.status); }
  assert.deepStrictEqual(codes, [200, 200, 200, 429, 429]); assert.ok(Number(last.headers.get('retry-after')) >= 1); assert.strictEqual((await last.json()).error.code, 'rate_limited');
}));

test('feedback is stored, validated, and counted in /metrics', () => serve({}, async (base, app) => {
  const good = { model: 'demo', question: 'japan capital', answer: 'Tokyo is the capital of Japan.', rating: 'up' };
  assert.strictEqual((await post(base, '/v1/feedback', good)).status, 201);
  assert.strictEqual((await post(base, '/v1/feedback', { ...good, rating: 'maybe' })).status, 400);
  assert.strictEqual((await post(base, '/v1/feedback', { ...good, model: 'missing' })).status, 404);
  assert.deepStrictEqual(app.feedback.read('demo').map(r => r.rating), ['up']);
  await chat(base, { message: 'capital of Japan', model: 'demo' });
  const metrics = await (await fetch(base + '/metrics')).text();
  assert.match(metrics, /applee_feedback_total\{model="demo",rating="up"\} 1/); assert.match(metrics, /applee_questions_total\{model="demo",outcome="answered"\} 1/); assert.match(metrics, /applee_http_requests_total\{route="chat",status="200"\}/);
}));
