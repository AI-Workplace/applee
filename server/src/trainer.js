// Builds and trains a model from parsed items. Used by train.js and by the tests.
const { create, forward, learn } = require('./nn');
const { words, content } = require('./text');
const { mulberry32, shuffle } = require('./util');
const VERSION = 2;

function trainModel(name, items, { epochs = 150, hidden = 32, lr = 0.1, seed = 1, decay = 1e-4, log = () => {} } = {}) {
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
    if (e % 5 === 0 || e === epochs) {
      const acc = accuracy();
      if (acc >= best.acc) best = { acc, epoch: e, weights: snapshot() }; // keep the best weights seen
      if (e % Math.ceil(epochs / 5) === 0) log(`  epoch ${e}/${epochs}  error ${(loss / pairs.length).toFixed(4)}  self-check ${Math.round(acc * 100)}%`);
    }
  }
  Object.assign(m, best.weights);

  // a few sample questions for the chat screen to suggest
  const n = Math.min(4, items.length);
  const examples = Array.from({ length: n }, (_, i) => items[Math.floor(i * items.length / n)]).map(it => {
    if (it.keys.length > 1) return it.keys[0];
    const seen = new Set(), ws = content(it.keys[0]).filter(x => !seen.has(x.word) && seen.add(x.word));
    const rare = new Set([...ws].sort((a, b) => df[index.get(a.word)] - df[index.get(b.word)]).slice(0, 3));
    return ws.filter(x => rare.has(x)).map(x => x.raw).join(' ');
  });
  return Object.assign(m, { examples, epochs, hidden, lr, seed, bestEpoch: best.epoch, recall: Math.round(best.acc * 100), trainedAt: new Date().toISOString() });
}

module.exports = { trainModel, VERSION };
