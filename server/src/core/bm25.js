'use strict';
// BM25: the standard keyword ranking used by search engines. docs = arrays of words.
function buildBm25(docs, { k1 = 1.2, b = 0.75 } = {}) {
  const N = docs.length, avg = docs.reduce((s, d) => s + d.length, 0) / (N || 1) || 1, df = new Map();
  const tfs = docs.map(d => { const tf = new Map(); d.forEach(w => tf.set(w, (tf.get(w) || 0) + 1)); tf.forEach((_, w) => df.set(w, (df.get(w) || 0) + 1)); return tf; });
  const idf = w => Math.log(1 + (N - (df.get(w) || 0) + 0.5) / ((df.get(w) || 0) + 0.5));
  return {
    score(query) {
      const q = [...new Set(query)];
      return docs.map((d, i) => q.reduce((s, w) => { const f = tfs[i].get(w) || 0; return f ? s + idf(w) * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.length / avg)) : s; }, 0));
    },
  };
}
module.exports = { buildBm25 };
