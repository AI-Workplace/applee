'use strict';
// One gradient check per operation, plus a whole small encoder block. Used by gradcheck.js and the tests.
const A = require('../core/autograd');
const { mulberry32 } = require('../core/util');

function cases(seed = 1) {
  const rng = mulberry32(seed);
  const t = (r, c) => new A.Tensor(r, c, Float64Array.from({ length: r * c }, () => rng() * 2 - 1));
  // weighting the output with fixed random numbers gives every element its own gradient
  const make = (params, out) => { const probe = out(); const w = t(probe.rows, probe.cols); return { params, loss: () => A.sum(A.mul(out(), w)) }; };

  const a = t(3, 4), b = t(3, 4), row = t(1, 4), one = t(1, 1), m = t(4, 2), gain = t(1, 4), bias = t(1, 4), table = t(5, 3);
  const away = new A.Tensor(3, 4, Float64Array.from({ length: 12 }, (_, i) => (i % 2 ? 1 : -1) * (0.2 + rng()))); // relu has a corner at 0
  const list = {
    add: make([a, b], () => A.add(a, b)),
    'add (row broadcast)': make([a, row], () => A.add(a, row)),
    'mul (elementwise)': make([a, b], () => A.mul(a, b)),
    'mul (by one number)': make([a, one], () => A.mul(a, one)),
    matmul: make([a, m], () => A.matmul(a, m)),
    transpose: make([a], () => A.transpose(a)),
    scale: make([a], () => A.scale(a, 0.37)),
    tanh: make([a], () => A.tanh(a)),
    relu: make([away], () => A.relu(away)),
    gelu: make([a], () => A.gelu(a)),
    meanRows: make([a], () => A.meanRows(a)),
    'gatherRows (repeated id)': make([table], () => A.gatherRows(table, [4, 0, 4, 2])),
    concatCols: make([a, b], () => A.concatCols([a, b])),
    softmax: make([a], () => A.softmax(a)),
    layerNorm: make([a, gain, bias], () => A.layerNorm(a, gain, bias)),
    crossEntropy: { params: [a], loss: () => A.crossEntropy(a, [1, 3, 0]) },
    'a tensor used twice': make([a], () => A.add(A.mul(a, a), a)),
  };

  // embeddings -> self-attention -> residual and norm -> feed-forward -> residual and norm -> average -> classify
  const d = 4, emb = t(7, d), q = t(d, d), k = t(d, d), v = t(d, d), g1 = t(1, d), b1 = t(1, d), w1 = t(d, 8), c1 = t(1, 8), w2 = t(8, d), c2 = t(1, d), g2 = t(1, d), b2 = t(1, d), head = t(d, 3);
  list['encoder block'] = {
    params: [emb, q, k, v, g1, b1, w1, c1, w2, c2, g2, b2, head],
    loss: () => {
      const x = A.gatherRows(emb, [1, 5, 2, 5]);
      const attention = A.softmax(A.scale(A.matmul(A.matmul(x, q), A.transpose(A.matmul(x, k))), 1 / Math.sqrt(d)));
      const y = A.layerNorm(A.add(x, A.matmul(attention, A.matmul(x, v))), g1, b1);
      const ff = A.add(A.matmul(A.gelu(A.add(A.matmul(y, w1), c1)), w2), c2);
      const z = A.layerNorm(A.add(y, ff), g2, b2);
      return A.crossEntropy(A.matmul(A.meanRows(z), head), [2]);
    },
  };
  return list;
}
module.exports = { cases };
