'use strict';
// A tiny transformer encoder: token + position embeddings, self-attention blocks, average over tokens, classify.
const A = require('./autograd');

/** @param {{ vocab: number, classes: number, dim?: number, heads?: number, layers?: number, ffn?: number, maxLen?: number }} size @param {() => number} rng */
function createEncoder({ vocab, classes, dim = 32, heads = 2, layers = 1, ffn = dim * 2, maxLen = 48 }, rng) {
  if (dim % heads) throw new Error('dim must divide evenly between the heads');
  const params = [];
  const make = (r, c, spread) => { const t = new A.Tensor(r, c, Float64Array.from({ length: r * c }, () => (rng() * 2 - 1) * spread)); params.push(t); return t; };
  const weights = (r, c) => make(r, c, Math.sqrt(6 / (r + c))); // Xavier: keeps signals a similar size through layers
  const zeros = c => make(1, c, 0);
  const ones = c => { const t = make(1, c, 0); t.data.fill(1); return t; };
  const tokens = make(vocab, dim, 0.1), positions = make(maxLen, dim, 0.1);
  const blocks = Array.from({ length: layers }, () => ({
    heads: Array.from({ length: heads }, () => ({ q: weights(dim, dim / heads), k: weights(dim, dim / heads), v: weights(dim, dim / heads) })),
    out: weights(dim, dim), g1: ones(dim), b1: zeros(dim),
    w1: weights(dim, ffn), c1: zeros(ffn), w2: weights(ffn, dim), c2: zeros(dim), g2: ones(dim), b2: zeros(dim),
  }));
  const head = weights(dim, classes), bias = zeros(classes);
  return { tokens, positions, blocks, head, bias, params, dim, heads, maxLen };
}

// One row of scores (logits) for a non-empty list of token ids
function forward(m, ids) {
  const used = ids.slice(0, m.maxLen);
  let x = A.add(A.gatherRows(m.tokens, used), A.gatherRows(m.positions, used.map((_, i) => i)));
  for (const b of m.blocks) {
    const heads = b.heads.map(h => {
      const scores = A.scale(A.matmul(A.matmul(x, h.q), A.transpose(A.matmul(x, h.k))), 1 / Math.sqrt(h.q.cols));
      return A.matmul(A.softmax(scores), A.matmul(x, h.v)); // each token takes a weighted mix of all tokens
    });
    const y = A.layerNorm(A.add(x, A.matmul(A.concatCols(heads), b.out)), b.g1, b.b1);
    const ff = A.add(A.matmul(A.gelu(A.add(A.matmul(y, b.w1), b.c1)), b.w2), b.c2);
    x = A.layerNorm(A.add(y, ff), b.g2, b.b2);
  }
  return A.add(A.matmul(A.meanRows(x), m.head), m.bias);
}

module.exports = { createEncoder, forward };
