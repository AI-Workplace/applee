'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { parseData } = require('../src/core/text'), { trainModel } = require('../src/ml/trainer'), { prepare, answer, METHODS } = require('../src/ml/engine');
const { reply } = require('../src/ml/reply');

const load = file => prepare(JSON.parse(JSON.stringify(trainModel(file, parseData(fs.readFileSync(path.join(__dirname, '../data', file + '.txt'), 'utf8')), {}))));
const facts = load('facts');
const top = (m, q, o) => answer(m, q, o).hits[0]?.item.answer;

test('answers a direct question', () => assert.strictEqual(top(facts, 'capital of Japan'), 'Tokyo is the capital of Japan.'));
test('copes with typos and says what it corrected', () => {
  const r = answer(facts, 'capitl of japn');
  assert.strictEqual(r.hits[0]?.item.answer, 'Tokyo is the capital of Japan.'); assert.deepStrictEqual(r.analysis.fixed, [['capitl', 'capital'], ['japn', 'japan']]);
});
test('refuses what it was not taught', () => { for (const q of ['capital of Narnia', 'who is the president', 'blorp zzzzzz']) assert.strictEqual(top(facts, q), undefined, q); });
test('every retrieval method answers the basics', () => { for (const method of METHODS) assert.strictEqual(top(facts, 'what is sweet', { method }), 'An apple is sweet.', method); });
test('an unknown method is an error, not a silent fallback', () => assert.throws(() => answer(facts, 'sweet', { method: 'magic' }), /Unknown method/));

test('question/answer items and formatted answers work', () => {
  const food = load('food');
  assert.match(top(food, 'how do I make tea'), /Steep tea leaves/);
  assert.match(top(food, 'what makes food spicy'), /\*\*Chilli\*\*/);
});

test('reply explains itself and never throws on odd input', () => {
  const r = reply(facts, 'capital of Japan');
  assert.ok(r.answered && r.confidence === 100 && r.steps.length >= 4);
  for (const q of ['???', '日本', 'a'.repeat(400)]) assert.strictEqual(reply(facts, q).answered, false);
});

test('a model card describes how the weights were made', () => {
  const c = facts.card;
  assert.strictEqual(c.name, 'facts'); assert.strictEqual(c.items, facts.items.length); assert.ok(c.hyperparameters.epochs > 0 && c.selfCheck >= 90 && c.node.startsWith('v'));
});

test('training is repeatable: the same seed gives the same weights', () => {
  const items = parseData('A is one. B is two. C is three.');
  const a = trainModel('t', items, { epochs: 10, seed: 5 }), b = trainModel('t', items, { epochs: 10, seed: 5 });
  assert.deepStrictEqual(a.W, b.W); assert.deepStrictEqual(a.V, b.V);
});
