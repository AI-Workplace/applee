'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { parseData } = require('../src/core/text'), { trainModel } = require('../src/ml/trainer'), { prepare } = require('../src/ml/engine');
const { checkSets, evaluate } = require('../src/ml/evaluate'), { wilson } = require('../src/core/metrics');

const root = path.join(__dirname, '..');
const read = file => JSON.parse(fs.readFileSync(path.join(root, 'eval_sets', file), 'utf8'));
const items = name => parseData(fs.readFileSync(path.join(root, 'data', name + '.txt'), 'utf8'));

test('question sets are usable: real answers, no repeats, nothing copied from training', () => {
  for (const n of ['facts', 'food', 'geography']) assert.deepStrictEqual(checkSets(items(n), { dev: read(`${n}.dev.json`), test: read(`${n}.test.json`) }), [], n);
});

test('checkSets reports a copied question, a repeat and an unknown answer', () => {
  const problems = checkSets(parseData('Q: brew tea?\nA: Steep.'), {
    dev: { paraphrases: [{ q: 'how to brew tea', answer: 'Steep.' }], offTopic: ['coffee'] },
    test: { paraphrases: [{ q: 'kettle', answer: 'Nope.' }], offTopic: ['coffee'] },
  });
  assert.strictEqual(problems.length, 3);
});

test('evaluate counts right, wrong, refused and answered off-topic questions', () => {
  const m = prepare(trainModel('t', parseData('Tokyo is the capital of Japan. Paris is the capital of France.'), { epochs: 40 }));
  const r = evaluate(m, {
    paraphrases: [{ q: 'japan capital', answer: 'Tokyo is the capital of Japan.' }, { q: 'france capital', answer: 'Tokyo is the capital of Japan.' }, { q: 'zebra', answer: 'Tokyo is the capital of Japan.' }],
    offTopic: ['japan', 'volcano'],
  });
  assert.deepStrictEqual(r.server, { right: 1, wrong: 1, refused: 1 });
  assert.deepStrictEqual(r.offTopic, { answered: 1, n: 2 });
  assert.deepStrictEqual([r.ranks[0], r.ranks[2]], [1, Infinity]);
});

test('wilson gives a sensible interval', () => {
  const [lo, hi] = wilson(50, 100);
  assert.ok(lo > 0.40 && lo < 0.41 && hi > 0.59 && hi < 0.60);
  assert.deepStrictEqual(wilson(0, 0), [0, 1]);
});

test('the sealed test set cannot be listed failure by failure', () => {
  assert.throws(() => execFileSync(process.execPath, [path.join(root, 'testset.js'), '--split', 'test', '--failures'], { stdio: 'pipe' }), /sealed/);
});
