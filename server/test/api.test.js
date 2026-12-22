const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { parseData } = require('../src/text'), { trainModel } = require('../src/trainer'), { createServer } = require('../server');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'applee-'));
fs.writeFileSync(path.join(dir, 'demo.json'), JSON.stringify(trainModel('demo', parseData('Tokyo is the capital of Japan. Paris is the capital of France.'), { epochs: 40 })));

async function serve(options, run) {
  const s = createServer({ weightsDir: dir, pace: 0, quiet: true, ...options });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  try { await run(`http://127.0.0.1:${s.address().port}`); } finally { s.close(); }
}
const ask = (base, body, query = '?stream=0') => fetch(base + '/chat' + query, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

test('health and models', () => serve({}, async base => {
  assert.deepStrictEqual(await (await fetch(base + '/health')).json(), { ok: true, models: 1 });
  const [m] = await (await fetch(base + '/models')).json();
  assert.strictEqual(m.name, 'demo'); assert.strictEqual(m.items, 2);
}));

test('chat returns an answer as JSON', () => serve({}, async base => {
  const r = await (await ask(base, { message: 'capital of Japan', model: 'demo' })).json();
  assert.strictEqual(r.text, 'Tokyo is the capital of Japan.'); assert.ok(r.steps.length >= 3); assert.strictEqual(r.confidence, 100);
}));

test('chat streams steps, tokens and a done event', () => serve({}, async base => {
  const text = await (await ask(base, { message: 'capital of Japan', model: 'demo' }, '')).text();
  for (const ev of ['event: step', 'event: token', 'event: done']) assert.ok(text.includes(ev), ev);
}));

test('bad requests get clear errors', () => serve({}, async base => {
  assert.strictEqual((await ask(base, '{nope')).status, 400);
  assert.strictEqual((await ask(base, { message: '  ', model: 'demo' })).status, 400);
  assert.strictEqual((await ask(base, { message: 'x'.repeat(501), model: 'demo' })).status, 400);
  assert.strictEqual((await ask(base, { message: 'hi', model: '../etc/passwd' })).status, 404);
  assert.strictEqual((await ask(base, { message: 'hi', model: 'missing' })).status, 404);
  assert.strictEqual((await fetch(base + '/nothing')).status, 404);
  assert.strictEqual((await ask(base, 'x'.repeat(20000))).status, 413);
}));

test('allows other websites to call it, and rate-limits', () => serve({ rateLimit: 3 }, async base => {
  assert.strictEqual((await fetch(base + '/health')).headers.get('access-control-allow-origin'), '*');
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await ask(base, { message: 'capital of Japan', model: 'demo' })).status);
  assert.deepStrictEqual(codes, [200, 200, 200, 429, 429]);
}));
