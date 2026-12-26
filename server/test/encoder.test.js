'use strict';
const test = require('node:test'), assert = require('node:assert');
const { trainTokenizer, encode, pieces, UNK, END } = require('../src/core/tokenizer');
const { createEncoder, forward } = require('../src/core/encoder');
const { adam } = require('../src/core/optim');
const A = require('../src/core/autograd');
const { gradCheck } = require('../src/core/gradcheck');
const { trainEncoder, predict } = require('../src/ml/encoderTrainer');
const { score, chooseCutoff } = require('../src/ml/compare');
const { parseData } = require('../src/core/text');
const { mulberry32 } = require('../src/core/util');

const corpus = ['the capital of japan', 'the capital of france', 'japanese capitals', 'the highest mountain'];

test('tokenizer: pieces join back into the word, unseen words still split, unknown characters are marked', () => {
  const tok = trainTokenizer(corpus, { vocabSize: 80 });
  assert.ok(tok.vocab.length <= 80 && tok.merges.length > 0);
  for (const w of ['capital', 'japan', 'tall', 'pint']) assert.strictEqual(pieces(tok, w).join(''), w + END);
  assert.ok(encode(tok, 'Capital!').every(id => id !== UNK));
  assert.ok(encode(tok, 'zebra').includes(UNK)); // z never appeared
  assert.deepStrictEqual(encode(tok, '?!'), []);
  assert.deepStrictEqual(trainTokenizer(corpus, { vocabSize: 80 }).vocab, tok.vocab);
});

test('tokenizer works on other scripts', () => {
  const tok = trainTokenizer(['भारत की राजधानी', 'भारत'], { vocabSize: 60 });
  assert.strictEqual(pieces(tok, 'भारत').join(''), 'भारत' + END);
  assert.ok(encode(tok, 'भारत').every(id => id !== UNK));
});

test('encoder gradients match numerical gradients', () => {
  const m = createEncoder({ vocab: 7, classes: 3, dim: 4, heads: 2, layers: 2, ffn: 6, maxLen: 5 }, mulberry32(2));
  const { maxError } = gradCheck(() => A.crossEntropy(forward(m, [1, 3, 3, 6]), [1]), m.params);
  assert.ok(maxError < 1e-5, String(maxError));
  assert.strictEqual(forward(m, [1, 2, 3, 4, 5, 6, 1, 2]).cols, 3, 'long input is cut to maxLen');
});

test('adam moves a number to the minimum', () => {
  const x = A.Tensor.from([[5]]), opt = adam([x], { lr: 0.1, decay: 0 });
  for (let i = 0; i < 500; i++) { opt.zeroGrad(); A.mul(A.add(x, A.Tensor.from([[-2]])), A.add(x, A.Tensor.from([[-2]]))).backward(); opt.step(); }
  assert.ok(Math.abs(x.data[0] - 2) < 0.05, String(x.data[0]));
});

test('the encoder learns its training questions, repeatably', () => {
  const items = parseData('Q: brew tea\nA: Steep.\n\nQ: cook rice\nA: Boil.\n\nQ: ripe mango\nA: Fruit.');
  const a = trainEncoder(items, { epochs: 30, vocabSize: 60 }), b = trainEncoder(items, { epochs: 30, vocabSize: 60 });
  items.forEach((it, k) => { const p = predict(a, it.questions[0]); assert.strictEqual(p.indexOf(Math.max(...p)), k); });
  assert.deepStrictEqual(predict(a, 'tea'), predict(b, 'tea'));
  assert.deepStrictEqual(predict(a, '???'), []);
});

test('the cutoff answers as much as possible within the budget for bad answers', () => {
  const run = { paraphrases: [{ ranking: [{ index: 0, conf: 0.9 }], expected: 0 }, { ranking: [{ index: 0, conf: 0.6 }], expected: 0 }, { ranking: [{ index: 1, conf: 0.4 }], expected: 0 }], offTopic: [[{ index: 0, conf: 0.5 }], []] };
  assert.strictEqual(chooseCutoff([run], 0), 0.6);
  assert.deepStrictEqual(score(run, 0.6), { right: 2, wrong: 0, refused: 1, offTopic: 0 });
  assert.strictEqual(chooseCutoff([run], 5), 0.6, 'ties go to the more careful cutoff');
});
