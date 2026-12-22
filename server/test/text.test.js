const test = require('node:test'), assert = require('node:assert');
const { words, parseData, correct } = require('../src/text');

test('words drops filler words and plurals', () => assert.deepStrictEqual(words('What are the apples?'), ['apple']));

test('parseData reads sentences and question/answer blocks', () => {
  const items = parseData('A is one. B is two.\n\nQ: First?\nQ: Another way?\nA: The answer.\nMore answer.');
  assert.strictEqual(items.length, 3);
  assert.deepStrictEqual(items[2].keys, ['First?', 'Another way?', 'The answer.\nMore answer.']);
  assert.strictEqual(items[2].answer, 'The answer.\nMore answer.');
});

test('parseData ignores repeated answers', () => assert.strictEqual(parseData('Same one.\n\nSame one.').length, 1));

test('correct fixes a typo and leaves short or unknown words alone', () => {
  const m = { vocab: ['japan', 'tokyo'], df: [1, 1], index: new Map([['japan', 0], ['tokyo', 1]]) };
  assert.strictEqual(correct(m, 'japn'), 'japan');
  assert.strictEqual(correct(m, 'zzzzzz'), null);
  assert.strictEqual(correct(m, 'jp'), null);
});
