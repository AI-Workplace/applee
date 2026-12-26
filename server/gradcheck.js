// npm run gradcheck -- [--seeds N]   Checks every autograd operation against numerical gradients.
'use strict';
const { gradCheck } = require('./src/core/gradcheck');
const { cases } = require('./src/ml/gradcases');
const { parseArgs } = require('./src/cli');

const { num } = parseArgs(process.argv.slice(2));
const seeds = num('seeds', 20), LIMIT = 1e-5, worst = new Map();
if (!Number.isInteger(seeds) || seeds < 1) { console.error('--seeds must be a whole number of at least 1'); process.exit(1); }
for (let s = 1; s <= seeds; s++) {
  for (const [name, c] of Object.entries(cases(s))) {
    const r = gradCheck(c.loss, c.params), w = worst.get(name) || { maxError: 0, checked: 0 };
    worst.set(name, { maxError: Math.max(w.maxError, r.maxError), checked: w.checked + r.checked });
  }
}
console.log(`Largest relative error over ${seeds} random starts (limit ${LIMIT})`);
for (const [name, r] of worst) console.log(`  ${r.maxError < LIMIT ? 'ok  ' : 'FAIL'}  ${name.padEnd(26)}${r.maxError.toExponential(1)}   ${r.checked} numbers`);
if ([...worst.values()].some(r => !(r.maxError < LIMIT))) process.exit(1);
