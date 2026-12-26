'use strict';
const test = require('node:test'), assert = require('node:assert');
const A = require('../src/core/autograd');
const { gradCheck } = require('../src/core/gradcheck');
const { cases } = require('../src/ml/gradcases');
const nn = require('../src/core/nn');
const { mulberry32 } = require('../src/core/util');

const near = (actual, expected, tolerance, what) => actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) <= tolerance, `${what}[${i}]: ${v} vs ${expected[i]}`));

test('every operation, and a whole encoder block, matches numerical gradients', () => {
  for (let seed = 1; seed <= 3; seed++) for (const [name, c] of Object.entries(cases(seed))) {
    const { maxError, checked } = gradCheck(c.loss, c.params);
    assert.ok(checked > 0 && maxError < 1e-5, `${name} (seed ${seed}): ${maxError}`);
  }
});

test('the checker catches a wrong gradient', () => {
  const a = A.Tensor.from([[0.3, -0.7]]);
  const wrong = () => { const out = new A.Tensor(1, 1, Float64Array.of(a.data[0] ** 2 + a.data[1] ** 2), [a]); out.back = () => { a.grad[0] += a.data[0]; a.grad[1] += a.data[1]; }; return out; }; // should be 2x
  assert.ok(gradCheck(wrong, [a]).maxError > 0.1);
});

test('values: matmul, softmax and cross-entropy', () => {
  const a = A.Tensor.from([[1, 2], [3, 4]]), b = A.Tensor.from([[5, 6], [7, 8]]);
  assert.deepStrictEqual([...A.matmul(a, b).data], [19, 22, 43, 50]);
  near(A.softmax(A.Tensor.from([[1000, 1000]])).data, [0.5, 0.5], 1e-12, 'large inputs must not overflow');
  near(A.crossEntropy(A.Tensor.from([[0, 0, 0, 0]]), [2]).data, [Math.log(4)], 1e-12, 'loss');
});

test('gradients add up across calls until zeroGrad, and a second backward does not double count in-between results', () => {
  const a = A.Tensor.from([[2]]), loss = A.mul(A.scale(a, 3), a); // 3a², slope 6a
  loss.backward(); assert.strictEqual(a.grad[0], 12);
  loss.backward(); assert.strictEqual(a.grad[0], 24);
  a.zeroGrad(); loss.backward(); assert.strictEqual(a.grad[0], 12);
});

test('mistakes are reported, not silently computed', () => {
  const a = A.Tensor.from([[1, 2]]), b = A.Tensor.from([[1, 2, 3]]);
  assert.throws(() => A.add(a, b), /cannot combine/);
  assert.throws(() => A.matmul(a, b), /cannot multiply/);
  assert.throws(() => A.gatherRows(a, [1]), /ids/);
  assert.throws(() => A.crossEntropy(a, [2]), /targets/);
  assert.throws(() => a.backward(), /single number/);
});

test('a long chain does not overflow the call stack', () => {
  const a = A.Tensor.from([[1]]); let y = a;
  for (let i = 0; i < 20_000; i++) y = A.scale(y, 1);
  y.backward(); assert.strictEqual(a.grad[0], 1);
});

// The existing network has backpropagation written by hand. Two independent implementations should agree.
test('autograd gives the same gradients as the hand-written network in nn.js', () => {
  const rng = mulberry32(7), m = nn.create(12, 8, 5, rng), x = [1, 4, 9], target = 3;
  const copy = () => JSON.parse(JSON.stringify(m));
  const W = A.Tensor.from(m.W), b = A.Tensor.from([m.b]), V = A.Tensor.from(m.V), c = A.Tensor.from([m.c]);
  const h = A.tanh(A.add(A.scale(A.meanRows(A.gatherRows(W, x)), x.length), b)); // sum of the rows = mean × count
  const loss = A.crossEntropy(A.add(A.matmul(h, A.transpose(V)), c), [target]);
  loss.backward();

  const before = copy(), after = copy();
  const reported = nn.learn(after, x, target, 1, 0); // learning rate 1 and no decay: the change is exactly minus the gradient
  near([reported], [loss.data[0]], 1e-6, 'loss'); // nn.js adds 1e-9 inside its logarithm
  near(W.grad, before.W.flat().map((v, i) => v - after.W.flat()[i]), 1e-12, 'W');
  near(V.grad, before.V.flat().map((v, i) => v - after.V.flat()[i]), 1e-12, 'V');
  near(b.grad, before.b.map((v, i) => v - after.b[i]), 1e-12, 'b');
  near(c.grad, before.c.map((v, i) => v - after.c[i]), 1e-12, 'c');
});

test('gradient descent with autograd learns XOR, which needs the hidden layer', () => {
  const rng = mulberry32(3), t = (r, c) => new A.Tensor(r, c, Float64Array.from({ length: r * c }, () => rng() - 0.5));
  const x = A.Tensor.from([[0, 0], [0, 1], [1, 0], [1, 1]]), params = [t(2, 8), t(1, 8), t(8, 2), t(1, 2)], [w1, b1, w2, b2] = params;
  const logits = () => A.add(A.matmul(A.tanh(A.add(A.matmul(x, w1), b1)), w2), b2);
  for (let step = 0; step < 500; step++) {
    params.forEach(p => p.zeroGrad());
    A.crossEntropy(logits(), [0, 1, 1, 0]).backward();
    params.forEach(p => p.data.forEach((_, i) => { p.data[i] -= 0.5 * p.grad[i]; }));
  }
  const out = logits().data;
  assert.deepStrictEqual([0, 1, 2, 3].map(i => (out[i * 2 + 1] > out[i * 2] ? 1 : 0)), [0, 1, 1, 0]);
});
