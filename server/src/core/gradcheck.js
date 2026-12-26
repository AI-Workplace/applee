'use strict';
// Compares the gradients from backward() with slopes measured by nudging each number: (f(x+h) - f(x-h)) / 2h.

/** @typedef {InstanceType<typeof import('./autograd').Tensor>} Tensor */

/**
 * @param {() => Tensor} loss builds the loss afresh from the parameters
 * @param {Tensor[]} params
 * @returns {{ maxError: number, checked: number }} maxError is the largest relative difference found
 */
function gradCheck(loss, params, h = 1e-5) {
  params.forEach(p => p.zeroGrad());
  loss().backward();
  const analytic = params.map(p => Float64Array.from(p.grad));
  let maxError = 0, checked = 0;
  params.forEach((p, k) => {
    for (let i = 0; i < p.data.length; i++) {
      const x = p.data[i];
      p.data[i] = x + h; const up = loss().data[0];
      p.data[i] = x - h; const down = loss().data[0];
      p.data[i] = x;
      const numeric = (up - down) / (2 * h), a = analytic[k][i];
      // the floor stops rounding noise on near-zero gradients from looking like a large relative error
      maxError = Math.max(maxError, Math.abs(a - numeric) / Math.max(Math.abs(a) + Math.abs(numeric), 1e-4));
      checked++;
    }
  });
  return { maxError, checked };
}
module.exports = { gradCheck };
