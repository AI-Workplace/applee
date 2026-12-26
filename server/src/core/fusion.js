'use strict';
// Reciprocal Rank Fusion: combine several rankings using only each item's position in each list.
const ranksOf = scores => {
  const order = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a] || a - b), ranks = new Array(scores.length);
  order.forEach((i, pos) => { ranks[i] = pos + 1; });
  return ranks;
};
const rrf = (lists, k = 60) => { const rs = lists.map(ranksOf); return lists[0].map((_, i) => rs.reduce((s, r) => s + 1 / (k + r[i]), 0)); };
module.exports = { ranksOf, rrf };
