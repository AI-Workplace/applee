'use strict';
// Reverse-mode automatic differentiation on 2-D matrices. Each operation returns a new tensor that remembers
// how to pass gradients back to its inputs. Pure functions, no I/O. The rules are written out in docs/MATHS.md.

class Tensor {
  /** @param {number} rows @param {number} cols @param {Float64Array} [data] @param {Tensor[]} [parents] */
  constructor(rows, cols, data = new Float64Array(rows * cols), parents = []) {
    if (data.length !== rows * cols) throw new Error(`A ${rows}x${cols} tensor needs ${rows * cols} numbers, got ${data.length}`);
    this.rows = rows; this.cols = cols; this.data = data; this.parents = parents;
    this.grad = new Float64Array(data.length);
    /** @type {null | (() => void)} */
    this.back = null;
  }

  static from(rows) { return new Tensor(rows.length, rows[0].length, Float64Array.from(rows.flat())); }

  zeroGrad() { this.grad.fill(0); }

  // Fill .grad on this tensor and everything it was made from. Gradients add up until zeroGrad() is called.
  backward() {
    if (this.data.length !== 1) throw new Error('backward() starts from a single number, such as a loss');
    const order = [], seen = new Set();
    /** @type {[Tensor, boolean][]} */
    const stack = [[this, false]]; // a loop, not recursion, so long chains are fine
    while (stack.length) {
      const [t, ready] = stack.pop();
      if (ready) { order.push(t); continue; }
      if (seen.has(t)) continue;
      seen.add(t); stack.push([t, true]);
      for (const p of t.parents) stack.push([p, false]);
    }
    for (const t of order) if (t.back) t.grad.fill(0); // in-between results start fresh, so a second call does not double count
    this.grad[0] = 1;
    for (let i = order.length - 1; i >= 0; i--) order[i].back?.();
  }
}

const must = (ok, message) => { if (!ok) throw new Error(message); };
const shape = t => `${t.rows}x${t.cols}`;

function node(rows, cols, parents, back) {
  const out = new Tensor(rows, cols, undefined, parents);
  out.back = () => back(out);
  return out;
}

// Elementwise f(x) with derivative df(x, f(x))
function unary(a, f, df) {
  const out = node(a.rows, a.cols, [a], o => { for (let i = 0; i < a.data.length; i++) a.grad[i] += o.grad[i] * df(a.data[i], o.data[i]); });
  for (let i = 0; i < a.data.length; i++) out.data[i] = f(a.data[i]);
  return out;
}

// b may have a's shape, be one row (repeated down), or be a single number
function broadcast(a, b, name) {
  if (b.rows === a.rows && b.cols === a.cols) return i => i;
  if (b.rows === 1 && b.cols === a.cols) return i => i % a.cols;
  if (b.data.length === 1) return () => 0;
  throw new Error(`${name}: cannot combine ${shape(a)} with ${shape(b)}`);
}

function add(a, b) {
  const at = broadcast(a, b, 'add');
  const out = node(a.rows, a.cols, [a, b], o => { for (let i = 0; i < a.data.length; i++) { a.grad[i] += o.grad[i]; b.grad[at(i)] += o.grad[i]; } });
  for (let i = 0; i < a.data.length; i++) out.data[i] = a.data[i] + b.data[at(i)];
  return out;
}

function mul(a, b) {
  const at = broadcast(a, b, 'mul');
  const out = node(a.rows, a.cols, [a, b], o => { for (let i = 0; i < a.data.length; i++) { a.grad[i] += o.grad[i] * b.data[at(i)]; b.grad[at(i)] += o.grad[i] * a.data[i]; } });
  for (let i = 0; i < a.data.length; i++) out.data[i] = a.data[i] * b.data[at(i)];
  return out;
}

function matmul(a, b) {
  must(a.cols === b.rows, `matmul: cannot multiply ${shape(a)} by ${shape(b)}`);
  const n = a.rows, k = a.cols, m = b.cols;
  const out = node(n, m, [a, b], o => {
    for (let i = 0; i < n; i++) for (let p = 0; p < k; p++) {
      let g = 0;
      const av = a.data[i * k + p];
      for (let j = 0; j < m; j++) { g += o.grad[i * m + j] * b.data[p * m + j]; b.grad[p * m + j] += av * o.grad[i * m + j]; }
      a.grad[i * k + p] += g;
    }
  });
  for (let i = 0; i < n; i++) for (let p = 0; p < k; p++) {
    const av = a.data[i * k + p];
    for (let j = 0; j < m; j++) out.data[i * m + j] += av * b.data[p * m + j];
  }
  return out;
}

function transpose(a) {
  const out = node(a.cols, a.rows, [a], o => { for (let i = 0; i < a.rows; i++) for (let j = 0; j < a.cols; j++) a.grad[i * a.cols + j] += o.grad[j * a.rows + i]; });
  for (let i = 0; i < a.rows; i++) for (let j = 0; j < a.cols; j++) out.data[j * a.rows + i] = a.data[i * a.cols + j];
  return out;
}

const scale = (a, s) => unary(a, x => x * s, () => s);
const tanh = a => unary(a, Math.tanh, (_, y) => 1 - y * y);
const relu = a => unary(a, x => (x > 0 ? x : 0), x => (x > 0 ? 1 : 0));

// GELU, in the usual tanh approximation
const G = Math.sqrt(2 / Math.PI), C = 0.044715;
const gelu = a => unary(a,
  x => 0.5 * x * (1 + Math.tanh(G * (x + C * x ** 3))),
  x => { const t = Math.tanh(G * (x + C * x ** 3)); return 0.5 * (1 + t) + 0.5 * x * (1 - t * t) * G * (1 + 3 * C * x * x); });

function sum(a) {
  const out = node(1, 1, [a], o => { for (let i = 0; i < a.data.length; i++) a.grad[i] += o.grad[0]; });
  for (const v of a.data) out.data[0] += v;
  return out;
}

// Average of the rows: turns one vector per token into one vector per sentence
function meanRows(a) {
  const out = node(1, a.cols, [a], o => { for (let i = 0; i < a.data.length; i++) a.grad[i] += o.grad[i % a.cols] / a.rows; });
  for (let i = 0; i < a.data.length; i++) out.data[i % a.cols] += a.data[i] / a.rows;
  return out;
}

// Pick rows by id (an embedding lookup). The same id may appear more than once.
function gatherRows(a, ids) {
  must(ids.every(i => Number.isInteger(i) && i >= 0 && i < a.rows), `gatherRows: ids must be whole numbers from 0 to ${a.rows - 1}`);
  const c = a.cols;
  const out = node(ids.length, c, [a], o => ids.forEach((id, r) => { for (let j = 0; j < c; j++) a.grad[id * c + j] += o.grad[r * c + j]; }));
  ids.forEach((id, r) => out.data.set(a.data.subarray(id * c, (id + 1) * c), r * c));
  return out;
}

// Join matrices side by side (the heads of an attention layer)
function concatCols(list) {
  const rows = list[0].rows, cols = list.reduce((s, t) => s + t.cols, 0);
  must(list.every(t => t.rows === rows), 'concatCols: every input needs the same number of rows');
  const each = fn => { let off = 0; for (const t of list) { for (let i = 0; i < rows; i++) for (let j = 0; j < t.cols; j++) fn(t, i * t.cols + j, i * cols + off + j); off += t.cols; } };
  const out = node(rows, cols, list, o => each((t, from, to) => { t.grad[from] += o.grad[to]; }));
  each((t, from, to) => { out.data[to] = t.data[from]; });
  return out;
}

// Softmax of one row, written into p. Subtracting the largest value first avoids overflow.
function softmaxRow(data, start, cols, p) {
  let max = -Infinity, total = 0;
  for (let j = 0; j < cols; j++) max = Math.max(max, data[start + j]);
  for (let j = 0; j < cols; j++) { p[start + j] = Math.exp(data[start + j] - max); total += p[start + j]; }
  for (let j = 0; j < cols; j++) p[start + j] /= total;
}

function softmax(a) {
  const c = a.cols;
  const out = node(a.rows, c, [a], o => {
    for (let s = 0; s < a.data.length; s += c) {
      let dot = 0;
      for (let j = 0; j < c; j++) dot += o.grad[s + j] * o.data[s + j];
      for (let j = 0; j < c; j++) a.grad[s + j] += o.data[s + j] * (o.grad[s + j] - dot);
    }
  });
  for (let s = 0; s < a.data.length; s += c) softmaxRow(a.data, s, c, out.data);
  return out;
}

// Mean of -ln(probability of the right class), one target per row. Combined with softmax so it stays stable.
function crossEntropy(logits, targets) {
  const n = logits.rows, c = logits.cols;
  must(targets.length === n && targets.every(t => Number.isInteger(t) && t >= 0 && t < c), `crossEntropy: need ${n} targets from 0 to ${c - 1}`);
  const p = new Float64Array(logits.data.length);
  const out = node(1, 1, [logits], o => {
    for (let i = 0; i < n; i++) for (let j = 0; j < c; j++) logits.grad[i * c + j] += o.grad[0] * (p[i * c + j] - (j === targets[i] ? 1 : 0)) / n;
  });
  for (let i = 0; i < n; i++) {
    softmaxRow(logits.data, i * c, c, p);
    let max = -Infinity, total = 0;
    for (let j = 0; j < c; j++) max = Math.max(max, logits.data[i * c + j]);
    for (let j = 0; j < c; j++) total += Math.exp(logits.data[i * c + j] - max);
    out.data[0] += (Math.log(total) + max - logits.data[i * c + targets[i]]) / n;
  }
  return out;
}

// Each row is shifted to mean 0 and scaled to variance 1, then multiplied by gain and shifted by bias (both 1 x cols)
function layerNorm(a, gain, bias, eps = 1e-5) {
  const c = a.cols;
  must(gain.rows === 1 && gain.cols === c && bias.rows === 1 && bias.cols === c, `layerNorm: gain and bias must be 1x${c}`);
  const hat = new Float64Array(a.data.length), inv = new Float64Array(a.rows);
  const out = node(a.rows, c, [a, gain, bias], o => {
    for (let i = 0; i < a.rows; i++) {
      const s = i * c;
      let m1 = 0, m2 = 0;
      for (let j = 0; j < c; j++) {
        const dy = o.grad[s + j], dh = dy * gain.data[j];
        gain.grad[j] += dy * hat[s + j]; bias.grad[j] += dy;
        m1 += dh / c; m2 += dh * hat[s + j] / c;
      }
      for (let j = 0; j < c; j++) a.grad[s + j] += inv[i] * (o.grad[s + j] * gain.data[j] - m1 - hat[s + j] * m2);
    }
  });
  for (let i = 0; i < a.rows; i++) {
    const s = i * c;
    let mean = 0, variance = 0;
    for (let j = 0; j < c; j++) mean += a.data[s + j] / c;
    for (let j = 0; j < c; j++) variance += (a.data[s + j] - mean) ** 2 / c;
    inv[i] = 1 / Math.sqrt(variance + eps);
    for (let j = 0; j < c; j++) { hat[s + j] = (a.data[s + j] - mean) * inv[i]; out.data[s + j] = hat[s + j] * gain.data[j] + bias.data[j]; }
  }
  return out;
}

module.exports = { Tensor, add, mul, matmul, transpose, scale, tanh, relu, gelu, sum, meanRows, gatherRows, concatCols, softmax, crossEntropy, layerNorm };
