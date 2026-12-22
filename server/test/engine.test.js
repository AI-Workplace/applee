const test = require('node:test'), assert = require('node:assert');
const { parseData } = require('../src/text'), { trainModel } = require('../src/trainer'), { prepare, answer } = require('../src/engine');

const items = parseData(`The Sun is a star. Tokyo is the capital of Japan. Paris is the capital of France.

Q: How do I make tea?
A: Steep leaves in hot water.`);
const m = prepare(JSON.parse(JSON.stringify(trainModel('t', items, { epochs: 80 }))));
const top = q => answer(m, q).hits[0]?.item.answer;

test('answers a direct question', () => assert.strictEqual(top('capital of Japan'), 'Tokyo is the capital of Japan.'));
test('answers a question/answer item', () => assert.strictEqual(top('how do I make tea'), 'Steep leaves in hot water.'));
test('copes with a typo', () => {
  const r = answer(m, 'capital of japn');
  assert.strictEqual(r.hits[0]?.item.answer, 'Tokyo is the capital of Japan.');
  assert.deepStrictEqual(r.analysis.fixed, [['japn', 'japan']]);
});
test('refuses things it was not taught', () => { assert.strictEqual(top('capital of Narnia'), undefined); assert.strictEqual(top('who is the president'), undefined); });
test('refuses a question made only of unknown words', () => assert.strictEqual(top('blorp zzzzzz'), undefined));
