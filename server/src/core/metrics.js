'use strict';
// Ranking metrics. ranks = for each test question, the 1-based position of the right answer (Infinity if missing).
function summarize(ranks) {
  const n = ranks.length, at = k => (n ? ranks.filter(r => r <= k).length / n : 0);
  return { n, recall1: at(1), recall3: at(3), mrr: n ? ranks.reduce((s, r) => s + 1 / r, 0) / n : 0 };
}
// 95% confidence interval for k successes out of n (Wilson score), so small test sets are not over-read.
function wilson(k, n, z = 1.96) {
  if (!n) return [0, 1];
  const p = k / n, d = 1 + z * z / n, mid = (p + z * z / (2 * n)) / d, half = (z / d) * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}
module.exports = { summarize, wilson };
