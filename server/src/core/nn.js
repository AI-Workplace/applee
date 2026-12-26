// The neural network: known words -> tanh hidden layer -> one softmax score per answer.
function create(nIn, hidden, nOut, rng) {
  const row = () => Array.from({ length: hidden }, () => (rng() - 0.5) * 0.2);
  return { W: Array.from({ length: nIn }, row), b: Array(hidden).fill(0), V: Array.from({ length: nOut }, row), c: Array(nOut).fill(0) };
}

function forward(m, x) {
  const h = m.b.map((b, j) => Math.tanh(x.reduce((s, i) => s + m.W[i][j], b)));
  const z = m.V.map((v, k) => v.reduce((s, w, j) => s + w * h[j], m.c[k]));
  const max = Math.max(...z), e = z.map(v => Math.exp(v - max)), sum = e.reduce((a, b) => a + b, 0);
  return { h, p: e.map(v => v / sum) };
}

// One step of backpropagation and gradient descent, with a small pull towards zero (weight decay)
function learn(m, x, target, lr, decay) {
  const { h, p } = forward(m, x);
  const d = p.map((v, k) => v - (k === target ? 1 : 0));
  const dh = h.map((v, j) => (1 - v * v) * d.reduce((s, dk, k) => s + dk * m.V[k][j], 0));
  m.V.forEach((v, k) => { h.forEach((hj, j) => { v[j] -= lr * (d[k] * hj + decay * v[j]); }); m.c[k] -= lr * d[k]; });
  x.forEach(i => dh.forEach((g, j) => { m.W[i][j] -= lr * (g + decay * m.W[i][j]); }));
  dh.forEach((g, j) => { m.b[j] -= lr * g; });
  return -Math.log(p[target] + 1e-9);
}

module.exports = { create, forward, learn };
