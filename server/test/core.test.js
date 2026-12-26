'use strict';
const test = require('node:test'), assert = require('node:assert');
const { words, parseData, correct } = require('../src/core/text');
const { buildBm25 } = require('../src/core/bm25');
const { rrf, ranksOf } = require('../src/core/fusion');
const { summarize } = require('../src/core/metrics');
const { splitHoldout } = require('../src/ml/split');
const { applyFeedback } = require('../src/ml/feedback');
const { RateLimiter } = require('../src/infra/rateLimiter');
const { createMetrics } = require('../src/infra/metrics');
const { createLogger } = require('../src/infra/logger');
const { loadConfig } = require('../src/config');

test('words drops filler words and plurals', () => assert.deepStrictEqual(words('What are the apples?'), ['apple']));

test('parseData reads sentences and question/answer blocks', () => {
  const items = parseData('A is one. B is two.\n\nQ: First?\nQ: Another way?\nA: The answer.\nMore answer.');
  assert.strictEqual(items.length, 3);
  assert.deepStrictEqual(items[2].questions, ['First?', 'Another way?']);
  assert.strictEqual(items[2].answer, 'The answer.\nMore answer.');
  assert.deepStrictEqual(items[0].questions, []);
});
test('parseData ignores repeated answers', () => assert.strictEqual(parseData('Same one.\n\nSame one.').length, 1));

test('correct fixes a typo, but not a real word that merely looks like one', () => {
  const m = { vocab: ['japan', 'tokyo', 'sea'], df: [1, 1, 1], index: new Map([['japan', 0], ['tokyo', 1], ['sea', 2]]) };
  assert.strictEqual(correct(m, 'japn'), 'japan');
  assert.strictEqual(correct(m, 'seat'), null, 'seat must not become sea');
  assert.strictEqual(correct(m, 'zzzzzz'), null);
  assert.strictEqual(correct(m, 'jp'), null);
});

test('bm25 ranks the document with the rare matching word first', () => {
  const s = buildBm25([['capital', 'japan'], ['capital', 'france'], ['river', 'nile']]).score(['capital', 'japan']);
  assert.ok(s[0] > s[1] && s[1] > s[2]);
});

test('rrf prefers the item that is good in several rankings', () => {
  assert.deepStrictEqual(ranksOf([0.1, 0.9, 0.5]), [3, 1, 2]);
  const f = rrf([[0.9, 0.5, 0.1], [0.7, 0.9, 0.1], [0.9, 0.4, 0.2]]); // item 0 is first twice and second once
  assert.ok(f[0] > f[1] && f[1] > f[2]);
});

test('summarize computes recall and MRR', () => {
  const s = summarize([1, 2, 5, Infinity]);
  assert.strictEqual(s.recall1, 0.25); assert.strictEqual(s.recall3, 0.5);
  assert.ok(Math.abs(s.mrr - (1 + 0.5 + 0.2 + 0) / 4) < 1e-9);
});

test('splitHoldout takes the last question of answers that have three or more', () => {
  const { train, test: held } = splitHoldout(parseData('Q: a one?\nQ: b two?\nQ: c three?\nA: Yes.\n\nQ: d?\nA: No.'));
  assert.deepStrictEqual(held, [{ query: 'c three?', index: 0 }]);
  assert.deepStrictEqual(train[0].questions, ['a one?', 'b two?']); assert.strictEqual(train[1].questions.length, 1);
});

test('applyFeedback adds thumbs-up questions only', () => {
  const items = parseData('Q: How do I make tea?\nA: Steep leaves.');
  const n = applyFeedback(items, [{ rating: 'up', answer: 'Steep leaves.', question: 'brew tea' }, { rating: 'down', answer: 'Steep leaves.', question: 'nonsense' }, { rating: 'up', answer: 'Unknown', question: 'x' }]);
  assert.strictEqual(n, 1); assert.deepStrictEqual(items[0].questions, ['How do I make tea?', 'brew tea']);
});

test('rate limiter allows the limit, then blocks until the window passes', () => {
  let t = 0; const rl = new RateLimiter({ limit: 2, windowMs: 1000, now: () => t });
  assert.ok(rl.hit('a').allowed); assert.ok(rl.hit('a').allowed);
  const blocked = rl.hit('a'); assert.ok(!blocked.allowed); assert.ok(blocked.retryAfterSec >= 1);
  assert.ok(rl.hit('b').allowed, 'other addresses are separate');
  t = 1500; assert.ok(rl.hit('a').allowed);
});

test('metrics render in Prometheus text format', () => {
  const m = createMetrics(), c = m.counter('x_total', 'help'), h = m.histogram('y_seconds', 'help', [0.1, 1]);
  c.inc({ route: 'chat' }); c.inc({ route: 'chat' }); h.observe(0.05); h.observe(0.5);
  const out = m.render();
  assert.match(out, /x_total\{route="chat"\} 2/); assert.match(out, /y_seconds_bucket\{le="0.1"\} 1/); assert.match(out, /y_seconds_bucket\{le="\+Inf"\} 2/); assert.match(out, /y_seconds_count 2/);
});

test('logger writes one JSON line and respects the level', () => {
  const lines = [], log = createLogger({ level: 'warn', write: l => lines.push(l) }).child({ requestId: 'r1' });
  log.info('hidden'); log.warn('shown', { a: 1 });
  assert.strictEqual(lines.length, 1); assert.deepStrictEqual({ ...JSON.parse(lines[0]), ts: 0 }, { ts: 0, level: 'warn', msg: 'shown', requestId: 'r1', a: 1 });
});

test('config reads the environment and rejects bad values', () => {
  const c = loadConfig({ PORT: '4000', CORS_ORIGIN: 'http://a.com, http://b.com', QUIET: '1' });
  assert.strictEqual(c.port, 4000); assert.deepStrictEqual(c.corsOrigins, ['http://a.com', 'http://b.com']); assert.strictEqual(c.logLevel, 'silent');
  assert.throws(() => loadConfig({ PORT: 'abc' }), /PORT/); assert.throws(() => loadConfig({ RATE_LIMIT: '0' }), /RATE_LIMIT/); assert.throws(() => loadConfig({ LOG_LEVEL: 'loud' }), /LOG_LEVEL/);
  assert.throws(() => { loadConfig({}).port = 1; });
});
