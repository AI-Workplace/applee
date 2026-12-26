'use strict';
// Trains the tiny encoder to say which answer a question points to. Uses only your text: nothing pretrained.
const A = require('../core/autograd');
const { createEncoder, forward } = require('../core/encoder');
const { trainTokenizer, encode, splitWords } = require('../core/tokenizer');
const { adam } = require('../core/optim');
const { mulberry32, shuffle } = require('../core/util');

/**
 * @param {{ keys: string[] }[]} items
 * @param {{ epochs?: number, dim?: number, heads?: number, layers?: number, vocabSize?: number, lr?: number, keep?: number, batch?: number, seed?: number, onEpoch?: (epoch: number, loss: number) => void }} [opts]
 */
function trainEncoder(items, opts = {}) {
  const { epochs = 150, dim = 32, heads = 2, layers = 1, vocabSize = 150, lr = 0.005, keep = 0.9, batch = 8, seed = 1, onEpoch } = opts;
  const rng = mulberry32(seed);
  const tok = trainTokenizer(items.flatMap(it => it.keys), { vocabSize });
  const model = createEncoder({ vocab: tok.vocab.length, classes: items.length, dim, heads, layers }, rng);
  const optimizer = adam(model.params, { lr });
  const examples = items.flatMap((it, k) => it.keys.map(key => ({ words: splitWords(key), k }))).filter(e => e.words.length);
  const losses = [];
  for (let epoch = 1; epoch <= epochs; epoch++) {
    const order = shuffle([...examples], rng), rate = lr * (1 - 0.8 * epoch / epochs);
    let total = 0;
    for (let start = 0; start < order.length; start += batch) {
      const group = order.slice(start, start + batch);
      optimizer.zeroGrad();
      for (const { words, k } of group) {
        const some = words.filter(() => rng() < keep); // practise with a word missing now and then
        const loss = A.scale(A.crossEntropy(forward(model, encode(tok, (some.length ? some : words).join(' '))), [k]), 1 / group.length);
        total += loss.data[0] * group.length;
        loss.backward();
      }
      optimizer.step(rate);
    }
    losses.push(total / examples.length);
    onEpoch?.(epoch, total / examples.length);
  }
  return { tok, model, losses };
}

// Probability for every answer. An empty list means there was nothing to read.
function predict({ tok, model }, question) {
  const ids = encode(tok, question);
  return ids.length ? Array.from(A.softmax(forward(model, ids)).data) : [];
}

module.exports = { trainEncoder, predict };
