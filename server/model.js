// Shared model code: text processing, the neural network and answer lookup.
const STOP = new Set('a an the is are was were of to in on at and or what which who how why when where does do tell me about it'.split(' '));
const MIN_MATCH = 0.5; // an answer must cover at least half of the question's weight

const words = s => (s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || [])
  .filter(w => !STOP.has(w)).map(w => w.length > 3 ? w.replace(/s$/, '') : w);
const sentences = t => t.split(/(?<=[.!?।])\s+|\n+/).map(s => s.trim()).filter(s => words(s).length);
const ids = (m, s) => [...new Set(words(s))].map(w => m.vocab.indexOf(w)).filter(i => i >= 0);

// Network: known words -> tanh hidden layer -> one softmax score per training sentence
function forward(m, x) {
  const h = m.b.map((b, j) => Math.tanh(x.reduce((s, i) => s + m.W[i][j], b)));
  const z = m.V.map((v, k) => v.reduce((s, w, j) => s + w * h[j], m.c[k]));
  const max = Math.max(...z), e = z.map(v => Math.exp(v - max)), sum = e.reduce((a, b) => a + b, 0);
  return { h, p: e.map(v => v / sum) };
}

// One step of backpropagation + gradient descent; returns the loss
function learn(m, x, target, lr) {
  const { h, p } = forward(m, x);
  const d = p.map((v, k) => v - (k === target));
  const dh = h.map((v, j) => (1 - v * v) * d.reduce((s, dk, k) => s + dk * m.V[k][j], 0));
  m.V.forEach((v, k) => { h.forEach((hj, j) => v[j] -= lr * d[k] * hj); m.c[k] -= lr * d[k]; });
  x.forEach(i => dh.forEach((g, j) => m.W[i][j] -= lr * g));
  dh.forEach((g, j) => m.b[j] -= lr * g);
  return -Math.log(p[target] + 1e-9);
}

// Rare words matter more than common ones
function idf(list, vocab) {
  const df = vocab.map(() => 0);
  list.forEach(s => new Set(words(s)).forEach(w => df[vocab.indexOf(w)]++));
  return df.map(d => Math.log(1 + list.length / d));
}

// Returns up to `k` trained sentences that answer the question, or null
function answer(m, question, k = 2) {
  const asked = [...new Set(words(question))];
  if (!asked.length) return null;
  const weight = w => { const i = m.vocab.indexOf(w); return i >= 0 ? m.idf[i] : Math.log(1 + m.list.length); }; // unknown words count against the match
  const total = asked.reduce((s, w) => s + weight(w), 0);
  const x = ids(m, question);
  if (!x.length) return null;
  const { p } = forward(m, x);
  const scored = m.list.map((text, i) => {
    const has = new Set(words(text));
    const match = asked.filter(w => has.has(w)).reduce((s, w) => s + weight(w), 0) / total;
    return { text, match, prob: p[i], score: match + 0.5 * p[i] };
  }).sort((a, b) => b.score - a.score);
  const hits = scored.filter(h => h.match >= MIN_MATCH && h.score >= 0.75 * scored[0].score).slice(0, k);
  return hits.length ? hits : null;
}

module.exports = { words, sentences, ids, forward, learn, idf, answer };
