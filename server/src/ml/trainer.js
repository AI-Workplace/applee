'use strict';
// Builds and trains a model from parsed items. Used by train.js, eval.js and the tests.
const { create, forward, learn } = require('../core/nn');
const { words, content } = require('../core/text');
const { mulberry32, shuffle } = require('../core/util');
const { VERSION } = require('./constants');

/** @param {{ epochs?: number, hidden?: number, lr?: number, seed?: number, decay?: number, dataHash?: string|null, feedbackApplied?: number, log?: (line: string) => void, onEpoch?: (point: { epoch: number, epochs: number, loss: number, selfCheck: number|null }) => void }} [opts] */
function trainModel(name, items, opts = {}) {
  const { epochs = 150, hidden = 32, lr = 0.1, seed = 1, decay = 1e-4, dataHash = null, feedbackApplied = 0, log = () => {}, onEpoch } = opts;
  const rng = mulberry32(seed);
  const vocab = [...new Set(items.flatMap(it => it.keys.flatMap(words)))];
  const index = new Map(vocab.map((w, i) => [w, i]));
  const df = vocab.map(() => 0); // how many answers use each word
  items.forEach(it => new Set(it.keys.flatMap(words)).forEach(w => df[index.get(w)]++));
  const m = Object.assign(create(vocab.length, hidden, items.length, rng), { version: VERSION, name, items, vocab, df });

  const ids = text => [...new Set(words(text))].map(w => index.get(w)).filter(i => i !== undefined);
  const pairs = items.flatMap((it, k) => it.keys.map(key => [ids(key), k])).filter(([x]) => x.length);
  const partial = x => { const s = x.filter(() => rng() < 0.6); return s.length ? s : x; }; // practise with part of a question
  const check = pairs.flatMap(([x, k]) => Array.from({ length: 5 }, () => [partial(x), k]));
  const accuracy = () => check.filter(([x, k]) => { const p = forward(m, x).p; return p.indexOf(Math.max(...p)) === k; }).length / check.length;
  const snapshot = () => JSON.parse(JSON.stringify({ W: m.W, b: m.b, V: m.V, c: m.c }));

  let best = { acc: -1, epoch: 0, weights: null };
  for (let e = 1; e <= epochs; e++) {
    const rate = lr * (1 - 0.8 * e / epochs); // smaller steps near the end
    let loss = 0;
    for (const [x, k] of shuffle([...pairs], rng)) loss += learn(m, partial(x), k, rate, decay);
    let checked = null;
    if (e % 5 === 0 || e === epochs) {
      const acc = accuracy();
      checked = Math.round(acc * 100);
      if (acc >= best.acc) best = { acc, epoch: e, weights: snapshot() }; // keep the best weights seen
      if (e % Math.ceil(epochs / 5) === 0) log(`  epoch ${e}/${epochs}  error ${(loss / pairs.length).toFixed(4)}  self-check ${Math.round(acc * 100)}%`);
    }
    onEpoch?.({ epoch: e, epochs, loss: loss / pairs.length, selfCheck: checked });
  }
  Object.assign(m, best.weights);

  // a few sample questions for the chat screen to suggest
  const n = Math.min(4, items.length);
  const examples = Array.from({ length: n }, (_, i) => items[Math.floor(i * items.length / n)]).map(it => {
    if (it.questions.length) return it.questions[0];
    const seen = new Set(), ws = content(it.keys[0]).filter(x => !seen.has(x.word) && seen.add(x.word));
    const rare = new Set([...ws].sort((a, b) => df[index.get(a.word)] - df[index.get(b.word)]).slice(0, 3));
    return ws.filter(x => rare.has(x)).map(x => x.raw).join(' ');
  });
  const selfCheck = Math.round(best.acc * 100);
  m.card = { // a "model card": what this model is and how it was made
    name, schema: VERSION, trainedAt: new Date().toISOString(), node: process.version, dataHash,
    items: items.length, words: vocab.length, feedbackApplied,
    hyperparameters: { epochs, hidden, lr, decay, seed }, bestEpoch: best.epoch, selfCheck,
  };
  return Object.assign(m, { examples, recall: selfCheck, trainedAt: m.card.trainedAt });
}

module.exports = { trainModel };
