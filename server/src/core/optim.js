'use strict';
// Adam: each number gets its own step size from a running average of its gradient and of the gradient squared.

/** @param {InstanceType<typeof import('./autograd').Tensor>[]} params */
function adam(params, { lr = 0.01, beta1 = 0.9, beta2 = 0.999, eps = 1e-8, decay = 0.01, clip = 1 } = {}) {
  const m = params.map(p => new Float64Array(p.data.length)), v = params.map(p => new Float64Array(p.data.length));
  let t = 0;
  return {
    zeroGrad() { params.forEach(p => p.zeroGrad()); },
    step(rate = lr) {
      t++;
      let norm = 0;
      for (const p of params) for (const g of p.grad) norm += g * g;
      const shrink = Math.min(1, clip / (Math.sqrt(norm) + 1e-12)); // one huge gradient must not wreck the weights
      const c1 = 1 - beta1 ** t, c2 = 1 - beta2 ** t;
      params.forEach((p, k) => {
        for (let i = 0; i < p.data.length; i++) {
          const g = p.grad[i] * shrink;
          m[k][i] = beta1 * m[k][i] + (1 - beta1) * g;
          v[k][i] = beta2 * v[k][i] + (1 - beta2) * g * g;
          p.data[i] -= rate * ((m[k][i] / c1) / (Math.sqrt(v[k][i] / c2) + eps) + decay * p.data[i]);
        }
      });
    },
  };
}
module.exports = { adam };
